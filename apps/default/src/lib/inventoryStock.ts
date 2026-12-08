/**
 * Stock on hand, by location.
 *
 * The Inventory Stock project holds ONE ROW PER PRODUCT PER LOCATION. A product that
 * sits on Calypso and in shared storage is two rows with the same SKU and different
 * Location, so a count on one vessel never moves the same product anywhere else.
 *
 * Nothing here infers stock. Quantity On Hand only ever changes because a crew member
 * counted it, used it, or an approved receipt landed on it. A historical order or a
 * past invoice quote is never used to set a quantity.
 *
 * Case and pack counts come from the catalog and are only offered where the catalog
 * states them plainly (see inventoryPacks). When a size cannot be read exactly, the
 * count screen asks for units instead of multiplying by a guessed number.
 */
import {
  createNode,
  getFieldNumber,
  getFieldValue,
  getNodes,
  updateNode,
  type GenesisNode,
} from '@/lib/genesis-data';
import { formatHst } from '@/lib/inventoryInvoices';
import {
  UNIT_WORD,
  availableUnits,
  readPackInfo,
  unitsFromQuantity,
  type PackInfo,
  type QuantityUnit,
} from '@/lib/inventoryPacks';
import { listCatalogProducts, toCatalogProduct } from '@/lib/inventoryCatalog';
import { STOCK_PROJECT_ID } from '@/lib/inventoryReceiving';
import { appendLedgerEntry } from '@/lib/inventoryLedger';

/* ── Locations ── */

export const LOCATIONS = [
  { id: 'calypso', optionId: 'opt-calypso', name: 'Calypso', kind: 'vessel' as const },
  { id: 'malolo', optionId: 'opt-malolo', name: 'Malolo', kind: 'vessel' as const },
  { id: 'quicksilver', optionId: 'opt-quicksilver', name: 'QuickSilver', kind: 'vessel' as const },
  { id: 'warehouse', optionId: 'opt-warehouse', name: 'Shared Storage', kind: 'storage' as const },
  { id: 'unassigned', optionId: 'opt-unassigned', name: 'Stock Pool (Unassigned)', kind: 'pool' as const },
] as const;

export type LocationId = (typeof LOCATIONS)[number]['id'];
export type StockLocation = (typeof LOCATIONS)[number];

/** The locations a crew member counts, uses and browses. The unassigned pool is not one. */
export const COUNTABLE_LOCATIONS: StockLocation[] = LOCATIONS.filter(
  (location): location is StockLocation => location.kind !== 'pool',
);

const LOCATION_BY_OPTION = new Map<string, StockLocation>(
  LOCATIONS.map((location) => [location.optionId, location]),
);
const LOCATION_BY_NAME = new Map<string, StockLocation>(
  LOCATIONS.map((location) => [location.name.toLowerCase(), location]),
);

/** The location named by a stored option id or title. Unknown text is never guessed into a vessel. */
export function readLocation(raw: string | null | undefined): StockLocation | null {
  const clean = (raw ?? '').trim();
  if (!clean) return null;
  return LOCATION_BY_OPTION.get(clean) ?? LOCATION_BY_NAME.get(clean.toLowerCase()) ?? null;
}

export function locationLabel(location: StockLocation | null): string {
  return location ? location.name : 'No location';
}

export function locationById(id: string): StockLocation | null {
  return LOCATIONS.find((location) => location.id === id) ?? null;
}

/* ── Fields ── */

const S = {
  itemName: '/attributes/@stknm',
  sku: '/attributes/@stksk',
  uom: '/attributes/@stkuo',
  location: '/attributes/@stklc',
  quantity: '/attributes/@stkqo',
  lastUnitCost: '/attributes/@stkup',
  status: '/attributes/@stkcs',
  reorderPoint: '/attributes/@stkro',
  reorderNote: '/attributes/@stkrd',
  extendedValue: '/attributes/@stkex',
  lastVendor: '/attributes/@stkve',
  lastReceivedAt: '/attributes/@stkdt',
  lastDocumentId: '/attributes/@stkdi',
  lastRecordId: '/attributes/@stkrc',
  lastCountedAt: '/attributes/@stkcc',
  counts: '/attributes/@stkcf',
  countedBy: '/attributes/@stkcb',
  lastCountSummary: '/attributes/@stkct',
  lastUsedAt: '/attributes/@stkuh',
  lastUsedFor: '/attributes/@stkuc',
  usage: '/attributes/@stkut',
} as const;

