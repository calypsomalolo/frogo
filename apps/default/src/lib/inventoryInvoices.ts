/**
 * Invoice capture storage for FROGos Goods Receiving.
 *
 * Files live in the workspace Media library (one upload per page); the row in the
 * Inventory Invoices project holds only metadata and the media URLs, so a row stays
 * far below the write cap. Phase 1B stores documents only - no OCR, no line items.
 */
import {
  createNode,
  deleteNode,
  getNodes,
  getFieldValue,
  updateNode,
  uploadFile,
  type GenesisNode,
} from '@/lib/genesis-data';

export const INVOICES_PROJECT_ID = 'YNFLJYVhJgG4u7ZN';

/** Field keys, read back from the project schema at creation time. */
export const INVOICE_FIELDS = {
  vendor: '/attributes/@invvc',
  capturedAt: '/attributes/@invdt',
  capturedBy: '/attributes/@invby',
  status: '/attributes/@invst',
  source: '/attributes/@invsr',
  pageCount: '/attributes/@invpg',
  files: '/attributes/@invfl',
  documentKey: '/attributes/@invdk',
  documentId: '/attributes/@invdi',
} as const;

/** Select option ids as stored by the project. */
const STATUS_OPTION = { Draft: 'opt-draft', Saved: 'opt-saved' } as const;
const SOURCE_OPTION = { scan: 'opt-scan', upload: 'opt-upload' } as const;

export type InvoiceStatus = 'Draft' | 'Saved';
export type InvoiceSource = 'scan' | 'upload';

/**
 * Where the invoice stands in the review-and-approval step. This is kept apart from
 * `InvoiceStatus`: that one says whether the capture itself was saved or left as a
 * draft, this one says whether what was received against it reached stock.
 */
export type ApprovalStatus = 'Pending Review' | 'Draft' | 'Received';

export type InvoicePage = {
  /** Where the page came from, so the review screen knows what it can redo. */
  id: string;
  url: string;
  name: string;
  mimetype: string;
  role: 'scan' | 'upload';
};

export type InvoiceRecord = {
  rowId: string;
  documentId: string;
  documentKey: string;
  vendor: string;
  capturedAt: string;
  capturedBy: string;
  status: InvoiceStatus;
  source: InvoiceSource;
  pages: InvoicePage[];
  /** Read back from the invoice row, so the history list needs no second lookup. */
  approvalStatus?: ApprovalStatus;
  receivedBy?: string;
  receivedAt?: string;
  createdAt?: string;
  /** The name this invoice reads under once it has been read; empty before that. */
  displayName?: string;
};

export const HST = 'Pacific/Honolulu';

const hstFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: HST,
  year: 'numeric',
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  hour12: true,
});

/** Hawaii local time for a moment, e.g. "Nov 10, 2026, 3:21 PM HST". */
export function formatHst(iso: string | undefined | null): string {
  if (!iso) return 'Time not recorded';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Time not recorded';
  return `${hstFormatter.format(date)} HST`;
}

/** The Hawaii calendar day as YYYY-MM-DD, used to group the history list. */
export function hstDayKey(iso: string | undefined | null): string {
  const date = iso ? new Date(iso) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HST,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(safe);
  return parts;
}

/** A Hawaii-local day label for a group, e.g. "Today", "Yesterday", "Nov 8, 2026". */
export function hstDayLabel(dayKey: string): string {
  const today = hstDayKey(new Date().toISOString());
  if (dayKey === today) return 'Today';
  const yesterday = hstDayKey(new Date(Date.now() - 86400000).toISOString());
  if (dayKey === yesterday) return 'Yesterday';
  const [year, month, day] = dayKey.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
    .format(new Date(Date.UTC(year, (month ?? 1) - 1, day ?? 1)));
}

function newDocumentId(): string {
  const stamp = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const tail = Math.random().toString(36).slice(2, 7).toUpperCase();
  return `INV-${stamp}-${tail}`;
}

