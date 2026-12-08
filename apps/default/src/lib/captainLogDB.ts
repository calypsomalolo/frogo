/**
 * Captain's Log persistence — CLOUD-FIRST architecture.
 *
 * PRIMARY: Taskade cloud (Frogo Logs Library project TjPzMUKZ83vUSiVf)
 *   - All saves go directly to cloud and wait for backend confirmation.
 *   - All loads query cloud first, always.
 *   - Version-aware: client version compared with server version before save.
 *
 * FALLBACK: IndexedDB (TEMPORARY offline recovery only)
 *   - Used ONLY when cloud is unreachable.
 *   - Offline copies are compared by version on reconnect.
 *   - Never overwrites a newer cloud version automatically.
 *   - Removed after confirmed cloud save.
 */

import { buildCaptainLogRecordId, saveCaptainLog, loadCaptainLog, getCloudLogVersion, clearCache } from '@/lib/logLibraryCloud';
import { envelopeFormData, unwrapFormData } from '@/lib/captainLogRecord';
import type { SaveResult } from '@/lib/logLibraryCloud';
import { useCalendarStore } from '@/stores/calendarStore';
import { isDinnerCruiseLog } from '@/lib/dinnerCruiseRequirements';
import {
  captainLogSheet,
  dinnerCruiseFinalizeBlocker,
  isFinalizingLog,
  finalizeRuleRefusal,
} from '@/lib/captainLogFinalizeGate';

const DB_NAME = 'frogo_captain_logs';
const DB_VERSION = 2;
const STORE_NAME = 'logs';

interface StoredLog {
  key: string;
  boatName: string;
  logDate: string;
  data: Record<string, unknown>;
  version: number;
  savedAt: string;
  syncedToCloud: boolean;
}

function openDB(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export function buildKey(boatName: string, logDate: string): string {
  return `captainsLog_${boatName}_${logDate}`;
}

async function saveToIndexedDB(
  boatName: string, logDate: string, data: Record<string, unknown>, version: number, synced = false,
): Promise<void> {
  try {
    const db = await openDB();
    const key = buildKey(boatName, logDate);
    const record: StoredLog = { key, boatName, logDate, data, version, savedAt: new Date().toISOString(), syncedToCloud: synced };
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch { /* IndexedDB unavailable */ }
}

async function loadFromIndexedDB(boatName: string, logDate: string): Promise<StoredLog | null> {
  try {
    const db = await openDB();
    const key = buildKey(boatName, logDate);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(key);
      req.onsuccess = () => { db.close(); resolve((req.result as StoredLog) ?? null); };
      req.onerror = () => { db.close(); reject(req.error); };
    });
  } catch { return null; }
}

async function removeFromIndexedDB(boatName: string, logDate: string): Promise<void> {
  try {
    const db = await openDB();
    const key = buildKey(boatName, logDate);
    return new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.delete(key);
      tx.oncomplete = () => { db.close(); resolve(); };
      tx.onerror = () => { db.close(); reject(tx.error); };
    });
  } catch { /* IndexedDB unavailable */ }
}

/* ── Public API ── */

export interface SaveLogResult {
  success: boolean;
  cloudSaved: boolean;
  recordId: string;
  version: number;
  lastEditedDate: string;
  conflict?: { serverVersion: number; lastEditedBy: string; lastEditedDate: string };
  offlineOnly: boolean;
}

/**
 * Save a Captain's Log.
 *
 * Cloud-first: writes directly to the Frogo Logs Library project and waits for
 * backend confirmation. IndexedDB is used ONLY as a temporary offline fallback.
 *
 * Version-aware: the clientVersion prevents silently overwriting a newer save.
 */
/** Which trip a Captains Log page is: the same explicit page rule the editor and the write guard use. */
function isDinnerCruiseRecord(data: Record<string, unknown>, formJson: string): boolean {
  const shifts = useCalendarStore.getState().shifts ?? [];
  const logDate = String(data.logDate ?? '').slice(0, 10);
  const sheet = captainLogSheet(data, formJson);
  return isDinnerCruiseLog('calypso', shifts, logDate, sheet);
}

