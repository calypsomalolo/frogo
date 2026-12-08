import { createNode, getNodes } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';

/*
 * PROTECTED PRODUCTION CONFIGURATION — DO NOT MODIFY.
 * LOCKED: Verified working Frogo Compliance Library PDF storage and record
 * mapping. Do not modify unless the workspace owner explicitly requests an
 * upload-path change and confirms that the protected configuration may be
 * unlocked. Keep the current Taskade Media reference-only contract intact.
 *
 * Persists every compliance document as its own record in the same shared
 * Taskade project the Boat / Captain's Logs Library uses ("Frogo Logs Library",
 * TjPzMUKZ83vUSiVf). Each document row is marked with the `uscgCompliance:`
 * record prefix so log and incident rows are never read or written here.
 */

export const COMPLIANCE_STORAGE_SETTINGS = Object.freeze({
  provider: 'Taskade Media',
  projectId: 'TjPzMUKZ83vUSiVf',
  recordPrefix: 'uscgCompliance:',
  fileStorage: 'reference-only',
  retention: 'preserve on record removal',
} as const);

const PROJECT_ID = COMPLIANCE_STORAGE_SETTINGS.projectId;
const PREFIX = COMPLIANCE_STORAGE_SETTINGS.recordPrefix;
const LOCKED_PRODUCTION_STORAGE = Object.freeze({
  projectId: 'TjPzMUKZ83vUSiVf',
  recordPrefix: 'uscgCompliance:',
  fileStorage: 'reference-only',
});

function assertLockedComplianceStorage(mediaReference: string): void {
  if (
    PROJECT_ID !== LOCKED_PRODUCTION_STORAGE.projectId
    || PREFIX !== LOCKED_PRODUCTION_STORAGE.recordPrefix
    || COMPLIANCE_STORAGE_SETTINGS.fileStorage !== LOCKED_PRODUCTION_STORAGE.fileStorage
  ) {
    throw new Error('The protected Frogo Compliance Library storage configuration has changed. Workspace-owner authorization is required before changing it.');
  }
  if (!mediaReference.startsWith('https://files.taskade.com/')) {
    throw new Error('The protected Compliance Library record requires a permanent Taskade Media reference.');
  }
}

const F = {
  text: '/text',
  note: '/attributes/note',
  vessel: 'Vessel',
  createdBy: 'Created By',
  createdDate: 'Created Date',
  lastEditedBy: 'Last Edited By',
  lastEditedDate: 'Last Edited Date',
  version: 'Version',
  recordId: 'Record ID',
  completeFormData: 'Complete HTML Form Data',
} as const;

/* A permanent, append-only activity entry describing who did what to a
   document and when. Stored inside the document record as a JSON array so the
   history is preserved across devices through the shared workspace project. */
export type DocumentHistoryEntry = {
  action: 'uploaded' | 'replaced' | 'edited' | 'deleted';
  by: string;
  at: string;
  detail?: string;
};

export type DocumentStatus = 'current' | 'expiring-soon' | 'expired' | 'no-expiration';

export type UscgCloudDocument = {
  nodeId: string;
  recordId: string;
  title: string;
  vessel: string;
  category: string;
  issuingAuthority: string;
  uploadDate: string;
  issueDate: string;
  expirationDate: string;
  notes: string;
  fileUrl: string;
  fileId: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  version: number;
  uploadedAt: string;
  uploadedBy: string;
  source: 'pdf' | 'scan';
  history: DocumentHistoryEntry[];
  deleted?: boolean;
  deletedAt?: string;
  deletedBy?: string;
};

export type SaveUscgDocumentInput = {
  title: string;
  vessel: string;
  category: string;
  issuingAuthority: string;
  uploadDate: string;
  issueDate: string;
  expirationDate: string;
  notes: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl: string;
  fileId: string;
  uploadedBy: string;
  source: 'pdf' | 'scan';
};

/* Derive a document's compliance status from its expiration date.
   Current: more than 30 days before expiration.
   Expiring Soon: 30 days or fewer before expiration.
   Expired: expiration date has passed.
   As-of date is hardcoded to today (UTC) so both client render and any flow
   reading the record agree on the same reference. */
const DAY_MS = 24 * 60 * 60 * 1000;

export function documentStatus(document: {
  expirationDate: string;
}): DocumentStatus {
  if (!document.expirationDate) return 'no-expiration';
  const end = new Date(`${document.expirationDate}T00:00:00Z`).getTime();
  if (Number.isNaN(end)) return 'no-expiration';
  const now = Date.now();
  const daysUntil = Math.ceil((end - now) / DAY_MS);
  if (daysUntil < 0) return 'expired';
  if (daysUntil <= 30) return 'expiring-soon';
  return 'current';
}

export function statusLabel(status: DocumentStatus): string {
  switch (status) {
    case 'current': return 'Current';
    case 'expiring-soon': return 'Expiring Soon';
    case 'expired': return 'Expired';
    default: return 'Current';
  }
}

