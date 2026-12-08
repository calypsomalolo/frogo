import { squareRead } from '@/lib/squareConnection';
import { loadCaptainLog } from '@/lib/logLibraryCloud';
import { logTrips } from '@/lib/logTripMatch';
import { loadSquareItemMappings } from '@/lib/commissionCloud';
import { buildClassificationIndex, type SquareCatalogEntry } from '@/lib/commissionSquare';
import { buildEmployeeKey, calculateCommission, type CommissionClass, type CommissionReport, type CommissionSalesTotals, type RosterMember, type SquareAuditEntry, type SquareLineItemDetail } from '@/lib/commissionCore';

type Amount = { amount?: number; currency?: string };
type Line = { uid?: string; name?: string; variation_name?: string; quantity?: string; catalog_object_id?: string; gross_sales_money?: Amount; base_price_money?: Amount; total_money?: Amount; total_discount_money?: Amount; total_tax_money?: Amount };
type Order = { id: string; location_id?: string; state?: string; closed_at?: string; created_at?: string; line_items?: Line[]; total_money?: Amount; total_tip_money?: Amount };
type Payment = { id: string; order_id?: string; status?: string; source_type?: string; created_at?: string; amount_money?: Amount; tip_money?: Amount };
type Refund = { id: string; payment_id?: string; order_id?: string; status?: string; created_at?: string; amount_money?: Amount; reason?: string };
type CatalogObject = { id: string; type?: string; item_data?: { name?: string; category_id?: string; categories?: { id: string }[]; variations?: { id: string; item_variation_data?: { name?: string } }[] } };

function cents(value?: Amount): number {
  if (value?.currency && value.currency !== 'USD') throw new Error('Square returned a non-USD amount. The report was not changed.');
  return Math.round(value?.amount ?? 0);
}
const dollars = (value: number) => Math.round(value) / 100;

async function read<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const response = await Promise.race([
      squareRead<T>(path, { method: body ? 'POST' : 'GET', body }),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Square did not finish this request within 90 seconds. No sales were saved. Try again.')), 90000); }),
    ]);
    if (!response.ok) throw new Error(response.error || `Square returned ${response.status}.`);
    if (!response.data) throw new Error('Square returned an empty response body. No sales were saved.');
    return response.data;
  } finally { if (timer) clearTimeout(timer); }
}

async function allPages<T>(request: (cursor?: string) => Promise<{ items: T[]; cursor?: string }>): Promise<T[]> {
  const items: T[] = [];
  const cursors = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await request(cursor);
    items.push(...page.items);
    cursor = page.cursor;
    if (cursor && cursors.has(cursor)) throw new Error('Square repeated a transaction page. The incomplete import was not saved.');
    if (cursor) cursors.add(cursor);
  } while (cursor);
  return items;
}
const unique = <T extends { id: string }>(rows: T[]): T[] => [...new Map(rows.map(row => [row.id, row])).values()];

async function captainLogRoster(report: CommissionReport): Promise<RosterMember[]> {
  const saved = await loadCaptainLog(report.boat, report.date);
  if (!saved?.meta) throw new Error("No saved Captain's Log exists for this vessel and date. Sales were not changed.");
  const data = JSON.parse(saved.completeFormData || '{}');
  const trip = logTrips(data).find(entry => entry.label.toLowerCase() === report.trip.trim().toLowerCase());
  if (!trip?.captain) throw new Error("The selected trip has no captain in its saved Captain's Log. Sales were not changed.");
  const slots = [[trip.captain, 'Captain'], [trip.firstMate, 'First Mate'], [trip.secondMate, 'Second Mate'], [trip.crew, 'Crew']];
  const members = new Map<string, RosterMember>();
  for (const [names, positionTitle] of slots) {
    for (const name of names.split(/[,;\n]+/).map(value => value.trim()).filter(Boolean)) {
      const normalized = name.toLowerCase().replace(/\s+/g, ' ');
      if (members.has(normalized)) continue;
      const existing = report.roster.find(member => member.employeeName.trim().toLowerCase().replace(/\s+/g, ' ') === normalized);
      const isCaptain = positionTitle === 'Captain';
      members.set(normalized, {
        employeeKey: existing?.employeeKey ?? buildEmployeeKey('', name), employeeId: existing?.employeeId ?? '',
        employeeName: name, role: existing?.role ?? positionTitle, positionTitle,
        position: isCaptain ? 'Captain' : 'Crew', isCaptain, isTrainee: false, eligible: true,
        overridden: existing?.overridden ?? false, manual: existing?.manual ?? false,
        manuallyAdjusted: existing?.manuallyAdjusted ?? false, startTime: trip.depart, endTime: trip.ret,
        homebaseShiftId: existing?.homebaseShiftId ?? '',
      });
    }
  }
  return [...members.values()];
}

