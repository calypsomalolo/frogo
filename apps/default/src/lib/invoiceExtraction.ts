/**
 * Reading a supplier invoice and keeping what was read.
 *
 * The invoice PDF already stored in the Media library is handed to the
 * "FROGos Inventory Invoice Read" automation, which turns the pages into text and
 * returns the printed particulars. Nothing here guesses a value: a field the invoice
 * does not print comes back empty, and the review screen asks the crew for it.
 *
 * The reading is kept as ONE JSON archive keyed by the invoice's Document ID, so a
 * retry updates the same reading instead of filing a second one. It lives apart from
 * the invoice row itself, so saving a reviewed reading can never disturb the stored
 * pages, the vendor, the crew identity or the Hawaii capture time.
 */
import {
  createNode,
  deleteNode,
  getFieldValue,
  getNodes,
  updateNode,
  type GenesisNode,
} from '@/lib/genesis-data';
import {
  INVOICE_FIELDS,
  INVOICES_PROJECT_ID,
  createDocumentKey,
  type InvoicePage,
  type InvoiceRecord,
} from '@/lib/inventoryInvoices';

/* The automation that reads a stored invoice: PDF to text, then structured extraction. */
const READER_FLOW_ID = '01M764AZYQPPGQJEQ72CVR23PG';
const DIRECT_ENDPOINT = `https://www.taskade.com/webhooks/flow/${READER_FLOW_ID}/sync`;
/* A multipage invoice read end to end takes about half a minute; be generous. */
const READ_TIMEOUT_MS = 150000;

/** Where reviewed readings are kept, one row per invoice Document ID. */
const READINGS_PROJECT_ID = 'j9o68pqANCaF17EN';
const R = {
  documentId: '/attributes/@irvdi',
  invoiceDate: '/attributes/@irvdt',
  vendor: '/attributes/@irvec',
  invoiceNumber: '/attributes/@irvno',
  readBy: '/attributes/@irvby',
  readAt: '/attributes/@irvat',
  reviewedBy: '/attributes/@irvrv',
  reviewedAt: '/attributes/@irvrt',
  status: '/attributes/@irvst',
  lineCount: '/attributes/@irvcn',
  total: '/attributes/@irvtl',
  json: '/attributes/@irvjs',
} as const;
const STATUS_IN_REVIEW = 'opt-rvw';
const STATUS_SAVED = 'opt-svd';

export type LineItem = {
  id: string;
  description: string;
  sku: string;
  quantity: string;
  uom: string;
  unitPrice: string;
  extendedTotal: string;
  /** Page of the invoice the line was printed on, 1 based. Empty when unknown. */
  page: string;
  /** Names of the values on this line that need a second look. */
  uncertain: string[];
  /** Frozen at extraction: what the reader returned before any crew correction. */
  source: string;
};

export type ExtractionTotals = {
  subtotal: string;
  tax: string;
  otherCharges: string;
  total: string;
};

export type InvoiceExtraction = {
  version: 1;
  documentId: string;
  vendor: string;
  invoiceNumber: string;
  invoiceDate: string;
  currency: string;
  lineItems: LineItem[];
  totals: ExtractionTotals;
  /** Plain note about the invoice as a whole, e.g. a page that printed no lines. */
  notes: string;
  /** Which stored file was read. */
  sourceUrl: string;
  readAt: string;
  readBy: string;
  /** Set when the crew saved a reviewed reading. */
  reviewedAt: string;
  reviewedBy: string;
  /**
   * Which stock item or catalog product each line was matched to, keyed by line id, plus
   * the unit the printed quantity counts. Kept here so a reopen shows the crew's matching
   * instead of guessing again.
   */
  matches?: Record<
    string,
    {
      stockId: string;
      flagged: boolean;
      unmatched: boolean;
      /** Catalog row the line was matched to; its stock row is opened on approval. */
      catalogId?: string;
      /** What the printed quantity counts: a case, an inner pack, or single units. */
      unit?: 'case' | 'pack' | 'each';
    }
  >;
};

export const EMPTY_TOTALS: ExtractionTotals = {
  subtotal: '',
  tax: '',
  otherCharges: '',
  total: '',
};

/* ── Values coming back from the reader ── */

function text(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' && Number.isFinite(value)) return String(value);
  return '';
}

