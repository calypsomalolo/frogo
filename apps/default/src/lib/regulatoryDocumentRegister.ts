import { createNode, getNodes, updateNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { uploadManifestFileLive } from '@/lib/regulatoryUpload';

/*
 * Regulatory documents (commercial permits, liquor licences, insurance,
 * business licences) live in the SAME workspace project the Compliance
 * Library already uses. Each record is a JSON payload under its own
 * `regulatory:` record id, stamped with a "Regulatory" source marker, so these
 * rows never collide with compliance, log or incident records and the
 * Compliance Library itself is untouched.
 */

const STORAGE = Object.freeze({
  provider: 'Taskade Media',
  projectId: 'TjPzMUKZ83vUSiVf',
} as const);

const PROJECT_ID = STORAGE.projectId;
const PREFIX = 'regulatory:';
const SOURCE_MARK = 'Regulatory';

export const REGULATORY_VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export const COMPANY_WIDE = 'Company';
export type RegulatoryVessel = (typeof REGULATORY_VESSELS)[number];

export type RegulatoryGroupId =
  | 'commercial-permits'
  | 'liquor-licenses'
  | 'insurance'
  | 'business-licenses';

export interface RegulatoryGroup {
  id: RegulatoryGroupId;
  label: string;
  short: string;
  detail: string;
  /** Stored value used to group records; also shown on the record. */
  plan: string;
  kinds: string[];
}

export const REGULATORY_GROUPS: RegulatoryGroup[] = [
  {
    id: 'commercial-permits',
    label: 'Commercial Permits',
    short: 'Permits',
    detail: 'Vessel, harbor, DLNR and commercial-use permits',
    plan: 'Commercial permits',
    kinds: [
      'Commercial vessel permit',
      'Harbor operating permit',
      'DLNR permit',
      'Commercial use permit',
    ],
  },
  {
    id: 'liquor-licenses',
    label: 'Liquor Licenses',
    short: 'Liquor',
    detail: 'Vessel liquor licenses, permits and renewals',
    plan: 'Liquor licenses',
    kinds: [
      'Vessel liquor license',
      'Liquor permit documentation',
      'License renewal',
      'Regulatory document',
    ],
  },
  {
    id: 'insurance',
    label: 'Insurance Documents',
    short: 'Insurance',
    detail: 'Vessel insurance, certificates and liability policies',
    plan: 'Insurance documents',
    kinds: [
      'Vessel insurance policy',
      'Certificate of insurance',
      'Commercial liability policy',
    ],
  },
  {
    id: 'business-licenses',
    label: 'Business Licenses & Certificates',
    short: 'Business',
    detail: 'Business licenses, operating certificates, records',
    plan: 'Business licenses and certificates',
    kinds: [
      'Business license',
      'Operating certificate',
      'Other regulatory document',
    ],
  },
];

export const REGULATORY_GROUP_IDS = REGULATORY_GROUPS.map((group) => group.id);
export const isRegulatoryGroup = (value: string | null | undefined): value is RegulatoryGroupId =>
  !!value && (REGULATORY_GROUP_IDS as string[]).includes(value);
export const regulatoryGroup = (id: RegulatoryGroupId): RegulatoryGroup =>
  REGULATORY_GROUPS.find((group) => group.id === id) ?? REGULATORY_GROUPS[0];

export const REGULATORY_AUTHORITIES = [
  'State of Hawaii',
  'Department of Land and Natural Resources (DLNR)',
  'Division of Boating and Ocean Recreation (DOBOR)',
  'Hawaii Department of Health',
  'Hawaii Department of Taxation',
  'County Liquor Commission',
  'US Coast Guard',
  'Insurance Carrier',
  'Underwriter',
];

export type RegulatoryExpiryState = 'current' | 'expiring' | 'expired' | 'none';

export interface RegulatoryDocument {
  nodeId: string;
  id: string;
  groupId: RegulatoryGroupId;
  plan: string;
  kind: string;
  title: string;
  issuingAuthority: string;
  /** Vessel name, or COMPANY_WIDE. */
  scope: string;
  issueDate: string;
  expirationDate: string;
  renewalDate: string;
  licenseNumber: string;
  notes: string;
  fileName: string;
  fileType: string;
  fileSize: number;
  fileUrl: string;
  uploadedAt: string;
  uploadedBy: string;
  updatedAt: string;
  removed?: boolean;
}

export interface RegulatoryDocumentInput {
  groupId: RegulatoryGroupId;
  kind: string;
  title: string;
  issuingAuthority: string;
  scope: string;
  issueDate: string;
  expirationDate: string;
  renewalDate: string;
  licenseNumber: string;
  notes: string;
  file: File;
}

const EXPIRING_WINDOW_DAYS = 60;
const DAY_MS = 24 * 60 * 60 * 1000;

export function regulatoryExpiry(doc: { expirationDate: string }): { state: RegulatoryExpiryState; days: number | null } {
  if (!doc.expirationDate) return { state: 'none', days: null };
  const end = new Date(`${doc.expirationDate}T00:00:00Z`).getTime();
  if (Number.isNaN(end)) return { state: 'none', days: null };
  const days = Math.ceil((end - Date.now()) / DAY_MS);
  if (days < 0) return { state: 'expired', days };
  if (days <= EXPIRING_WINDOW_DAYS) return { state: 'expiring', days };
  return { state: 'current', days };
}

export const EXPIRY_COPY: Record<RegulatoryExpiryState, { label: string; dot: string; fill: string; text: string }> = {
  current: { label: 'Current', dot: '#2E7D4F', fill: '#E8F4EC', text: '#1F5F3B' },
  expiring: { label: 'Expiring soon', dot: '#DE7C10', fill: '#FDF0DE', text: '#8A4E06' },
  expired: { label: 'Expired', dot: '#C4392B', fill: '#FBEAE7', text: '#8A2B20' },
  none: { label: 'No expiration', dot: '#7A8794', fill: '#EEF1F5', text: '#41505E' },
};

/* Records written before this module existed may hold the issue/expiry dates as
   empty strings; everything is normalised so the UI never has to guard. */
const text = (value: unknown) => (typeof value === 'string' ? value : '');

function fromNode(node: GenesisNode): RegulatoryDocument | null {
  if (getFieldValue(node, 'Compliance Source') !== SOURCE_MARK) return null;
  const raw = getFieldValue(node, 'Complete HTML Form Data');
  if (!raw) return null;
  try {
    const saved = JSON.parse(raw) as Partial<RegulatoryDocument>;
    if (!saved || !saved.id || !saved.groupId || !isRegulatoryGroup(saved.groupId)) return null;
    if (saved.removed) return null;
    return {
      nodeId: node.id,
      id: saved.id,
      groupId: saved.groupId,
      plan: text(saved.plan) || regulatoryGroup(saved.groupId).plan,
      kind: text(saved.kind),
      title: text(saved.title) || getFieldValue(node, '/text') || 'Untitled document',
      issuingAuthority: text(saved.issuingAuthority),
      scope: text(saved.scope) || COMPANY_WIDE,
      issueDate: text(saved.issueDate),
      expirationDate: text(saved.expirationDate),
      renewalDate: text(saved.renewalDate),
      licenseNumber: text(saved.licenseNumber),
      notes: text(saved.notes),
      fileName: text(saved.fileName),
      fileType: text(saved.fileType) || 'application/pdf',
      fileSize: Number(saved.fileSize) || 0,
      fileUrl: text(saved.fileUrl),
      uploadedAt: text(saved.uploadedAt),
      uploadedBy: text(saved.uploadedBy),
      updatedAt: text(saved.updatedAt),
    };
  } catch {
    return null;
  }
}

function fieldsFor(doc: RegulatoryDocument, now: string) {
  return {
    '/text': doc.title,
    '/attributes/note': doc.notes,
    Vessel: doc.scope === COMPANY_WIDE ? '' : doc.scope,
    'Created By': doc.uploadedBy,
    'Created Date': doc.uploadedAt,
    'Last Edited By': doc.uploadedBy,
    'Last Edited Date': now,
    Version: '1',
    'Record ID': doc.id,
    'Complete HTML Form Data': JSON.stringify(doc),
    'Compliance Source': SOURCE_MARK,
    'Compliance Category': doc.plan,
    'Issuing Authority': doc.issuingAuthority,
    'Issue Date': doc.issueDate,
    'Expiration Date': doc.expirationDate,
    'Compliance File URL': doc.fileUrl,
    'Compliance File Name': doc.fileName,
  };
}

function newId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${PREFIX}${crypto.randomUUID()}`;
  }
  return `${PREFIX}${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

/** Two documents of the same kind, for the same vessel, with the same name are the same record. */
export function isDuplicate(
  docs: RegulatoryDocument[],
  candidate: { groupId: RegulatoryGroupId; kind: string; title: string; scope: string },
  ignoreId?: string,
): RegulatoryDocument | undefined {
  const key = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
  return docs.find((doc) =>
    doc.id !== ignoreId
    && doc.groupId === candidate.groupId
    && key(doc.kind) === key(candidate.kind)
    && key(doc.title) === key(candidate.title)
    && key(doc.scope) === key(candidate.scope));
}

export async function loadRegulatoryDocuments(): Promise<RegulatoryDocument[]> {
  const nodes = await getNodes(PROJECT_ID);
  return nodes
    .map(fromNode)
    .filter((doc): doc is RegulatoryDocument => doc !== null)
    .sort((a, b) => (b.issueDate || b.uploadedAt).localeCompare(a.issueDate || a.uploadedAt));
}

/** Uploads the file to Frogo Media, then writes one reference-only record. */
export async function createRegulatoryDocument(
  input: RegulatoryDocumentInput,
  uploadedBy: string,
): Promise<RegulatoryDocument> {
  const upload = await uploadManifestFileLive(input.file);
  if (!upload.fileUrl.startsWith('https://files.taskade.com/')) {
    throw new Error('Frogo Media did not return a permanent file reference. The document was not saved.');
  }
  const now = new Date().toISOString();
  const doc: RegulatoryDocument = {
    nodeId: '',
    id: newId(),
    groupId: input.groupId,
    plan: regulatoryGroup(input.groupId).plan,
    kind: input.kind,
    title: input.title.trim(),
    issuingAuthority: input.issuingAuthority.trim(),
    scope: input.scope,
    issueDate: input.issueDate,
    expirationDate: input.expirationDate,
    renewalDate: input.renewalDate,
    licenseNumber: input.licenseNumber.trim(),
    notes: input.notes.trim(),
    fileName: upload.fileName,
    fileType: input.file.type || 'application/pdf',
    fileSize: upload.fileSize,
    fileUrl: upload.fileUrl,
    uploadedAt: now,
    uploadedBy,
    updatedAt: now,
  };
  const written = await createNode(PROJECT_ID, fieldsFor(doc, now));
  if (written.ignoredKeys && written.ignoredKeys.length > 0) {
    throw new Error(`The file uploaded, but these details could not be saved: ${written.ignoredKeys.join(', ')}.`);
  }
  return { ...doc, nodeId: written.id || '' };
}

/** Updates the fields the manager changed and keeps the stored file in place. */
export async function updateRegulatoryDocument(
  doc: RegulatoryDocument,
  patch: Partial<Pick<RegulatoryDocument, 'kind' | 'title' | 'issuingAuthority' | 'scope' | 'issueDate' | 'expirationDate' | 'renewalDate' | 'licenseNumber' | 'notes'>>,
  by: string,
): Promise<RegulatoryDocument> {
  const now = new Date().toISOString();
  const next: RegulatoryDocument = { ...doc, ...patch, uploadedBy: by || doc.uploadedBy, updatedAt: now };
  await updateNode(PROJECT_ID, doc.nodeId, fieldsFor(next, now));
  return next;
}

/** Swaps the stored file reference on the SAME record, keeping its history and dates. */
export async function replaceRegulatoryDocumentFile(
  doc: RegulatoryDocument,
  file: File,
): Promise<RegulatoryDocument> {
  const upload = await uploadManifestFileLive(file);
  if (!upload.fileUrl.startsWith('https://files.taskade.com/')) {
    throw new Error('Frogo Media did not return a permanent file reference. The document was not replaced.');
  }
  const now = new Date().toISOString();
  const next: RegulatoryDocument = {
    ...doc,
    fileName: upload.fileName,
    fileType: file.type || doc.fileType,
    fileSize: upload.fileSize,
    fileUrl: upload.fileUrl,
    updatedAt: now,
  };
  await updateNode(PROJECT_ID, doc.nodeId, fieldsFor(next, now));
  return next;
}

/**
 * Removes a record from the library. Nothing is erased: the record is stamped
 * as removed and the stored file stays in Frogo Media.
 */
export async function removeRegulatoryDocument(doc: RegulatoryDocument, by: string): Promise<void> {
  const now = new Date().toISOString();
  const next: RegulatoryDocument = {
    ...doc,
    updatedAt: now,
    uploadedBy: by || doc.uploadedBy,
    removed: true,
  };
  await updateNode(PROJECT_ID, doc.nodeId, fieldsFor(next, now));
}

/** Downloads the stored file to the device under its real name. */
export function downloadRegulatoryDocument(doc: RegulatoryDocument): Promise<void> {
  if (!doc.fileUrl) return Promise.reject(new Error('This record has no file attached yet.'));
  return fetch(doc.fileUrl)
    .then((response) => {
      if (!response.ok) throw new Error('The file could not be read from Frogo Media.');
      return response.blob();
    })
    .then((blob) => {
      const objectUrl = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = objectUrl;
      link.download = doc.fileName || `${doc.title}`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 4000);
    });
}
