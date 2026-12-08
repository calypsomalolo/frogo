/**
 * Reorder planning and seasonal purchasing (Phase 2C).
 *
 * Two different facts live in this file and are never mixed:
 *
 *   PURCHASING  - what the ship ordered, read from the Sysco/HFM purchase history. It is a
 *                 money and cadence record. It is NOT what the crew used, and it is not
 *                 what is on the shelf.
 *   CONSUMPTION - what the crew actually took off a shelf, read only from the usage
 *                 history the Usage screen writes.
 *
 * A suggestion is built from consumption when there is verified consumption, and it says
 * so on its face when it is standing on purchasing alone. Nothing here writes stock:
 * suggestions are advisory, no order is ever placed, and Quantity On Hand is untouched.
 *
 * Per-product settings (minimum stock, reorder point, lead time, order multiple, days of
 * cover) live on the stock row, so they are per product per vessel, and only a manager
 * saves them.
 *
 * When a product has no counted row at a location, there is no count there. That is
 * reported as "Awaiting Initial Stock Count", never as a quantity of zero.
 */
import { getFieldNumber, getFieldValue, getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import {
  PURCHASE_CONFIRMATIONS_PROJECT_ID,
  exactSku,
  type CatalogProduct,
} from '@/lib/inventoryCatalog';
import {
  COUNTABLE_LOCATIONS,
  LOCATIONS,
  type LocationId,
  type StockLocation,
  type StockRow,
} from '@/lib/inventoryStock';
import type { PackInfo } from '@/lib/inventoryPacks';
import { STOCK_PROJECT_ID } from '@/lib/inventoryReceiving';

/* ── Settings carried on a stock row ── */

const P = {
  minimum: '/attributes/@stkmn',
  leadTime: '/attributes/@stklt',
  orderMultiple: '/attributes/@stkmo',
  daysOfCover: '/attributes/@stkdr',
  reorderPoint: '/attributes/@stkro',
  status: '/attributes/@stkcs',
  suggested: '/attributes/@stksc',
} as const;

export const DEFAULT_LEAD_TIME_DAYS = 7;
export const DEFAULT_DAYS_OF_COVER = 14;

export type PlanningRow = StockRow & {
  /** The level the crew never wants to go below. Null until a manager sets it. */
  minimumStock: number | null;
  /** Days between ordering and the delivery landing. Null falls back to the default. */
  leadTimeDays: number | null;
  /** Order in whole multiples, e.g. 12 when the supplier ships by the dozen. */
  orderMultiple: number | null;
  /** How many days of stock an order should cover. */
  daysOfCover: number | null;
  /** True only after someone actually counted this product here. */
  counted: boolean;
  /** Units last suggested to this manager, so a changed suggestion can say so. */
  lastSuggested: number | null;
};

const EMPTY_NODE: GenesisNode = { id: '', fieldValues: {}, parentId: null };

function positiveOrNull(value: number | null): number | null {
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  return value;
}

function planFromNode(base: StockRow, node: GenesisNode | undefined): PlanningRow {
  const source = node ?? EMPTY_NODE;
  return {
    ...base,
    minimumStock: positiveOrNull(getFieldNumber(source, 'Minimum Stock', P.minimum)),
    leadTimeDays: positiveOrNull(getFieldNumber(source, 'Lead Time Days', P.leadTime)),
    orderMultiple: positiveOrNull(getFieldNumber(source, 'Order Multiple', P.orderMultiple)),
    daysOfCover: positiveOrNull(getFieldNumber(source, 'Days of Cover', P.daysOfCover)),
    counted: base.lastCountedAt.trim().length > 0,
    lastSuggested: positiveOrNull(getFieldNumber(source, 'Last Suggested Order', P.suggested)),
  };
}

/**
 * Types the planning settings onto rows that came from listStockRows, which reads the
 * Phase 2A/2B fields only. One extra read of the stock project, joined by row id.
 */
export async function listPlanningRows(baseRows: StockRow[]): Promise<PlanningRow[]> {
  const nodes = await getNodes(STOCK_PROJECT_ID);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  return baseRows.map((row) => planFromNode(row, byId.get(row.rowId)));
}

export type PlanningSettingsInput = {
  minimumStock: number | null;
  reorderPoint: number | null;
  leadTimeDays: number | null;
  orderMultiple: number | null;
  daysOfCover: number | null;
  note: string;
};

const STATUS_OPTION: Record<string, string> = {
  'In Stock': 'opt-ok',
  Low: 'opt-low',
  'Out of Stock': 'opt-out',
  'No Threshold Set': 'opt-nothr',
};

/**
 * Saves a manager's reorder settings on one location's row.
 *
 * The threshold and the status travel together, exactly as the existing threshold save
 * does, so a row never shows a status computed from a number it no longer holds. The
 * quantity is never part of this write: settings decide when to order, not what is there.
 */
export async function savePlanningSettings(row: PlanningRow, input: PlanningSettingsInput): Promise<void> {
  const threshold = input.reorderPoint !== null && input.reorderPoint > 0 ? input.reorderPoint : null;
  const status =
    row.quantity <= 0 ? 'Out of Stock' : threshold === null ? 'No Threshold Set' : row.quantity <= threshold ? 'Low' : 'In Stock';
  const fields: Record<string, string | number | boolean> = {
    [P.reorderPoint]: threshold ?? 0,
    '/attributes/@stkrd': input.note.trim(),
    [P.minimum]: input.minimumStock ?? 0,
    [P.leadTime]: input.leadTimeDays ?? 0,
    [P.orderMultiple]: input.orderMultiple ?? 0,
    [P.daysOfCover]: input.daysOfCover ?? 0,
    [P.status]: STATUS_OPTION[status],
  };
  const written = await updateNode(STOCK_PROJECT_ID, row.rowId, fields);
  if (written.ignoredKeys.length > 0) {
    throw new Error(
      `The settings for ${row.name} were only partly saved (${written.ignoredKeys.join(', ')}). Try again.`,
    );
  }
}

/**
 * Records the suggestion a manager actually looked at, so the next visit can say whether
 * the number moved. Advice changes when a count, a usage entry or a setting changes, so
 * without this the crew cannot tell a fresh suggestion from one they already acted on.
 * It never records an order and never touches stock.
 */
export async function recordSuggestions(recs: ReorderRecommendation[]): Promise<number> {
  const changed = recs.filter(
    (rec) =>
      rec.suggestedUnits !== null &&
      rec.rowId.indexOf('catalog:') !== 0 &&
      rec.row.lastSuggested !== rec.suggestedUnits,
  );
  for (const rec of changed) {
    await updateNode(STOCK_PROJECT_ID, rec.rowId, { [P.suggested]: rec.suggestedUnits ?? 0 });
  }
  return changed.length;
}

/* ── Historical purchasing ── */

/** One order from the Sysco/HFM history. A purchase record, never a receipt. */
export type PurchaseRecord = {
  orderNumber: string;
  /** Calendar day the supplier shipped it, `YYYY-MM-DD`, or '' when the date could not be read. */
  date: string;
  /** Display text of the stored date, which keeps the workbook serial. */
  dateLabel: string;
  amount: number | null;
  status: string;
};

const H = {
  number: '/attributes/@ordno',
  date: '/attributes/@orddt',
  amount: '/attributes/@ordam',
  status: '/attributes/@ordst',
} as const;

/** The ISO day from a stored date, which the import wrote as "2026-11-16 (serial 46337)". */
function isoDay(raw: string): string {
  const match = raw.match(/(\d{4}-\d{2}-\d{2})/);
  return match ? match[1] : '';
}

const STATUS_NAME: Record<string, string> = {
  'opt-conf': 'Order confirmation - not received',
  'opt-recv': 'Received',
  'opt-canc': 'Cancelled',
};

function statusName(raw: string): string {
  const clean = raw.trim();
  if (!clean) return 'Order confirmation - not received';
  return STATUS_NAME[clean] ?? clean;
}

/**
 * Every row of the purchase history, oldest first.
 *
 * These rows are order confirmations imported from a supplier workbook. They say what was
 * ordered and when, which is what a per-month spend pattern is built from. They are not
 * deliveries and carry no per-item quantities, so they can never stand in for stock.
 */
export async function listPurchaseHistory(): Promise<PurchaseRecord[]> {
  const nodes = await getNodes(PURCHASE_CONFIRMATIONS_PROJECT_ID);
  return nodes
    .map((node) => {
      const dateLabel = getFieldValue(node, 'Ship Date', H.date) ?? '';
      return {
        orderNumber: (getFieldValue(node, 'Order Number', H.number) ?? '').trim(),
        date: isoDay(dateLabel),
        dateLabel,
        amount: getFieldNumber(node, 'Amount Ordered', H.amount),
        status: statusName(getFieldValue(node, 'Record Status', H.status) ?? ''),
      };
    })
    .filter((record) => record.orderNumber.length > 0 || record.date.length > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export type SupplierHistory = {
  orders: number;
  totalSpend: number;
  /** Median days between two consecutive orders. Null with fewer than three dated orders. */
  daysBetweenOrders: number | null;
  firstOrder: string;
  lastOrder: string;
  /** Orders still marked as a confirmation, never received. */
  notReceived: number;
};

export function supplierHistory(records: PurchaseRecord[]): SupplierHistory {
  const live = records.filter((record) => !record.status.toLowerCase().includes('cancel'));
  const priced = live.filter((record) => record.amount !== null && record.amount > 0);
  const dates = live.map((record) => record.date).filter((value) => value.length === 10);
  const gaps: number[] = [];
  for (let index = 1; index < dates.length; index += 1) {
    const gap = daysBetween(dates[index - 1], dates[index]);
    if (gap !== null && gap > 0) gaps.push(gap);
  }
  gaps.sort((a, b) => a - b);
  return {
    orders: live.length,
    totalSpend: round(priced.reduce((sum, record) => sum + (record.amount ?? 0), 0)),
    daysBetweenOrders: gaps.length > 0 ? gaps[Math.floor(gaps.length / 2)] : null,
    firstOrder: dates[0] ?? '',
    lastOrder: dates[dates.length - 1] ?? '',
    notReceived: records.filter((record) => record.status.toLowerCase().includes('not received')).length,
  };
}

/* ── Calendar helpers (Hawaii, which is where the fleet orders) ── */

const MONTH_NAMES = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
];

export const MONTH_SHORT = MONTH_NAMES.map((name) => name.slice(0, 3));

function parseDay(iso: string): Date | null {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return null;
  return new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
}

/** Whole days from `from` to `to`, both `YYYY-MM-DD`. */
export function daysBetween(from: string, to: string): number | null {
  const a = parseDay(from);
  const b = parseDay(to);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / 86_400_000);
}

/** Today's calendar day in Hawaii, which is the day the crew running the app calls "today". */
export function todayHst(): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date());
}