/** Keeps a printed number as digits and a decimal point, without a currency symbol. */
function money(value: unknown): string {
  const raw = text(value);
  if (!raw) return '';
  const negative = raw.trim().startsWith('-');
  const cleaned = raw.replace(/[^0-9.]/g, '');
  if (!cleaned) return '';
  return negative ? `-${cleaned}` : cleaned;
}

function unit(value: unknown): string {
  return text(value).toUpperCase().slice(0, 12);
}

function newLineId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * What makes two returned lines the same printed line on the same page. The page is
 * part of the key, so the same product printed again on another page is kept.
 */
function lineKey(line: { description: string; sku: string; quantity: string; unitPrice: string; extendedTotal: string; page: string }): string {
  return [
    line.description.toLowerCase().replace(/\s+/g, ' ').trim(),
    line.sku.toLowerCase().trim(),
    line.quantity,
    line.unitPrice,
    line.extendedTotal,
    line.page || '?',
  ].join('|');
}

type RawLine = {
  description: string;
  sku: string;
  quantity: string;
  uom: string;
  unitPrice: string;
  extendedTotal: string;
  page: string;
  uncertain: string[];
};

function coerceLines(raw: unknown): RawLine[] {
  if (!Array.isArray(raw)) return [];
  const out: RawLine[] = [];
  raw.forEach((entry) => {
    if (!entry || typeof entry !== 'object') return;
    const row = entry as Record<string, unknown>;
    const description = text(row.description);
    const sku = text(row.sku);
    const quantity = money(row.quantity);
    const unitPrice = money(row.unitPrice);
    const extendedTotal = money(row.extendedTotal);
    // A line with nothing printed on it is not a product line.
    if (!description && !sku && !quantity && !extendedTotal) return;
    const flags = text(row.uncertain)
      .split(/[,;]/)
      .map((flag) => flag.trim())
      .filter(Boolean);
    out.push({
      description,
      sku,
      quantity,
      uom: unit(row.uom),
      unitPrice,
      extendedTotal,
      page: text(row.page),
      uncertain: flags,
    });
  });
  return out;
}

/**
 * One card per printed line. A reader can return the same printed line twice for a
 * single page; a repeat (same text, code, quantity, price, total and page) is folded
 * away there. The same line printed on two different pages is kept and flagged, so a
 * genuine second case of the same product is never deleted.
 */
function dedupeLines(lines: RawLine[]): RawLine[] {
  const seen = new Set<string>();
  return lines.filter((line) => {
    const key = lineKey(line);
    if (seen.has(key)) {
      return false;
    }
    seen.add(key);
    return true;
  });
}

export type ExtractionResult = {
  extraction: InvoiceExtraction | null;
  /** Plain-language reason the invoice could not be read. */
  error: string;
};

function coerceExtraction(raw: Record<string, unknown>, meta: {
  documentId: string;
  sourceUrl: string;
  readAt: string;
  readBy: string;
}): ExtractionResult {
  const unreadable = text(raw.unreadable);
  const lines = dedupeLines(coerceLines(raw.lineItems));
  const vendor = text(raw.vendor);
  const invoiceNumber = text(raw.invoiceNumber);
  if (unreadable) {
    return { extraction: null, error: `The invoice could not be read: ${unreadable}` };
  }
  if (!vendor && !invoiceNumber && lines.length === 0) {
    return {
      extraction: null,
      error:
        'Nothing could be read from this invoice. If it is a photo, make sure the whole page is in frame and the text is sharp, then try again.',
    };
  }
  return {
    error: '',
    extraction: {
      version: 1,
      documentId: meta.documentId,
      vendor,
      invoiceNumber,
      invoiceDate: text(raw.invoiceDate),
      currency: text(raw.currency).toUpperCase(),
      lineItems: lines.map((line) => ({
        id: newLineId(),
        description: line.description,
        sku: line.sku,
        quantity: line.quantity,
        uom: line.uom,
        unitPrice: line.unitPrice,
        extendedTotal: line.extendedTotal,
        page: line.page,
        uncertain: line.uncertain,
        source: line.description,
      })),
      totals: {
        subtotal: money(raw.subtotal),
        tax: money(raw.tax),
        otherCharges: money(raw.otherCharges),
        total: money(raw.total),
      },
      notes: text(raw.notes),
      sourceUrl: meta.sourceUrl,
      readAt: meta.readAt,
      readBy: meta.readBy,
      reviewedAt: '',
      reviewedBy: '',
      matches: {},
    },
  };
}

