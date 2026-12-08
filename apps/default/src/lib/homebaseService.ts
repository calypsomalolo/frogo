/**
 * ╔═════════════════════════════════════════════════════════════╗
 * ║  PROTECTED HOMEBASE SYNC — DO NOT MODIFY              ║
 * ║  STABLE VERSION: HOMEBASE_SYNC_STABLE_V1              ║
 * ║  Unlock: UNLOCK HOMEBASE RETRIEVAL                     ║
 * ╚═════════════════════════════════════════════════════════════╝
 *
 * homebaseService.ts
 *
 * Reads shift data from the Homebase Calendar Sync Taskade project
 * (ID: AophaEKWmmW1PcdP) via the gateway API. This project is the
 * canonical mirror of Homebase — populated by the "Homebase Calendar
 * Sync (Daily 4 AM HST)" automation flow and on-demand proxy calls.
 *
 * No credentials touch client code. The gateway injects auth server-side.
 */

import { gatewayRequest } from './genesis-gateway';
import type { Shift, ShiftStatus, SyncStatus } from '@/stores/calendarStore';

/* ── Constants ── */
const CALENDAR_PROJECT_ID = 'AophaEKWmmW1PcdP';

/* ── Field ID → Shift property map (matches project custom fields) ── */
const SHIFT_STATUS_MAP: Record<string, ShiftStatus> = {
  'st-published':   'Published',
  'st-unpublished': 'Unpublished',
  'st-timeoff':     'Time Off',
  'st-open':        'Open Shift',
  'st-cancelled':   'Cancelled',
};

const SYNC_STATUS_MAP: Record<string, SyncStatus> = {
  'sy-synced':   'Synced',
  'sy-pending':  'Pending',
  'sy-conflict': 'Conflict',
  'sy-removed':  'Removed',
};

/* ── Gateway response types ── */
interface NodeFieldValues {
  '/text'?: string;
  '/attributes/note'?: string;
  [key: string]: unknown;
}

interface GatewayNode {
  id: string;
  fieldValues: NodeFieldValues;
  parentId: string | null;
}

interface GatewayNodesResponse {
  ok: boolean;
  payload: {
    nodes: GatewayNode[];
  };
}

/* ── Helpers ── */
function fieldStr(node: GatewayNode, fieldId: string): string {
  const val = node.fieldValues[fieldId];
  if (typeof val === 'string') return val;
  return '';
}

function fieldSelect(node: GatewayNode, fieldId: string): string {
  const val = node.fieldValues[fieldId];
  if (val && typeof val === 'object' && 'optionId' in (val as Record<string, unknown>)) {
    return (val as { optionId: string }).optionId;
  }
  return '';
}

function fieldDate(node: GatewayNode, fieldId: string): string {
  const val = node.fieldValues[fieldId];
  if (val && typeof val === 'object') {
    const dt = val as { dateTime?: { date?: string } };
    return dt.dateTime?.date || '';
  }
  return '';
}

/** Convert a gateway node into a typed Shift. Returns null for non-shift nodes (e.g. sync log entries). */
function nodeToShift(node: GatewayNode): Shift | null {
  const hbId = fieldStr(node, '@hbSid');
  const role = fieldStr(node, '@role_');

  // Skip automated sync-log entries (they have role = "Automated Sync")
  if (role === 'Automated Sync' || !hbId || hbId.startsWith('SYNC-')) {
    return null;
  }

  const shiftStatusId = fieldSelect(node, '@shSts');
  const syncStatusId = fieldSelect(node, '@synSt');

  return {
    id: node.id,
    homebaseShiftId: hbId,
    employeeId: fieldStr(node, '@empId'),
    employeeName: fieldStr(node, '@empNm'),
    role,
    department: '',
    date: fieldDate(node, '@shDte'),
    startTime: fieldStr(node, '@stTme'),
    endTime: fieldStr(node, '@enTme'),
    location: fieldStr(node, '@loctn'),
    vessel: fieldStr(node, '@vessl'),
    shiftStatus: SHIFT_STATUS_MAP[shiftStatusId] || 'Published',
    syncStatus: SYNC_STATUS_MAP[syncStatusId] || 'Synced',
    lastSyncTime: fieldDate(node, '@lstSy') || new Date().toISOString(),
    breaks: fieldStr(node, '@break'),
    notes: fieldStr(node, '@notes'),
  };
}

/* ── Public API ── */

/**
 * Fetch all shifts from the Homebase Calendar Sync project.
 * Returns typed Shift[] ready for the calendarStore.
 */
export async function fetchShiftsFromProject(): Promise<Shift[]> {
  const response = await gatewayRequest<GatewayNodesResponse>(
    `/projects/${CALENDAR_PROJECT_ID}/nodes`,
    { method: 'GET' },
  );

  if (!response.ok || !response.payload?.nodes) {
    throw new Error('Failed to fetch shifts from Homebase Calendar Sync project');
  }

  const shifts: Shift[] = [];
  for (const node of response.payload.nodes) {
    const shift = nodeToShift(node);
    if (shift) shifts.push(shift);
  }

  return shifts;
}

/**
 * Get the project ID for the Homebase Calendar Sync project.
 * Useful for other services that need to write back to it.
 */
export function getCalendarProjectId(): string {
  return CALENDAR_PROJECT_ID;
}
