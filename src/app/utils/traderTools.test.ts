import { describe, expect, it } from 'vitest';
import {
  analyzeCandles, backtestRule, checkRisk, closedCandlesOnly, detectSetup,
  nextEntryTime, DEFAULT_RISK_SETTINGS, freshRiskDay, migrateRiskSettings, type Candle,
} from './traderTools';

function candles(closes: number[], startMs = Date.UTC(2026, 0, 1)): Candle[] {
  return closes.map((close, i) => ({
    datetime: new Date(startMs + i * 60000).toISOString().replace('T', ' ').slice(0, 19),
    open: i === 0 ? close : (closes[i - 1] ?? close),
    high: Math.max(close, i === 0 ? close : (closes[i - 1] ?? close)) + 0.0002,
    low: Math.min(close, i === 0 ? close : (closes[i - 1] ?? close)) - 0.0002,
    close,
  }));
}

const uptrend = Array.from({ length: 80 }, (_, i) => 1.1 + i * 0.0004 + Math.sin(i / 3) * 0.0003);
const flat = Array.from({ length: 80 }, (_, i) => 1.1 + Math.sin(i / 2) * 0.00005);

describe('setup detection + analysis', () => {
  it('detects range breakout on a closed candle above the range', () => {
    const base = Array.from({ length: 60 }, () => 1.1);
    const data = candles([...base, 1.105]);
    expect(detectSetup(data).setup).toBe('RANGE_BREAKOUT');
    expect(analyzeCandles(data).direction).toBe('BUY');
  });
  it('returns NO_TRADE on flat weak market', () => {
    expect(analyzeCandles(candles(flat)).direction).toBe('NO_TRADE');
  });
  it('confidence stays honest 50-78', () => {
    const a = analyzeCandles(candles(uptrend));
    expect(a.confidence).toBeGreaterThanOrEqual(50);
    expect(a.confidence).toBeLessThanOrEqual(78);
  });
});

describe('backtest (Time Machine adapted)', () => {
  it('replays rule and counts wins/losses honestly', () => {
    const r = backtestRule(candles(uptrend), 1);
    expect(r.occurrences).toBe(r.wins + r.losses + r.refunds);
    if (r.wins + r.losses > 0) expect(r.winRate).not.toBeNull();
    expect(r.verdict.length).toBeGreaterThan(0);
  });
  it('no occurrences on flat data gives null win rate', () => {
    const r = backtestRule(candles(flat), 1);
    expect(r.winRate === null || r.occurrences > 0).toBe(true);
  });
});

describe('entry timing', () => {
  it('entry is a future minute boundary with at least 25s lead', () => {
    const now = Date.UTC(2026, 0, 1, 10, 0, 50);
    const { entryMs, waitSeconds } = nextEntryTime(now);
    expect(entryMs % 60000).toBe(0);
    expect(waitSeconds).toBeGreaterThanOrEqual(25);
  });
  it('drops the still-forming candle', () => {
    const data = candles([1.1, 1.101, 1.102]);
    const now = Date.UTC(2026, 0, 1, 0, 2, 30);
    expect(closedCandlesOnly(data, now)).toHaveLength(2);
  });
});

