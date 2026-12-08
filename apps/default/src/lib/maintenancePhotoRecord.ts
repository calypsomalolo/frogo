import { createNode, getNodesIfChanged, getFieldValue, type NewNodeFields, type WriteResult } from '@/lib/genesis-data';
import { GatewayInvalidFieldsError } from '@/lib/genesis-gateway';
const PROJECT = '474wkz2BmbpiHfbW';
const KEY_FIELD = '/attributes/@phkey';
const PREFIX = 'frogo:maintenance-write:';
type Receipt = { state: 'started' | 'saved'; id: string | null; ignoredKeys: string[]; fields?: NewNodeFields };
function receipt(key: string): Receipt | null {
  const raw = localStorage.getItem(PREFIX + key);
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Receipt;
    if ((value.state !== 'started' && value.state !== 'saved') || !Array.isArray(value.ignoredKeys)) throw new Error();
    return value;
  } catch { throw new Error('The saved submission receipt could not be read. Keep this device data and contact maintenance management; do not submit a second report.'); }
}
function retain(key: string, value: Receipt) { localStorage.setItem(PREFIX + key, JSON.stringify(value)); }
export async function resolveMaintenancePhotoRecord(key: string): Promise<string> {
  if (!key) return '';
  const stored = receipt(key);
  if (stored?.id) return stored.id;
  const response = await getNodesIfChanged(PROJECT, null);
  const rows = response.changed ? response.nodes : [];
  if (!Array.isArray(rows)) throw new Error('Maintenance records could not be read reliably.');
  const matches = rows.filter((row) => getFieldValue(row, KEY_FIELD, '@phkey', 'Photo Submission Key') === key);
  if (matches.length !== 1) return '';
  retain(key, { state: 'saved', id: matches[0].id, ignoredKeys: stored?.ignoredKeys || [] });
  return matches[0].id;
}
const inFlight = new Map<string, Promise<WriteResult>>();
/** Retain the canonical response. An ambiguous POST is reconciled, never replayed. */
export async function createMaintenancePhotoRecord(projectId: string, fields: NewNodeFields): Promise<WriteResult> {
  if (projectId !== PROJECT) return createNode(projectId, fields);
  const key = String(fields[KEY_FIELD] || crypto.randomUUID());
  const running = inFlight.get(key);
  if (running) return running;
  const save = async (): Promise<WriteResult> => {
    const old = receipt(key);
    if (old?.state === 'saved') return { id: old.id || await resolveMaintenancePhotoRecord(key), ignoredKeys: old.ignoredKeys };
    if (old) {
      const id = await resolveMaintenancePhotoRecord(key);
      if (id) return { id, ignoredKeys: old.ignoredKeys };
      throw new Error('Save status is not confirmed yet. This submission is retained; it will not be submitted twice. Keep this screen open or reopen it after reconnecting.');
    }
    // Refuse before sending if the device cannot retain the recovery receipt.
    retain(key, { state: 'started', id: null, ignoredKeys: [], fields });
    let result: WriteResult;
    try { result = await createNode(projectId, { ...fields, [KEY_FIELD]: key }); }
    catch (cause) {
      if (cause instanceof GatewayInvalidFieldsError) {
        localStorage.removeItem(PREFIX + key);
        throw new Error('Report not saved. ' + cause.message);
      }
      for (let i = 0; i < 3; i += 1) {
        if (i) await new Promise((resolve) => setTimeout(resolve, i * 500));
        try { const id = await resolveMaintenancePhotoRecord(key); if (id) return { id, ignoredKeys: [] }; } catch { /* An unavailable read proves neither success nor failure. */ }
      }
      throw new Error('Save status is not confirmed yet. Your submission is retained for reconciliation; do not submit a second report.');
    }
    // A resolved write is persisted even if no ID was returned.
    try { retain(key, { state: 'saved', id: result.id, ignoredKeys: result.ignoredKeys }); } catch { /* Return the actual server receipt, never turn a successful POST into a failed one. */ }
    if (!result.id) {
      for (let i = 0; i < 3; i += 1) {
        if (i) await new Promise((resolve) => setTimeout(resolve, i * 500));
        try { const id = await resolveMaintenancePhotoRecord(key); if (id) return { ...result, id }; } catch { /* Queued photos retain the submission key. */ }
      }
    }
    return result;
  };
  const pending: Promise<WriteResult> = navigator.locks ? Promise.resolve(navigator.locks.request('frogo-maintenance-write-' + key, save)).then((value) => value) : save();
  inFlight.set(key, pending);
  try { return await pending; } finally { inFlight.delete(key); }
}
