/**
 * Trader tools adapted for FR-KING binary CALL/PUT signals.
 *
 * Logic adapted (not copied) from the MIT-licensed "day-trader-skill"
 * pack by Jake Schincariol: Time Machine backtest/honest odds,
 * risk-manager PASS/BLOCK limits, entry-timer candle-close
 * confirmation, scanner setups (range breakout, oversold bounce,
 * trend flag/pullback) and price alerts. Original pack targets US
 * stocks; this port works on 1-minute forex candles only and never
 * fabricates candles, accuracy, or outcomes.
 */

export interface Candle {
  datetime: string;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
}

export type SetupKind =
  | 'RANGE_BREAKOUT'
  | 'OVERSOLD_BOUNCE'
  | 'OVERBOUGHT_REJECTION'
  | 'TREND_PULLBACK'
  | 'NONE';

export interface SignalAnalysis {
  direction: 'BUY' | 'SELL' | 'NO_TRADE';
  setup: SetupKind;
  /** Indicator agreement 50-78. NOT a win rate. */
  confidence: number;
  rsi: number;
  macd: number;
  stochK: number;
  maVote: string;
  reasons: string[];
  lastClose: number;
  candleTime: string;
}

export interface BacktestResult {
  occurrences: number;
  wins: number;
  losses: number;
  refunds: number;
  /** Honest historical win rate %, null when no occurrences. */
  winRate: number | null;
  verdict: string;
}

export function sma(values: number[], period: number): number | null {
  if (values.length < period) return null;
  const slice = values.slice(-period);
  return slice.reduce((a, b) => a + b, 0) / period;
}

export function emaSeries(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out: number[] = [values[0] ?? 0];
  for (let i = 1; i < values.length; i++) out.push((values[i] ?? 0) * k + (out[i - 1] ?? 0) * (1 - k));
  return out;
}

export function rsi(closes: number[], period = 14): number {
  if (closes.length <= period) return 50;
  let gains = 0;
  let losses = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = (closes[i] ?? 0) - (closes[i - 1] ?? 0);
    if (diff > 0) gains += diff;
    else losses -= diff;
  }
  if (losses === 0) return gains === 0 ? 50 : 100;
  const rs = gains / losses;
  return 100 - 100 / (1 + rs);
}

export function macdHistogram(closes: number[]): number {
  if (closes.length < 35) return 0;
  const fast = emaSeries(closes, 12);
  const slow = emaSeries(closes, 26);
  const macdLine = closes.map((_, i) => (fast[i] ?? 0) - (slow[i] ?? 0));
  const signal = emaSeries(macdLine, 9);
  return (macdLine[macdLine.length - 1] ?? 0) - (signal[signal.length - 1] ?? 0);
}

export function stochasticK(candles: Candle[], period = 14): number {
  if (candles.length === 0) return 50;
  const slice = candles.slice(-period);
  const high = Math.max(...slice.map((c) => c.high));
  const low = Math.min(...slice.map((c) => c.low));
  const close = slice[slice.length - 1]?.close ?? 0;
  if (high === low) return 50;
  return ((close - low) / (high - low)) * 100;
}

/** Scanner setups, adapted from trader-scanner (ORB / oversold / flag). */
export function detectSetup(candles: Candle[]): { setup: SetupKind; bias: 1 | -1 | 0; reason: string } {
  if (candles.length < 30) return { setup: 'NONE', bias: 0, reason: 'Not enough candles' };
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1]!;
  const prev = candles[candles.length - 2]!;
  const r = rsi(closes);

  // Range breakout: last CLOSED candle closes beyond prior 20-candle range.
  const range = candles.slice(-21, -1);
  const rangeHigh = Math.max(...range.map((c) => c.high));
  const rangeLow = Math.min(...range.map((c) => c.low));
  const rangeWidth = rangeHigh - rangeLow;
  if (rangeWidth > 0 && last.close > rangeHigh + rangeWidth * 0.05 && prev.close <= rangeHigh)
    return { setup: 'RANGE_BREAKOUT', bias: 1, reason: 'Closed above 20-candle range high' };
  if (rangeWidth > 0 && last.close < rangeLow - rangeWidth * 0.05 && prev.close >= rangeLow)
    return { setup: 'RANGE_BREAKOUT', bias: -1, reason: 'Closed below 20-candle range low' };

  // Oversold bounce / overbought rejection (RSI turning).
  const rPrev = rsi(closes.slice(0, -1));
  if (rPrev < 30 && r > rPrev && last.close > prev.close)
    return { setup: 'OVERSOLD_BOUNCE', bias: 1, reason: `RSI bouncing from oversold (${rPrev.toFixed(0)}→${r.toFixed(0)})` };
  if (rPrev > 70 && r < rPrev && last.close < prev.close)
    return { setup: 'OVERBOUGHT_REJECTION', bias: -1, reason: `RSI rejecting overbought (${rPrev.toFixed(0)}→${r.toFixed(0)})` };

  // Trend flag / pullback: strong EMA trend, price pulled back to EMA20 and turning.
  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const e20 = ema20[ema20.length - 1] ?? last.close;
  const e50 = ema50[ema50.length - 1] ?? last.close;
  const atrProxy = Math.max(...candles.slice(-14).map((c) => c.high - c.low)) || 0;
  const nearEma = atrProxy > 0 && Math.abs(last.close - e20) < atrProxy * 0.6;
  const strongTrend = atrProxy > 0 && Math.abs(e20 - e50) > atrProxy * 0.8;
  if (strongTrend && e20 > e50 && nearEma && last.close > prev.close)
    return { setup: 'TREND_PULLBACK', bias: 1, reason: 'Uptrend pullback to EMA20, turning up' };
  if (strongTrend && e20 < e50 && nearEma && last.close < prev.close)
    return { setup: 'TREND_PULLBACK', bias: -1, reason: 'Downtrend pullback to EMA20, turning down' };

  return { setup: 'NONE', bias: 0, reason: 'No scanner setup detected' };
}

