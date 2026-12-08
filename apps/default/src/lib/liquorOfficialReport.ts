/**
 * Maui County DLC-028(h) — Official Class 9 Annual Gross Liquor Sales Report engine.
 *
 * Two responsibilities, kept separate on purpose:
 *
 *  1. Financially-sound field computation. Fields 2, 3, 4 and 5 (wholesale inventory
 *     and cost of liquor sold) come from the perpetual ledger via `computeLiquorReport`.
 *     Field 1 (Total Gross Liquor Sales) has a DIFFERENT meaning — it is retail revenue
 *     from actual liquor sales, not inventory cost — so it is reconciled here from Square
 *     line items that management has classified as alcohol. A Square line item is only a
 *     liquor sale when its catalog object (or its category) is marked "Liquor" in the
 *     Liquor Item Classification table. Everything else is excluded or flagged Unassigned,
 *     never folded into the total.
 *
 *  2. Official form fidelity. `buildOfficialFormPage` / `buildOfficialFormPdfPages` render
 *     the UNMODIFIED official DLC-028(h) [rev. 04/25] PNG (5100 x 6600 px, US Letter at 600
 *     DPI) as the page background and overlay the completed values on top, so the exported
 *     page keeps the exact government form appearance and proportions. Overlays are
 *     positioned by percentage of the 1224 x 1584 raster the PDF generator uses. Values
 *     overlay the
 *     same positions as the original. The `buildOfficialFormHtml` alias is a compatibility
 *     shim that now returns the same PNG-background page, not a text replica.
 *
 * This module computes and renders. It never certifies, signs or submits a report, and it
 * never fills the signature block (it is left blank for authorized wet signing).
 */

import {
  computeLiquorReport,
  resolvePeriod,
  type LiquorComplianceReport,
  type ReportPeriod,
  type PeriodBounds,
} from '@/lib/inventoryCompliance';
import { fetchSquareCatalog, hawaiiDateOf } from '@/lib/commissionSquare';
import { squareReadAllPages } from '@/lib/squareConnection';
import { getNodes } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import type { LiquorLicenseRecord } from '@/lib/liquorLicenseRegistry';
import type { LiquorReconciliationRecord } from '@/lib/liquorReportPersistence';

/* ── Liquor classification ── */

export const LIQUOR_CLASSIFICATION_PROJECT_ID = 'crStnTng4EbpCvyz';

export type LiquorClass = 'Liquor' | 'Not Liquor' | 'Unassigned';

const F = {
  objectId: 'Square Object ID',
  classification: 'Liquor Classification',
} as const;

/** Loads the verified alcohol mappings. An empty list is honest: nothing is classified yet. */
export async function loadLiquorClassifications(): Promise<Array<{ objectId: string; classification: LiquorClass }>> {
  const nodes = await getNodes(LIQUOR_CLASSIFICATION_PROJECT_ID);
  const result: Array<{ objectId: string; classification: LiquorClass }> = [];
  for (const node of nodes) {
    const id = getFieldValue(node, F.objectId);
    if (id == null || id.trim().length === 0) continue;
    const raw = getFieldValue(node, F.classification);
    const classification: LiquorClass = raw === 'Liquor' || raw === 'Not Liquor' ? raw : 'Unassigned';
    result.push({ objectId: id, classification });
  }
  return result;
}

/* ── Square gross liquor sales reconciliation ── */

interface SquareMoney { amount?: number; currency?: string; }
interface SquareLineItem {
  uid?: string; name?: string; quantity?: string;
  catalog_object_id?: string; variation_name?: string; total_money?: SquareMoney;
  item_type?: string;
}
interface SquareOrder {
  id?: string; location_id?: string; closed_at?: string; state?: string;
  line_items?: SquareLineItem[];
}
interface SquareOrdersResponse { orders?: SquareOrder[]; cursor?: string; }

function centsOf(money?: SquareMoney): number {
  const cents = money?.amount;
  if (cents == null || !Number.isFinite(cents)) return 0;
  return Math.round(cents);
}

