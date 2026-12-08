/**
 * Frogo Logs Library — Cloud Storage Service
 *
 * PRIMARY & PERMANENT source of truth for every Captain's Log and Incident Report.
 * Taskade project "Frogo Logs Library" (TjPzMUKZ83vUSiVf)
 *
 * Version-aware: every save compares client version against server version.
 * Conflict detected → save rejected with newer version info, caller must reload.
 */

import { getNodes, createNode, updateNode, deleteNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { freshProjectNodes, getCachedNodes, invalidateCachedNodes } from '@/lib/rowCache';
import { evaluateFinalizeRule } from '@/lib/captainLogFinalizeGate';

const PROJECT_ID = 'TjPzMUKZ83vUSiVf';

export function buildCaptainLogRecordId(boatName: string, logDate: string): string {
  const vessel = boatName.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
  return `captainsLog:${vessel}:${logDate.slice(0, 10)}`;
}

/* ── Cloud Record shape ── */

export interface CloudRecordMetadata {
  nodeId: string;
  recordId: string;
  recordType: 'Captain\'s Log' | 'Incident Report' | 'Incident Folder' | 'Safety & Drills' | 'Quarterly Drills' | '96-Hour Work/Rest History';
  vessel: string;
  logDate: string;
  month: string;
  year: number;
  status: 'Draft' | 'Completed';
  createdBy: string;
  createdDate: string;
  lastEditedBy: string;
  lastEditedDate: string;
  signatureData: string;
  sharedIncidentId: string;
  reporterName: string;
  separateReportId: string;
  version: number;
  htmlContent: string;
  completeFormData: string;
  title: string;
  injuredPartyName: string;
  personRole: string;
  savedAt: string;
  incidentNumber: number;
  parentId: string | null;
}

export interface SaveResult {
  success: boolean;
  nodeId: string;
  recordId: string;
  version: number;
  lastEditedDate: string;
  conflict?: { serverVersion: number; lastEditedBy: string; lastEditedDate: string };
}

export interface LoadResult {
  meta: CloudRecordMetadata | null;
  htmlContent: string;
  signatureData: string;
  completeFormData: string;
}

/* ── Field path helpers ── */

export const F = {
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
  signatureData: 'Signature Data',
  sharedIncidentId: 'Shared Incident ID',
  reporterName: 'Person Providing Report',
  separateReportId: 'Separate Report ID',
  version: 'Version',
  recordId: 'Record ID',
  completeFormData: 'Complete HTML Form Data',
  injuredPartyName: 'Injured Party Name',
  personRole: 'Person Role',
  savedAt: 'Saved At',
  incidentNumber: 'Incident Number',
  safetyDocType: 'Safety Doc Type',
  safetyResultSnapshot: 'Safety Result Snapshot',
} as const;

/*
 * Each display name above maps to a stable field id, read from the Frogo Logs Library
 * schema. The gateway emits a value under its stable `/attributes/@id` path AND, when
 * the display name is unique, under that name. A field whose display name is later
 * renamed keeps emitting under the SAME `/attributes/@id` path, so passing the id
 * alongside the name keeps the reader working even when an operator retitles a column.
 */
export const FIELD_IDS: Record<string, string> = {
  [F.recordType]: '@rctyp',
  [F.vessel]: '@rvess',
  [F.logDate]: '@lgdat',
  [F.month]: '@rmnth',
  [F.year]: '@ryear',
  [F.status]: '@rstts',
  [F.createdBy]: '@rcreb',
  [F.createdDate]: '@rdate',
  [F.lastEditedBy]: '@redtb',
  [F.lastEditedDate]: '@redtd',
  [F.signatureData]: '@rsign',
  [F.sharedIncidentId]: '@rshid',
  [F.reporterName]: '@rrptr',
  [F.separateReportId]: '@rsepi',
  [F.version]: '@rvers',
  [F.recordId]: '@rrecid',
  [F.completeFormData]: '@htmlf',
  [F.injuredPartyName]: '@ipnme',
  [F.personRole]: '@iprol',
  [F.savedAt]: '@isvat',
  [F.incidentNumber]: '@incno',
  [F.safetyDocType]: '@sdtyp',
  [F.safetyResultSnapshot]: '@sdsnap',
} as const;

/** All lookup keys for one field: its display name, its stable field id, and its field path. */
function fieldKeys(fieldName: string): string[] {
  const id = FIELD_IDS[fieldName];
  return id ? [fieldName, id, `/attributes/${id}`] : [fieldName];
}

/** `getFieldValue` widened to also try the field's stable id and field path, so a renamed
 *  or retitled column still reads. Non-structural fields (note, text) have no stable id and
 *  read under their literal key unchanged. */
function fld(node: GenesisNode, fieldName: string): string {
  return getFieldValue(node, ...fieldKeys(fieldName)) ?? '';
}

/* ── Select-aware field reading ──
 *
 * The Record Type, Vessel, Status and Month columns are single-select fields. The data
 * gateway serializes a select row as an object (`{ type: 'Select', optionId: '...' }`),
 * not as its label. Stringifying that object yields "[object Object]", so every
 * `getFieldValue(node, F.recordType) === "Captain's Log"` comparison falls through to
 * its empty case and the logs an operator saved simply stop appearing.
 *
 * `readRawField` pulls the stored option id (or plain text) out of either shape, and
 * `selectLabel` maps a known option id back to the label the rest of this file (and the
 * Safety / Incident / Captain's Log readers) already compare against. A value the map
 * does not know passes through unchanged, so an unexpected option id is preserved and
 * surfaced rather than silently dropped.
 */

const RECORD_TYPE_LABELS: Record<string, string> = {
  captains_log: "Captain's Log",
  incident_report: 'Incident Report',
  incident_folder: 'Incident Folder',
  safety_drills: 'Safety & Drills',
  quarterly_drills: 'Quarterly Drills',
  work_rest_96h: '96-Hour Work/Rest History',
};

const VESSEL_LABELS: Record<string, string> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

const STATUS_LABELS: Record<string, string> = {
  draft: 'Draft',
  completed: 'Completed',
  final: 'Final',
};

const MONTH_LABELS: Record<string, string> = {
  jan: 'January', feb: 'February', mar: 'March', apr: 'April', may: 'May', jun: 'June',
  jul: 'July', aug: 'August', sep: 'September', oct: 'October', nov: 'November', dec: 'December',
};

/**
 * Safety Inspection vs Quarterly Drill. Older rows predate this column, so a
 * missing value falls back to the row title the save paths already write.
 */
const SAFETY_DOC_TYPE_LABELS: Record<string, string> = {
  'sd-inspection': 'Safety Inspection',
  'sd-drill': 'Quarterly Drill',
};

export type SafetyDocType = 'Safety Inspection' | 'Quarterly Drill';

export function readSafetyDocType(node: GenesisNode): SafetyDocType {
  const stored = selectLabel(node, F.safetyDocType, SAFETY_DOC_TYPE_LABELS);
  if (stored === 'Quarterly Drill') return 'Quarterly Drill';
  if (stored === 'Safety Inspection') return 'Safety Inspection';
  return (getFieldValue(node, F.text) ?? '').includes('Quarterly Drill') ? 'Quarterly Drill' : 'Safety Inspection';
}

/**
 * The persisted Pass / Fail answers of a safety record, keyed by `section:label`
 * and stored as JSON. A draft restores its selected buttons from it, and a
 * finalized record keeps it as the read-only record of the answers.
 */
export function readSafetyResultSnapshot(node: GenesisNode): Record<string, string> {
  const raw = getFieldValue(node, F.safetyResultSnapshot) ?? '';
  if (!raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    if (parsed == null || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'string' && v.trim()) out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

export function buildSafetyResultSnapshot(inspection: Record<string, string> | undefined): string {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(inspection ?? {})) {
    if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  return Object.keys(out).length ? JSON.stringify(out) : '';
}

/** The stored value of one field, in its raw form (string, or the id out of a select object). */
function readRawField(node: GenesisNode, fieldKey: string): string {
  // A field may arrive under its display name, its stable field id, or its `/attributes/@id`
  // path - all three are tried so a renamed or retitled column still resolves.
  const keys = fieldKeys(fieldKey);
  for (const key of keys) {
    if (node.fieldValues[key] != null) {
      const raw = node.fieldValues[key];
      if (typeof raw === 'object' && raw != null) {
        // A select value serializes as `{ type: 'Select', optionId: '...' }` (or `{ name }`).
        // Unwrap either; a value the gateway kept as the option's title string passes through.
        const object = raw as { optionId?: unknown; name?: unknown; title?: unknown; label?: unknown };
        const id = (object.optionId ?? object.name ?? object.title ?? object.label) as unknown;
        if (id != null) return String(id).trim();
        return '';
      }
      return String(raw).trim();
    }
  }
  const viaHelper = getFieldValue(node, ...keys);
  return viaHelper == null ? '' : viaHelper.trim();
}

/** A select field's value resolved to its canonical label, for label-based comparisons. */
function selectLabel(node: GenesisNode, fieldKey: string, labels: Record<string, string>, fallbackLabels?: Record<string, string>): string {
  const raw = readRawField(node, fieldKey);
  if (!raw) return '';
  if (labels[raw]) return labels[raw];
  if (fallbackLabels && fallbackLabels[raw]) return fallbackLabels[raw];
  // A label may already be stored as plain text (older rows), so accept it as-is. Compare
  // both the id and the label caselessly, so a renamed or re-titled option id still resolves
  // to the canonical label instead of dropping the record's type/vessel/status/month.
  const lower = raw.toLowerCase();
  for (const [id, label] of Object.entries(labels)) {
    if (id.toLowerCase() === lower || label.toLowerCase() === lower) return label;
  }
  if (fallbackLabels) {
    for (const [id, label] of Object.entries(fallbackLabels)) {
      if (id.toLowerCase() === lower || label.toLowerCase() === lower) return label;
    }
  }
  return raw;
}

export function readRecordType(node: GenesisNode): string {
  return selectLabel(node, F.recordType, RECORD_TYPE_LABELS);
}

export function readVessel(node: GenesisNode): string {
  return selectLabel(node, F.vessel, VESSEL_LABELS);
}

export function readStatus(node: GenesisNode): string {
  return selectLabel(node, F.status, STATUS_LABELS);
}

export function readMonth(node: GenesisNode): string {
  return selectLabel(node, F.month, MONTH_LABELS);
}

const INCIDENT_REPORT_JSON_SAFE_LIMIT = 8 * 1024 * 1024;

function validateIncidentReportPayload(operation: 'create' | 'update', payload: Record<string, unknown>): void {
  const serialized = JSON.stringify(payload);
  const encoder = new TextEncoder();
  const totalBytes = encoder.encode(serialized).byteLength;
  const fieldBytes = Object.entries(payload)
    .map(([field, value]) => ({ field, bytes: encoder.encode(JSON.stringify(value) ?? 'null').byteLength }))
    .sort((a, b) => b.bytes - a.bytes);

  console.info('[Incident Report] JSON payload size audit', { operation, totalBytes, fieldBytes });
  if (totalBytes > INCIDENT_REPORT_JSON_SAFE_LIMIT) {
    const largest = fieldBytes.slice(0, 5).map(({ field, bytes }) => `${field}: ${bytes} bytes`).join(', ');
    throw new Error(
      `This report is ${totalBytes} bytes, above the 8 MiB safe limit. Largest fields: ${largest}. Nothing was truncated; download a recovery draft and retry after the oversized content is reduced.`,
    );
  }
}

/**
 * Permanent incident folder title: "Injured Party Name - MM-DD-YYYY".
 * A second or later incident for the same person on the same date gets
 * " - Incident N" appended, so one incident can never overwrite another.
 */
export function buildIncidentFolderTitle(
  injuredName: string,
  incidentDate: string,
  incidentNumber = 1,
): string {
  const dateOnly = (incidentDate || '').slice(0, 10);
  const [y, m, d] = dateOnly.split('-');
  const stamp = y && m && d ? `${m}-${d}-${y}` : dateOnly;
  const person = (injuredName || '').trim() || 'Unnamed Injured Party';
  const suffix = incidentNumber > 1 ? ` - Incident ${incidentNumber}` : '';
  return `${person} - ${stamp}${suffix}`;
}

function nodeToMeta(node: GenesisNode): CloudRecordMetadata {
  const yearVal = fld(node, F.year);
  const verVal = fld(node, F.version);
  // A log date may arrive as a bare `YYYY-MM-DD` or a full ISO timestamp. Every downstream
  // comparison and the store's `id` use the date-only prefix, so normalize it here.
  const rawLogDate = fld(node, F.logDate);
  const logDateOnly = (rawLogDate || '').slice(0, 10);
  const yearNumber = yearVal ? Number(yearVal) : NaN;
  const verNumber = verVal ? Number(verVal) : NaN;
  return {
    nodeId: node.id,
    recordId: fld(node, F.recordId),
    recordType: (readRecordType(node) || 'Captain\'s Log') as CloudRecordMetadata['recordType'],
    vessel: readVessel(node),
    logDate: logDateOnly,
    month: readMonth(node),
    year: Number.isFinite(yearNumber) ? yearNumber : (logDateOnly ? Number(logDateOnly.slice(0, 4)) || new Date().getFullYear() : new Date().getFullYear()),
    status: (readStatus(node) || 'Draft') as CloudRecordMetadata['status'],
    createdBy: fld(node, F.createdBy),
    createdDate: fld(node, F.createdDate),
    lastEditedBy: fld(node, F.lastEditedBy),
    lastEditedDate: fld(node, F.lastEditedDate),
    signatureData: fld(node, F.signatureData),
    sharedIncidentId: fld(node, F.sharedIncidentId),
    reporterName: fld(node, F.reporterName),
    separateReportId: fld(node, F.separateReportId),
    version: Number.isFinite(verNumber) ? verNumber : 1,
    htmlContent: getFieldValue(node, F.note) ?? '',
    completeFormData: fld(node, F.completeFormData),
    title: getFieldValue(node, F.text) ?? '',
    injuredPartyName: fld(node, F.injuredPartyName),
    personRole: fld(node, F.personRole),
    savedAt: fld(node, F.savedAt),
    incidentNumber: Number(fld(node, F.incidentNumber) || '1') || 1,
    parentId: node.parentId,
  };
}

/* ── Month helper ── */

const MONTH_NAMES = ['January','February','March','April','May','June',
  'July','August','September','October','November','December'];

function monthName(d: Date): string { return MONTH_NAMES[d.getMonth()]; }

/* ── Fetch all nodes ── */

/**
 * Every read in this module goes through the shared row reader, so an equipment card
 * opening reuses the snapshot the app already holds instead of downloading the whole
 * log library again, and a concurrent reader joins the request in flight. A forced
 * read still asks the server, revalidated by the project revision, so a saved log is
 * never missed.
 */
async function fetchAllNodes(force = false): Promise<GenesisNode[]> {
  // A load reused the snapshot even when the caller asked for a fresh one; a save or a
  // version check must always see the server, so a forced read goes to it directly.
  if (!force) return getCachedNodes(PROJECT_ID);
  try {
    return await freshProjectNodes(PROJECT_ID);
  } catch {
    return getCachedNodes(PROJECT_ID);
  }
}

/**
 * One unconditional server read for a library sync. Unlike `fetchAllNodes(true)`, a
 * failure here is thrown, never answered from the cache: a sync that could not reach
 * the server must surface an error instead of silently showing stale rows as if the
 * fresh retrieval succeeded. The gateway returns the project's rows as one flat
 * array, so this one call already covers every page the server holds.
 */
async function fetchAllNodesFresh(): Promise<GenesisNode[]> {
  return freshProjectNodes(PROJECT_ID);
}

export function clearCache(): void { invalidateCachedNodes(PROJECT_ID); }

function findCaptainLogRecord(nodes: GenesisNode[], boatName: string, logDate: string): GenesisNode | undefined {
  const dateOnly = logDate.slice(0, 10);
  const recordId = buildCaptainLogRecordId(boatName, dateOnly);
  const normalizedBoat = boatName.trim().toLowerCase();
  const isMatchingCaptainLog = (node: GenesisNode) => {
    const recordType = readRecordType(node);
    const vessel = readVessel(node).trim().toLowerCase();
    const savedDate = getFieldValue(node, F.logDate)?.slice(0, 10);
    return recordType === "Captain's Log" && vessel === normalizedBoat && savedDate === dateOnly;
  };

  const exact = nodes.find(node => getFieldValue(node, F.recordId) === recordId);
  if (exact && isMatchingCaptainLog(exact)) return exact;

  return nodes.find(isMatchingCaptainLog);
}

/* ── Version-aware Captain's Log save ── */

export async function saveCaptainLog(
  boatName: string,
  logDate: string,
  htmlContent: string,
  completeFormData: string,
  signatureData: string,
  createdBy: string,
  clientVersion: number,
): Promise<SaveResult> {
  const now = new Date();
  const isoNow = now.toISOString();
  const dateOnly = logDate.slice(0, 10);
  const [y] = dateOnly.split('-');
  const monthIdx = parseInt(dateOnly.slice(5, 7), 10) - 1;
  const month = MONTH_NAMES[monthIdx] || '';
  const year = parseInt(y, 10);
  const recordId = buildCaptainLogRecordId(boatName, dateOnly);
  const title = `${boatName.charAt(0).toUpperCase() + boatName.slice(1)} Captain's Log — ${dateOnly}`;

  /* Every door into a Captain's Log row passes here, offline replay included: a Dinner Cruise
     log that is being handed in without its PAX, musician, or Homebase captain and crew is
     refused at the shared write. Drafts are untouched, and every other vessel and trip type
     saves exactly as before. */
  const finalizeRule = await evaluateFinalizeRule(boatName, dateOnly, completeFormData);
  if (finalizeRule.blocksFinalize) {
    throw new Error(finalizeRule.blocker ?? 'This Dinner Cruise log cannot be finalized yet.');
  }

  // Always fetch fresh — no cache for writes
  const nodes = await fetchAllNodes(true);
  const existing = findCaptainLogRecord(nodes, boatName, dateOnly);

  if (existing) {
    const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
    // Version conflict: another device saved a newer version
    if (clientVersion > 0 && serverVersion > clientVersion) {
      return {
        success: false,
        nodeId: existing.id,
        recordId: getFieldValue(existing, F.recordId) ?? '',
        version: serverVersion,
        lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
        conflict: {
          serverVersion,
          lastEditedBy: getFieldValue(existing, F.lastEditedBy) ?? 'Unknown',
          lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
        },
      };
    }
    const newVersion = serverVersion + 1;
    /* Preserve the record's ORIGINAL permanent id: this node's identity was set when the log
       was first created, and a later save must never replace it with a freshly recomputed id
       (a spelling or casing difference in the vessel, or a future id scheme, would otherwise
       silently rewrite the record's identity and orphan its history). Only when the existing
       row somehow lacks an id do we fall back to the recomputed one. */
    const existingRecordId = getFieldValue(existing, F.recordId) ?? '';
    const preservedRecordId = existingRecordId.trim() ? existingRecordId : recordId;
    await updateNode(PROJECT_ID, existing.id, {
      [F.note]: htmlContent,
      [F.completeFormData]: completeFormData,
      [F.status]: 'Completed',
      [F.lastEditedBy]: createdBy,
      [F.lastEditedDate]: isoNow,
      [F.signatureData]: signatureData,
      [F.version]: String(newVersion),
      [F.recordId]: preservedRecordId,
      [F.vessel]: boatName.charAt(0).toUpperCase() + boatName.slice(1),
      [F.logDate]: dateOnly,
    });
    clearCache();
    return { success: true, nodeId: existing.id, recordId: preservedRecordId, version: newVersion, lastEditedDate: isoNow };
  }

  // Create new
  await createNode(PROJECT_ID, {
    [F.text]: title,
    [F.note]: htmlContent,
    [F.completeFormData]: completeFormData,
    [F.recordType]: "Captain's Log",
    [F.vessel]: boatName.charAt(0).toUpperCase() + boatName.slice(1),
    [F.logDate]: dateOnly,
    [F.month]: month,
    [F.year]: String(year),
    [F.status]: 'Completed',
    [F.createdBy]: createdBy,
    [F.createdDate]: isoNow,
    [F.lastEditedBy]: createdBy,
    [F.lastEditedDate]: isoNow,
    [F.signatureData]: signatureData,
    [F.version]: '1',
    [F.recordId]: recordId,
    [F.sharedIncidentId]: '',
    [F.reporterName]: '',
    [F.separateReportId]: '',
  });

  clearCache();
  const fresh = await fetchAllNodes(true);
  const created = fresh.find(n => getFieldValue(n, F.recordId) === recordId);
  return { success: true, nodeId: created?.id ?? '', recordId, version: 1, lastEditedDate: isoNow };
}

/**
 * Whether a safety record is finalized (locked) and may never be mutated again.
 *
 * The authoritative lock lives in the Status field, which carries a dedicated
 * `final` ("Final") option added alongside `draft`/`completed`. The
 * `lock.finalStatus === 'Final'` marker persisted inside `completeFormData` is
 * checked as a fallback, so a record finalized by any path still reads locked.
 */
function isFinalized(node: GenesisNode): boolean {
  const status = readStatus(node);
  // The gateway may read a Select back as its option title ('Final') or its
  // option id ('final'); accept both so the lock holds in every read mode.
  if (status === 'Final' || status.toLowerCase() === 'final') return true;
  const lock = extractStoredLock(getFieldValue(node, F.completeFormData) ?? '');
  return lock?.finalStatus === 'Final';
}

export async function saveSafetyDrillsLog(recordId: string, vessel: string, logDate: string, htmlContent: string, completeFormData: string, person: string, clientVersion = 0, resultSnapshot = ''): Promise<SaveResult> {
  const isoNow = new Date().toISOString();
  const dateOnly = logDate.slice(0, 10);
  const nodes = await fetchAllNodes(true);
  const existing = nodes.find((node) => getFieldValue(node, F.recordId) === recordId && readRecordType(node) === 'Safety & Drills');
  if (existing && isFinalized(existing)) {
    return {
      success: false,
      nodeId: existing.id,
      recordId,
      version: Number(getFieldValue(existing, F.version) ?? '1'),
      lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
      conflict: {
        serverVersion: Number(getFieldValue(existing, F.version) ?? '1'),
        lastEditedBy: getFieldValue(existing, F.lastEditedBy) ?? 'Unknown',
        lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
      },
    };
  }
  const base = {
    [F.note]: htmlContent,
    [F.completeFormData]: completeFormData,
    [F.status]: 'Draft',
    [F.lastEditedBy]: person || 'Crew Member',
    [F.lastEditedDate]: isoNow,
    [F.reporterName]: person || '',
    [F.recordId]: recordId,
    [F.vessel]: vessel,
    [F.logDate]: dateOnly,
    [F.safetyDocType]: 'Safety Inspection',
    [F.safetyResultSnapshot]: resultSnapshot,
  };
  if (existing) {
    const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
    if (clientVersion > 0 && serverVersion > clientVersion) {
      return {
        success: false,
        nodeId: existing.id,
        recordId,
        version: serverVersion,
        lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
        conflict: {
          serverVersion,
          lastEditedBy: getFieldValue(existing, F.lastEditedBy) ?? 'Unknown',
          lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
        },
      };
    }
    const version = serverVersion + 1;
    await updateNode(PROJECT_ID, existing.id, { ...base, [F.version]: String(version) });
    clearCache();
    return { success: true, nodeId: existing.id, recordId, version, lastEditedDate: isoNow };
  }
  const date = new Date(`${dateOnly}T12:00:00`);
  await createNode(PROJECT_ID, {
    [F.text]: `${vessel} Safety & Drills — ${dateOnly}`,
    ...base,
    [F.recordType]: 'Safety & Drills',
    [F.month]: monthName(date),
    [F.year]: String(date.getFullYear()),
    [F.createdBy]: person || 'Crew Member',
    [F.createdDate]: isoNow,
    [F.signatureData]: '',
    [F.sharedIncidentId]: '',
    [F.reporterName]: person || '',
    [F.separateReportId]: '',
    [F.version]: '1',
  });
  clearCache();
  const created = (await fetchAllNodes(true)).find((node) => getFieldValue(node, F.recordId) === recordId);
  return { success: true, nodeId: created?.id ?? '', recordId, version: 1, lastEditedDate: isoNow };
}

export async function saveQuarterlyDrillLog(recordId: string, vessel: string, logDate: string, htmlContent: string, completeFormData: string, captain: string, completed: boolean, clientVersion = 0, resultSnapshot = ''): Promise<SaveResult> {
  const isoNow = new Date().toISOString();
  const dateOnly = logDate.slice(0, 10);
  const nodes = await fetchAllNodes(true);
  const existing = nodes.find((node) => getFieldValue(node, F.recordId) === recordId && readRecordType(node) === 'Quarterly Drills');
  if (existing && isFinalized(existing)) {
    return {
      success: false,
      nodeId: existing.id,
      recordId,
      version: Number(getFieldValue(existing, F.version) ?? '1'),
      lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
      conflict: {
        serverVersion: Number(getFieldValue(existing, F.version) ?? '1'),
        lastEditedBy: getFieldValue(existing, F.lastEditedBy) ?? 'Unknown',
        lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow,
      },
    };
  }
  const base = { [F.note]: htmlContent, [F.completeFormData]: completeFormData, [F.status]: completed ? 'Completed' : 'Draft', [F.lastEditedBy]: captain || 'Captain', [F.lastEditedDate]: isoNow, [F.reporterName]: captain || '', [F.recordId]: recordId, [F.vessel]: vessel, [F.logDate]: dateOnly, [F.safetyDocType]: 'Quarterly Drill', [F.safetyResultSnapshot]: resultSnapshot };
  if (existing) {
    const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
    if (clientVersion > 0 && serverVersion > clientVersion) return { success: false, nodeId: existing.id, recordId, version: serverVersion, lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow, conflict: { serverVersion, lastEditedBy: getFieldValue(existing, F.lastEditedBy) ?? 'Unknown', lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow } };
    const version = serverVersion + 1;
    await updateNode(PROJECT_ID, existing.id, { ...base, [F.version]: String(version) }); clearCache();
    return { success: true, nodeId: existing.id, recordId, version, lastEditedDate: isoNow };
  }
  const date = new Date(`${dateOnly}T12:00:00`);
  await createNode(PROJECT_ID, { [F.text]: `${vessel} Quarterly Drill — ${dateOnly}`, ...base, [F.recordType]: 'Quarterly Drills', [F.month]: monthName(date), [F.year]: String(date.getFullYear()), [F.createdBy]: captain || 'Captain', [F.createdDate]: isoNow, [F.signatureData]: '', [F.sharedIncidentId]: '', [F.separateReportId]: '', [F.version]: '1' });
  clearCache(); const created = (await fetchAllNodes(true)).find((node) => getFieldValue(node, F.recordId) === recordId);
  return { success: true, nodeId: created?.id ?? '', recordId, version: 1, lastEditedDate: isoNow };
}

/* ── Compliance finalization ── */

export type FinalizeOutcome =
  | { finalStatus: 'finalized'; nodeId: string; recordId: string; version: number; lastEditedDate: string; documentId: string }
  | { finalStatus: 'conflict'; nodeId: string; recordId: string; version: number; lastEditedDate: string };

/**
 * Atomically lock a safety record (Safety Inspection or Quarterly Drill) as
 * finalized. Idempotent by `documentId`: if the record is already marked
 * Final it is NOT overwritten - the existing finalized record is returned
 * unchanged, so a duplicate button press or interrupted retry can never
 * produce a second document or alter the first.
 *
 * The lock lives in the authoritative Status field (`Final`), and the
 * immutable snapshot (documentId / finalizedAt / finalizedBy / PDF) is
 * persisted inside `completeFormData`, which the DB layer controls.
 */
export async function finalizeSafetyRecord(
  recordType: 'Safety & Drills' | 'Quarterly Drills',
  recordId: string,
  documentId: string,
  completeFormData: string,
  clientVersion: number,
  officialHtml: string,
  resultSnapshot = '',
): Promise<FinalizeOutcome> {
  const nodes = await fetchAllNodes(true);
  const existing = nodes.find((node) => getFieldValue(node, F.recordId) === recordId && readRecordType(node) === recordType);
  if (existing && isFinalized(existing)) {
    // Idempotent: a duplicate press or interrupted retry must never alter the
    // locked record. Verify the stored document id matches the expected one;
    // if it does not (a mismatched seed), report a conflict rather than
    // silently treating the wrong document as success.
    const stored = extractStoredLock(getFieldValue(existing, F.completeFormData) ?? '');
    if (stored && stored.documentId && stored.documentId !== documentId) {
      return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: Number(getFieldValue(existing, F.version) ?? '1'), lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? new Date().toISOString() };
    }
    return { finalStatus: 'finalized', nodeId: existing.id, recordId, version: Number(getFieldValue(existing, F.version) ?? '1'), lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? new Date().toISOString(), documentId: stored?.documentId || documentId };
  }
  const isoNow = new Date().toISOString();
  if (existing) {
    const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
    if (clientVersion > 0 && serverVersion > clientVersion) {
      return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: serverVersion, lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? isoNow };
    }
    const version = serverVersion + 1;
    await updateNode(PROJECT_ID, existing.id, {
      [F.status]: 'Final',
      [F.completeFormData]: completeFormData,
      [F.note]: officialHtml,
      [F.lastEditedBy]: getFieldValue(existing, F.lastEditedBy) ?? '',
      [F.lastEditedDate]: isoNow,
      [F.version]: String(version),
      // The locked Pass / Fail answers land in the SAME write that locks the
      // record, so a finalized report always carries the verdicts it was
      // signed with and no extra save can race the version check.
      [F.safetyResultSnapshot]: resultSnapshot,
    } as Record<string, string>);
    clearCache();
    // Read back and verify persistence before reporting success: the record must
    // be locked and the stored form JSON must round-trip with our document id.
    const fresh = await fetchAllNodes(true);
    const verified = fresh.find((node) => getFieldValue(node, F.recordId) === recordId && readRecordType(node) === recordType);
    if (!verified || !isFinalized(verified)) {
      return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: serverVersion, lastEditedDate: isoNow };
    }
    const verifiedLock = extractStoredLock(getFieldValue(verified, F.completeFormData) ?? '');
    if (!verifiedLock || verifiedLock.documentId !== documentId) {
      return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: serverVersion, lastEditedDate: isoNow };
    }
    return { finalStatus: 'finalized', nodeId: existing.id, recordId, version, lastEditedDate: isoNow, documentId };
  }
  // A finalize call for a record that no longer exists is a failure: do not
  // fabricate a finalized record from a missing draft.
  return { finalStatus: 'conflict', nodeId: '', recordId, version: 0, lastEditedDate: isoNow };
}

