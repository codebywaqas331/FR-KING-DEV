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
  volume?: number | undefined;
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
  /** Seconds since the latest closed candle finished (set by pipeline). */
  dataAgeSeconds?: number;
  /** Whole-market + news one-liner (set when context check ran). */
  marketSummary?: string;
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

/** Parse a candle datetime as UTC ms. Twelve Data returns UTC when
 * timezone=UTC is requested; strings may be "YYYY-MM-DD HH:mm:ss". */
export function candleTimeMs(datetime: string): number {
  const normalized = datetime.includes('T') ? datetime : datetime.replace(' ', 'T');
  return new Date(/[zZ]|[+-]\d{2}:?\d{2}$/.test(normalized) ? normalized : `${normalized}Z`).getTime();
}

/** Sort ascending by time and dedupe (keep last per timestamp).
 * Provider order must never be trusted: an unsorted/duplicated feed
 * previously let an older candle pose as the latest close (stale strike). */
export function normalizeCandles(candles: Candle[]): Candle[] {
  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    const t = candleTimeMs(c.datetime);
    if (!Number.isFinite(t)) continue;
    if (![c.open, c.high, c.low, c.close].every(Number.isFinite)) continue;
    byTime.set(t, c);
  }
  return [...byTime.entries()].sort((a, b) => a[0] - b[0]).map(([, c]) => c);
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

  let direction: SignalAnalysis['direction'] =
    setup === 'NONE' || Math.abs(score) < 2 ? 'NO_TRADE' : score > 0 ? 'BUY' : 'SELL';
  // Direction sanity guard: never CALL into a strong downtrend with
  // overbought stochastic (live-test failure), mirror for PUT.
  if (direction === 'BUY' && ema20 < ema50 && buyVotes <= 2 && k > 85) {
    direction = 'NO_TRADE';
    reasons.push(`Guard: CALL blocked — downtrend, MA consensus ${buyVotes}/10, Stochastic %K ${k.toFixed(0)} overbought`);
  }
  if (direction === 'SELL' && ema20 > ema50 && buyVotes >= 8 && k < 15) {
    direction = 'NO_TRADE';
    reasons.push(`Guard: PUT blocked — uptrend, MA consensus ${buyVotes}/10, Stochastic %K ${k.toFixed(0)} oversold`);
  }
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
  return normalizeCandles(candles).filter((c) => candleTimeMs(c.datetime) + 60000 <= nowMs);
}

/** Settle a signal against real candles at/after expiry. Returns null
 * when no candle closing at/after expiry is available yet — the caller
 * must show "result pending", never invent an outcome. */
export function settleOutcome(
  direction: 'BUY' | 'SELL' | 'NO_TRADE',
  strikePrice: number,
  expiryMs: number,
  candles: Candle[],
): { outcome: 'WIN' | 'LOSS' | 'REFUND'; exitPrice: number; exitCandleTime: string } | null {
  if (direction === 'NO_TRADE' || !Number.isFinite(strikePrice)) return null;
  const sorted = normalizeCandles(candles);
  const exit = sorted.find((c) => candleTimeMs(c.datetime) + 60000 >= expiryMs);
  if (!exit) return null;
  if (exit.close === strikePrice)
    return { outcome: 'REFUND', exitPrice: exit.close, exitCandleTime: exit.datetime };
  const won = direction === 'BUY' ? exit.close > strikePrice : exit.close < strikePrice;
  return { outcome: won ? 'WIN' : 'LOSS', exitPrice: exit.close, exitCandleTime: exit.datetime };
}

/* ---------------- Risk manager (trader-risk adapted) ---------------- */

export interface RiskSettings {
  enabled: boolean;
  /** 0 = unlimited (default). A positive number caps signals per day. */
  maxSignalsPerDay: number;
  settingsVersion?: number;
  maxLossesPerDay: number;
  maxConsecutiveLosses: number;
}

export interface RiskDayState {
  date: string; // YYYY-MM-DD local
  signalsToday: number;
  lossesToday: number;
  winsToday: number;
}

export const RISK_SETTINGS_VERSION = 2;

