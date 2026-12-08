/**
 * Maui County DLC-028(h) — Tour or Cruise Vessel Gross Liquor Sales Report — calculation.
 *
 * Verified form fields (fetched from mauicounty.gov, DocumentCenter/View/115130):
 *   1. Total Gross Liquor Sales over the period
 *   2. Beginning Inventory (wholesale) at the period start date
 *   3. Amount of Liquor Purchased (wholesale) over the period
 *   4. Ending Inventory (wholesale) at the period end date
 *   5. Total Cost of Liquor Sold (wholesale) = #2 + #3 − #4
 * plus licensee metadata (Fiscal Year, Licensee, Trade Name, Premises Address, License No.)
 * and a signature block (Date, Signature, Name/Title, Phone, Email).
 *
 * This module only computes. It never certifies or submits a report. Gaps — a missing
 * opening balance, an unpriced line, a period with no records — are surfaced as explicit
 * warnings so management can review before anything is printed or exported.
 */
import { listLedgerRows, type LedgerRow } from '@/lib/inventoryLedger';
import {
  reconcileReceipts,
  unresolvedDiscrepancies,
  type ReconciliationResult,
} from '@/lib/inventoryLedgerReconcile';

function round(value: number): number {
  return Math.round(value * 100) / 100;
}

/* ── Periods ── */

export type ReportPeriod =
  | { kind: 'current' }
  | { kind: 'custom'; from: string; to: string }
  | { kind: 'monthly'; year: number; month: number } // month is 0-based
  | { kind: 'annual' } // July 1 through June 30
  | { kind: 'historical'; from: string; to: string };

export type PeriodBounds = { from: string; to: string; label: string };

/** Hawaii local day (YYYY-MM-DD) for an instant, matching inventoryInvoices.hstDayKey. */
export function hstDay(iso: string | Date = new Date()): string {
  const date = iso instanceof Date ? iso : new Date(iso);
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(safe);
}

function dayStartHst(day: string): string {
  // A Hawaii calendar day begins at UTC-10. Store as an ISO instant at 10:00 UTC = 00:00 HST.
  return `${day}T10:00:00.000Z`;
}

function dayEndHst(day: string): string {
  // The instant after the last Hawaii minute of `day`, exclusive.
  const [year, month, dayNum] = day.split('-').map(Number);
  const next = new Date(Date.UTC(year, (month ?? 1) - 1, (dayNum ?? 1) + 1));
  const nextKey = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(next);
  return dayStartHst(nextKey);
}

function customDay(from: string, to: string): PeriodBounds {
  // A date from a <input type="date"> is YYYY-MM-DD; the ledger compares ISO instants, so
  // bound local Hawaii days the same way the other periods do. A missing date yields a very
  // wide, non-matching bound so the caller surfaces it rather than silently matching nothing.
  const start = from ? dayStartHst(from) : '0000';
  const end = to ? dayEndHst(to) : '9999';
  return { from: start, to: end, label: `${from} → ${to}` };
}

export function resolvePeriod(period: ReportPeriod, now: Date = new Date()): PeriodBounds {
  if (period.kind === 'current') {
    // "Current" is the open July-to-June fiscal year we are inside now.
    return fiscalYearContaining(now);
  }
  if (period.kind === 'custom') return customDay(period.from, period.to);
  if (period.kind === 'monthly') {
    const year = period.year;
    const month = period.month;
    const first = new Date(Date.UTC(year, month, 1));
    const last = new Date(Date.UTC(year, month + 1, 0));
    const from = hstDay(first);
    const to = hstDay(last);
    const label = `${monthName(month)} ${year}`;
    return { from: dayStartHst(from), to: dayEndHst(to), label };
  }
  if (period.kind === 'annual') {
    const jan = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
    // The July 1 to June 30 year that contains `now`.
    return fiscalYear(jan, now);
  }
  // historical is a custom pair in practice.
  return customDay(period.from, period.to);
}

function fiscalYearContaining(now: Date): PeriodBounds {
  const jan = now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1;
  return fiscalYear(jan, now);
}