function extractStoredLock(completeFormData: string): { documentId?: string; finalStatus?: string } | null {
  try {
    const parsed = JSON.parse(completeFormData) as { lock?: { documentId?: string; finalStatus?: string } };
    return parsed.lock ?? null;
  } catch {
    return null;
  }
}

export type AddendumOutcome =
  | { finalStatus: 'appended'; nodeId: string; recordId: string; version: number; lastEditedDate: string }
  | { finalStatus: 'conflict'; nodeId: string; recordId: string; version: number; lastEditedDate: string };

/**
 * Append an authored, dated addendum to an ALREADY-finalized record WITHOUT
 * touching its immutable snapshot. The document id, finalized-at stamp,
 * responsible user, official HTML and PDF all stay exactly as they were at
 * finalization; only the addenda list grows, and the record remains locked.
 *
 * This is deliberately a separate write path from `finalizeSafetyRecord`:
 * the finalizer returns an already-Final record unchanged, so routing addenda
 * through it would silently drop the correction.
 */
export async function addSafetyRecordAddendum(
  recordType: 'Safety & Drills' | 'Quarterly Drills',
  recordId: string,
  completeFormData: string,
  clientVersion: number,
): Promise<AddendumOutcome> {
  const nodes = await fetchAllNodes(true);
  const existing = nodes.find((node) => getFieldValue(node, F.recordId) === recordId && readRecordType(node) === recordType);
  if (!existing) {
    return { finalStatus: 'conflict', nodeId: '', recordId, version: 0, lastEditedDate: new Date().toISOString() };
  }
  if (!isFinalized(existing)) {
    // Addenda may only attach to a locked record.
    return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: Number(getFieldValue(existing, F.version) ?? '1'), lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? new Date().toISOString() };
  }
  const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
  if (clientVersion > 0 && serverVersion > clientVersion) {
    return { finalStatus: 'conflict', nodeId: existing.id, recordId, version: serverVersion, lastEditedDate: getFieldValue(existing, F.lastEditedDate) ?? new Date().toISOString() };
  }
  const isoNow = new Date().toISOString();
  const version = serverVersion + 1;
  await updateNode(PROJECT_ID, existing.id, {
    [F.completeFormData]: completeFormData,
    [F.lastEditedBy]: getFieldValue(existing, F.lastEditedBy) ?? '',
    [F.lastEditedDate]: isoNow,
    [F.version]: String(version),
  });
  clearCache();
  return { finalStatus: 'appended', nodeId: existing.id, recordId, version, lastEditedDate: isoNow };
}

