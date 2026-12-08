/**
 * Approving a supplier invoice into consumable stock.
 *
 * The rows are kept apart so nothing rewrites what already exists: the invoice row
 * (pages and capture metadata), its reading (what was read off the invoice), the stock
 * rows (one per product) and one receiving record per approved invoice. The scanned
 * pages are copied onto the receiving record, so every receipt points back at the
 * invoice it came from.
 *
 * Nothing here runs until the crew presses Approve & Receive. Reading, correcting and
 * saving a draft never touch stock.
 *
 * Duplicate protection, given that four projects cannot be written in one transaction:
 *   1. The receiving record is created (or updated) BEFORE any stock moves, and it names
 *      every line this approval is allowed to take, all still un-landed. A record whose
 *      lines are all landed is a finished receipt: approving again changes nothing.
 *   2. One stock field carries the id of the receiving record that last took that stock
 *      row (`Last Receiving Record ID`) together with that record's lines and units, and
 *      the new quantity is written in the SAME update, so a row can never hold a quantity
 *      whose claim was not saved beside it. It is read BEFORE anything is written: a row
 *      already taken by a different record stops the approval, and a line this same
 *      receipt already claimed is never added again, which is what makes pressing the
 *      button twice safe.
 *   3. The record is saved once, after the stock moves, with every landed line, and only
 *      then are the rows' markers settled. A run cut off in between leaves claims that say
 *      what stock took, so the next approval finishes the record and adds nothing.
 *
 * What this does NOT protect against: two crew members approving the same invoice at the
 * same instant. Both can read the same quantity before either writes, so the second write
 * wins and the first is lost. The platform offers no compare-and-set on a row, so this is
 * reported as a known limit rather than claimed as safe.
 */
import {
  createNode,
  getFieldValue,
  getFieldNumber,
  getNodes,
  updateNode,
  type GenesisNode,
} from '@/lib/genesis-data';
import {
  INVOICES_PROJECT_ID,
  readApprovalStatus,
  type ApprovalStatus,
  type InvoicePage,
} from '@/lib/inventoryInvoices';
import type { InvoiceExtraction, LineItem } from '@/lib/invoiceExtraction';
import {
  UNIT_WORD,
  billedUnit,
  unitsFromQuantity,
  type PackInfo,
  type QuantityUnit,
} from '@/lib/inventoryPacks';
import {
  catalogProductById,
  exactSku,
  suggestCatalogProducts,
  type CatalogProduct,
} from '@/lib/inventoryCatalog';
import {
  claimKey,
  flatten,
  legacyRecordId,
  readClaim,
  writeClaim,
  type RowClaim,
} from '@/lib/receivingClaims';
import { appendLedgerEntry, findLedgerRowByKey } from '@/lib/inventoryLedger';


export const STOCK_PROJECT_ID = '3crufAR5Xoaf3jPs';
export const RECEIVING_PROJECT_ID = 'sCecPEaevz5tGwg4';
const READINGS_PROJECT_ID = 'j9o68pqANCaF17EN';

export type { ApprovalStatus };

const S = {
  itemName: '/attributes/@stknm',
  sku: '/attributes/@stksk',
  uom: '/attributes/@stkuo',
  location: '/attributes/@stklc',
  quantity: '/attributes/@stkqo',
  lastUnitCost: '/attributes/@stkup',
  lastVendor: '/attributes/@stkve',
  lastReceivedAt: '/attributes/@stkdt',
  lastDocumentId: '/attributes/@stkdi',
  lastRecordId: '/attributes/@stkrc',
} as const;

const REC = {
  documentId: '/attributes/@rcvdi',
  vendor: '/attributes/@rcvve',
  invoiceNumber: '/attributes/@rcvno',
  invoiceDate: '/attributes/@rcvdt',
  lines: '/attributes/@rcvln',
  units: '/attributes/@rcvqt',
  total: '/attributes/@rcvtl',
  approvedBy: '/attributes/@rcvby',
  approvedAt: '/attributes/@rcvat',
  files: '/attributes/@rcvfi',
  items: '/attributes/@rcvit',
  // Phase 2C workflow-state fields (durable, on the receiving record itself).
  state: '/attributes/@rcvst',
  submittedBy: '/attributes/@rcvsb',
  submittedAt: '/attributes/@rcvsd',
  location: '/attributes/@rcvlc',
  approvedByManager: '/attributes/@rcvmg',
  approvedAtManager: '/attributes/@rcvmn',
  discrepancies: '/attributes/@rcvdp',
} as const;

const INVOICE_APPROVAL = {
  status: '/attributes/@invap',
  receivedBy: '/attributes/@invrb',
  receivedAt: '/attributes/@invrt',
  receivingRecordId: '/attributes/@invrc',
} as const;

const READING_APPROVAL = {
  status: '/attributes/@irvap',
  receivedBy: '/attributes/@irvrb',
  receivedAt: '/attributes/@irvrt2',
  receivingRecordId: '/attributes/@irvrc',
} as const;

const APPROVAL_OPTION: Record<ApprovalStatus, string> = {
  'Pending Review': 'opt-pend',
  Draft: 'opt-draft',
  Received: 'opt-rcd',
};

/* ── Phase 2C: persistent receiving workflow state ── */

/**
 * Where one goods-received receipt stands in the two-stage workflow. Durable on the
 * receiving record, so the approval queue survives a reload and a session change. This
 * is deliberately separate from the invoice's `ApprovalStatus` (Draft/Received), which
 * still says whether the invoice itself reached stock.
 */
export type ReceivingState =
  | 'Draft'
  | 'Awaiting approval'
  | 'Processing'
  | 'Partially processed'
  | 'Reconciliation required'
  | 'Approved and reconciled';

/** Select option ids as stored by the receiving-record project. */
export const RECEIVING_STATE_OPTION: Record<ReceivingState, string> = {
  Draft: 'opt-draft',
  'Awaiting approval': 'opt-await',
  Processing: 'opt-proc',
  'Partially processed': 'opt-part',
  'Reconciliation required': 'opt-recon',
  'Approved and reconciled': 'opt-done',
};

/** Reads a stored select option id back into a workflow state, or Draft when unknown. */
export function receivingStateFromOption(optionId: string | null | undefined): ReceivingState {
  for (const [state, id] of Object.entries(RECEIVING_STATE_OPTION)) {
    if (optionId === id) return state as ReceivingState;
  }
  return 'Draft';
}

/* ── Stock ── */

export type StockItem = {
  rowId: string;
  name: string;
  sku: string;
  uom: string;
  quantity: number;
  lastRecordId: string;
  /** The stock location option this row carries, empty when it names none. */
  locationOptionId: string;
  /** Case and inner-pack counts read from the catalog, null when the catalog does not state them. */
  perCase: number | null;
  perPack: number | null;
};

function toStockItem(node: GenesisNode): StockItem {
  return {
    rowId: node.id,
    name: getFieldValue(node, 'Item Name', S.itemName) ?? '',
    sku: getFieldValue(node, 'SKU', S.sku) ?? '',
    uom: getFieldValue(node, 'Unit of Measure', S.uom) ?? '',
    quantity: getFieldNumber(node, 'Quantity On Hand', S.quantity) ?? 0,
    lastRecordId: getFieldValue(node, 'Last Receiving Record ID', S.lastRecordId) ?? '',
    locationOptionId: getFieldValue(node, 'Location', S.location) ?? '',
    perCase: null,
    perPack: null,
  };
}

