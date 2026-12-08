import { getNodes } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { addSafetyRecordAddendum, buildSafetyResultSnapshot, finalizeSafetyRecord, saveQuarterlyDrillLog } from '@/lib/logLibraryCloud';

/** The Pass / Fail answers carried inside a drill form JSON, for the results column. */
function snapshotFromFormData(formData: string): string {
  try {
    const parsed = JSON.parse(formData) as { checks?: Record<string, boolean> };
    const inspections: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed.checks ?? {})) inspections[k] = v ? 'Pass' : 'Fail';
    return buildSafetyResultSnapshot(inspections);
  } catch {
    return '';
  }
}

/**
 * The same answers for the screen. Once an item is answered at all, its stored
 * `false` is an explicit Fail (the drill document and the finalized report have
 * always read it that way), so it renders solid red instead of neutral gray.
 */
export function drillVerdicts(checks: Record<string, boolean> | undefined, answered: Record<string, boolean> | undefined): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of Object.keys(answered ?? {})) out[k] = checks?.[k] ? 'Pass' : 'Fail';
  return out;
}

import type { ComplianceLock } from '@/lib/complianceFinalization';

const PROJECT_ID = 'TjPzMUKZ83vUSiVf';
const F = { recordId: 'Record ID', recordType: 'Record Type', vessel: 'Vessel', logDate: 'Log Date', person: 'Person Providing Report', savedAt: 'Last Edited Date', createdAt: 'Created Date', version: 'Version', formData: 'Complete HTML Form Data', status: 'Status', note: '/attributes/note' } as const;

export type QuarterlyDrillRecord = {
  nodeId: string;
  recordId: string;
  vessel: string;
  date: string;
  captain: string;
  period: string;
  completed: string;
  savedAt: string;
  version: number;
  formData: string;
  /** Authoritative lock state read straight off the cloud Status field. */
  finalStatus: 'InProgress' | 'Final';
  /** The persisted official HTML snapshot. Present only on finalized records. */
  officialHtml?: string;
  /**
   * A Media archive URL already uploaded for this record during an earlier
   * Finish & Save attempt whose finalization did not complete. A retry reuses
   * this URL instead of uploading a duplicate document. Durable across
   * reloads, stored in the draft's `lock.pdfMediaUrl` without Final.
   */
  pendingPdfMediaUrl?: string;
  /**
   * SHA-256 fingerprint of the snapshot the pending archive was built from.
   * Present alongside `pendingPdfMediaUrl`; a retry recomputes the fingerprint
   * from the current form data and rejects the reuse when they disagree.
   */
  pendingSnapshotFingerprint?: string;
};
export const QUARTERS = ['January', 'April', 'July', 'October'] as const;
export type Quarter = typeof QUARTERS[number];
export const quarterForDate = (date: string): Quarter => { const month = Number(date.slice(5, 7)); return month <= 3 ? 'January' : month <= 6 ? 'April' : month <= 9 ? 'July' : 'October'; };
export const buildQuarterlyDrillRecordId = (vessel: string, date: string, period: string) => `quarterlyDrill:${vessel.toLowerCase().replace(/[^a-z0-9]/g, '')}:${date.slice(0, 4)}:${period.toLowerCase()}`;

export function extractLock(formData: string): ComplianceLock | null {
  try {
    const parsed = JSON.parse(formData) as { lock?: ComplianceLock };
    return parsed.lock ?? null;
  } catch {
    return null;
  }
}

const fromNode = (node: Awaited<ReturnType<typeof getNodes>>[number]): QuarterlyDrillRecord => {
  const formData = getFieldValue(node, F.formData) ?? '';
  let period = '';
  let completed = '';
  try { const data = JSON.parse(formData); period = data.period ?? ''; completed = data.completed ?? ''; } catch {}
  const lock = extractLock(formData);
  const finalStatus: QuarterlyDrillRecord['finalStatus'] =
    getFieldValue(node, F.status) === 'Final' || lock?.finalStatus === 'Final' ? 'Final' : 'InProgress';
  return {
    nodeId: node.id,
    recordId: getFieldValue(node, F.recordId) ?? '',
    vessel: getFieldValue(node, F.vessel) ?? '',
    date: getFieldValue(node, F.logDate) ?? '',
    captain: getFieldValue(node, F.person) ?? '',
    period,
    completed,
    savedAt: getFieldValue(node, F.savedAt) ?? getFieldValue(node, F.createdAt) ?? '',
    version: Number(getFieldValue(node, F.version) ?? '1'),
    formData,
    finalStatus,
    officialHtml: getFieldValue(node, F.note) ?? '',
    pendingPdfMediaUrl:
      lock && lock.finalStatus !== 'Final' && lock.pdfMediaUrl
        ? lock.pdfMediaUrl
        : undefined,
    pendingSnapshotFingerprint:
      lock && lock.finalStatus !== 'Final'
        ? lock.snapshotFingerprint
        : undefined,
  };
};

