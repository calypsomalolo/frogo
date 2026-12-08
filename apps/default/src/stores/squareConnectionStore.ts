/**
 * squareConnectionStore.ts
 *
 * Persists the RESULT of Square connection tests only: last successful test
 * time, environment, business name, location names and IDs, and capability
 * findings.
 *
 * No credential is ever stored here. The Application ID, Access Token and
 * Environment values live only as workspace secrets resolved server-side, so
 * nothing in this store, in localStorage, or in any record can leak them.
 */

import { createPersistentStore } from '@/lib/createPersistentStore';
import { SQUARE_ENVIRONMENT } from '@/lib/squareConnection';
import type { SquareCapabilityCheck } from '@/lib/squareConnection';

type SquareEnvironment = typeof SQUARE_ENVIRONMENT;

export interface SquareLocationSummary {
  id: string;
  name: string;
  status?: string;
  city?: string;
}

export interface SquareConnectionState {
  /** Set only after a successful GET /v2/locations. */
  connected: boolean;
  environment: SquareEnvironment;
  /** ISO timestamp of the last successful test. */
  lastSuccessAt: string | null;
  businessName: string | null;
  /** Every location the account returned. Candidates only, never a scope for reads. */
  locations: SquareLocationSummary[];
  capabilities: SquareCapabilityCheck[];
  /** Sanitized failure reason from the most recent attempt. */
  lastError: string | null;
  /** True when the last failure looked like credentials not yet entered. */
  awaitingCredentials: boolean;
  /**
   * The ONE location Square itself confirmed for Calypso AM Snorkel, set only by
   * the Production verification step. Commission Reports reads this and nothing
   * else, so an unverified Locations list can never scope a sales report.
   */
  verifiedLocation: SquareLocationSummary | null;
  /** ISO timestamp of the last Square-confirmed location check. */
  locationVerifiedAt: string | null;

  recordSuccess: (input: {
    businessName: string | null;
    locations: SquareLocationSummary[];
  }) => void;
  recordLocationVerified: (location: SquareLocationSummary | null) => void;
  recordCapabilities: (checks: SquareCapabilityCheck[]) => void;
  recordFailure: (error: string, awaitingCredentials: boolean) => void;
  reset: () => void;
}

export const useSquareConnectionStore = createPersistentStore<SquareConnectionState>(
  'frogo-os:square-connection',
  (set) => ({
    connected: false,
    environment: SQUARE_ENVIRONMENT,
    lastSuccessAt: null,
    businessName: null,
    locations: [],
    capabilities: [],
    lastError: null,
    awaitingCredentials: true,
    verifiedLocation: null,
    locationVerifiedAt: null,

    /*
     * A plain Locations test proves the token works, not which location is
     * Calypso AM Snorkel, so it never sets verifiedLocation. It also never
     * promotes its list into a read scope.
     */
    recordSuccess: ({ businessName, locations }) =>
      set({
        connected: true,
        lastSuccessAt: new Date().toISOString(),
        businessName,
        locations,
        lastError: null,
        awaitingCredentials: false,
      }),

    recordLocationVerified: (location) =>
      set({
        verifiedLocation: location,
        locationVerifiedAt: location != null ? new Date().toISOString() : null,
      }),

    recordCapabilities: (checks) => set({ capabilities: checks }),

    recordFailure: (error, awaitingCredentials) =>
      set({ connected: false, lastError: error, awaitingCredentials }),

    reset: () =>
      set({
        connected: false,
        lastSuccessAt: null,
        businessName: null,
        locations: [],
        capabilities: [],
        lastError: null,
        awaitingCredentials: true,
        verifiedLocation: null,
        locationVerifiedAt: null,
      }),
  }),
);