const STATUS_OPTION: Record<StockStatus, string> = {
  'In Stock': 'opt-ok',
  Low: 'opt-low',
  'Out of Stock': 'opt-out',
  'No Threshold Set': 'opt-nothr',
};

/* ── Adjustment records ── */

/** One entry in a stock row's history. Counts and usage share this shape. */
export type StockEntry = {
  kind: 'count' | 'usage';
  /** What the entry did, in the crew's words: "Counted 6 cases", "Used for lunch service". */
  summary: string;
  /** Quantity before and after, in units of the stocked item. */
  before: number;
  after: number;
  /** The quantity entered and the unit it was entered in, kept so the entry reads back the same way. */
  entered: number;
  unit: QuantityUnit;
  /** Why, when the crew said. Usage always carries a reason. */
  reason?: string;
  /**
   * Set when the crew member explicitly authorized taking stock below zero. Absent on a
   * normal deduction and on a count, so the history never claims an authorization that
   * was not given.
   */
  authorizedNegative?: boolean;
  by: string;
  /** ISO instant. Shown in Hawaii time. */
  at: string;
};

export function parseEntries(raw: string | null | undefined): StockEntry[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is StockEntry =>
        Boolean(entry) &&
        typeof entry === 'object' &&
        ((entry as StockEntry).kind === 'count' || (entry as StockEntry).kind === 'usage') &&
        typeof (entry as StockEntry).at === 'string',
    );
  } catch {
    return [];
  }
}

/* ── A stock row ── */

export type StockStatus = 'In Stock' | 'Low' | 'Out of Stock' | 'No Threshold Set';

export type StockRow = {
  rowId: string;
  name: string;
  sku: string;
  uom: string;
  location: StockLocation | null;
  quantity: number;
  lastUnitCost: number | null;
  reorderPoint: number | null;
  reorderNote: string;
  lastVendor: string;
  lastReceivedAt: string;
  lastCountedAt: string;
  countedBy: string;
  lastCountSummary: string;
  lastUsedAt: string;
  lastUsedFor: string;
  lastRecordId: string;
  lastDocumentId: string;
  counts: StockEntry[];
  usage: StockEntry[];
  /** Case and inner-pack counts from the catalog, null when it does not state them. */
  packInfo: PackInfo;
  catalogId: string | null;
};

