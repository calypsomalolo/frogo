/**
 * deviceCodesStore.ts
 *
 * Persistent cache of Square device codes and the library's sync state, kept in
 * localStorage so the list and last-sync time survive a hard refresh and an
 * automatic 24-hour refresh never re-fetches unnecessarily.
 *
 * No credential is ever stored here. Device codes are short-lived pairing
 * tokens Square returns read-only; they are never Square credentials, but this
 * store deliberately holds only the fetched records and a sync timestamp, so
 * the browser carries exactly what the library needs to render.
 *
 * The cache now holds both Square-managed records and manual records created
 * by administrators. Square syncs replace only Square-managed records; manual
 * records persist across syncs.
 */

import { createPersistentStore } from '@/lib/createPersistentStore';
import type { SquareDeviceCode, SquareDeviceCodeStatus } from '@/lib/squareConnection';
import { normalizeDeviceCodeStatus } from '@/lib/squareConnection';
import type { DeviceCodeSource } from '@/lib/squareDeviceCodesCloud';

/** One cached device code, flattened for rendering and grouping. */
export interface CachedDeviceCode {
  /** Square device-code id for Square records, or the manual sentinel for manual records. */
  id: string;
  name: string;
  code: string;
  deviceId: string;
  locationId: string;
  status: SquareDeviceCodeStatus | 'MANUAL';
  /** ISO timestamp by which an unpaired code must be used, when Square supplies one. */
  pairBy: string | null;
  pairedAt: string | null;
  /** ISO timestamp of the last successful full sync of this record. */
  syncedAt: string | null;
  usable: boolean;
  /** Whether this record came from Square or was added manually by an admin. */
  source: DeviceCodeSource;
  vessel: string | null;
  trip: string | null;
  /** Friendly location name for Square records; manual records leave this null. */
  locationName?: string | null;
}

/** Maximum age, in ms, after which a cached sync is considered stale. */
const SYNC_MAX_AGE_MS = 24 * 60 * 60 * 1000;

export interface DeviceCodesState {
  codes: CachedDeviceCode[];
  /** Square location_id -> friendly name, refreshed alongside the codes. */
  locationNames: Record<string, string>;
  /** ISO timestamp of the last successful sync. Null before the first sync. */
  lastSyncedAt: string | null;
  /** Sanitized failure reason from the most recent failed sync. */
  lastError: string | null;
  /** True while a sync request is in flight. */
  syncing: boolean;

  /** Replaces the cache from a successful Square read, preserving manual records. */
  recordSync: (input: {
    codes: SquareDeviceCode[];
    locationNames: Record<string, string>;
    syncedAt: string;
  }) => void;
  /** Replaces the entire list (e.g. after reading the shared project directly). */
  setCodes: (input: {
    codes: CachedDeviceCode[];
    locationNames: Record<string, string>;
    lastSyncedAt?: string | null;
    lastError?: string | null;
  }) => void;
  /** Marks a sync attempt started. */
  beginSync: () => void;
  /** Marks a sync attempt failed with a sanitized reason. */
  recordSyncError: (error: string) => void;
}

function toCached(code: SquareDeviceCode, syncedAt: string): CachedDeviceCode {
  const status = normalizeDeviceCodeStatus(code.status);
  /* Usable only when Square reports a clear pairing state AND we have code text.
   * UNKNOWN (an unrecognized status) is never treated as usable or copyable, so
   * no code is ever presented as valid unless Square confirms it is. */
  const usable =
    code.code != null &&
    code.code.trim().length > 0 &&
    (status === 'UNPAIRED' || status === 'PAIRED');
  return {
    id: code.id,
    name: (code.name ?? '').trim() || 'Unnamed device',
    code: code.code ?? '',
    deviceId: code.device_id ?? '',
    locationId: code.location_id ?? '',
    status,
    pairBy: code.pair_by ?? null,
    pairedAt: code.paired_at ?? null,
    syncedAt,
    usable,
    source: 'square',
    vessel: null,
    trip: null,
  };
}

/**
 * Merges incoming Square codes with the existing manual records in state.
 * Square records replace prior Square records by id; manual records are preserved.
 */
function mergeCodes(
  incoming: SquareDeviceCode[],
  syncedAt: string,
  existing: CachedDeviceCode[],
): CachedDeviceCode[] {
  const manual = existing.filter((c) => c.source === 'manual');
  const byId = new Map<string, CachedDeviceCode>();
  for (const code of incoming) {
    if (code.id == null || code.id.length === 0) continue;
    byId.set(code.id, toCached(code, syncedAt));
  }
  return [...Array.from(byId.values()), ...manual];
}

export const useDeviceCodesStore = createPersistentStore<DeviceCodesState>(
  'frogo-os:square-device-codes',
  (set) => ({
    codes: [],
    locationNames: {},
    lastSyncedAt: null,
    lastError: null,
    syncing: false,

    recordSync: ({ codes, locationNames, syncedAt }) =>
      set((state) => ({
        codes: mergeCodes(codes, syncedAt, state.codes),
        /* A failed location lookup leaves the map empty; keep the names we already know. */
        locationNames:
          Object.keys(locationNames).length > 0
            ? { ...state.locationNames, ...locationNames }
            : state.locationNames,
        lastSyncedAt: syncedAt,
        lastError: null,
        syncing: false,
      })),

    setCodes: ({ codes, locationNames, lastSyncedAt, lastError }) =>
      set((state) => ({
        codes,
        locationNames:
          Object.keys(locationNames).length > 0
            ? { ...state.locationNames, ...locationNames }
            : state.locationNames,
        lastSyncedAt: lastSyncedAt ?? state.lastSyncedAt,
        lastError: lastError ?? state.lastError,
        syncing: false,
      })),

    beginSync: () => set({ syncing: true }),

    recordSyncError: (error) => set({ lastError: error, syncing: false }),
  }),
);

/** True when the last successful sync is old enough to warrant a refresh. */
export function isDeviceCodeSyncStale(lastSyncedAt: string | null, now: number = Date.now()): boolean {
  if (lastSyncedAt == null) return true;
  const parsed = Date.parse(lastSyncedAt);
  if (Number.isNaN(parsed)) return true;
  return now - parsed >= SYNC_MAX_AGE_MS;
}
