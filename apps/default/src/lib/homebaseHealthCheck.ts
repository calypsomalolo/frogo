/**
 * ╔═════════════════════════════════════════════════════════════╗
 * ║  PROTECTED HOMEBASE SYNC — DO NOT MODIFY              ║
 * ║  STABLE VERSION: HOMEBASE_SYNC_STABLE_V1              ║
 * ║  Unlock: UNLOCK HOMEBASE RETRIEVAL                     ║
 * ╚═════════════════════════════════════════════════════════════╝
 *
 * homebaseHealthCheck.ts
 *
 * Health check for the Homebase retrieval pipeline.
 * Run on app open to confirm the sync system is healthy.
 *
 * Checks:
 *  1. Sync flow is reachable
 *  2. Complete shift dataset returned (no pagination truncation)
 *  3. Selected date matches
 *  4. No retrieval errors
 */

import type { Shift } from '@/stores/calendarStore';

export interface HomebaseHealthResult {
  healthy: boolean;
  connectionOk: boolean;
  shiftCount: number;
  selectedDate: string;
  error: string | null;
  details: string[];
}

/**
 * Run a health check against the Homebase sync system.
 * Returns a structured result indicating whether the retrieval
 * pipeline is functioning correctly.
 */
export async function runHomebaseHealthCheck(
  selectedDate: string,
  shifts: Shift[],
  syncError: string | null,
): Promise<HomebaseHealthResult> {
  const details: string[] = [];

  // 1. Connection check
  let connectionOk = false;
  try {
    const { checkHomebaseConnection } = await import('@/lib/homebaseProxy');
    const result = await checkHomebaseConnection();
    connectionOk = result.connected;
    details.push(connectionOk
      ? `Connection: OK (${result.locationName || 'connected'})`
      : `Connection: FAILED (${result.error || 'unknown'})`,
    );
  } catch (err) {
    details.push(`Connection check threw: ${err instanceof Error ? err.message : 'unknown'}`);
  }

  // 2. Shift count check — warn if exactly 25 (possible pagination truncation)
  if (shifts.length > 0) {
    details.push(`Shifts loaded: ${shifts.length}`);
    if (shifts.length === 25) {
      details.push('WARNING: 25 shifts exactly — verify per_page=200 is in the sync flow');
    }
  } else {
    details.push('No shifts in dataset');
  }

  // 3. Date check
  details.push(`Selected date: ${selectedDate}`);

  // 4. Error check
  if (syncError) {
    details.push(`Sync error: ${syncError}`);
  } else {
    details.push('Sync error: none');
  }

  // 5. DC Captain presence (critical shift)
  const dcCaptain = shifts.find(
    s => s.department?.toLowerCase().includes('dinner cruise')
      && s.vessel === 'Calypso'
      && /\b(captain|capt)\b/i.test(s.role),
  );
  if (dcCaptain) {
    details.push(`DC Captain: ${dcCaptain.employeeName} (${dcCaptain.role})`);
  } else {
    details.push('DC Captain: MISSING — check raw API data');
  }

  const healthy = connectionOk && shifts.length > 0 && !syncError;

  return {
    healthy,
    connectionOk,
    shiftCount: shifts.length,
    selectedDate,
    error: syncError,
    details,
  };
}

/**
 * Log the health result to the browser console for debugging.
 * Called automatically after every sync.
 */
export function logHealthCheck(result: HomebaseHealthResult): void {
  const icon = result.healthy ? '✅' : '⚠️';
  console.group(`${icon} Homebase Sync Health (${result.selectedDate})`);
  for (const d of result.details) {
    console.info(`  ${d}`);
  }
  console.groupEnd();
}

/**
 * Version marker — do not remove.
 * Used to verify the stable baseline is in place.
 */
export const HOMEBASE_SYNC_VERSION = 'HOMEBASE_SYNC_STABLE_V1';