/** Days into the year's own season, used to place a month on the seasonal ring. */
export function seasonPhase(monthIndex: number): 'Winter' | 'Spring' | 'Summer' | 'Autumn' {
  if (monthIndex <= 1 || monthIndex === 11) return 'Winter';
  if (monthIndex <= 4) return 'Spring';
  if (monthIndex <= 7) return 'Summer';
  return 'Autumn';
}

/* ── Seasonal purchasing, by month ── */

export type MonthBucket = {
  /** `YYYY-MM`. */
  key: string;
  label: string;
  monthIndex: number;
  orders: number;
  spend: number;
  /** Spend in this month divided by the average month that has orders. Null with no spend. */
  index: number | null;
};

export type Seasonality = {
  months: MonthBucket[];
  totalSpend: number;
  /** Mean spend across the months that actually have orders. */
  averageMonthSpend: number | null;
  peak: MonthBucket | null;
  trough: MonthBucket | null;
  /** Spread between peak and trough, as a percentage of the average month. */
  swingPercent: number | null;
  /** The same calendar month a year ago, and the last 3 months, side by side. */
  sameMonthLastYear: { month: string; spend: number; orders: number } | null;
  lastNinetyDays: { spend: number; orders: number };
  /** Enough months with orders to call the pattern a pattern. */
  confident: boolean;
  monthsWithOrders: number;
};

