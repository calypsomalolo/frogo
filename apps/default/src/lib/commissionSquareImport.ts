import { squareRead, CALYPSO_AM_SNORKEL_LOCATION } from '@/lib/squareConnection';
import { loadSquareItemMappings, type SquareItemMapping } from '@/lib/commissionCloud';
import { loadCaptainLog } from '@/lib/logLibraryCloud';
import { logTrips } from '@/lib/logTripMatch';
import { buildEmployeeKey, money, type CommissionClass, type CommissionReport, type CommissionSalesTotals, type LineClass, type RosterMember, type SquareAuditEntry, type SquareLineItemDetail } from '@/lib/commissionCore';

type Amount = { amount?: number; currency?: string };
type Line = { uid?: string; name?: string; variation_name?: string; quantity?: string; catalog_object_id?: string; gross_sales_money?: Amount; base_price_money?: Amount; total_discount_money?: Amount; total_tax_money?: Amount; total_money?: Amount };
type ReturnLine = Line & { source_line_item_uid?: string; gross_return_money?: Amount };
type ReturnAmounts = { total_money?: Amount; tax_money?: Amount; tip_money?: Amount; service_charge_money?: Amount };
type Order = { id: string; location_id?: string; state?: string; closed_at?: string; created_at?: string; line_items?: Line[]; total_money?: Amount; total_tip_money?: Amount; total_tax_money?: Amount; returns?: Array<{ uid?: string; source_order_id?: string; return_line_items?: ReturnLine[]; return_amounts?: ReturnAmounts }>; return_amounts?: ReturnAmounts };
type Payment = { id: string; order_id?: string; status?: string; source_type?: string; created_at?: string; amount_money?: Amount; tip_money?: Amount };
type Refund = { id: string; payment_id?: string; order_id?: string; status?: string; created_at?: string; amount_money?: Amount; reason?: string };
type Catalog = { id: string; type?: string; item_data?: { category_id?: string; categories?: Array<{ id: string }>; variations?: Array<{ id: string }> } };

function cents(value?: Amount): number {
  if (value?.currency && value.currency !== 'USD') throw new Error('Square returned a non-USD transaction. No sales were saved.');
  const amount = value?.amount ?? 0;
  if (!Number.isSafeInteger(amount)) throw new Error('Square returned an invalid monetary amount. No sales were saved.');
  return amount;
}

export async function importRead<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      squareRead<T>(path, { method: body ? 'POST' : 'GET', body, maxAttempts: 1 }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Square did not finish this request within 60 seconds. Existing sales are unchanged; you can try again.')), 60000); }),
    ]);
    if (!response.ok) throw new Error(response.error || `Square returned HTTP ${response.status}.`);
    if (response.data == null) throw new Error('Square returned an empty response body. No sales were saved.');
    return response.data;
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