function dayBounds(date: string): { start: string; end: string } {
  const startMs = Date.parse(`${date}T10:00:00Z`);
  if (Number.isNaN(startMs)) return { start: `${date}T00:00:00Z`, end: `${date}T23:59:59Z` };
  return { start: new Date(startMs).toISOString(), end: new Date(startMs + 24 * 3600 * 1000 - 1000).toISOString() };
}

/**
 * Reads one day of COMPLETED Square orders for one location and splits line items into
 * liquor vs non-liquor vs unassigned by the verified classification. Order ids are
 * de-duplicated so a cursor page can never double-count a transaction.
 */
async function fetchLiquorSalesForDay(input: {
  date: string;
  locationId: string;
  byObjectId: Map<string, LiquorClass>;
  categoryOf: Map<string, string>;
}): Promise<{ liquorCents: number; orders: number; unassigned: Array<{ name: string; amount: number }> }> {
  const { date, locationId, byObjectId, categoryOf } = input;
  const bounds = dayBounds(date);
  const seen = new Set<string>();
  let liquorCents = 0;
  let orderCount = 0;
  const unassigned = new Map<string, { name: string; amount: number }>();

  const body = (cursor?: string): Record<string, unknown> => ({
    location_ids: [locationId],
    limit: 200,
    ...(cursor != null ? { cursor } : {}),
    query: {
      filter: {
        date_time_filter: { closed_at: { start_at: bounds.start, end_at: bounds.end } },
        state_filter: { states: ['COMPLETED'] },
      },
    },
  });

  const orders = await squareReadAllPages<SquareOrder, SquareOrdersResponse>({
    firstPath: '/orders/search',
    method: 'POST',
    body: body(),
    nextBody: (cursor) => body(cursor),
    pick: (page) => page.orders,
  });

  if (!orders.ok || orders.data == null) {
    return { liquorCents: 0, orders: 0, unassigned: [] };
  }

  for (const order of orders.data) {
    if (order.id != null && seen.has(order.id)) continue;
    if (order.id != null) seen.add(order.id);
    orderCount += 1;
    for (const item of order.line_items ?? []) {
      const amount = centsOf(item.total_money);
      const id = item.catalog_object_id ?? null;
      const classification = classifyLiquor(id, byObjectId, categoryOf);
      if (classification === 'Liquor') {
        liquorCents += amount;
      } else if (classification === 'Unassigned' && amount > 0) {
        const name = item.name ?? item.variation_name ?? 'Unnamed line item';
        const existing = unassigned.get(name) ?? { name, amount: 0 };
        existing.amount += amount / 100;
        unassigned.set(name, existing);
      }
    }
  }

  return {
    liquorCents,
    orders: orderCount,
    unassigned: Array.from(unassigned.values()).sort((a, b) => b.amount - a.amount),
  };
}

function classifyLiquor(
  catalogObjectId: string | null,
  byObjectId: Map<string, LiquorClass>,
  categoryOf: Map<string, string>,
): LiquorClass {
  if (catalogObjectId == null || catalogObjectId.length === 0) return 'Unassigned';
  const direct = byObjectId.get(catalogObjectId);
  if (direct != null) return direct;
  const categoryId = categoryOf.get(catalogObjectId);
  if (categoryId != null) {
    const viaCategory = byObjectId.get(categoryId);
    if (viaCategory != null) return viaCategory;
  }
  return 'Unassigned';
}

/**
 * Reconciles gross liquor sales for a vessel over a reporting period. Returns null for the
 * dollar total when there is no verified Square location for the vessel, and collects the
 * audit notes and unassigned items so management can review before signing.
 */
