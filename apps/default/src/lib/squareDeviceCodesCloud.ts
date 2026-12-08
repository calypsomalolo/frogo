/**
 * squareDeviceCodesCloud.ts
 *
 * Shared, server-side store for the Square Device Code Library.
 *
 * Why this exists: a browser's localStorage is private to one device, so a list
 * synced there is invisible to every other crew phone. This module persists the
 * synced device codes into a workspace project (the app's database), which the
 * data gateway serves to every crew member on every device. Crew read codes from
 * the project - they never call Square, and no Square credential ever reaches a
 * browser, a cache, or a project row. Only device-code text and its metadata are
 * stored here; the Production access token stays in Space Settings -> Secrets and
 * is only ever used server-side by the existing read-only proxy.
 *
 * The write path is called exclusively from the administrator's sync handler, so
 * a crew member's open/search/filter/copy never writes. A sync that fails leaves
 * this project's prior rows (and the last-sync timestamp) untouched.
 *
 * Manual records (Source === 'manual') are stored alongside Square-managed rows
 * but are NEVER created, edited, or deleted by the Square sync. They hold their
 * own 12-character pairing codes and are grouped by Vessel → Trip → Device Name.
 */

import {
  getNodes,
  createNode,
  updateNode,
  deleteNode,
  getFieldValue,
  type GenesisNode,
} from '@/lib/genesis-data';
import type { SquareDeviceCode } from '@/lib/squareConnection';
import { normalizeDeviceCodeStatus } from '@/lib/squareConnection';

/** The shared project the administrator's sync writes and every crew member reads. */
export const SQUARE_DEVICE_CODES_PROJECT_ID = 'LusTnVyjWrUPeoan';

/** Sentinel Square-id on the single metadata row; filtered out of the device list. */
const META_SQUARE_ID = '__SYNC_META__';

/** Sentinel Square-id for manually maintained records. */
export const MANUAL_SQUARE_ID = '__MANUAL__';

/** Record origin. Square records are managed by the Square sync; manual records
 *  are managed by administrators through the library UI. */
export type DeviceCodeSource = 'square' | 'manual';

/** Field display-name keys, matching the project's custom fields. */
const FIELD = {
  deviceName: 'Device Name',
  locationName: 'Location Name',
  deviceCode: 'Device Code',
  status: 'Status',
  deviceId: 'Device ID',
  locationId: 'Location ID',
  pairBy: 'Pair By',
  pairedAt: 'Paired At',
  squareId: 'Square ID',
  syncTimestamp: 'Sync Timestamp',
  syncError: 'Sync Error',
  vessel: 'Vessel',
  trip: 'Trip',
  source: 'Source',
} as const;

export interface SharedDeviceCode {
  /** Square device-code id for Square records, or MANUAL_SQUARE_ID for manual records. */
  id: string;
  name: string;
  code: string;
  deviceId: string;
  locationId: string;
  locationName: string;
  status: 'PAIRED' | 'UNPAIRED' | 'EXPIRED' | 'UNKNOWN' | 'MANUAL';
  pairBy: string | null;
  pairedAt: string | null;
  usable: boolean;
  source: DeviceCodeSource;
  vessel: string | null;
  trip: string | null;
}

export interface SharedSyncMeta {
  lastSyncedAt: string | null;
  lastError: string | null;
}

function isUsable(code: string, status: string): boolean {
  if (status === 'MANUAL') return code.trim().length > 0;
  const canonical = normalizeDeviceCodeStatus(status);
  return (
    code.trim().length > 0 && (canonical === 'UNPAIRED' || canonical === 'PAIRED')
  );
}

function getSource(row: GenesisNode): DeviceCodeSource {
  const src = getFieldValue(row, FIELD.source);
  if (src === 'manual') return 'manual';
  return 'square';
}

/** Maps one project row into a SharedDeviceCode, or null for the metadata row. */
function rowToDeviceCode(row: GenesisNode): SharedDeviceCode | null {
  const squareId = getFieldValue(row, FIELD.squareId);
  if (squareId == null || squareId === META_SQUARE_ID) return null;
  const code = getFieldValue(row, FIELD.deviceCode) ?? '';
  const source = getSource(row);
  const status: SharedDeviceCode['status'] =
    source === 'manual' ? 'MANUAL' : normalizeDeviceCodeStatus(getFieldValue(row, FIELD.status) ?? '');
  return {
    id: squareId,
    name: getFieldValue(row, FIELD.deviceName) ?? 'Unnamed device',
    code,
    deviceId: getFieldValue(row, FIELD.deviceId) ?? '',
    locationId: getFieldValue(row, FIELD.locationId) ?? '',
    locationName: getFieldValue(row, FIELD.locationName) ?? '',
    status,
    pairBy: getFieldValue(row, FIELD.pairBy) ?? null,
    pairedAt: getFieldValue(row, FIELD.pairedAt) ?? null,
    usable: isUsable(code, status),
    source,
    vessel: getFieldValue(row, FIELD.vessel) ?? null,
    trip: getFieldValue(row, FIELD.trip) ?? null,
  };
}

