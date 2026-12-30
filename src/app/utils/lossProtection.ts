export type SignalResult = 'PENDING' | 'WIN' | 'LOSS' | 'REFUND' | 'NO_TRADE';

export interface LossProtectionState {
  enabled: boolean;
  lossLimit: number;
  cooldownMinutes: number;
  lossStreak: number;
  cooldownUntil: number | null;
  popupSeenStreak: number;
  popupCount: number;
  stopCount: number;
  continueCount: number;
  showWarning: boolean;
}

export interface LossProtectionSync {
  state: LossProtectionState;
  recentLosses: Array<{
    pair: string;
    direction: 'BUY' | 'SELL';
    entry: string;
    expiry: string;
    entryPrice: number | null;
    expiryPrice: number | null;
    result: 'LOSS';
  }>;
  settledCount: number;
  settlementErrors: string[];
}

export const DEFAULT_LOSS_PROTECTION: LossProtectionState = {
  enabled: true,
  lossLimit: 3,
  cooldownMinutes: 30,
  lossStreak: 0,
  cooldownUntil: null,
  popupSeenStreak: 0,
  popupCount: 0,
  stopCount: 0,
  continueCount: 0,
  showWarning: false,
};

export async function readApiJson(response: Response, endpoint: string): Promise<Record<string, unknown>> {
  let payload: unknown;
  try {
    payload = JSON.parse(await response.text());
  } catch {
    throw new Error(
      `${endpoint} returned a non-JSON response (HTTP ${response.status}). Verify that the API route is deployed.`,
    );
  }
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error(`${endpoint} returned an invalid response (HTTP ${response.status}).`);
  }
  return payload as Record<string, unknown>;
}

export async function syncLossProtection(licenseKey: string): Promise<LossProtectionSync> {
  const response = await fetch('/api/public/loss-protection/state', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ licenseKey }),
  });
  const data = await readApiJson(response, 'Loss-protection API');
  if (!response.ok || !data['ok']) {
    const error = data['error'];
    throw new Error(
      typeof error === 'string'
        ? error
        : `Loss protection sync failed (HTTP ${response.status}).`,
    );
  }
  return {
    state: data['state'] as LossProtectionState,
    recentLosses: Array.isArray(data['recentLosses'])
      ? (data['recentLosses'] as LossProtectionSync['recentLosses'])
      : [],
    settledCount: Number(data['settledCount']) || 0,
    settlementErrors: Array.isArray(data['settlementErrors'])
      ? data['settlementErrors']
      : [],
  };
}

export async function submitLossProtectionChoice(
  licenseKey: string,
  choice: 'stop' | 'continue',
): Promise<LossProtectionState> {
  const response = await fetch('/api/public/loss-protection/choice', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ licenseKey, choice }),
  });
  const data = await readApiJson(response, 'Loss-protection choice API');
  if (!response.ok || !data['ok']) {
    const error = data['error'];
    throw new Error(
      typeof error === 'string'
        ? error
        : `Could not save your choice (HTTP ${response.status}).`,
    );
  }
  return data['state'] as LossProtectionState;
}

export function settleSignal(
  direction: string,
  entryPrice: number | null,
  expiryPrice: number | null,
): Exclude<SignalResult, 'PENDING'> | null {
  if (direction === 'NO_TRADE') return 'NO_TRADE';
  if (direction !== 'BUY' && direction !== 'SELL') return 'NO_TRADE';
  if (
    entryPrice === null ||
    expiryPrice === null ||
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(expiryPrice) ||
    entryPrice <= 0 ||
    expiryPrice <= 0
  ) {
    return null;
  }
  if (entryPrice === expiryPrice) return 'REFUND';
  return direction === 'BUY'
    ? expiryPrice > entryPrice ? 'WIN' : 'LOSS'
    : expiryPrice < entryPrice ? 'WIN' : 'LOSS';
}

export function nextLossStreak(current: number, result: SignalResult): number {
  if (result === 'WIN') return 0;
  return result === 'LOSS' ? current + 1 : current;
}

export function nextPopupSeenStreak(current: number, result: SignalResult): number {
  return result === 'WIN' ? 0 : current;
}

export function shouldShowLossWarning(
  enabled: boolean,
  lossStreak: number,
  lossLimit: number,
  popupSeenStreak: number,
): boolean {
  return enabled && lossStreak >= lossLimit && lossStreak > popupSeenStreak;
}

export function cooldownEnd(now: number, cooldownMinutes: number): number {
  return now + cooldownMinutes * 60_000;
}

export function cooldownIsActive(cooldownUntil: number | null, now: number): boolean {
  return cooldownUntil !== null && Number.isFinite(cooldownUntil) && cooldownUntil > now;
}

export function canGenerateSignal(state: LossProtectionState, now: number): boolean {
  return !state.showWarning &&
    (!state.enabled || !cooldownIsActive(state.cooldownUntil, now));
}