/* ── Cloud-first load ── */

export async function loadCaptainLog(
  boatName: string,
  logDate: string,
  requireLive = false,
): Promise<LoadResult | null> {
  const nodes = requireLive ? await getNodes(PROJECT_ID) : await fetchAllNodes(true);
  const dateOnly = logDate.slice(0, 10);
  const found = findCaptainLogRecord(nodes, boatName, dateOnly);

  if (!found) return null;
  const meta = nodeToMeta(found);
  return {
    meta,
    htmlContent: meta.htmlContent,
    signatureData: meta.signatureData,
    completeFormData: meta.completeFormData,
  };
}

/**
 * Every Captain's Log for a vessel (or the whole project when no vessel is named).
 *
 * A source read, not a save: it uses the shared snapshot so an equipment card never
 * downloads the log history again, and revalidates by project revision so newer logs
 * still replace older ones. Saves and version checks keep their own forced read.
 */
export async function loadAllCaptainLogs(boatName?: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodes(false);
  return captainLogsFromNodes(nodes, boatName);
}

/**
 * A sync read: always the server, never the shared snapshot, and a failure throws so
 * the library can show it rather than present stale records. Used whenever the
 * Captain's Log library opens and whenever the operator presses the manual refresh.
 */
export async function loadAllCaptainLogsFresh(boatName?: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodesFresh();
  return captainLogsFromNodes(nodes, boatName);
}