/**
 * Purchasing by calendar month over the trailing 12 months.
 *
 * This is spend, not usage. A big month can mean a busy season or a one-off restock, and
 * the screen says so. Twelve months is the window because a seasonal claim needs a year.
 */
export function buildSeasonality(records: PurchaseRecord[], today = todayHst()): Seasonality {
  const todayDate = parseDay(today) ?? new Date();
  const anchor = new Date(Date.UTC(todayDate.getUTCFullYear(), todayDate.getUTCMonth(), 1));
  const buckets: MonthBucket[] = [];
  for (let offset = 11; offset >= 0; offset -= 1) {
    const cursor = new Date(Date.UTC(anchor.getUTCFullYear(), anchor.getUTCMonth() - offset, 1));
    buckets.push({
      key: `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`,
      label: `${MONTH_SHORT[cursor.getUTCMonth()]} ${String(cursor.getUTCFullYear()).slice(2)}`,
      monthIndex: cursor.getUTCMonth(),
      orders: 0,
      spend: 0,
      index: null,
    });
  }
  const byKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  for (const record of records) {
    if (record.date.length !== 10) continue;
    const bucket = byKey.get(record.date.slice(0, 7));
    if (!bucket) continue;
    bucket.orders += 1;
    if (record.amount !== null && record.amount > 0) bucket.spend = round(bucket.spend + record.amount);
  }
  const withOrders = buckets.filter((bucket) => bucket.orders > 0);
  const average =
    withOrders.length > 0 ? withOrders.reduce((sum, bucket) => sum + bucket.spend, 0) / withOrders.length : null;
  for (const bucket of buckets) {
    bucket.index = average && average > 0 && bucket.orders > 0 ? round(bucket.spend / average) : null;
  }

  const peak = withOrders.reduce<MonthBucket | null>(
    (best, bucket) => (best === null || bucket.spend > best.spend ? bucket : best),
    null,
  );
  const trough = withOrders.reduce<MonthBucket | null>(
    (worst, bucket) => (worst === null || bucket.spend < worst.spend ? bucket : worst),
    null,
  );
  const swingPercent =
    peak && trough && average && average > 0 ? Math.round(((peak.spend - trough.spend) / average) * 100) : null;

  const yearAgoKey = `${anchor.getUTCFullYear() - 1}-${String(anchor.getUTCMonth() + 1).padStart(2, '0')}`;
  const yearAgo = buckets.find((bucket) => bucket.key === yearAgoKey) ?? null;
  const lastThree = buckets.slice(-3);

  return {
    months: buckets,
    totalSpend: round(buckets.reduce((sum, bucket) => sum + bucket.spend, 0)),
    averageMonthSpend: average === null ? null : round(average),
    peak,
    trough,
    swingPercent,
    sameMonthLastYear: yearAgo
      ? { month: yearAgo.label, spend: yearAgo.spend, orders: yearAgo.orders }
      : null,
    lastNinetyDays: {
      spend: round(lastThree.reduce((sum, bucket) => sum + bucket.spend, 0)),
      orders: lastThree.reduce((sum, bucket) => sum + bucket.orders, 0),
    },
    confident: withOrders.length >= 6,
    monthsWithOrders: withOrders.length,
  };
}