export const DEFAULT_RISK_SETTINGS: RiskSettings = {
  enabled: true,
  maxSignalsPerDay: 0, // unlimited by default
  settingsVersion: RISK_SETTINGS_VERSION,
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
  if (settings.maxSignalsPerDay > 0 && day.signalsToday >= settings.maxSignalsPerDay)
    reasons.push(`Daily signal limit reached (${day.signalsToday}/${settings.maxSignalsPerDay})`);
  if (day.lossesToday >= settings.maxLossesPerDay)
    reasons.push(`Daily loss limit reached (${day.lossesToday}/${settings.maxLossesPerDay}) — stop for today`);
  if (consecutiveLosses >= settings.maxConsecutiveLosses)
    reasons.push(`${consecutiveLosses} losses in a row (limit ${settings.maxConsecutiveLosses})`);
  return reasons.length === 0
    ? { pass: true, reasons: [`PASS — ${day.signalsToday}/${settings.maxSignalsPerDay > 0 ? settings.maxSignalsPerDay : '∞'} signals, ${day.lossesToday}/${settings.maxLossesPerDay} losses today`] }
    : { pass: false, reasons };
}

const RISK_SETTINGS_KEY = 'frk_risk_settings';
const RISK_DAY_KEY = 'frk_risk_day';

export function migrateRiskSettings(parsed: Partial<RiskSettings>): RiskSettings {
  const merged: RiskSettings = { ...DEFAULT_RISK_SETTINGS, ...parsed };
  // v1 default was 20 signals/day and blocked users at 20/20. Anyone still
  // on the old default (no version marker) moves to unlimited. A limit the
  // user picks after this update is stored with the new version and kept.
  if ((parsed.settingsVersion ?? 1) < RISK_SETTINGS_VERSION && parsed.maxSignalsPerDay === 20) {
    merged.maxSignalsPerDay = 0;
  }
  merged.settingsVersion = RISK_SETTINGS_VERSION;
  return merged;
}