/* ── Independent Captain's Log synchronization ──
 *
 * The published "Sync" button's own retrieval path. It reads the Frogo Logs Library
 * (`PROJECT_ID`) directly through the authenticated Taskade gateway, one unconditional
 * server read per attempt, with bounded retries for gateway timeouts and temporary
 * connection failures. It never reaches into the manager panel, the editor, browser
 * cache, or a previous session: every populated count below comes from the rows the
 * current request actually returned.
 *
 * A failed response is never reported as a successful empty sync: when no rows were
 * retrieved after all attempts, the result is `failed` with the real error message, and
 * the caller must NOT replace existing records with it.
 */

/** One synchronization attempt's outcome, sized for the visible status line. */
export interface CaptainLogSyncResult {
  status: 'success' | 'failed';
  /** Human-readable connection state for the status line. */
  connection: CloudConnectionReport;
  /** Every row the gateway returned, before any Captain's Log filtering. */
  totalCloudRecords: number;
  /** Rows identified as Captain's Logs, before vessel filtering. */
  logsIdentified: number;
  /** The Captain's Log rows, already vessel-resolved and date-sorted for the caller to file. */
  logs: CloudRecordMetadata[];
  /** HST wall-clock time the sync completed successfully, or null on failure. */
  lastSync: Date | null;
  /** Real error message when the sync failed; empty on success. */
  error: string;
}

