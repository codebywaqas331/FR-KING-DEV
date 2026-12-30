import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  canGenerateSignal,
  cooldownIsActive,
  cooldownEnd,
  nextLossStreak,
  nextPopupSeenStreak,
  readApiJson,
  settleSignal,
  shouldShowLossWarning,
  submitLossProtectionChoice,
  syncLossProtection,
  DEFAULT_LOSS_PROTECTION,
} from './lossProtection';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('loss-streak protection rules', () => {
  it('counts three consecutive losses and opens the warning', () => {
    const streak = ['LOSS', 'LOSS', 'LOSS'].reduce(
      (count, result) => nextLossStreak(count, result as 'LOSS'),
      0,
    );

    expect(streak).toBe(3);
    expect(shouldShowLossWarning(true, streak, 3, 0)).toBe(true);
    expect(shouldShowLossWarning(true, streak, 3, 3)).toBe(false);
    expect(shouldShowLossWarning(true, 4, 3, 3)).toBe(true);
  });

  it('resets on a win and leaves refunds and no-trade signals out of the streak', () => {
    expect(nextLossStreak(2, 'WIN')).toBe(0);
    expect(nextPopupSeenStreak(3, 'WIN')).toBe(0);
    expect(nextLossStreak(2, 'REFUND')).toBe(2);
    expect(nextLossStreak(2, 'NO_TRADE')).toBe(2);
    expect(nextPopupSeenStreak(3, 'REFUND')).toBe(3);
  });

  it('settles call, put, and equal-price results correctly', () => {
    expect(settleSignal('BUY', 1.1, 1.1001)).toBe('WIN');
    expect(settleSignal('SELL', 1.1, 1.0999)).toBe('WIN');
    expect(settleSignal('BUY', 1.1, 1.1)).toBe('REFUND');
    expect(settleSignal('NO_TRADE', null, null)).toBe('NO_TRADE');
    expect(settleSignal('BUY', null, 1.1)).toBeNull();
  });

  it('uses the configured cooldown duration', () => {
    const resumesAt = cooldownEnd(1_000, 30);
    expect(resumesAt).toBe(1_801_000);
    expect(cooldownIsActive(resumesAt, resumesAt - 1)).toBe(true);
    expect(cooldownIsActive(resumesAt, resumesAt)).toBe(false);
    expect(canGenerateSignal({ ...DEFAULT_LOSS_PROTECTION, cooldownUntil: resumesAt }, resumesAt - 1)).toBe(false);
    expect(canGenerateSignal({ ...DEFAULT_LOSS_PROTECTION, cooldownUntil: resumesAt }, resumesAt)).toBe(true);
  });

  it('records the user choice through the server API', async () => {
    const state = { ...DEFAULT_LOSS_PROTECTION, popupSeenStreak: 3, continueCount: 1 };
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({ ok: true, state }),
    });
    vi.stubGlobal('fetch', fetchMock);

    await expect(submitLossProtectionChoice('FRK-TEST', 'continue')).resolves.toEqual(state);
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/public/loss-protection/choice',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ licenseKey: 'FRK-TEST', choice: 'continue' }),
      }),
    );
  });

  it('restores persisted streak and popup state from the server on sync', async () => {
    const state = {
      ...DEFAULT_LOSS_PROTECTION,
      lossStreak: 3,
      popupSeenStreak: 0,
      showWarning: true,
    };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      text: async () => JSON.stringify({
        ok: true,
        state,
        recentLosses: [],
        settledCount: 0,
        settlementErrors: [],
      }),
    }));

    await expect(syncLossProtection('FRK-TEST')).resolves.toMatchObject({
      state: { lossStreak: 3, popupSeenStreak: 0, showWarning: true },
    });
  });

  it('reports an HTML API response without leaking a JSON parser error', async () => {
    const response = new Response('<!doctype html><title>Not found</title>', {
      status: 404,
      headers: { 'Content-Type': 'text/html' },
    });

    await expect(readApiJson(response, 'Loss-protection API')).rejects.toThrow(
      'Loss-protection API returned a non-JSON response (HTTP 404). Verify that the API route is deployed.',
    );
  });
});
