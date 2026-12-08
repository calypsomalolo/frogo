import { getNodes } from '@/lib/genesis-data';
import { addSafetyRecordAddendum, buildSafetyResultSnapshot, finalizeSafetyRecord, readSafetyResultSnapshot, saveSafetyDrillsLog } from '@/lib/logLibraryCloud';
import { getFieldValue } from '@/lib/genesis-data/fields';
import type { ComplianceLock } from '@/lib/complianceFinalization';

const PROJECT_ID = 'TjPzMUKZ83vUSiVf';

/**
 * Test records written while validating the Finish & Save repair. They are
 * preserved (never deleted) but must never appear in operational lists,
 * compliance calculations, or the inspection library.
 */
const EXCLUDED_RECORD_IDS = new Set(['EVE-FINISHSAVE-PROBE-20261204']);

function isExcluded(recordId: string): boolean {
  return EXCLUDED_RECORD_IDS.has(recordId);
}
const F = {
  text: '/text',
  note: '/attributes/note',
  recordType: 'Record Type',
  vessel: 'Vessel',
  logDate: 'Log Date',
  month: 'Month',
  year: 'Year',
  status: 'Status',
  createdBy: 'Created By',
  createdDate: 'Created Date',
  lastEditedBy: 'Last Edited By',
  lastEditedDate: 'Last Edited Date',
  version: 'Version',
  recordId: 'Record ID',
  formData: 'Complete HTML Form Data',
  inspector: 'Person Providing Report',
} as const;

export interface SafetyDrillsRecord {
  nodeId: string;
  recordId: string;
  vessel: string;
  date: string;
  person: string;
  savedAt: string;
  version: number;
  formData: string;
  /** Authoritative lock state read straight off the cloud Status field. */
  finalStatus: 'InProgress' | 'Final';
  /** The persisted official HTML snapshot. Present only on finalized records. */
  officialHtml?: string;
  /** Persisted Pass / Fail answers keyed `section:label`, read from their own column. */
  results?: Record<string, string>;
  /**
   * A Media archive URL that was already uploaded for this record during an
   * earlier Finish & Save attempt but whose finalization did not complete. A
   * retry reuses this URL instead of uploading a duplicate document. Durable
   * across reloads, stored in the draft's `lock.pdfMediaUrl` without Final.
   */
  pendingPdfMediaUrl?: string;
  /**
   * SHA-256 fingerprint of the snapshot the pending archive was built from.
   * Present alongside `pendingPdfMediaUrl`; a retry recomputes the fingerprint
   * from the current form data and rejects the reuse when they disagree, so a
   * stale archive from an edit never locks mismatched content.
   */
  pendingSnapshotFingerprint?: string;
}

export function extractLock(formData: string): ComplianceLock | null {
  try {
    const parsed = JSON.parse(formData) as { lock?: ComplianceLock };
    return parsed.lock ?? null;
  } catch {
    return null;
  }
}

/** The Pass / Fail answers carried inside a safety form JSON, for the results column. */
function snapshotFromFormData(formData: string): string {
  try {
    const parsed = JSON.parse(formData) as { inspection?: Record<string, string> };
    return buildSafetyResultSnapshot(parsed.inspection);
  } catch {
    return '';
  }
}

export function buildSafetyDrillsRecordId(vessel: string, date: string, id: string): string {
  const normalized = vessel.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  return `safetyDrills:${normalized}:${date.slice(0, 10)}:${id}`;
}

function recordFromNode(node: Awaited<ReturnType<typeof getNodes>>[number]): SafetyDrillsRecord | null {
  const recordId = getFieldValue(node, F.recordId) ?? '';
  if (isExcluded(recordId)) return null;
  const formData = getFieldValue(node, F.formData) ?? '';
  const lock = extractLock(formData);
  return {
    nodeId: node.id,
    recordId,
    vessel: getFieldValue(node, F.vessel) ?? '',
    date: getFieldValue(node, F.logDate) ?? '',
    person: getFieldValue(node, F.inspector) ?? '',
    savedAt: getFieldValue(node, F.lastEditedDate) ?? getFieldValue(node, F.createdDate) ?? '',
    version: Number(getFieldValue(node, F.version) ?? '1'),
    formData,
    finalStatus: (() => {
      const status = getFieldValue(node, F.status) ?? '';
      const isLocked =
        status === 'Final' ||
        status.toLowerCase() === 'final' ||
        lock?.finalStatus === 'Final';
      return isLocked ? 'Final' : 'InProgress';
    })(),
    officialHtml: getFieldValue(node, F.note) ?? '',
    results: readSafetyResultSnapshot(node),
    pendingPdfMediaUrl:
      lock && lock.finalStatus !== 'Final' && lock.pdfMediaUrl
        ? lock.pdfMediaUrl
        : undefined,
    pendingSnapshotFingerprint:
      lock && lock.finalStatus !== 'Final'
        ? lock.snapshotFingerprint
        : undefined,
  };
}