export interface CloudConnectionReport {
  state: 'connected' | 'failed';
  /** Static label the status line can render verbatim. */
  label: string;
}

/** How many times a Captain's Log read retries on a timeout or transient failure. */
const CAPTAIN_SYNC_MAX_ATTEMPTS = 3;
/** Base backoff between attempts, doubled each round (with a little jitter). */
const CAPTAIN_SYNC_BACKOFF_MS = 1000;

function captainSyncBackoff(attempt: number): number {
  return CAPTAIN_SYNC_BACKOFF_MS * 2 ** (attempt - 1) + Math.random() * 300;
}

/**
 * One unconditional read of the library cloud rows, retried on a timeout or temporary
 * failure so a single blip or a hung upstream does not blank the library. A definitive
 * failure (an auth refusal, a missing project, a malformed response) is not retried.
 */
async function readCaptainCloudFresh(): Promise<GenesisNode[]> {
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= CAPTAIN_SYNC_MAX_ATTEMPTS; attempt += 1) {
    try {
      const nodes = await freshProjectNodes(PROJECT_ID);
      // A legitimately empty project still resolves to an array; 0 rows is a real
      // answer, distinct from a failed request that threw. Return it as-is.
      return nodes;
    } catch (error) {
      lastError = error;
      const message = error instanceof Error ? error.message : String(error);
      const transient =
        // Gateway timeout, a network rejection, or a retryable upstream status.
        /timed out|network|failed to fetch|service unavailable|bad gateway|gateway timeout|too many requests|rate limit/i.test(message);
      if (!transient || attempt >= CAPTAIN_SYNC_MAX_ATTEMPTS) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, captainSyncBackoff(attempt)));
    }
  }
  // Unreachable: the loop either returns or throws. Kept for exhaustiveness.
  throw lastError instanceof Error ? lastError : new Error('Captain\u2019s Log read failed.');
}

/**
 * The independent Captain's Log synchronization used by the published Sync button.
 *
 * Retrieves every row of the Frogo Logs Library straight from the cloud, identifies the
 * Captain's Logs, and returns them (vessel-resolved and date-sorted) for the caller to
 * file by permanent record id. It reaches only the gateway on this one request: the
 * manager panel, editor, browser cache and prior sessions are never consulted. On
 * failure it throws with the real gateway message; the caller must never swap existing
 * records for an empty or failed result.
 */
export async function syncCaptainLogsFromCloud(): Promise<CaptainLogSyncResult> {
  let nodes: GenesisNode[];
  try {
    nodes = await readCaptainCloudFresh();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'failed',
      connection: { state: 'failed', label: 'Cloud connection failed' },
      totalCloudRecords: 0,
      logsIdentified: 0,
      logs: [],
      lastSync: null,
      error: message || 'The cloud did not respond. No record was changed on this device.',
    };
  }

  const totalCloudRecords = nodes.length;
  const logs = captainLogsFromNodes(nodes);

  return {
    status: 'success',
    connection: { state: 'connected', label: 'Cloud connected' },
    totalCloudRecords,
    logsIdentified: logs.length,
    logs,
    lastSync: new Date(),
    error: '',
  };
}

/**
 * The independent Captain's Log retrieval engine.
 *
 * This is a SEPARATE pathway from `syncCaptainLogsFromCloud` (kept for any legacy caller).
 * It reads the Frogo Logs Library straight through the authenticated gateway on its own
 * request, then processes the rows in manageable client-side batches, yielding to the
 * browser after each batch so progress paints as records are filed. It reports per-vessel
 * counts and a per-batch progress callback, and it never touches the offline upload, the
 * incident-report sync, the safety/drill sync, or any other document pathway.
 *
 * The gateway returns every row in one flat response (no server pagination), so batching
 * happens client-side after the single read: each batch is processed and committed before
 * the next, so a large history renders progressively instead of in one long block.
 */

/** Live progress for one batch, sized for a status line. */
export interface CaptainSyncProgress {
  /** 1-based index of the batch just committed. */
  batch: number;
  /** Rows filed so far across all batches. */
  filed: number;
  /** Rows reviewed so far (filed + skipped) across all batches. */
  reviewed: number;
  /** Total Captain's Log rows identified for this sync. */
  total: number;
  /** Running per-vessel filed counts. */
  byVessel: Record<string, number>;
  /** Rows that could not be filed, with a human-readable reason each. */
  errors: string[];
}

/** The result of one complete independent sync. */
export interface CaptainSyncOutcome {
  status: 'success' | 'failed';
  totalCloudRecords: number;
  logsIdentified: number;
  filed: number;
  byVessel: Record<string, number>;
  errors: string[];
  lastSync: Date | null;
  error: string;
  /** Every Captain's Log row the engine resolved, date-sorted, for the caller to file by identity. */
  logs: CloudRecordMetadata[];
}

/** How many logs one batch files before yielding to the browser. */
const CAPTAIN_BATCH_SIZE = 20;

/**
 * The new, independent Captain's Log synchronization engine.
 *
 * @param onBatch Called after each committed batch with that batch's resolved rows and the
 *   running tally, so the caller can file records by permanent identity and paint per-vessel
 *   counts progressively.
 */
export async function syncCaptainLogsIndependent(
  onBatch?: (rows: CloudRecordMetadata[], progress: CaptainSyncProgress) => void,
): Promise<CaptainSyncOutcome> {
  let nodes: GenesisNode[];
  try {
    nodes = await readCaptainCloudFresh();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return {
      status: 'failed',
      totalCloudRecords: 0,
      logsIdentified: 0,
      filed: 0,
      byVessel: {},
      errors: [],
      lastSync: null,
      error: message || 'The cloud did not respond. No record on this device was changed.',
      logs: [],
    };
  }

  const totalCloudRecords = nodes.length;
  const logs = captainLogsFromNodes(nodes);
  const byVessel: Record<string, number> = { calypso: 0, malolo: 0, quicksilver: 0 };
  const errors: string[] = [];

  const total = logs.length;
  let reviewed = 0;

  const emit = (batch: number, rows: CloudRecordMetadata[]) => {
    onBatch?.(rows, {
      batch,
      filed: reviewed,
      reviewed,
      total,
      byVessel: { ...byVessel },
      errors: [...errors],
    });
  };

  // Process in manageable batches, yielding after each so progress paints and the main
  // thread never blocks on an enormous history. Identity-based dedup and the "never wipe a
  // richer local record" rules live in the caller's merge path; here the engine resolves and
  // delivers rows in order, tallying each vessel.
  let batch = 0;
  for (let i = 0; i < total; i += CAPTAIN_BATCH_SIZE) {
    batch += 1;
    const slice = logs.slice(i, i + CAPTAIN_BATCH_SIZE);
    for (const log of slice) {
      reviewed += 1;
      const vessel = canonicalVesselKey(log.vessel) || 'unknown';
      byVessel[vessel] = (byVessel[vessel] ?? 0) + 1;
    }
    emit(batch, slice);
    // Yield to the event loop so the status line rerenders between large batches.
    if (i + CAPTAIN_BATCH_SIZE < total) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
  }

  return {
    status: 'success',
    totalCloudRecords,
    logsIdentified: total,
    filed: reviewed,
    byVessel,
    errors,
    lastSync: new Date(),
    error: '',
    logs,
  };
}

/**
 * Canonical vessel key for a vessel value that may arrive as a select option id (`calypso`),
 * a stored label (`Calypso`), or an embedded form value (`boatName`/`boat`/`vessel`). Any of
 * the three vessels resolves to its lowercase id; an unknown value passes through lowercased
 * so a caller that wants "every vessel" still sees the record. This is the single place the
 * library, login sync and single-log readers resolve a vessel, so a renamed or newly added
 * field can never silently drop a record.
 */
export function canonicalVesselKey(value: unknown): string {
  const text = value == null ? '' : String(value).trim().toLowerCase();
  if (!text) return '';
  const known = VESSEL_LABELS[text];
  if (known) return text;
  for (const [id, label] of Object.entries(VESSEL_LABELS)) {
    if (label.toLowerCase() === text) return id;
  }
  return text;
}

/** The vessel this node belongs to, resolved to its canonical key from every source. */
export function resolveNodeVesselKey(node: GenesisNode): string {
  const column = canonicalVesselKey(readVessel(node));
  // The Vessel column is the authoritative source when it names a known vessel; only fall
  // back to the embedded form vessel when the column is blank or holds an unrecognized
  // value (a stale column edit, a renamed option). This keeps a malformed embedded value
  // from masking a correctly set Vessel column on a historical row.
  if (column && VESSEL_LABELS[column]) return column;
  let embedded = '';
  try {
    const form = JSON.parse(getFieldValue(node, F.completeFormData) || '{}') as Record<string, unknown>;
    embedded = canonicalVesselKey(form?.vessel ?? form?.boat ?? form?.boatName);
  } catch {
    embedded = '';
  }
  return column || embedded;
}