function fiscalYear(startYear: number, now: Date): PeriodBounds {
  const from = `${startYear}-07-01`;
  const to = `${startYear + 1}-06-30`;
  // The fiscal year may extend past "now" for a running year: use now if it is earlier.
  const endDay = hstDay(now) < to ? hstDay(now) : to;
  return {
    from: dayStartHst(from),
    to: dayEndHst(endDay),
    label: `Fiscal Year Jul ${startYear} – Jun ${startYear + 1}`,
  };
}

function monthName(month: number): string {
  return new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' })
    .format(new Date(Date.UTC(2020, month, 1)));
}

/* ── Report computation ── */

export type ComplianceGap = {
  severity: 'warning' | 'info';
  message: string;
};

export type LiquorComplianceReport = {
  period: PeriodBounds;
  /** Field 1 — gross reportable liquor sales. null when no sales were recorded for the period. */
  grossLiquorSales: number | null;
  /** Field 2 — opening inventory at wholesale. */
  openingInventory: number | null;
  /** Field 3 — wholesale liquor purchases over the period. */
  liquorPurchases: number | null;
  /** Field 4 — closing inventory at wholesale. */
  closingInventory: number | null;
  /** Field 5 — cost of liquor sold = opening + purchases − closing. */
  costOfLiquorSold: number | null;
  /** All ledger activity inside the period, newest first. */
  rows: LedgerRow[];
  /** Gaps that must be reviewed before certification. */
  gaps: ComplianceGap[];
  /** Whether every required field has a verified value. */
  complete: boolean;
};

function inPeriod(at: string, from: string, to: string): boolean {
  if (!at) return false;
  return at >= from && at < to;
}

/**
 * Computes the report from the perpetual ledger. The ledger is the single source, so a
 * missing opening balance or an unpriced purchase is surfaced as a gap, never papered over.
 */
/** Last-cost per item: the most recent known acquisition cost, keyed by SKU or item name. */
function lastCostByItem(rows: LedgerRow[]): Map<string, number> {
  const byKey = new Map<string, number>();
  for (const row of [...rows].sort((a, b) => b.transactedAt.localeCompare(a.transactedAt))) {
    if (row.unitCost == null) continue;
    const key = itemKey(row);
    if (!byKey.has(key)) byKey.set(key, row.unitCost);
  }
  return byKey;
}

function itemKey(row: { sku: string; itemName: string }): string {
  return (row.sku || row.itemName || '').trim().toLowerCase();
}

/** Net on-hand quantity per item after replaying every ledger movement up to `end` (exclusive). */
function onHandAt(rows: LedgerRow[], end: string): Map<string, number> {
  const bal = new Map<string, number>();
  const chrono = [...rows]
    .filter((row) => row.transactedAt && row.transactedAt < end)
    .sort((a, b) => a.transactedAt.localeCompare(b.transactedAt));
  for (const row of chrono) {
    const key = itemKey(row);
    bal.set(key, (bal.get(key) ?? 0) + row.quantity);
  }
  return bal;
}

/** Value a stock quantity at its item's last known unit cost (0 when unpriced). */
function valueQuantity(
  quantity: number,
  cost: number | null,
): { valued: number; unpriced: boolean } {
  if (cost == null) {
    return { valued: 0, unpriced: quantity > 0 };
  }
  return { valued: round(quantity * cost), unpriced: false };
}