export function loadRiskSettings(): RiskSettings {
  try {
    const raw = localStorage.getItem(RISK_SETTINGS_KEY);
    if (raw) {
      const migrated = migrateRiskSettings(JSON.parse(raw) as Partial<RiskSettings>);
      saveRiskSettings(migrated); // persist migration so 20/20 block is gone for good
      return migrated;
    }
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

/* ------------- 6-step signal generation pipeline ------------- */
/**
 * Generation runs 6 real steps in order, each awaited before the
 * next starts, so the checklist UI reflects actual work:
 *  1 scanning   — fetch + validate real candles (count/freshness)
 *  2 priceAction— range position, momentum, body/wick structure
 *  3 trend      — EMA alignment, MA votes, trend strength
 *  4 patterns   — scanner setup + RSI/MACD/Stochastic vote
 *  5 backtest   — replay rule on recent candles, honest odds
 *  6 finalize   — combine into CALL/PUT/NO_TRADE + risk PASS/BLOCK
 * A short minimum display per step (default 300ms) is only for
 * checklist readability, in addition to the real computation.
 * Any step failure stops the flow: no signal, no fake fallback.
 */

export type SignalStepId =
  | 'scanning' | 'priceAction' | 'trend' | 'patterns' | 'backtest' | 'finalize';

export const SIGNAL_STEPS: { id: SignalStepId; title: string }[] = [
  { id: 'scanning', title: 'Scanning Market Data' },
  { id: 'priceAction', title: 'Analyzing Price Action' },
  { id: 'trend', title: 'Checking Market Trends' },
  { id: 'patterns', title: 'Detecting Patterns' },
  { id: 'backtest', title: 'Backtesting Setups' },
  { id: 'finalize', title: 'Finalizing Signal' },
];

export type SignalStepStatus = 'active' | 'done' | 'error';
export type SignalStepCallback = (id: SignalStepId, status: SignalStepStatus, detail?: string) => void;

export class SignalStepError extends Error {
  step: SignalStepId;
  constructor(step: SignalStepId, message: string) {
    super(message);
    this.step = step;
  }
}

export interface PriceActionResult {
  rangeHigh: number;
  rangeLow: number;
  /** 0 = at range low, 100 = at range high (last 20 closed candles). */
  rangePositionPct: number;
  /** % change over last 5 closed candles. */
  momentumPct: number;
  /** Average body size vs full range, last 10 candles (0-1). */
  bodyRatio: number;
  bias: 1 | -1 | 0;
  reason: string;
}

export function analyzePriceAction(candles: Candle[]): PriceActionResult {
  const last = candles[candles.length - 1]!;
  const range = candles.slice(-20);
  const rangeHigh = Math.max(...range.map((c) => c.high));
  const rangeLow = Math.min(...range.map((c) => c.low));
  const width = rangeHigh - rangeLow;
  const rangePositionPct = width > 0 ? ((last.close - rangeLow) / width) * 100 : 50;
  const fiveAgo = candles[candles.length - 6]?.close ?? last.close;
  const momentumPct = fiveAgo !== 0 ? ((last.close - fiveAgo) / fiveAgo) * 100 : 0;
  const recent = candles.slice(-10);
  const bodyRatio = recent.reduce((sum, c) => {
    const full = c.high - c.low;
    return sum + (full > 0 ? Math.abs(c.close - c.open) / full : 0);
  }, 0) / Math.max(1, recent.length);
  const bias: 1 | -1 | 0 = momentumPct > 0.01 ? 1 : momentumPct < -0.01 ? -1 : 0;
  const reason =
    `Price at ${rangePositionPct.toFixed(0)}% of 20-candle range, ` +
    `5-candle momentum ${momentumPct >= 0 ? '+' : ''}${momentumPct.toFixed(3)}%, ` +
    `candle bodies ${(bodyRatio * 100).toFixed(0)}% of range`;
  return { rangeHigh, rangeLow, rangePositionPct, momentumPct, bodyRatio, bias, reason };
}

export interface TrendResult {
  direction: 'UP' | 'DOWN' | 'FLAT';
  ema20: number;
  ema50: number;
  buyVotes: number;
  maVote: string;
  score: number;
  reason: string;
}

export function analyzeTrend(candles: Candle[]): TrendResult {
  const closes = candles.map((c) => c.close);
  const last = candles[candles.length - 1]!;
  const ema20 = emaSeries(closes, 20).at(-1) ?? last.close;
  const ema50 = emaSeries(closes, 50).at(-1) ?? last.close;
  const maPeriods = [5, 8, 10, 12, 15, 20, 26, 30, 40, 50];
  let buyVotes = 0;
  for (const p of maPeriods) {
    const m = sma(closes, p);
    if (m !== null && last.close > m) buyVotes++;
  }
  const score = ema20 > ema50 ? 1 : ema20 < ema50 ? -1 : 0;
  const direction = score > 0 ? 'UP' : score < 0 ? 'DOWN' : 'FLAT';
  return {
    direction, ema20, ema50, buyVotes,
    maVote: score >= 0 ? `${buyVotes}/10` : `${10 - buyVotes}/10`,
    score,
    reason: score > 0
      ? `EMA20 above EMA50 (uptrend), ${buyVotes}/10 MAs below price`
      : score < 0
        ? `EMA20 below EMA50 (downtrend), ${10 - buyVotes}/10 MAs above price`
        : 'EMA20 equals EMA50 (flat trend)',
  };
}

export interface PatternResult {
  setup: SetupKind;
  bias: 1 | -1 | 0;
  rsi: number;
  macd: number;
  stochK: number;
  score: number;
  reasons: string[];
}

export function detectPatterns(candles: Candle[]): PatternResult {
  const closes = candles.map((c) => c.close);
  const r = rsi(closes);
  const hist = macdHistogram(closes);
  const k = stochasticK(candles);
  const { setup, bias, reason } = detectSetup(candles);
  let score = bias * 2;
  const reasons = [reason];
  if (hist > 0) { score += 1; reasons.push('MACD histogram positive'); }
  else if (hist < 0) { score -= 1; reasons.push('MACD histogram negative'); }
  if (r > 55 && r < 72) { score += 0.5; reasons.push(`RSI ${r.toFixed(0)} bullish zone`); }
  else if (r < 45 && r > 28) { score -= 0.5; reasons.push(`RSI ${r.toFixed(0)} bearish zone`); }
  reasons.push(`Stochastic %K ${k.toFixed(0)}`);
  return { setup, bias, rsi: r, macd: hist, stochK: k, score, reasons };
}

/** Step 6: combine step outputs into the final honest signal. */
export function finalizeSignal(
  candles: Candle[],
  priceAction: PriceActionResult,
  trend: TrendResult,
  patterns: PatternResult,
): SignalAnalysis {
  const last = candles[candles.length - 1]!;
  const score = patterns.score + trend.score;
  let direction: SignalAnalysis['direction'] =
    patterns.setup === 'NONE' || Math.abs(score) < 2 ? 'NO_TRADE' : score > 0 ? 'BUY' : 'SELL';
  const guardReasons: string[] = [];
  if (direction === 'BUY' && trend.ema20 < trend.ema50 && trend.buyVotes <= 2 && patterns.stochK > 85) {
    direction = 'NO_TRADE';
    guardReasons.push(`Guard: CALL blocked — downtrend, MA consensus ${trend.buyVotes}/10, Stochastic %K ${patterns.stochK.toFixed(0)} overbought`);
  }
  if (direction === 'SELL' && trend.ema20 > trend.ema50 && trend.buyVotes >= 8 && patterns.stochK < 15) {
    direction = 'NO_TRADE';
    guardReasons.push(`Guard: PUT blocked — uptrend, MA consensus ${trend.buyVotes}/10, Stochastic %K ${patterns.stochK.toFixed(0)} oversold`);
  }
  const confidence = Math.min(78, Math.max(50, Math.round(50 + Math.abs(score) * 6)));
  const reasons = [priceAction.reason, trend.reason, ...patterns.reasons, ...guardReasons];
  if (direction === 'NO_TRADE') reasons.push('Weak/conflicting indicators — NO TRADE, wait for a setup');
  return {
    direction, setup: patterns.setup, confidence,
    rsi: patterns.rsi, macd: patterns.macd, stochK: patterns.stochK,
    maVote: trend.maVote, reasons, lastClose: last.close, candleTime: last.datetime,
  };
}

/** One short line for the NO TRADE popup (guidance text only, no lock). */
export function shortNoTradeReason(analysis: Pick<SignalAnalysis, 'setup' | 'reasons'>): string {
  if (analysis.reasons.some((r) => r.includes('High-impact') && r.includes('news'))) return 'High-impact news soon. Trade after 15 minutes.';
  if (analysis.reasons.some((r) => r.includes('Extreme market volatility'))) return 'Market too volatile. Trade after 15 minutes.';
  if (analysis.reasons.some((r) => r.includes('Whole-market bias') && r.includes('NO TRADE'))) return 'Market against this trade. Trade after 15 minutes.';
  if (analysis.reasons.some((r) => r.includes('CALL blocked'))) return 'Downtrend + overbought. Trade after 15 minutes.';
  if (analysis.reasons.some((r) => r.includes('PUT blocked'))) return 'Uptrend + oversold. Trade after 15 minutes.';
  if (analysis.setup === 'NONE') return 'No clear setup. Trade after 15 minutes.';
  return 'Weak/conflicting indicators. Trade after 15 minutes.';
}

export interface PipelineInput {
  /** Step 1 fetch: returns raw candles + source label from the API. */
  fetchCandles: () => Promise<{ candles: Candle[]; source?: string }>;
  expiryCandles: number;
  /** Live market requires fresh data; OTC underlying may be older. */
  requireFresh?: boolean;
  /** Risk-manager check run at finalize; BLOCK stops the signal. */
  riskCheck?: () => RiskVerdict;
  /** Whole-market + news context, fetched during the trend step.
   * Return null / throw = context unavailable (labelled, not blocking). */
  fetchMarketContext?: () => Promise<import('./marketContext.ts').MarketContext | null>;
  onStep?: SignalStepCallback;
  /** Minimum checklist display per step, ms (readability only). */
  minStepMs?: number;
  nowMs?: () => number;
}

export interface PipelineResult {
  analysis: SignalAnalysis;
  backtest: BacktestResult;
  priceAction: PriceActionResult;
  trend: TrendResult;
  patterns: PatternResult;
  candles: Candle[];
  source?: string | undefined;
  marketContext?: import('./marketContext.ts').MarketContext | null;
}

const yieldToUi = () => new Promise<void>((resolve) => {
  // Race rAF with a timeout: some environments (jsdom, hidden tabs)
  // never fire animation frames, and the pipeline must not hang.
  let settled = false;
  const done = () => { if (!settled) { settled = true; resolve(); } };
  if (typeof requestAnimationFrame !== 'undefined') requestAnimationFrame(done);
  setTimeout(done, 50);
});

export async function runSignalPipeline(input: PipelineInput): Promise<PipelineResult> {
  const minStepMs = input.minStepMs ?? 300;
  const now = input.nowMs ?? Date.now;
  const runStep = async <T>(id: SignalStepId, work: () => Promise<T> | T, detail: (r: T) => string): Promise<T> => {
    input.onStep?.(id, 'active');
    await yieldToUi();
    const started = Date.now();
    try {
      const result = await work();
      const elapsed = Date.now() - started;
      if (elapsed < minStepMs) await new Promise((r) => setTimeout(r, minStepMs - elapsed));
      input.onStep?.(id, 'done', detail(result));
      await yieldToUi();
      return result;
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Step failed. No signal generated.';
      input.onStep?.(id, 'error', message);
      throw err instanceof SignalStepError ? err : new SignalStepError(id, message);
    }
  };

  // 1. Scanning Market Data — fetch + validate real candles.
  const scanned = await runStep('scanning', async () => {
    const { candles: raw, source } = await input.fetchCandles();
    const closed = closedCandlesOnly(raw, now());
    if (closed.length < 60)
      throw new Error('Not enough closed candles (market may be closed). No signal generated.');
    const lastCandle = closed[closed.length - 1]!;
    const lastCloseMs = candleTimeMs(lastCandle.datetime) + 60000;
    const dataAgeSeconds = Math.max(0, Math.round((now() - lastCloseMs) / 1000));
    // Live signals must use a just-closed candle. The old 5-minute
    // window (plus a 60s server cache) let a strike minutes away from
    // the chart through on the live test.
    if (input.requireFresh && dataAgeSeconds > 150)
      throw new Error(`Market data is stale (latest closed candle ${dataAgeSeconds}s old). No signal generated.`);
    return { candles: closed, source, dataAgeSeconds };
  }, (r) => `${r.candles.length} closed candles · data ${r.dataAgeSeconds}s old${r.source ? ` · ${r.source}` : ''}`);

  const candles = scanned.candles;
  // 2. Analyzing Price Action
  const priceAction = await runStep('priceAction', () => analyzePriceAction(candles), (r) => r.reason);
  // 3. Checking Market Trends (+ whole-market & news context)
  let marketContext: import('./marketContext.ts').MarketContext | null = null;
  const trend = await runStep('trend', async () => {
    const t = analyzeTrend(candles);
    if (input.fetchMarketContext) {
      try { marketContext = await input.fetchMarketContext(); }
      catch { marketContext = null; }
    }
    return t;
  }, (r) => marketContext
    ? `${r.reason} · Market: ${marketContext.summary}`
    : input.fetchMarketContext
      ? `${r.reason} · market/news check unavailable`
      : r.reason);
  // 4. Detecting Patterns
  const patterns = await runStep('patterns', () => detectPatterns(candles),
    (r) => `${r.setup.replace(/_/g, ' ')} · RSI ${r.rsi.toFixed(0)} · Stoch %K ${r.stochK.toFixed(0)}`);
  // 5. Backtesting Setups
  const backtest = await runStep('backtest', () => backtestRule(candles, input.expiryCandles),
    (r) => r.occurrences > 0 ? `${r.wins}W/${r.losses}L of ${r.occurrences} similar setups` : r.verdict);
  // 6. Finalizing Signal (+ risk PASS/BLOCK)
  const analysis = await runStep('finalize', async () => {
    if (input.riskCheck) {
      const verdict = input.riskCheck();
      if (!verdict.pass) throw new Error(`RISK BLOCK: ${verdict.reasons.join(' · ')}`);
    }
    const base = finalizeSignal(candles, priceAction, trend, patterns);
    const { applyMarketContext } = await import('./marketContext.ts');
    const finalized = input.fetchMarketContext
      ? applyMarketContext(base, marketContext)
      : base;
    finalized.dataAgeSeconds = scanned.dataAgeSeconds;
    return finalized;
  }, (r) => `${r.direction === 'BUY' ? 'CALL' : r.direction === 'SELL' ? 'PUT' : 'NO TRADE'} · ${r.confidence}% indicator agreement`);

  return { analysis, backtest, priceAction, trend, patterns, candles, source: scanned.source, marketContext };
}