function captainLogsFromNodes(nodes: GenesisNode[], boatName?: string): CloudRecordMetadata[] {
  const wanted = canonicalVesselKey(boatName || '');
  // The record type must still name a Captain's Log, but an unrecognized spelling must not
  // drop the row: treat any record whose title or embedded form reads as a Captain's Log as
  // one when the type column is missing or has been renamed since the row was written.
  const isCaptainLog = (node: GenesisNode) => {
    const type = readRecordType(node);
    if (type === "Captain's Log") return true;
    // A nonblank type that names a known non-log type (an incident, a safety doc) is
    // definitely not a log. Anything else - a blank column or a type spelling that no
    // longer maps - falls through to the title and embedded-form fallbacks below, so a
    // renamed or newly added type option never drops a Captain's Log row.
    const nonLog =
      type === 'Incident Report' ||
      type === 'Incident Folder' ||
      type === 'Safety & Drills' ||
      type === 'Quarterly Drills' ||
      type === '96-Hour Work/Rest History';
    if (nonLog) return false;
    const title = (getFieldValue(node, F.text) ?? node.content ?? '').toLowerCase();
    if (title.includes("captain's log")) return true;
    try {
      const form = JSON.parse(getFieldValue(node, F.completeFormData) || '{}') as Record<string, unknown>;
      const id = form?.id == null ? '' : String(form.id).toLowerCase();
      return id.startsWith('captainslog') || id.includes('captain');
    } catch {
      return false;
    }
  };
  const filtered = nodes.filter(
    (node) => isCaptainLog(node) && (!wanted || resolveNodeVesselKey(node) === wanted),
  );
  return filtered.map(nodeToMeta).sort((a, b) => b.logDate.localeCompare(a.logDate));
}

/* ── Get current server version for a log (for pre-save check) ── */

export async function getCloudLogVersion(
  boatName: string,
  logDate: string,
): Promise<{ exists: boolean; version: number; lastEditedBy: string; lastEditedDate: string; nodeId: string }> {
  const nodes = await fetchAllNodes(true);
  const dateOnly = logDate.slice(0, 10);
  const found = findCaptainLogRecord(nodes, boatName, dateOnly);

  if (!found) return { exists: false, version: 0, lastEditedBy: '', lastEditedDate: '', nodeId: '' };
  return {
    exists: true,
    version: Number(getFieldValue(found, F.version) ?? '1'),
    lastEditedBy: getFieldValue(found, F.lastEditedBy) ?? '',
    lastEditedDate: getFieldValue(found, F.lastEditedDate) ?? '',
    nodeId: found.id,
  };
}

/* ── Incident Report operations ── */

/**
 * Finds the permanent Incident Folder row for a folder id.
 * The folder row carries Record Type "Incident Folder" and Record ID === folder id.
 */
function findIncidentFolder(nodes: GenesisNode[], folderId: string): GenesisNode | undefined {
  if (!folderId) return undefined;
  return nodes.find(
    (n) => getFieldValue(n, F.recordId) === folderId && readRecordType(n) === 'Incident Folder',
  );
}

export interface IncidentFolderHandle {
  nodeId: string;
  folderId: string;
  title: string;
  incidentNumber: number;
}