export async function computeLiquorReport(
  period: ReportPeriod,
  rows: LedgerRow[] = [],
  reconciliation?: ReconciliationResult,
): Promise<LiquorComplianceReport> {
  const bounds = resolvePeriod(period);
  const all = rows.length > 0 ? rows : await listLedgerRows();
  const activity = all.filter((row) => inPeriod(row.transactedAt, bounds.from, bounds.to));

  // Field 1 — gross reportable liquor sales. Sale rows carry value in extended cost when
  // priced; unpriced sale lines are surfaced as a gap rather than folded into a guess.
  const sales = activity.filter((row) => row.type === 'Sale');
  let grossLiquorSales: number | null = null;
  let unpricedSales = 0;
  if (sales.length > 0) {
    grossLiquorSales = sales.reduce((sum, row) => sum + (row.extendedCost ?? 0), 0);
    unpricedSales = sales.filter((row) => row.unitCost == null).length;
  }

  // Field 3 — wholesale liquor purchases (goods received) over the period.
  const purchases = activity.filter((row) => row.type === 'Goods received');
  const liquorPurchases = purchases.reduce((sum, row) => sum + (row.extendedCost ?? 0), 0);

  // Field 2 — opening inventory: the latest verified Opening-balance snapshot on or before
  // the period start, valued at that snapshot. A missing opening is a gap, never invented.
  const openRows = all.filter(
    (row) => row.type === 'Opening balance' && row.transactedAt && row.transactedAt <= bounds.from,
  );
  let openingInventory: number | null = null;
  if (openRows.length > 0) {
    const latest = openRows.reduce((a, b) => (a.transactedAt >= b.transactedAt ? a : b));
    const cost = lastCostByItem(all.filter((r) => r.transactedAt && r.transactedAt < bounds.from)).get(
      itemKey(latest),
    );
    openingInventory = valueQuantity(latest.quantity, cost ?? latest.unitCost).valued;
  }

  // Field 4 — closing inventory: reconstruct on-hand by replaying all movements to the period
  // end, then value each item at its last known cost. The ledger's true balance, not one row.
  const onHand = onHandAt(all, bounds.to);
  const closingCosts = lastCostByItem(all.filter((row) => row.transactedAt && row.transactedAt < bounds.to));
  let closingInventory: number | null = null;
  let unpricedOnHand = 0;
  if (onHand.size > 0) {
    let valued = 0;
    for (const [key, qty] of onHand.entries()) {
      const result = valueQuantity(qty, closingCosts.get(key) ?? null);
      valued += result.valued;
      if (result.unpriced) unpricedOnHand += 1;
    }
    closingInventory = valued;
  }

  // Field 5 — cost of liquor sold = opening + purchases − closing.
  const canComputeCost =
    openingInventory != null && liquorPurchases != null && closingInventory != null;
  const costOfLiquorSold = canComputeCost
    ? round(openingInventory! + liquorPurchases! - closingInventory!)
    : null;

  const gaps: ComplianceGap[] = [];
  if (openingInventory == null) {
    gaps.push({
      severity: 'warning',
      message: 'No verified opening balance is recorded for this period. Beginning inventory cannot be calculated.',
    });
  }
  if (closingInventory == null) {
    gaps.push({
      severity: 'warning',
      message: 'No ledger transactions exist to reconstruct ending inventory. Ending inventory cannot be calculated.',
    });
  }
  if (grossLiquorSales == null) {
    gaps.push({ severity: 'info', message: 'No recorded liquor sales for this period.' });
  } else if (unpricedSales > 0) {
    gaps.push({
      severity: 'warning',
      message: `${unpricedSales} sale line(s) have no price and are excluded from gross liquor sales.`,
    });
  }
  const unpricedPurchases = purchases.filter((row) => row.unitCost == null);
  if (unpricedPurchases.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${unpricedPurchases.length} purchase line(s) have no acquisition cost and are excluded from the wholesale total.`,
    });
  }
  if (unpricedOnHand > 0) {
    gaps.push({
      severity: 'warning',
      message: `${unpricedOnHand} item(s) on hand have no known cost, so ending inventory is undervalued.`,
    });
  }
  gaps.push({
    severity: 'info',
    message:
      'Opening balances, the valuation method, and liquor-license assignments must be verified before this report is certified.',
  });

  /* Unresolved receipt/ledger discrepancies in this period block certification: a receipt
     whose journal is missing, duplicated, pending, unpriced, or unmatched understates the
     period's purchase value, which the report must not silently certify. */
  const recon = reconciliation ?? (await reconcileReceipts());
  if (recon.missing.length > 0 || recon.duplicates.length > 0 || recon.pending.length > 0 || recon.missingCost.length > 0 || recon.unmatched.length > 0) {
    gaps.push(
      ...unresolvedDiscrepancies(recon, bounds.from, bounds.to),
    );
  }

  return {
    period: bounds,
    grossLiquorSales,
    openingInventory,
    liquorPurchases: purchases.length > 0 ? liquorPurchases : null,
    closingInventory,
    costOfLiquorSold,
    rows: activity,
    gaps,
    complete: gaps.filter((gap) => gap.severity === 'warning').length === 0,
  };
}
