import { describe, expect, it } from 'vitest';
import {
  analyzeCandles, backtestRule, checkRisk, closedCandlesOnly, detectSetup,
  nextEntryTime, DEFAULT_RISK_SETTINGS, freshRiskDay, type Candle,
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
