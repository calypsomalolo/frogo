/**
 * Liquor Audit Report engine for Maui County Department of Liquor Control audit
 * preparation (Idle Wild Charters, Inc.).
 *
 * This subsystem reads the existing inventory records exactly as they are recorded today.
 * It never reconciles discrepancies, corrects history, writes stock, adds approvals, or
 * touches Square. Missing information is surfaced as blank or "Unavailable" and never
 * blocks report generation.
 *
 * Two data facts shape the output honestly:
 *   - The catalog carries no alcohol category field. Category is inferred from product
 *     name/description keywords for liquor audit reports only, and every report states
 *     that the classification is derived, not a recorded fact. Unmatched products fall
 *     under "Other".
 *   - No liquor license assignment is stored. License fields render "Unavailable".
 */

import { formatHst } from './inventoryInvoices';
import { listStockRows, type StockRow } from './inventoryStock';
import { listCatalogProducts, type CatalogProduct } from './inventoryCatalog';
import { listApprovedReceipts, type ApprovedReceipt } from './inventoryLedgerReconcile';
import { listLedgerRows, type LedgerRow } from './inventoryLedger';
import { listSupplierOptions, money } from './inventoryReports';

/** Company header used across every liquor audit report. */
export const LIQUOR_COMPANY_NAME = 'Idle Wild Charters, Inc.';
export const LIQUOR_UNAVAILABLE = 'Unavailable';

export type AlcoholCategory = 'Beer' | 'Wine' | 'Spirits' | 'Other';

export const ALCOHOL_CATEGORIES: AlcoholCategory[] = ['Beer', 'Wine', 'Spirits', 'Other'];

export type LiquorAuditFilters = {
  supplier?: string | null;
  location?: string | null;
  category?: AlcoholCategory | 'all' | null;
};

export type LiquorAuditPeriod = {
  from?: string | null;
  to?: string | null;
};

/* ── Category inference ──
 * A deliberately conservative keyword heuristic. It is used ONLY to group alcohol for
 * audit reporting and is always labelled "derived" in the output. It is not a verified
 * product classification and never gets written back to any record. */

const CATEGORY_KEYWORDS: Record<Exclude<AlcoholCategory, 'Other'>, string[]> = {
  Beer: [
    'beer', 'lager', 'ale', 'ipa', 'stout', 'porter', 'pilsner', 'sour', 'saison',
    'kona', 'maui brewing', 'big wave', 'longboard', 'coors', 'budweiser', 'bud light',
    'miller', 'corona', 'heineken', 'michelob', 'pabst', 'modelo', 'guinness', 'sam adams',
  ],
  Wine: [
    'wine', 'chardonnay', 'cabernet', 'merlot', 'pinot', 'sauvignon', 'riesling', 'rose',
    'rosé', 'zinfandel', 'syrah', 'malbec', 'champagne', 'prosecco', 'sparkling', 'vermouth',
    'moscato', 'bordeaux', 'blend', 'cava', 'brut',
  ],
  Spirits: [
    'vodka', 'rum', 'whiskey', 'whisky', 'bourbon', 'gin', 'tequila', 'mezcal', 'scotch',
    'brandy', 'cognac', 'liqueur', 'triple sec', 'curacao', 'curaçao', 'amaretto', 'schnapps',
    'spirit', 'moonshine', 'aquavit', 'amaro', 'baijiu', 'sake',
  ],
};

/** Classify one product name into an alcohol category; unmatched text returns "Other". */
export function inferAlcoholCategory(text: string): AlcoholCategory {
  const hay = (text || '').toLowerCase();
  if (!hay.trim()) return 'Other';
  for (const category of ['Beer', 'Wine', 'Spirits'] as const) {
    if (CATEGORY_KEYWORDS[category].some((kw) => hay.includes(kw))) return category;
  }
  return 'Other';
}

/** The category of a product, always derived (never a recorded field). */
export function categoryOfProduct(description: string, brand = ''): AlcoholCategory {
  const fromDesc = inferAlcoholCategory(description);
  if (fromDesc !== 'Other') return fromDesc;
  return inferAlcoholCategory(brand);
}