/** Normalizes an injured party name for comparing one incident folder to another. */
function normalizeName(name: string): string {
  return (name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

/** Normalizes a vessel name for comparing one incident folder to another. */
function normalizeVessel(vessel: string): string {
  return (vessel || '').trim().toLowerCase();
}

/**
 * The permanent identity of one incident: same vessel, same injured party's name,
 * same incident date is always the SAME incident, so it always lives in ONE folder.
 * Returns every existing folder that already matches that identity (there should
 * only ever be one after reconciliation, but a caller may still find leftovers).
 */
function findIncidentFoldersByIdentity(
  nodes: GenesisNode[],
  vessel: string,
  injuredName: string,
  dateOnly: string,
): GenesisNode[] {
  const vesselKey = normalizeVessel(vessel);
  const nameKey = normalizeName(injuredName);
  return nodes.filter((n) => {
    if (readRecordType(n) !== 'Incident Folder') return false;
    if (normalizeVessel(readVessel(n)) !== vesselKey) return false;
    if ((getFieldValue(n, F.logDate) ?? '').slice(0, 10) !== dateOnly) return false;
    return normalizeName(getFieldValue(n, F.injuredPartyName) ?? '') === nameKey;
  });
}

/** The single permanent keeper folder for an identity: whichever was created first. */
function findExistingIncidentFolderByIdentity(
  nodes: GenesisNode[],
  vessel: string,
  injuredName: string,
  dateOnly: string,
): GenesisNode | undefined {
  const matches = findIncidentFoldersByIdentity(nodes, vessel, injuredName, dateOnly);
  if (matches.length === 0) return undefined;
  return [...matches].sort((a, b) =>
    (getFieldValue(a, F.createdDate) ?? '').localeCompare(getFieldValue(b, F.createdDate) ?? ''),
  )[0];
}

/**
 * Writes one Incident Folder row and confirms it landed in the shared library.
 */
async function writeIncidentFolder(folder: {
  folderId: string;
  injuredName: string;
  incidentDate: string;
  vessel: string;
  createdBy: string;
  createdAt?: string;
  incidentNumber: number;
}): Promise<IncidentFolderHandle> {
  const isoNow = new Date().toISOString();
  const dateOnly = (folder.incidentDate || '').slice(0, 10);
  const monthIdx = parseInt(dateOnly.slice(5, 7), 10) - 1;
  const month = MONTH_NAMES[monthIdx] || '';
  const year = parseInt(dateOnly.slice(0, 4), 10);
  const vessel = folder.vessel.charAt(0).toUpperCase() + folder.vessel.slice(1);
  const title = buildIncidentFolderTitle(folder.injuredName, dateOnly, folder.incidentNumber);

  await createNode(PROJECT_ID, {
    [F.text]: title,
    [F.recordType]: 'Incident Folder',
    [F.vessel]: vessel,
    [F.logDate]: dateOnly,
    [F.month]: month,
    [F.year]: String(Number.isFinite(year) ? year : new Date().getFullYear()),
    [F.status]: 'Draft',
    [F.createdBy]: folder.createdBy,
    [F.createdDate]: folder.createdAt || isoNow,
    [F.lastEditedBy]: folder.createdBy,
    [F.lastEditedDate]: isoNow,
    [F.version]: '1',
    [F.recordId]: folder.folderId,
    [F.sharedIncidentId]: folder.folderId,
    [F.injuredPartyName]: folder.injuredName,
    [F.incidentNumber]: String(folder.incidentNumber),
    [F.reporterName]: '',
    [F.separateReportId]: '',
    [F.savedAt]: isoNow,
  });
  clearCache();

  const fresh = await fetchAllNodes(true);
  const created = findIncidentFolder(fresh, folder.folderId);
  if (!created) {
    throw new Error('The incident folder could not be confirmed in the shared library. Please try again.');
  }
  return { nodeId: created.id, folderId: folder.folderId, title, incidentNumber: folder.incidentNumber };
}

/**
 * Finds or creates the ONE permanent incident folder for this injured party, this
 * incident date, and this vessel. Called when NEW REPORT is pressed, after the
 * injured party name and incident date have been collected.
 *
 * Same vessel + same injured party's name + same incident date is always the SAME
 * incident: if a folder already exists for that identity, the new report joins it
 * instead of a second folder ever being created. A brand-new folder is only made
 * the first time that identity is seen.
 */
export async function createIncidentFolder(folder: {
  injuredName: string;
  incidentDate: string;
  vessel: string;
  createdBy: string;
}): Promise<IncidentFolderHandle> {
  const injuredName = folder.injuredName.trim();
  const dateOnly = (folder.incidentDate || '').slice(0, 10);
  if (!injuredName) throw new Error("The injured party's full name is required to create an incident folder.");
  if (!dateOnly) throw new Error('The incident date is required to create an incident folder.');

  const nodes = await fetchAllNodes(true);
  const existing = findExistingIncidentFolderByIdentity(nodes, folder.vessel, injuredName, dateOnly);
  if (existing) {
    const incidentNumber = Number(getFieldValue(existing, F.incidentNumber) ?? '1') || 1;
    return {
      nodeId: existing.id,
      folderId: getFieldValue(existing, F.recordId) ?? '',
      title: getFieldValue(existing, F.text) ?? buildIncidentFolderTitle(injuredName, dateOnly, incidentNumber),
      incidentNumber,
    };
  }

  return writeIncidentFolder({
    folderId: crypto.randomUUID(),
    injuredName,
    incidentDate: dateOnly,
    vessel: folder.vessel,
    createdBy: folder.createdBy,
    incidentNumber: 1,
  });
}

/**
 * Returns the existing folder for a known folder id, keeping its title in step with
 * the injured party name and date. Only recreates a folder row when the id has none
 * (a report saved before folders existed, or a folder row that never landed).
 * This NEVER allocates a new folder for an incident that already has one - see
 * createIncidentFolder for that.
 */
export async function ensureIncidentFolder(folder: {
  folderId: string;
  injuredName: string;
  incidentDate: string;
  vessel: string;
  createdBy: string;
  createdAt?: string;
}): Promise<IncidentFolderHandle> {
  const isoNow = new Date().toISOString();
  const dateOnly = (folder.incidentDate || '').slice(0, 10);

  const nodes = await fetchAllNodes(true);
  const existing = findIncidentFolder(nodes, folder.folderId);

  if (existing) {
    // Keep the folder's own incident number - renumbering would rename a live folder.
    const incidentNumber = Number(getFieldValue(existing, F.incidentNumber) ?? '1') || 1;
    const title = buildIncidentFolderTitle(folder.injuredName, dateOnly, incidentNumber);
    const currentTitle = getFieldValue(existing, F.text) ?? '';
    const currentInjured = getFieldValue(existing, F.injuredPartyName) ?? '';
    if (currentTitle !== title || currentInjured !== folder.injuredName) {
      await updateNode(PROJECT_ID, existing.id, {
        [F.text]: title,
        [F.injuredPartyName]: folder.injuredName,
        [F.logDate]: dateOnly,
        [F.incidentNumber]: String(incidentNumber),
        [F.lastEditedBy]: folder.createdBy,
        [F.lastEditedDate]: isoNow,
      });
      clearCache();
    }
    return { nodeId: existing.id, folderId: folder.folderId, title, incidentNumber };
  }

  // No folder row for this id yet: recreate it under the SAME id so the reports
  // already carrying that id stay grouped together. This is a repair of a missing
  // pointer row, never a new incident, so it always keeps incident number 1.
  return writeIncidentFolder({
    folderId: folder.folderId,
    injuredName: folder.injuredName,
    incidentDate: dateOnly,
    vessel: folder.vessel,
    createdBy: folder.createdBy,
    createdAt: folder.createdAt,
    incidentNumber: 1,
  });
}

/**
 * Folds every duplicate Incident Folder for the same vessel, injured party, and
 * incident date into ONE permanent folder. Every incident report and witness
 * statement that pointed at a duplicate is re-linked to the surviving (earliest)
 * folder; nothing is deleted except the now-redundant duplicate folder pointer
 * rows themselves - no report, witness statement, photo, signature, or attachment
 * is ever touched.
 *
 * Safe to run every time the library loads: a vessel with no duplicate folders
 * does no writes at all.
 */
export async function reconcileIncidentFolders(boatName: string): Promise<{ merged: number }> {
  const nodes = await fetchAllNodes(true);
  const vesselKey = normalizeVessel(boatName);

  const folderNodes = nodes.filter(
    (n) =>
      readRecordType(n) === 'Incident Folder' &&
      normalizeVessel(readVessel(n)) === vesselKey,
  );

  const groups = new Map<string, GenesisNode[]>();
  for (const f of folderNodes) {
    const dateOnly = (getFieldValue(f, F.logDate) ?? '').slice(0, 10);
    const key = `${normalizeName(getFieldValue(f, F.injuredPartyName) ?? '')}|${dateOnly}`;
    const list = groups.get(key);
    if (list) list.push(f);
    else groups.set(key, [f]);
  }

  let merged = 0;
  for (const group of groups.values()) {
    if (group.length < 2) continue;

    const sorted = [...group].sort((a, b) =>
      (getFieldValue(a, F.createdDate) ?? '').localeCompare(getFieldValue(b, F.createdDate) ?? ''),
    );
    const keeper = sorted[0];
    const keeperFolderId = getFieldValue(keeper, F.recordId) ?? '';
    if (!keeperFolderId) continue;
    const keeperInjured = getFieldValue(keeper, F.injuredPartyName) ?? '';
    const keeperDate = (getFieldValue(keeper, F.logDate) ?? '').slice(0, 10);
    const keeperTitle = buildIncidentFolderTitle(keeperInjured, keeperDate, 1);

    for (const dup of sorted.slice(1)) {
      const dupFolderId = getFieldValue(dup, F.recordId) ?? '';
      if (!dupFolderId || dupFolderId === keeperFolderId) continue;
      try {
        // Re-link every report and witness statement that named the duplicate as
        // its folder - every one keeps its own content, only the folder pointer moves.
        const dependents = nodes.filter(
          (n) =>
            readRecordType(n) === 'Incident Report' &&
            getFieldValue(n, F.sharedIncidentId) === dupFolderId,
        );
        for (const rep of dependents) {
          const patch: Record<string, string> = { [F.sharedIncidentId]: keeperFolderId };
          const rawForm = getFieldValue(rep, F.completeFormData) ?? '';
          if (rawForm) {
            try {
              const parsed = JSON.parse(rawForm) as Record<string, unknown>;
              parsed.parentIncidentId = keeperFolderId;
              parsed.folderTitle = keeperTitle;
              parsed.incidentNumber = 1;
              patch[F.completeFormData] = JSON.stringify(parsed);
            } catch {
              /* a legacy HTML-only record carries no JSON to patch - the field-level
               * re-link above is still enough to move it into the keeper folder. */
            }
          }
          await updateNode(PROJECT_ID, rep.id, patch);
        }

        // The duplicate folder pointer row is redundant now that every report and
        // witness statement it held has moved to the keeper. Only this pointer row
        // is removed - the reports themselves were never touched beyond re-linking.
        await deleteNode(PROJECT_ID, dup.id);
        merged += 1;
      } catch {
        /* best effort - leave this duplicate for the next reconciliation pass
         * rather than lose any already-merged progress in this one */
      }
    }

    // Normalize the keeper's own title/number now that it is the sole folder for
    // this identity, so a leftover " - Incident 2" style suffix never lingers.
    const currentTitle = getFieldValue(keeper, F.text) ?? '';
    const currentNumber = getFieldValue(keeper, F.incidentNumber) ?? '1';
    if (currentTitle !== keeperTitle || currentNumber !== '1') {
      try {
        await updateNode(PROJECT_ID, keeper.id, { [F.text]: keeperTitle, [F.incidentNumber]: '1' });
      } catch {
        /* cosmetic only - every report is already correctly linked to the keeper */
      }
    }
  }

  if (merged > 0) clearCache();
  return { merged };
}

/** Marks an incident folder package as finished. */
export async function markIncidentFolderComplete(folderId: string, completedBy: string): Promise<void> {
  const nodes = await fetchAllNodes(true);
  const folder = findIncidentFolder(nodes, folderId);
  if (!folder) return;
  await updateNode(PROJECT_ID, folder.id, {
    [F.status]: 'Completed',
    [F.lastEditedBy]: completedBy,
    [F.lastEditedDate]: new Date().toISOString(),
  });
  clearCache();
}

export async function saveIncidentReport(
  report: {
    id: string;
    boatName: string;
    vessel: string;
    incidentDate: string;
    reporterName: string;
    htmlContent: string;
    completeFormData: string;
    signatureData: string;
    createdBy: string;
    parentIncidentId?: string;
    status: string;
    createdAt: string;
    clientVersion?: number;
    injuredName?: string;
    personRole?: string;
  },
): Promise<{ nodeId: string; recordId: string; folderNodeId: string; savedAt: string }> {
  const isoNow = new Date().toISOString();
  const dateOnly = report.incidentDate.slice(0, 10);
  const monthIdx = parseInt(dateOnly.slice(5, 7), 10) - 1;
  const month = MONTH_NAMES[monthIdx] || '';
  const year = parseInt(dateOnly.slice(0, 4), 10);
  const recordId = report.id;
  const vessel = report.vessel || report.boatName;
  const vesselLabel = vessel.charAt(0).toUpperCase() + vessel.slice(1);
  const personLabel = (report.reporterName || '').trim() || 'Unnamed';
  const roleSuffix = report.personRole ? ` (${report.personRole})` : '';
  const title = `${personLabel}${roleSuffix} — Report ${recordId.slice(0, 8).toUpperCase()}`;

  // The folder id groups every report for this incident. It never changes once set.
  const incidentFolderId = report.parentIncidentId || report.id;

  // Folder must exist (and be confirmed) before the report is filed inside it.
  const folder = await ensureIncidentFolder({
    folderId: incidentFolderId,
    injuredName: report.injuredName || '',
    incidentDate: dateOnly,
    vessel,
    createdBy: report.createdBy,
    createdAt: report.createdAt,
  });

  const nodes = await fetchAllNodes(true);
  const existing = nodes.find(
    (n) => getFieldValue(n, F.recordId) === recordId && readRecordType(n) === 'Incident Report',
  );

  const sharedFields = {
    [F.text]: title,
    [F.note]: report.htmlContent,
    [F.completeFormData]: report.completeFormData,
    [F.signatureData]: report.signatureData,
    [F.reporterName]: report.reporterName,
    [F.sharedIncidentId]: incidentFolderId,
    [F.separateReportId]: recordId,
    [F.injuredPartyName]: report.injuredName || '',
    [F.personRole]: report.personRole || '',
    [F.savedAt]: isoNow,
    [F.lastEditedBy]: report.createdBy,
    [F.lastEditedDate]: isoNow,
    [F.vessel]: vesselLabel,
    [F.logDate]: dateOnly,
  };

  const isCompleteStatus =
    report.status === 'completed' || report.status === 'resolved' || report.status === 'closed';

  if (existing) {
    const serverVersion = Number(getFieldValue(existing, F.version) ?? '1');
    if (report.clientVersion != null && report.clientVersion < serverVersion) {
      throw new Error('This Incident Report was updated on another device. Reopen it to load the newest version before saving.');
    }
    const updateFields: Record<string, string> = {
      ...sharedFields,
      [F.status]: isCompleteStatus ? 'Completed' : 'Draft',
      [F.version]: String(serverVersion + 1),
    };
    validateIncidentReportPayload('update', updateFields);
    await updateNode(PROJECT_ID, existing.id, updateFields);
    clearCache();
    return { nodeId: existing.id, recordId, folderNodeId: folder.nodeId, savedAt: isoNow };
  }

  // parentId is only accepted on create, which is what nests the report inside the folder.
  const createFields: Record<string, string> = {
    parentId: folder.nodeId,
    ...sharedFields,
    [F.recordType]: 'Incident Report',
    [F.month]: month,
    [F.year]: String(Number.isFinite(year) ? year : new Date().getFullYear()),
    [F.status]: isCompleteStatus ? 'Completed' : 'Draft',
    [F.createdBy]: report.createdBy,
    [F.createdDate]: report.createdAt || isoNow,
    [F.version]: '1',
    [F.recordId]: recordId,
  };
  validateIncidentReportPayload('create', createFields);
  await createNode(PROJECT_ID, createFields);

  clearCache();
  const fresh = await fetchAllNodes(true);
  const created = fresh.find(
    (n) => getFieldValue(n, F.recordId) === recordId && readRecordType(n) === 'Incident Report',
  );
  if (!created) {
    throw new Error('The report was sent but could not be confirmed in the shared library. Please try saving again.');
  }
  return { nodeId: created.id, recordId, folderNodeId: folder.nodeId, savedAt: isoNow };
}

export interface WorkRestCloudRecord {
  id: string;
  reportId: string;
  folderId: string;
  vessel: string;
  incidentDate: string;
  personName: string;
  personRole: string;
  status: 'Draft' | 'Complete';
  createdAt: string;
  savedAt: string;
  savedBy: string;
  completeFormData: string;
}

const WORK_REST_RECORD_TYPE = '96-Hour Work/Rest History';

/** Stores one small, person-specific worksheet record inside its incident folder. */
export async function saveWorkRestCloudRecord(record: WorkRestCloudRecord): Promise<void> {
  const now = new Date().toISOString();
  const nodes = await fetchAllNodes(true);
  const folder = findIncidentFolder(nodes, record.folderId);
  if (!folder) throw new Error('The incident folder could not be found. Nothing was saved.');
  const linkedReport = nodes.find((node) =>
    getFieldValue(node, F.recordId) === record.reportId &&
    readRecordType(node) === 'Incident Report' &&
    getFieldValue(node, F.sharedIncidentId) === record.folderId,
  );
  if (!linkedReport) throw new Error('The linked incident report could not be confirmed in this folder. Nothing was saved.');
  const existing = nodes.find((node) => getFieldValue(node, F.recordId) === record.id && readRecordType(node) === WORK_REST_RECORD_TYPE);
  if (existing && getFieldValue(existing, F.sharedIncidentId) !== record.folderId) {
    throw new Error('This work/rest history belongs to a different incident folder. Nothing was changed.');
  }
  const title = `${record.personName || 'Selected crew member'} — 96-Hour Work/Rest History`;
  const common: Record<string, string> = {
    [F.text]: title,
    [F.note]: '',
    [F.completeFormData]: record.completeFormData,
    [F.status]: record.status === 'Complete' ? 'Completed' : 'Draft',
    [F.lastEditedBy]: record.savedBy || 'Manager',
    [F.lastEditedDate]: now,
    [F.reporterName]: record.personName,
    [F.sharedIncidentId]: record.folderId,
    [F.separateReportId]: record.reportId,
    [F.personRole]: record.personRole,
    [F.savedAt]: now,
    [F.vessel]: record.vessel,
    [F.logDate]: record.incidentDate.slice(0, 10),
    [F.recordId]: record.id,
  };
  validateIncidentReportPayload(existing ? 'update' : 'create', common);
  if (existing) {
    const version = Number(getFieldValue(existing, F.version) ?? '1') + 1;
    await updateNode(PROJECT_ID, existing.id, { ...common, [F.version]: String(version) });
  } else {
    const dateOnly = record.incidentDate.slice(0, 10);
    const date = new Date(`${dateOnly}T12:00:00`);
    await createNode(PROJECT_ID, {
      parentId: folder.id,
      ...common,
      [F.recordType]: WORK_REST_RECORD_TYPE,
      [F.month]: MONTH_NAMES[date.getMonth()] || '',
      [F.year]: String(date.getFullYear()),
      [F.createdBy]: record.savedBy || 'Manager',
      [F.createdDate]: record.createdAt || now,
      [F.signatureData]: '',
      [F.version]: '1',
    });
  }
  clearCache();
  const confirmed = (await fetchAllNodes(true)).find((node) => getFieldValue(node, F.recordId) === record.id && readRecordType(node) === WORK_REST_RECORD_TYPE);
  if (!confirmed || getFieldValue(confirmed, F.sharedIncidentId) !== record.folderId || getFieldValue(confirmed, F.completeFormData) !== record.completeFormData) {
    throw new Error('Cloud confirmation did not preserve this work/rest history. Keep the draft open and retry.');
  }
}

/** Work/rest history records stored inside one incident folder, oldest first. */
export async function loadIncidentFolderWorkRestRecords(folderId: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodes(true);
  return nodes
    .filter((node) => readRecordType(node) === WORK_REST_RECORD_TYPE && getFieldValue(node, F.sharedIncidentId) === folderId)
    .map(nodeToMeta)
    .sort((a, b) => (a.savedAt || a.createdDate).localeCompare(b.savedAt || b.createdDate));
}

/** Every report stored inside one incident folder. */
export async function loadIncidentFolderReports(folderId: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodes(true);
  return nodes
    .filter(
      (n) =>
        readRecordType(n) === 'Incident Report' &&
        getFieldValue(n, F.sharedIncidentId) === folderId,
    )
    .map(nodeToMeta)
    .sort((a, b) => (a.savedAt || a.createdDate).localeCompare(b.savedAt || b.createdDate));
}

/** All incident folders for a vessel, newest first. */
export async function loadIncidentFolders(boatName: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodes(true);
  return nodes
    .filter((n) => {
      const rt = readRecordType(n);
      const v = readVessel(n);
      return rt === 'Incident Folder' && v?.toLowerCase() === boatName.toLowerCase();
    })
    .map(nodeToMeta)
    .sort((a, b) => b.createdDate.localeCompare(a.createdDate));
}

export async function loadAllIncidentReports(boatName: string): Promise<CloudRecordMetadata[]> {
  const nodes = await fetchAllNodes();
  return nodes
    .filter(n => {
      const rt = readRecordType(n);
      const v = readVessel(n);
      return rt === 'Incident Report' && v?.toLowerCase() === boatName.toLowerCase();
    })
    .map(nodeToMeta)
    .sort((a, b) => b.createdDate.localeCompare(a.createdDate));
}

export async function loadIncidentReport(reportId: string): Promise<CloudRecordMetadata | null> {
  const nodes = await fetchAllNodes();
  const found = nodes.find(n => getFieldValue(n, F.recordId) === reportId && readRecordType(n) === 'Incident Report');
  return found ? nodeToMeta(found) : null;
}

/**
 * Whether a record carries a finalized ("Final") lock anywhere it may be stored.
 * Incident Reports persist their lock at the TOP level of the form JSON
 * (`finalStatus: "Final"`, `finalizedAt`, `finalizedBy`), while Safety / Drill
 * records persist it under a nested `lock` object. Finalized records are
 * immutable compliance documents and must never be deleted through the app.
 */
function hasFinalizedMarker(completeFormData: string): boolean {
  try {
    const parsed = JSON.parse(completeFormData) as {
      finalStatus?: string;
      lock?: { finalStatus?: string };
    };
    const topLevel = parsed.finalStatus;
    const nested = parsed.lock?.finalStatus;
    return topLevel === 'Final' || nested === 'Final';
  } catch {
    return false;
  }
}

export async function deleteIncidentReport(reportId: string): Promise<void> {
  const nodes = await fetchAllNodes();
  const found = nodes.find(n => getFieldValue(n, F.recordId) === reportId && readRecordType(n) === 'Incident Report');
  if (found) {
    const status = readStatus(found);
    const formData = getFieldValue(found, F.completeFormData) ?? '';
    const finalized = status === 'Final' || status.toLowerCase() === 'final' || hasFinalizedMarker(formData);
    if (finalized) {
      // A finalized incident report is an immutable compliance document. Deletion
      // must be refused so a locked record can never be removed, even by an
      // administrator reaching the Delete control.
      throw new Error('This incident report is finalized and cannot be deleted.');
    }
    await deleteNode(PROJECT_ID, found.id);
    clearCache();
  }
}