export async function reconcileSquareLiquorSales(
  record: LiquorLicenseRecord,
  bounds: PeriodBounds,
): Promise<LiquorReconciliationRecord> {
  const notes: string[] = [];
  if (record.squareLocationId == null) {
    notes.push(`No verified Square location is on file for ${record.vessel}, so gross liquor sales could not be read automatically.`);
    return { squareLocation: '', squareGrossLiquorSales: null, squareTransactions: 0, unassignedSquareItems: [], notes };
  }

  const classifications = await loadLiquorClassifications();
  const byObjectId = new Map<string, LiquorClass>();
  for (const entry of classifications) {
    if (entry.classification !== 'Unassigned') byObjectId.set(entry.objectId, entry.classification);
  }
  if (byObjectId.size === 0) {
    notes.push(
      'No Square items have been classified as Liquor yet, so auto-populated gross liquor sales is zero and must be reviewed. Classify alcohol items in the Liquor Item Classification table.',
    );
  }

  const catalog = await fetchSquareCatalog();
  const categoryOf = new Map<string, string>();
  for (const entry of catalog.entries) {
    if (entry.categoryId != null) categoryOf.set(entry.id, entry.categoryId);
  }
  if (catalog.error != null) {
    notes.push(`Square catalog is not available, so category-level liquor mappings could not be applied. ${catalog.error}`);
  }

  const start = hawaiiDateOf(bounds.from);
  const end = hawaiiDateOf(new Date(new Date(bounds.to).getTime() - 1000).toISOString());
  const days: string[] = [];
  if (start && end) {
    let cursor = new Date(`${start}T12:00:00Z`);
    const stop = new Date(`${end}T12:00:00Z`);
    while (cursor.getTime() <= stop.getTime()) {
      days.push(hawaiiDateOf(cursor.toISOString()));
      cursor = new Date(cursor.getTime() + 24 * 3600 * 1000);
    }
  }
  if (days.length === 0) {
    notes.push('The reporting period could not be converted to Square operating days.');
    return { squareLocation: record.squareLocationName ?? '', squareGrossLiquorSales: null, squareTransactions: 0, unassignedSquareItems: [], notes };
  }

  let totalLiquorCents = 0;
  let totalOrders = 0;
  const unassignedAll = new Map<string, { name: string; amount: number }>();
  for (const day of days) {
    const result = await fetchLiquorSalesForDay({ date: day, locationId: record.squareLocationId, byObjectId, categoryOf });
    totalLiquorCents += result.liquorCents;
    totalOrders += result.orders;
    for (const item of result.unassigned) {
      const existing = unassignedAll.get(item.name) ?? { name: item.name, amount: 0 };
      existing.amount += item.amount;
      unassignedAll.set(item.name, existing);
    }
  }

  if (totalOrders > 0) {
    notes.push(`Reconciled ${totalOrders} completed Square transaction(s) at ${record.squareLocationName}.`);
  } else {
    notes.push(`No completed Square transactions were found for ${record.squareLocationName} in this period.`);
  }
  if (unassignedAll.size > 0) {
    notes.push(`${unassignedAll.size} unclassified line item type(s) were excluded from gross liquor sales and need manual review.`);
  }

  return {
    squareLocation: record.squareLocationName ?? '',
    squareGrossLiquorSales: totalLiquorCents / 100,
    squareTransactions: totalOrders,
    unassignedSquareItems: Array.from(unassignedAll.values()).sort((a, b) => b.amount - a.amount),
    notes,
  };
}

/* ── Combined report computation ── */

export interface OfficialLiquorReport {
  record: LiquorLicenseRecord;
  bounds: PeriodBounds;
  /** Field 1 — retail gross liquor sales from verified Square mappings. */
  grossLiquorSales: number | null;
  /** Fields 2, 3, 4, 5 and gaps from the perpetual ledger. */
  ledger: LiquorComplianceReport;
  reconciliation: LiquorReconciliationRecord;
  fiscalYear: string;
}

export async function computeOfficialLiquorReport(
  record: LiquorLicenseRecord,
  period: ReportPeriod,
): Promise<OfficialLiquorReport> {
  const bounds = resolvePeriod(period);
  const [ledger, reconciliation] = await Promise.all([
    computeLiquorReport(period),
    reconcileSquareLiquorSales(record, bounds),
  ]);

  const fromYear = Number((bounds.from ?? '').slice(0, 4));
  const toYear = Number((bounds.to ?? '').slice(0, 4));
  const fiscalYear = Number.isFinite(fromYear) && Number.isFinite(toYear) ? `${fromYear}–${toYear}` : '';

  return {
    record,
    bounds,
    grossLiquorSales: reconciliation.squareGrossLiquorSales,
    ledger,
    reconciliation,
    fiscalYear,
  };
}

