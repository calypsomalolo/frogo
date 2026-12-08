/**
 * ╔══════════════════════════════════════════════════════════════════╗
 * ║  PROTECTED HOMEBASE SYNC — DO NOT MODIFY                   ║
 * ║  STABLE VERSION: HOMEBASE_SYNC_STABLE_V2                   ║
 * ║  LOCKED: 2026-07-13                                         ║
 * ║                                                             ║
 * ║  This file is part of the protected Homebase retrieval      ║
 * ║  pipeline. Changes require explicit user command:           ║
 * ║    UNLOCK HOMEBASE RETRIEVAL                                ║
 * ║                                                             ║
 * ║  Protected components:                                      ║
 * ║  - API endpoint & credentials routing                       ║
 * ║  - Flow webhook URL (MANUAL_SYNC_FLOW_URL)                  ║
 * ║  - Raw shift parsing (rawToShift, HomebaseShiftRaw)         ║
 * ║  - Nested-object extraction (extractFieldName)              ║
 * ║  - Vessel detection (detectVessel, VESSEL_ROLE_MAP)         ║
 * ║  - Crew exclusions (EXCLUDED_ROLE_PATTERNS)                 ║
 * ║  - Published/unpublished guard                              ║
 * ║  - Date/timezone formatting                                 ║
 * ║  - Pagination (per_page=200 in flow)                        ║
 * ║                                                             ║
 * ║  Allowed changes (downstream only):                         ║
 * ║  - Classification rules in MobileDashboard.tsx              ║
 * ║  - Boat/trip/role mapping in card components                ║
 * ║  - Display styling                                          ║
 * ╚══════════════════════════════════════════════════════════════════╝
 *
 * homebaseProxy.ts
 *
 * Secure proxy wrapper for direct Homebase API calls.
 *
 * Base URL: https://api.joinhomebase.com
 * Auth: Bearer token via the saved workspace secret "homebase"
 * Required header: Accept: application/vnd.homebase-v1+json
 *
 * SECURITY: The Homebase API key is stored as a workspace secret
 * ("homebase") in Space Settings → Secrets.
 * Shift data is fetched server-side via the Homebase Sync (App Launch) flow
 * (01KWRNWY3BK5V2YDYW8MNP3S3A) — no secrets touch the browser. Results are
 * written to the Calendar Sync project, then read back by the app.
 */

import type { Shift, ShiftStatus, SyncStatus } from '@/stores/calendarStore';

const MANUAL_SYNC_FLOW_URL = '/api/taskade/webhooks/01KWRNWY3BK5V2YDYW8MNP3S3A/run';

interface HomebaseShiftRaw {
  id: number;
  first_name?: string;
  last_name?: string;
  role?: string | { name?: string; [key: string]: unknown };
  department?: string | { name?: string; [key: string]: unknown };
  start_at?: string;
  end_at?: string;
  open?: boolean;
  published?: boolean;
  notes?: string | null;
  [key: string]: unknown;
}

/** Homebase API v1 returns role/department as { name: "Captain" } objects.
 *  Extract a plain string for the classifier pipeline.
 *  Also handles employee { first_name, last_name } nested objects. */
function extractFieldName(val: unknown, fallback: string): string {
  if (typeof val === 'string') return val;
  if (val && typeof val === 'object') {
    const obj = val as Record<string, unknown>;
    if (typeof obj.name === 'string') return obj.name;
    if (typeof obj.first_name === 'string' && typeof obj.last_name === 'string') {
      return `${obj.first_name} ${obj.last_name}`;
    }
  }
  return fallback;
}

function formatTime(iso: string | undefined | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('en-US', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: 'Pacific/Honolulu',
    });
  } catch { return ''; }
}

function formatDateStr(iso: string | undefined | null): string {
  if (!iso) return '';
  try {
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' }).split('-').join('-');
  } catch { return ''; }
}

/** Roles to exclude — crew types that should not appear on the operations dashboard. */
const EXCLUDED_ROLE_PATTERNS = ['seaman', 'engineer'];

/** Known vessel patterns for roles that do not explicitly mention the boat name.
 *  Checked as a fallback AFTER the direct substring match fails. */
const VESSEL_ROLE_MAP: [RegExp, string][] = [
  [/dinner\s*cruise|dc\b/i, 'Calypso'],
  [/sunset\s*cruise|cocktail\s*cruise/i, 'Malolo'],
  [/am\s*snorkel/i, 'Calypso'],  // ambiguous; Calypso is primary AM snorkel boat
  [/pm\s*snorkel/i, 'Malolo'],   // Malolo runs the PM snorkel
  [/quicksilver/i, 'Quicksilver'],
];

function detectVessel(role: string, dept: string): string {
  const combined = `${role} ${dept}`.toLowerCase();

  const direct = combined.includes('calypso') ? 'Calypso'
    : combined.includes('malolo') ? 'Malolo'
    : combined.includes('quicksilver') ? 'Quicksilver'
    : '';
  if (direct) return direct;

  for (const [pattern, vessel] of VESSEL_ROLE_MAP) {
    if (pattern.test(combined)) return vessel;
  }
  return '';
}