/** A product's quoted cost band from the price summary: a price picture, not a usage picture. */
export function costBand(product: CatalogProduct | null): { latest: number | null; low: number | null; high: number | null } {
  if (!product) return { latest: null, low: null, high: null };
  return { latest: product.latestCost, low: product.lowCost, high: product.highCost };
}

/* ── Verified consumption ── */

export type Consumption = {
  /** Units taken off the shelf in the last 90 days, from the row's usage history only. */
  units90: number;
  /** Units used per day, measured over the days the row has actually been in use. */
  perDay: number | null;
  entries: number;
  lastUsedAt: string;
  /** Three or more logged uses across 30+ days: enough for a rate to be a measurement, not a guess. */
  verified: boolean;
};

/** Consumption read from the row's own usage history. Counts are not usage. */
export function consumptionOf(row: StockRow, today = todayHst()): Consumption {
  const cutoff = parseDay(today);
  const entries = row.usage.filter((entry) => {
    if (!cutoff) return true;
    const at = new Date(entry.at);
    return Number.isFinite(at.getTime()) ? at.getTime() >= cutoff.getTime() - 90 * 86_400_000 : false;
  });
  const units90 = round(entries.reduce((sum, entry) => sum + Math.max(0, entry.before - entry.after), 0));
  const first = [...entries].sort((a, b) => a.at.localeCompare(b.at))[0];
  const days = first ? Math.max(1, daysBetween(first.at.slice(0, 10), today) ?? 90) : null;
  return {
    units90,
    perDay: days !== null && units90 > 0 ? round(units90 / days) : null,
    entries: entries.length,
    lastUsedAt: row.lastUsedAt,
    /* One withdrawal is not a rate. Every suggestion resting on usage reports how many
       logged uses it stands on, so the screen never dresses one entry up as a forecast. */
    verified: entries.length >= 3 && days !== null && days >= 30 && units90 > 0,
  };
}