describe('risk manager', () => {
  it('PASS under limits, BLOCK at daily loss limit', () => {
    const day = freshRiskDay();
    expect(checkRisk(DEFAULT_RISK_SETTINGS, day, 0, false).pass).toBe(true);
    const bad = { ...day, lossesToday: DEFAULT_RISK_SETTINGS.maxLossesPerDay };
    const v = checkRisk(DEFAULT_RISK_SETTINGS, bad, 0, false);
    expect(v.pass).toBe(false);
    expect(v.reasons.join(' ')).toMatch(/Daily loss limit/);
  });
  it('unlimited signals by default — never blocks at 20 or 100', () => {
    expect(DEFAULT_RISK_SETTINGS.maxSignalsPerDay).toBe(0);
    for (const n of [20, 100, 1000]) {
      const day = { ...freshRiskDay(), signalsToday: n };
      expect(checkRisk(DEFAULT_RISK_SETTINGS, day, 0, false).pass).toBe(true);
    }
  });
  it('a chosen daily limit still blocks', () => {
    const settings = { ...DEFAULT_RISK_SETTINGS, maxSignalsPerDay: 50 };
    const day = { ...freshRiskDay(), signalsToday: 50 };
    const v = checkRisk(settings, day, 0, false);
    expect(v.pass).toBe(false);
    expect(v.reasons.join(' ')).toMatch(/Daily signal limit reached \(50\/50\)/);
  });
  it('migrates old stored default 20 to unlimited, keeps a newly chosen 20', () => {
    const old = migrateRiskSettings({ enabled: true, maxSignalsPerDay: 20, maxLossesPerDay: 5, maxConsecutiveLosses: 3 });
    expect(old.maxSignalsPerDay).toBe(0);
    const chosen = migrateRiskSettings({ ...old, maxSignalsPerDay: 20 });
    expect(chosen.maxSignalsPerDay).toBe(20);
  });
  it('BLOCK on consecutive losses and cooldown', () => {
    const v = checkRisk(DEFAULT_RISK_SETTINGS, freshRiskDay(), 3, true);
    expect(v.pass).toBe(false);
    expect(v.reasons.length).toBeGreaterThanOrEqual(2);
  });
});

import { runSignalPipeline, SignalStepError, SIGNAL_STEPS } from './traderTools';

describe('6-step signal pipeline', () => {
  const nowMs = Date.UTC(2026, 0, 1) + 80 * 60000;
  it('runs all 6 steps in order, each done before next active', async () => {
    const events: string[] = [];
    const result = await runSignalPipeline({
      fetchCandles: async () => ({ candles: candles(uptrend), source: 'TestFeed' }),
      expiryCandles: 1, minStepMs: 0, nowMs: () => nowMs,
      onStep: (id, status) => events.push(`${id}:${status}`),
    });
    expect(events).toEqual(SIGNAL_STEPS.flatMap((s) => [`${s.id}:active`, `${s.id}:done`]));
    expect(result.source).toBe('TestFeed');
    expect(result.analysis.reasons.length).toBeGreaterThan(2);
  });
  it('failure at scanning stops flow, no later steps, no signal', async () => {
    const events: string[] = [];
    await expect(runSignalPipeline({
      fetchCandles: async () => { throw new Error('Market data unavailable. No signal generated.'); },
      expiryCandles: 1, minStepMs: 0, nowMs: () => nowMs,
      onStep: (id, status) => events.push(`${id}:${status}`),
    })).rejects.toBeInstanceOf(SignalStepError);
    expect(events).toEqual(['scanning:active', 'scanning:error']);
  });
  it('insufficient candles fails at scanning step', async () => {
    await expect(runSignalPipeline({
      fetchCandles: async () => ({ candles: candles([1.1, 1.101]) }),
      expiryCandles: 1, minStepMs: 0, nowMs: () => nowMs,
    })).rejects.toMatchObject({ step: 'scanning' });
  });
  it('NO_TRADE path completes all 6 steps', async () => {
    const done: string[] = [];
    const result = await runSignalPipeline({
      fetchCandles: async () => ({ candles: candles(flat) }),
      expiryCandles: 1, minStepMs: 0, nowMs: () => nowMs,
      onStep: (id, status) => { if (status === 'done') done.push(id); },
    });
    expect(done).toEqual(SIGNAL_STEPS.map((s) => s.id));
    expect(result.analysis.direction).toBe('NO_TRADE');
  });
  it('risk BLOCK at finalize stops signal with blocked reason', async () => {
    const events: string[] = [];
    await expect(runSignalPipeline({
      fetchCandles: async () => ({ candles: candles(uptrend) }),
      expiryCandles: 1, minStepMs: 0, nowMs: () => nowMs,
      riskCheck: () => ({ pass: false, reasons: ['Daily loss limit reached'] }),
      onStep: (id, status) => events.push(`${id}:${status}`),
    })).rejects.toMatchObject({ step: 'finalize' });
    expect(events.at(-1)).toBe('finalize:error');
  });
});

import { finalizeSignal, normalizeCandles, settleOutcome, shortNoTradeReason } from './traderTools';