export function daysUntilExpiration(expirationDate: string): number | null {
  if (!expirationDate) return null;
  const end = new Date(`${expirationDate}T00:00:00Z`).getTime();
  if (Number.isNaN(end)) return null;
  return Math.ceil((end - Date.now()) / DAY_MS);
}

let cache: GenesisNode[] | null = null;
let cacheAt = 0;

export function newRecordId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${PREFIX}${crypto.randomUUID()}`;
  }
  return `${PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function documentFromNode(node: GenesisNode): UscgCloudDocument | null {
  const data = getFieldValue(node, F.completeFormData);
  const savedRecordId = getFieldValue(node, F.recordId) ?? '';
  const isFileFormRecord = getFieldValue(node, 'Compliance Document') === 'true';

  if (isFileFormRecord) {
    const uploadedAt = getFieldValue(node, 'Compliance Uploaded At') || new Date().toISOString();
    return {
      nodeId: node.id,
      recordId: savedRecordId || `${PREFIX}${node.id}`,
      title: getFieldValue(node, F.text) || 'Untitled document',
      vessel: getFieldValue(node, F.vessel) || '',
      category: getFieldValue(node, 'Compliance Category') || '',
      issuingAuthority: getFieldValue(node, 'Issuing Authority') || '',
      uploadDate: uploadedAt.slice(0, 10),
      issueDate: getFieldValue(node, 'Issue Date') || '',
      expirationDate: getFieldValue(node, 'Expiration Date') || '',
      notes: getFieldValue(node, F.note) || '',
      fileUrl: getFieldValue(node, 'Compliance File URL') || '',
      fileId: '',
      fileName: getFieldValue(node, 'Compliance File Name') || '',
      fileType: 'application/pdf',
      fileSize: Number(getFieldValue(node, 'Compliance File Size') || 0),
      version: Number(getFieldValue(node, F.version) || 1),
      uploadedAt,
      uploadedBy: getFieldValue(node, 'Compliance Uploaded By') || 'Compliance',
      source: getFieldValue(node, 'Compliance Source') === 'scan' ? 'scan' : 'pdf',
      history: [{ action: 'uploaded', by: getFieldValue(node, 'Compliance Uploaded By') || 'Compliance', at: uploadedAt }],
    };
  }

  if (!savedRecordId.startsWith(PREFIX) || !data) return null;

  try {
    const saved = JSON.parse(data) as Partial<UscgCloudDocument>;
    return {
      nodeId: node.id,
      recordId: savedRecordId,
      title: saved.title || getFieldValue(node, F.text) || 'Untitled document',
      vessel: saved.vessel || getFieldValue(node, F.vessel) || '',
      category: saved.category || '',
      issuingAuthority: saved.issuingAuthority || '',
      uploadDate: saved.uploadDate || '',
      issueDate: saved.issueDate || '',
      expirationDate: saved.expirationDate || '',
      notes: saved.notes || '',
      fileUrl: saved.fileUrl || '',
      fileId: saved.fileId || '',
      fileName: saved.fileName || '',
      fileType: saved.fileType || '',
      fileSize: saved.fileSize || 0,
      version: Number(getFieldValue(node, F.version) || saved.version || 1),
      uploadedAt: saved.uploadedAt || saved.uploadDate || '',
      uploadedBy: saved.uploadedBy || '',
      source: saved.source || 'pdf',
      history: Array.isArray(saved.history) ? saved.history : [],
      deleted: !!saved.deleted,
    };
  } catch {
    return null;
  }
}

async function loadNodes(force = false): Promise<GenesisNode[]> {
  const cacheValid = cache && Date.now() - cacheAt < 5000;
  if (!force && cacheValid) return cache;
  const loaded = await getNodes(PROJECT_ID);
  cache = loaded;
  cacheAt = Date.now();
  return loaded;
}

export function clearUscgDocumentCache(): void {
  cache = null;
  cacheAt = 0;
}

export async function loadUscgDocuments(force = false): Promise<UscgCloudDocument[]> {
  const nodes = await loadNodes(force);
  return nodes
    .map(documentFromNode)
    .filter((document): document is UscgCloudDocument => document !== null && !document.deleted);
}

/* LOCKED: create only a reference-only record after the approved Media upload
   returns its permanent fileUrl. Never write bytes, Base64, blobs, or a local URL. */
export async function saveUscgDocument(input: SaveUscgDocumentInput): Promise<UscgCloudDocument> {
  assertLockedComplianceStorage(input.fileUrl);
  const now = new Date().toISOString();
  const id = newRecordId();
  const document: UscgCloudDocument = {
    nodeId: '',
    recordId: id,
    title: input.title,
    vessel: input.vessel,
    category: input.category,
    issuingAuthority: input.issuingAuthority || '',
    uploadDate: input.uploadDate,
    issueDate: input.issueDate || '',
    expirationDate: input.expirationDate,
    notes: input.notes,
    fileUrl: input.fileUrl,
    fileId: input.fileId,
    fileName: input.fileName,
    fileType: input.fileType,
    fileSize: input.fileSize,
    version: 1,
    uploadedAt: now,
    uploadedBy: input.uploadedBy,
    source: input.source,
    history: [{ action: 'uploaded', by: input.uploadedBy, at: now }],
  };
  const fields = {
    [F.text]: document.title,
    [F.note]: document.notes,
    [F.vessel]: document.vessel,
    [F.createdBy]: document.uploadedBy,
    [F.createdDate]: now,
    [F.lastEditedBy]: document.uploadedBy,
    [F.lastEditedDate]: now,
    [F.version]: '1',
    [F.recordId]: id,
    [F.completeFormData]: JSON.stringify(document),
  };

  await createNode(PROJECT_ID, fields);
  clearUscgDocumentCache();
  return { ...document, nodeId: '' };
}

/* Update an existing document's metadata (title, category, authority, dates,
   notes) and append an activity entry. Preserves the cloud file reference and
   never touches the stored bytes. */
export async function editUscgDocument(
  recordId: string,
  patch: Partial<Pick<SaveUscgDocumentInput, 'title' | 'category' | 'issuingAuthority' | 'issueDate' | 'expirationDate' | 'notes'>>,
  by: string,
): Promise<UscgCloudDocument | null> {
  const nodes = await loadNodes(true);
  const found = nodes.find((node) => getFieldValue(node, F.recordId) === recordId);
  if (!found) return null;
  const current = documentFromNode(found);
  if (!current) return null;
  const { updateNode } = await import('@/lib/genesis-data');
  const now = new Date().toISOString();
  const next = {
    ...current,
    title: patch.title ?? current.title,
    category: patch.category ?? current.category,
    issuingAuthority: patch.issuingAuthority ?? current.issuingAuthority,
    issueDate: patch.issueDate ?? current.issueDate,
    expirationDate: patch.expirationDate ?? current.expirationDate,
    notes: patch.notes ?? current.notes,
    version: current.version + 1,
    history: [...current.history, { action: 'edited' as const, by, at: now }],
  };
  await updateNode(PROJECT_ID, found.id, {
    [F.text]: next.title,
    [F.note]: next.notes,
    [F.lastEditedBy]: by,
    [F.lastEditedDate]: now,
    [F.version]: String(next.version),
    [F.completeFormData]: JSON.stringify(next),
  });
  clearUscgDocumentCache();
  return { ...next, nodeId: found.id };
}

/* Soft-delete: rather than removing the record entirely (which would destroy
   the permanent history and the cloud file association), mark it deleted and
   append a history entry. The document becomes hidden from active lists but
   its record and file remain preserved. */
export async function softDeleteUscgDocument(recordId: string, by: string): Promise<UscgCloudDocument | null> {
  const nodes = await loadNodes(true);
  const found = nodes.find((node) => getFieldValue(node, F.recordId) === recordId);
  if (!found) return null;
  const current = documentFromNode(found);
  if (!current) return null;
  const { updateNode } = await import('@/lib/genesis-data');
  const now = new Date().toISOString();
  const next = {
    ...current,
    deleted: true,
    deletedAt: now,
    deletedBy: by,
    version: current.version + 1,
    history: [...current.history, { action: 'deleted' as const, by, at: now }],
  };
  await updateNode(PROJECT_ID, found.id, {
    [F.lastEditedBy]: by,
    [F.lastEditedDate]: now,
    [F.version]: String(next.version),
    [F.completeFormData]: JSON.stringify(next),
  });
  clearUscgDocumentCache();
  return { ...next, nodeId: found.id };
}

/* Replace the underlying PDF bytes of a document (a new upload) while keeping
   the same record identity, metadata, and history. Returns the updated record
   with the new cloud file reference. */
/* LOCKED: retain the existing record and metadata; replace only with the
   permanent Media reference returned by the approved upload contract. */
export async function replaceUscgDocumentFile(
  recordId: string,
  input: { fileName: string; fileType: string; fileSize: number; fileUrl: string; fileId: string },
  by: string,
): Promise<UscgCloudDocument | null> {
  assertLockedComplianceStorage(input.fileUrl);
  const nodes = await loadNodes(true);
  const found = nodes.find((node) => getFieldValue(node, F.recordId) === recordId);
  if (!found) return null;
  const current = documentFromNode(found);
  if (!current) return null;
  const { updateNode } = await import('@/lib/genesis-data');
  const now = new Date().toISOString();
  const next = {
    ...current,
    fileName: input.fileName,
    fileType: input.fileType,
    fileSize: input.fileSize,
    fileUrl: input.fileUrl,
    fileId: input.fileId,
    version: current.version + 1,
    history: [...current.history, { action: 'replaced' as const, by, at: now, detail: input.fileName }],
  };
  await updateNode(PROJECT_ID, found.id, {
    [F.lastEditedBy]: by,
    [F.lastEditedDate]: now,
    [F.version]: String(next.version),
    [F.completeFormData]: JSON.stringify(next),
  });
  clearUscgDocumentCache();
  return { ...next, nodeId: found.id };
}
