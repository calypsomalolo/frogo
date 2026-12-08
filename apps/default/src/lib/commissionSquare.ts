/**
 * Commission Reports — read-only Square sales aggregation.
 *
 * Every request goes through `squareRead()` in the protected Square client, which
 * routes via the server-side proxy and sends the access token only as the
 * `{{secret}}` placeholder. This module never sees, stores or logs a token, and
 * only ever issues the read-only routes that client permits.
 *
 * Retail vs wetsuit is NEVER guessed. A line item counts towards a pool only when
 * an administrator has classified its Square catalog object (item, variation or
 * category) in the Square Item Mapping table. Anything unclassified is reported
 * as Unassigned so an admin can resolve it, and is left out of both pools.
 *
 * De-duplication: order, payment and refund IDs are tracked in sets, so the same
 * Square transaction can never be counted twice across pages or repeat refreshes.
 */

import { sanitizeSquareMessage, squareRead, squareReadAllPages } from '@/lib/squareConnection';
import type { CommissionClass, SquareItemMapping } from '@/lib/commissionCloud';
import {
  money,
  type CommissionSalesTotals,
  type SquareAuditEntry,
  type SquareDayFinancials,
  type SquareLineItemDetail,
} from '@/lib/commissionCore';

/* ── Square response shapes (only the fields we read) ── */

interface SquareMoney {
  amount?: number;
  currency?: string;
}

interface SquareLineItem {
  uid?: string;
  name?: string;
  quantity?: string;
  catalog_object_id?: string;
  variation_name?: string;
  total_money?: SquareMoney;
  base_price_money?: SquareMoney;
  gross_sales_money?: SquareMoney;
  total_discount_money?: SquareMoney;
  total_tax_money?: SquareMoney;
  total_service_charge_money?: SquareMoney;
  item_type?: string;
}

interface SquareOrder {
  id?: string;
  location_id?: string;
  created_at?: string;
  closed_at?: string;
  state?: string;
  line_items?: SquareLineItem[];
  total_money?: SquareMoney;
  total_tax_money?: SquareMoney;
  total_discount_money?: SquareMoney;
}

interface SquareOrdersSearchResponse {
  orders?: SquareOrder[];
  cursor?: string;
}

interface SquarePayment {
  id?: string;
  order_id?: string;
  created_at?: string;
  status?: string;
  tip_money?: SquareMoney;
  source_type?: string;
}

interface SquarePaymentsResponse {
  payments?: SquarePayment[];
  cursor?: string;
}

interface SquareRefund {
  id?: string;
  order_id?: string;
  payment_id?: string;
  created_at?: string;
  status?: string;
  amount_money?: SquareMoney;
  reason?: string;
}

interface SquareRefundsResponse {
  refunds?: SquareRefund[];
  cursor?: string;
}

interface SquareCatalogObject {
  id?: string;
  type?: string;
  item_data?: {
    name?: string;
    category_id?: string;
    variations?: Array<{ id?: string; item_variation_data?: { name?: string } }>;
  };
  category_data?: { name?: string };
}

interface SquareCatalogListResponse {
  objects?: SquareCatalogObject[];
  cursor?: string;
}

/* ── Catalog ── */

export interface SquareCatalogEntry {
  id: string;
  name: string;
  objectType: 'Catalog Item' | 'Category' | 'Item Variation';
  /** Parent category ID for items, so a category classification can cascade. */
  categoryId: string | null;
}