function emptyPack(): PackInfo {
  return { perCase: null, perPack: null };
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/**
 * The status of a quantity against its threshold. A product with no threshold is never
 * called low: unset and low are different facts, and calling every unset item low would
 * make the alert list useless.
 */
export function stockStatus(quantity: number, reorderPoint: number | null): StockStatus {
  if (quantity <= 0) return 'Out of Stock';
  if (reorderPoint === null) return 'No Threshold Set';
  return quantity <= reorderPoint ? 'Low' : 'In Stock';
}

export function statusTone(status: StockStatus): { text: string; bg: string; dot: string } {
  if (status === 'Out of Stock') return { text: '#b42318', bg: '#fdecea', dot: '#dc2626' };
  if (status === 'Low') return { text: '#a45a06', bg: '#fdf1e0', dot: '#d97706' };
  if (status === 'In Stock') return { text: '#0f6b3f', bg: '#e8f5ee', dot: '#16a34a' };
  return { text: '#5c7386', bg: '#eef3f7', dot: '#8aa4b5' };
}

/* ── Reading stock ── */

function toStockRow(node: GenesisNode): StockRow {
  const rawLocation = getFieldValue(node, 'Location', S.location);
  const rowId = node.id;
  return {
    rowId,
    name: (getFieldValue(node, 'Item Name', S.itemName) ?? '').trim(),
    sku: (getFieldValue(node, 'SKU', S.sku) ?? '').trim(),
    uom: getFieldValue(node, 'Unit of Measure', S.uom) ?? '',
    location: readLocation(rawLocation),
    quantity: round(getFieldNumber(node, 'Quantity On Hand', S.quantity) ?? 0),
    lastUnitCost: getFieldNumber(node, 'Last Unit Cost', S.lastUnitCost),
    reorderPoint: readReorderPoint(getFieldNumber(node, 'Reorder Point', S.reorderPoint)),
    reorderNote: getFieldValue(node, 'Reorder Note', S.reorderNote) ?? '',
    lastVendor: getFieldValue(node, 'Last Vendor', S.lastVendor) ?? '',
    lastReceivedAt: getFieldValue(node, 'Last Received At (HST)', S.lastReceivedAt) ?? '',
    lastCountedAt: getFieldValue(node, 'Last Counted At (HST)', S.lastCountedAt) ?? '',
    countedBy: getFieldValue(node, 'Counted By', S.countedBy) ?? '',
    lastCountSummary: getFieldValue(node, 'Last Count Summary', S.lastCountSummary) ?? '',
    lastUsedAt: getFieldValue(node, 'Last Used At (HST)', S.lastUsedAt) ?? '',
    lastUsedFor: getFieldValue(node, 'Last Used For', S.lastUsedFor) ?? '',
    lastRecordId: getFieldValue(node, 'Last Receiving Record ID', S.lastRecordId) ?? '',
    lastDocumentId: getFieldValue(node, 'Last Document ID', S.lastDocumentId) ?? '',
    counts: parseEntries(getFieldValue(node, 'Count History (JSON)', S.counts)),
    usage: parseEntries(getFieldValue(node, 'Usage History (JSON)', S.usage)),
    packInfo: emptyPack(),
    catalogId: null,
  };
}

/** Every stock row, each carrying its catalog pack counts so a case reading can convert. */
export async function listStockRows(): Promise<StockRow[]> {
  const [rows, catalog] = await Promise.all([getNodes(STOCK_PROJECT_ID), listCatalogProducts()]);
  const bySku = new Map(
    catalog.filter((product) => product.sku.trim()).map((product) => [product.sku.trim().toLowerCase(), product]),
  );
  return rows
    .map(toStockRow)
    .filter((row) => row.name.length > 0 || row.sku.length > 0)
    .map((row) => {
      const product = row.sku ? bySku.get(row.sku.toLowerCase()) ?? null : null;
      return {
        ...row,
        packInfo: product ? product.packInfo : emptyPack(),
        catalogId: product ? product.rowId : null,
      };
    })
    .sort(compareRows);
}

function compareRows(a: StockRow, b: StockRow): number {
  return (
    a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }) ||
    locationLabel(a.location).localeCompare(locationLabel(b.location))
  );
}

/** The rows at one location. */
export function rowsAt(rows: StockRow[], locationId: LocationId): StockRow[] {
  return rows.filter((row) => row.location?.id === locationId);
}

/**
 * Totals per location, plus how many products sit somewhere this app cannot name.
 * A product with no location is counted in `untracked`, never folded into a vessel.
 */
export type LocationTally = {
  location: StockLocation;
  products: number;
  units: number;
  low: number;
  out: number;
};

export function tallyLocations(rows: StockRow[]): { tallies: LocationTally[]; untracked: number } {
  const tallies = LOCATIONS.map((location) => {
    const at = rowsAt(rows, location.id);
    return {
      location,
      products: at.length,
      units: round(at.reduce((sum, row) => sum + row.quantity, 0)),
      low: at.filter((row) => stockStatus(row.quantity, row.reorderPoint) === 'Low').length,
      out: at.filter((row) => stockStatus(row.quantity, row.reorderPoint) === 'Out of Stock').length,
    };
  });
  const untracked = rows.filter((row) => row.location === null).length;
  return { tallies, untracked };
}

