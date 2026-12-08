/**
 * Incident Report persistence.
 *
 * Primary: Taskade cloud (Frogo Logs Library)
 * Fallback: IndexedDB for offline recovery
 *
 * Keys: incidentReport_[boatName]_[reportId]
 */

import {
  saveIncidentReport,
  loadAllIncidentReports,
  loadIncidentReport,
  deleteIncidentReport,
  loadIncidentFolderReports,
  loadIncidentFolders,
  markIncidentFolderComplete,
  buildIncidentFolderTitle,
  createIncidentFolder,
  reconcileIncidentFolders,
  saveWorkRestCloudRecord,
  loadIncidentFolderWorkRestRecords,
  type WorkRestCloudRecord,
} from '@/lib/logLibraryCloud';
import type { CloudRecordMetadata, IncidentFolderHandle } from '@/lib/logLibraryCloud';
import type { WorkRestHistory } from '@/lib/workRestHistory';
import { uploadFile } from '@/lib/genesis-data';

export { buildIncidentFolderTitle, markIncidentFolderComplete, createIncidentFolder };
export type { IncidentFolderHandle };

const DB_NAME = 'frogo_incident_reports';
const DB_VERSION = 2;
const STORE_NAME = 'reports';

/* ── Types ── */

export interface AssistingPerson {
  firstName: string;
  lastName: string;
  type: 'Passenger' | 'Crew';
}

export interface Witness {
  firstName: string;
  lastName: string;
  type: 'Passenger' | 'Crew';
  contactInfo: string;
  statement: string;
}

export interface IncidentChemicalTestPerson {
  id: string;
  name: string;
  directlyInvolved: boolean;
  uscgCredentialed: 'Yes' | 'No' | '';
  drugUrineWithin32Hours: 'Yes' | 'No' | 'Refused' | '';
  drugSpecimenAt: string;
  alcoholWithin2Hours: 'Yes' | 'No' | 'Refused' | '';
  alcoholSpecimen: 'Saliva' | 'Blood' | 'Breath' | '';
  alcoholSpecimenAt: string;
  alcoholResult: string;
}

export interface IncidentChemicalLab {
  name: string;
  address: string;
  telephone: string;
  email: string;
}

export interface IncidentChemicalTestingEvidence {
  verified: boolean;
  verifiedBy: string;
  verifiedAt: string;
  sourceDescription: string;
  explanation: string;
  people: IncidentChemicalTestPerson[];
  drugLab: IncidentChemicalLab;
  alcoholLab: IncidentChemicalLab;
}

export interface IncidentReport {
  id: string;
  boatName: string;
  /* ── Incident Information ── */
  vessel: string;
  incidentDate: string;
  incidentTime: string;
  amPm: 'AM' | 'PM' | '';
  vesselLocation: string;
  weatherConditions: string;
  /* ── Reporter ── */
  reporterName: string;
  reporterAddress: string;
  reporterTelephone: string;
  reporterStatus: 'Passenger' | 'Employee' | 'Other' | '';
  reporterStatusOther: string;
  /* ── Injured Party ── */
  injuredName: string;
  injuredAddress: string;
  injuredStatus: 'Passenger' | 'Employee' | 'Other' | '';
  injuredStatusOther: string;
  injuredHeight: string;
  injuredWeight: string;
  injuredBuild: string;
  injuredHealth: string;
  injuredConditions: string;
  /* ── Incident Description ── */
  incidentDescription: string;
  /* ── Response Actions ── */
  cprPerformed: boolean;
  aedUsed: boolean;
  oxygenAdministered: boolean;
  bandageFirstAid: boolean;
  otherAction: string;
  uscgActions: string;
  /* ── Flotation Device ── */
  usedFlotationDevice: boolean | null;
  flotationDeviceType: 'Noodle' | 'Boogie Board' | 'Life Jacket' | 'Other' | '';
  flotationDeviceOther: string;
  /* ── Statements ── */
  statementsMade: boolean | null;
  statementsText: string;
  /* ── Assisting Persons ── */
  assistingPersons: AssistingPerson[];
  /* ── Witnesses ── */
  witnesses: Witness[];
  /* ── Alcohol test strip evidence ── */
  alcoholTestStripPhoto: string;
  alcoholTestStripPhotoName: string;
  alcoholTestStripPhotoMediaId?: string;
  /** Structured test facts are entered only after checking the cited source record. */
  chemicalTestingEvidence?: IncidentChemicalTestingEvidence;
  /* ── Signature ── */
  signature: string;
  signatureImageUrl?: string;
  signatureImageMediaId?: string;
  signatureImageName?: string;
  signatureDate: string;
  /* ── Procedures Checklist ── */
  checklist: Record<string, boolean>;
  /* ── Metadata ── */
  title: string;
  status: 'open' | 'investigating' | 'resolved' | 'closed';
  htmlContent: string;
  createdAt: string;
  /** Permanent incident folder id. Every report for one incident shares this value. */
  parentIncidentId?: string;
  /** The folder's name, "Injured Party Name - MM-DD-YYYY" (plus " - Incident N"). */
  folderTitle?: string;
  /** Which incident this is for the same person on the same date. 1 unless repeated. */
  incidentNumber?: number;
  /** Whose statement this individual report is. */
  personName: string;
  personRole: string;
  /** Set once the report is confirmed stored in the shared library. */
  savedAt?: string;
  cloudVersion?: number;
  /**
   * Official status. Absent on every report saved before Finalize existed, which
   * reads as a Draft and is never changed by opening or closing the report.
   */
  finalStatus?: 'Draft' | 'Final';
  finalizedAt?: string;
  finalizedBy?: string;
  /** Every official HTML document exported from this report, oldest first. */
  finalVersions?: IncidentFinalVersion[];
  /**
   * What kind of record this is inside its incident folder. Absent on every
   * record saved before witness statements existed, which reads as the incident
   * report itself.
   */
  recordKind?: 'incident_report' | 'witness_statement' | 'cg2692' | 'cg2692b' | 'work_rest_96h';
  medicalTreatmentBeyondFirstAid?: 'Yes' | 'No' | 'Unknown' | '';
  routineDutiesUnfit?: 'Yes' | 'No' | 'Unknown' | '';
  /** Witness statements only: the primary incident report this statement belongs to. */
  witnessOfReportId?: string;
  /** Witness statements only: when the statement was given. */
  statementDate?: string;
  statementTime?: string;
  /**
   * CG-2692 records only: the Coast Guard report built from this incident folder.
   * Its shape is Cg2692Payload in lib/cg2692Data, kept structural here so the two
   * modules never import each other at runtime.
   */
  cg2692?: Record<string, unknown>;
  cg2692b?: Record<string, unknown>;
}