export async function saveSafetyDrills(record: Omit<SafetyDrillsRecord, 'nodeId' | 'savedAt' | 'version' | 'finalStatus'> & { html: string; version?: number }): Promise<SafetyDrillsRecord> {
  const date = record.date.slice(0, 10);
  const result = await saveSafetyDrillsLog(record.recordId, record.vessel, date, record.html, record.formData, record.person, record.version ?? 0, snapshotFromFormData(record.formData));
  if (!result.success) {
    const finalized = await loadSafetyDrills(record.recordId);
    if (finalized?.finalStatus === 'Final') {
      throw new Error('This record has been finalized and cannot be edited.');
    }
    throw new Error(`A newer version was saved by ${result.conflict?.lastEditedBy ?? 'another user'}. Reopen this record before saving again.`);
  }
  return { nodeId: result.nodeId, recordId: result.recordId, vessel: record.vessel, date, person: record.person, savedAt: result.lastEditedDate, version: result.version, formData: record.formData, finalStatus: 'InProgress', officialHtml: '', results: (() => { try { return (JSON.parse(record.formData) as { inspection?: Record<string, string> }).inspection ?? {}; } catch { return {}; } })() };
}

/**
 * Persist a draft record's form JSON with a `pendingArchive` reference, WITHOUT
 * marking it Final. This gives a retry across reloads and navigations a durable
 * place to find an already-uploaded Media URL, so a second Finish & Save finds
 * the archive instead of uploading a duplicate document. The record stays
 * editable (Status Draft) until `finalizeSafetyDrills` locks it, so this write
 * never blocks the owner and never fabricates completion.
 */
export async function persistDraftArchive(record: { recordId: string; vessel: string; date: string; person: string; version: number }, formData: string, html: string, pdfMediaUrl: string, snapshotFingerprint: string): Promise<SafetyDrillsRecord> {
  const parsed = JSON.parse(formData) as { lock?: ComplianceLock };
  const withPending = JSON.stringify({ ...parsed, lock: { ...(parsed.lock ?? {}), finalStatus: 'InProgress', pdfMediaUrl, snapshotFingerprint } });
  const saved = await saveSafetyDrills({ recordId: record.recordId, vessel: record.vessel, date: record.date, person: record.person, formData: withPending, html, version: record.version });
  return { ...saved, formData: withPending };
}

export async function finalizeSafetyDrills(record: { recordId: string; vessel: string; date: string; person: string; version: number }, lock: ComplianceLock, formData: string, officialHtml: string): Promise<SafetyDrillsRecord> {
  // Share the Incident Report sequence: a persisted, verified save establishes
  // Final directly. PDF export stays a separate document function and is never
  // a gate to locking the record.
  const withLock = JSON.stringify({ ...JSON.parse(formData), lock });
  // The locked Pass / Fail answers ride along in the finalization write itself,
  // so the read-only report keeps its verdicts without a separate save that
  // would bump the version and trip the finalizer's conflict check.
  const result = await finalizeSafetyRecord('Safety & Drills', record.recordId, lock.documentId, withLock, record.version, officialHtml, snapshotFromFormData(withLock));
  if (result.finalStatus === 'conflict') {
    throw new Error('This record changed while it was being finalized. Reopen it and try again.');
  }
  return { nodeId: result.nodeId, recordId: result.recordId, vessel: record.vessel, date: record.date, person: record.person, savedAt: result.lastEditedDate, version: result.version, formData: withLock, finalStatus: 'Final', officialHtml };
}

export async function addSafetyDrillsAddendum(recordId: string, addendum: { authoredBy: string; note: string; dated: string }, currentVersion: number): Promise<void> {
  const record = await loadSafetyDrills(recordId);
  if (!record) throw new Error('Record not found.');
  if (record.finalStatus !== 'Final') throw new Error('Addenda can only be attached to finalized records.');
  const parsed = JSON.parse(record.formData) as { lock?: ComplianceLock; addenda?: Array<{ authoredBy: string; note: string; dated: string }> };
  const addenda = [...(parsed.addenda ?? []), addendum];
  const result = await addSafetyRecordAddendum('Safety & Drills', recordId, JSON.stringify({ ...parsed, addenda }), currentVersion);
  if (result.finalStatus === 'conflict') {
    throw new Error('This record changed while the addendum was being saved. Reopen it and try again.');
  }
}