/* ── Period / filter helpers ── */

function inPeriod(iso: string | undefined | null, from?: string | null, to?: string | null): boolean {
  if (!iso) return false;
  if (!from && !to) return true;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return false;
  if (from) {
    const f = Date.parse(from);
    if (!Number.isNaN(f) && t < f) return false;
  }
  if (to) {
    const e = Date.parse(to);
    if (!Number.isNaN(e) && t > e) return false;
  }
  return true;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

function safeMoney(value: number | null | undefined): string {
  return money(value == null ? null : round2(value));
}

/* ── Shared loaded data cache ── */

type LoadedData = {
  stock: StockRow[];
  catalog: CatalogProduct[];
  receipts: ApprovedReceipt[];
  ledger: LedgerRow[];
};

async function loadAll(): Promise<LoadedData> {
  const [stock, catalog, receipts, ledger] = await Promise.all([
    listStockRows(),
    listCatalogProducts(),
    listApprovedReceipts(),
    listLedgerRows(),
  ]);
  return { stock, catalog, receipts, ledger };
}

const catalogBySku = (catalog: CatalogProduct[]) => {
  const map = new Map<string, CatalogProduct>();
  for (const p of catalog) map.set(p.sku.trim().toLowerCase(), p);
  return map;
};

/* ── Report data models ── */

type Header = { kind: LiquorAuditKind; title: string; generatedAt: string; generatedAtHst: string; period: LiquorAuditPeriod; filters: LiquorAuditFilters };

export type LiquorAuditKind =
  | 'liquor-summary'
  | 'purchase-history'
  | 'supplier-summary'
  | 'physical-count'
  | 'liquor-movement'
  | 'consolidated';

export const LIQUOR_AUDIT_KINDS: { id: LiquorAuditKind; label: string; hint: string }[] = [
  { id: 'liquor-summary', label: 'Liquor Inventory Summary', hint: 'On-hand liquor by category, location and cost' },
  { id: 'purchase-history', label: 'Alcohol Purchase History', hint: 'Invoice line detail over the period' },
  { id: 'supplier-summary', label: 'Supplier Purchase Summary', hint: 'Alcohol purchases grouped by supplier' },
  { id: 'physical-count', label: 'Physical Liquor Inventory Count', hint: 'Recorded counts and counted-by detail' },
  { id: 'liquor-movement', label: 'Alcohol Inventory Movement', hint: 'Ledger activity on alcohol items' },
  { id: 'consolidated', label: 'Consolidated Liquor Audit Report', hint: 'One document for the liquor audit' },
];

/* ── Report 1: Liquor Inventory Summary ── */

export type LiquorSummaryLine = {
  name: string;
  sku: string;
  location: string;
  category: AlcoholCategory;
  quantity: number;
  uom: string;
  unitCost: number | null;
  extendedValue: number | null;
  unpriced: boolean;
};

export type LiquorSummaryReport = {
  lines: LiquorSummaryLine[];
  incomplete: boolean;
  totalExtendedValue: number | null;
  unpricedCount: number;
};

/* ── Report 2: Alcohol Purchase History ── */

export type PurchaseHistoryLine = {
  invoiceNumber: string;
  invoiceDate: string;
  receivedAt: string;
  supplier: string;
  product: string;
  sku: string;
  category: AlcoholCategory;
  quantity: number;
  uom: string;
  unitCost: number | null;
  lineTotal: number | null;
  location: string;
};

export type PurchaseHistoryReport = {
  lines: PurchaseHistoryLine[];
  incomplete: boolean;
  total: number | null;
};

/* ── Report 3: Supplier Purchase Summary ── */

export type SupplierSummaryRow = {
  supplier: string;
  invoiceCount: number;
  lineCount: number;
  total: number | null;
  categories: AlcoholCategory[];
};

export type SupplierSummaryReport = {
  rows: SupplierSummaryRow[];
  incomplete: boolean;
  grandTotal: number | null;
};

/* ── Report 4: Physical Liquor Inventory Count ── */

export type PhysicalCountLine = {
  name: string;
  sku: string;
  location: string;
  category: AlcoholCategory;
  countedQuantity: number;
  countDate: string;
  countedBy: string;
};

export type PhysicalCountReport = {
  lines: PhysicalCountLine[];
  incomplete: boolean;
  countTotal: number;
};

/* ── Report 5: Alcohol Inventory Movement ── */

export type MovementLine = {
  transactedAt: string;
  type: string;
  itemName: string;
  sku: string;
  category: AlcoholCategory;
  location: string;
  quantity: number;
  uom: string;
  unitCost: number | null;
  extendedCost: number | null;
  direction: string;
  reference: string;
  actor: string;
};

export type MovementReport = {
  lines: MovementLine[];
  incomplete: boolean;
  grossIn: number | null;
  grossOut: number | null;
};

/* ── Report 6: Consolidated ── */

export type ConsolidatedLine = {
  supplier: string;
  invoiceNumber: string;
  invoiceDate: string;
  product: string;
  sku: string;
  category: AlcoholCategory;
  quantity: number;
  uom: string;
  cost: number | null;
  lineTotal: number | null;
};

export type ConsolidatedReport = {
  summary: LiquorSummaryReport;
  purchases: PurchaseHistoryReport;
  suppliers: SupplierSummaryReport;
  counts: PhysicalCountReport;
  movement: MovementReport;
  beginningInventory: number | null;
  endingInventory: number | null;
  licenseInfo: string;
  preparedBy: string;
  signature: string;
  incomplete: boolean;
};

/* ── Built audit report wrapper ── */

export type BuiltLiquorAuditReport = {
  kind: LiquorAuditKind;
  header: Header;
  incomplete: boolean;
  data:
    | { type: 'liquor-summary'; report: LiquorSummaryReport }
    | { type: 'purchase-history'; report: PurchaseHistoryReport }
    | { type: 'supplier-summary'; report: SupplierSummaryReport }
    | { type: 'physical-count'; report: PhysicalCountReport }
    | { type: 'liquor-movement'; report: MovementReport }
    | { type: 'consolidated'; report: ConsolidatedReport };
};

/* ── Category + location + supplier filtering ── */

function matchesCategory(category: AlcoholCategory, filter: LiquorAuditFilters): boolean {
  if (!filter.category || filter.category === 'all') return true;
  return category === filter.category;
}

function matchesSupplier(supplier: string, filter: LiquorAuditFilters): boolean {
  if (!filter.supplier) return true;
  return supplier.trim().toLowerCase() === filter.supplier.trim().toLowerCase();
}

function matchesLocation(name: string, filter: LiquorAuditFilters): boolean {
  if (!filter.location) return true;
  return name.trim().toLowerCase() === filter.location.trim().toLowerCase();
}

/* ── Builders ── */

async function buildLiquorSummary(filters: LiquorAuditFilters, data: LoadedData): Promise<LiquorSummaryReport> {
  const bySku = catalogBySku(data.catalog);
  const lines: LiquorSummaryLine[] = [];
  let unpricedCount = 0;

  for (const row of data.stock) {
    const catalog = bySku.get(row.sku.trim().toLowerCase());
    const category = categoryOfProduct(row.name, catalog?.brand ?? '');
    if (!matchesCategory(category, filters)) continue;
    if (!matchesLocation(row.location?.name ?? '', filters)) continue;

    const hasCost = row.lastUnitCost != null && row.lastUnitCost > 0;
    const extended = hasCost ? row.lastUnitCost! * row.quantity : null;
    if (!hasCost && row.quantity > 0) unpricedCount += 1;

    lines.push({
      name: row.name || LIQUOR_UNAVAILABLE,
      sku: row.sku || LIQUOR_UNAVAILABLE,
      location: row.location?.name ?? LIQUOR_UNAVAILABLE,
      category,
      quantity: row.quantity,
      uom: row.uom || '',
      unitCost: hasCost ? row.lastUnitCost! : null,
      extendedValue: extended,
      unpriced: !hasCost && row.quantity > 0,
    });
  }

  const priced = lines.filter((l) => l.extendedValue != null);
  const totalExtendedValue = priced.length > 0 ? priced.reduce((s, l) => s + (l.extendedValue ?? 0), 0) : null;

  return {
    lines: lines.sort((a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name)),
    incomplete: unpricedCount > 0 || lines.some((l) => l.sku === LIQUOR_UNAVAILABLE),
    totalExtendedValue,
    unpricedCount,
  };
}

async function buildPurchaseHistory(
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
  data: LoadedData,
): Promise<PurchaseHistoryReport> {
  const bySku = catalogBySku(data.catalog);
  const lines: PurchaseHistoryLine[] = [];
  let total: number | null = null;

  for (const receipt of data.receipts) {
    const inWindow = inPeriod(receipt.approvedAt || receipt.invoiceDate, period.from, period.to);
    if (!inWindow) continue;
    if (!matchesSupplier(receipt.vendor, filters)) continue;

    for (const item of receipt.items) {
      const catalog = bySku.get(item.sku.trim().toLowerCase());
      const category = categoryOfProduct(item.itemName, catalog?.brand ?? '');
      if (!matchesCategory(category, filters)) continue;

      const location = item.locationOptionId
        ? locationNameForOption(item.locationOptionId)
        : receipt.location;
      if (!matchesLocation(location || '', filters)) continue;

      const unit =
        typeof item.unitPrice === 'number'
          ? item.unitPrice
          : typeof item.unitPrice === 'string'
            ? Number.parseFloat(String(item.unitPrice).replace(/[^0-9.-]/g, ''))
            : null;
      const unitCost = Number.isFinite(unit as number) && unit != null ? (unit as number) : null;
      const lineTotal = unitCost != null ? round2(unitCost * item.quantity) : null;
      if (lineTotal != null) total = (total ?? 0) + lineTotal;

      lines.push({
        invoiceNumber: receipt.invoiceNumber || LIQUOR_UNAVAILABLE,
        invoiceDate: receipt.invoiceDate || LIQUOR_UNAVAILABLE,
        receivedAt: receipt.approvedAt || LIQUOR_UNAVAILABLE,
        supplier: receipt.vendor || LIQUOR_UNAVAILABLE,
        product: item.itemName || LIQUOR_UNAVAILABLE,
        sku: item.sku || LIQUOR_UNAVAILABLE,
        category,
        quantity: item.quantity,
        uom: item.uom || '',
        unitCost,
        lineTotal,
        location: location || LIQUOR_UNAVAILABLE,
      });
    }
  }

  lines.sort((a, b) => (a.invoiceDate || '').localeCompare(b.invoiceDate || '') || (a.invoiceNumber || '').localeCompare(b.invoiceNumber || ''));

  return { lines, incomplete: lines.some((l) => l.unitCost == null || l.invoiceNumber === LIQUOR_UNAVAILABLE), total };
}

async function buildSupplierSummary(
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
  data: LoadedData,
): Promise<SupplierSummaryReport> {
  const history = await buildPurchaseHistory(period, filters, data);
  const bySupplier = new Map<string, PurchaseHistoryLine[]>();
  for (const line of history.lines) {
    const key = line.supplier;
    if (!bySupplier.has(key)) bySupplier.set(key, []);
    bySupplier.get(key)!.push(line);
  }

  const rows: SupplierSummaryRow[] = [];
  let grandTotal: number | null = null;
  for (const [supplier, list] of [...bySupplier.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
    const invoices = new Set(list.map((l) => l.invoiceNumber));
    const total = list.some((l) => l.lineTotal == null) ? null : list.reduce((s, l) => s + (l.lineTotal ?? 0), 0);
    if (total != null) grandTotal = (grandTotal ?? 0) + total;
    const categories = [...new Set(list.map((l) => l.category))];
    rows.push({ supplier, invoiceCount: invoices.size, lineCount: list.length, total, categories });
  }

  return { rows, incomplete: rows.some((r) => r.total == null), grandTotal };
}

async function buildPhysicalCount(
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
  data: LoadedData,
): Promise<PhysicalCountReport> {
  const bySku = catalogBySku(data.catalog);
  const lines: PhysicalCountLine[] = [];
  let countTotal = 0;

  for (const row of data.stock) {
    const catalog = bySku.get(row.sku.trim().toLowerCase());
    const category = categoryOfProduct(row.name, catalog?.brand ?? '');
    if (!matchesCategory(category, filters)) continue;
    if (!matchesLocation(row.location?.name ?? '', filters)) continue;

    const counts = row.counts.filter(
      (c) => c.kind === 'count' && inPeriod(c.at, period.from, period.to),
    );
    for (const count of counts) {
      const countedQty = count.after;
      countTotal += countedQty;
      lines.push({
        name: row.name || LIQUOR_UNAVAILABLE,
        sku: row.sku || LIQUOR_UNAVAILABLE,
        location: row.location?.name ?? LIQUOR_UNAVAILABLE,
        category,
        countedQuantity: countedQty,
        countDate: count.at || LIQUOR_UNAVAILABLE,
        countedBy: count.by || LIQUOR_UNAVAILABLE,
      });
    }
    // A row with a last-count but no parsed count entry still surfaces the recorded count time.
    if (
      counts.length === 0 &&
      (row.lastCountedAt || row.countedBy) &&
      inPeriod(row.lastCountedAt, period.from, period.to)
    ) {
      lines.push({
        name: row.name || LIQUOR_UNAVAILABLE,
        sku: row.sku || LIQUOR_UNAVAILABLE,
        location: row.location?.name ?? LIQUOR_UNAVAILABLE,
        category,
        countedQuantity: row.quantity,
        countDate: row.lastCountedAt || LIQUOR_UNAVAILABLE,
        countedBy: row.countedBy || LIQUOR_UNAVAILABLE,
      });
    }
  }

  lines.sort((a, b) => (b.countDate || '').localeCompare(a.countDate || ''));
  return { lines, incomplete: lines.some((l) => l.countDate === LIQUOR_UNAVAILABLE || l.countedBy === LIQUOR_UNAVAILABLE), countTotal };
}

async function buildMovement(
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
  data: LoadedData,
): Promise<MovementReport> {
  const bySku = catalogBySku(data.catalog);
  const lines: MovementLine[] = [];
  let grossIn: number | null = null;
  let grossOut: number | null = null;

  for (const row of data.ledger) {
    if (!inPeriod(row.transactedAt, period.from, period.to)) continue;
    const catalog = bySku.get(row.sku.trim().toLowerCase());
    const category = categoryOfProduct(row.itemName, catalog?.brand ?? '');
    if (!matchesCategory(category, filters)) continue;
    if (!matchesLocation(row.location || '', filters)) continue;

    if (row.extendedCost != null) {
      if (row.quantity >= 0) grossIn = (grossIn ?? 0) + row.extendedCost;
      else grossOut = (grossOut ?? 0) + Math.abs(row.extendedCost);
    }

    lines.push({
      transactedAt: row.transactedAt || LIQUOR_UNAVAILABLE,
      type: row.type,
      itemName: row.itemName || row.sku || LIQUOR_UNAVAILABLE,
      sku: row.sku || LIQUOR_UNAVAILABLE,
      category,
      location: row.location || LIQUOR_UNAVAILABLE,
      quantity: row.quantity,
      uom: row.uom || '',
      unitCost: row.unitCost,
      extendedCost: row.extendedCost,
      direction: row.direction || '',
      reference: row.reference || '',
      actor: row.actor || '',
    });
  }

  lines.sort((a, b) => (b.transactedAt || '').localeCompare(a.transactedAt || ''));
  return { lines, incomplete: lines.some((l) => l.extendedCost == null), grossIn, grossOut };
}

async function buildConsolidated(
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
  data: LoadedData,
): Promise<ConsolidatedReport> {
  const summary = await buildLiquorSummary(filters, data);
  const purchases = await buildPurchaseHistory(period, filters, data);
  const suppliers = await buildSupplierSummary(period, filters, data);
  const counts = await buildPhysicalCount(period, filters, data);
  const movement = await buildMovement(period, filters, data);

  // Beginning / ending inventory are recorded values only; never computed into existence.
  const openRows = data.ledger
    .filter((r) => r.type === 'Opening balance' && r.transactedAt && r.transactedAt <= (period.from ?? ''))
    .sort((a, b) => b.transactedAt.localeCompare(a.transactedAt));
  const beginningInventory = openRows.length > 0
    ? openRows.reduce((s, r) => s + (r.extendedCost ?? 0), 0)
    : null;

  const closeRows = data.ledger
    .filter((r) => r.type === 'Opening balance' && r.transactedAt && (!period.to || r.transactedAt <= period.to))
    .sort((a, b) => b.transactedAt.localeCompare(a.transactedAt));
  const endingInventory = closeRows.length > 0
    ? closeRows[closeRows.length - 1].extendedCost
    : null;

  const incomplete =
    summary.incomplete ||
    purchases.incomplete ||
    suppliers.incomplete ||
    counts.incomplete ||
    movement.incomplete ||
    beginningInventory == null ||
    endingInventory == null;

  return {
    summary,
    purchases,
    suppliers,
    counts,
    movement,
    beginningInventory,
    endingInventory,
    licenseInfo: LIQUOR_UNAVAILABLE,
    preparedBy: '',
    signature: '',
    incomplete,
  };
}

/* ── Option name resolution (receipts may carry option ids) ── */

const LOCATION_OPTION_NAMES: Record<string, string> = {
  'opt-calypso': 'Calypso',
  'opt-malolo': 'Malolo',
  'opt-quicksilver': 'QuickSilver',
  'opt-warehouse': 'Shared Storage',
  'opt-unassigned': 'Stock Pool',
};

function locationNameForOption(optionId: string): string | null {
  return LOCATION_OPTION_NAMES[optionId] ?? null;
}

/* ── Public option lists ── */

const AUDIT_LOCATIONS = [
  { id: 'Calypso', name: 'Calypso' },
  { id: 'Malolo', name: 'Malolo' },
  { id: 'QuickSilver', name: 'QuickSilver' },
  { id: 'Shared Storage', name: 'Shared Storage' },
  { id: 'Stock Pool', name: 'Stock Pool' },
];

export function listLiquorAuditLocations(): { id: string; name: string }[] {
  return [...AUDIT_LOCATIONS];
}

export async function listLiquorAuditSuppliers(): Promise<string[]> {
  return listSupplierOptions();
}

/* ── Top-level dispatcher ── */

export async function buildLiquorAuditReport(
  kind: LiquorAuditKind,
  period: LiquorAuditPeriod,
  filters: LiquorAuditFilters,
): Promise<BuiltLiquorAuditReport> {
  const data = await loadAll();
  const generatedAt = new Date().toISOString();
  const generatedAtHst = formatHst(generatedAt);
  const label = LIQUOR_AUDIT_KINDS.find((k) => k.id === kind)?.label ?? kind;
  const header: Header = { kind, title: label, generatedAt, generatedAtHst, period, filters };

  if (kind === 'liquor-summary') {
    const report = await buildLiquorSummary(filters, data);
    return { kind, header, incomplete: report.incomplete, data: { type: 'liquor-summary', report } };
  }
  if (kind === 'purchase-history') {
    const report = await buildPurchaseHistory(period, filters, data);
    return { kind, header, incomplete: report.incomplete, data: { type: 'purchase-history', report } };
  }
  if (kind === 'supplier-summary') {
    const report = await buildSupplierSummary(period, filters, data);
    return { kind, header, incomplete: report.incomplete, data: { type: 'supplier-summary', report } };
  }
  if (kind === 'physical-count') {
    const report = await buildPhysicalCount(period, filters, data);
    return { kind, header, incomplete: report.incomplete, data: { type: 'physical-count', report } };
  }
  if (kind === 'liquor-movement') {
    const report = await buildMovement(period, filters, data);
    return { kind, header, incomplete: report.incomplete, data: { type: 'liquor-movement', report } };
  }
  const report = await buildConsolidated(period, filters, data);
  return { kind, header, incomplete: report.incomplete, data: { type: 'consolidated', report } };
}

export { safeMoney, round2, money };