async function pages<T>(key: string, request: (cursor?: string) => Promise<Record<string, unknown>>): Promise<T[]> {
  const rows: T[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const response = await request(cursor);
    const items = response[key];
    if (items != null && !Array.isArray(items)) throw new Error(`Square returned invalid ${key}. No sales were saved.`);
    rows.push(...((items ?? []) as T[]));
    cursor = typeof response.cursor === 'string' && response.cursor ? response.cursor : undefined;
    if (cursor && cursors.has(cursor)) throw new Error('Square repeated a page cursor. The incomplete import was not saved.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return rows;
}

function distinct<T extends { id: string }>(rows: T[]): T[] {
  return [...new Map(rows.filter((row) => row.id).map((row) => [row.id, row])).values()];
}

function classification(id: string, mappings: SquareItemMapping[], categories: Map<string, string[]>): CommissionClass {
  const direct = mappings.find((entry) => entry.squareObjectId === id);
  if (direct) return direct.commissionClass;
  const matches = mappings.filter((entry) => (categories.get(id) ?? []).includes(entry.squareObjectId));
  const classes = new Set(matches.map((entry) => entry.commissionClass));
  if (classes.size > 1) throw new Error('Square item categories have conflicting commission classifications. No sales were saved.');
  return matches[0]?.commissionClass ?? 'Unassigned';
}

const PHOTO_PATTERN = /photo|photography|snorkel\s*photo/i;
const TIP_PATTERN = /\btip(s)?\b|gratuity|service\s*charge/i;
const WETSUIT_PATTERN = /wetsuit|wet\s*suit/i;

/**
 * Classifies one line item into the four pools. Matching is case-insensitive on
 * the item's name and variation name, and runs in this order:
 *
 *   1. An explicit catalog mapping (including `Excluded From Commission`) wins.
 *   2. Photo wording -> `Photo Sales` (excluded from commission).
 *   3. Wetsuit wording -> `Wetsuit Commission`.
 *   4. Tip/gratuity wording -> `Tip` (joins the tip pool).
 *   5. Every other ordinary product sale -> `Retail Commission`.
 */
function lineClass(
  name: string,
  variationName: string,
  id: string,
  mappings: SquareItemMapping[],
  categories: Map<string, string[]>,
): LineClass {
  const mapped = classification(id, mappings, categories);
  if (mapped !== 'Unassigned') return mapped;
  // Inspect both the item name and its variation name, so wording that lives
  // on the variation (e.g. "Photo Package") is still classified correctly.
  const haystack = `${name} ${variationName}`.trim();
  if (PHOTO_PATTERN.test(haystack)) return 'Photo Sales';
  if (WETSUIT_PATTERN.test(haystack)) return 'Wetsuit Commission';
  if (TIP_PATTERN.test(haystack)) return 'Tip';
  return 'Retail Commission';
}

export async function captainLogImportRoster(report: CommissionReport): Promise<RosterMember[]> {
  const saved = await loadCaptainLog(report.boat, report.date, true);
  if (!saved?.meta) throw new Error(`No saved Captain's Log was found for ${report.boat} on ${report.date}. Existing assignments and sales were preserved.`);
  const data = JSON.parse(saved.completeFormData || '{}') as Record<string, unknown>;
  const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
  const trip = logTrips(data).find((entry) => normalize(entry.label) === normalize(report.trip));
  if (!trip?.captain) throw new Error(`The Captain's Log has no captain assigned to ${report.trip}. No sales were saved.`);
  const names = [trip.captain, trip.firstMate, trip.secondMate, trip.crew].flatMap((value) => value.split(/[,;\n]+/).map((name) => name.trim()).filter(Boolean));
  const unique = [...new Map(names.map((name) => [normalize(name), name])).values()];
  const captains = new Set(trip.captain.split(/[,;\n]+/).map(normalize));
  const roster = unique.map((name) => {
    const existing = report.roster.find((member) => normalize(member.employeeName) === normalize(name));
    const isCaptain = captains.has(normalize(name));
    return {
      ...(existing ?? { employeeKey: buildEmployeeKey('', name), employeeId: '', role: isCaptain ? 'Captain' : 'Crew', positionTitle: isCaptain ? 'Captain' : 'Crew', position: isCaptain ? 'Captain' : 'Crew', isTrainee: false, overridden: false, manual: false, manuallyAdjusted: false, startTime: '', endTime: '', homebaseShiftId: '' }),
      employeeName: name,
      isCaptain,
      eligible: existing?.overridden ? existing.eligible : !existing?.isTrainee,
    } as RosterMember;
  });
  for (const member of report.roster) {
    if (member.manual && !roster.some((entry) => normalize(entry.employeeName) === normalize(member.employeeName))) roster.push(member);
  }
  return roster;
}

export interface CommissionImportResult {
  sales: CommissionSalesTotals;
  audit: SquareAuditEntry[];
  transactionCount: number;
  unassigned: Array<{ catalogObjectId: string; name: string; amount: number }>;
}

/** A fresh production import. No previous sync handler, sales cache or browser connection flag is read. */
export async function retrieveCommissionSquareImport(date: string): Promise<CommissionImportResult> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(`${date}T00:00:00-10:00`))) throw new Error('Select a valid report date.');
  const locations = await importRead<{ locations?: Array<{ id: string; name?: string; status?: string }> }>('/locations');
  const matches = (locations.locations ?? []).filter((location) => location.name?.trim().toLowerCase().replace(/\s+/g, ' ') === 'calypso am snorkel' && location.status === 'ACTIVE');
  if (matches.length !== 1) throw new Error(matches.length ? 'Square returned more than one active Calypso AM Snorkel location. No sales were saved.' : 'Square returned no active location named Calypso AM Snorkel. No sales were saved.');
  const locationId = matches[0].id;
  if (locationId !== CALYPSO_AM_SNORKEL_LOCATION.expectedId) throw new Error('The active Square location does not match the established Calypso AM Snorkel production location. No sales were saved.');
  const start = new Date(`${date}T00:00:00-10:00`).toISOString();
  const end = new Date(Date.parse(start) + 86400000 - 1).toISOString();
  const orderRequest = (cursor?: string) => importRead<Record<string, unknown>>('/orders/search', {
    location_ids: [locationId], limit: 200, ...(cursor ? { cursor } : {}),
    query: { filter: { date_time_filter: { closed_at: { start_at: start, end_at: end } }, state_filter: { states: ['COMPLETED'] } }, sort: { sort_field: 'CLOSED_AT', sort_order: 'ASC' } },
  });
  const listRequest = (endpoint: string) => (cursor?: string) => {
    const params = new URLSearchParams({ location_id: locationId, begin_time: start, end_time: end, limit: '100' });
    if (cursor) params.set('cursor', cursor);
    return importRead<Record<string, unknown>>(`/${endpoint}?${params}`);
  };
  const orders = distinct(await pages<Order>('orders', orderRequest)).filter((order) => order.state === 'COMPLETED' && order.location_id === locationId);
  const payments = distinct(await pages<Payment>('payments', listRequest('payments'))).filter((payment) => payment.status === 'COMPLETED');
  const refunds = distinct(await pages<Refund>('refunds', listRequest('refunds'))).filter((refund) => refund.status === 'COMPLETED');
  for (const payment of payments) {
    if (!payment.order_id) throw new Error(`Completed Square payment ${payment.id} has no itemized order reference. The incomplete import was not saved.`);
    if (orders.some((order) => order.id === payment.order_id)) continue;
    const response = await importRead<{ order?: Order }>(`/orders/${encodeURIComponent(payment.order_id)}`);
    if (!response.order || response.order.location_id !== locationId || response.order.state !== 'COMPLETED') throw new Error('A completed payment could not be matched to a completed Calypso itemized order. No sales were saved.');
    orders.push(response.order);
  }
  const count = payments.length + refunds.length + orders.filter((order) => order.line_items?.length && !payments.some((payment) => payment.order_id === order.id)).length;
  if (count === 0) return { sales: { retailTotal: 0, wetsuitsTotal: 0, photoTotal: 0, creditCardTips: 0, source: 'pending', lineItems: [], financials: null, lastSyncAt: '' }, audit: [], transactionCount: 0, unassigned: [] };
  const mappings = await loadSquareItemMappings();
  const catalog = await pages<Catalog>('objects', (cursor) => {
    const params = new URLSearchParams({ types: 'ITEM,CATEGORY' });
    if (cursor) params.set('cursor', cursor);
    return importRead<Record<string, unknown>>(`/catalog/list?${params}`);
  });
  const categories = new Map<string, string[]>();
  for (const item of catalog) {
    const ids = [...(item.item_data?.categories ?? []).map((category) => category.id), ...(item.item_data?.category_id ? [item.item_data.category_id] : [])];
    categories.set(item.id, ids);
    for (const variation of item.item_data?.variations ?? []) categories.set(variation.id, [item.id, ...ids]);
  }
  const orderMap = new Map(orders.map((order) => [order.id, order]));
  const paymentMap = new Map(payments.map((payment) => [payment.id, payment]));
  const audit: SquareAuditEntry[] = [];
  const lineItems: SquareLineItemDetail[] = [];
  const unassigned = new Map<string, { catalogObjectId: string; name: string; amount: number }>();
  let retail = 0, wetsuit = 0, photo = 0, gross = 0, discounts = 0, tax = 0, tips = 0, refunded = 0, refundedNet = 0;
  const pool = (kind: LineClass, value: number) => {
    if (kind === 'Retail Commission') retail += value;
    if (kind === 'Wetsuit Commission') wetsuit += value;
    if (kind === 'Photo Sales') photo += value;
    if (kind === 'Tip') tips += value;
  };
  function amounts(line: Line) {
    const quantity = Number(line.quantity ?? '1');
    if (!Number.isFinite(quantity)) throw new Error('Square returned an invalid item quantity. No sales were saved.');
    const returnedGross = (line as ReturnLine).gross_return_money;
    if ((line as ReturnLine).source_line_item_uid && !returnedGross) throw new Error('Square returned a line without its gross return amount. No estimated refund was saved.');
    const g = returnedGross ? cents(returnedGross) : line.gross_sales_money ? cents(line.gross_sales_money) : Math.round(cents(line.base_price_money) * quantity);
    const d = cents(line.total_discount_money), t = cents(line.total_tax_money);
    return { g, d, t, net: g - d };
  }
  for (const order of orders) {
    if (!order.line_items?.length && order.returns?.length) continue;
    if (!order.line_items?.length) throw new Error(`Square order ${order.id} has no itemized sale data. No sales were saved.`);
    for (const line of order.line_items) {
      const value = amounts(line);
      const name = line.name ?? line.variation_name ?? 'Unnamed Square item';
      const kind = lineClass(name, line.variation_name ?? '', line.catalog_object_id ?? '', mappings, categories);
      gross += value.g; discounts += value.d; tax += value.t; pool(kind, value.net);
      lineItems.push({ uid: line.uid ?? '', name, variationName: line.variation_name ?? '', catalogObjectId: line.catalog_object_id ?? '', quantity: line.quantity ?? '1', gross: value.g / 100, discount: value.d / 100, net: value.net / 100, salesTax: value.t / 100, refunds: 0, commissionClass: kind, occurredAt: order.closed_at ?? order.created_at ?? start, squareOrderId: order.id });
      audit.push({ kind: 'order', squareId: order.id, label: `${name} (qty ${line.quantity ?? '1'})`, amount: value.net / 100, classification: kind, occurredAt: order.closed_at ?? order.created_at ?? start });
      if (kind === 'Unassigned') {
        const key = line.catalog_object_id ?? name;
        const held = unassigned.get(key);
        unassigned.set(key, { catalogObjectId: line.catalog_object_id ?? '', name, amount: money((held?.amount ?? 0) + value.net / 100) });
      }
    }
  }
  for (const payment of payments) {
    if (payment.source_type === 'CARD') tips += cents(payment.tip_money);
    audit.push({ kind: 'payment', squareId: payment.id, label: `Completed ${payment.source_type ?? 'Square'} payment; tip ${money(cents(payment.tip_money) / 100)}`, amount: (cents(payment.amount_money) + cents(payment.tip_money)) / 100, classification: 'Tip', occurredAt: payment.created_at ?? start });
  }
  const usedReturns = new Set<string>();
  const returnedBySource = new Map<string, { net: number; tax: number; tips: number }>();
  for (const refund of refunds) {
    let payment = refund.payment_id ? paymentMap.get(refund.payment_id) : undefined;
    if (!payment && refund.payment_id) {
      const response = await importRead<{ payment?: Payment }>(`/payments/${encodeURIComponent(refund.payment_id)}`);
      payment = response.payment;
    }
    const orderId = payment?.order_id ?? refund.order_id;
    let order = orderId ? orderMap.get(orderId) : undefined;
    if (!order && orderId) {
      const response = await importRead<{ order?: Order }>(`/orders/${encodeURIComponent(orderId)}`);
      order = response.order;
      if (order) orderMap.set(order.id, order);
    }
    if (!order || order.location_id !== locationId || !order.line_items?.length) throw new Error('A completed refund could not be matched to its original Calypso itemized order. The incomplete import was not saved.');
    const original = order.line_items.map((line) => ({ line, ...amounts(line) }));
    const totalNet = original.reduce((sum, value) => sum + value.net, 0);
    const totalTax = original.reduce((sum, value) => sum + value.t, 0);
    const originalTips = cents(order.total_tip_money ?? payment?.tip_money);
    const amount = cents(refund.amount_money);
    let returnedOrder: Order | undefined;
    if (refund.order_id) {
      returnedOrder = orderMap.get(refund.order_id);
      if (!returnedOrder) returnedOrder = (await importRead<{ order?: Order }>(`/orders/${encodeURIComponent(refund.order_id)}`)).order;
    }
    if (returnedOrder && returnedOrder.location_id !== locationId) throw new Error('Square returned a refund order from another location. No sales were saved.');
    const candidates = (returnedOrder?.returns ?? []).map((entry, index) => ({ entry, key: `${returnedOrder!.id}:${entry.uid ?? index}` })).filter(({ entry }) => entry.source_order_id === order!.id && cents(entry.return_amounts?.total_money) === amount);
    if (candidates.length > 1) throw new Error('Square returned ambiguous matching return entries. No estimated refund was saved.');
    const matchedReturn = candidates[0];
    const returned = matchedReturn?.entry.return_line_items ?? [];
    let portions: Array<{ line: Line; net: number; t: number }>;
    let tipRefund: number;
    if (matchedReturn && returned.length) {
      if (usedReturns.has(matchedReturn.key)) throw new Error('Two Square refunds reference the same return entry. No duplicate deduction was saved.');
      usedReturns.add(matchedReturn.key);
      portions = returned.map((line) => {
        const source = original.find((value) => value.line.uid === line.source_line_item_uid);
        if (!source) throw new Error('Square did not identify the original item for a returned line. No sales were saved.');
        const value = amounts(line);
        return { line: source.line, net: value.net, t: value.t };
      });
      tipRefund = cents(matchedReturn.entry.return_amounts?.tip_money);
      if (portions.reduce((sum, value) => sum + value.net + value.t, 0) + tipRefund !== amount) throw new Error('Square refund item totals do not reconcile with its completed refund amount. No estimated amounts were saved.');
    } else if (amount > 0 && amount === totalNet + totalTax + originalTips) {
      portions = original;
      tipRefund = originalTips;
    } else {
      throw new Error(`Square refund ${refund.id} is ${money(amount / 100)} USD but has no matching itemized tax and tip breakdown. Previous sales were preserved rather than estimating commission deductions.`);
    }
    const netRefund = portions.reduce((sum, value) => sum + value.net, 0);
    const taxRefund = portions.reduce((sum, value) => sum + value.t, 0);
    const priorReturned = returnedBySource.get(order.id) ?? { net: 0, tax: 0, tips: 0 };
    if (netRefund < 0 || taxRefund < 0 || tipRefund < 0 || priorReturned.net + netRefund > totalNet || priorReturned.tax + taxRefund > totalTax || priorReturned.tips + tipRefund > originalTips) throw new Error('Square refund amounts exceed the original itemized sale. No sales were saved.');
    if (tipRefund && !payment) throw new Error('Square did not identify the payment source for refunded tips. No payout estimate was saved.');
    returnedBySource.set(order.id, { net: priorReturned.net + netRefund, tax: priorReturned.tax + taxRefund, tips: priorReturned.tips + tipRefund });
    refunded += amount; refundedNet += netRefund; tax -= taxRefund;
    if (payment?.source_type === 'CARD') tips -= tipRefund;
    for (const value of portions) {
      const kind = lineClass(value.line.name ?? value.line.variation_name ?? 'Returned Square item', value.line.variation_name ?? '', value.line.catalog_object_id ?? '', mappings, categories);
      pool(kind, -value.net);
      if (kind === 'Unassigned') {
        const key = value.line.catalog_object_id ?? value.line.name ?? 'Unnamed Square item';
        const held = unassigned.get(key);
        if (held) unassigned.set(key, { ...held, amount: money(held.amount - value.net / 100) });
      }
      const displayed = lineItems.find((line) => line.squareOrderId === order!.id && line.uid === (value.line.uid ?? ''));
      if (displayed) {
        displayed.refunds = money((displayed.refunds ?? 0) + value.net / 100);
        displayed.net = money(displayed.net - value.net / 100);
        displayed.salesTax = money((displayed.salesTax ?? 0) - value.t / 100);
      } else {
        lineItems.push({ uid: `refund-${refund.id}-${value.line.uid ?? ''}`, name: value.line.name ?? 'Returned Square item', variationName: value.line.variation_name ?? '', catalogObjectId: value.line.catalog_object_id ?? '', quantity: '0', gross: 0, discount: 0, net: -value.net / 100, salesTax: -value.t / 100, refunds: value.net / 100, commissionClass: kind, occurredAt: refund.created_at ?? start, squareOrderId: order.id });
      }
    }
    audit.push({ kind: 'refund', squareId: refund.id, label: refund.reason ?? 'Completed itemized refund', amount: -amount / 100, classification: 'Refund', occurredAt: refund.created_at ?? start });
  }
  const sales: CommissionSalesTotals = { retailTotal: money(retail / 100), wetsuitsTotal: money(wetsuit / 100), photoTotal: money(photo / 100), creditCardTips: money(tips / 100), source: 'square', lineItems, lastSyncAt: '', financials: { grossSales: money(gross / 100), discounts: money(discounts / 100), refunds: money(refunded / 100), netSales: money((gross - discounts - refundedNet) / 100), salesTax: money(tax / 100), creditCardTips: money(tips / 100) } };
  return { sales, audit, transactionCount: count, unassigned: [...unassigned.values()] };
}