/* ── Official form (US-Letter PNG background overlay) ──
 *
 * The source PDF is used unmodified as the page background, following the same
 * technique as the working CG-2692 export: pre-extracted PNG artwork rendered at a
 * fixed US-Letter size, with each report value placed as an absolutely-positioned
 * overlay at percentage coordinates measured against that artwork. The original
 * typography, rules, instructions, signature block and "DLC-028(h) [rev. 04/25]"
 * footer all come from the image itself — they are never redrawn — so the output is
 * the official form, not a text replica. No Frog OS branding is added.
 */

const FORM_ART_URL = 'https://files.taskade.com/space-files/3392409f-46dd-419c-94e0-4f2046638c43/original/DLC-028h-rev-04-25-600dpi.png';

/** US-Letter at the same 2x rasterization scale the PDF generator uses. */
const PDF_RENDER_WIDTH = 1224;
const PDF_RENDER_HEIGHT = 1584;

const INK = '#111111';

export interface OfficialFormValues {
  licensee: string;
  tradeName: string;
  licenseNumber: string;
  premisesAddress: string;
  fiscalYear: string;
  generalExcludingAlcohol: boolean;
  periodFrom: string;
  periodTo: string;
  beginningInventoryDate: string;
  endingInventoryDate: string;
  grossLiquorSales: number | null;
  beginningInventory: number | null;
  liquorPurchased: number | null;
  endingInventory: number | null;
  costOfLiquorSold: number | null;
  /** Prepared-by identity for the signature block, entered by management. */
  preparedBy: string;
  /** Signature block fields, entered by management (signature itself is not printed). */
  printNameTitle: string;
  signaturePhone: string;
  signatureEmail: string;
  signatureDate: string;
}

// A single overlay box, positioned as a percentage of the page's full dimensions.
type PositionedField = {
  key: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  fontSize: number;
  align?: 'left' | 'center' | 'right';
};

// Field position map, measured from the ORIGINAL DLC-028(h) [rev. 04/25] PDF
// (612 x 792 pt, top-left origin). The supplied DLC-028h-field-coordinates.json gives
// each interactive field's rectangle and its normalized percentage left/top/width/height;
// those percentages are reproduced verbatim here so every overlay lands on the exact
// official blank. The 600 DPI PNG (5100 x 6600) is the same page at a uniform scale, so
// percentage coordinates map 1:1 onto it.
const FORM_FIELDS: PositionedField[] = [
  // FISCAL YEAR (xref 1190)
  { key: 'fiscalYear', label: 'Fiscal year', left: 68.78431, top: 7.83333, width: 10, height: 2.89394, fontSize: 11 },
  // LICENSEE (1192)
  { key: 'licensee', label: 'Licensee', left: 16.17647, top: 16.66667, width: 77.96078, height: 2.89394, fontSize: 11 },
  // TRADE NAME (1193)
  { key: 'tradeName', label: 'Trade name', left: 19.78431, top: 19.63637, width: 74.35294, height: 2.89394, fontSize: 11 },
  // PREMISES ADDRESS (1194)
  { key: 'premisesAddress', label: 'Premises address', left: 25.17647, top: 22.60606, width: 68.96078, height: 2.89394, fontSize: 11 },
  // LICENSE NO. (1195)
  { key: 'licenseNumber', label: 'License no.', left: 19.11765, top: 25.57576, width: 21.33333, height: 2.89394, fontSize: 11 },
  // 1. Total Gross Liquor Sales (dollar field, 1202)
  { key: 'grossLiquorSales', label: '1. Total gross liquor sales', left: 72.39216, top: 31.43939, width: 21.7451, height: 2.89394, fontSize: 11, align: 'right' },
  // 2. Beginning inventory (1206)
  { key: 'beginningInventory', label: '2. Beginning inventory', left: 69.70588, top: 35.86364, width: 17.92157, height: 2.89394, fontSize: 11, align: 'right' },
  // 3. Liquor purchased (1213)
  { key: 'liquorPurchased', label: '3. Liquor purchased', left: 69.70588, top: 44.63636, width: 17.92157, height: 2.89394, fontSize: 11, align: 'right' },
  // 4. Ending inventory (1217)
  { key: 'endingInventory', label: '4. Ending inventory', left: 69.70588, top: 49.06061, width: 17.92157, height: 2.89394, fontSize: 11, align: 'right' },
  // 5. Total cost of liquor sold (1218)
  { key: 'costOfLiquorSold', label: '5. Total cost of liquor sold', left: 70.58824, top: 54.92424, width: 23.54902, height: 2.89394, fontSize: 11, align: 'right' },
  // Signature block — Print Full Legal Name/Title (1221); the signature line itself is
  // left blank for wet signing.
  { key: 'printNameTitle', label: 'Print full legal name/title', left: 10.31373, top: 75.83333, width: 39.70588, height: 2.89394, fontSize: 11 },
  // Signature block — Phone (1220)
  { key: 'signaturePhone', label: 'Phone', left: 52.19608, top: 70.68182, width: 41.94118, height: 2.89394, fontSize: 11 },
  // Signature block — Email (1222)
  { key: 'signatureEmail', label: 'Email', left: 52.19608, top: 74.67627, width: 41.94118, height: 4.05101, fontSize: 11 },
  // Signature block — Date (1219); a single MM/DD/YYYY line, not split mm/dd/yyyy.
  { key: 'signatureDate', label: 'Signature date', left: 10.31373, top: 65.59091, width: 16.78431, height: 2.89394, fontSize: 11 },
];