/** True for a witness statement record, false for an incident report. */
export function isWitnessStatement(report: Pick<IncidentReport, 'recordKind'>): boolean {
  return report.recordKind === 'witness_statement';
}

/** True for a Coast Guard CG-2692 record filed inside an incident folder. */
export function isCg2692(report: Pick<IncidentReport, 'recordKind'>): boolean {
  return report.recordKind === 'cg2692';
}

/**
 * Whether a report or witness statement has real, substantive content saved -
 * the single "Complete / Incomplete" signal shown everywhere a report is
 * listed. This looks at what the crew actually wrote, not at optional
 * metadata or a status flag: a report that already carries its narrative
 * (or a signature) is complete even if the "Role" field was left blank, even
 * if it predates the Final/Draft status flag, and even before Finalize All
 * has run on its folder. An empty shell with no name and nothing written is
 * the only thing this reports as Incomplete.
 */
export function isReportContentComplete(report: IncidentReport): boolean {
  const name = (report.personName || report.reporterName || '').trim();
  if (!name) return false;
  if (report.finalStatus === 'Final') return true;
  if (isWitnessStatement(report)) {
    return Boolean((report.statementsText || '').trim() || (report.signature || '').trim() || report.signatureImageUrl);
  }
  return Boolean((report.incidentDescription || '').trim() || (report.signature || '').trim() || report.signatureImageUrl);
}

/** The fields the official document prints for one witness statement. */
export interface WitnessStatementRecord {
  id: string;
  personName?: string;
  reporterName?: string;
  personRole?: string;
  reporterTelephone?: string;
  reporterAddress?: string;
  statementsText?: string;
  statementDate?: string;
  statementTime?: string;
  signature?: string;
  signatureImageUrl?: string;
  signatureDate?: string;
  savedAt?: string;
  createdAt?: string;
}

/**
 * A blank witness statement joined to an incident that already exists.
 * It carries the incident's own folder id, vessel and date, so no new folder is
 * created and the statement files itself beside the primary report.
 */
export function buildWitnessStatementRecord(parent: IncidentReport, id?: string): IncidentReport {
  const base = emptyReport(parent.boatName, id || crypto.randomUUID());
  base.recordKind = 'witness_statement';
  base.witnessOfReportId = parent.id;
  base.parentIncidentId = parent.parentIncidentId || parent.id;
  base.folderTitle = parent.folderTitle;
  base.incidentNumber = parent.incidentNumber;
  base.vessel = parent.vessel;
  base.incidentDate = parent.incidentDate;
  base.incidentTime = parent.incidentTime;
  base.amPm = parent.amPm;
  base.vesselLocation = parent.vesselLocation;
  base.weatherConditions = parent.weatherConditions;
  /* Kept so the statement stays inside the same injured party's folder. */
  base.injuredName = parent.injuredName;
  base.personRole = 'Witness';
  base.statementsMade = true;
  base.statementDate = new Date().toISOString().slice(0, 10);
  base.statementTime = '';
  return base;
}

/** "Witness Statement - Name - MM-DD-YYYY", the label a saved statement is listed under. */
export function buildWitnessStatementLabel(statement: IncidentReport): string {
  const name = (statement.personName || statement.reporterName || '').trim() || 'Unnamed witness';
  const date = (statement.statementDate || statement.signatureDate || statement.incidentDate || '').slice(0, 10);
  const [y, m, d] = date.split('-');
  const stamp = y && m && d ? `${m}-${d}-${y}` : date;
  return `Witness Statement - ${name}${stamp ? ` - ${stamp}` : ''}`;
}

/**
 * One official export of a report, kept beside the editable source report.
 * A later revision is appended as a new version and never replaces an earlier one.
 *
 * The snapshot holds the structured answers exactly as they were finalized. It
 * omits the generated HTML and the photo data URL so the stored record does not
 * carry a second copy of the same image: the photograph stays attached to the
 * report itself and is merged back in when the document is rendered again.
 */
export interface IncidentFinalVersion {
  version: number;
  finalizedAt: string;
  finalizedBy: string;
  fileName: string;
  snapshot: Omit<IncidentReport, 'htmlContent' | 'finalVersions' | 'alcoholTestStripPhoto'>;
  /** The witness statements that were in the folder when this document was made. */
  witnessStatements?: WitnessStatementRecord[];
  /** Completed work/rest histories that were in the folder when this document was made. */
  workRestHistories?: WorkRestHistory[];
}