/** Every stock row, alphabetically by item name. One row per product per location. */
export async function listStock(): Promise<StockItem[]> {
  const rows = await getNodes(STOCK_PROJECT_ID);
  return rows
    .map(toStockItem)
    .filter((item) => item.name.trim().length > 0)
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/**
 * The same rows, one entry per product, for matching an invoice line to a product.
 *
 * Stock is now kept per location, so one product can be several rows. Invoice review
 * matches a line to a PRODUCT, not to a vessel's shelf: the location is chosen once for
 * the whole delivery at approval. Flattening to the first row per SKU keeps the matcher
 * and its pack counts working exactly as before, and the approval then finds or opens
 * the row at the chosen location.
 */
export function productStock(stock: StockItem[]): StockItem[] {
  const seen = new Set<string>();
  const out: StockItem[] = [];
  for (const item of stock) {
    const key = exactSku(item.sku) || `name:${item.name.trim().toLowerCase()}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(item);
  }
  return out;
}

/**
 * The one row a line of an invoice is matched to when the delivery lands at `optionId`.
 *
 * A product stocked at the chosen location matches that shelf. A product stocked only
 * somewhere else matches nothing here, because this receipt never touches another
 * vessel's row: the match stays the catalog product, and approval opens the row at the
 * chosen location. That is also why an id from a row elsewhere is never offered.
 */
const LOCATION_NAMES: Record<string, string> = {
  'opt-calypso': 'Calypso',
  'opt-malolo': 'Malolo',
  'opt-quicksilver': 'QuickSilver',
  'opt-warehouse': 'Shared Storage',
  'opt-unassigned': 'Stock Pool (Unassigned)',
};

/** The name a stored location option reads as. Unknown text is reported as the option itself, never guessed. */
export function locationNameForOption(optionId: string): string {
  const clean = optionId.trim();
  if (!clean) return '';
  if (LOCATION_NAMES[clean]) return LOCATION_NAMES[clean];
  const byName = Object.values(LOCATION_NAMES).find((name) => name.toLowerCase() === clean.toLowerCase());
  if (byName) return byName;
  return 'the location this invoice was received into';
}

/* ── Line matches ── */

/**
 * What a line is matched to, kept with the line so the match survives a save and a
 * reopen. `unmatched` is a deliberate crew choice to receive a line without a stock row.
 */
export type LineMatch = {
  /** Stock row id the line is matched to, empty when none. */
  stockId: string;
  /** Crew flagged this line for a second look before approving. */
  flagged: boolean;
  /** Crew confirmed this line has no stock row yet. */
  unmatched: boolean;
  /** Catalog product this line belongs to. Choosing one creates its stock row on approval. */
  catalogId?: string;
  /** What the printed quantity counts. Empty means it is read from the invoice's own unit. */
  unit?: QuantityUnit;
  /** What a line with no stock record is, said in the crew's own words so a product can be added later. */
  noneDescription?: string;
};

export type ReviewLine = LineItem & { match: LineMatch };

export function emptyMatch(): LineMatch {
  return { stockId: '', flagged: false, unmatched: false };
}

/** An exact SKU wins, then an exact product name. Anything else is left for the crew. */
function guessMatch(line: LineItem, stock: StockItem[]): string {
  const sku = line.sku.trim().toLowerCase();
  if (sku) {
    const bySku = stock.find((item) => item.sku.trim().toLowerCase() === sku);
    if (bySku) return bySku.rowId;
  }
  const name = line.description.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!name) return '';
  const byName = stock.find((item) => item.name.trim().toLowerCase().replace(/\s+/g, ' ') === name);
  return byName ? byName.rowId : '';
}

/**
 * Attaches the saved match to each line. A line with nothing saved yet is guessed from
 * its SKU or name, and the screen shows that as a suggestion the crew can change. A
 * guess is never treated as approved on its own.
 *
 * A catalog product whose SKU already has a stock row is matched to that row. A product
 * with no stock row yet is only presented as the catalog match: the row is created when
 * the delivery is approved, so browsing the catalog never adds stock.
 */
export function withMatches(
  lines: LineItem[],
  stock: StockItem[],
  saved: Record<string, LineMatch>,
  catalog: CatalogProduct[] = [],
): ReviewLine[] {
  return lines.map((line) => {
    const stored = saved[line.id];
    if (stored) {
      const match = { ...emptyMatch(), ...stored };
      /* A match saved before the delivery location was chosen can name a row that belongs
         to another location. A receipt never moves stock between shelves, so such a row is
         dropped: the line keeps its catalog product and approval opens the row at the
         chosen location instead. */
      if (match.stockId && !stock.some((item) => item.rowId === match.stockId)) {
        match.stockId = '';
        if (!match.catalogId) {
          const product = catalog.find((row) => exactSku(row.sku) === exactSku(line.sku));
          if (product) match.catalogId = product.rowId;
        }
      }
      return { ...line, match };
    }
    const bySku = guessMatch(line, stock);
    if (bySku) {
      const item = stock.find((row) => row.rowId === bySku) ?? null;
      const product = catalog.find((row) => item != null && exactSku(row.sku) === exactSku(item.sku));
      return { ...line, match: { ...emptyMatch(), stockId: bySku, catalogId: product?.rowId } };
    }
    const suggestion = suggestCatalogProducts(catalog, line, 1)[0];
    if (suggestion) {
      const product = suggestion.product;
      const existing = stockBySku(product.sku, stock);
      return {
        ...line,
        match: { ...emptyMatch(), catalogId: product.rowId, stockId: existing?.rowId ?? '' },
      };
    }
    return { ...line, match: emptyMatch() };
  });
}

/* The catalog rows invoice review last loaded. Held here rather than in the screen so
   the approval path and the per-line picker read the same rows: a match saved as a
   catalog product is looked up again when the delivery is approved. */
let catalogProducts: CatalogProduct[] = [];

/** The stock row for a catalog product, found by exact SKU. */
export function stockForCatalog(catalogId: string, stock: StockItem[]): StockItem | null {
  const product = catalogProductById(catalogId);
  if (product) return stockBySku(product.sku, stock);
  return null;
}

export function rememberCatalog(products: CatalogProduct[]): void {
  catalogProducts = products;
}

export function catalogProductById(catalogId: string | undefined): CatalogProduct | null {
  if (!catalogId) return null;
  return catalogProducts.find((product) => product.rowId === catalogId) ?? null;
}

function stockBySku(sku: string, stock: StockItem[]): StockItem | null {
  const key = exactSku(sku);
  if (!key) return null;
  return stock.find((item) => item.sku.length > 0 && exactSku(item.sku) === key) ?? null;
}

/** The matches as they are stored with the reading, keyed by line id. */
export function matchesFromLines(lines: ReviewLine[]): Record<string, LineMatch> {
  const out: Record<string, LineMatch> = {};
  lines.forEach((line) => {
    out[line.id] = { ...line.match };
  });
  return out;
}

/* ── Receiving records ── */

type AppliedItem = {
  lineId: string;
  stockId: string;
  /** Catalog product the line was matched to, empty when the crew matched a stock row directly. */
  catalogId?: string;
  itemName: string;
  sku: string;
  quantity: number;
  unitPrice: string;
  uom: string;
  /** The unit the crew typed the quantity in, kept so the receipt reads back the same way. */
  unit?: QuantityUnit;
  /** Written into the record before the stock move, cleared once it lands. */
  pending: boolean;
  /**
   * The location option this line landed in. Saved with the record so a retry after an
   * interrupted approval lands in the same place, even if the chosen location changed
   * on screen in between.
   */
  locationOptionId?: string;
  /**
   * True once this landed line has a durable ledger journal row. Set only after the ledger
   * write answers, so a journal failure leaves the flag unset and the next approval pass
   * retries the journal without reapplying stock. Never written until the receipt's stock
   * has landed, so an interrupted write never marks a line journaled that was not received.
   */
  journaled?: boolean;
};

type ReceivingRow = {
  rowId: string;
  documentId: string;
  items: AppliedItem[];
  approvedAt: string;
  approvedBy: string;
  createdAt?: string;
  /** Metadata Phase 2C carries back so a manager can re-post without re-deriving it. */
  vendor?: string;
  invoiceNumber?: string;
  invoiceDate?: string;
  total?: number | null;
  files?: InvoicePage[];
  locationName?: string;
  locationOptionId?: string;
  state?: ReceivingState;
  submittedBy?: string;
};

function parseJson<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function toReceivingRow(node: GenesisNode): ReceivingRow {
  const parsed = parseJson<AppliedItem[]>(getFieldValue(node, 'Received Items (JSON)', REC.items), []);
  const items: AppliedItem[] = Array.isArray(parsed)
    ? parsed
        .filter((item) => item && typeof item.lineId === 'string' && typeof item.quantity === 'number')
        .map((item) => ({
          lineId: item.lineId,
          stockId: typeof item.stockId === 'string' ? item.stockId : '',
          catalogId: typeof item.catalogId === 'string' ? item.catalogId : '',
          itemName: typeof item.itemName === 'string' ? item.itemName : '',
          sku: typeof item.sku === 'string' ? item.sku : '',
          quantity: item.quantity,
          unitPrice: typeof item.unitPrice === 'string' ? item.unitPrice : '',
          uom: typeof item.uom === 'string' ? item.uom : '',
          unit: item.unit === 'case' || item.unit === 'pack' || item.unit === 'each' ? item.unit : undefined,
          locationOptionId: typeof item.locationOptionId === 'string' ? item.locationOptionId : undefined,
          pending: item.pending === true,
          journaled: item.journaled === true,
        }))
    : [];
  const filesRaw = parseJson<InvoicePage[]>(getFieldValue(node, 'Invoice Files (JSON)', REC.files), []);
  return {
    rowId: node.id,
    documentId: getFieldValue(node, 'Document ID', REC.documentId) ?? '',
    approvedAt: getFieldValue(node, 'Approved At (HST)', REC.approvedAt) ?? '',
    approvedBy: getFieldValue(node, 'Approved By', REC.approvedBy) ?? '',
    items,
    createdAt: node.createdAt,
    vendor: getFieldValue(node, 'Vendor', REC.vendor) ?? '',
    invoiceNumber: getFieldValue(node, 'Invoice Number', REC.invoiceNumber) ?? '',
    invoiceDate: getFieldValue(node, 'Invoice Date', REC.invoiceDate) ?? '',
    total: numeric(getFieldValue(node, 'Invoice Total', REC.total) ?? ''),
    files: Array.isArray(filesRaw) ? filesRaw : [],
    locationName: getFieldValue(node, 'Receiving Location', REC.location) ?? '',
    locationOptionId: items.find((item) => item.locationOptionId)?.locationOptionId ?? '',
    state: receivingStateFromOption(getFieldValue(node, 'Approval State', REC.state) ?? ''),
    submittedBy: getFieldValue(node, 'Submitted By', REC.submittedBy) ?? '',
  };
}

/** The receiving records filed for one invoice Document ID, oldest first. */
async function findReceivingRows(documentId: string): Promise<ReceivingRow[]> {
  const clean = documentId.trim();
  if (!clean) return [];
  const rows = await getNodes(RECEIVING_PROJECT_ID);
  return rows
    .map(toReceivingRow)
    .filter((row) => row.documentId === clean)
    .sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
}

export type ApprovalState = {
  status: ApprovalStatus;
  receivingRecordId: string;
  receivedAt: string;
  receivedBy: string;
};

/**
 * The approval state of one invoice, read from its invoice row and from any receiving
 * record filed for it. A record with every line landed means the invoice is Received,
 * whatever the invoice row still says, so the screen and the history never disagree.
 */
export async function loadApprovalState(
  documentId: string,
  invoiceRowId?: string,
): Promise<ApprovalState> {
  const clean = documentId.trim();
  const empty: ApprovalState = {
    status: 'Pending Review',
    receivingRecordId: '',
    receivedAt: '',
    receivedBy: '',
  };
  if (!clean) return empty;

  const [invoiceRows, receiving] = await Promise.all([
    getNodes(INVOICES_PROJECT_ID) as Promise<GenesisNode[]>,
    findReceivingRows(clean),
  ]);
  const invoiceRow = invoiceRowId
    ? invoiceRows.find((node) => node.id === invoiceRowId)
    : invoiceRows.find(
        (node) => getFieldValue(node, 'Document ID', '/attributes/@invdi') === clean,
      );
  const stored = readApprovalStatus(
    invoiceRow ? getFieldValue(invoiceRow, 'Approval Status', INVOICE_APPROVAL.status) : '',
  );

  const complete = [...receiving].reverse().find((row) => row.items.length > 0 && row.items.every((item) => !item.pending));
  return {
    ...empty,
    status: complete ? 'Received' : stored,
    receivingRecordId: complete?.rowId ?? '',
    receivedAt: invoiceRow ? getFieldValue(invoiceRow, 'Received At (HST)', INVOICE_APPROVAL.receivedAt) ?? '' : '',
    receivedBy: invoiceRow ? getFieldValue(invoiceRow, 'Received By', INVOICE_APPROVAL.receivedBy) ?? '' : '',
  };
}

/* ── Approval status written back onto the invoice and its reading ── */

function assertWritten(result: { ignoredKeys: string[] }, what: string) {
  if (result.ignoredKeys.length > 0) {
    throw new Error(`The ${what} update was only partly saved (${result.ignoredKeys.join(', ')}). Try again.`);
  }
}

async function writeApprovalStatus(
  invoiceRowId: string | undefined,
  readingRowId: string | undefined,
  values: {
    status: ApprovalStatus;
    receivedBy?: string;
    receivedAt?: string;
    receivingRecordId?: string;
  },
): Promise<void> {
  const optionId = APPROVAL_OPTION[values.status];
  const invoiceFields: Record<string, string | number | boolean> = { [INVOICE_APPROVAL.status]: optionId };
  const readingFields: Record<string, string | number | boolean> = { [READING_APPROVAL.status]: optionId };

  if (values.receivedBy !== undefined) {
    invoiceFields[INVOICE_APPROVAL.receivedBy] = values.receivedBy;
    readingFields[READING_APPROVAL.receivedBy] = values.receivedBy;
  }
  if (values.receivedAt !== undefined) {
    invoiceFields[INVOICE_APPROVAL.receivedAt] = values.receivedAt;
    readingFields[READING_APPROVAL.receivedAt] = values.receivedAt;
  }
  if (values.receivingRecordId !== undefined) {
    invoiceFields[INVOICE_APPROVAL.receivingRecordId] = values.receivingRecordId;
    readingFields[READING_APPROVAL.receivingRecordId] = values.receivingRecordId;
  }

  if (invoiceRowId) {
    assertWritten(await updateNode(INVOICES_PROJECT_ID, invoiceRowId, invoiceFields), 'approval status');
  }
  if (readingRowId) {
    assertWritten(await updateNode(READINGS_PROJECT_ID, readingRowId, readingFields), 'approval status');
  }
}

/**
 * The durable transaction key for one landed receipt line: the receiving record id plus
 * the line id. Stable across retries, reopened records, duplicate scans and timeouts,
 * because both ids are fixed the moment the record is filed.
 */
function ledgerKeyForLine(recordId: string, lineId: string): string {
  return `${recordId}:${lineId}`;
}

/**
 * Journals every landed line to the perpetual ledger, idempotently, recording the
 * supplier, invoice number, receiving record id, HST receipt time, destination,
 * normalized quantity and UOM, actual wholesale line cost and extended cost, the
 * responsible user, and the durable transaction key.
 *
 * This never touches stock: it reads the already-landed lines and writes ledger rows.
 * A line whose journal write failed (or whose answer was lost to a timeout) keeps
 * `journaled` unset on the record, so the next approval pass retries the journal
 * without reapplying stock.
 *
 * Returns the number of lines journaled this pass, and a list of lines still pending.
 */
async function journalLandedLines(
  recordId: string,
  items: AppliedItem[],
  vendor: string,
  invoiceNumber: string,
  locationName: string,
  receivedBy: string,
  receivedAt: string,
): Promise<{ journaled: number; pending: AppliedItem[] }> {
  const pending: AppliedItem[] = [];
  let journaled = 0;
  for (const item of items) {
    if (item.pending) continue; // not landed: nothing to journal yet
    if (item.journaled) continue; // already durable
    const txnKey = ledgerKeyForLine(recordId, item.lineId);
    const unitCost = numeric(item.unitPrice);
    try {
      await appendLedgerEntry({
        type: 'Goods received',
        sku: item.sku,
        itemName: item.itemName,
        location: locationName || 'the location this invoice was received into',
        quantity: item.quantity,
        uom: item.uom || 'EA',
        unitCost,
        source: vendor ? `Supplier: ${vendor}` : 'Goods received',
        reference: invoiceNumber ? `Invoice ${invoiceNumber} · record ${recordId}` : `Record ${recordId}`,
        actor: receivedBy || 'Automation',
        notes: `Receiving record ${recordId}`,
        at: receivedAt,
        transactionKey: txnKey,
      });
      journaled += 1;
    } catch {
      // Journal write failed or timed out: leave it unset so the next pass retries.
      pending.push(item);
    }
  }
  return { journaled, pending };
}

/**
 * Marks an invoice as carrying a saved draft reading. Only ever moves it out of
 * Pending Review: an invoice already Received is never moved back.
 */
export async function markDraft(
  invoiceRowId: string | undefined,
  readingRowId: string | undefined,
  current: ApprovalStatus,
): Promise<void> {
  if (current === 'Received') return;
  await writeApprovalStatus(invoiceRowId, readingRowId, { status: 'Draft' });
}

/* ── Phase 2C crew submission (no stock movement) ── */

export type SubmitOutcome = {
  recordId: string;
  /** True when this invoice already carried a filed (submitted or approved) record. */
  alreadyFiled: boolean;
};

/**
 * Phase 2C stage one. A crew member files a goods-received receipt for management review.
 *
 * This NEVER moves stock and never writes a ledger row. It persists a durable receiving
 * record in "Awaiting approval", carrying the supplier, invoice number, receiving date and
 * location, the submitter, the submission time, every line (all still pending) with its
 * product identity, quantity and wholesale cost, and the total. The manager's approval
 * path ({@link approveAndReceive}) is the only code that turns those pending lines into
 * stock movements.
 *
 * A re-submission updates the existing record for the same document rather than filing a
 * second one, and never re-touches stock.
 */
export async function submitReceipt(input: {
  documentId: string;
  invoiceRowId?: string;
  readingRowId?: string;
  extraction: InvoiceExtraction;
  lines: ReviewLine[];
  pages: InvoicePage[];
  receivedBy: string;
  location: { optionId: string; name: string };
}): Promise<SubmitOutcome> {
  const documentId = input.documentId.trim();
  if (!documentId) throw new Error('This invoice has no Document ID, so it cannot be submitted.');
  if (!input.location.optionId) throw new Error('Choose the location this delivery goes to before submitting it.');

  const blocks = approvalBlockers(input.lines, []);
  if (blocks.length > 0) throw new Error(blocks[0]);

  const receivable = receivableLines(input.lines, []);
  if (receivable.length === 0) throw new Error('No line on this invoice has a quantity to submit.');

  const now = new Date().toISOString();

  /* Planned lines: the same identity a later approval will use, but nothing is landed yet
     and nothing is journaled. Every line is marked pending so the manager sees exactly
     what the crew claimed, and stock only moves when the manager approves. */
  const planned: AppliedItem[] = receivable.map(({ line, quantity }) => ({
    lineId: line.id,
    stockId: line.match.stockId,
    catalogId: line.match.catalogId ?? '',
    itemName: line.description,
    sku: line.sku,
    quantity: roundQuantity(quantity),
    unitPrice: line.unitPrice,
    uom: line.uom || 'EA',
    unit: line.match.unit,
    pending: true,
    locationOptionId: input.location.optionId,
  }));

  const receipts = await findReceivingRows(documentId);
  const existing = receipts[receipts.length - 1] ?? null;

  const base = recordBase({
    documentId,
    extraction: input.extraction,
    pages: input.pages,
    items: planned,
    receivedBy: input.receivedBy,
    approvedAt: now,
  });

  let recordId = '';
  if (existing) {
    const written = await updateNode(RECEIVING_PROJECT_ID, existing.rowId, {
      ...base,
      [REC.items]: JSON.stringify(planned),
      [REC.state]: RECEIVING_STATE_OPTION['Awaiting approval'],
      [REC.submittedBy]: input.receivedBy,
      [REC.submittedAt]: now,
      [REC.location]: input.location.name,
    });
    if (written.ignoredKeys.length > 0) {
      throw new Error('The receiving record could not be updated, so nothing was submitted. Try again.');
    }
    recordId = existing.rowId;
  } else {
    const created = await createNode(RECEIVING_PROJECT_ID, {
      ...base,
      [REC.items]: JSON.stringify(planned),
      [REC.state]: RECEIVING_STATE_OPTION['Awaiting approval'],
      [REC.submittedBy]: input.receivedBy,
      [REC.submittedAt]: now,
      [REC.location]: input.location.name,
    });
    if (created.id && created.ignoredKeys.length === 0) {
      recordId = created.id;
    } else {
      const found = (await findReceivingRows(documentId)).pop();
      if (!found) throw new Error('The receiving record could not be created. Try again.');
      recordId = found.rowId;
    }
  }

  /* The invoice itself stays at Draft / Pending Review until the manager posts stock:
     nothing is marked Received here, because no stock has moved. */
  await writeApprovalStatus(input.invoiceRowId, input.readingRowId, {
    status: 'Draft',
    receivedBy: input.receivedBy,
    receivedAt: now,
    receivingRecordId: recordId,
  });

  return { recordId, alreadyFiled: Boolean(existing) };
}

/* ── Approve & Receive ── */

function numeric(value: string): number | null {
  const clean = value.replace(/[^0-9.-]/g, '');
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundQuantity(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function hasContent(line: LineItem): boolean {
  return Boolean(line.description.trim() || line.quantity.trim());
}

/** Lines that will actually reach stock, in invoice order, in the unit their stock row counts. */
function receivableLines(
  lines: ReviewLine[],
  stock: StockItem[],
): Array<{ line: ReviewLine; quantity: number }> {
  return lines
    .filter((line) => hasContent(line) && !line.match.unmatched)
    .map((line) => ({ line, quantity: quantityInStockUnit(line, stock) }))
    .filter((entry): entry is { line: ReviewLine; quantity: number } => entry.quantity !== null && entry.quantity > 0);
}

/** Lines the crew chose to receive without a stock row, in invoice order. */
function unmatchedLines(lines: ReviewLine[]): ReviewLine[] {
  return lines.filter((line) => hasContent(line) && line.match.unmatched);
}

export type SkippedLine = { description: string; reason: string };

/**
 * Content lines that approval will pass over, with the reason, so the confirmation can
 * list them. Read only: it does the same checks as the approval and changes nothing.
 */
export function skippedLines(lines: ReviewLine[], stock: StockItem[] = []): SkippedLine[] {
  return lines
    .filter((line) => hasContent(line) && !line.match.stockId && !line.match.catalogId)
    .map((line) => ({
      description:
        line.description || (line.match.noneDescription ?? '').trim() || line.sku || 'Unnamed line',
      reason: line.match.unmatched ? 'flagged as not stocked' : 'not matched to a product',
    }));
}

/** The problems that stop an approval. Empty means it can go ahead. */
export function approvalBlockers(lines: ReviewLine[], stock: StockItem[] = []): string[] {
  const problems: string[] = [];
  if (!lines.some(hasContent)) {
    return ['There are no line items to receive.'];
  }
  lines.forEach((line, index) => {
    if (!hasContent(line)) return;
    if (line.match.unmatched) {
      /* A line passed over leaves no stock row and no trace of what it was, so the crew
         has to say what the item is before the invoice can count as received. */
      const said = line.description.trim() || (line.match.noneDescription ?? '').trim();
      if (!said) {
        problems.push(
          `Line ${index + 1} is marked "No stock record" but does not say what the item is. Describe it, so a product can be added later.`,
        );
      }
      return;
    }
    if (!line.match.stockId && !line.match.catalogId) {
      problems.push(`Line ${index + 1} (${line.description || 'no description'}) is not matched to a stock item, and is not flagged.`);
      return;
    }
    const quantity = numeric(line.quantity);
    if (quantity === null || quantity <= 0) {
      problems.push(`Line ${index + 1} (${line.description || 'no description'}) has no quantity to receive.`);
      return;
    }
    const printed = unitForLine(line);
    if (quantityInStockUnit(line, stock) === null) {
      problems.push(
        printed === 'case'
          ? `Line ${index + 1} (${line.description || 'no description'}) is counted in cases but nothing states how many units a case holds, so count it in packs or units.`
          : `Line ${index + 1} (${line.description || 'no description'}) is counted in ${UNIT_WORD[printed]}s but the catalog does not state the pack size, so count it in units.`,
      );
    }
  });
  return problems;
}

/** The lines still waiting for a product, so the screen can nudge before approval. */
export function unmatchedCount(lines: ReviewLine[]): number {
  return lines.filter((line) => hasContent(line) && !line.match.unmatched && !line.match.stockId).length;
}

export type ApprovalOutcome = {
  recordId: string;
  unitsApplied: number;
  linesApplied: number;
  alreadyReceived: boolean;
  /** Products the crew chose to receive without a stock row. */
  skipped: string[];
  /** Stock rows opened from the catalog on this approval, because none existed yet. */
  created: string[];
};

/** The unit a line's printed quantity is counted in. */
export function unitForLine(line: ReviewLine): QuantityUnit {
  return line.match.unit ?? billedUnit(line.uom);
}

/** The conversion for a line, read from the catalog product it was matched to. */
export function packInfoForLine(line: ReviewLine, stock: StockItem[]): PackInfo {
  const product = catalogProductById(line.match.catalogId);
  if (product) return product.packInfo;
  const item = stock.find((row) => row.rowId === line.match.stockId);
  return item ? { perCase: item.perCase, perPack: item.perPack } : { perCase: null, perPack: null };
}

/**
 * What a line adds, in the unit its stock row counts. Null when the printed quantity
 * cannot be turned into that unit exactly, so the crew is asked instead of guessed at.
 */
export function quantityInStockUnit(line: ReviewLine, stock: StockItem[]): number | null {
  const printed = numeric(line.quantity);
  if (printed === null || printed <= 0) return null;
  const unit = unitForLine(line);
  /* "Units" always means units of the stocked item, so it needs no pack math. Only a
     case or pack reading is multiplied, and only when the catalog states the count. */
  if (unit === 'each') return roundQuantity(printed);
  const info = packInfoForLine(line, stock);
  const converted = unitsFromQuantity(printed, unit, info);
  return converted === null ? null : roundQuantity(converted);
}

function recordBase(input: {
  documentId: string;
  extraction: InvoiceExtraction;
  pages: InvoicePage[];
  items: AppliedItem[];
  receivedBy: string;
  approvedAt: string;
}): Record<string, string | number | boolean> {
  const landed = input.items.filter((item) => !item.pending);
  const units = roundQuantity(landed.reduce((sum, entry) => sum + entry.quantity, 0));
  const total = numeric(input.extraction.totals.total);
  const titleParts = [input.extraction.vendor || 'Invoice', input.extraction.invoiceNumber].filter(Boolean);
  return {
    '/text': `Received: ${titleParts.join(' · ')} · ${input.documentId}`,
    [REC.documentId]: input.documentId,
    [REC.vendor]: input.extraction.vendor,
    [REC.invoiceNumber]: input.extraction.invoiceNumber,
    [REC.invoiceDate]: input.extraction.invoiceDate,
    [REC.lines]: landed.length,
    [REC.units]: units,
    [REC.approvedBy]: input.receivedBy,
    [REC.approvedAt]: input.approvedAt,
    [REC.files]: JSON.stringify(input.pages),
    [REC.items]: JSON.stringify(input.items),
    ...(total !== null ? { [REC.total]: total } : {}),
  };
}

/*
 * One approval pass writes each stock row once and each record once. Neither write is a
 * compare-and-set, and a request whose answer is lost may still have landed, so nothing
 * here is retried automatically: a failed pass is reported and the crew presses the button
 * again. Repeats are kept from doubling the quantity by the claims below, not by retries.
 */

/** True when the row already names this receipt (and only ever this receipt). */
function rowOwnedBy(lastRecordId: string, recordId: string): boolean {
  const raw = lastRecordId.trim();
  if (!raw) return true;
  const claim = readClaim(raw);
  if (claim) return claim.recordId === recordId || flatten(claim.recordId) === flatten(recordId);
  return legacyRecordId(raw) === flatten(recordId) || flatten(raw) === flatten(recordId);
}

/**
 * What one line already holds on one stock row. A claim left by an earlier run of this
 * same receipt counts, whether that run finished or was cut off between the stock write
 * and the record write, so the line is never added twice.
 */
function lineClaimed(lastRecordId: string, lineId: string, recordId: string): number {
  const claim = readClaim(lastRecordId);
  if (!claim) return 0;
  if (claim.recordId !== recordId && flatten(claim.recordId) !== flatten(recordId)) return 0;
  return roundQuantity(claim.claims[claimKey(lineId)] ?? 0);
}

/**
 * Applies an approved invoice to stock, once.
 *
 * Every line is filed on the receiving record first, with nothing landed. Then each line is
 * moved: its stock row takes the quantity and this receipt's claim on it in one update, and
 * only after that update answers is the line marked landed on the record. A repeat approval
 * skips landed lines, and a line whose claim is already on its row is finished on the record
 * instead of added again.
 */
export async function approveAndReceive(input: {
  documentId: string;
  invoiceRowId?: string;
  readingRowId?: string;
  extraction: InvoiceExtraction;
  lines: ReviewLine[];
  pages: InvoicePage[];
  receivedBy: string;
  stock: StockItem[];
  /**
   * The stock location this delivery lands in. One delivery goes one place, so the crew
   * chooses it once and every line of the invoice follows it.
   */
  location: { optionId: string; name: string };
  /**
   * Phase 2C: the authenticated manager identity performing the final approval. When
   * present, the receiving record records it as the approver and the workflow state
   * advances through Processing to Approved and reconciled (or Reconciliation required on
   * failure). Left absent for a plain re-run, state is left untouched.
   */
  approvedByManager?: string;
}): Promise<ApprovalOutcome> {
  const documentId = input.documentId.trim();
  if (!documentId) throw new Error('This invoice has no Document ID, so it cannot be received.');
  if (!input.location.optionId) throw new Error('Choose the location this delivery goes to before receiving it.');

  const blocks = approvalBlockers(input.lines, input.stock);
  if (blocks.length > 0) throw new Error(blocks[0]);

  const receivable = receivableLines(input.lines, input.stock);
  if (receivable.length === 0) throw new Error('No line on this invoice has a quantity to receive.');
  const skipped = unmatchedLines(input.lines).map(
    (line) => line.description || (line.match.noneDescription ?? '').trim() || 'Unnamed line',
  );

  const receipts = await findReceivingRows(documentId);
  const existing = receipts[receipts.length - 1] ?? null;

  /**
   * Where this receipt lands. A record that already holds landed lines fixes the location
   * for good: a retry can never move the same invoice into a second vessel's stock.
   */
  const recordedLocations = new Set(
    (existing?.items ?? [])
      .map((item) => item.locationOptionId ?? '')
      .filter((value) => value.length > 0),
  );
  /* A retry lands where the record already claims, pending lines included: a run that
     stopped after claiming a line but before writing it as landed must not move the
     same invoice into a second location on the next attempt. */
  const recordLocation = recordedLocations.size === 1 ? [...recordedLocations][0] : '';
  if (recordedLocations.size > 1) {
    throw new Error(
      'This invoice record already names more than one location, so it cannot be finished safely. Check Inventory Stock for the lines already received, then continue with that location.',
    );
  }
  if (recordLocation && recordLocation !== input.location.optionId) {
    const already = locationNameForOption(recordLocation);
    throw new Error(
      `This invoice was already received into ${already}, so it cannot be received into ${input.location.name} as well. Choose ${already} to finish it, or check Inventory Stock first.`,
    );
  }
  const landingOptionId = recordLocation || input.location.optionId;

  /* Every line already landed: report it and change nothing. */
  const landedLines = new Set(
    (existing?.items ?? []).filter((item) => !item.pending).map((item) => item.lineId),
  );
  const pending = receivable.filter((entry) => !landedLines.has(entry.line.id));

  /* Every line already landed. Only the invoice's own status is filled in: a row whose
     claim is still being applied is never counted here, because its quantity may not have
     been saved and the lines are re-checked against their claims below. The record has to
     name more lines than can be pending, or a reading whose matches changed after a saved
     approval would pass as finished without the new lines ever being checked. */
  const namedLines = new Set((existing?.items ?? []).map((item) => item.lineId));
  const coversPending = receivable.every((entry) => namedLines.has(entry.line.id));
  if (existing && coversPending && landedLines.size > 0 && pending.length === 0) {
    /* The invoice is already fully received, but a landed line whose journal write never
       stuck still needs its ledger row. Recover it here, idempotently, without touching
       stock: reopening a finished record must never increase inventory, only complete the
       journal it already half-wrote. */
    const landedForJournal = (existing.items ?? []).filter((item) => !item.pending);
    const journalResult = await journalLandedLines(
      existing.rowId,
      landedForJournal,
      input.extraction.vendor,
      input.extraction.invoiceNumber,
      locationNameForOption(landingOptionId),
      existing.approvedBy || input.receivedBy,
      existing.approvedAt || new Date().toISOString(),
    );
    /* Persist the journaled flag for every line whose row now exists so a later reopen
       only re-checks the markers that are still unset. Best-effort like the main path:
       a failed flag write is harmless because the next pass finds the row by key. */
    if (journalResult.journaled > 0) {
      const journaledByLine = new Set(
        landedForJournal
          .filter((entry) => !journalResult.pending.some((p) => p.lineId === entry.lineId))
          .map((entry) => entry.lineId),
      );
      const itemsToPersist = (existing.items ?? []).map((entry) =>
        journaledByLine.has(entry.lineId) ? { ...entry, journaled: true } : entry,
      );
      try {
        await updateNode(RECEIVING_PROJECT_ID, existing.rowId, {
          [REC.items]: JSON.stringify(itemsToPersist),
        });
      } catch {
        /* Idempotent on retry: the ledger rows already exist. */
      }
    }

    await writeApprovalStatus(input.invoiceRowId, input.readingRowId, {
      status: 'Received',
      receivedBy: existing.approvedBy || input.receivedBy,
      receivedAt: existing.approvedAt || undefined,
      receivingRecordId: existing.rowId,
    });
    return {
      recordId: existing.rowId,
      unitsApplied: 0,
      linesApplied: 0,
      alreadyReceived: true,
      skipped,
      created: [],
    };
  }

  /* A line matched to a catalog product the stock list does not carry yet gets its stock
     row now, at approval: that is the first moment the product is known to have arrived.
     The group key stays the catalog product, so a second approval finds the row by SKU
     instead of opening another one. */
  const groups = new Map<string, { items: AppliedItem[]; product: CatalogProduct | null }>();
  const stockByKey = new Map(input.stock.map((item) => [item.rowId, item]));

  for (const { line, quantity } of pending) {
    const product = catalogProductById(line.match.catalogId);
    const stockRow = line.match.stockId ? stockByKey.get(line.match.stockId) ?? null : null;
    /* Grouped by PRODUCT, not by row: stock is kept per location, so one product's lines
       belong on one row at the chosen location however the match was made. */
    const skuKey = exactSku(stockRow?.sku || product?.sku || line.sku);
    const key = skuKey
      ? `sku:${skuKey}`
      : product
        ? `catalog:${product.rowId}`
        : line.match.stockId
          ? `row:${line.match.stockId}`
          : '';
    if (!key) continue;
    const entry: AppliedItem = {
      lineId: line.id,
      stockId: line.match.stockId,
      catalogId: line.match.catalogId ?? '',
      itemName: stockRow?.name ?? product?.description ?? line.description,
      sku: stockRow?.sku || product?.sku || line.sku,
      quantity,
      unitPrice: line.unitPrice,
      uom: line.uom || stockRow?.uom || 'EA',
      unit: line.match.unit,
      /* A planned line starts out NOT landed. The record always names the lines this
         receipt is allowed to take, and a line only reads as landed once its stock row
         holds the quantity this receipt added for it. */
      pending: true,
      locationOptionId: landingOptionId,
    };
    const group = groups.get(key);
    if (group) group.items.push(entry);
    else groups.set(key, { items: [entry], product: stockRow ? null : product });
  }

  const now = new Date().toISOString();
  const plannedAll = [
    ...(existing?.items ?? []),
    ...Array.from(groups.values()).flatMap((group) => group.items),
  ];
  let recordId = existing?.rowId ?? '';

  /* The record names every line this receipt is allowed to take, all still un-landed,
     before any stock moves: a stopped run leaves a record that says what it was doing. */
  if (recordId) {
    const written = await updateNode(RECEIVING_PROJECT_ID, recordId, {
      [REC.items]: JSON.stringify(plannedAll),
    });
    if (written.ignoredKeys.length > 0) {
      throw new Error('The receiving record could not be updated, so stock was not changed. Try again.');
    }
  } else {
    const created = await createNode(
      RECEIVING_PROJECT_ID,
      recordBase({ documentId, extraction: input.extraction, pages: input.pages, items: plannedAll, receivedBy: input.receivedBy, approvedAt: now }),
    );
    if (created.id && created.ignoredKeys.length === 0) {
      recordId = created.id;
    } else {
      // The record may still have landed. Look for it before reporting failure, so a
      // retry updates that record instead of filing a second one for this invoice.
      const found = (await findReceivingRows(documentId)).pop();
      if (!found) {
        throw new Error('The receiving record could not be created, so stock was not changed. Try again.');
      }
      recordId = found.rowId;
    }
  }

  /* Phase 2C: a manager approval marks the record Processing while stock moves, so the
     approval queue can hold the next record until this one settles. This is durable state,
     not a browser flag. */
  if (input.approvedByManager) {
    try {
      await updateNode(RECEIVING_PROJECT_ID, recordId, {
        [REC.state]: RECEIVING_STATE_OPTION.Processing,
        [REC.approvedByManager]: input.approvedByManager,
        [REC.approvedAtManager]: new Date().toISOString(),
      });
    } catch {
      /* State mark is best-effort; the stock and journal writes below carry the real
         protection. A failure here never prevents posting. */
    }
  }

  /* The landed entries are written to the record once, after the stock moves, so a row
     that took a quantity and its claim never sits beside a record that denies it. */
  let needsSave = false;
  const failures: string[] = [];
  const createdRows: string[] = [];
  const landed = new Map<string, AppliedItem>();
  for (const item of existing?.items ?? []) {
    if (!item.pending) landed.set(item.lineId, item);
  }

  for (const group of groups.values()) {
    const groupItems = group.items;
    const lead = groupItems[0];
    const add = roundQuantity(groupItems.reduce((sum, entry) => sum + entry.quantity, 0));

    let stockId = '';
    try {
      /* The row this delivery lands on is this product AT THE CHOSEN LOCATION. A product
         may already be stocked on another vessel; that row is a different shelf and is
         never touched by this receipt. A row with no location is never assumed to be it. */
      const wantedSku = exactSku(lead.sku || group.product?.sku || '');
      const rowsNow = (await getNodes(STOCK_PROJECT_ID)).map(toStockItem);
      const existingAtLocation =
        wantedSku.length > 0
          ? rowsNow.find(
              (row) =>
                row.sku.length > 0 &&
                exactSku(row.sku) === wantedSku &&
                row.locationOptionId === landingOptionId,
            ) ?? null
          : null;

      if (existingAtLocation) {
        stockId = existingAtLocation.rowId;
      } else {
        const product = group.product;
        const name = lead.itemName || product?.description || '';
        const sku = lead.sku || product?.sku || '';
        if (!name) {
          failures.push(lead.itemName || 'a line with no product name');
          continue;
        }
        /* The location arrives as an option id; the row is titled with the name a crew
           member reads on the shelf, so the two never disagree. */
        const opened = await createNode(STOCK_PROJECT_ID, {
          '/text': `${name} — ${locationNameForOption(landingOptionId)}`,
          [S.itemName]: name,
          [S.sku]: sku,
          [S.location]: landingOptionId,
          [S.uom]: lead.uom || 'EA',
          [S.quantity]: 0,
        });
        if (!opened.id || opened.ignoredKeys.length > 0) {
          failures.push(name);
          continue;
        }
        stockId = opened.id;
        createdRows.push(`${name} at ${locationNameForOption(landingOptionId)}`);
      }
      groupItems.forEach((entry) => {
        entry.stockId = stockId;
      });

      /* Read the row fresh, before writing it: what it already holds decides both whether
         this receipt may touch it and how much of the line is still owed. */
      const fresh = (await getNodes(STOCK_PROJECT_ID)).find((node) => node.id === stockId);
      const holder = fresh ? toStockItem(fresh) : null;
      if (!holder) {
        failures.push(lead.itemName);
        continue;
      }

      /* A row taken by another receipt belongs to that receipt: none of this receipt's
         lines are on it, so this line is not applied and the crew checks stock instead. */
      if (holder.lastRecordId && !rowOwnedBy(holder.lastRecordId, recordId)) {
        throw new Error(
          `${lead.itemName} was already received into stock by another receipt. This line was not applied. Check Inventory Stock before receiving this invoice again.`,
        );
      }

      const outstanding = groupItems.reduce(
        (sum, entry) => sum + Math.max(0, entry.quantity - lineClaimed(holder.lastRecordId, entry.lineId, recordId)),
        0,
      );
      const lineAdd = roundQuantity(Math.min(outstanding, add));

      /* A row that already carries history keeps it. The receiving update below writes
         quantity and its claims in one go, so the count and usage history this product
         has built up at this location must be carried across unchanged, or a delivery
         would erase the very adjustments the dashboard reports. */
      const historyFields: Record<string, string | number | boolean> = {};
      const countsRaw = getFieldValue(fresh!, 'Count History (JSON)', '/attributes/@stkcf');
      const usageRaw = getFieldValue(fresh!, 'Usage History (JSON)', '/attributes/@stkut');
      const countedAt = getFieldValue(fresh!, 'Last Counted At (HST)', '/attributes/@stkcc');
      const countedBy = getFieldValue(fresh!, 'Counted By', '/attributes/@stkcb');
      const lastUsedAt = getFieldValue(fresh!, 'Last Used At (HST)', '/attributes/@stkuh');
      const lastUsedFor = getFieldValue(fresh!, 'Last Used For', '/attributes/@stkuc');
      const reorderNote = getFieldValue(fresh!, 'Reorder Note', '/attributes/@stkrd');
      if (countsRaw) historyFields['/attributes/@stkcf'] = countsRaw;
      if (usageRaw) historyFields['/attributes/@stkut'] = usageRaw;
      if (countedAt) historyFields['/attributes/@stkcc'] = countedAt;
      if (countedBy) historyFields['/attributes/@stkcb'] = countedBy;
      if (lastUsedAt) historyFields['/attributes/@stkuh'] = lastUsedAt;
      if (lastUsedFor) historyFields['/attributes/@stkuc'] = lastUsedFor;
      if (reorderNote) historyFields['/attributes/@stkrd'] = reorderNote;
      const reorderPoint = getFieldNumber(fresh!, 'Reorder Point', '/attributes/@stkro');
      if (reorderPoint !== null) historyFields['/attributes/@stkro'] = reorderPoint;

      if (lineAdd > 0) {
        /* A row may only be moved by the receipt that last moved it. When that receipt is
           still being applied, this read is the only check there is: two crew members
           approving at the same moment can both read the same quantity, so the second
           write wins. Nothing in this file makes that atomic. */
        const current = readClaim(holder.lastRecordId);
        const nextClaims: Record<string, number> = { ...(current?.claims ?? {}) };
        groupItems.forEach((entry) => {
          nextClaims[claimKey(entry.lineId)] = entry.quantity;
        });
        const claim: RowClaim = { recordId, status: 'C', claims: nextClaims };

        /* The new quantity and this receipt's claims on it travel in ONE update, so a row
           never holds a quantity whose claim was not saved beside it. */
        const fields: Record<string, string | number | boolean> = {
          ...historyFields,
          [S.quantity]: roundQuantity(holder.quantity + lineAdd),
          [S.lastVendor]: input.extraction.vendor,
          [S.lastReceivedAt]: now,
          [S.lastDocumentId]: documentId,
          [S.lastRecordId]: writeClaim(claim),
        };
        const unitCost = numeric(lead.unitPrice);
        if (unitCost !== null) fields[S.lastUnitCost] = unitCost;
        if (lead.sku) fields[S.sku] = lead.sku;
        if (lead.uom) fields[S.uom] = lead.uom;

        const written = await updateNode(STOCK_PROJECT_ID, stockId, fields);
        if (written.ignoredKeys.length > 0) {
          failures.push(lead.itemName);
          continue;
        }
      }
      needsSave = true;
    } catch (reason) {
      if (reason instanceof Error && reason.message.includes('another receipt')) throw reason;
      failures.push(lead.itemName);
      // Not applied: these lines stay un-landed on the record, so a later approval retries them.
      continue;
    }

    groupItems.forEach((entry) => landed.set(entry.lineId, { ...entry, pending: false }));
  }

  /* One record write names every landed line, its units and its count. Stock already
     moved, so a failure here is reported as "press again": the row carries this receipt's
     claim for every line it took, and those are never added to stock a second time. */
  if (needsSave && landed.size > 0) {
    try {
      assertWritten(
        await updateNode(RECEIVING_PROJECT_ID, recordId, {
          [REC.items]: JSON.stringify(Array.from(landed.values())),
          [REC.lines]: landed.size,
          [REC.units]: roundQuantity(Array.from(landed.values()).reduce((sum, entry) => sum + entry.quantity, 0)),
        }),
        'receiving record',
      );
    } catch {
      throw new Error(
        `Stock was updated, but the receiving record did not save it. Press Approve & Receive again to finish the record: lines this receipt already took are not added to stock a second time.`,
      );
    }
    /* The record now holds every landed line, so this receipt's rows are marked settled.
       The marker only changes what the screen says about an interrupted approval; leaving
       one behind would make the next receipt on that row look unfinished. A miss here is
       harmless, so it never fails the approval. */
    try {
      const settled = new Map<string, string>();
      for (const entry of landed.values()) {
        if (entry.stockId && !settled.has(entry.stockId)) {
          const node = (await getNodes(STOCK_PROJECT_ID)).find((row) => row.id === entry.stockId);
          const current = node ? toStockItem(node) : null;
          const claim = current ? readClaim(current.lastRecordId) : null;
          if (current && claim && claim.recordId === recordId) settled.set(entry.stockId, JSON.stringify({ ...claim, status: 'V' as const }));
        }
      }
      for (const [stockId, raw] of settled) {
        const claim = JSON.parse(raw) as RowClaim;
        await updateNode(STOCK_PROJECT_ID, stockId, { [S.lastRecordId]: writeClaim(claim) });
      }
    } catch {
      /* Only a status marker: the claim itself is already saved. */
    }
  }

  if (failures.length > 0) {
    if (input.approvedByManager) {
      try {
        await updateNode(RECEIVING_PROJECT_ID, recordId, {
          [REC.state]: RECEIVING_STATE_OPTION['Partially processed'],
          [REC.discrepancies]: JSON.stringify(
            failures.map((name) => `Line "${name}" could not update its stock row.`),
          ),
        });
      } catch {
        /* Best-effort state mark. */
      }
    }
    throw new Error(
      `${landed.size} of ${plannedAll.length} lines were received. ${failures.slice(0, 3).join(', ')} could not be updated. Press Approve & Receive again: lines already received will be skipped.`,
    );
  }

  /* Journal every landed line to the perpetual ledger, idempotently. This runs after the
     stock safely landed and the record holds the landed lines, so a journal write that
     fails here is recovered on the next approval pass without reapplying stock. Never
     journal before stock lands: a purchase order or order confirmation alone never writes
     a ledger row, and this is also why no such document can change inventory. */
  const landedItems = Array.from(landed.values());
  const locationName = locationNameForOption(landingOptionId);
  const journalResult = await journalLandedLines(
    recordId,
    landedItems,
    input.extraction.vendor,
    input.extraction.invoiceNumber,
    locationName,
    input.receivedBy,
    now,
  );

  /* Persist which lines are now journaled, so the next pass recovers only the rest. A
     line that landed but whose journal row did not stick stays `journaled: false`, and a
     line whose ledger row already exists (retry after timeout) returns as already posted
     and is marked journaled here too. */
  if (journalResult.journaled > 0) {
    const journaledByLine = new Map(
      landedItems
        .filter((entry) => !journalResult.pending.some((p) => p.lineId === entry.lineId))
        .map((entry) => [entry.lineId, entry]),
    );
    const itemsToPersist = Array.from(landed.values()).map((entry) =>
      journaledByLine.has(entry.lineId) ? { ...entry, journaled: true } : entry,
    );
    try {
      await updateNode(RECEIVING_PROJECT_ID, recordId, {
        [REC.items]: JSON.stringify(itemsToPersist),
      });
    } catch {
      /* The journal rows already exist; persisting the journaled flag is best-effort. If it
         fails, the next pass re-checks each key, finds the row, and succeeds idempotently. */
    }
  }

  const alreadyLanded = new Set(
    (existing?.items ?? []).filter((item) => !item.pending).map((item) => item.lineId),
  );
  const freshLines = Array.from(landed.values()).filter((entry) => !alreadyLanded.has(entry.lineId));
  const unitsApplied = roundQuantity(freshLines.reduce((sum, entry) => sum + entry.quantity, 0));

  await writeApprovalStatus(input.invoiceRowId, input.readingRowId, {
    status: 'Received',
    receivedBy: input.receivedBy,
    receivedAt: now,
    receivingRecordId: recordId,
  });

  /* Phase 2C: only after the invoice is Received (stock moved and journal written) does
     the record read "Approved and reconciled". If any line was skipped but still pending,
     it is instead "Partially processed". */
  if (input.approvedByManager) {
    const finalState = pending.length === 0 ? 'Approved and reconciled' : 'Partially processed';
    try {
      await updateNode(RECEIVING_PROJECT_ID, recordId, {
        [REC.state]: RECEIVING_STATE_OPTION[finalState],
      });
    } catch {
      /* Best-effort state mark: stock and journal are already durable. */
    }
  }

  return {
    recordId,
    unitsApplied,
    linesApplied: freshLines.length,
    alreadyReceived: false,
    skipped,
    created: createdRows,
  };
}

/** The receiving record filed for an invoice, or null. Read only, for the history screen. */
export async function findReceivingRecord(
  documentId: string,
): Promise<{ rowId: string; approvedAt: string; units: number } | null> {
  const row = (await findReceivingRows(documentId)).pop();
  if (!row) return null;
  return {
    rowId: row.rowId,
    approvedAt: row.approvedAt,
    units: roundQuantity(
      row.items.filter((item) => !item.pending).reduce((sum, item) => sum + item.quantity, 0),
    ),
  };
}

/** A single receiving record by its own id, for the management approval queue. */
export async function findReceivingRecordById(recordId: string): Promise<ReceivingRow | null> {
  if (!recordId.trim()) return null;
  const rows = await getNodes(RECEIVING_PROJECT_ID);
  const node = rows.find((row) => row.id === recordId);
  return node ? toReceivingRow(node) : null;
}

/** The ReviewLine reconstruction used to re-post a previously filed record. */
function reviewLineFromApplied(item: AppliedItem): ReviewLine {
  return {
    id: item.lineId,
    description: item.itemName,
    sku: item.sku,
    quantity: item.quantity > 0 ? String(item.quantity) : '',
    uom: item.uom,
    unitPrice: item.unitPrice,
    extendedTotal: '',
    page: '',
    uncertain: [],
    source: '',
    match: {
      stockId: item.stockId,
      catalogId: item.catalogId,
      flagged: false,
      unmatched: false,
      unit: item.unit ?? 'each',
    },
  };
}

/**
 * Phase 2C stage two. The ONLY stock-changing entry point left to the manager: reads the
 * already-filed, still-pending receiving record, reconstructs its lines and posts stock
 * with the same claims-and-journal engine the crew approval used to, then advances the
 * receipt through Processing to "Approved and reconciled" (or "Partially processed").
 *
 * It never re-saves the scanned invoice pages (they are read back from the record), never
 * re-touches a line that already landed (claims dedupe it), and records the manager as the
 * approver. The manager identity is the authenticated user's name/email supplied by the
 * queue screen; it is a durable audit value, not a server role check.
 */
export async function approvePost(
  recordId: string,
  managerIdentity: string,
): Promise<ApprovalOutcome & { state: ReceivingState }> {
  const row = await findReceivingRecordById(recordId);
  if (!row) throw new Error('This receiving record no longer exists. Refresh the queue.');

  const pendingItems = row.items.filter((item) => item.pending);
  if (pendingItems.length === 0) {
    /* Nothing left to post: the record is already fully landed. Report it as received. */
    return {
      recordId: row.rowId,
      unitsApplied: 0,
      linesApplied: 0,
      alreadyReceived: true,
      skipped: [],
      created: [],
      state: 'Approved and reconciled',
    };
  }

  const stock = await listStock();
  const lines = pendingItems.map(reviewLineFromApplied);

  /* The approve engine reads only vendor, invoice number, invoice date and the printed
     total; the scanned pages are already attached to the record, so nothing else is
     re-derived or re-saved. */
  const extraction: InvoiceExtraction = {
    version: 1,
    documentId: row.documentId,
    vendor: row.vendor ?? '',
    invoiceNumber: row.invoiceNumber ?? '',
    invoiceDate: row.invoiceDate ?? '',
    currency: '',
    lineItems: lines,
    totals: { subtotal: '', tax: '', otherCharges: '', total: row.total != null ? String(row.total) : '' },
    notes: '',
    sourceUrl: '',
    readAt: '',
    readBy: '',
    reviewedAt: row.approvedAt || '',
    reviewedBy: row.approvedBy || '',
  };

  const locationOptionId = row.locationOptionId || '';
  const outcome = await approveAndReceive({
    documentId: row.documentId,
    extraction,
    lines,
    pages: row.files ?? [],
    receivedBy: row.approvedBy || row.submittedBy || managerIdentity,
    stock,
    location: { optionId: locationOptionId, name: row.locationName || locationNameForOption(locationOptionId) },
    approvedByManager: managerIdentity,
  });

  /* Post-approval integrity verification: the record may only read "Approved and
     reconciled" when every landed line actually has its durable ledger journal row. A
     journal write that failed silently would otherwise leave "Approved and reconciled"
     beside a missing ledger row, so re-check here and demote to "Reconciliation required"
     (which blocks further stock posting) when verification fails. */
  const missingJournal = await journalGapsForRecord(recordId);
  if (missingJournal.length > 0) {
    try {
      await updateNode(RECEIVING_PROJECT_ID, recordId, {
        [REC.state]: RECEIVING_STATE_OPTION['Reconciliation required'],
        [REC.discrepancies]: JSON.stringify(missingJournal),
      });
    } catch {
      /* Best-effort: a failed state write does not post stock. */
    }
  }

  const after = await findReceivingRecordById(recordId);
  return { ...outcome, state: after?.state ?? 'Approved and reconciled' };
}

/** The landed lines of a record whose ledger journal row is missing, by transaction key. */
async function journalGapsForRecord(recordId: string): Promise<string[]> {
  const row = await findReceivingRecordById(recordId);
  if (!row) return [];
  const landed = row.items.filter((item) => !item.pending);
  if (landed.length === 0) return [];
  const gaps: string[] = [];
  for (const item of landed) {
    const key = ledgerKeyForLine(recordId, item.lineId);
    const existing = await findLedgerRowByKey(key);
    if (!existing) {
      gaps.push(`Line "${item.itemName || item.sku || item.lineId}" has no ledger journal row under ${key}.`);
    }
  }
  return gaps;
}
