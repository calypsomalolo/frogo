import { listStockRows, type StockRow } from './inventoryStock';
import { listCatalogProducts, type CatalogProduct } from './inventoryCatalog';
import { listApprovedReceipts, type ReceiptLine } from './inventoryLedgerReconcile';
import { locationNameForOption } from './inventoryReceiving';
import { listLedgerRows, type LedgerRow } from './inventoryLedger';
import { formatHst } from './inventoryInvoices';

/* Inventory reporting engine. Read-only: it composes the stock, catalog, receiving
   and ledger sources into reports. It never writes, never corrects existing records, and
   never invents a cost, category, quantity or balance that the data does not state. */

export const COMPANY_NAME = 'Idle Wild Charters, Inc.';

export type ReportKind =
  | 'current-inventory'
  | 'receiving'
  | 'physical-count'
  | 'movement'
  | 'purchasing';

export const REPORT_KINDS: { id: ReportKind; label: string; hint: string }[] = [
  { id: 'current-inventory', label: 'Current Inventory', hint: 'On-hand quantity and valuation by location' },
  { id: 'receiving', label: 'Inventory Receiving', hint: 'Goods received, by supplier and invoice' },
  { id: 'physical-count', label: 'Physical Inventory Count', hint: 'Most recent recorded count per product' },
  { id: 'movement', label: 'Inventory Movement', hint: 'Opening, receipts, deductions, adjustments and closing' },
  { id: 'purchasing', label: 'Purchasing Summary', hint: 'Spend by supplier, product and month' },
];

export type DateRange = {
  from?: string | null;
  to?: string | null;
};

export type ReportFilters = {
  supplier?: string | null;
  category?: string | null;
  location?: string | null;
};

/* A single missing-value marker: the report UI renders it as "Unavailable", and totals
   that include it are flagged as incomplete rather than silently priced. */