// Date fields. The official form splits each date into three separate month/day/year
// rectangles, so we render each component into its own measured blank. "Start mm/dd/yyyy"
// etc. name the repeated fields in the JSON; xrefs disambiguate the duplicates.
type DateField = { key: string; left: number; top: number; width: number; height: number };

// Date components reproduce the exact JSON rectangle widths. Most slots are 4.54902,
// month-only slots in row 3 are 4.54907 (xref 1207), and every trailing yyyy slot is
// 4.52941 (xrefs 1201, 1212, 1216). Height is 1.37601 throughout.
const DATE_SLOT_H = 1.37601 as const;

const FORM_DATES: DateField[] = [
  // Row 1 (Total Gross Liquor Sales): From (1196-1198) then To (1199-1201)
  { key: 'grossFromMm', left: 32.7451, top: 32.90176, width: 4.54902, height: DATE_SLOT_H },
  { key: 'grossFromDd', left: 37.7451, top: 32.90176, width: 4.54902, height: DATE_SLOT_H },
  { key: 'grossFromYyyy', left: 42.7451, top: 32.90176, width: 4.54902, height: DATE_SLOT_H },
  { key: 'grossToMm', left: 49.54902, top: 32.90176, width: 4.54902, height: DATE_SLOT_H },
  { key: 'grossToDd', left: 54.54902, top: 32.90176, width: 4.54902, height: DATE_SLOT_H },
  { key: 'grossToYyyy', left: 59.54902, top: 32.90176, width: 4.52941, height: DATE_SLOT_H },
  // Row 2 (Beginning Inventory, single date): 1203-1205
  { key: 'beginningInvMm', left: 43.64804, top: 37.30404, width: 4.54902, height: DATE_SLOT_H },
  { key: 'beginningInvDd', left: 48.64804, top: 37.30404, width: 4.54902, height: DATE_SLOT_H },
  { key: 'beginningInvYyyy', left: 53.64804, top: 37.30404, width: 4.54902, height: DATE_SLOT_H },
  // Row 3 (Liquor Purchased): From (1207-1209) then To (1210-1212)
  { key: 'purchaseFromMm', left: 14.8359, top: 46.0928, width: 4.54907, height: DATE_SLOT_H },
  { key: 'purchaseFromDd', left: 19.83595, top: 46.0928, width: 4.54902, height: DATE_SLOT_H },
  { key: 'purchaseFromYyyy', left: 24.83595, top: 46.0928, width: 4.54902, height: DATE_SLOT_H },
  { key: 'purchaseToMm', left: 31.6549, top: 46.0928, width: 4.54902, height: DATE_SLOT_H },
  { key: 'purchaseToDd', left: 36.6549, top: 46.0928, width: 4.54902, height: DATE_SLOT_H },
  { key: 'purchaseToYyyy', left: 41.6549, top: 46.0928, width: 4.52941, height: DATE_SLOT_H },
  // Row 4 (Ending Inventory, single date): 1214-1216
  { key: 'endingInvMm', left: 43.57075, top: 50.45644, width: 4.54902, height: DATE_SLOT_H },
  { key: 'endingInvDd', left: 48.57075, top: 50.45644, width: 4.54902, height: DATE_SLOT_H },
  { key: 'endingInvYyyy', left: 53.57075, top: 50.45644, width: 4.52941, height: DATE_SLOT_H },
];

