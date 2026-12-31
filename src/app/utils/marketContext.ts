/**
 * Whole-market + economic-news context, checked BEFORE a signal is
 * finalized. Honest rules only: real basket candles (Twelve Data via
 * the backend), real ForexFactory weekly calendar events, and an
 * explicit "unavailable" state instead of invented news.
 */
import { emaSeries, type Candle, type SignalAnalysis } from './traderTools.ts';

export const MARKET_BASKET = [
  'EUR/USD', 'GBP/USD', 'USD/JPY', 'AUD/USD', 'USD/CAD', 'USD/CHF', 'NZD/USD',
] as const;

export interface PairContext {
  pair: string;
  trend: 'UP' | 'DOWN' | 'FLAT';
  /** % change over the last 6 candles. */
  momentumPct: number;
  /** Average candle range as % of price (volatility proxy). */
  volatilityPct: number;
}

export interface NewsEvent {
  title: string;
  currency: string;
  impact: string;
  /** ISO time (UTC) */
  time: string;
  minutesUntil: number;
}

export interface MarketContext {
  ok: true;
  pair: string;
  marketBias: string;
  /** -1 (USD very weak) .. +1 (USD very strong) */
  usdStrength: number;
  usdLabel: 'strong' | 'weak' | 'neutral';
  riskMood: 'risk-on' | 'risk-off' | 'neutral';
  volatility: 'low' | 'normal' | 'high' | 'extreme';
  session: string;
  /** Direction pressure on the selected pair from USD strength: -1..+1 */
  pairBiasScore: number;
  pairs: PairContext[];
  news: {
    status: 'ok' | 'unavailable';
    source: string;
    highImpactSoon: NewsEvent[];
    upcoming: NewsEvent[];
  };
  generatedAt: string;
  source: string;
  summary: string;
}

export function analyzePairContext(pair: string, candles: Candle[]): PairContext | null {
  if (candles.length < 25) return null;
  const closes = candles.map((c) => c.close);
  const last = closes[closes.length - 1]!;
  const ema9 = emaSeries(closes, 9).at(-1) ?? last;
  const ema21 = emaSeries(closes, 21).at(-1) ?? last;
  const gapPct = last !== 0 ? ((ema9 - ema21) / last) * 100 : 0;
  const trend = gapPct > 0.005 ? 'UP' : gapPct < -0.005 ? 'DOWN' : 'FLAT';
  const sixAgo = closes[closes.length - 7] ?? last;
  const momentumPct = sixAgo !== 0 ? ((last - sixAgo) / sixAgo) * 100 : 0;
  const recent = candles.slice(-14);
  const volatilityPct = last !== 0
    ? (recent.reduce((s, c) => s + (c.high - c.low), 0) / recent.length / last) * 100
    : 0;
  return { pair, trend, momentumPct, volatilityPct };
}

/** USD direction from one pair: XXX/USD up = USD weak; USD/XXX up = USD strong. */
export function usdScoreForPair(ctx: PairContext): number {
  const [base, quote] = ctx.pair.split('/');
  const sign = base === 'USD' ? 1 : quote === 'USD' ? -1 : 0;
  return sign * ctx.momentumPct;
}

export function computeUsdStrength(pairs: PairContext[]): number {
  const scores = pairs.map(usdScoreForPair).filter((s) => s !== 0);
  if (scores.length === 0) return 0;
  const avg = scores.reduce((a, b) => a + b, 0) / scores.length;
  // ~0.15% average 30-min USD move = full strength.
  return Math.max(-1, Math.min(1, avg / 0.15));
}

export function sessionForUtcHour(hour: number): string {
  if (hour >= 12 && hour < 16) return 'London + New York overlap';
  if (hour >= 7 && hour < 12) return 'London';
  if (hour >= 16 && hour < 21) return 'New York';
  if (hour >= 0 && hour < 7) return 'Asia';
  return 'Off-hours';
}

export interface RawCalendarEvent {
  title?: unknown;
  country?: unknown;
  date?: unknown;
  impact?: unknown;
}

/** Filter calendar events for the pair's currencies: high/medium impact
 * in the last 30 min .. next 60 min. Defensive: bad rows are skipped. */
export function filterNewsEvents(
  raw: unknown,
  currencies: string[],
  nowMs: number,
): { highImpactSoon: NewsEvent[]; upcoming: NewsEvent[] } {
  const highImpactSoon: NewsEvent[] = [];
  const upcoming: NewsEvent[] = [];
  if (!Array.isArray(raw)) return { highImpactSoon, upcoming };
  for (const item of raw as RawCalendarEvent[]) {
    const title = typeof item?.title === 'string' ? item.title.trim() : '';
    const currency = typeof item?.country === 'string' ? item.country.trim().toUpperCase() : '';
    const impact = typeof item?.impact === 'string' ? item.impact.trim() : '';
    const timeMs = typeof item?.date === 'string' ? new Date(item.date).getTime() : NaN;
    if (!title || !currencies.includes(currency) || !Number.isFinite(timeMs)) continue;
    if (impact !== 'High' && impact !== 'Medium') continue;
    const minutesUntil = Math.round((timeMs - nowMs) / 60000);
    if (minutesUntil < -30 || minutesUntil > 60) continue;
    const event: NewsEvent = {
      title, currency, impact,
      time: new Date(timeMs).toISOString(),
      minutesUntil,
    };
    upcoming.push(event);
    if (impact === 'High' && minutesUntil >= -15 && minutesUntil <= 15) highImpactSoon.push(event);
  }
  upcoming.sort((a, b) => a.minutesUntil - b.minutesUntil);
  highImpactSoon.sort((a, b) => Math.abs(a.minutesUntil) - Math.abs(b.minutesUntil));
  return { highImpactSoon, upcoming };
}