/** Lists catalog items and categories so an admin can classify them. Read-only. */
export async function fetchSquareCatalog(): Promise<{
  entries: SquareCatalogEntry[];
  error: string | null;
}> {
  const entries: SquareCatalogEntry[] = [];
  const res = await squareRead<SquareCatalogListResponse>('/catalog/list?types=ITEM,CATEGORY');

  if (!res.ok) {
    return { entries, error: res.error ?? 'Square catalog is not available yet.' };
  }

  for (const object of res.data?.objects ?? []) {
    const id = object.id;
    if (id == null) continue;

    if (object.type === 'CATEGORY') {
      entries.push({
        id,
        name: object.category_data?.name ?? 'Unnamed category',
        objectType: 'Category',
        categoryId: null,
      });
      continue;
    }

    if (object.type === 'ITEM') {
      const itemName = object.item_data?.name ?? 'Unnamed item';
      const categoryId = object.item_data?.category_id ?? null;
      entries.push({ id, name: itemName, objectType: 'Catalog Item', categoryId });

      for (const variation of object.item_data?.variations ?? []) {
        const variationId = variation.id;
        if (variationId == null) continue;
        const variationName = variation.item_variation_data?.name;
        entries.push({
          id: variationId,
          name: variationName != null ? `${itemName} — ${variationName}` : itemName,
          objectType: 'Item Variation',
          categoryId,
        });
      }
    }
  }

  return { entries, error: null };
}

/* ── Classification lookup ── */

export interface ClassificationIndex {
  byObjectId: Map<string, CommissionClass>;
  /** Catalog object ID -> parent category ID, so a category rule cascades to its items. */
  categoryOf: Map<string, string>;
}

export function buildClassificationIndex(
  mappings: SquareItemMapping[],
  catalog: SquareCatalogEntry[],
): ClassificationIndex {
  const byObjectId = new Map<string, CommissionClass>();
  for (const mapping of mappings) {
    if (mapping.commissionClass === 'Unassigned') continue;
    byObjectId.set(mapping.squareObjectId, mapping.commissionClass);
  }

  const categoryOf = new Map<string, string>();
  for (const entry of catalog) {
    if (entry.categoryId != null) categoryOf.set(entry.id, entry.categoryId);
  }

  return { byObjectId, categoryOf };
}

function classifyLineItem(
  catalogObjectId: string | null,
  index: ClassificationIndex,
): CommissionClass {
  if (catalogObjectId == null || catalogObjectId.length === 0) return 'Unassigned';

  const direct = index.byObjectId.get(catalogObjectId);
  if (direct != null) return direct;

  const categoryId = index.categoryOf.get(catalogObjectId);
  if (categoryId != null) {
    const viaCategory = index.byObjectId.get(categoryId);
    if (viaCategory != null) return viaCategory;
  }

  return 'Unassigned';
}

/* ── Sales aggregation ── */

/**
 * Raw amount returned by a Square endpoint before any commission splitting.
 * Each value is integer cents, or `null` when Square did not actually return
 * that figure (the endpoint failed, or was never reached because an earlier
 * read aborted the sync). A genuine `0` from Square stays `0`, so the panel can
 * tell "Square returned zero" apart from "Square did not return this".
 */
export interface SquareEndpointFinancials {
  /** Gross sales from completed orders (integer cents summed from line gross). */
  grossSalesCents: number | null;
  /** Discounts from completed orders (integer cents). */
  discountCents: number | null;
  /** Refunds from completed refunds (integer cents). */
  refundCents: number | null;
  /** Sales tax from completed orders (integer cents). */
  taxCents: number | null;
  /** Credit card tips from completed payments (integer cents). */
  tipsCents: number | null;
}

/** Per-endpoint diagnostic captured straight from the Square response. */
export interface SquareEndpointDiagnostic {
  /** HTTP status Square returned, or 0 when the request never completed. */
  status: number;
  /** Sanitized failure message, or null when the read succeeded. */
  error: string | null;
  /** Distinct records returned (orders, payments, or refunds). */
  count: number;
  /** Cursor pages consumed. */
  pages: number;
}