export interface ProductionCommissionImport {
  sales: CommissionSalesTotals;
  audit: SquareAuditEntry[];
  roster: RosterMember[];
  transactionCount: number;
  unassigned: Array<{ catalogObjectId: string; name: string; amount: number }>;
}

/** Fresh production reads only. An error, incomplete page set or empty date never reaches the writer. */
export async function importProductionCommission(report: CommissionReport): Promise<ProductionCommissionImport | null> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(report.date)) throw new Error('Select a valid report date.');
  if (report.boat.toLowerCase() !== 'calypso' || report.trip.toLowerCase() !== 'am snorkel') throw new Error('This Square location belongs to Calypso AM Snorkel. Select that trip to synchronize.');
  const locations = await read<{ locations?: { id: string; name?: string; status?: string; timezone?: string }[] }>('/locations');
  const matches = (locations.locations ?? []).filter(location => location.name?.trim().toLowerCase().replace(/\s+/g, ' ') === 'calypso am snorkel' && location.status !== 'INACTIVE');
  if (matches.length !== 1) throw new Error(`Square returned ${matches.length} active locations named Calypso AM Snorkel. No sales were changed.`);
  const locationId = matches[0].id;
  const startMs = Date.parse(`${report.date}T00:00:00-10:00`);
  const start = new Date(startMs).toISOString();
  const end = new Date(startMs + 86400000 - 1).toISOString();
  const inDay = (value?: string) => Boolean(value && Date.parse(value) >= startMs && Date.parse(value) < startMs + 86400000);
  const orders = unique(await allPages<Order>(async cursor => {
    const page = await read<{ orders?: Order[]; cursor?: string }>('/orders/search', {
      location_ids: [locationId], limit: 200, ...(cursor ? { cursor } : {}),
      query: { filter: { date_time_filter: { closed_at: { start_at: start, end_at: end } }, state_filter: { states: ['COMPLETED'] } } },
    });
    return { items: page.orders ?? [], cursor: page.cursor };
  })).filter(order => order.state === 'COMPLETED' && order.location_id === locationId && inDay(order.closed_at));
  const list = async <T,>(endpoint: string, key: string): Promise<T[]> => allPages<T>(async cursor => {
    const params = new URLSearchParams({ location_id: locationId, begin_time: start, end_time: end, limit: '100', ...(cursor ? { cursor } : {}) });
    const page = await read<Record<string, unknown>>(`/${endpoint}?${params}`);
    return { items: (page[key] as T[] | undefined) ?? [], cursor: page.cursor as string | undefined };
  });
  const payments = unique(await list<Payment>('payments', 'payments')).filter(payment => payment.status === 'COMPLETED' && inDay(payment.created_at));
  const refunds = unique(await list<Refund>('refunds', 'refunds')).filter(refund => refund.status === 'COMPLETED' && inDay(refund.created_at));
  const transactionCount = orders.length + payments.length + refunds.length;
  if (!transactionCount) return null;
  const roster = await captainLogRoster(report);
  const mappings = await loadSquareItemMappings();
  const objects = await allPages<CatalogObject>(async cursor => {
    const params = new URLSearchParams({ types: 'ITEM,CATEGORY', ...(cursor ? { cursor } : {}) });
    const page = await read<{ objects?: CatalogObject[]; cursor?: string }>(`/catalog/list?${params}`);
    return { items: page.objects ?? [], cursor: page.cursor };
  });
  const catalog: SquareCatalogEntry[] = [];
  for (const object of objects) {
    if (object.type !== 'ITEM') continue;
    const item = object.item_data;
    const categoryId = item?.category_id ?? item?.categories?.[0]?.id ?? null;
    catalog.push({ id: object.id, name: item?.name ?? '', objectType: 'Catalog Item', categoryId });
    for (const variation of item?.variations ?? []) catalog.push({ id: variation.id, name: variation.item_variation_data?.name ?? '', objectType: 'Item Variation', categoryId });
  }
  const index = buildClassificationIndex(mappings, catalog);
  const classify = (id?: string): CommissionClass => index.byObjectId.get(id ?? '') ?? index.byObjectId.get(index.categoryOf.get(id ?? '') ?? '') ?? 'Unassigned';
  const audit: SquareAuditEntry[] = [];
  const lineItems: SquareLineItemDetail[] = [];
  const orderMap = new Map(orders.map(order => [order.id, order]));
  let gross = 0, discounts = 0, refundNet = 0, refundGross = 0, tax = 0, tips = 0, retail = 0, wetsuits = 0;
  const addPool = (classification: CommissionClass, amount: number) => {
    if (classification === 'Retail Commission') retail += amount;
    if (classification === 'Wetsuit Commission') wetsuits += amount;
  };
  for (const order of orders) {
    for (const line of order.line_items ?? []) {
      const quantity = Number(line.quantity ?? '1');
      const lineGross = line.gross_sales_money ? cents(line.gross_sales_money) : line.base_price_money ? Math.round(cents(line.base_price_money) * quantity) : cents(line.total_money) + cents(line.total_discount_money) - cents(line.total_tax_money);
      const discount = cents(line.total_discount_money), lineTax = cents(line.total_tax_money);
      const net = lineGross - discount;
      const classification = classify(line.catalog_object_id);
      gross += lineGross; discounts += discount; tax += lineTax; addPool(classification, net);
      lineItems.push({ uid: line.uid ?? '', name: line.name ?? 'Unnamed Square item', variationName: line.variation_name ?? '', catalogObjectId: line.catalog_object_id ?? '', quantity: line.quantity ?? '1', gross: dollars(lineGross), discount: dollars(discount), net: dollars(net), salesTax: dollars(lineTax), refunds: 0, commissionClass: classification, occurredAt: order.closed_at!, squareOrderId: order.id });
      audit.push({ kind: 'order', squareId: order.id, label: line.name ?? 'Square order item', amount: dollars(net + lineTax), classification, occurredAt: order.closed_at! });
    }
  }
  for (const payment of payments) {
    const cardTip = payment.source_type === 'CARD' ? cents(payment.tip_money) : 0;
    tips += cardTip;
    audit.push({ kind: 'payment', squareId: payment.id, label: `Completed ${payment.source_type ?? ''} payment${cardTip ? `, card tip $${dollars(cardTip).toFixed(2)}` : ''}`, amount: dollars(cents(payment.amount_money) + cents(payment.tip_money)), classification: cardTip ? 'Tip' : 'Excluded From Commission', occurredAt: payment.created_at! });
  }
  for (const refund of refunds) {
    let payment = payments.find(entry => entry.id === refund.payment_id);
    if (!payment && refund.payment_id) payment = (await read<{ payment: Payment }>(`/payments/${encodeURIComponent(refund.payment_id)}`)).payment;
    const orderId = refund.order_id ?? payment?.order_id;
    if (!orderId) throw new Error('Square returned a refund without an identifiable original order. The import was not saved.');
    let order = orderMap.get(orderId);
    if (!order) order = (await read<{ order: Order }>(`/orders/${encodeURIComponent(orderId)}`)).order;
    if (!order || order.location_id !== locationId) throw new Error('The original refund order could not be matched to this Square location. The import was not saved.');
    const originalTotal = cents(order.total_money);
    if (originalTotal <= 0) throw new Error('Square returned a refund whose original order total cannot be allocated. The import was not saved.');
    const refunded = cents(refund.amount_money);
    const ratio = refunded / originalTotal;
    refundGross += refunded;
    let taxPart = 0, netPart = 0;
    for (const line of order.line_items ?? []) {
      const originalNet = line.gross_sales_money ? cents(line.gross_sales_money) - cents(line.total_discount_money) : cents(line.total_money) - cents(line.total_tax_money);
      const part = Math.round(originalNet * ratio);
      const lineTax = Math.round(cents(line.total_tax_money) * ratio);
      netPart += part; taxPart += lineTax; addPool(classify(line.catalog_object_id), -part);
      const captured = lineItems.find(entry => entry.squareOrderId === orderId && entry.uid === (line.uid ?? ''));
      if (captured) captured.refunds = dollars(Math.round((captured.refunds ?? 0) * 100) + part);
    }
    refundNet += netPart; tax -= taxPart;
    if (payment?.source_type === 'CARD') tips -= Math.round(cents(order.total_tip_money ?? payment.tip_money) * ratio);
    audit.push({ kind: 'refund', squareId: refund.id, label: refund.reason ?? 'Completed refund', amount: dollars(-refunded), classification: 'Refund', occurredAt: refund.created_at! });
  }
  const sales: CommissionSalesTotals = {
    retailTotal: dollars(retail), wetsuitsTotal: dollars(wetsuits), photoTotal: 0, creditCardTips: dollars(tips), source: 'square', lineItems,
    financials: { grossSales: dollars(gross), discounts: dollars(discounts), refunds: dollars(refundGross), netSales: dollars(gross - discounts - refundNet), salesTax: dollars(tax), creditCardTips: dollars(tips) }, lastSyncAt: '',
  };
  calculateCommission(roster, sales);
  const unassigned = lineItems.filter(line => line.commissionClass === 'Unassigned').map(line => ({ catalogObjectId: line.catalogObjectId, name: line.name, amount: line.net }));
  return { sales, audit, roster, transactionCount, unassigned };
}