/** The structured snapshot stored with an official export. */
export function buildFinalSnapshot(report: IncidentReport): IncidentFinalVersion['snapshot'] {
  const { htmlContent: _html, finalVersions: _versions, alcoholTestStripPhoto: _photo, signature, ...rest } = report;
  return isInlineImage(signature)
    ? { ...rest, signature: '', signatureImageUrl: signature }
    : { ...rest, signature };
}

interface StoredReport {
  key: string;
  report: IncidentReport;
}

export function emptyReport(boatName: string, id?: string): IncidentReport {
  return {
    id: id || crypto.randomUUID(),
    boatName,
    vessel: boatName,
    incidentDate: new Date().toISOString().slice(0, 10),
    incidentTime: '',
    amPm: '',
    vesselLocation: '',
    weatherConditions: '',
    reporterName: '',
    reporterAddress: '',
    reporterTelephone: '',
    reporterStatus: '',
    reporterStatusOther: '',
    injuredName: '',
    injuredAddress: '',
    injuredStatus: '',
    injuredStatusOther: '',
    injuredHeight: '',
    injuredWeight: '',
    injuredBuild: '',
    injuredHealth: '',
    injuredConditions: '',
    medicalTreatmentBeyondFirstAid: '',
    routineDutiesUnfit: '',
    incidentDescription: '',
    cprPerformed: false,
    aedUsed: false,
    oxygenAdministered: false,
    bandageFirstAid: false,
    otherAction: '',
    uscgActions: '',
    usedFlotationDevice: null,
    flotationDeviceType: '',
    flotationDeviceOther: '',
    statementsMade: null,
    statementsText: '',
    assistingPersons: [],
    witnesses: [],
    alcoholTestStripPhoto: '',
    alcoholTestStripPhotoName: '',
    signature: '',
    signatureDate: new Date().toISOString().slice(0, 10),
    checklist: {},
    title: '',
    status: 'open',
    htmlContent: '',
    createdAt: new Date().toISOString(),
    personName: '',
    personRole: '',
  };
}

function cloudMetaToReport(meta: CloudRecordMetadata): IncidentReport {
  let savedForm: Partial<IncidentReport> = {};
  if (meta.completeFormData) {
    try { savedForm = JSON.parse(meta.completeFormData) as Partial<IncidentReport>; } catch { /* legacy HTML-only record */ }
  }

  const fallback = emptyReport(meta.vessel || 'Calypso', meta.recordId);
  return {
    ...fallback,
    ...savedForm,
    id: meta.recordId,
    boatName: (savedForm.boatName || meta.vessel || fallback.boatName).toLowerCase(),
    vessel: savedForm.vessel || meta.vessel || fallback.vessel,
    incidentDate: savedForm.incidentDate || meta.logDate || fallback.incidentDate,
    reporterName: savedForm.reporterName || meta.reporterName || '',
    signature: savedForm.signature || meta.signatureData || '',
    title: savedForm.title || meta.title,
    status: savedForm.status || (meta.status === 'Completed' ? 'resolved' : 'open'),
    htmlContent: meta.htmlContent || savedForm.htmlContent || '',
    createdAt: savedForm.createdAt || meta.createdDate || fallback.createdAt,
    parentIncidentId: savedForm.parentIncidentId || meta.sharedIncidentId || undefined,
    folderTitle: savedForm.folderTitle || undefined,
    incidentNumber: savedForm.incidentNumber || meta.incidentNumber || 1,
    personName: savedForm.personName || meta.reporterName || '',
    personRole: savedForm.personRole || meta.personRole || '',
    savedAt: savedForm.savedAt || meta.savedAt || meta.lastEditedDate || undefined,
    cloudVersion: meta.version,
  };
}

/* ── IndexedDB helpers ── */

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

function buildKey(boatName: string, reportId: string): string {
  return `incidentReport_${boatName}_${reportId}`;
}

async function saveToIndexedDB(report: IncidentReport): Promise<void> {
  const db = await openDB();
  const key = buildKey(report.boatName, report.id);
  const record: StoredReport = { key, report: { ...report, htmlContent: '' } };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.put(record);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

async function loadAllFromIndexedDB(boatName: string): Promise<IncidentReport[]> {
  const db = await openDB();
  const prefix = `incidentReport_${boatName}_`;
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.openCursor();
    const reports: IncidentReport[] = [];
    req.onsuccess = () => {
      const cursor = req.result;
      if (cursor) {
        const record = cursor.value as StoredReport;
        if (record.key.startsWith(prefix)) {
          reports.push(record.report);
        }
        cursor.continue();
      } else {
        db.close();
        reports.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
        resolve(reports);
      }
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function loadFromIndexedDB(boatName: string, reportId: string): Promise<IncidentReport | null> {
  const db = await openDB();
  const key = buildKey(boatName, reportId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const store = tx.objectStore(STORE_NAME);
    const req = store.get(key);
    req.onsuccess = () => {
      db.close();
      const record = req.result as StoredReport | undefined;
      resolve(record ? record.report : null);
    };
    req.onerror = () => { db.close(); reject(req.error); };
  });
}

async function deleteFromIndexedDB(boatName: string, reportId: string): Promise<void> {
  const db = await openDB();
  const key = buildKey(boatName, reportId);
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    store.delete(key);
    tx.oncomplete = () => { db.close(); resolve(); };
    tx.onerror = () => { db.close(); reject(tx.error); };
  });
}

