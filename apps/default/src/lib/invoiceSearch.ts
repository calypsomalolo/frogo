/**
 * Finding invoices in Receiving History, and keeping what they are findable by.
 *
 * The search reads the invoice records themselves: the invoice number, supplier and
 * invoice date are stored on the invoice row beside the scan, so a search sees every
 * saved invoice, not only the ones that happen to be on screen. Matching is plain
 * case-insensitive text, never a pattern built from what was typed.
 *
 * Nothing here invents a value. A row read before these fields existed carries blanks
 * until it is read again, and a field the reader could not find stays empty and is
 * marked for review instead of being filled with a guess.
 */
import { getFieldValue, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { INVOICE_FIELDS, INVOICES_PROJECT_ID, hstDayKey } from '@/lib/inventoryInvoices';
import {
  FILENAME_FIELD,
  REVIEW_CONFIRMED,
  REVIEW_FIELD,
  REVIEW_NEEDED,
} from '@/lib/invoiceNaming';
import { fold, normaliseInvoiceDate, uploadStamp } from '@/lib/invoiceKeys';

/** Search fields written on the invoice row, beside the scan they describe. */
export const SEARCH_FIELDS = {
  invoiceNumber: '/attributes/@invno',
  invoiceNumberKey: '/attributes/@invnx',
  supplierKey: '/attributes/@invvcx',
  invoiceDate: '/attributes/@invidx',
  ocrStatus: '/attributes/@invioc',
} as const;

/** Options of the OCR Status select. A select stores an option id, never a label. */
export const OCR_STATUS = {
  notRead: 'opt-ocrn',
  read: 'opt-ocrr',
  needsReview: 'opt-ocrv',
  failed: 'opt-ocrf',
} as const;

export type OcrStatus = 'Not Read' | 'Read' | 'Needs Review' | 'Read Failed';

export function readOcrStatus(raw: string | null | undefined): OcrStatus {
  if (raw === OCR_STATUS.read || raw === 'Read') return 'Read';
  if (raw === OCR_STATUS.needsReview || raw === 'Needs Review') return 'Needs Review';
  if (raw === OCR_STATUS.failed || raw === 'Read Failed') return 'Read Failed';
  return 'Not Read';
}

/** What the crew typed into the search bar. Every field is optional. */
export type InvoiceFilters = {
  invoiceNumber: string;
  supplier: string;
  dateFrom: string;
  dateTo: string;
};

export const EMPTY_FILTERS: InvoiceFilters = {
  invoiceNumber: '',
  supplier: '',
  dateFrom: '',
  dateTo: '',
};

export { fold };

/** True when any filter is filled, so the screen knows to show a result count. */
export function hasFilters(filters: InvoiceFilters): boolean {
  return Boolean(
    filters.invoiceNumber.trim() || filters.supplier.trim() || filters.dateFrom || filters.dateTo,
  );
}

/** One invoice, as far as searching cares. */
export type SearchableInvoice = {
  rowId: string;
  invoiceNumber: string;
  supplier: string;
  /** Who filed the invoice, so a supplier search can find it by the vendor the crew typed. */
  uploader: string;
  /** A printed date normalized to YYYY-MM-DD, or '' when none was read. */
  invoiceDate: string;
  ocrStatus: OcrStatus;
  /** The Hawaii day the invoice was captured, used only to sort and to group. */
  captureDay: string;
};

/**
 * The invoice number an invoice is searched and named by: the number printed on the
 * paper, or, when none was printed, the upload stamp. The stamp is never presented as a
 * printed number: the row keeps the empty `Invoice Number` field and flags the gap.
 */
export function searchNumberFor(number: string, capturedAt: string): string {
  const printed = (number || '').trim();
  return printed || uploadStamp(capturedAt);
}

/**
 * Reads the searchable particulars off an invoice row.
 *
 * The supplier falls back to the Vendor the crew typed (the row title before a reading
 * exists). The date is only the printed date: a capture day is never presented as an
 * invoice date.
 */
export function searchableFromRow(node: GenesisNode): SearchableInvoice {
  const vendor = getFieldValue(node, 'Vendor', INVOICE_FIELDS.vendor) ?? '';
  const indexedSupplier = getFieldValue(node, 'Supplier Key', SEARCH_FIELDS.supplierKey) ?? '';
  const supplier = indexedSupplier || vendor;
  const printedDate = normaliseInvoiceDate(
    getFieldValue(node, 'Invoice Date', SEARCH_FIELDS.invoiceDate) ?? '',
  );
  const number =
    getFieldValue(node, 'Invoice Number', SEARCH_FIELDS.invoiceNumber) ??
    searchNumberFromKey(node);
  return {
    rowId: node.id,
    invoiceNumber: number,
    supplier,
    uploader: getFieldValue(node, 'Captured By', INVOICE_FIELDS.capturedBy) ?? '',
    invoiceDate: printedDate,
    ocrStatus: readOcrStatus(getFieldValue(node, 'OCR Status', SEARCH_FIELDS.ocrStatus)),
    captureDay: hstDayKey(
      getFieldValue(node, 'Captured At (HST)', INVOICE_FIELDS.capturedAt) ?? node.createdAt,
    ),
  };
}

/** A row indexed before the display field existed still knows its number from the key. */
function searchNumberFromKey(node: GenesisNode): string {
  const folded = getFieldValue(node, 'Invoice Number Key', SEARCH_FIELDS.invoiceNumberKey) ?? '';
  return folded ? folded.toUpperCase() : '';
}

/**
 * True when one invoice matches every filled filter. Blank filters never exclude a row,
 * so the fields narrow the list together instead of replacing each other.
 */
export function matchesFilters(invoice: SearchableInvoice, filters: InvoiceFilters): boolean {
  /* A number search also looks at the record's own id, so a bare `INV1234` typed from the
     viewer, or a row the reader never got a number for, is still found by the id the crew
     can read on screen. */
  const number = fold(filters.invoiceNumber);
  if (
    number &&
    !fold(invoice.invoiceNumber).includes(number) &&
    !fold(invoice.rowId).includes(number)
  ) {
    return false;
  }

  /* A supplier search also looks at who filed the invoice, so a row the reader has not
     named yet is still found by the name the crew typed when they filed it. */
  const supplier = fold(filters.supplier);
  if (supplier && !fold(invoice.supplier).includes(supplier) && !fold(invoice.uploader).includes(supplier)) {
    return false;
  }

  // A date range compares the printed date only. An invoice whose date was never read
  // cannot answer a date question, so it is left out rather than assumed.
  if (filters.dateFrom || filters.dateTo) {
    if (!invoice.invoiceDate) return false;
    if (filters.dateFrom && invoice.invoiceDate < filters.dateFrom) return false;
    if (filters.dateTo && invoice.invoiceDate > filters.dateTo) return false;
  }
  return true;
}

/** The values the OCR search fields take for one reading. */
export function searchFieldsFor(reading: {
  vendor: string;
  invoiceNumber: string;
  invoiceDate: string;
  capturedAt: string;
}): Record<string, string> {
  const vendor = reading.vendor.trim();
  const number = reading.invoiceNumber.trim();
  const date = normaliseInvoiceDate(reading.invoiceDate);
  const stored = searchNumberFor(number, reading.capturedAt);
  return {
    [SEARCH_FIELDS.invoiceNumber]: stored,
    [SEARCH_FIELDS.invoiceNumberKey]: fold(stored),
    [SEARCH_FIELDS.supplierKey]: vendor,
    [SEARCH_FIELDS.invoiceDate]: date,
    [SEARCH_FIELDS.ocrStatus]: vendor && date && number ? OCR_STATUS.read : OCR_STATUS.needsReview,
  };
}

/**
 * Writes what an invoice is found by onto its own row, and nothing else. The scan, its
 * links, its Document ID and every crew detail stay where they are, so indexing an old
 * invoice relabels and indexes it instead of filing a second copy.
 */
export async function saveInvoiceIndex(
  rowId: string,
  reading: { vendor: string; invoiceNumber: string; invoiceDate: string; capturedAt: string },
): Promise<void> {
  if (!rowId) return;
  const written = await updateNode(INVOICES_PROJECT_ID, rowId, searchFieldsFor(reading));
  if (written.ignoredKeys.length > 0) {
    throw new Error('The invoice could not be indexed for search. The invoice itself is unchanged.');
  }
}

export type BackfillReading = {
  vendor: string;
  invoiceNumber: string;
  invoiceDate: string;
  /** The name this invoice should read under, when the reader could build one. */
  fileName?: string;
  review?: boolean;
};

export type BackfillResult = {
  /** Invoices that were read and indexed on this pass. */
  indexed: number;
  /** Invoices still waiting for a first read, left for a later pass. */
  remaining: number;
  /** Invoices whose file could not be used, named so nothing looks done. */
  problems: string[];
};

/**
 * Rows that still need a read: never read, plus the ones an earlier attempt could not
 * read. A failure is retried on a later visit rather than on every visit, so a scan that
 * genuinely cannot be read does not burn a read on every open.
 */
function pendingForRead(
  rows: GenesisNode[],
  withFilesOnly: boolean,
): { batch: GenesisNode[]; pending: number; retries: number } {
  let retries = 0;
  const notDone = rows.filter((row) => {
    const status = readOcrStatus(getFieldValue(row, 'OCR Status', SEARCH_FIELDS.ocrStatus));
    if (status !== 'Not Read' && status !== 'Read Failed') return false;
    if (withFilesOnly && !getFieldValue(row, 'Files (JSON)', INVOICE_FIELDS.files)) return false;
    if (status === 'Read Failed') retries += 1;
    return true;
  });
  return { batch: notDone, pending: notDone.length, retries };
}

/**
 * Reads older invoices that have no search fields yet and writes the particulars onto
 * the same row. A row is picked while it is never read, or after a read that failed, so a
 * revisit never re-reads an invoice that was read, and a failure is not retried on every
 * visit. When a reading was already saved for the invoice, it is indexed from that
 * reading instead of the scan, so a crew correction is never overwritten by the reader.
 */
export async function backfillInvoiceSearch(options: {
  limit?: number;
  readOne: (row: GenesisNode) => Promise<BackfillReading | null>;
  isStopped: () => boolean;
  /** Rows to work through, from the screen's own live list. */
  rows?: GenesisNode[];
  /**
   * A row the crew has since corrected. Its own particulars are re-indexed from the saved
   * reading, never re-read from the scan, so a hand fix is never overwritten by the reader.
   */
  reindexOne?: (row: GenesisNode) => Promise<BackfillReading | null>;
}): Promise<BackfillResult> {
  const { getNodes } = await import('@/lib/genesis-data');
  const limit = options.limit ?? 3;
  const rows = options.rows ?? (await getNodes(INVOICES_PROJECT_ID));
  const { batch, pending, retries } = pendingForRead(rows, true);
  const problems: string[] = [];
  let indexed = 0;
  let attempted = 0;
  for (const row of batch.slice(0, limit)) {
    if (options.isStopped()) break;
    attempted += 1;
    const label = getFieldValue(row, 'Document ID', INVOICE_FIELDS.documentId) || row.id;
    try {
      /* A saved reading is the crew's own record of this invoice, so it is indexed as it
         stands; the scan is only read again when no reading was ever saved. A lookup that
         fails is not the same as no reading: it is left for a later pass, because reading
         the scan again could overwrite a correction the crew already made. */
      let recorded: BackfillReading | null = null;
      if (options.reindexOne) {
        try {
          recorded = await options.reindexOne(row);
        } catch {
          problems.push(label);
          continue;
        }
      }
      if (recorded) {
        const savedAt =
          getFieldValue(row, 'Captured At (HST)', INVOICE_FIELDS.capturedAt) ?? row.createdAt ?? '';
        const savedFields: Record<string, string> = searchFieldsFor({ ...recorded, capturedAt: savedAt });
        if (recorded.fileName) savedFields[FILENAME_FIELD] = recorded.fileName;
        if (recorded.review !== undefined) {
          savedFields[REVIEW_FIELD] = recorded.review ? REVIEW_NEEDED : REVIEW_CONFIRMED;
        }
        await updateNode(INVOICES_PROJECT_ID, row.id, savedFields);
        indexed += 1;
        continue;
      }
      const reading = await options.readOne(row);
      if (!reading) {
        // The file could not be read. The invoice is marked so a later visit retries it
        // once rather than on every visit, and its number, supplier and date stay blank
        // rather than guessed.
        await updateNode(INVOICES_PROJECT_ID, row.id, { [SEARCH_FIELDS.ocrStatus]: OCR_STATUS.failed });
        problems.push(label);
        continue;
      }
      const capturedAt =
        getFieldValue(row, 'Captured At (HST)', INVOICE_FIELDS.capturedAt) ?? row.createdAt ?? '';
      const fields: Record<string, string> = searchFieldsFor({ ...reading, capturedAt });
      // The name, when the reader built one, is written in the same action and is still
      // only a label on this row.
      if (reading.fileName) fields[FILENAME_FIELD] = reading.fileName;
      if (reading.review !== undefined) fields[REVIEW_FIELD] = reading.review ? REVIEW_NEEDED : REVIEW_CONFIRMED;
      await updateNode(INVOICES_PROJECT_ID, row.id, fields);
      indexed += 1;
    } catch {
      // A failure is left unmarked, so a later pass can try this invoice again.
      problems.push(label);
    }
  }
  // Count only what is really left behind: rows this pass never reached, plus rows it
  // reached and could not finish. Retries are not counted at all, because a scan that
  // keeps failing would otherwise be counted again on every pass.
  const untouched = Math.max(0, pending - retries - attempted);
  return { indexed, remaining: untouched + problems.length, problems };
}

/**
 * Re-indexes invoices the crew has already had read: the saved reading holds their own
 * particulars, so a corrected supplier, number or date is written onto the invoice row
 * without the scan being read again. Only rows whose particulars are missing or were
 * never marked are picked, so a review state the crew set stays as it is.
 */
export async function reindexRecordedInvoices(options: {
  limit?: number;
  readRecorded: (row: GenesisNode) => Promise<BackfillReading | null>;
  isStopped: () => boolean;
  rows?: GenesisNode[];
}): Promise<BackfillResult> {
  const { getNodes } = await import('@/lib/genesis-data');
  const limit = options.limit ?? 3;
  const rows = options.rows ?? (await getNodes(INVOICES_PROJECT_ID));
  const { batch, pending, retries } = pendingForRead(rows, false);
  const problems: string[] = [];
  let indexed = 0;
  let attempted = 0;
  for (const row of batch.slice(0, limit)) {
    if (options.isStopped()) break;
    attempted += 1;
    try {
      const reading = await options.readRecorded(row);
      if (!reading) continue;
      const capturedAt =
        getFieldValue(row, 'Captured At (HST)', INVOICE_FIELDS.capturedAt) ?? row.createdAt ?? '';
      const fields: Record<string, string> = searchFieldsFor({ ...reading, capturedAt });
      if (reading.fileName) fields[FILENAME_FIELD] = reading.fileName;
      if (reading.review !== undefined) fields[REVIEW_FIELD] = reading.review ? REVIEW_NEEDED : REVIEW_CONFIRMED;
      await updateNode(INVOICES_PROJECT_ID, row.id, fields);
      indexed += 1;
    } catch {
      problems.push(getFieldValue(row, 'Document ID', INVOICE_FIELDS.documentId) || row.id);
    }
  }
  const untouched = Math.max(0, pending - retries - attempted);
  return { indexed, remaining: untouched + problems.length, problems };
}