export async function saveLog(
  boatName: string,
  logDate: string,
  data: Record<string, unknown>,
  clientVersion: number = 0,
): Promise<SaveLogResult> {
  const htmlContent = String(data.htmlContent ?? '');
  // Preserve the caller's already-prepared payload when it exists; otherwise version-wrap the
  // current form data so future form changes never break reading today's records.
  const completeFormData = String(
    data.completeFormData ?? envelopeFormData(data, boatName),
  );
  const signatureData = String(data.signature ?? '');
  const createdBy = String(data.lastEditedBy ?? data.captainName ?? data.captain ?? 'Captain');

  /* Finalization gate on the shared write path: a finalized Calypso Dinner Cruise record is
     refused here, so no client and no device can complete one that is missing PAX, the
     musician, or the Homebase captain and crew. Drafts are untouched: a log only counts as
     final once it is marked Completed or has gone home (PDF / archived in the library). */
  const refusal = await finalizeRuleRefusal(boatName, logDate.slice(0, 10), data, completeFormData);
  if (refusal) throw new Error(refusal);

  const dateOnly = logDate.slice(0, 10);
  const recordId = buildCaptainLogRecordId(boatName, dateOnly);
  const recordMatches = data.id === recordId && String(data.vessel || '').toLowerCase() === boatName.toLowerCase() && String(data.logDate || '').slice(0, 10) === dateOnly;
  if (!recordMatches) {
    return {
      success: false,
      cloudSaved: false,
      recordId,
      version: clientVersion,
      lastEditedDate: new Date().toISOString(),
      offlineOnly: false,
    };
  }

  // ── Try cloud first ──
  try {
    const result: SaveResult = await saveCaptainLog(
      boatName, dateOnly, htmlContent, completeFormData, signatureData, createdBy, clientVersion,
    );

    if (!result.success && result.conflict) {
      // Version conflict — another device saved a newer version
      // Save to IndexedDB as conflict record (don't lose user's work)
      await saveToIndexedDB(boatName, logDate, data, clientVersion, false);
      return {
        success: false,
        cloudSaved: false,
        recordId: result.recordId,
        version: result.version,
        lastEditedDate: result.lastEditedDate,
        conflict: {
          serverVersion: result.conflict.serverVersion,
          lastEditedBy: result.conflict.lastEditedBy,
          lastEditedDate: result.conflict.lastEditedDate,
        },
        offlineOnly: false,
      };
    }

    if (result.success) {
      // Cloud save confirmed — remove any stale offline copy
      await removeFromIndexedDB(boatName, logDate);
      // Update IndexedDB as synced recovery copy
      await saveToIndexedDB(boatName, logDate, data, result.version, true);
      return {
        success: true,
        cloudSaved: true,
        recordId: result.recordId,
        version: result.version,
        lastEditedDate: result.lastEditedDate,
        offlineOnly: false,
      };
    }
  } catch {
    // Cloud unavailable — save to IndexedDB as temporary offline copy
    const offlineVersion = clientVersion || (await loadFromIndexedDB(boatName, logDate))?.version || 1;
    await saveToIndexedDB(boatName, logDate, data, offlineVersion, false);
    return {
      success: true,
      cloudSaved: false,
      recordId: buildCaptainLogRecordId(boatName, dateOnly),
      version: offlineVersion,
      lastEditedDate: new Date().toISOString(),
      /* A device-only copy is not a saved record: the caller must ask the cloud, and a Dinner
         Cruise entry only closes the popup on a version that reached the shared library. */
      offlineOnly: true,
    };
  }

  // Fallback: save locally only
  await saveToIndexedDB(boatName, logDate, data, clientVersion, false);
  return {
    success: true,
    cloudSaved: false,
    recordId: buildCaptainLogRecordId(boatName, dateOnly),
    version: clientVersion,
    lastEditedDate: new Date().toISOString(),
    offlineOnly: true,
  };
}

/**
 * Load a Captain's Log — always queries cloud first.
 * Falls back to offline copy ONLY if cloud is unreachable and a local copy exists.
 */
export async function loadLog(
  boatName: string,
  logDate: string,
): Promise<{ data: Record<string, unknown>; cloudVersion: number; cloudSaved: boolean } | null> {
  const dateOnly = logDate.slice(0, 10);

  // ── Try cloud first ──
  try {
    const result = await loadCaptainLog(boatName, dateOnly);
    if (result && result.meta) {
      // Unwrap the versioned form envelope. Old plain JSON and any future envelope version
      // open unchanged; a record whose payload cannot be parsed still opens, carrying the raw
      // text and a parse error rather than silently collapsing to an empty form.
      const unwrapped = unwrapFormData(result.completeFormData);
      return {
        data: {
          ...unwrapped.data,
          htmlContent: result.htmlContent,
          signature: result.signatureData,
          _cloudMeta: result.meta,
          _formParseError: unwrapped.error || undefined,
        },
        cloudVersion: result.meta.version,
        cloudSaved: true,
      };
    }
  } catch {
    // Cloud unavailable — fall through to offline
  }

  // ── Offline fallback ──
  const offline = await loadFromIndexedDB(boatName, logDate);
  if (offline) {
    return {
      data: offline.data,
      cloudVersion: offline.version,
      cloudSaved: offline.syncedToCloud,
    };
  }

  return null;
}

/**
 * Verify a log was saved to cloud successfully.
 */