/* ── The recommendation ── */

export type ReorderBasis = 'verified-usage' | 'purchasing-estimate' | 'awaiting-count';

export type ReorderUrgency = 'order-now' | 'soon' | 'watch' | 'awaiting-count';

export type ReorderRecommendation = {
  rowId: string;
  sku: string;
  name: string;
  location: StockLocation;
  row: PlanningRow;
  catalogId: string | null;
  /** What this advice stands on. Always shown; the advisory never pretends to be more. */
  basis: ReorderBasis;
  /** Counted quantity, or null when nobody has counted this product here yet. */
  onHand: number | null;
  reorderPoint: number | null;
  minimumStock: number | null;
  leadTimeDays: number;
  daysOfCover: number;
  orderMultiple: number | null;
  /** Units to suggest ordering; null when it cannot be computed honestly yet. */
  suggestedUnits: number | null;
  /** Case pack stated by the catalog for this product, or null when it states none exactly. */
  packPerCase: number | null;
  /** Same suggestion in cases, when the catalog states the case pack exactly. */
  suggestedCases: number | null;
  /** What it would cost at the latest quoted price. A quote, not an invoice. */
  estimatedCost: number | null;
  consumption: Consumption;
  /** One phrase the crew reads first. */
  headline: string;
  /** Why this many, in the crew's language. */
  reason: string;
  /** Days of cover left at the logged rate. Null without a verified rate. */
  daysLeft: number | null;
  urgency: ReorderUrgency;
};

function roundToMultiple(value: number, multiple: number | null): number {
  if (multiple === null || multiple <= 1) return Math.ceil(value);
  return Math.ceil(value / multiple) * multiple;
}

function caseCost(units: number | null, product: CatalogProduct | null): number | null {
  if (units === null || !product || product.latestCost === null) return null;
  const perCase = product.packInfo.perCase;
  if (perCase && perCase > 0) return round((units / perCase) * product.latestCost);
  return null;
}

export type RecommendationInput = {
  row: PlanningRow;
  catalog: CatalogProduct | null;
  today?: string;
};

/**
 * The advisory order for one product at one location.
 *
 * With verified usage, the order covers lead time plus the cover days and tops up to the
 * minimum. Without usage, the app refuses to invent a rate: the suggestion is only the gap
 * between what was counted and the level the manager set, labelled as an estimate. With no
 * count at all, the answer is "Awaiting Initial Stock Count".
 */