function rawToShift(hb: HomebaseShiftRaw): Shift | null {
  const role = extractFieldName(hb.role, '') || extractFieldName(hb.department, '') || 'Crew';
  const dept = extractFieldName(hb.department, '');
  const roleDeptLower = `${role} ${dept}`.toLowerCase();

  // Exclude seaman, engineer, and other non-operational crew types
  if (EXCLUDED_ROLE_PATTERNS.some(p => roleDeptLower.includes(p))) return null;

  // Exclude non-published shifts (Homebase API returns published by default,
  // but guard against unpublished / time-off / cancelled slipping through)
  if (hb.published === false) return null;

  const name = [hb.first_name, hb.last_name].filter(Boolean).join(' ') || 'Unnamed';
  const startIso = hb.start_at;
  const endIso = hb.end_at;

  const vessel = detectVessel(role, dept);

  let status: ShiftStatus = 'Published';
  if (hb.open) status = 'Open Shift';
  else if (hb.published === false) status = 'Unpublished';

  return {
    id: `hb-${hb.id}`,
    homebaseShiftId: `HB-${hb.id}`,
    employeeId: '',
    employeeName: name,
    role,
    department: dept,
    date: formatDateStr(startIso),
    startTime: formatTime(startIso),
    endTime: formatTime(endIso),
    location: 'Maalaea Harbor',
    vessel,
    shiftStatus: status,
    syncStatus: 'Synced' as SyncStatus,
    lastSyncTime: new Date().toISOString(),
    breaks: '',
    notes: hb.notes || '',
  };
}

/**
 * Result of a Homebase sync operation.
 * Never returns null — always a structured result so the caller knows exactly what happened.
 */
export interface HomebaseSyncResult {
  /** Parsed shifts ready for the store. Empty on failure or zero shifts. */
  shifts: Shift[];
  /** The raw Homebase shift objects received, before parsing. */
  rawShifts: HomebaseShiftRaw[];
  /** Number of raw shift objects received from the API. */
  rawCount: number;
  /** Number of shifts successfully parsed (after exclusions). */
  parsedCount: number;
  /** Human-readable error message if something went wrong. */
  error: string | null;
  /** Whether the sync reached the Homebase API at all. */
  connected: boolean;
}

/**
 * Robust JSON parsing for shift data that may arrive in various escape states.
 * The flow's JsonOutput may double-encode the array: "\\[{...},{...}\\]"
 * We unescape progressively until we get a valid array.
 */