/** Diagnostics for one sales-read attempt, shown only to administrators. */
export interface SquareSalesDiagnostics {
  /** The Square location id actually queried. */
  locationId: string;
  /** The reporting date (Hawaii) this read covers. */
  reportingDate: string;
  /** Requested date range, converted to Hawaii Standard Time (UTC-10). */
  startHst: string;
  endHst: string;
  /** Requested range as UTC, exactly as sent to Square. */
  startUtc: string;
  endUtc: string;
  /** Orders endpoint. */
  orders: SquareEndpointDiagnostic;
  /** Payments endpoint. */
  payments: SquareEndpointDiagnostic;
  /** Refunds endpoint. */
  refunds: SquareEndpointDiagnostic;
  /**
   * Raw amounts summed straight from Square before commission math. In whole
   * cents, so the panel can render them truthfully without re-scaling floats.
   */
  financials: SquareEndpointFinancials;
  /** True when no rows came back at all but every endpoint answered 200. */
  emptyButSuccessful: boolean;
}

export interface SquareSalesResult {
  totals: CommissionSalesTotals;
  audit: SquareAuditEntry[];
  /** Line items with no admin classification. Their value is in neither pool. */
  unassigned: Array<{ catalogObjectId: string; name: string; amount: number }>;
  error: string | null;
  /** True when the failure is credentials not yet completed rather than a real fault. */
  awaitingCredentials: boolean;
  /** Distinct Square orders, payments and refunds read for this window. */
  transactionsRetrieved: number;
  /** Cursor pages consumed across orders, payments and refunds. */
  pagesRead: number;
  /** The Hawaii reporting date these figures belong to. */
  reportingDate: string;
  /**
   * Administrator-only diagnostics: HTTP statuses, sanitized errors, the queried
   * location, the HST/UTC date range, and raw financial amounts from Square.
   * Present on every completed attempt, including failed and empty ones.
   */
  diagnostics: SquareSalesDiagnostics | null;
}

/**
 * Money is accumulated in whole cents. Square reports integer cents, so adding
 * integers keeps every total exact; a float dollar total drifts by a cent on a
 * long day and then a commission split inherits the error.
 */
function centsOf(value: SquareMoney | undefined): number {
  const cents = value?.amount;
  if (cents == null || !Number.isFinite(cents)) return 0;
  return Math.round(cents);
}

function centsToDollars(cents: number): number {
  return cents / 100;
}

/** Formats an ISO instant as an HST (UTC-10) wall-clock string for the panel. */
function hstWallClock(iso: string | null): string {
  if (iso == null || iso.length === 0) return '—';
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  return new Date(ms - 10 * 3_600_000)
    .toISOString()
    .replace('T', ' ')
    .slice(0, 19)
    .concat(' HST');
}

/**
 * Hawaii is a fixed UTC-10 with no daylight saving, so a local operating day
 * runs 10:00Z on the date to 10:00Z the next day. Using plain UTC bounds would
 * pull the wrong evening's sales into a report.
 */
function dayBounds(date: string): { start: string; end: string } {
  const startMs = Date.parse(`${date}T10:00:00Z`);
  if (Number.isNaN(startMs)) return { start: `${date}T00:00:00Z`, end: `${date}T23:59:59Z` };
  const endMs = startMs + 24 * 60 * 60 * 1000 - 1000;
  return { start: new Date(startMs).toISOString(), end: new Date(endMs).toISOString() };
}

/**
 * The Hawaii calendar date an instant falls on, as YYYY-MM-DD. Reporting dates
 * are always Hawaii dates, whatever timezone the device or the reader is in.
 */
export function hawaiiDateOf(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '';
  return new Date(ms - 10 * 3_600_000).toISOString().slice(0, 10);
}

/**
 * Converts a Homebase clock time ("7:00 AM") on a Hawaii date into UTC.
 * Returns null when the time cannot be read, so callers fall back to the day.
 */