/* ── Public API (cloud primary, IndexedDB fallback) ── */

export interface IncidentSaveProgress {
  stage: 'uploading' | 'saving';
  report: IncidentReport;
  attachmentName?: string;
}

export type IncidentSaveProgressHandler = (progress: IncidentSaveProgress) => void;

function isInlineImage(value: string | undefined): value is string {
  return typeof value === 'string' && /^data:image\/[^;,]+;base64,/i.test(value);
}

async function uploadInlineImage(dataUrl: string, name: string) {
  const response = await fetch(dataUrl);
  if (!response.ok) throw new Error(`Could not prepare "${name}" for upload. The original remains in the recovery draft.`);
  const blob = await response.blob();
  const file = new File([blob], name, { type: blob.type || 'image/png' });
  try {
    return await uploadFile(file);
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Upload failed.';
    throw new Error(detail.includes(name) ? detail : `Could not upload "${name}": ${detail}`);
  }
}

async function prepareReportAttachments(
  report: IncidentReport,
  onProgress: IncidentSaveProgressHandler,
): Promise<IncidentReport> {
  let prepared = report;
  const uploadedByData = new Map<string, Awaited<ReturnType<typeof uploadFile>>>();

  const upload = async (dataUrl: string, name: string) => {
    const existing = uploadedByData.get(dataUrl);
    if (existing) return existing;
    onProgress({ stage: 'uploading', report: prepared, attachmentName: name });
    const stored = await uploadInlineImage(dataUrl, name);
    uploadedByData.set(dataUrl, stored);
    return stored;
  };

  if (isInlineImage(prepared.alcoholTestStripPhoto)) {
    const name = prepared.alcoholTestStripPhotoName || 'Alcohol test strip photo';
    const stored = await upload(prepared.alcoholTestStripPhoto, name);
    prepared = {
      ...prepared,
      alcoholTestStripPhoto: stored.url,
      alcoholTestStripPhotoName: stored.name || name,
      alcoholTestStripPhotoMediaId: stored.mediaId,
    };
    onProgress({ stage: 'uploading', report: prepared });
  }

  const inlineSignature = isInlineImage(prepared.signature)
    ? prepared.signature
    : isInlineImage(prepared.signatureImageUrl) ? prepared.signatureImageUrl : '';
  if (inlineSignature) {
    const name = prepared.signatureImageName || 'Incident report signature';
    const stored = await upload(inlineSignature, name);
    prepared = {
      ...prepared,
      signature: isInlineImage(prepared.signature) ? '' : prepared.signature,
      signatureImageUrl: stored.url,
      signatureImageMediaId: stored.mediaId,
      signatureImageName: stored.name || name,
    };
    onProgress({ stage: 'uploading', report: prepared });
  }

  const originalVersions = prepared.finalVersions;
  if (originalVersions?.length) {
    const versions: IncidentFinalVersion[] = [];
    for (const version of originalVersions) {
      const snapshot = version.snapshot;
      const inlineSignature = isInlineImage(snapshot.signatureImageUrl)
        ? snapshot.signatureImageUrl
        : isInlineImage(snapshot.signature) ? snapshot.signature : '';
      if (inlineSignature) {
        const name = snapshot.signatureImageName || 'Final report signature';
        const stored = await upload(inlineSignature, name);
        versions.push({
          ...version,
          snapshot: {
            ...snapshot,
            signature: isInlineImage(snapshot.signature) ? '' : snapshot.signature,
            signatureImageUrl: stored.url,
            signatureImageMediaId: stored.mediaId,
            signatureImageName: stored.name || name,
          },
        });
        prepared = { ...prepared, finalVersions: [...versions, ...originalVersions.slice(versions.length)] };
        onProgress({ stage: 'uploading', report: prepared });
      } else {
        versions.push(version);
      }
    }
    prepared = { ...prepared, finalVersions: versions };
  }

  return prepared;
}

export async function saveReport(
  report: IncidentReport,
  onProgress?: IncidentSaveProgressHandler,
): Promise<IncidentReport> {
  let prepared = report;
  const notify = (progress: IncidentSaveProgress) => {
    prepared = progress.report;
    saveDraft(prepared);
    onProgress?.(progress);
  };

  try {
    notify({ stage: 'uploading', report: prepared });
    prepared = await prepareReportAttachments(prepared, notify);
    notify({ stage: 'saving', report: prepared });
    const { htmlContent: _generatedHtml, ...structuredReport } = prepared;
    const completeFormData = JSON.stringify(structuredReport);

    await saveIncidentReport({
      id: prepared.id,
      boatName: prepared.boatName,
      vessel: prepared.vessel,
      incidentDate: prepared.incidentDate,
      reporterName: prepared.personName || prepared.reporterName,
      htmlContent: '',
      completeFormData,
      signatureData: '',
      createdBy: prepared.personName || prepared.reporterName || 'Crew',
      parentIncidentId: prepared.parentIncidentId,
      status: prepared.status,
      createdAt: prepared.createdAt,
      clientVersion: prepared.cloudVersion,
      injuredName: prepared.injuredName,
      personRole: prepared.personRole,
    });

    const confirmed = await loadIncidentReport(prepared.id);
    if (!confirmed) throw new Error('Cloud confirmation did not return the saved report.');
    if (confirmed.completeFormData !== completeFormData) {
      throw new Error('Cloud confirmation did not preserve every report field.');
    }
    const restored = { ...cloudMetaToReport(confirmed), htmlContent: '' };

    await saveToIndexedDB(restored).catch(() => {});
    return restored;
  } catch (error) {
    await saveToIndexedDB({ ...prepared, htmlContent: '' }).catch(() => {});
    throw error;
  }
}