/* ── Finding the row for a product at a location ── */

function skuKey(sku: string): string {
  return sku.trim().toLowerCase();
}

/** The stock row for one product at one location, or null when nobody has counted it there yet. */
export function rowFor(rows: StockRow[], sku: string, locationId: LocationId): StockRow | null {
  const key = skuKey(sku);
  if (!key) return null;
  return rows.find((row) => skuKey(row.sku) === key && row.location?.id === locationId) ?? null;
}

export type ProductAtLocation = {
  catalogId: string;
  sku: string;
  name: string;
  packInfo: PackInfo;
  packLabel: string;
  row: StockRow | null;
  quantity: number;
  reorderPoint: number | null;
  status: StockStatus;
};

/**
 * The catalog joined to one location's stock. Every catalog product appears once, with a
 * zero quantity and `row: null` where nobody has counted it there yet, so the crew can
 * count a product the first time without hunting for a missing row.
 */
export function productsAtLocation(
  rows: StockRow[],
  catalog: { rowId: string; sku: string; description: string; packInfo: PackInfo; pack: string; size: string }[],
  locationId: LocationId,
): ProductAtLocation[] {
  return catalog
    .map((product) => {
      const row = rowFor(rows, product.sku, locationId);
      const quantity = row?.quantity ?? 0;
      const reorderPoint = row?.reorderPoint ?? null;
      return {
        catalogId: product.rowId,
        sku: product.sku,
        name: product.description || product.sku,
        packInfo: product.packInfo,
        packLabel: [product.pack, product.size].filter(Boolean).join(' × '),
        row,
        quantity,
        reorderPoint,
        status: row ? stockStatus(quantity, reorderPoint) : 'Out of Stock',
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

/* ── Writes ── */

function assertWritten(result: { ignoredKeys: string[] }, what: string): void {
  if (result.ignoredKeys.length > 0) {
    throw new Error(
      `The ${what} was only partly saved (${result.ignoredKeys.join(', ')}). Nothing else was changed, so try again.`,
    );
  }
}

const HISTORY_LIMIT = 40;

function trimHistory(entries: StockEntry[]): StockEntry[] {
  return entries.slice(0, HISTORY_LIMIT);
}

export type CountInput = {
  product: ProductAtLocation;
  location: StockLocation;
  /** The quantity the crew physically counted, in the unit they counted in. */
  entered: number;
  unit: QuantityUnit;
  by: string;
  reason?: string;
};

/**
 * Records a physical count at one location, and saves what changed as an adjustment.
 *
 * A count sets the quantity; it never adds to it. The previous quantity is kept in the
 * row's count history, so a correction is always visible rather than silently replacing
 * the number. Nothing here touches any other location's row.
 */
export async function recordCount(input: CountInput): Promise<{ rowId: string; quantity: number; delta: number; ledgerRowId: string | null }> {
  /* A count of zero is a real count: it says the shelf is empty. Only a negative or
     unreadable entry is refused, and a pack or case of nothing is not a count at all. */
  if (!Number.isFinite(input.entered) || input.entered < 0) {
    throw new Error('Enter the quantity you counted, or 0 if there is none left.');
  }
  const units =
    input.entered === 0 && input.unit === 'each'
      ? 0
      : unitsFromQuantity(input.entered, input.unit, input.product.packInfo);
  if (units === null) {
    throw new Error(
      `This product cannot be counted in ${UNIT_WORD[input.unit]}s: the catalog does not state how many units that holds. Count it in units instead.`,
    );
  }
  const counted = round(units);
  const location = input.location;
  const now = new Date().toISOString();
  const before = input.product.row?.quantity ?? 0;
  const delta = round(counted - before);
  const summary =
    delta === 0
      ? `Counted ${counted} units, no change`
      : `Counted ${counted} units (${delta > 0 ? '+' : ''}${delta})`;

  const entry: StockEntry = {
    kind: 'count',
    summary,
    before,
    after: counted,
    entered: input.entered,
    unit: input.unit,
    reason: input.reason?.trim() || undefined,
    by: input.by,
    at: now,
  };

  const products = await listCatalogProducts();
  const product = products.find((candidate) => candidate.rowId === input.product.catalogId) ?? null;

  const baseFields: Record<string, string | number | boolean> = {
    [S.itemName]: input.product.name,
    [S.sku]: input.product.sku,
    [S.quantity]: counted,
    [S.lastCountedAt]: now,
    [S.countedBy]: input.by,
    [S.lastCountSummary]: summary,
  };
  if (!input.product.row) {
    baseFields[S.location] = location.optionId;
    if (product && product.latestCost !== null) baseFields[S.lastUnitCost] = product.latestCost;
    baseFields[S.uom] = 'EA';
  }

  if (!input.product.row) {
    const created = await createNode(STOCK_PROJECT_ID, {
      '/text': `${input.product.name} — ${location.name}`,
      ...baseFields,
      [S.counts]: JSON.stringify([entry]),
      [S.status]: STATUS_OPTION[stockStatus(counted, null)],
    });
    if (!created.id) {
      throw new Error('The count could not be saved. Check the signal and try again.');
    }
    if (created.ignoredKeys.length > 0) {
      throw new Error(
        `The count for ${input.product.name} was only partly saved (${created.ignoredKeys.join(', ')}).`,
      );
    }
    return {
      rowId: created.id,
      quantity: counted,
      delta,
      ledgerRowId: await writeCountLedger({
        sku: input.product.sku,
        name: input.product.name,
        locationName: location.name,
        delta,
        unitCost: product?.latestCost ?? null,
        by: input.by,
        reason: input.reason,
        at: now,
      }),
    };
  }

  /* An existing row: the count, its history and its status travel in one update, so the
     row never holds a quantity whose reason was not saved beside it. */
  const existing = input.product.row;
  const nextStatus = stockStatus(counted, existing.reorderPoint);
  const written = await updateNode(STOCK_PROJECT_ID, existing.rowId, {
    ...baseFields,
    [S.counts]: JSON.stringify(trimHistory([entry, ...existing.counts])),
    [S.status]: STATUS_OPTION[nextStatus],
  });
  assertWritten(written, `count for ${input.product.name}`);
  return {
    rowId: existing.rowId,
    quantity: counted,
    delta,
    ledgerRowId: await writeCountLedger({
      sku: input.product.sku,
      name: input.product.name,
      locationName: location.name,
      delta,
      unitCost: product?.latestCost ?? existing.lastUnitCost,
      by: input.by,
      reason: input.reason,
      at: now,
    }),
  };
}

/**
 * Files one physical-adjustment row in the ledger for a count that changed on-hand stock.
 * The ledger is the audit journal; a write failure here never rolls back the already-saved
 * stock count, but returns null so the caller can show that the journal is out of step.
 */
async function writeCountLedger(input: {
  sku: string;
  name: string;
  locationName: string;
  delta: number;
  unitCost: number | null;
  by: string;
  reason?: string;
  at: string;
}): Promise<string | null> {
  try {
    const result = await appendLedgerEntry({
      type: 'Physical adjustment',
      sku: input.sku,
      itemName: input.name,
      location: input.locationName,
      quantity: input.delta,
      unitCost: input.unitCost,
      source: 'Physical count',
      reference: input.reason?.trim() || undefined,
      actor: input.by,
      notes: `Count adjustment of ${input.delta >= 0 ? '+' : ''}${input.delta} units at ${input.locationName}.`,
      at: input.at,
    });
    return result.rowId;
  } catch {
    /* The stock write already succeeded; the ledger can be reconciled later. */
    return null;
  }
}

export type UsageInput = {
  product: ProductAtLocation;
  location: StockLocation;
  entered: number;
  unit: QuantityUnit;
  reason: string;
  by: string;
  /** The crew member's explicit confirmation to take stock below zero. */
  allowNegative?: boolean;
};

/**
 * Takes stock off one location for use aboard.
 *
 * The deduction reads the row fresh, so the guard uses what is on hand now rather than
 * what the screen showed a minute ago. A deduction that would go below zero is refused
 * unless the crew member explicitly authorized it, and a row nobody has counted yet has
 * nothing to take, so it is refused too.
 */
export async function recordUsage(input: UsageInput): Promise<{ rowId: string; quantity: number; taken: number; ledgerRowId: string | null }> {
  const reason = input.reason.trim();
  if (!reason) throw new Error('Say what the stock was used for, so the history means something later.');
  const units = unitsFromQuantity(input.entered, input.unit, input.product.packInfo);
  if (units === null) {
    throw new Error(
      `This product cannot be used in ${UNIT_WORD[input.unit]}s: the catalog does not state how many units that holds. Enter units instead.`,
    );
  }
  if (!input.product.row) {
    throw new Error(
      `${input.product.name} has not been counted at ${input.location.name} yet, so there is no stock there to use. Count it first.`,
    );
  }

  const fresh = (await getNodes(STOCK_PROJECT_ID)).find((node) => node.id === input.product.row?.rowId);
  if (!fresh) throw new Error('That stock row could not be read just now. Refresh and try again.');
  const row = toStockRow(fresh);

  const taken = round(units);
  const after = round(row.quantity - taken);
  if (after < 0 && !input.allowNegative) {
    throw new Error(
      `That would take ${input.product.name} below zero at ${input.location.name} (${row.quantity} on hand). Count the stock first, or authorize going negative.`,
    );
  }
  /* Only a deduction that actually crosses zero is an authorized negative. A crew member
     who ticks the box on a use that fits on the shelf has not authorized anything, so the
     history does not say they did. */
  const authorizedNegative = after < 0;

  const now = new Date().toISOString();
  const entry: StockEntry = {
    kind: 'usage',
    summary: `Used ${taken} units — ${reason}`,
    before: row.quantity,
    after,
    entered: input.entered,
    unit: input.unit,
    reason,
    ...(authorizedNegative ? { authorizedNegative: true } : {}),
    by: input.by,
    at: now,
  };

  const written = await updateNode(STOCK_PROJECT_ID, row.rowId, {
    [S.quantity]: after,
    [S.usage]: JSON.stringify(trimHistory([entry, ...row.usage])),
    [S.lastUsedAt]: now,
    [S.lastUsedFor]: reason,
    [S.status]: STATUS_OPTION[stockStatus(after, row.reorderPoint)],
  });
  assertWritten(written, `usage for ${input.product.name}`);

  /* File the consumption in the ledger journal. The fallback to a plain "Waste / breakage"
     type keeps an unknown reason auditable without guessing whether it was a recipe, a
     pour, or a spill. */
  let ledgerRowId: string | null = null;
  try {
    const ledgerResult = await appendLedgerEntry({
      type: 'Waste / breakage',
      sku: input.product.sku,
      itemName: input.product.name,
      location: input.location.name,
      quantity: -taken,
      unitCost: row.lastUnitCost,
      source: 'Usage',
      reference: reason,
      actor: input.by,
      notes: authorizationNote(input.product.name, taken, input.location.name, authorizedNegative),
      at: now,
    });
    ledgerRowId = ledgerResult.rowId;
  } catch {
    /* The stock write already succeeded; the ledger can be reconciled later. */
  }
  return { rowId: row.rowId, quantity: after, taken, ledgerRowId };
}

function authorizationNote(name: string, taken: number, locationName: string, authorizedNegative: boolean): string {
  const base = `Used ${taken} units of ${name} at ${locationName}.`;
  return authorizedNegative
    ? `${base} Authorized to go below zero.`
    : base;
}

/** Sets or clears the reorder threshold on one location's row. */
export async function setReorderPoint(row: StockRow, reorderPoint: number | null, note: string): Promise<void> {
  const fields: Record<string, string | number | boolean> = {
    [S.status]: STATUS_OPTION[stockStatus(row.quantity, reorderPoint)],
    [S.reorderNote]: note.trim(),
  };
  /* Clearing writes 0 and the "No Threshold Set" status together rather than an empty
     string, which a number field refuses. On the read side a zero threshold counts as no
     threshold, so a cleared row can never be flagged low against a stale number. */
  fields[S.reorderPoint] = reorderPoint ?? 0;
  const written = await updateNode(STOCK_PROJECT_ID, row.rowId, fields);
  assertWritten(written, `reorder point for ${row.name}`);
}

/** A threshold of zero, or none, means the crew set no alert: it is never a low-stock alert. */
function readReorderPoint(raw: number | null): number | null {
  if (raw === null || !Number.isFinite(raw) || raw <= 0) return null;
  return raw;
}

/* ── Dashboard views ── */

export type LowStockItem = {
  row: StockRow;
  status: StockStatus;
  shortfall: number | null;
};

/** Products at or below their threshold, plus out-of-stock rows, worst first. */
export function attentionItems(rows: StockRow[], locationId?: LocationId): LowStockItem[] {
  const scope = locationId ? rowsAt(rows, locationId) : rows;
  return scope
    .map((row) => {
      const status = stockStatus(row.quantity, row.reorderPoint);
      return {
        row,
        status,
        shortfall: row.reorderPoint === null ? null : round(row.reorderPoint - row.quantity),
      };
    })
    .filter((item) => item.status === 'Out of Stock' || item.status === 'Low')
    .sort((a, b) => {
      if (a.status !== b.status) return a.status === 'Out of Stock' ? -1 : 1;
      return (b.shortfall ?? 0) - (a.shortfall ?? 0) || a.row.name.localeCompare(b.row.name);
    });
}

/** Rows whose quantity moved in some way, newest first, for the adjustment feed. */
export type Adjustment = StockEntry & {
  rowId: string;
  name: string;
  sku: string;
  locationName: string;
  delta: number;
};

export function recentAdjustments(rows: StockRow[], limit = 25, kind?: 'count' | 'usage'): Adjustment[] {
  return rows
    .flatMap((row) =>
      [...row.counts, ...row.usage]
        .filter((entry) => !kind || entry.kind === kind)
        .map((entry) => ({
          ...entry,
          rowId: row.rowId,
          name: row.name,
          sku: row.sku,
          locationName: locationLabel(row.location),
          delta: round(entry.after - entry.before),
        })),
    )
    .filter((entry) => entry.delta !== 0)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, limit);
}

export type Receipt = {
  rowId: string;
  name: string;
  sku: string;
  locationName: string;
  quantity: number;
  vendor: string;
  documentId: string;
  receivedAt: string;
};

/**
 * Products an approved receipt landed, newest first. Read from the stock rows' own
 * receiving stamps, so this can only ever show receipts that actually moved stock.
 */
export function recentReceipts(rows: StockRow[], limit = 20): Receipt[] {
  return rows
    .filter((row) => row.lastReceivedAt.trim().length > 0)
    .map((row) => ({
      rowId: row.rowId,
      name: row.name,
      sku: row.sku,
      locationName: locationLabel(row.location),
      quantity: row.quantity,
      vendor: row.lastVendor,
      documentId: row.lastDocumentId,
      receivedAt: row.lastReceivedAt,
    }))
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt))
    .slice(0, limit);
}

/** Search across name, SKU and location, matching what the crew would actually type. */
export function matchesQuery(haystacks: string[], query: string): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  return haystacks.some((value) => value.toLowerCase().includes(needle));
}

/** A one-line quantity with its unit, e.g. "6 cases", "12 units". */
export function quantityLabel(quantity: number, unit: QuantityUnit): string {
  const word = UNIT_WORD[unit];
  return quantity === 1 ? `1 ${word}` : `${quantity} ${word}s`;
}

export { formatHst, readPackInfo, availableUnits, toCatalogProduct };