export async function verifyLogSaved(
  boatName: string,
  logDate: string,
): Promise<{ saved: boolean; cloudVersion: number }> {
  try {
    const versionInfo = await getCloudLogVersion(boatName, logDate.slice(0, 10));
    return { saved: versionInfo.exists, cloudVersion: versionInfo.version };
  } catch {
    return { saved: false, cloudVersion: 0 };
  }
}

/**
 * Read the shared record back and confirm it holds the values just submitted.
 *
 * The version check above only knows a record exists. This one compares what the captain
 * entered (PAX, musician, the Hawaii stamp, captain and crew) against the stored form data, so
 * the popup never closes on a record that exists but is missing the entry.
 */
export async function verifyLogEntrySaved(
  boatName: string,
  logDate: string,
  expected: Record<string, unknown>,
): Promise<boolean> {
  try {
    const loaded = await loadCaptainLog(boatName, logDate.slice(0, 10));
    if (!loaded) return false;
    /* The form data is the record of what was entered; the saved fields are the fallback. */
    const stored = unwrapFormData(loaded.completeFormData).data;
    const read = (key: string) => String(stored[key] ?? '').trim();
    return (
      read('dcPax') === String(expected.dcPax ?? '').trim() &&
      read('dcMusician') === String(expected.dcMusician ?? '').trim() &&
      read('dcEntryStamp') === String(expected.dcEntryStamp ?? '').trim() &&
      read('dcCaptain') === String(expected.dcCaptain ?? '').trim() &&
      read('dcCrew') === String(expected.dcCrew ?? '').trim()
    );
  } catch {
    return false;
  }
}

/**
 * Check for version conflicts before saving.
 * Returns true if the server has a newer version than the client.
 */
export async function checkVersionConflict(
  boatName: string,
  logDate: string,
  clientVersion: number,
): Promise<{ conflict: boolean; serverVersion: number; lastEditedBy: string; lastEditedDate: string }> {
  try {
    const versionInfo = await getCloudLogVersion(boatName, logDate.slice(0, 10));
    if (versionInfo.exists && versionInfo.version > clientVersion) {
      return {
        conflict: true,
        serverVersion: versionInfo.version,
        lastEditedBy: versionInfo.lastEditedBy,
        lastEditedDate: versionInfo.lastEditedDate,
      };
    }
    return { conflict: false, serverVersion: versionInfo.version, lastEditedBy: '', lastEditedDate: '' };
  } catch {
    return { conflict: false, serverVersion: 0, lastEditedBy: '', lastEditedDate: '' };
  }
}

/**
 * Sync offline copies to cloud on reconnect.
 * Compares versions — never overwrites a newer cloud version.
 */
export async function syncOfflineLogs(): Promise<{ synced: number; conflicts: number }> {
  let synced = 0;
  let conflicts = 0;
  try {
    const db = await openDB();
    const allRecords: StoredLog[] = await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => { db.close(); resolve(req.result ?? []); };
      req.onerror = () => { db.close(); reject(req.error); };
    });

    for (const record of allRecords) {
      if (record.syncedToCloud) continue;
      try {
        const versionInfo = await getCloudLogVersion(record.boatName, record.logDate);
        if (versionInfo.exists && versionInfo.version >= record.version) {
          // Cloud already has this version or newer — don't overwrite
          await removeFromIndexedDB(record.boatName, record.logDate);
          conflicts++;
          continue;
        }
        // Safe to sync
        const htmlContent = String(record.data.htmlContent ?? '');
        const completeFormData = String(record.data.completeFormData ?? JSON.stringify(record.data));
        const signatureData = String(record.data.signature ?? '');
        const createdBy = String(record.data.lastEditedBy ?? record.data.captainName ?? record.data.captain ?? 'Captain');
        /* The same Dinner Cruise gate as a direct save: an offline draft can never sync up as a
           finalized record that is missing PAX, the musician, or the Homebase captain and crew.
           Incomplete drafts still sync as drafts, exactly as they were saved. */
        const vessel = String(record.data.vessel || record.boatName);
        if (isFinalizingLog(record.data) && /calypso/i.test(vessel)) {
          const storedSheet = captainLogSheet(record.data, completeFormData);
          if (isDinnerCruiseRecord(record.data, completeFormData) && dinnerCruiseFinalizeBlocker(storedSheet)) {
            continue;
          }
        }
        const result = await saveCaptainLog(
          record.boatName, record.logDate.slice(0, 10),
          htmlContent, completeFormData, signatureData, createdBy, record.version,
        );
        if (result.success) {
          await removeFromIndexedDB(record.boatName, record.logDate);
          synced++;
        }
      } catch {
        // Cloud still unreachable for this record
      }
    }
    clearCache();
  } catch { /* IndexedDB unavailable */ }
  return { synced, conflicts };
}

/**
 * Remove the temporary offline recovery copy for a log after cloud confirmation.
 */
export async function removeOfflineCopy(boatName: string, logDate: string): Promise<void> {
  await removeFromIndexedDB(boatName, logDate);
}