export async function loadAllReports(boatName: string): Promise<IncidentReport[]> {
  // Two folders for the same injured party on the same date are always the same
  // incident. Fold any duplicates into one permanent folder before loading, so the
  // library always groups by name + date - this is a best-effort repair pass and
  // never blocks loading if it fails.
  try { await reconcileIncidentFolders(boatName); } catch { /* fall through to load anyway */ }

  // Try cloud first
  try {
    const metas = await loadAllIncidentReports(boatName);
    if (metas.length > 0) {
      /* CG-2692 forms live in the same folders but are not incident reports, so
         they never appear in the library list or its counts. */
      return metas.map(cloudMetaToReport).filter((r) => !isCg2692(r) && r.recordKind !== 'cg2692b');
    }
  } catch { /* fall through */ }

  // Fall back to IndexedDB
  const offline = await loadAllFromIndexedDB(boatName);
  return offline.filter((r) => !isCg2692(r) && r.recordKind !== 'cg2692b');
}

export async function loadReport(boatName: string, reportId: string): Promise<IncidentReport | null> {
  // Try cloud first
  try {
    const meta = await loadIncidentReport(reportId);
    if (meta) return cloudMetaToReport(meta);
  } catch { /* fall through */ }

  // Fall back to IndexedDB
  return loadFromIndexedDB(boatName, reportId);
}

/**
 * Every individual report and witness statement stored inside one incident
 * folder, oldest first.
 *
 * A CG-2692 filed in the same folder is deliberately left out: it is a Coast
 * Guard form built from these records, not one of them, so it never changes a
 * folder's report count, completion state or finalized package. Read those with
 * loadFolderCg2692Records.
 */
export async function loadFolderReports(folderId: string): Promise<IncidentReport[]> {
  const metas = await loadIncidentFolderReports(folderId);
  return metas.map(cloudMetaToReport).filter((r) => !isCg2692(r) && r.recordKind !== 'cg2692b');
}