const STATIC_KEYS = [
  'vendor',
  'invoiceNumber',
  'invoiceDate',
  'currency',
  'lineItems',
  'subtotal',
  'tax',
  'otherCharges',
  'total',
  'unreadable',
  'notes',
];

function pickReading(source: Record<string, unknown>): Record<string, unknown> | null {
  if (STATIC_KEYS.some((key) => key in source)) return source;
  const nested = source.payload ?? source.output ?? source.result;
  if (nested && typeof nested === 'object') {
    const inner = nested as Record<string, unknown>;
    if (STATIC_KEYS.some((key) => key in inner)) return inner;
    const deeper = inner.result ?? inner.payload;
    if (deeper && typeof deeper === 'object') {
      const innermost = deeper as Record<string, unknown>;
      if (STATIC_KEYS.some((key) => key in innermost)) return innermost;
    }
  }
  return null;
}

/* ── The document handed to the reader ── */

const IMAGE_FILE = /\.(jpe?g|png|heic|heif|webp|gif|bmp)(\?|$)/i;
const PDF_FILE = /\.pdf(\?|$)/i;

/**
 * The one file to read. A PDF the crew uploaded is read directly, since it already
 * holds every page. A scan saved as a PDF is one file too. When the pages are
 * separate photos the first page is read and the screen says so, because the reader
 * takes one file and the photos are separate files.
 */
export function chooseSourcePage(pages: InvoicePage[]): { page: InvoicePage | null; singlePageOnly: boolean } {
  if (pages.length === 0) return { page: null, singlePageOnly: false };
  const pdf = pages.find((page) => page.mimetype === 'application/pdf' || PDF_FILE.test(page.url) || PDF_FILE.test(page.name));
  if (pdf) return { page: pdf, singlePageOnly: false };
  const first = pages[0];
  return { page: first, singlePageOnly: pages.length > 1 && IMAGE_FILE.test(first.url) };
}

async function postToReader(endpoint: string, body: Record<string, string | number>): Promise<unknown> {
  // The trigger declares pageCount as a number and the rest as text.
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), READ_TIMEOUT_MS);
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) throw new Error(`${response.status}`);
    return await response.json();
  } finally {
    window.clearTimeout(timer);
  }
}

/** Reads one invoice. The stored file is only read, never re-uploaded or changed. */
export async function readInvoiceDocument(
  page: InvoicePage,
  options: { pageCount: number; vendorHint?: string; documentId: string; readBy: string },
): Promise<ExtractionResult> {
  const sourceUrl = (page.url || '').trim();
  if (!sourceUrl) {
    return { extraction: null, error: 'This invoice has no stored file to read.' };
  }
  const body: Record<string, string | number> = {
    documentUrl: sourceUrl,
    pageCount: options.pageCount,
    vendorHint: options.vendorHint?.trim() || '',
  };
  let reading: Record<string, unknown> | null = null;
  let failure = '';
  try {
    reading = pickReading((await postToReader(`/api/taskade/webhooks/${READER_FLOW_ID}/run`, body)) as Record<string, unknown>);
  } catch (reason) {
    failure = reason instanceof Error ? reason.message : 'unavailable';
  }
  if (!reading) {
    try {
      reading = pickReading((await postToReader(DIRECT_ENDPOINT, body)) as Record<string, unknown>);
      failure = '';
    } catch (reason) {
      failure = reason instanceof Error ? reason.message : 'unavailable';
    }
  }
  if (!reading) {
    return {
      extraction: null,
      error: `The invoice could not be read${failure ? ` (${failure})` : ''}. Nothing was changed: try again in a moment.`,
    };
  }
  return coerceExtraction(reading, {
    documentId: options.documentId || createDocumentKey(),
    sourceUrl,
    readAt: new Date().toISOString(),
    readBy: options.readBy,
  });
}

/* ── Keeping the reading ── */

/**
 * The row that holds this invoice's reading. A row this screen created is remembered
 * in memory, so two quick saves cannot file two readings of the same invoice.
 */
const rememberedRows = new Map<string, string>();

async function findReadingRow(documentId: string): Promise<GenesisNode | null> {
  const rows = await getNodes(READINGS_PROJECT_ID);
  return (
    rows
      .filter((row) => getFieldValue(row, 'Document ID', R.documentId) === documentId)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0] ?? null
  );
}

function readingTitle(extraction: InvoiceExtraction): string {
  const parts = [extraction.vendor || 'Invoice', extraction.invoiceNumber].filter(Boolean);
  return `Reading: ${parts.join(' · ')}`;
}