function parseShiftsJson(raw: string): HomebaseShiftRaw[] {
  const attempts: string[] = [];

  // Attempt 1: direct parse
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed?.shifts && Array.isArray(parsed.shifts)) return parsed.shifts;
    attempts.push('direct-parse-wrong-shape');
  } catch { attempts.push('direct-parse-failed'); }

  // Attempt 2: unescape the common flow-output escaping
  // The flow serializes the action data as a JSON string, which escapes
  // internal quotes and brackets:  "[{\\"id\\":1}]"  or  "\\[{...}\\]"
  try {
    // First, collapse double-backslash to single (\\ → \)
    let unescaped = raw.replace(/\\\\/g, '\\');
    // Then unescape backslash-quote (\" → ")
    unescaped = unescaped.replace(/\\"/g, '"');
    const parsed = JSON.parse(unescaped);
    if (Array.isArray(parsed)) return parsed;
    if (parsed?.shifts && Array.isArray(parsed.shifts)) return parsed.shifts;
    attempts.push('unescape-wrong-shape');
  } catch { attempts.push('unescape-failed'); }

  // Attempt 3: the raw string might itself be JSON (already an array/object as string)
  // Try parsing it directly without any transformation
  try {
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) return parsed;
    if (parsed?.shifts && Array.isArray(parsed.shifts)) return parsed.shifts;
    attempts.push('retry-direct-wrong-shape');
  } catch { attempts.push('retry-direct-failed'); }

  // Attempt 4: strip all backslashes that precede JSON structural chars
  try {
    const stripped = raw.replace(/\\([\[\]{}":,])/g, '$1');
    const parsed = JSON.parse(stripped);
    if (Array.isArray(parsed)) return parsed;
    if (parsed?.shifts && Array.isArray(parsed.shifts)) return parsed.shifts;
    attempts.push('strip-slash-wrong-shape');
  } catch { attempts.push('strip-slash-failed'); }

  console.warn('[Homebase] All parse attempts failed:', attempts, 'raw preview:', raw.slice(0, 200));
  return [];
}

/**
 * Core fetch helper: calls the sync flow, handles timeout/retry/response parsing.
 * Internal — use fetchHomebaseShifts or fetchTodayShifts instead.
 */
async function fetchShiftsCore(
  startDate: string,
  endDate: string,
  opts?: { vessel?: string; timeoutMs?: number },
): Promise<HomebaseSyncResult> {
  const timeoutMs = opts?.timeoutMs ?? 20_000;
  const emptyResult: HomebaseSyncResult = {
    shifts: [],
    rawShifts: [],
    rawCount: 0,
    parsedCount: 0,
    error: null,
    connected: false,
  };

  try {
    const body: Record<string, unknown> = { start_date: startDate, end_date: endDate };
    if (opts?.vessel) body.vessel = opts.vessel;

    console.info('[Homebase] Triggering sync flow for', startDate, '→', endDate, opts?.vessel ? `(vessel: ${opts.vessel})` : '');

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);

    const res = await fetch(MANUAL_SYNC_FLOW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!res.ok) {
      const body = await res.text().catch(() => '');
      console.warn('[Homebase] Sync flow returned', res.status, body.slice(0, 300));
      return {
        ...emptyResult,
        error: `Homebase sync flow returned HTTP ${res.status}`,
        connected: false,
      };
    }

    const json = await res.json();
    console.info('[Homebase] Flow response keys:', Object.keys(json || {}));

    let rawShifts: HomebaseShiftRaw[] = [];
    const shiftsVal = json?.shifts;

    // Case 1: already a parsed array (flow output is direct JSON)
    if (Array.isArray(shiftsVal)) {
      rawShifts = shiftsVal;
      console.info('[Homebase] Shifts arrived as array, length:', rawShifts.length);
    }
    // Case 2: string that needs parsing (flow double-encodes the output)
    else if (typeof shiftsVal === 'string' && shiftsVal.length > 0) {
      console.info('[Homebase] Shifts arrived as string, length:', shiftsVal.length);
      rawShifts = parseShiftsJson(shiftsVal);
      console.info('[Homebase] Parsed string →', rawShifts.length, 'raw shifts');
    }
    // Case 3: shiftsVal is null/undefined — flow may have failed internally
    else if (shiftsVal === null || shiftsVal === undefined) {
      console.warn('[Homebase] Flow returned shifts: null/undefined — API call inside flow likely failed');
      return {
        ...emptyResult,
        error: 'Homebase API returned no data — the sync flow may have encountered an error. Check the flow logs.',
        connected: true,
      };
    }
    // Case 4: something unexpected
    else {
      console.warn('[Homebase] Unexpected shifts value type:', typeof shiftsVal);
    }

    if (!Array.isArray(rawShifts) || rawShifts.length === 0) {
      console.info('[Homebase] Zero raw shifts after parsing');
      return {
        ...emptyResult,
        rawShifts: [],
        rawCount: 0,
        parsedCount: 0,
        error: null,
        connected: true,
      };
    }

    const parsed = rawShifts.map(rawToShift).filter((s): s is Shift => s !== null);
    const excluded = rawShifts.length - parsed.length;

    console.info(
      `[Homebase] ✅ ${parsed.length} shifts parsed (${rawShifts.length} raw, ${excluded} excluded)`
    );

    // Log each parsed shift for debugging
    for (const s of parsed) {
      console.info(`[Homebase]   ${s.employeeName || 'Open'} | ${s.role} | ${s.vessel || '—'} | ${s.startTime}-${s.endTime}`);
    }

    return {
      shifts: parsed,
      rawShifts,
      rawCount: rawShifts.length,
      parsedCount: parsed.length,
      error: null,
      connected: true,
    };
  } catch (err) {
    const isAbort = (err as any)?.name === 'AbortError';
    const msg = isAbort
      ? `Homebase sync timed out after ${Math.round(timeoutMs / 1000)} seconds`
      : `Homebase sync failed: ${err instanceof Error ? err.message : String(err)}`;
    console.warn('[Homebase]', msg);
    return {
      ...emptyResult,
      error: msg,
      connected: false,
    };
  }
}

/**
 * Trigger the Homebase Manual Sync flow and parse the live shift data.
 * Legacy wrapper — delegates to fetchShiftsCore with a 45s timeout.
 * For new code, prefer fetchTodayShifts for batched per-day syncs.
 */
export async function fetchHomebaseShifts(
  startDate: string,
  endDate: string,
): Promise<HomebaseSyncResult> {
  return fetchShiftsCore(startDate, endDate, { timeoutMs: 45_000 });
}

/**
 * Fetch shifts for a single day. Uses 30s timeout and retries once after 2s on timeout.
 * Does NOT pass vessel/department filters — the flow may not support them.
 * Filtering by vessel happens client-side in the store after parsing.
 */
export async function fetchTodayShifts(
  date: string,
): Promise<HomebaseSyncResult> {
  const result = await fetchShiftsCore(date, date, {
    timeoutMs: 30_000,
  });

  // Retry once after 2s if the first attempt timed out or failed to connect
  if (!result.connected && result.error?.includes('timed out')) {
    console.info('[Homebase] First attempt timed out — retrying after 2s for', date);
    await new Promise(r => setTimeout(r, 2_000));
    return fetchShiftsCore(date, date, {
      timeoutMs: 30_000,
    });
  }

  return result;
}

export async function checkHomebaseConnection(): Promise<{
  connected: boolean;
  locationName?: string;
  error?: string;
}> {
  try {
    const res = await fetch(MANUAL_SYNC_FLOW_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({}),
    });
    if (res.ok) {
      return { connected: true, locationName: 'Boss Frog' };
    }
    return { connected: false, error: `Flow returned ${res.status}` };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : 'Unknown error',
    };
  }
}