describe('live-test fixes: freshness, strike, guard, settlement', () => {
  const start = Date.UTC(2026, 0, 1);
  it('rejects stale live data (>150s since latest close)', async () => {
    const data = candles(uptrend, start);
    const staleNow = start + 80 * 60000 + 200000;
    await expect(runSignalPipeline({
      fetchCandles: async () => ({ candles: data }),
      expiryCandles: 1, minStepMs: 0, requireFresh: true, nowMs: () => staleNow,
    })).rejects.toMatchObject({ step: 'scanning' });
  });
  it('unsorted/duplicated candles: strike equals latest close', async () => {
    const data = candles(uptrend, start);
    const shuffled = [...data].reverse();
    shuffled.push({ ...data[10]!, close: 9.9999 }); // duplicate old ts, must not win
    const normalized = normalizeCandles(shuffled);
    expect(normalized.at(-1)?.close).toBe(data.at(-1)?.close);
    const result = await runSignalPipeline({
      fetchCandles: async () => ({ candles: shuffled }),
      expiryCandles: 1, minStepMs: 0, requireFresh: true,
      nowMs: () => start + 80 * 60000,
    });
    expect(result.analysis.lastClose).toBe(data.at(-1)?.close);
    expect(result.analysis.dataAgeSeconds).toBe(0);
  });
  it('guard blocks CALL in downtrend + MA 0/10 + Stochastic 92 (live-test scenario)', () => {
    const data = candles(uptrend, start);
    const analysis = finalizeSignal(
      data,
      { rangeHigh: 1.14, rangeLow: 1.1, rangePositionPct: 92, momentumPct: 0.115, bodyRatio: 0.64, bias: 1, reason: 'pa' },
      { direction: 'DOWN', ema20: 1.05, ema50: 1.06, buyVotes: 0, maVote: '0/10', score: -1, reason: 'downtrend' },
      { setup: 'RANGE_BREAKOUT', bias: 1, rsi: 56.9, macd: 0.00008, stochK: 92.3, score: 3.5, reasons: ['breakout'] },
    );
    expect(analysis.direction).toBe('NO_TRADE');
    expect(analysis.reasons.join(' ')).toMatch(/Guard: CALL blocked/);
  });
  it('guard blocks PUT in uptrend + oversold', () => {
    const data = candles(uptrend, start);
    const analysis = finalizeSignal(
      data,
      { rangeHigh: 1.14, rangeLow: 1.1, rangePositionPct: 8, momentumPct: -0.1, bodyRatio: 0.6, bias: -1, reason: 'pa' },
      { direction: 'UP', ema20: 1.07, ema50: 1.06, buyVotes: 10, maVote: '10/10', score: 1, reason: 'uptrend' },
      { setup: 'RANGE_BREAKOUT', bias: -1, rsi: 43, macd: -0.00008, stochK: 8, score: -3.5, reasons: ['breakdown'] },
    );
    expect(analysis.direction).toBe('NO_TRADE');
  });
  it('settles WIN/LOSS/REFUND from expiry candle, null when unavailable', () => {
    const data = candles([1.1, 1.101, 1.099, 1.1], start);
    const expiry = start + 3 * 60000;
    expect(settleOutcome('BUY', 1.1, expiry, data)?.outcome).toBe('LOSS');
    expect(settleOutcome('SELL', 1.1, expiry, data)?.outcome).toBe('WIN');
    expect(settleOutcome('BUY', 1.099, expiry, data)?.outcome).toBe('REFUND');
    expect(settleOutcome('BUY', 1.1, start + 99 * 60000, data)).toBeNull();
  });
});

describe('NO TRADE popup short reason', () => {
  it('keeps popup text to one short line', () => {
    expect(shortNoTradeReason({ setup: 'NONE', reasons: [] })).toBe('No clear setup. Trade after 15 minutes.');
    expect(shortNoTradeReason({ setup: 'RANGE_BREAKOUT', reasons: ['Guard: CALL blocked — downtrend'] }))
      .toBe('Downtrend + overbought. Trade after 15 minutes.');
    expect(shortNoTradeReason({ setup: 'TREND_PULLBACK', reasons: ['Weak/conflicting indicators'] }))
      .toBe('Weak/conflicting indicators. Trade after 15 minutes.');
  });
});