export function recommendFor({ row, catalog, today = todayHst() }: RecommendationInput): ReorderRecommendation {
  const consumption = consumptionOf(row, today);
  const leadTimeDays = row.leadTimeDays ?? DEFAULT_LEAD_TIME_DAYS;
  const daysOfCover = row.daysOfCover ?? DEFAULT_DAYS_OF_COVER;
  const multiple = row.orderMultiple;
  const counted = row.counted;
  const base = {
    rowId: row.rowId,
    sku: row.sku,
    name: row.name,
    location: row.location ?? LOCATIONS[LOCATIONS.length - 1],
    row,
    catalogId: catalog?.rowId ?? null,
    reorderPoint: row.reorderPoint,
    minimumStock: row.minimumStock,
    leadTimeDays,
    daysOfCover,
    orderMultiple: multiple,
    consumption,
  };

  if (!counted) {
    return {
      ...base,
      basis: 'awaiting-count',
      onHand: null,
      suggestedUnits: null,
      packPerCase: null,
      suggestedCases: null,
      estimatedCost: null,
      headline: 'Awaiting Initial Stock Count',
      reason:
        'Nothing has been counted here yet, so there is no level to order against. Count this product and the advice fills in.',
      daysLeft: null,
      urgency: 'awaiting-count',
    };
  }

  const onHand = row.quantity;
  const target = row.minimumStock;
  const threshold = row.reorderPoint ?? row.minimumStock;

  if (consumption.verified && consumption.perDay !== null && consumption.perDay > 0) {
    const need = (leadTimeDays + daysOfCover) * consumption.perDay + (target ?? 0) - onHand;
    const daysLeft = round(onHand / consumption.perDay);
    if (need <= 0) {
      return {
        ...base,
        basis: 'verified-usage',
        onHand,
        suggestedUnits: null,
        packPerCase: null,
        suggestedCases: null,
        estimatedCost: null,
        headline: 'Covered',
        reason: `${consumption.entries} logged uses work out at ${round(consumption.perDay * 7)} units a week, so ${onHand} on hand lasts about ${daysLeft} days.`,
        daysLeft,
        urgency: 'watch',
      };
    }
    const units = roundToMultiple(need, multiple);
    const perCase = catalog?.packInfo.perCase ?? null;
    return {
      ...base,
      basis: 'verified-usage',
      onHand,
      suggestedUnits: units,
      packPerCase: perCase,
      suggestedCases: perCase ? round(units / perCase) : null,
      estimatedCost: caseCost(units, catalog),
      headline: `Order ${units} units`,
      reason: `${consumption.entries} logged uses work out at ${consumption.perDay} units a day. ${leadTimeDays} days of supplier lead time plus ${daysOfCover} days of cover, topped up to the ${target ?? 0} unit minimum, less ${onHand} on hand.`,
      daysLeft,
      urgency: daysLeft <= leadTimeDays ? 'order-now' : 'soon',
    };
  }

  /* No usage logged. The only honest input left is counted stock against the level the
     manager set, so the advice is a restock gap and is labelled as an estimate. */
  if (threshold === null) {
    return {
      ...base,
      basis: 'purchasing-estimate',
      onHand,
      suggestedUnits: null,
      packPerCase: null,
      suggestedCases: null,
      estimatedCost: null,
      headline: 'Set a reorder level',
      reason: `Counted at ${onHand} units with no logged usage in the last 90 days, so no rate can be worked out. Set a minimum and a reorder point to get an order suggestion.`,
      daysLeft: null,
      urgency: 'watch',
    };
  }

  const gap = threshold - onHand;
  if (gap <= 0) {
    return {
      ...base,
      basis: 'purchasing-estimate',
      onHand,
      suggestedUnits: null,
      packPerCase: null,
      suggestedCases: null,
      estimatedCost: null,
      headline: 'Above its level',
      reason: `${onHand} units counted is above the ${threshold} unit level. With no logged usage in the last 90 days, this compares the count with the level only.`,
      daysLeft: null,
      urgency: 'watch',
    };
  }

  const units = roundToMultiple(gap, multiple);
  const perCase = catalog?.packInfo.perCase ?? null;
  return {
    ...base,
    basis: 'purchasing-estimate',
    onHand,
    suggestedUnits: units,
    packPerCase: perCase,
    suggestedCases: perCase ? round(units / perCase) : null,
    estimatedCost: caseCost(units, catalog),
    headline: `Order ${units} units to reach ${threshold}`,
    reason: `${onHand} units counted against a ${threshold} unit level. With no logged usage in the last 90 days this is a purchasing estimate, not forecast consumption.`,
    daysLeft: null,
    urgency: 'order-now',
  };
}

