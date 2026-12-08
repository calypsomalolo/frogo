import { createPersistentStore } from '@/lib/createPersistentStore';

/** Default advance-notice windows (days before expiry), in the order shown. */
export const DEFAULT_RENEWAL_ADVANCE_DAYS: readonly number[] = [90, 60, 30];

export type EpirbRenewalSettings = {
  /** Advance-notice windows in days before each registration's expiry. */
  advanceDays: number[];
  setAdvanceDays: (days: number[]) => void;
  resetAdvanceDays: () => void;
};

/**
 * Per-app, configurable EPIRB registration renewal notice windows. Kept in
 * localStorage so an operator's chosen intervals survive a refresh; defaults are
 * the 90/60/30 days the spec requests. Nothing is read from or written to a
 * project here, so a changed setting never fabricates or overwrites data.
 */
export const useEpirbRenewalSettings = createPersistentStore<EpirbRenewalSettings>(
  'frogo:epirb-renewal-settings',
  (set) => ({
    advanceDays: [...DEFAULT_RENEWAL_ADVANCE_DAYS],
    setAdvanceDays: (days) => set({ advanceDays: days }),
    resetAdvanceDays: () => set({ advanceDays: [...DEFAULT_RENEWAL_ADVANCE_DAYS] }),
  }),
);

/**
 * Read the operator's configured notice windows, never a stale import-time
 * snapshot. LocalStorage keys are strings but the store reconciles stale
 * shapes, so re-stringify before JSON parsing.
 */
export function getRenewalAdvanceDays(): number[] {
  try {
    const raw = localStorage.getItem('frogo:epirb-renewal-settings');
    if (!raw) return [...DEFAULT_RENEWAL_ADVANCE_DAYS];
    const parsed = JSON.parse(raw);
    const days = parsed?.state?.advanceDays;
    if (Array.isArray(days) && days.length > 0 && days.every((d: unknown) => typeof d === 'number' && d > 0)) {
      return [...days].sort((a, b) => b - a);
    }
  } catch {
    // Ignore malformed storage; fall through to defaults.
  }
  return [...DEFAULT_RENEWAL_ADVANCE_DAYS];
}