/** The stored row fields, mirroring the reading so the project stays readable. */
function readingRecord(extraction: InvoiceExtraction, status: string): Record<string, string | number | boolean> {
  return {
    '/text': readingTitle(extraction),
    [R.documentId]: extraction.documentId,
    [R.invoiceDate]: extraction.invoiceDate,
    [R.vendor]: extraction.vendor,
    [R.invoiceNumber]: extraction.invoiceNumber,
    [R.readBy]: extraction.readBy,
    [R.readAt]: extraction.readAt,
    [R.reviewedBy]: extraction.reviewedBy,
    [R.reviewedAt]: extraction.reviewedAt,
    [R.status]: status,
    [R.lineCount]: extraction.lineItems.length,
    ...(extraction.totals.total.trim() && Number.isFinite(Number(extraction.totals.total))
      ? { [R.total]: Number(extraction.totals.total) }
      : {}),
    // The full reading, corrections included, so a reopened invoice comes back exactly.
    [R.json]: JSON.stringify(extraction),
  };
}

/**
 * Saves a reading. One reading per invoice Document ID: the first save files it, every
 * later save (a correction, or a re-read of the same pages) updates that same reading,
 * so Receiving History and this screen never show two. Nothing here writes to the
 * invoice project, so the stored pages, vendor, crew identity and capture time are
 * untouched, and no stock, product or transaction is changed.
 */
export async function saveExtraction(
  extraction: InvoiceExtraction,
  options: { status?: 'draft' | 'saved'; rowId?: string } = {},
): Promise<{ rowId: string }> {
  const documentId = extraction.documentId.trim();
  if (!documentId) throw new Error('This invoice has no Document ID, so its reading cannot be filed.');
  const status = options.status === 'draft' ? STATUS_IN_REVIEW : STATUS_SAVED;
  const record = readingRecord(extraction, status);

  let rowId = options.rowId || rememberedRows.get(documentId) || '';
  if (!rowId) {
    const existing = await findReadingRow(documentId);
    if (existing) rowId = existing.id;
  }
  if (rowId) {
    const written = await updateNode(READINGS_PROJECT_ID, rowId, record);
    if (written.ignoredKeys.length > 0) throw new Error('The reading could not be saved completely. Try again.');
    rememberedRows.set(documentId, rowId);
    return { rowId };
  }
  const created = await createNode(READINGS_PROJECT_ID, record);
  if (created.ignoredKeys.length > 0) throw new Error('The reading could not be saved completely. Try again.');
  if (!created.id) {
    // The row may still have landed. Look for it by Document ID before reporting
    // failure, so a second tap updates it instead of filing another reading.
    const found = await findReadingRow(documentId);
    if (found) {
      rememberedRows.set(documentId, found.id);
      return { rowId: found.id };
    }
    throw new Error('The reading was sent but no record came back. Reopen the invoice to check whether it was saved.');
  }
  rememberedRows.set(documentId, created.id);
  return { rowId: created.id };
}

/** Every reading stored in the workspace, newest first, as raw rows. */
export async function listReadingRows(): Promise<GenesisNode[]> {
  const rows = await getNodes(READINGS_PROJECT_ID);
  return rows.sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''));
}

function parseStoredReading(raw: string | undefined): InvoiceExtraction | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as InvoiceExtraction;
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.lineItems)) return null;
    return {
      ...parsed,
      totals: { ...EMPTY_TOTALS, ...(parsed.totals ?? {}) },
      matches: parsed.matches && typeof parsed.matches === 'object' ? parsed.matches : {},
      lineItems: parsed.lineItems.map((line) => ({
        ...line,
        id: line.id || newLineId(),
        uncertain: Array.isArray(line.uncertain) ? line.uncertain : [],
        source: line.source ?? line.description,
      })),
    };
  } catch {
    return null;
  }
}

/** The reading stored for one invoice, or null. */
export async function loadExtraction(documentId: string): Promise<{ extraction: InvoiceExtraction | null; rowId: string }> {
  if (!documentId) return { extraction: null, rowId: '' };
  const row = await findReadingRow(documentId);
  if (!row) return { extraction: null, rowId: '' };
  const stored = parseStoredReading(getFieldValue(row, 'Reading JSON', R.json) ?? undefined);
  rememberedRows.set(documentId, row.id);
  return {
    extraction: stored ? { ...stored, documentId } : null,
    rowId: row.id,
  };
}