/**
 * Analyse CLOSED candles only. Caller must drop the still-forming
 * candle (entry-timer rule: act on the completed bar).
 */
export function analyzeCandles(candles: Candle[]): SignalAnalysis {
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1]!;
  const r = rsi(closes);
  const hist = macdHistogram(closes);
  const k = stochasticK(candles);
  const { setup, bias, reason } = detectSetup(candles);

  let score = bias * 2;
  const reasons: string[] = [reason];
  const ema20 = emaSeries(closes, 20).at(-1) ?? last.close;
  const ema50 = emaSeries(closes, 50).at(-1) ?? last.close;
  if (ema20 > ema50) { score += 1; reasons.push('EMA20 above EMA50 (uptrend)'); }
  else if (ema20 < ema50) { score -= 1; reasons.push('EMA20 below EMA50 (downtrend)'); }
  if (hist > 0) { score += 1; reasons.push('MACD histogram positive'); }
  else if (hist < 0) { score -= 1; reasons.push('MACD histogram negative'); }
  if (r > 55 && r < 72) { score += 0.5; reasons.push(`RSI ${r.toFixed(0)} bullish zone`); }
  else if (r < 45 && r > 28) { score -= 0.5; reasons.push(`RSI ${r.toFixed(0)} bearish zone`); }

  const maPeriods = [5, 8, 10, 12, 15, 20, 26, 30, 40, 50];
  let buyVotes = 0;
  for (const p of maPeriods) {
    const m = sma(closes, p);
    if (m !== null && last.close > m) buyVotes++;
  }
  const maVote = score >= 0 ? `${buyVotes}/10` : `${10 - buyVotes}/10`;

  const direction: SignalAnalysis['direction'] =
    setup === 'NONE' || Math.abs(score) < 2 ? 'NO_TRADE' : score > 0 ? 'BUY' : 'SELL';
  const confidence = Math.min(78, Math.max(50, Math.round(50 + Math.abs(score) * 6)));
  if (direction === 'NO_TRADE') reasons.push('Weak/conflicting indicators — NO TRADE, wait for a setup');

  return {
    direction, setup, confidence, rsi: r, macd: hist, stochK: k, maVote,
    reasons, lastClose: last.close, candleTime: last.datetime,
  };
}

/**
 * Time Machine adapted: replay the same rule on past candles and
 * settle each occurrence at expiry. Honest odds, small-sample aware.
 * Capped to the last 300 candles for mobile performance.
 */
export function backtestRule(candles: Candle[], expiryCandles: number): BacktestResult {
  const data = candles.slice(-300);
  const expiry = Math.max(1, Math.round(expiryCandles));
  let wins = 0, losses = 0, refunds = 0;
  for (let i = 50; i + expiry < data.length; i++) {
    const a = analyzeCandles(data.slice(0, i + 1));
    if (a.direction === 'NO_TRADE') continue;
    const entry = data[i]!.close;
    const exit = data[i + expiry]!.close;
    if (exit === entry) refunds++;
    else if ((a.direction === 'BUY') === (exit > entry)) wins++;
    else losses++;
  }
  const occurrences = wins + losses + refunds;
  const decided = wins + losses;
  const winRate = decided > 0 ? Math.round((wins / decided) * 1000) / 10 : null;
  let verdict: string;
  if (occurrences === 0) verdict = 'No similar setups in recent candles — no history to judge';
  else if (decided < 10) verdict = `Only ${decided} past setups — sample too small to trust`;
  else if (winRate !== null && winRate >= 45 && winRate <= 55)
    verdict = 'Close to a coin flip historically — trade small or skip';
  else if (winRate !== null && winRate > 55) verdict = 'Historically above coin flip — still not a guarantee';
  else verdict = 'Historically below coin flip — this setup has been losing';
  return { occurrences, wins, losses, refunds, winRate, verdict };
}