export function buildMarketContext(input: {
  pair: string;
  basket: PairContext[];
  newsRaw: unknown | null; // null = fetch failed
  nowMs: number;
}): MarketContext {
  const { pair, basket, nowMs } = input;
  const usdStrength = computeUsdStrength(basket);
  const usdLabel = usdStrength >= 0.3 ? 'strong' : usdStrength <= -0.3 ? 'weak' : 'neutral';
  const aud = basket.find((p) => p.pair === 'AUD/USD');
  const jpy = basket.find((p) => p.pair === 'USD/JPY');
  const riskScore = (aud?.momentumPct ?? 0) + (jpy?.momentumPct ?? 0);
  const riskMood = riskScore > 0.05 ? 'risk-on' : riskScore < -0.05 ? 'risk-off' : 'neutral';
  const avgVol = basket.length
    ? basket.reduce((s, p) => s + p.volatilityPct, 0) / basket.length
    : 0;
  const volatility = avgVol > 0.12 ? 'extreme' : avgVol > 0.08 ? 'high' : avgVol < 0.03 ? 'low' : 'normal';
  const [base, quote] = pair.split('/');
  const pairBiasScore = base === 'USD' ? usdStrength : quote === 'USD' ? -usdStrength : 0;
  const currencies = [base, quote].filter((c): c is string => Boolean(c));
  const news = input.newsRaw === null
    ? { status: 'unavailable' as const, source: 'ForexFactory calendar', highImpactSoon: [], upcoming: [] }
    : { status: 'ok' as const, source: 'ForexFactory calendar', ...filterNewsEvents(input.newsRaw, currencies, nowMs) };
  const session = sessionForUtcHour(new Date(nowMs).getUTCHours());
  const marketBias = `USD ${usdLabel} · ${riskMood}`;
  const newsText = news.status === 'unavailable'
    ? 'news check unavailable'
    : news.highImpactSoon.length > 0
      ? `⚠ High-impact ${news.highImpactSoon[0]!.currency} news ${news.highImpactSoon[0]!.minutesUntil >= 0 ? `in ${news.highImpactSoon[0]!.minutesUntil} min` : `${Math.abs(news.highImpactSoon[0]!.minutesUntil)} min ago`}`
      : 'no high-impact news';
  return {
    ok: true, pair, marketBias, usdStrength, usdLabel, riskMood, volatility,
    session, pairBiasScore, pairs: basket, news,
    generatedAt: new Date(nowMs).toISOString(),
    source: 'Twelve Data basket + ForexFactory calendar',
    summary: `USD ${usdLabel} · volatility ${volatility} · ${newsText}`,
  };
}

/**
 * Apply whole-market + news rules to a finalized analysis.
 * - High-impact news within 15 min (before/after) → NO_TRADE.
 * - Extreme volatility + weak setup/confidence → NO_TRADE.
 * - Market bias strongly against direction → NO_TRADE if confidence
 *   is not strong, otherwise confidence downgraded by 5.
 * News unavailable never blocks; it is only labelled.
 */
export function applyMarketContext(
  analysis: SignalAnalysis,
  context: MarketContext | null,
): SignalAnalysis {
  if (!context) {
    return { ...analysis, reasons: [...analysis.reasons, 'Market/news check unavailable — signal from pair data only'] };
  }
  const reasons = [...analysis.reasons, `Market: ${context.summary} · ${context.session} session`];
  let direction = analysis.direction;
  let confidence = analysis.confidence;

  if (direction !== 'NO_TRADE' && context.news.highImpactSoon.length > 0) {
    const e = context.news.highImpactSoon[0]!;
    direction = 'NO_TRADE';
    reasons.push(`High-impact ${e.currency} news (${e.title}) ${e.minutesUntil >= 0 ? `in ${e.minutesUntil} min` : `${Math.abs(e.minutesUntil)} min ago`} — NO TRADE around news`);
  } else if (direction !== 'NO_TRADE' && context.volatility === 'extreme' && confidence < 65) {
    direction = 'NO_TRADE';
    reasons.push('Extreme market volatility with a weak setup — NO TRADE');
  } else if (direction !== 'NO_TRADE') {
    const against =
      (direction === 'BUY' && context.pairBiasScore <= -0.6) ||
      (direction === 'SELL' && context.pairBiasScore >= 0.6);
    if (against && confidence < 65) {
      direction = 'NO_TRADE';
      reasons.push(`Whole-market bias (${context.marketBias}) strongly against this direction — NO TRADE`);
    } else if (against) {
      confidence = Math.max(50, confidence - 5);
      reasons.push(`Whole-market bias (${context.marketBias}) against direction — confidence reduced`);
    }
  }
  return { ...analysis, direction, confidence, reasons, marketSummary: context.summary };
}

/* ---------------- Toggle (More settings) ---------------- */

const CONTEXT_TOGGLE_KEY = 'frk_market_context_enabled';

export function loadMarketContextEnabled(): boolean {
  try {
    return localStorage.getItem(CONTEXT_TOGGLE_KEY) !== 'off';
  } catch {
    return true;
  }
}

export function saveMarketContextEnabled(enabled: boolean): void {
  try { localStorage.setItem(CONTEXT_TOGGLE_KEY, enabled ? 'on' : 'off'); } catch { /* ignore */ }
}