export const UNAVAILABLE = 'Unavailable';

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function money(value: number | null | undefined): string {
  if (value == null) return '—';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function inRange(iso: string | null | undefined, range: DateRange): boolean {
  if (!iso) return false;
  if (!range.from && !range.to) return true;
  const t = parseTime(iso);
  if (!t) return false;
  if (range.from) {
    const from = parseTime(range.from);
    if (from && t < from) return false;
  }
  if (range.to) {
    const to = parseTime(range.to);
    if (to && t > to) return false;
  }
  return true;
}

function parseTime(iso: string): number | null {
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

function sameSku(a: string, b: string): boolean {
  return a.trim() && b.trim() && a.trim().toLowerCase() === b.trim().toLowerCase();
}

/* ── Shared joins ── */

type StockEnriched = StockRow & { catalog: CatalogProduct | null; supplier: string };

async function loadStock(): Promise<StockEnriched[]> {
  const [stock, catalog] = await Promise.all([listStockRows(), listCatalogProducts()]);
  return stock.map((row) => {
    const cat = catalog.find((c) => sameSku(c.sku, row.sku)) || null;
    const supplier = cat?.vendor || row.lastVendor || '';
    return { ...row, catalog: cat, supplier };
  });
}

/** Deduplicate a supplier label into a stable key, blank-mapped to "(no supplier)". */
function supplierKey(vendor: string): string {
  const v = vendor.trim();
  return v || '(no supplier)';
}

/* ── Report 1: Current Inventory ── */

export type CurrentInventoryLine = {
  name: string;
  sku: string;
  category: string;
  supplier: string;
  location: string;
  quantity: number;
  uom: string;
  unitCost: number | null;
  extendedValue: number | null;
};

export type CurrentInventoryReport = {
  lines: CurrentInventoryLine[];
  /** True when any line is missing quantity, cost, or category data. */
  incomplete: boolean;
  totalValuation: number | null;
  unpricedRows: number;
};

export async function buildCurrentInventory(filters: ReportFilters): Promise<CurrentInventoryReport> {
  const rows = await loadStock();
  const lines: CurrentInventoryLine[] = [];
  let unpricedRows = 0;
  let incomplete = false;

  for (const row of rows) {
    if (filters.supplier && supplierKey(row.supplier) !== filters.supplier) continue;
    if (filters.location && row.location?.id !== filters.location) continue;
    // No category field exists in the catalog or stock schema; leave it explicitly unavailable.
    const category = UNAVAILABLE;
    incomplete = true;

    const locName = row.location ? row.location.name : '';
    if (!locName) incomplete = true;

    if (row.uom === '') incomplete = true;

    const extendedValue =
      row.lastUnitCost == null ? null : round2(row.quantity * row.lastUnitCost);
    if (row.lastUnitCost == null) {
      unpricedRows += 1;
      incomplete = true;
    }

    lines.push({
      name: row.name || row.sku || '(unnamed item)',
      sku: row.sku,
      category,
      supplier: row.supplier || '(no supplier)',
      location: locName || UNAVAILABLE,
      quantity: row.quantity,
      uom: row.uom || '—',
      unitCost: row.lastUnitCost,
      extendedValue,
    });
  }

  // Lines with a name but no location, quantity, or cost contribute to incompleteness.
  const totalValuation = lines.reduce((sum, line) => {
    if (line.extendedValue == null) return sum;
    return round2(sum + line.extendedValue);
  }, 0);

  return { lines, incomplete, totalValuation, unpricedRows };
}

/* ── Report 2: Inventory Receiving ── */

export type ReceivingReportLine = {
  supplier: string;
  invoiceNumber: string;
  invoiceDate: string;
  receivedAt: string;
  location: string;
  itemName: string;
  sku: string;
  quantity: number;
  uom: string;
  unitCost: number | null;
  extendedValue: number | null;
};

export type ReceivingReport = {
  lines: ReceivingReportLine[];
  totalSpend: number | null;
  incomplete: boolean;
};

function lineUnitCost(line: ReceiptLine): number | null {
  const v = Number(String(line.unitPrice ?? '').replace(/[^0-9.\-]/g, ''));
  return Number.isFinite(v) && v !== 0 ? v : null;
}

export async function buildReceivingReport(
  range: DateRange,
  filters: ReportFilters,
): Promise<ReceivingReport> {
  const receipts = (await listApprovedReceipts()).filter((r) => r.approvedAt !== '');
  const lines: ReceivingReportLine[] = [];
  let incomplete = false;

  for (const receipt of receipts) {
    if (!inRange(receipt.invoiceDate, range)) continue;
    if (filters.supplier && supplierKey(receipt.vendor) !== filters.supplier) continue;

    for (const item of receipt.items) {
      const unitCost = lineUnitCost(item);
      if (unitCost == null) incomplete = true;
      lines.push({
        supplier: receipt.vendor || '(no supplier)',
        invoiceNumber: receipt.invoiceNumber || UNAVAILABLE,
        invoiceDate: receipt.invoiceDate || UNAVAILABLE,
        receivedAt: receipt.approvedAt || UNAVAILABLE,
        location: receipt.location || UNAVAILABLE,
        itemName: item.itemName || item.sku || '(unnamed item)',
        sku: item.sku,
        quantity: item.quantity,
        uom: item.uom || '—',
        unitCost,
        extendedValue: unitCost == null ? null : round2(item.quantity * unitCost),
      });
    }
  }

  if (filters.location) {
    // The filter carries a location option id (from listLocationOptions); receipts resolve
    // locations to their human-readable name, so match on the resolved name as well.
    const target = locationNameForOption(filters.location);
    const keep = lines.filter(
      (l) => l.location === target || l.location === filters.location || l.location === UNAVAILABLE,
    );
    lines.splice(0, lines.length, ...keep);
  }

  const totalSpend = lines.reduce((sum, line) => {
    if (line.extendedValue == null) return sum;
    return round2(sum + line.extendedValue);
  }, 0);

  return { lines, totalSpend, incomplete };
}

/* ── Report 3: Physical Inventory Count ── */

export type PhysicalCountLine = {
  name: string;
  sku: string;
  location: string;
  latestCount: number | null;
  countDate: string;
  countedBy: string;
  recordedValue: number | null;
};

export type PhysicalCountReport = {
  lines: PhysicalCountLine[];
  incomplete: boolean;
};

export async function buildPhysicalCount(filters: ReportFilters): Promise<PhysicalCountReport> {
  const rows = await loadStock();
  const lines: PhysicalCountLine[] = [];
  let incomplete = false;

  for (const row of rows) {
    if (filters.location && row.location?.id !== filters.location) continue;
    if (filters.supplier && supplierKey(row.supplier) !== filters.supplier) continue;

    const latest = row.counts.find((c) => c.kind === 'count');
    const latestCount = latest ? latest.after : null;
    const countDate = latest && latest.at ? latest.at : row.lastCountedAt || '';
    const countedBy = latest ? latest.by : row.countedBy || '';

    if (latestCount == null) incomplete = true;
    if (!countDate) incomplete = true;
    if (!countedBy) incomplete = true;

    const recordedValue =
      latestCount == null || row.lastUnitCost == null
        ? null
        : round2(latestCount * row.lastUnitCost);

    lines.push({
      name: row.name || row.sku || '(unnamed item)',
      sku: row.sku,
      location: row.location ? row.location.name : UNAVAILABLE,
      latestCount,
      countDate: countDate || UNAVAILABLE,
      countedBy: countedBy || UNAVAILABLE,
      recordedValue,
    });
  }

  return { lines, incomplete };
}

/* ── Report 4: Inventory Movement ── */

export type MovementLine = {
  name: string;
  sku: string;
  location: string;
  uom: string;
  openingQuantity: number | null;
  receiptsIn: number;
  deductionsOut: number;
  adjustments: number;
  closingQuantity: number | null;
};

export type MovementReport = {
  lines: MovementLine[];
  transactions: LedgerRow[];
  incomplete: boolean;
};

export async function buildMovement(
  range: DateRange,
  filters: ReportFilters,
): Promise<MovementReport> {
  const [rows, ledger] = await Promise.all([loadStock(), listLedgerRows()]);
  const lines: MovementLine[] = [];
  let incomplete = false;

  // Build a per-(sku, location) aggregation from the ledger within range.
  const movements = new Map<string, { receiptsIn: number; deductionsOut: number; adjustments: number; opening?: number }>();

  for (const tx of ledger) {
    if (!inRange(tx.transactedAt, range)) continue;
    if (filters.location && tx.location && tx.location !== filters.location) continue;
    const key = `${tx.sku}||${tx.location}`;
    const m = movements.get(key) || { receiptsIn: 0, deductionsOut: 0, adjustments: 0 };
    const qty = tx.quantity;
    const type = tx.type;
    if (type === 'Opening balance') {
      m.opening = qty;
    } else if (type === 'Goods received') {
      m.receiptsIn += qty;
    } else if (type === 'Sale' || type === 'Recipe usage' || type === 'Complimentary' || type === 'Waste / breakage') {
      m.deductionsOut += Math.abs(qty);
    } else {
      m.adjustments += qty;
    }
    movements.set(key, m);
  }

  for (const row of rows) {
    if (filters.location && row.location?.id !== filters.location) continue;
    if (filters.supplier && supplierKey(row.supplier) !== filters.supplier) continue;

    const locId = row.location?.id || '';
    const m =
      movements.get(`${row.sku}||${locId}`) ||
      movements.get(`${row.sku}||`) ||
      { receiptsIn: 0, deductionsOut: 0, adjustments: 0 };

    const openingQuantity = m.opening ?? null;
    const closingQuantity =
      openingQuantity == null ? null : round2(openingQuantity + m.receiptsIn - m.deductionsOut + m.adjustments);

    if (openingQuantity == null) incomplete = true;

    lines.push({
      name: row.name || row.sku || '(unnamed item)',
      sku: row.sku,
      location: row.location ? row.location.name : '',
      uom: row.uom || '—',
      openingQuantity,
      receiptsIn: round2(m.receiptsIn),
      deductionsOut: round2(m.deductionsOut),
      adjustments: round2(m.adjustments),
      closingQuantity,
    });
  }

  const transactions = ledger.filter((tx) => inRange(tx.transactedAt, range));
  return { lines, transactions, incomplete };
}

/* ── Report 5: Purchasing Summary ── */

export type PurchasingSummaryReport = {
  bySupplier: { supplier: string; spend: number; incomplete: boolean }[];
  byProduct: { name: string; sku: string; spend: number; incomplete: boolean }[];
  monthly: { month: string; spend: number; incomplete: boolean }[];
  totalSpend: number | null;
  incomplete: boolean;
};

export async function buildPurchasingSummary(
  range: DateRange,
  filters: ReportFilters,
): Promise<PurchasingSummaryReport> {
  const receipts = (await listApprovedReceipts()).filter((r) => r.approvedAt !== '');
  const supplierTotals = new Map<string, { spend: number; incomplete: boolean }>();
  const productTotals = new Map<string, { name: string; sku: string; spend: number; incomplete: boolean }>();
  const monthTotals = new Map<string, { spend: number; incomplete: boolean }>();
  let incomplete = false;

  for (const receipt of receipts) {
    if (!inRange(receipt.invoiceDate, range)) continue;
    if (filters.supplier && supplierKey(receipt.vendor) !== filters.supplier) continue;

    const supplier = supplierKey(receipt.vendor);
    const supplierEntry = supplierTotals.get(supplier) || { spend: 0, incomplete: false };

    for (const item of receipt.items) {
      const unitCost = lineUnitCost(item);
      const extended = unitCost == null ? null : round2(item.quantity * unitCost);
      if (extended == null) {
        incomplete = true;
        supplierEntry.incomplete = true;
      } else {
        supplierEntry.spend = round2(supplierEntry.spend + extended);
      }

      const skuKey = item.sku || item.itemName || '(unnamed item)';
      const prod = productTotals.get(skuKey) || { name: item.itemName || '(unnamed item)', sku: item.sku, spend: 0, incomplete: false };
      if (extended == null) {
        prod.incomplete = true;
      } else {
        prod.spend = round2(prod.spend + extended);
      }
      productTotals.set(skuKey, prod);

      const month = receipt.invoiceDate ? receipt.invoiceDate.slice(0, 7) : '(no date)';
      if (!receipt.invoiceDate) incomplete = true;
      const mon = monthTotals.get(month) || { spend: 0, incomplete: false };
      if (extended == null) {
        mon.incomplete = true;
      } else {
        mon.spend = round2(mon.spend + extended);
      }
      monthTotals.set(month, mon);
    }

    supplierTotals.set(supplier, supplierEntry);
  }

  const bySupplier = [...supplierTotals.entries()]
    .map(([supplier, v]) => ({ supplier, spend: v.spend, incomplete: v.incomplete }))
    .sort((a, b) => b.spend - a.spend);

  const byProduct = [...productTotals.values()]
    .map((v) => v)
    .sort((a, b) => b.spend - a.spend);

  const monthly = [...monthTotals.entries()]
    .map(([month, v]) => ({ month, spend: v.spend, incomplete: v.incomplete }))
    .sort((a, b) => a.month.localeCompare(b.month));

  const totalSpend = bySupplier.reduce((sum, s) => {
    if (s.incomplete) return sum;
    return round2(sum + s.spend);
  }, 0);

  return { bySupplier, byProduct, monthly, totalSpend, incomplete };
}

/* ── Filters and options ── */

export async function listSupplierOptions(): Promise<string[]> {
  const receipts = await listApprovedReceipts();
  const set = new Set<string>();
  for (const r of receipts) if (r.vendor.trim()) set.add(supplierKey(r.vendor));
  return [...set].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export async function listLocationOptions(): Promise<{ id: string; name: string }[]> {
  const rows = await listStockRows();
  const set = new Map<string, string>();
  for (const row of rows) {
    if (row.location) set.set(row.location.id, row.location.name);
  }
  return [...set.entries()].map(([id, name]) => ({ id, name }));
}

/** Report data + metadata, ready for rendering and export. */
export type BuiltReport = {
  kind: ReportKind;
  generatedAt: string;
  generatedAtHst: string;
  range: DateRange;
  filters: ReportFilters;
  incomplete: boolean;
  data:
    | { type: 'current-inventory'; report: CurrentInventoryReport }
    | { type: 'receiving'; report: ReceivingReport }
    | { type: 'physical-count'; report: PhysicalCountReport }
    | { type: 'movement'; report: MovementReport }
    | { type: 'purchasing'; report: PurchasingSummaryReport };
};

export async function buildReport(
  kind: ReportKind,
  range: DateRange,
  filters: ReportFilters,
): Promise<BuiltReport> {
  const generatedAt = new Date().toISOString();
  const generatedAtHst = formatHst(generatedAt);

  const base = { generatedAt, generatedAtHst, range, filters };
  if (kind === 'current-inventory') {
    const report = await buildCurrentInventory(filters);
    return { kind, ...base, incomplete: report.incomplete, data: { type: 'current-inventory', report } };
  }
  if (kind === 'receiving') {
    const report = await buildReceivingReport(range, filters);
    return { kind, ...base, incomplete: report.incomplete, data: { type: 'receiving', report } };
  }
  if (kind === 'physical-count') {
    const report = await buildPhysicalCount(filters);
    return { kind, ...base, incomplete: report.incomplete, data: { type: 'physical-count', report } };
  }
  if (kind === 'movement') {
    const report = await buildMovement(range, filters);
    return { kind, ...base, incomplete: report.incomplete, data: { type: 'movement', report } };
  }
  const report = await buildPurchasingSummary(range, filters);
  return { kind, ...base, incomplete: report.incomplete, data: { type: 'purchasing', report } };
}