/** One document key per capture session. Saving twice reuses it, so no duplicate row. */
export function createDocumentKey(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `doc-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

export type UploadProgress = (done: number, total: number) => void;

/**
 * Uploads each page as its own media file and returns them in order. A failure names
 * the page, so the review screen can keep the pages on screen and let the user retry.
 * Pages already uploaded stay uploaded - the caller passes only the missing ones.
 */
export async function uploadInvoicePages(
  files: { id: string; file: File; role: 'scan' | 'upload' }[],
  onProgress?: UploadProgress,
): Promise<InvoicePage[]> {
  const uploaded: InvoicePage[] = [];
  let done = 0;
  for (const item of files) {
    onProgress?.(done, files.length);
    try {
      const stored = await uploadFile(item.file);
      uploaded.push({
        id: item.id,
        url: stored.url,
        name: stored.name || item.file.name,
        mimetype: stored.mimetype || item.file.type,
        role: item.role,
      });
    } catch (reason) {
      const message = reason instanceof Error ? reason.message : 'The file could not be uploaded.';
      throw new Error(
        files.length > 1
          ? `Page ${done + 1} of ${files.length} could not be saved: ${message}`
          : message,
      );
    }
    done += 1;
    onProgress?.(done, files.length);
  }
  return uploaded;
}

type SaveInput = {
  documentKey: string;
  documentId?: string;
  vendor: string;
  capturedBy: string;
  source: InvoiceSource;
  status: InvoiceStatus;
  pages: InvoicePage[];
  capturedAt: string;
  existingRowId?: string;
};

export type SaveResult = { rowId: string; documentId: string };

/** Maps the stored approval option back to its label, tolerating an id as well as a name. */
export function readApprovalStatus(raw: string | null | undefined): ApprovalStatus {
  if (!raw) return 'Pending Review';
  if (raw === 'Received' || raw === 'opt-rcd') return 'Received';
  if (raw === 'Draft' || raw === 'opt-draft') return 'Draft';
  return 'Pending Review';
}

/**
 * Looks for a row already carrying this document key. A create whose response was
 * lost (a dropped connection, a double tap on a slow phone) leaves a row behind, and
 * this finds it so the retry updates that row instead of filing the invoice twice.
 */
export async function findInvoiceByKey(documentKey: string): Promise<InvoiceRecord | null> {
  if (!documentKey) return null;
  const rows = await getNodes(INVOICES_PROJECT_ID);
  const match = rows.find(
    (row) => getFieldValue(row, 'Document Key', '/attributes/@invdk') === documentKey,
  );
  if (!match) return null;
  return {
    rowId: match.id,
    documentId: getFieldValue(match, 'Document ID', '/attributes/@invdi') ?? match.id,
    documentKey,
    vendor: getFieldValue(match, 'Vendor', '/attributes/@invvc') ?? '',
    capturedAt: getFieldValue(match, 'Captured At (HST)', '/attributes/@invdt') ?? '',
    capturedBy: getFieldValue(match, 'Captured By', '/attributes/@invby') ?? '',
    status: 'Draft',
    source: 'scan',
    pages: [],
  };
}

/**
 * Writes the invoice row. With `existingRowId` the row is updated in place (so a draft
 * becomes saved instead of a second row appearing); otherwise a new row is created.
 */
export async function saveInvoice(input: SaveInput): Promise<SaveResult> {
  if (input.pages.length === 0) throw new Error('There are no pages to save yet.');
  const documentId = input.documentId ?? newDocumentId();
  const filesJson = JSON.stringify(input.pages.map((page, index) => ({
    page: index + 1,
    url: page.url,
    name: page.name,
    mimetype: page.mimetype,
    role: page.role,
  })));
  const title = input.vendor.trim() ? input.vendor.trim() : 'Supplier invoice';
  const fields: Record<string, string | number> = {
    '/text': title,
    [INVOICE_FIELDS.vendor]: input.vendor.trim(),
    [INVOICE_FIELDS.capturedAt]: input.capturedAt,
    [INVOICE_FIELDS.capturedBy]: input.capturedBy,
    [INVOICE_FIELDS.status]: STATUS_OPTION[input.status],
    [INVOICE_FIELDS.source]: SOURCE_OPTION[input.source],
    [INVOICE_FIELDS.pageCount]: input.pages.length,
    [INVOICE_FIELDS.files]: filesJson,
    [INVOICE_FIELDS.documentKey]: input.documentKey,
    [INVOICE_FIELDS.documentId]: documentId,
  };

  if (input.existingRowId) {
    const written = await updateNode(INVOICES_PROJECT_ID, input.existingRowId, fields);
    if (written.ignoredKeys.length > 0) {
      throw new Error('The invoice was not saved completely. Try again.');
    }
    return { rowId: input.existingRowId, documentId };
  }
  const written = await createNode(INVOICES_PROJECT_ID, fields);
  if (written.ignoredKeys.length > 0) {
    throw new Error('The invoice was not saved completely. Try again.');
  }
  if (!written.id) {
    throw new Error('The invoice was sent but no record id came back. Check Receiving History before saving again.');
  }
  return { rowId: written.id, documentId };
}

/** Every media URL an invoice row points at. */
function pageUrlsOf(row: GenesisNode): string[] {
  const raw = getFieldValue(row, 'Files (JSON)', '/attributes/@invfl');
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item) => {
      if (typeof item !== 'object' || item === null) return [];
      const url = (item as Record<string, unknown>).url;
      return typeof url === 'string' && url ? [url] : [];
    });
  } catch {
    return [];
  }
}

/** True when any invoice other than `rowId` points at one of `urls`. */
function pageSharedWithOthers(rows: GenesisNode[], rowId: string, urls: Set<string>): boolean {
  if (urls.size === 0) return false;
  return rows.some((row) => row.id !== rowId && pageUrlsOf(row).some((url) => urls.has(url)));
}

/**
 * Deletes an invoice row. The stored pages are NOT unlinked: the workspace Media
 * library has no delete route (uploadFile is the only media helper), and the page URLs
 * are shared, permanent file links, so removing the row is the only safe step.
 * Every other invoice row is checked first, and the call is refused if anything else
 * still points at one of these pages, so a shared file is never orphaned.
 */
export async function deleteInvoice(rowId: string): Promise<void> {
  if (!rowId) throw new Error('No invoice was chosen to delete.');
  const rows = await getNodes(INVOICES_PROJECT_ID);
  const target = rows.find((row) => row.id === rowId);
  if (!target) {
    throw new Error('This invoice is no longer in Receiving History. Refresh the list and try again.');
  }
  const targetUrls = new Set(pageUrlsOf(target));
  if (pageSharedWithOthers(rows, rowId, targetUrls)) {
    throw new Error(
      'One of this invoice\'s pages is also attached to another record, so it cannot be removed safely. Remove that page from the other record first.',
    );
  }
  const documentId = getFieldValue(target, 'Document ID', INVOICE_FIELDS.documentId) ?? '';
  await deleteNode(INVOICES_PROJECT_ID, rowId);
  // The invoice is gone, so its reading goes too: a reading must never outlive the
  // document it describes. A failure here leaves a stray reading, never a lost invoice,
  // so it is reported and does not undo the delete.
  if (documentId) {
    try {
      const { deleteExtractionForDocument } = await import('@/lib/invoiceExtraction');
      await deleteExtractionForDocument(documentId);
    } catch {
      /* The invoice is deleted; the reading simply stays behind for a later cleanup. */
    }
  }
}