/** Entry timer: next minute boundary, at least minLeadSeconds ahead. */
export function nextEntryTime(nowMs: number, minLeadSeconds = 25): { entryMs: number; waitSeconds: number } {
  const boundary = Math.ceil((nowMs + 1) / 60000) * 60000;
  const entryMs = boundary - nowMs >= minLeadSeconds * 1000 ? boundary : boundary + 60000;
  return { entryMs, waitSeconds: Math.round((entryMs - nowMs) / 1000) };
}

/** Drop the still-forming last candle (its minute has not closed). */
export function closedCandlesOnly(candles: Candle[], nowMs: number): Candle[] {
  return candles.filter((c) => {
    const t = new Date(`${c.datetime.replace(' ', 'T')}Z`).getTime();
    return Number.isFinite(t) && t + 60000 <= nowMs;
  });
}

/* ---------------- Risk manager (trader-risk adapted) ---------------- */

export interface RiskSettings {
  enabled: boolean;
  maxSignalsPerDay: number;
  maxLossesPerDay: number;
  maxConsecutiveLosses: number;
}

export interface RiskDayState {
  date: string; // YYYY-MM-DD local
  signalsToday: number;
  lossesToday: number;
  winsToday: number;
}

export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  enabled: true,
  maxSignalsPerDay: 20,
  maxLossesPerDay: 5,
  maxConsecutiveLosses: 3,
};

export function todayKey(now = new Date()): string {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function freshRiskDay(now = new Date()): RiskDayState {
  return { date: todayKey(now), signalsToday: 0, lossesToday: 0, winsToday: 0 };
}

export interface RiskVerdict { pass: boolean; reasons: string[] }

export function checkRisk(
  settings: RiskSettings,
  day: RiskDayState,
  consecutiveLosses: number,
  cooldownActive: boolean,
): RiskVerdict {
  const reasons: string[] = [];
  if (!settings.enabled) return { pass: true, reasons: ['Risk manager disabled in settings'] };
  if (cooldownActive) reasons.push('Loss-streak cooldown is active — pause or explicitly continue');
  if (day.signalsToday >= settings.maxSignalsPerDay)
    reasons.push(`Daily signal limit reached (${day.signalsToday}/${settings.maxSignalsPerDay})`);
  if (day.lossesToday >= settings.maxLossesPerDay)
    reasons.push(`Daily loss limit reached (${day.lossesToday}/${settings.maxLossesPerDay}) — stop for today`);
  if (consecutiveLosses >= settings.maxConsecutiveLosses)
    reasons.push(`${consecutiveLosses} losses in a row (limit ${settings.maxConsecutiveLosses})`);
  return reasons.length === 0
    ? { pass: true, reasons: [`PASS — ${day.signalsToday}/${settings.maxSignalsPerDay} signals, ${day.lossesToday}/${settings.maxLossesPerDay} losses today`] }
    : { pass: false, reasons };
}

const RISK_SETTINGS_KEY = 'frk_risk_settings';
const RISK_DAY_KEY = 'frk_risk_day';

export function loadRiskSettings(): RiskSettings {
  try {
    const raw = localStorage.getItem(RISK_SETTINGS_KEY);
    if (raw) return { ...DEFAULT_RISK_SETTINGS, ...JSON.parse(raw) };
  } catch { /* ignore */ }
  return { ...DEFAULT_RISK_SETTINGS };
}

export function saveRiskSettings(s: RiskSettings): void {
  try { localStorage.setItem(RISK_SETTINGS_KEY, JSON.stringify(s)); } catch { /* ignore */ }
}

export function loadRiskDay(): RiskDayState {
  try {
    const raw = localStorage.getItem(RISK_DAY_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as RiskDayState;
      if (parsed.date === todayKey()) return parsed;
    }
  } catch { /* ignore */ }
  return freshRiskDay();
}

export function saveRiskDay(d: RiskDayState): void {
  try { localStorage.setItem(RISK_DAY_KEY, JSON.stringify(d)); } catch { /* ignore */ }
}

/* ---------------- Alerts (trader-alerts adapted) ---------------- */

/** Notify only if the user already granted permission. Never prompts here. */
export function notifyAlert(title: string, body: string): void {
  try {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification(title, { body });
    }
    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) navigator.vibrate(120);
  } catch { /* ignore */ }
}