/** Removes a reading by its row id. */
export async function deleteExtraction(rowId: string): Promise<void> {
  if (!rowId) return;
  await deleteNode(READINGS_PROJECT_ID, rowId);
}

/**
 * Removes every reading filed for one invoice Document ID. Called only when the crew
 * deletes that invoice, so its reading never outlives the document it describes.
 */
export async function deleteExtractionForDocument(documentId: string): Promise<void> {
  const clean = documentId.trim();
  if (!clean) return;
  rememberedRows.delete(clean);
  const rows = await getNodes(READINGS_PROJECT_ID);
  const matches = rows.filter((row) => getFieldValue(row, 'Document ID', R.documentId) === clean);
  for (const row of matches) {
    await deleteNode(READINGS_PROJECT_ID, row.id);
  }
}

/* ── The invoice row's own vendor, once a reading names it ── */

/**
 * Fills the invoice's Vendor when it is still blank and the reading found one. The row
 * is updated in place, so the Document ID, pages, crew identity, Hawaii capture time
 * and status are untouched. Never overwrites a vendor the crew typed.
 */
export async function adoptVendorFromReading(record: InvoiceRecord, vendor: string): Promise<void> {
  const clean = vendor.trim();
  if (!clean || record.vendor.trim()) return;
  await updateNode(INVOICES_PROJECT_ID, record.rowId, {
    [INVOICE_FIELDS.vendor]: clean,
  });
}

/* ── Review helpers ── */

export const LINE_FIELDS = [
  { key: 'description', label: 'Product description' },
  { key: 'sku', label: 'SKU / item number' },
  { key: 'quantity', label: 'Quantity' },
  { key: 'uom', label: 'Unit of measure' },
  { key: 'unitPrice', label: 'Unit price' },
  { key: 'extendedTotal', label: 'Line total' },
] as const;

export type LineFieldKey = (typeof LINE_FIELDS)[number]['key'];

/** The line fields a reviewer still has to fill, and the ones flagged uncertain. */
export function lineIssues(line: LineItem): { missing: string[]; uncertain: string[] } {
  const missing: string[] = [];
  if (!line.description.trim()) missing.push('description');
  if (!line.quantity.trim()) missing.push('quantity');
  if (!line.unitPrice.trim()) missing.push('unitPrice');
  if (!line.extendedTotal.trim()) missing.push('extendedTotal');
  const uncertain = line.uncertain.filter((field) => !missing.includes(field));
  return { missing, uncertain };
}

export function totalsIssues(totals: ExtractionTotals): string[] {
  const missing: string[] = [];
  if (!totals.total.trim()) missing.push('total');
  return missing;
}

function toNumber(value: string): number | null {
  const clean = value.replace(/[^0-9.-]/g, '');
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

/** Sum of the printed line totals, or null when any line has no total. */
export function lineTotalSum(lines: LineItem[]): number | null {
  let sum = 0;
  for (const line of lines) {
    const value = toNumber(line.extendedTotal);
    if (value === null) return null;
    sum += value;
  }
  return lines.length === 0 ? null : Math.round(sum * 100) / 100;
}

/**
 * How the printed total compares with the line totals plus tax and other charges.
 * A disagreement of more than a cent is worth a look, but it is never corrected
 * automatically: the crew decides.
 */
export function totalCheck(extraction: InvoiceExtraction): { ok: boolean; message: string } {
  const lines = lineTotalSum(extraction.lineItems);
  const total = toNumber(extraction.totals.total);
  if (lines === null || total === null) {
    return { ok: true, message: '' };
  }
  const tax = toNumber(extraction.totals.tax) ?? 0;
  const other = toNumber(extraction.totals.otherCharges) ?? 0;
  const subtotal = toNumber(extraction.totals.subtotal);
  const base = subtotal !== null ? subtotal : lines;
  const expected = Math.round((base + tax + other) * 100) / 100;
  if (Math.abs(expected - total) <= 0.01) return { ok: true, message: '' };
  return {
    ok: false,
    message: `The printed total ${formatMoney(total, extraction.currency)} does not match ${formatMoney(expected, extraction.currency)} from the subtotal, tax and other charges. Check the invoice before saving.`,
  };
}

export function formatMoney(value: string, currency: string): string {
  const number = toNumber(value);
  if (number === null) return value || 'Not printed';
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: currency && currency.length === 3 ? currency : 'USD',
    }).format(number);
  } catch {
    return `$${number.toFixed(2)}`;
  }
}