/** Reads the shared project: device rows plus the single sync-metadata row. */
export async function readSharedDeviceCodes(): Promise<{
  codes: SharedDeviceCode[];
  meta: SharedSyncMeta;
}> {
  const nodes = await getNodes(SQUARE_DEVICE_CODES_PROJECT_ID);
  const codes: SharedDeviceCode[] = [];
  let meta: SharedSyncMeta = { lastSyncedAt: null, lastError: null };
  for (const node of nodes) {
    const squareId = getFieldValue(node, FIELD.squareId);
    if (squareId === META_SQUARE_ID) {
      meta = {
        lastSyncedAt: getFieldValue(node, FIELD.syncTimestamp) ?? null,
        lastError: getFieldValue(node, FIELD.syncError) ?? null,
      };
      continue;
    }
    const code = rowToDeviceCode(node);
    if (code != null) codes.push(code);
  }
  return { codes, meta };
}

/**
 * Replaces the shared project's Square-managed device rows with the freshly read
 * Square list (deduplicated by Square id) and updates the metadata row's last-sync
 * timestamp. Manual records (Source === 'manual') are preserved and are never
 * overwritten or deleted by this function.
 *
 * Safety contract: this never deletes prior Square rows until every new row has been
 * written successfully. On any failure it throws, leaving the previous device
 * list and last-sync timestamp intact, so a failed sync always retains the last
 * good list. It reports the first error instead of swallowing it.
 */
export async function persistSharedSync(input: {
  deviceCodes: SquareDeviceCode[];
  locationNames: Record<string, string>;
  syncedAt: string;
}): Promise<void> {
  const { deviceCodes, locationNames, syncedAt } = input;
  const nodes = await getNodes(SQUARE_DEVICE_CODES_PROJECT_ID);

  const metaNode = nodes.find((n) => getFieldValue(n, FIELD.squareId) === META_SQUARE_ID);

  // Build the incoming set keyed by Square id.
  const byId = new Map<string, SquareDeviceCode>();
  for (const d of deviceCodes) {
    if (d.id != null && d.id.length > 0) byId.set(d.id, d);
  }
  const incomingIds = new Set(byId.keys());

  // 1. Write every incoming Square device row first. Any failure aborts here, before a
  //    single old row is deleted or the metadata timestamp is touched.
  for (const d of deviceCodes) {
    if (d.id == null || d.id.length === 0) continue;
    const status = normalizeDeviceCodeStatus(d.status);
    const fields: Record<string, string> = {
      [FIELD.squareId]: d.id,
      [FIELD.deviceName]: (d.name ?? '').trim() || 'Unnamed device',
      [FIELD.locationId]: d.location_id ?? '',
      [FIELD.locationName]: (d.location_id != null && locationNames[d.location_id]) || '',
      [FIELD.deviceCode]: d.code ?? '',
      [FIELD.status]: status,
      [FIELD.deviceId]: d.device_id ?? '',
      [FIELD.pairBy]: d.pair_by ?? '',
      [FIELD.pairedAt]: d.paired_at ?? '',
      [FIELD.source]: 'square',
    };
    const existing = nodes.find((n) => {
      const src = getSource(n);
      return src === 'square' && getFieldValue(n, FIELD.squareId) === d.id;
    });
    if (existing != null) {
      await updateNode(SQUARE_DEVICE_CODES_PROJECT_ID, existing.id, fields);
    } else {
      await createNode(SQUARE_DEVICE_CODES_PROJECT_ID, fields);
    }
  }

  // 2. Only now that every new row is safely stored, remove Square-managed rows Square
  //    no longer returns. Manual rows are always left untouched.
  for (const node of nodes) {
    const src = getSource(node);
    if (src === 'manual') continue;
    const sqId = getFieldValue(node, FIELD.squareId);
    if (sqId == null || sqId === META_SQUARE_ID) continue;
    if (!incomingIds.has(sqId)) {
      await deleteNode(SQUARE_DEVICE_CODES_PROJECT_ID, node.id);
    }
  }

  // 3. Update the metadata row last with a cleared error, marking the sync complete.
  const metaFields: Record<string, string> = {
    [FIELD.squareId]: META_SQUARE_ID,
    [FIELD.syncTimestamp]: syncedAt,
    [FIELD.syncError]: '',
  };
  if (metaNode != null) {
    await updateNode(SQUARE_DEVICE_CODES_PROJECT_ID, metaNode.id, metaFields);
  } else {
    await createNode(SQUARE_DEVICE_CODES_PROJECT_ID, metaFields);
  }
}

/** Builds a stable deduplication key for a manual record. */
export function manualDeviceCodeKey(vessel: string, trip: string, deviceName: string): string {
  return `${vessel.trim()}|${trip.trim()}|${deviceName.trim()}`.toLowerCase();
}