export async function saveQuarterlyDrill(record: Omit<QuarterlyDrillRecord, 'nodeId' | 'savedAt' | 'version' | 'finalStatus'> & { html: string; version?: number }) {
  const result = await saveQuarterlyDrillLog(record.recordId, record.vessel, record.date, record.html, record.formData, record.captain, record.completed === 'Complete', record.version ?? 0, snapshotFromFormData(record.formData));
  if (!result.success) {
    const finalized = await loadQuarterlyDrill(record.recordId);
    if (finalized?.finalStatus === 'Final') {
      throw new Error('This record has been finalized and cannot be edited.');
    }
    throw new Error(`A newer version was saved by ${result.conflict?.lastEditedBy ?? 'another user'}. Reopen this record before saving again.`);
  }
  return { ...record, nodeId: result.nodeId, savedAt: result.lastEditedDate, version: result.version, finalStatus: 'InProgress' as const, officialHtml: '' };
}

/**
 * Persist a draft record's form JSON with a `pendingArchive` reference, WITHOUT
 * marking it Final. This gives a retry across reloads and navigations a durable
 * place to find an already-uploaded Media URL, so a second Finish & Save finds
 * the archive instead of uploading a duplicate document. The record stays
 * editable (Status Draft/Completed) until `finalizeQuarterlyDrill` locks it.
 */
export async function persistDraftArchive(record: { recordId: string; vessel: string; date: string; captain: string; completed: string; version: number }, formData: string, html: string, pdfMediaUrl: string, snapshotFingerprint: string): Promise<QuarterlyDrillRecord> {
  const parsed = JSON.parse(formData) as { lock?: ComplianceLock };
  const withPending = JSON.stringify({ ...parsed, lock: { ...(parsed.lock ?? {}), finalStatus: 'InProgress', pdfMediaUrl, snapshotFingerprint } });
  const saved = await saveQuarterlyDrill({ recordId: record.recordId, vessel: record.vessel, date: record.date, captain: record.captain, period: (parsed as { period?: string }).period ?? '', completed: record.completed, formData: withPending, html, version: record.version });
  return { ...saved, formData: withPending };
}

/** Persist the immutable lock and snapshot; returns the finalized record. */
export async function finalizeQuarterlyDrill(record: { recordId: string; vessel: string; date: string; captain: string; version: number }, lock: ComplianceLock, formData: string, officialHtml: string): Promise<QuarterlyDrillRecord> {
  // Share the Incident Report sequence: a persisted, verified save establishes
  // Final directly. PDF export stays a separate document function and is never
  // a gate to locking the record.
  const withLock = JSON.stringify({ ...JSON.parse(formData), lock });
  // The Pass / Fail answers ride along in the finalization write itself, so the
  // locked report keeps them without a separate save bumping the version.
  const result = await finalizeSafetyRecord('Quarterly Drills', record.recordId, lock.documentId, withLock, record.version, officialHtml, snapshotFromFormData(withLock));
  if (result.finalStatus === 'conflict') {
    throw new Error('This record changed while it was being finalized. Reopen it and try again.');
  }
  const period = JSON.parse(formData).period ?? '';
  return { nodeId: result.nodeId, recordId: result.recordId, vessel: record.vessel, date: record.date, captain: record.captain, period, completed: 'Complete', savedAt: result.lastEditedDate, version: result.version, formData: withLock, finalStatus: 'Final', officialHtml };
}

/** Attach a separately dated, attributed addendum without altering the finalized original. */
export async function addQuarterlyDrillAddendum(recordId: string, addendum: { authoredBy: string; note: string; dated: string }, currentVersion: number): Promise<void> {
  const record = await loadQuarterlyDrill(recordId);
  if (!record) throw new Error('Record not found.');
  if (record.finalStatus !== 'Final') throw new Error('Addenda can only be attached to finalized records.');
  const parsed = JSON.parse(record.formData) as { lock?: ComplianceLock; addenda?: Array<{ authoredBy: string; note: string; dated: string }> };
  const addenda = [...(parsed.addenda ?? []), addendum];
  const result = await addSafetyRecordAddendum('Quarterly Drills', recordId, JSON.stringify({ ...parsed, addenda }), currentVersion);
  if (result.finalStatus === 'conflict') {
    throw new Error('This record changed while the addendum was being saved. Reopen it and try again.');
  }
}

export async function loadQuarterlyDrill(recordId: string) {
  const nodes = await getNodes(PROJECT_ID);
  const node = nodes.find((item) => getFieldValue(item, F.recordId) === recordId && getFieldValue(item, F.recordType) === 'Quarterly Drills');
  return node ? fromNode(node) : null;
}
export async function loadQuarterlyDrills(vessel: string) {
  const nodes = await getNodes(PROJECT_ID);
  return nodes.filter((node) => getFieldValue(node, F.recordType) === 'Quarterly Drills' && getFieldValue(node, F.vessel)?.toLowerCase() === vessel.toLowerCase()).map(fromNode).sort((a, b) => b.date.localeCompare(a.date));
}

/** Every Safety Drill across all vessels, newest first. */
export async function loadQuarterlyDrillsAcrossVessels(): Promise<QuarterlyDrillRecord[]> {
  const nodes = await getNodes(PROJECT_ID);
  return nodes.filter((node) => getFieldValue(node, F.recordType) === 'Quarterly Drills').map(fromNode).sort((a, b) => b.date.localeCompare(a.date));
}