function rank(item: ReorderRecommendation): number {
  if (item.urgency === 'order-now') return 3;
  if (item.urgency === 'soon') return 2;
  if (item.urgency === 'watch') return 1;
  return 0;
}

/** A row that does not exist yet: known to the catalog, never counted anywhere. */
function unstartedRow(product: CatalogProduct, locationId: LocationId): PlanningRow {
  const location = LOCATIONS.find((entry) => entry.id === locationId) ?? COUNTABLE_LOCATIONS[0];
  const packInfo: PackInfo = product.packInfo;
  return {
    rowId: `catalog:${product.rowId}`,
    sku: product.sku,
    name: product.description || product.sku,
    uom: product.size || '',
    location,
    /* A placeholder only: `counted` is false, so no screen reads this number as stock. */
    quantity: 0,
    lastUnitCost: product.latestCost ?? null,
    reorderPoint: null,
    reorderNote: '',
    lastVendor: product.vendor ?? '',
    lastReceivedAt: '',
    lastCountedAt: '',
    countedBy: '',
    lastCountSummary: '',
    lastUsedAt: '',
    lastUsedFor: '',
    lastRecordId: '',
    lastDocumentId: '',
    counts: [],
    usage: [],
    packInfo,
    catalogId: product.rowId,
    minimumStock: null,
    leadTimeDays: null,
    orderMultiple: null,
    daysOfCover: null,
    counted: false,
    lastSuggested: null,
  };
}

/**
 * Every product worth advising on at one location, most urgent first: the rows that
 * exist here, plus the catalog products that have no row here yet, so a product nobody
 * has counted is visible as waiting rather than missing.
 */
export function recommendationsFor(
  rows: PlanningRow[],
  catalog: CatalogProduct[],
  locationId: LocationId,
  today = todayHst(),
): ReorderRecommendation[] {
  const bySku = new Map(
    catalog.filter((product) => product.sku).map((product) => [exactSku(product.sku), product]),
  );
  const at = rows.filter((row) => row.location?.id === locationId);
  const known = new Set(at.map((row) => exactSku(row.sku)).filter(Boolean));
  const missing = catalog
    .filter((product) => product.sku && !known.has(exactSku(product.sku)))
    .map((product): PlanningRow => unstartedRow(product, locationId));
  const seen = new Set<string>();
  const unique = [...at, ...missing].filter((row) => {
    const key = exactSku(row.sku) || row.rowId;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return unique
    .map((row) => recommendFor({ row, catalog: row.sku ? bySku.get(exactSku(row.sku)) ?? null : null, today }))
    .sort((a, b) => rank(b) - rank(a) || a.name.localeCompare(b.name));
}

export type LocationReadiness = {
  location: StockLocation;
  /** Products with a counted row here. */
  countedProducts: number;
  /** Rows carrying a minimum or a reorder point. */
  withSettings: number;
  /** Rows that exist but have never been counted. */
  awaitingCount: number;
  /** The catalog products with no row here at all, which is the work left to do. */
  catalogProducts: number;
  notStarted: number;
};

/** How far a location is from giving real advice: counted products and settings. */
export function readiness(
  rows: PlanningRow[],
  catalog: CatalogProduct[],
  locationId: LocationId,
): LocationReadiness {
  const location = LOCATIONS.find((entry) => entry.id === locationId) ?? COUNTABLE_LOCATIONS[0];
  const at = rows.filter((row) => row.location?.id === locationId);
  const counted = at.filter((row) => row.lastCountedAt.trim().length > 0);
  const skus = new Set(at.map((row) => exactSku(row.sku)).filter(Boolean));
  return {
    location,
    countedProducts: counted.length,
    withSettings: at.filter((row) => row.reorderPoint !== null || row.minimumStock !== null).length,
    awaitingCount: at.length - counted.length,
    catalogProducts: catalog.length,
    notStarted: catalog.filter((product) => product.sku && !skus.has(exactSku(product.sku))).length,
  };
}

/** Locations a manager can plan for: the vessels and shared storage, never the pool. */
export const PLANNING_LOCATIONS = COUNTABLE_LOCATIONS;

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

export { MONTH_NAMES };