export async function loadSafetyDrills(recordId: string): Promise<SafetyDrillsRecord | null> {
  if (isExcluded(recordId)) return null;
  const nodes = await getNodes(PROJECT_ID);
  const node = nodes.find((item) => getFieldValue(item, F.recordId) === recordId && getFieldValue(item, F.recordType) === 'Safety & Drills');
  return node ? recordFromNode(node) : null;
}

export async function loadAllSafetyDrills(vessel: string): Promise<SafetyDrillsRecord[]> {
  const nodes = await getNodes(PROJECT_ID);
  return nodes
    .filter((node) => getFieldValue(node, F.recordType) === 'Safety & Drills' && getFieldValue(node, F.vessel)?.toLowerCase() === vessel.toLowerCase())
    .map(recordFromNode)
    .filter((record): record is SafetyDrillsRecord => record != null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/** Every Safety Inspection across all vessels, newest first. */
export async function loadSafetyDrillsAcrossVessels(): Promise<SafetyDrillsRecord[]> {
  const nodes = await getNodes(PROJECT_ID);
  return nodes
    .filter((node) => getFieldValue(node, F.recordType) === 'Safety & Drills')
    .map(recordFromNode)
    .filter((record): record is SafetyDrillsRecord => record != null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

/**
 * A per-vessel monthly requirement, derived from confirmed records only. A
 * record "satisfies" the month it covers when it is Final (Status Final).
 * Draft or incomplete records never satisfy a month and never advance the due
 * date. An archived PDF is optional and does not affect requirement status.
 */
export interface MonthlySafetyRequirement {
  vessel: string;
  /** The month (YYYY-MM) of the newest archived-and-locked inspection. */
  lastSatisfiedMonth: string | null;
  /** First day of the next month a requirement is due (YYYY-MM-DD), or null if none yet. */
  nextDueDate: string | null;
  /** True when a requirement is currently satisfied (a locked+archived inspection exists). */
  satisfied: boolean;
}

function monthKey(dateIso: string): string {
  return dateIso.slice(0, 7);
}

function firstOfNextMonth(month: string): string {
  const [y, m] = month.split('-').map(Number);
  const next = new Date(y, m, 1); // month is 0-based after split; new Date(y, m, 1) = first day of m+1
  return `${next.getFullYear()}-${String(next.getMonth() + 1).padStart(2, '0')}-01`;
}

function isConfirmedFinal(record: SafetyDrillsRecord): boolean {
  if (record.finalStatus !== 'Final') return false;
  const lock = extractLock(record.formData);
  return Boolean(lock && lock.finalStatus === 'Final');
}

/**
 * Derive the current monthly Safety Inspection requirement for each vessel from
 * its confirmed (locked Final) records. Deduplicates by the inspected month so
 * multiple records in one month never create duplicate requirements.
 */
export async function loadMonthlySafetyRequirements(): Promise<MonthlySafetyRequirement[]> {
  const records = await loadSafetyDrillsAcrossVessels();
  const byVessel = new Map<string, SafetyDrillsRecord[]>();
  for (const record of records) {
    const key = record.vessel.trim().toLowerCase();
    if (!key) continue;
    const list = byVessel.get(key) ?? [];
    list.push(record);
    byVessel.set(key, list);
  }
  const requirements: MonthlySafetyRequirement[] = [];
  for (const [key, vesselRecords] of byVessel) {
    let lastSatisfiedMonth: string | null = null;
    for (const record of vesselRecords) {
      if (!isConfirmedFinal(record)) continue;
      const mk = monthKey(record.date);
      if (!lastSatisfiedMonth || mk > lastSatisfiedMonth) {
        lastSatisfiedMonth = mk;
      }
    }
    const vesselName = vesselRecords[0]?.vessel ?? key;
    requirements.push({
      vessel: vesselName,
      lastSatisfiedMonth,
      nextDueDate: lastSatisfiedMonth ? firstOfNextMonth(lastSatisfiedMonth) : null,
      satisfied: lastSatisfiedMonth != null,
    });
  }
  requirements.sort((a, b) => a.vessel.localeCompare(b.vessel));
  return requirements;
}
