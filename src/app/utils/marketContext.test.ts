import { describe, expect, it } from 'vitest';
import {
  analyzePairContext, applyMarketContext, buildMarketContext,
  computeUsdStrength, filterNewsEvents, type PairContext,
} from './marketContext.ts';
import type { Candle, SignalAnalysis } from './traderTools.ts';

const ctx = (pair: string, momentumPct: number, volatilityPct = 0.05): PairContext =>
  ({ pair, trend: momentumPct > 0 ? 'UP' : 'DOWN', momentumPct, volatilityPct });

const basketUsdStrong: PairContext[] = [
  ctx('EUR/USD', -0.12), ctx('GBP/USD', -0.1), ctx('USD/JPY', 0.12),
  ctx('AUD/USD', -0.08), ctx('USD/CAD', 0.09), ctx('USD/CHF', 0.08), ctx('NZD/USD', -0.09),
];

const analysis = (patch: Partial<SignalAnalysis> = {}): SignalAnalysis => ({
  direction: 'BUY', setup: 'RANGE_BREAKOUT', confidence: 60,
  rsi: 58, macd: 0.0001, stochK: 60, maVote: '7/10',
  reasons: ['setup'], lastClose: 1.1, candleTime: '2026-12-31 16:00:00',
  ...patch,
});

describe('whole-market context', () => {
  it('USD strength: XXX/USD down + USD/XXX up = USD strong', () => {
    expect(computeUsdStrength(basketUsdStrong)).toBeGreaterThan(0.5);
    const weak = basketUsdStrong.map((p) => ({ ...p, momentumPct: -p.momentumPct }));
    expect(computeUsdStrength(weak)).toBeLessThan(-0.5);
  });

  it('pair context from candles: trend/momentum/volatility', () => {
    const candles: Candle[] = Array.from({ length: 40 }, (_, i) => {
      const close = 1.1 + i * 0.0002;
      return { datetime: `2026-12-31 15:${String(i).padStart(2, '0')}:00`, open: close, high: close + 0.0005, low: close - 0.0005, close };
    });
    const c = analyzePairContext('EUR/USD', candles);
    expect(c?.trend).toBe('UP');
    expect(c?.momentumPct).toBeGreaterThan(0);
    expect(analyzePairContext('EUR/USD', candles.slice(0, 10))).toBeNull();
  });

  it('builds bias/session/volatility and pair bias sign', () => {
    const now = Date.UTC(2026, 11, 31, 14, 0); // overlap session
    const m = buildMarketContext({ pair: 'EUR/USD', basket: basketUsdStrong, newsRaw: [], nowMs: now });
    expect(m.usdLabel).toBe('strong');
    expect(m.pairBiasScore).toBeLessThan(0); // strong USD = bearish EUR/USD
    expect(m.session).toContain('overlap');
    expect(m.news.status).toBe('ok');
    expect(m.summary).toContain('no high-impact news');
  });
});

describe('news filter', () => {
  const now = Date.UTC(2026, 11, 31, 16, 0);
  const raw = [
    { title: 'CPI m/m', country: 'USD', date: new Date(now + 12 * 60000).toISOString(), impact: 'High' },
    { title: 'FOMC', country: 'USD', date: new Date(now - 10 * 60000).toISOString(), impact: 'High' },
    { title: 'Retail Sales', country: 'EUR', date: new Date(now + 45 * 60000).toISOString(), impact: 'Medium' },
    { title: 'Old News', country: 'USD', date: new Date(now - 50 * 60000).toISOString(), impact: 'High' },
    { title: 'GBP News', country: 'GBP', date: new Date(now + 5 * 60000).toISOString(), impact: 'High' },
    { title: 'Low News', country: 'USD', date: new Date(now + 5 * 60000).toISOString(), impact: 'Low' },
    { title: 'Broken', country: 'USD', date: 'not-a-date', impact: 'High' },
  ];
  it('high impact within 15 min for pair currencies only', () => {
    const { highImpactSoon, upcoming } = filterNewsEvents(raw, ['EUR', 'USD'], now);
    expect(highImpactSoon.map((e) => e.title).sort()).toEqual(['CPI m/m', 'FOMC']);
    expect(upcoming.map((e) => e.title)).toContain('Retail Sales');
    expect(upcoming.map((e) => e.title)).not.toContain('GBP News');
  });
  it('non-array calendar = no events, never invented', () => {
    expect(filterNewsEvents(null, ['USD'], now)).toEqual({ highImpactSoon: [], upcoming: [] });
    expect(filterNewsEvents('garbage', ['USD'], now).upcoming).toEqual([]);
  });
});

describe('context decision rules', () => {
  const now = Date.UTC(2026, 11, 31, 16, 0);
  it('high-impact news soon → NO_TRADE', () => {
    const m = buildMarketContext({
      pair: 'EUR/USD', basket: basketUsdStrong, nowMs: now,
      newsRaw: [{ title: 'CPI m/m', country: 'USD', date: new Date(now + 12 * 60000).toISOString(), impact: 'High' }],
    });
    const out = applyMarketContext(analysis(), m);
    expect(out.direction).toBe('NO_TRADE');
    expect(out.reasons.join(' ')).toContain('High-impact USD news');
  });

  it('news unavailable → proceeds, labelled, not blocked', () => {
    const m = buildMarketContext({ pair: 'EUR/USD', basket: basketUsdStrong, newsRaw: null, nowMs: now });
    expect(m.news.status).toBe('unavailable');
    const out = applyMarketContext(analysis({ direction: 'SELL', confidence: 70 }), m);
    expect(out.direction).toBe('SELL');
    expect(out.marketSummary).toContain('news check unavailable');
  });

  it('context null → proceeds with unavailable label', () => {
    const out = applyMarketContext(analysis(), null);
    expect(out.direction).toBe('BUY');
    expect(out.reasons.join(' ')).toContain('unavailable');
  });

  it('bias strongly against weak BUY → NO_TRADE; strong BUY downgraded', () => {
    const m = buildMarketContext({ pair: 'EUR/USD', basket: basketUsdStrong, newsRaw: [], nowMs: now });
    expect(m.pairBiasScore).toBeLessThanOrEqual(-0.6);
    expect(applyMarketContext(analysis({ confidence: 60 }), m).direction).toBe('NO_TRADE');
    const strong = applyMarketContext(analysis({ confidence: 72 }), m);
    expect(strong.direction).toBe('BUY');
    expect(strong.confidence).toBe(67);
  });

  it('extreme volatility + weak confidence → NO_TRADE', () => {
    const wild = basketUsdStrong.map((p) => ({ ...p, volatilityPct: 0.2 }));
    const m = buildMarketContext({ pair: 'USD/JPY', basket: wild, newsRaw: [], nowMs: now });
    expect(m.volatility).toBe('extreme');
    expect(applyMarketContext(analysis({ confidence: 58 }), m).direction).toBe('NO_TRADE');
  });
});