export function hawaiiTimeToUtc(date: string, clock: string): string | null {
  const match = /^\s*(\d{1,2}):(\d{2})\s*(AM|PM)?\s*$/i.exec(clock);
  if (match == null) return null;
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const meridiem = match[3]?.toUpperCase();
  if (meridiem === 'PM' && hour < 12) hour += 12;
  if (meridiem === 'AM' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return null;
  const ms = Date.parse(`${date}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  /* Local Hawaii time is UTC-10, so add 10 hours to reach UTC. */
  return new Date(ms + (hour + 10) * 3_600_000 + minute * 60_000).toISOString();
}

/**
 * Aggregates one day of Square sales for a location into retail, wetsuit and tip
 * totals. Refunds are subtracted from the pool their original line belonged to
 * when identifiable, and from retail otherwise, and every transaction ID is kept
 * for the audit trail.
 */
export async function fetchSquareSalesForDay(input: {
  date: string;
  locationIds: string[];
  index: ClassificationIndex;
  /**
   * Optional trip window in UTC. When supplied, only transactions inside it are
   * counted, so a boat running several trips in one day does not have the whole
   * day's sales attributed to each trip.
   */
  window?: { start: string; end: string } | null;
}): Promise<SquareSalesResult> {
  const { date, locationIds, index } = input;
  const empty: SquareSalesResult = {
    totals: {
      retailTotal: 0,
      wetsuitsTotal: 0,
      photoTotal: 0,
      creditCardTips: 0,
      source: 'pending',
      lineItems: [],
      financials: null,
      lastSyncAt: '',
    },
    audit: [],
    unassigned: [],
    error: null,
    awaitingCredentials: false,
    transactionsRetrieved: 0,
    pagesRead: 0,
    reportingDate: date,
    diagnostics: null,
  };

  if (locationIds.length === 0) {
    return { ...empty, error: 'The Calypso AM Snorkel Square location is not available yet.', awaitingCredentials: true };
  }

  /*
   * Every transaction request is scoped to exactly one location: the Calypso
   * AM Snorkel location from the workspace secret. Never a list, so a report can
   * never pick up another vessel's or another trip's takings.
   */
  const locationId = locationIds[0];

  const bounds = dayBounds(date);
  const start = input.window?.start ?? bounds.start;
  const end = input.window?.end ?? bounds.end;
  const audit: SquareAuditEntry[] = [];
  const unassigned = new Map<string, { catalogObjectId: string; name: string; amount: number }>();
  /* Unassigned value is accumulated here in integer cents alongside the dollar
     map, so repeated lines for the same catalog object never re-scale a dollar
     total (a float drift of a cent). The dollar map is built once at the end. */
  const unassignedCents = new Map<string, number>();

  const seenOrders = new Set<string>();
  const seenPayments = new Set<string>();
  const seenRefunds = new Set<string>();

  let retailCents = 0;
  let wetsuitsCents = 0;
  let tipsCents = 0;
  const orderClassTotals = new Map<string, { retail: number; wetsuit: number }>();

  /* Itemized line details and running day financials, in cents, so the UI can
     show quantities, gross, discounts, refunds, net and tax exactly as Square
     reports them without re-reading any endpoint. */
  const lineItems: SquareLineItemDetail[] = [];
  let grossCents = 0;
  let discountCents = 0;
  let refundCents = 0;
  let taxCents = 0;

  /* Orders → retail and wetsuit line items, following every cursor. */
  const ordersBody = (cursor?: string): Record<string, unknown> => ({
    location_ids: [locationId],
    limit: 200,
    ...(cursor != null ? { cursor } : {}),
    query: {
      filter: {
        date_time_filter: { closed_at: { start_at: start, end_at: end } },
        state_filter: { states: ['COMPLETED'] },
      },
    },
  });

  /* Every cursor is followed, so a busy day is aggregated whole instead of being
     silently cut off at Square's 200-record page size. */
  const ordersRes = await squareReadAllPages<SquareOrder, SquareOrdersSearchResponse>({
    firstPath: '/orders/search',
    method: 'POST',
    body: ordersBody(),
    nextBody: ordersBody,
    pick: (page) => page.orders,
  });

  if (!ordersRes.ok) {
    return {
      ...empty,
      error: sanitizeSquareMessage(ordersRes.error ?? 'Square orders are not available yet.'),
      awaitingCredentials: ordersRes.credentialProblem === true,
      diagnostics: {
        locationId,
        reportingDate: date,
        startHst: hstWallClock(start),
        endHst: hstWallClock(end),
        startUtc: start,
        endUtc: end,
        orders: {
          status: ordersRes.status ?? 0,
          error: sanitizeSquareMessage(ordersRes.error ?? 'Orders could not be read.'),
          count: 0,
          pages: ordersRes.pages ?? 0,
        },
        payments: { status: 0, error: null, count: 0, pages: 0 },
        refunds: { status: 0, error: null, count: 0, pages: 0 },
        financials: { grossSalesCents: null, discountCents: null, refundCents: null, taxCents: null, tipsCents: null },
        emptyButSuccessful: false,
      },
    };
  }

  for (const order of ordersRes.data ?? []) {
    const orderId = order.id;
    if (orderId == null || seenOrders.has(orderId)) continue;
    seenOrders.add(orderId);

    if (order.location_id != null && order.location_id !== locationId) continue;

    let orderRetail = 0;
    let orderWetsuit = 0;

    for (const line of order.line_items ?? []) {
      const cents = centsOf(line.total_money);
      if (cents === 0) continue;

      const catalogObjectId = line.catalog_object_id ?? null;
      const classification = classifyLineItem(catalogObjectId, index);
      const label = line.name ?? line.variation_name ?? 'Unnamed line item';

      if (classification === 'Retail Commission') {
        orderRetail += cents;
      } else if (classification === 'Wetsuit Commission') {
        orderWetsuit += cents;
      } else if (classification === 'Unassigned') {
        const key = catalogObjectId ?? `unmapped:${label}`;
        unassignedCents.set(key, (unassignedCents.get(key) ?? 0) + cents);
        unassigned.set(key, {
          catalogObjectId: catalogObjectId ?? '',
          name: label,
          amount: money(centsToDollars(unassignedCents.get(key) ?? 0)),
        });
      }

      /* Itemized capture: gross, discount and tax for this line, in dollars. */
      const gross = centsOf(line.gross_sales_money ?? line.base_price_money ?? line.total_money);
      const discount = centsOf(line.total_discount_money);
      const tax = centsOf(line.total_tax_money);
      grossCents += gross;
      discountCents += discount;
      taxCents += tax;
      lineItems.push({
        uid: line.uid ?? '',
        name: label,
        variationName: line.variation_name ?? '',
        catalogObjectId: catalogObjectId ?? '',
        quantity: line.quantity ?? '1',
        gross: money(centsToDollars(gross)),
        discount: money(centsToDollars(discount)),
        net: money(centsToDollars(gross - discount)),
        commissionClass: classification,
        occurredAt: order.closed_at ?? order.created_at ?? `${date}T00:00:00Z`,
        squareOrderId: orderId,
      });

      audit.push({
        kind: 'order',
        squareId: orderId,
        label,
        amount: money(centsToDollars(cents)),
        classification,
        occurredAt: order.closed_at ?? order.created_at ?? `${date}T00:00:00Z`,
      });
    }

    retailCents += orderRetail;
    wetsuitsCents += orderWetsuit;
    orderClassTotals.set(orderId, { retail: orderRetail, wetsuit: orderWetsuit });
  }

  /* Payments → credit card tips, scoped to this location and fully paged. */
  const paymentsPath = (cursor?: string): string => {
    const params = new URLSearchParams({
      location_id: locationId,
      begin_time: start,
      end_time: end,
      limit: '200',
    });
    if (cursor != null) params.set('cursor', cursor);
    return `/payments?${params.toString()}`;
  };

  const paymentsRes = await squareReadAllPages<SquarePayment, SquarePaymentsResponse>({
    firstPath: paymentsPath(),
    nextPath: paymentsPath,
    pick: (page) => page.payments,
  });

  if (paymentsRes.ok) {
    for (const payment of paymentsRes.data ?? []) {
      const paymentId = payment.id;
      if (paymentId == null || seenPayments.has(paymentId)) continue;
      seenPayments.add(paymentId);
      if (payment.status != null && payment.status !== 'COMPLETED') continue;

      const tipCents = centsOf(payment.tip_money);
      if (tipCents === 0) continue;
      tipsCents += tipCents;

      audit.push({
        kind: 'payment',
        squareId: paymentId,
        label: 'Credit card tip',
        amount: money(centsToDollars(tipCents)),
        classification: 'Tip',
        occurredAt: payment.created_at ?? `${date}T00:00:00Z`,
      });
    }
  }

  /* Refunds → subtracted, scoped to this location and fully paged. */
  const refundsPath = (cursor?: string): string => {
    const params = new URLSearchParams({
      location_id: locationId,
      begin_time: start,
      end_time: end,
      limit: '200',
    });
    if (cursor != null) params.set('cursor', cursor);
    return `/refunds?${params.toString()}`;
  };

  const refundsRes = await squareReadAllPages<SquareRefund, SquareRefundsResponse>({
    firstPath: refundsPath(),
    nextPath: refundsPath,
    pick: (page) => page.refunds,
  });

  if (refundsRes.ok) {
    for (const refund of refundsRes.data ?? []) {
      const refundId = refund.id;
      if (refundId == null || seenRefunds.has(refundId)) continue;
      seenRefunds.add(refundId);
      if (refund.status === 'REJECTED' || refund.status === 'FAILED') continue;

      const cents = centsOf(refund.amount_money);
      if (cents === 0) continue;

      refundCents += cents;

      const orderId = refund.order_id;
      const orderTotals = orderId != null ? orderClassTotals.get(orderId) : undefined;

      if (orderTotals != null && orderTotals.wetsuit > 0 && orderTotals.retail === 0) {
        wetsuitsCents -= cents;
      } else if (orderTotals != null && orderTotals.retail === 0 && orderTotals.wetsuit === 0) {
        /* Refund against an order with no commissionable lines: nothing to subtract. */
      } else if (orderTotals != null && orderTotals.wetsuit > 0) {
        const share = orderTotals.retail + orderTotals.wetsuit;
        const retailPart = Math.round(cents * (orderTotals.retail / share));
        retailCents -= retailPart;
        wetsuitsCents -= cents - retailPart;
      } else {
        retailCents -= cents;
      }

      audit.push({
        kind: 'refund',
        squareId: refundId,
        label: refund.reason ?? 'Refund',
        amount: money(-centsToDollars(cents)),
        classification: 'Refund',
        occurredAt: refund.created_at ?? `${date}T00:00:00Z`,
      });
    }
  }

  /*
   * A partial read is never reported as a sales figure. If any of the three
   * reads failed, the pools would silently understate the day, and a commission
   * built on them would be wrong in the crew's favour or against it. So the
   * failure is surfaced instead, with no totals to act on.
   */
  const failedReads = [
    ordersRes.ok ? null : ordersRes.error ?? 'Orders could not be read.',
    paymentsRes.ok ? null : paymentsRes.error ?? 'Payments could not be read.',
    refundsRes.ok ? null : refundsRes.error ?? 'Refunds could not be read.',
  ].filter((message): message is string => message != null);

  const diagnostics: SquareSalesDiagnostics = {
    locationId,
    reportingDate: date,
    startHst: hstWallClock(start),
    endHst: hstWallClock(end),
    startUtc: start,
    endUtc: end,
    orders: {
      status: ordersRes.status ?? 0,
      error: ordersRes.ok ? null : sanitizeSquareMessage(ordersRes.error ?? 'Orders could not be read.'),
      count: seenOrders.size,
      pages: ordersRes.pages ?? 0,
    },
    payments: {
      status: paymentsRes.status ?? 0,
      error: paymentsRes.ok ? null : sanitizeSquareMessage(paymentsRes.error ?? 'Payments could not be read.'),
      count: seenPayments.size,
      pages: paymentsRes.pages ?? 0,
    },
    refunds: {
      status: refundsRes.status ?? 0,
      error: refundsRes.ok ? null : sanitizeSquareMessage(refundsRes.error ?? 'Refunds could not be read.'),
      count: seenRefunds.size,
      pages: refundsRes.pages ?? 0,
    },
    financials: {
      grossSalesCents: ordersRes.ok ? grossCents : null,
      discountCents: ordersRes.ok ? discountCents : null,
      refundCents: refundsRes.ok ? refundCents : null,
      taxCents: ordersRes.ok ? taxCents : null,
      tipsCents: paymentsRes.ok ? Math.max(tipsCents, 0) : null,
    },
    emptyButSuccessful: false,
  };

  if (failedReads.length > 0) {
    return {
      ...empty,
      audit: audit.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
      error: `${failedReads[0]} Square sales for ${date} were not loaded, so no totals are shown.`,
      awaitingCredentials:
        ordersRes.credentialProblem === true ||
        paymentsRes.credentialProblem === true ||
        refundsRes.credentialProblem === true,
      transactionsRetrieved: seenOrders.size + seenPayments.size + seenRefunds.size,
      pagesRead: (ordersRes.pages ?? 0) + (paymentsRes.pages ?? 0) + (refundsRes.pages ?? 0),
      diagnostics,
    };
  }

  const netCents = Math.max(grossCents - discountCents - refundCents, 0);
  const financials: SquareDayFinancials = {
    grossSales: money(centsToDollars(grossCents)),
    discounts: money(centsToDollars(discountCents)),
    refunds: money(centsToDollars(refundCents)),
    netSales: money(centsToDollars(netCents)),
    salesTax: money(centsToDollars(taxCents)),
    creditCardTips: money(centsToDollars(Math.max(tipsCents, 0))),
  };

  /*
   * A fully successful but empty read is a distinct, truthful state: Square
   * answered 200 on every endpoint and returned no rows for the window. That
   * is not an API failure, so it is not surfaced as an error, but it is NOT
   * persisted as real sales either — the caller sees `transactionsRetrieved === 0`
   * plus diagnostics and decides not to stamp the report or advance the sync
   * time. The panel distinguishes it from a failure via `emptyButSuccessful`.
   */
  const emptyButSuccessful =
    seenOrders.size === 0 && seenPayments.size === 0 && seenRefunds.size === 0;
  diagnostics.emptyButSuccessful = emptyButSuccessful;

  return {
    totals: {
      retailTotal: money(centsToDollars(Math.max(retailCents, 0))),
      wetsuitsTotal: money(centsToDollars(Math.max(wetsuitsCents, 0))),
      photoTotal: 0,
      creditCardTips: money(centsToDollars(Math.max(tipsCents, 0))),
      source: 'square',
      lineItems: lineItems.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
      financials,
      lastSyncAt: new Date().toISOString(),
    },
    audit: audit.sort((a, b) => a.occurredAt.localeCompare(b.occurredAt)),
    unassigned: Array.from(unassigned.values()).sort((a, b) => b.amount - a.amount),
    error: null,
    awaitingCredentials: false,
    transactionsRetrieved: seenOrders.size + seenPayments.size + seenRefunds.size,
    pagesRead: (ordersRes.pages ?? 0) + (paymentsRes.pages ?? 0) + (refundsRes.pages ?? 0),
    reportingDate: date,
    diagnostics,
  };
}