const ESCAPE_MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: string | undefined | null): string => (value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);

function moneyText(v: number | null): string {
  if (v == null || !Number.isFinite(v)) return '';
  return v.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function mmddyyyy(iso: string): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  return `${m[2]}/${m[3]}/${m[1]}`;
}

function fieldValue(key: string, values: OfficialFormValues): string {
  switch (key) {
    case 'licensee': return values.licensee;
    case 'tradeName': return values.tradeName;
    case 'premisesAddress': return values.premisesAddress;
    case 'licenseNumber': return values.licenseNumber;
    case 'fiscalYear': return values.fiscalYear;
    case 'grossLiquorSales': return moneyText(values.grossLiquorSales);
    case 'beginningInventory': return moneyText(values.beginningInventory);
    case 'liquorPurchased': return moneyText(values.liquorPurchased);
    case 'endingInventory': return moneyText(values.endingInventory);
    case 'costOfLiquorSold': return moneyText(values.costOfLiquorSold);
    case 'printNameTitle': return values.printNameTitle;
    case 'signaturePhone': return values.signaturePhone;
    case 'signatureEmail': return values.signatureEmail;
    case 'signatureDate': return mmddyyyy(values.signatureDate);
    default: return '';
  }
}

function dateValue(key: string, values: OfficialFormValues): string {
  switch (key) {
    case 'grossFromMm':
    case 'grossFromDd':
    case 'grossFromYyyy': return splitDate(values.periodFrom, key);
    case 'grossToMm':
    case 'grossToDd':
    case 'grossToYyyy': return splitDate(values.periodTo, key);
    case 'beginningInvMm':
    case 'beginningInvDd':
    case 'beginningInvYyyy': return splitDate(values.beginningInventoryDate, key);
    case 'purchaseFromMm':
    case 'purchaseFromDd':
    case 'purchaseFromYyyy': return splitDate(values.periodFrom, key);
    case 'purchaseToMm':
    case 'purchaseToDd':
    case 'purchaseToYyyy': return splitDate(values.periodTo, key);
    case 'endingInvMm':
    case 'endingInvDd':
    case 'endingInvYyyy': return splitDate(values.endingInventoryDate, key);
    default: return '';
  }
}

// Splits an ISO date into the mm/dd/yyyy component named by the field key suffix.
function splitDate(iso: string, key: string): string {
  if (!iso) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return '';
  if (key.endsWith('Mm')) return m[2];
  if (key.endsWith('Dd')) return m[3];
  if (key.endsWith('Yyyy')) return m[1];
  return '';
}

function renderFieldOverlays(values: OfficialFormValues): string {
  return FORM_FIELDS.map((field) => {
    const value = fieldValue(field.key, values);
    if (!value) return '';
    const align = field.align ?? 'left';
    const style = `left:${field.left}%;top:${field.top}%;width:${field.width}%;height:${field.height}%;font-size:${field.fontSize}px;text-align:${align}`;
    return `<div class="overlay" style="${style}" aria-label="${escapeHtml(field.label)}">${escapeHtml(value)}</div>`;
  }).join('');
}