/** Normalizes a 12-character device code: remove spaces and uppercase. */
export function normalizeDeviceCode(code: string): string {
  return code.replace(/\s+/g, '').toUpperCase();
}

/** Verifies a code looks like a 12-character Square pairing code. */
export function isValidDeviceCode(code: string): boolean {
  return /^[A-Z0-9]{12}$/.test(normalizeDeviceCode(code));
}

export interface ManualDeviceCodeInput {
  vessel: string;
  trip: string;
  deviceName: string;
  code: string;
}

/**
 * Creates a new manual device-code record. Throws if a record with the same
 * vessel + trip + device name already exists, so codes cannot be duplicated.
 * Only administrators should call this.
 */
export async function createManualDeviceCode(input: ManualDeviceCodeInput): Promise<void> {
  const { vessel, trip, deviceName } = input;
  const normalizedCode = normalizeDeviceCode(input.code);
  if (!isValidDeviceCode(normalizedCode)) {
    throw new Error('Device code must be 12 letters or numbers.');
  }
  if (!vessel.trim() || !trip.trim() || !deviceName.trim()) {
    throw new Error('Vessel, trip, and device name are required.');
  }

  const { codes } = await readSharedDeviceCodes();
  const key = manualDeviceCodeKey(vessel, trip, deviceName);
  const duplicate = codes.find(
    (c) => c.source === 'manual' && manualDeviceCodeKey(c.vessel ?? '', c.trip ?? '', c.name) === key,
  );
  if (duplicate != null) {
    throw new Error(`A manual code for ${vessel} / ${trip} / ${deviceName} already exists.`);
  }

  await createNode(SQUARE_DEVICE_CODES_PROJECT_ID, {
    [FIELD.vessel]: vessel.trim(),
    [FIELD.trip]: trip.trim(),
    [FIELD.deviceName]: deviceName.trim(),
    [FIELD.deviceCode]: normalizedCode,
    [FIELD.status]: 'MANUAL',
    [FIELD.source]: 'manual',
    [FIELD.squareId]: MANUAL_SQUARE_ID,
  });
}

/**
 * Updates an existing manual device-code record. The vessel/trip/device name
 * combination must remain unique among manual records.
 */
export async function updateManualDeviceCode(
  nodeId: string,
  input: ManualDeviceCodeInput,
): Promise<void> {
  const { vessel, trip, deviceName } = input;
  const normalizedCode = normalizeDeviceCode(input.code);
  if (!isValidDeviceCode(normalizedCode)) {
    throw new Error('Device code must be 12 letters or numbers.');
  }
  if (!vessel.trim() || !trip.trim() || !deviceName.trim()) {
    throw new Error('Vessel, trip, and device name are required.');
  }

  const nodes = await getNodes(SQUARE_DEVICE_CODES_PROJECT_ID);
  const target = nodes.find((n) => n.id === nodeId);
  if (target == null) throw new Error('Record not found.');
  if (getSource(target) !== 'manual') {
    throw new Error('Square-managed records cannot be edited here.');
  }

  const { codes } = await readSharedDeviceCodes();
  const newKey = manualDeviceCodeKey(vessel, trip, deviceName);
  const duplicate = codes.find(
    (c) =>
      c.source === 'manual' &&
      c.id !== MANUAL_SQUARE_ID &&
      manualDeviceCodeKey(c.vessel ?? '', c.trip ?? '', c.name) === newKey &&
      /* Exclude the row being updated from the duplicate check. */
      !nodes.some((n) => n.id === nodeId && getFieldValue(n, FIELD.squareId) === c.id),
  );
  if (duplicate != null) {
    throw new Error(`Another manual code for ${vessel} / ${trip} / ${deviceName} already exists.`);
  }

  await updateNode(SQUARE_DEVICE_CODES_PROJECT_ID, nodeId, {
    [FIELD.vessel]: vessel.trim(),
    [FIELD.trip]: trip.trim(),
    [FIELD.deviceName]: deviceName.trim(),
    [FIELD.deviceCode]: normalizedCode,
    [FIELD.status]: 'MANUAL',
    [FIELD.source]: 'manual',
    [FIELD.squareId]: MANUAL_SQUARE_ID,
  });
}

/** Deletes a manual device-code record. Square-managed records cannot be deleted here. */
export async function deleteManualDeviceCode(nodeId: string): Promise<void> {
  const nodes = await getNodes(SQUARE_DEVICE_CODES_PROJECT_ID);
  const target = nodes.find((n) => n.id === nodeId);
  if (target == null) throw new Error('Record not found.');
  if (getSource(target) !== 'manual') {
    throw new Error('Square-managed records cannot be deleted here.');
  }
  await deleteNode(SQUARE_DEVICE_CODES_PROJECT_ID, nodeId);
}