/** The CG-2692 records filed inside one incident folder, oldest first. */
export async function loadFolderCg2692Records(folderId: string): Promise<IncidentReport[]> {
  const metas = await loadIncidentFolderReports(folderId);
  return metas
    .map(cloudMetaToReport)
    .filter(isCg2692)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

export async function loadFolderCg2692bRecords(folderId: string): Promise<IncidentReport[]> {
  const metas = await loadIncidentFolderReports(folderId);
  return metas
    .map(cloudMetaToReport)
    .filter((r) => r.recordKind === 'cg2692b')
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

const WORK_REST_DRAFT_PREFIX = 'frogo:workRestDraft:';

export function saveWorkRestDraft(history: WorkRestHistory): void {
  try { window.localStorage.setItem(`${WORK_REST_DRAFT_PREFIX}${history.id}`, JSON.stringify(history)); } catch { /* cloud save remains available */ }
}

export function loadWorkRestDraft(historyId: string): WorkRestHistory | null {
  try {
    const raw = window.localStorage.getItem(`${WORK_REST_DRAFT_PREFIX}${historyId}`);
    return raw ? JSON.parse(raw) as WorkRestHistory : null;
  } catch { return null; }
}

export function clearWorkRestDraft(historyId: string): void {
  try { window.localStorage.removeItem(`${WORK_REST_DRAFT_PREFIX}${historyId}`); } catch { /* nothing to clear */ }
}

function workRestFromCloud(meta: CloudRecordMetadata): WorkRestHistory | null {
  if (!meta.completeFormData) return null;
  try {
    const parsed = JSON.parse(meta.completeFormData) as Partial<WorkRestHistory>;
    if (!parsed.id || !parsed.folderId || !parsed.personName) return null;
    return {
      ...parsed,
      id: meta.recordId,
      folderId: meta.sharedIncidentId,
      activities: Array.isArray(parsed.activities) ? parsed.activities : [],
      status: parsed.status === 'Complete' ? 'Complete' : 'Draft',
      reviewNeeded: parsed.reviewNeeded === true,
      reviewReason: parsed.reviewReason || '',
      createdAt: parsed.createdAt || meta.createdDate,
      savedAt: parsed.savedAt || meta.savedAt || meta.lastEditedDate,
      savedBy: parsed.savedBy || meta.lastEditedBy,
    } as WorkRestHistory;
  } catch { return null; }
}

/** Saves and confirms one worksheet in the existing incident folder. */
export async function saveWorkRestHistory(history: WorkRestHistory): Promise<WorkRestHistory> {
  if (!history.folderId || !history.personName.trim()) throw new Error('Select a captain or crew member before saving this history.');
  const stamped: WorkRestHistory = { ...history, savedAt: new Date().toISOString() };
  const completeFormData = JSON.stringify(stamped);
  const record: WorkRestCloudRecord = {
    id: stamped.id,
    reportId: stamped.reportId,
    folderId: stamped.folderId,
    vessel: stamped.vessel,
    incidentDate: stamped.incidentDate,
    personName: stamped.personName,
    personRole: stamped.personRole,
    status: stamped.status,
    createdAt: stamped.createdAt,
    savedAt: stamped.savedAt,
    savedBy: stamped.savedBy || 'Manager',
    completeFormData,
  };
  saveWorkRestDraft(stamped);
  await saveWorkRestCloudRecord(record);
  const confirmed = (await loadFolderWorkRestHistories(stamped.folderId)).find((item) => item.id === stamped.id);
  if (!confirmed || confirmed.savedAt !== stamped.savedAt || confirmed.personName !== stamped.personName || confirmed.activities.length !== stamped.activities.length) {
    throw new Error('The cloud copy could not be confirmed. Your local draft is preserved; retry the save.');
  }
  clearWorkRestDraft(stamped.id);
  return confirmed;
}

export async function loadFolderWorkRestHistories(folderId: string): Promise<WorkRestHistory[]> {
  const records = await loadIncidentFolderWorkRestRecords(folderId);
  return records.map(workRestFromCloud).filter((record): record is WorkRestHistory => record != null);
}

export interface IncidentFolderSummary {
  folderId: string;
  title: string;
  injuredPartyName: string;
  incidentDate: string;
  vessel: string;
  status: 'Draft' | 'Completed';
  createdAt: string;
  reportCount: number;
  incidentNumber: number;
}

/** All incident folders for a vessel with a live count of the reports inside each. */
export async function loadFolders(boatName: string): Promise<IncidentFolderSummary[]> {
  const [folders, reports] = await Promise.all([
    loadIncidentFolders(boatName),
    loadAllIncidentReports(boatName),
  ]);
  const counts = new Map<string, number>();
  for (const r of reports) {
    if (!r.sharedIncidentId) continue;
    counts.set(r.sharedIncidentId, (counts.get(r.sharedIncidentId) ?? 0) + 1);
  }
  return folders.map((f) => ({
    folderId: f.recordId,
    title: f.title,
    injuredPartyName: f.injuredPartyName,
    incidentDate: f.logDate,
    vessel: f.vessel,
    status: f.status,
    createdAt: f.createdDate,
    reportCount: counts.get(f.recordId) ?? 0,
    incidentNumber: f.incidentNumber,
  }));
}

/* ── Draft autosave (device-local, so nothing typed is lost before a cloud save) ── */

const DRAFT_PREFIX = 'frogo:incidentDraft:';

export function saveDraft(report: IncidentReport): void {
  try {
    window.localStorage.setItem(`${DRAFT_PREFIX}${report.id}`, JSON.stringify({ ...report, htmlContent: '' }));
  } catch { /* storage full or unavailable - cloud save is still the source of truth */ }
}

export function loadDraft(reportId: string): IncidentReport | null {
  try {
    const raw = window.localStorage.getItem(`${DRAFT_PREFIX}${reportId}`);
    return raw ? (JSON.parse(raw) as IncidentReport) : null;
  } catch {
    return null;
  }
}

export function clearDraft(reportId: string): void {
  try {
    window.localStorage.removeItem(`${DRAFT_PREFIX}${reportId}`);
  } catch { /* nothing to clean up */ }
}

export async function deleteReport(boatName: string, reportId: string): Promise<void> {
  // Delete from cloud. A finalized report is refused here (immutable compliance
  // document); the error must propagate so the caller can tell the user rather
  // than half-deleting the record (removed locally, left on cloud).
  await deleteIncidentReport(reportId);

  // Delete from local only after the cloud delete is accepted.
  await deleteFromIndexedDB(boatName, reportId).catch(() => {});
}

/* ── HTML Builder ── */

const esc = (s: string | undefined | null) =>
  (s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '<br>');

const field = (label: string, value: string) =>
  `<div class="field"><span class="flbl">${esc(label)}:</span><span class="fval">${esc(value || '—')}</span></div>`;

const checkbox = (label: string, checked: boolean) =>
  `<div class="chk-item"><span class="chk-box">${checked ? '☑' : '☐'}</span><span class="chk-lbl">${esc(label)}</span></div>`;

const yesNo = (v: boolean | null) => v === true ? 'Yes' : v === false ? 'No' : '—';

export function buildIncidentHtml(report: IncidentReport): string {
  const fmtDate = (d: string) => {
    if (!d) return '—';
    const [y, m, day] = d.split('-');
    return `${m}/${day}/${y}`;
  };

  const statusClass = `status-${report.status}`;
  const chk = report.checklist || {};

  const checklistLabels: Record<string, string> = {
    safetyAddressed: 'Immediate safety concerns addressed',
    uscgContacted: 'United States Coast Guard contacted',
    separateReports: 'Separate report created for every captain, crew member, passenger, or witness involved',
    paxWitnessList: 'Passenger and witness list completed',
    liabilityWaiver: 'Liability waiver located and stored',
    manifestLocated: 'Manifest located and stored',
    enteredInVesselLog: 'Incident entered into vessel log',
    breathalyzerRequired: 'Breathalyzer test required',
    breathalyzerCompleted: 'Breathalyzer test completed',
    drugTestRequired: 'Drug test required',
    drugTestScheduled: 'Management notified to schedule drug test',
    workRestRequired: '96-hour work/rest history required',
    workRestCompleted: '96-hour work/rest history completed',
    managementNotified: 'Management notified',
    marineCasualtyReviewed: "Captain's Manual marine-casualty procedure reviewed",
  };

  const checklistHtml = Object.entries(checklistLabels)
    .map(([key, label]) => checkbox(label, chk[key] || false))
    .join('');

  const personsHtml = (report.assistingPersons || []).length > 0
    ? (report.assistingPersons || []).map(p =>
        `<tr><td>${esc(p.firstName)} ${esc(p.lastName)}</td><td>${esc(p.type)}</td></tr>`
      ).join('')
    : '<tr><td colspan="2" class="na">None recorded</td></tr>';

  const witnessesHtml = (report.witnesses || []).length > 0
    ? (report.witnesses || []).map(w =>
        `<tr><td>${esc(w.firstName)} ${esc(w.lastName)}</td><td>${esc(w.type)}</td><td>${esc(w.contactInfo)}</td><td>${esc(w.statement || '—')}</td></tr>`
      ).join('')
    : '<tr><td colspan="4" class="na">None recorded</td></tr>';

  const alcoholStripHtml = report.alcoholTestStripPhoto
    ? `<div class="section"><h2>Alcohol Test Strip Evidence</h2><p class="photo-name">${esc(report.alcoholTestStripPhotoName || 'Alcohol test strip photo')}</p><img class="evidence-photo" src="${report.alcoholTestStripPhoto}" alt="Alcohol test strip evidence"></div>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Incident Report — ${esc(report.vessel)} — ${fmtDate(report.incidentDate)}</title>
<style>
  @page { size: letter; margin: 0.5in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    font-family: 'Helvetica Neue', Arial, sans-serif;
    font-size: 11px;
    color: #111;
    background: #fff;
    line-height: 1.4;
    padding: 24px 32px;
    max-width: 800px;
    margin: 0 auto;
  }
  .warning {
    background: #fff3cd;
    border: 1.5px solid #ffc107;
    border-radius: 6px;
    padding: 10px 14px;
    margin-bottom: 20px;
    font-weight: 700;
    font-size: 12px;
    color: #856404;
    text-align: center;
  }
  .header {
    border-bottom: 3px solid #111;
    padding-bottom: 16px;
    margin-bottom: 20px;
    text-align: center;
  }
  .header h1 { font-size: 22px; font-weight: 900; color: #8B0000; margin-bottom: 4px; }
  .header .sub { font-size: 13px; font-weight: 700; color: #444; }
  .header .ref { font-size: 10px; color: #888; margin-top: 4px; }
  .section { margin-bottom: 18px; page-break-inside: avoid; }
  .section h2 {
    font-size: 14px;
    font-weight: 800;
    color: #1a1a1a;
    border-bottom: 1.5px solid #333;
    padding-bottom: 4px;
    margin-bottom: 8px;
    text-transform: uppercase;
    letter-spacing: 0.04em;
  }
  .grid2 { display: grid; grid-template-columns: 1fr 1fr; gap: 4px 20px; }
  .grid3 { display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 4px 16px; }
  .field { display: flex; gap: 4px; align-items: baseline; margin-bottom: 2px; }
  .flbl { font-weight: 700; white-space: nowrap; font-size: 11px; }
  .fval { flex: 1; border-bottom: 0.8px solid #999; padding: 0 3px; font-size: 11px; min-height: 16px; }
  .full-field { display: flex; gap: 4px; margin-bottom: 2px; }
  .full-field .flbl { font-weight: 700; white-space: nowrap; }
  .full-field .fval { flex: 1; border-bottom: 0.8px solid #999; padding: 0 3px; }
  .textarea { border: 1px solid #ccc; border-radius: 4px; padding: 8px; min-height: 80px; font-size: 11px; line-height: 1.5; white-space: pre-wrap; background: #fafafa; }
  .evidence-photo { display: block; max-width: 100%; max-height: 360px; margin: 6px auto 0; border: 1px solid #ccc; border-radius: 4px; object-fit: contain; }
  .photo-name { font-size: 10px; color: #666; }
  .checks { display: flex; flex-wrap: wrap; gap: 2px 12px; }
  .chk-item { display: inline-flex; align-items: center; gap: 4px; font-size: 11px; margin-bottom: 2px; }
  .chk-box { font-size: 13px; min-width: 16px; text-align: center; }
  .chk-lbl { }
  .yesno-box { display: inline-block; border: 1.5px solid #333; border-radius: 3px; padding: 2px 10px; font-weight: 700; font-size: 11px; min-width: 40px; text-align: center; margin-right: 4px; }
  .yesno-box.active { background: #111; color: #fff; }
  table { width: 100%; border-collapse: collapse; margin-top: 4px; }
  th, td { border: 1px solid #ccc; padding: 4px 6px; font-size: 10px; text-align: left; }
  th { background: #f0f0f0; font-weight: 700; font-size: 10px; }
  .na { color: #999; font-style: italic; }
  .sig-line { border-bottom: 2px solid #111; min-height: 32px; margin-bottom: 4px; }
  .sig-section { margin-top: 26px; }
  .footer { margin-top: 28px; padding-top: 12px; border-top: 1px solid #ddd; font-size: 9px; color: #999; text-align: center; }
  .status-badge {
    display: inline-block; padding: 2px 10px; border-radius: 3px; font-size: 10px; font-weight: 700; text-transform: uppercase;
  }
  .status-open { background: #fef3c7; color: #92400e; }
  .status-investigating { background: #dbeafe; color: #1e40af; }
  .status-resolved { background: #d1fae5; color: #065f46; }
  .status-closed { background: #f3f4f6; color: #374151; }
  @media print {
    body { padding: 0; }
    .textarea { background: #fff; }
  }
</style>
</head>
<body>

<div class="warning">⚠ Do not provide internal incident reports to the United States Coast Guard without management approval.</div>

<div class="header">
  <h1>INCIDENT REPORT</h1>
  <div class="sub">${esc(report.vessel)} — ${fmtDate(report.incidentDate)} ${report.incidentTime ? esc(report.incidentTime) + ' ' + esc(report.amPm) : ''}</div>
  <div class="ref">Ref: ${report.id.slice(0, 8).toUpperCase()} · Status: <span class="status-badge ${statusClass}">${report.status}</span></div>
</div>

<!-- INCIDENT INFORMATION -->
<div class="section">
  <h2>Incident Information</h2>
  <div class="grid2">
    ${field('Vessel', report.vessel)}
    ${field('Date of Incident', fmtDate(report.incidentDate))}
    ${field('Approximate Time', (report.incidentTime || '') + ' ' + (report.amPm || ''))}
    ${field('Vessel Location', report.vesselLocation)}
    ${field('Weather Conditions', report.weatherConditions)}
  </div>
</div>

<!-- PERSON PROVIDING REPORT -->
<div class="section">
  <h2>Person Providing Report</h2>
  <div class="grid2">
    ${field('Full Name', report.reporterName)}
    ${field('Address', report.reporterAddress)}
    ${field('Telephone', report.reporterTelephone)}
    ${field('Status', report.reporterStatus === 'Other' ? 'Other: ' + report.reporterStatusOther : report.reporterStatus)}
  </div>
</div>

<!-- INJURED PARTY -->
<div class="section">
  <h2>Injured Party</h2>
  <div class="grid2">
    ${field('Full Name', report.injuredName)}
    ${field('Address', report.injuredAddress)}
    ${field('Status', report.injuredStatus === 'Other' ? 'Other: ' + report.injuredStatusOther : report.injuredStatus)}
    ${field('Height', report.injuredHeight)}
    ${field('Weight', report.injuredWeight)}
    ${field('Build', report.injuredBuild)}
    ${field('Overall Health', report.injuredHealth)}
    ${field('Known Medical Conditions', report.injuredConditions)}
  </div>
</div>

<!-- MEDICAL TREATMENT AND DUTY STATUS -->
<div class="section">
  <h2>Medical Treatment and Duty Status</h2>
  ${field('Was professional medical treatment beyond first aid administered?', report.medicalTreatmentBeyondFirstAid || '')}
  ${report.injuredStatus === 'Employee' ? field('Did this injury render the employee unfit to perform routine vessel duties?', report.routineDutiesUnfit || '') : ''}
  <p class="na">The treatment answer prompts collection of a work/rest history; it is not a final regulatory-reportability determination.</p>
</div>

<!-- INCIDENT PROCEDURES CHECKLIST -->
<div class="section">
  <h2>Incident Procedures Checklist</h2>
  <div class="checks">${checklistHtml}</div>
</div>

<!-- INCIDENT DESCRIPTION -->
<div class="section">
  <h2>Incident Description</h2>
  <div class="textarea">${esc(report.incidentDescription) || '<em>No description provided.</em>'}</div>
</div>

<!-- RESPONSE ACTIONS -->
<div class="section">
  <h2>Response Actions</h2>
  <div class="checks">
    ${checkbox('CPR Performed', report.cprPerformed)}
    ${checkbox('AED Used', report.aedUsed)}
    ${checkbox('Oxygen Administered', report.oxygenAdministered)}
    ${checkbox('Bandage / First Aid', report.bandageFirstAid)}
  </div>
  ${report.otherAction ? `<div style="margin-top:4px">${field('Other Action', report.otherAction)}</div>` : ''}
  ${field('Actions Observed by USCG', report.uscgActions)}
</div>

<!-- FLOTATION DEVICE -->
<div class="section">
  <h2>Flotation Device</h2>
  <p style="margin-bottom:4px"><b>Was the injured person using a flotation device?</b> ${yesNo(report.usedFlotationDevice)}</p>
  ${report.usedFlotationDevice ? `<div class="grid2">
    ${field('Device Type', report.flotationDeviceType === 'Other' ? 'Other: ' + report.flotationDeviceOther : report.flotationDeviceType)}
  </div>` : ''}
</div>

<!-- STATEMENTS -->
<div class="section">
  <h2>Statements</h2>
  <p style="margin-bottom:4px"><b>Were verbal statements made by the injured person or witnesses?</b> ${yesNo(report.statementsMade)}</p>
  ${report.statementsMade ? `<div class="textarea">${esc(report.statementsText)}</div>` : ''}
</div>

<!-- ASSISTING PERSONS -->
<div class="section">
  <h2>Assisting Persons</h2>
  <table>
    <thead><tr><th>Name</th><th>Passenger / Crew</th></tr></thead>
    <tbody>${personsHtml}</tbody>
  </table>
</div>

<!-- WITNESSES -->
<div class="section">
  <h2>Witnesses</h2>
  <table>
    <thead><tr><th>Name</th><th>Passenger / Crew</th><th>Contact Information</th><th>Statement</th></tr></thead>
    <tbody>${witnessesHtml}</tbody>
  </table>
</div>

${alcoholStripHtml}

<!-- SIGNATURE -->
<div class="section sig-section">
  <h2>Signature</h2>
  <div class="sig-line">${report.signatureImageUrl ? `<img src="${esc(report.signatureImageUrl)}" alt="Signature of person providing report" style="max-width:320px;max-height:100px;object-fit:contain">` : esc(report.signature)}</div>
  <div style="font-size:10px;color:#666">Signature of person providing report</div>
  <div style="margin-top:8px">${field('Date Report Provided', fmtDate(report.signatureDate))}</div>
</div>

<div class="footer">
  Report ID: ${report.id} · Created: ${new Date(report.createdAt).toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' })}
  ${report.parentIncidentId ? ' · Linked to parent incident: ' + report.parentIncidentId.slice(0, 8).toUpperCase() : ''}
</div>

</body>
</html>`;
}