function renderDateOverlays(values: OfficialFormValues): string {
  return FORM_DATES.map((date) => {
    const value = dateValue(date.key, values);
    if (!value) return '';
    const style = `left:${date.left}%;top:${date.top}%;width:${date.width}%;height:${date.height}%;font-size:9px;text-align:center`;
    return `<div class="overlay" style="${style}">${escapeHtml(value)}</div>`;
  }).join('');
}

function renderCheckbox(values: OfficialFormValues): string {
  if (!values.generalExcludingAlcohol) return '';
  // Group3 (xref 1191) is the GENERAL (excluding alcohol) checkbox, measured at
  // left 6.9875%, top 12.06603%, width 2.94118%, height 2.27273%. The mark is
  // centered inside that rectangle.
  return `<span class="mark" style="left:6.9875%;top:12.06603%;width:2.94118%;height:2.27273%">&#10003;</span>`;
}

function pageMarkup(values: OfficialFormValues, page: 'screen' | 'pdf'): string {
  const overlays = renderFieldOverlays(values) + renderDateOverlays(values) + renderCheckbox(values);
  const style = page === 'pdf' ? PDF_STYLE : SCREEN_STYLE;
  return (
    `<style>${style}</style>` +
    `<section class="official-page dlc028" aria-label="Official Maui County DLC-028(h) rev. 04/25 form">` +
    `<img class="artwork" src="${FORM_ART_URL}" alt="Official Maui County DLC-028(h) [rev. 04/25] Tour or Cruise Vessel Annual Gross Liquor Sales Report">` +
    overlays +
    `</section>`
  );
}

/**
 * Renders the completed form as a CSS-positioned overlay on the official background,
 * for on-screen preview. The returned fragment is the single page section (with its
 * inline styles); the host applies the width/aspect-ratio so the artwork keeps its
 * US-Letter proportions.
 */
export function buildOfficialFormPage(values: OfficialFormValues): string {
  return pageMarkup(values, 'screen');
}

/**
 * Renders the page to the fixed US-Letter rasterization size the PDF generator
 * expects, with the official background inlined by `htmlPagesToPdfBase64`.
 */
export function buildOfficialFormPdfPages(values: OfficialFormValues): string[] {
  return [pageMarkup(values, 'pdf')];
}

/**
 * Compatibility alias retained for any caller that still uses the older single-HTML
 * entry point. It renders the official background + overlays as a full US-Letter
 * PDF-size document (no text replica). Prefer `buildOfficialFormPdfPages` for export.
 */
export function buildOfficialFormHtml(values: OfficialFormValues): string {
  return pageMarkup(values, 'pdf');
}

const SHARED_STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  .official-page { position: relative; overflow: hidden; background: #fff; }
  .artwork { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: fill; }
  .overlay { position: absolute; z-index: 2; overflow: hidden; color: ${INK}; font-family: "Times New Roman", Times, serif; font-weight: 700; line-height: 1.05; white-space: nowrap; }
  .mark { position: absolute; z-index: 3; color: ${INK}; font-family: Arial, sans-serif; font-weight: 900; line-height: 1; display: flex; align-items: center; justify-content: center; }
`;

const PDF_STYLE = `
  ${SHARED_STYLE}
  html, body { width: ${PDF_RENDER_WIDTH}px; height: ${PDF_RENDER_HEIGHT}px; margin: 0; padding: 0; overflow: hidden; background: #fff; }
  .official-page { width: ${PDF_RENDER_WIDTH}px; height: ${PDF_RENDER_HEIGHT}px; margin: 0; }
`;

const SCREEN_STYLE = `
  ${SHARED_STYLE}
  html, body { width: 100%; min-height: 100%; margin: 0; background: #e8e7e1; }
  .official-page { width: min(8.5in, 100%); aspect-ratio: 8.5 / 11; margin: 0 auto; }
`;
