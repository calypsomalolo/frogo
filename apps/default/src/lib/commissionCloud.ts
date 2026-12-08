/**
 * Commission Reports — cloud persistence.
 *
 * Reports live in the Taskade project "Commission Daily Reports" (iPPWKZPdScovGkHw).
 * Square item classifications live in "Square Item Mapping" (ZWZ4JfGjqGZWJaAv).
 *
 * One report row per boat per trip per day, keyed on Report Key so a save can
 * never create a second row for the same trip.
 */

import { getNodes, createNode, updateNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue, getFieldNumber } from '@/lib/genesis-data/fields';
import {
  buildReportKey,
  calculateCommission,
  emptySales,
  findCaptain,
  type CommissionClass,
  type CommissionReport,
  type CommissionReportStatus,
  type CommissionSalesTotals,
  type RosterChangeEntry,
  type RosterMember,
  type SquareAuditEntry,
  type SquareDayFinancials,
  type SquareLineItemDetail,
} from '@/lib/commissionCore';

export const COMMISSION_REPORTS_PROJECT_ID = 'iPPWKZPdScovGkHw';
export const SQUARE_ITEM_MAPPING_PROJECT_ID = 'ZWZ4JfGjqGZWJaAv';

/**
 * Read-only snapshot of the amounts actually persisted on a saved report row.
 *
 * The operational `CommissionReport` model derives pools from live sales and the
 * current commission rates (`calculateCommission`), which is correct for the entry
 * screen but wrong for historical payroll: a report frozen months ago must report
 * the figures that were saved at that time, not today's rates. These fields are the
 * values written by `saveCommissionReport` (`Retail Commission Pool`,
 * `Wetsuit Commission Pool`, `Commission Per Eligible Staff`,
 * `Tip Share Per Eligible Staff`, `Total Per Eligible Staff`) and are exposed here
 * read-only so the reporting library can total saved history without recalculating.
 */
export interface SavedReportTotals {
  reportKey: string;
  /** Frozen retail commission pool at save time (0 until a synced report saved pools). */
  retailPool: number;
  /** Frozen wetsuit commission pool at save time. */
  wetsuitPool: number;
  /** Frozen commission per eligible crew member (retail + wetsuit pools split). */
  commissionPerEligible: number | null;
  /** Frozen tip share per eligible crew member. */
  tipSharePerEligible: number | null;
  /** Frozen combined per-eligible payout. */
  totalPerEligible: number | null;
}

const F = {
  text: '/text',
  reportDate: 'Report Date',
  boat: 'Boat',
  trip: 'Trip',
  captain: 'Captain',
  captainId: 'Captain Employee ID',
  crew: 'Crew Members',
  eligible: 'Total Eligible Staff',
  retailTotal: 'Retail Total',
  retailPool: 'Retail Commission Pool',
  wetsuitsTotal: 'Wetsuits Total',
  wetsuitPool: 'Wetsuit Commission Pool',
  photoTotal: 'Photo Sales',
  tips: 'Credit Card Tips',
  perStaff: 'Commission Per Eligible Staff',
  tipShare: 'Tip Share Per Eligible Staff',
  total: 'Total Per Eligible Staff',
  status: 'Report Status',
  lastUpdated: 'Last Updated',
  lastUpdatedBy: 'Last Updated By',
  rosterJson: 'Roster JSON',
  auditJson: 'Square Audit JSON',
  lineItemsJson: 'Line Items JSON',
  financialsJson: 'Day Financials JSON',
  lastSyncAt: 'Last Sync At',
  salesSource: 'Sales Data Source',
  reportKey: 'Report Key',
  originalRosterJson: 'Original Roster JSON',
  changeLogJson: 'Roster Change Log JSON',
  crewConfirmed: 'Crew Confirmed',
  confirmedBy: 'Confirmed By',
  confirmedAt: 'Confirmed At',
} as const;

const M = {
  text: '/text',
  objectId: 'Square Object ID',
  objectType: 'Square Object Type',
  name: 'Square Name',
  commissionClass: 'Commission Class',
  assignedBy: 'Assigned By',
  assignedOn: 'Assigned On',
  notes: 'Notes',
} as const;

/* ── Reports ── */

/**
 * Boat is a dropdown in the reports project, so only these titles are accepted.
 * A trip on any other vessel still saves: the boat name stays in the row title
 * and the report key, and is read back from the title.
 */
const BOAT_OPTIONS = new Set(['Calypso', 'Malolo', 'Quicksilver']);

function boatFromTitle(node: GenesisNode): string {
  const title = getFieldValue(node, F.text) ?? '';
  const parts = title.split('·').map((part) => part.trim());
  return parts.length >= 2 ? parts[1] : '';
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (raw == null || raw.trim().length === 0) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function nodeToStoredReport(node: GenesisNode): CommissionReport | null {
  const reportKey = getFieldValue(node, F.reportKey);
  if (reportKey == null || reportKey.trim().length === 0) return null;

  const date = (getFieldValue(node, F.reportDate) ?? '').slice(0, 10);
  const statusRaw = getFieldValue(node, F.status) ?? 'Draft';
  const status: CommissionReportStatus = statusRaw === 'Approved' ? 'Approved' : 'Draft';

  const roster = safeParse<RosterMember[]>(getFieldValue(node, F.rosterJson), []);
  const audit = safeParse<SquareAuditEntry[]>(getFieldValue(node, F.auditJson), []);
  const originalRoster = safeParse<RosterMember[]>(getFieldValue(node, F.originalRosterJson), roster);
  const rosterChangeLog = safeParse<RosterChangeEntry[]>(getFieldValue(node, F.changeLogJson), []);
  const sourceRaw = getFieldValue(node, F.salesSource);

  const sales: CommissionSalesTotals = {
    retailTotal: getFieldNumber(node, F.retailTotal) ?? 0,
    wetsuitsTotal: getFieldNumber(node, F.wetsuitsTotal) ?? 0,
    photoTotal: getFieldNumber(node, F.photoTotal) ?? 0,
    creditCardTips: getFieldNumber(node, F.tips) ?? 0,
    source: sourceRaw === 'square' ? 'square' : 'pending',
    lineItems: safeParse<SquareLineItemDetail[]>(getFieldValue(node, F.lineItemsJson), []),
    financials: safeParse<SquareDayFinancials | null>(getFieldValue(node, F.financialsJson), null),
    lastSyncAt: getFieldValue(node, F.lastSyncAt) ?? '',
  };

  return {
    reportKey,
    nodeId: node.id,
    date,
    boat: (() => {
      const stored = getFieldValue(node, F.boat) ?? '';
      return stored.trim().length > 0 ? stored : boatFromTitle(node);
    })(),
    trip: getFieldValue(node, F.trip) ?? '',
    roster,
    sales,
    status,
    lastUpdated: getFieldValue(node, F.lastUpdated) ?? '',
    lastUpdatedBy: getFieldValue(node, F.lastUpdatedBy) ?? '',
    audit,
    lineItems: sales.lineItems,
    financials: sales.financials,
    lastSyncAt: sales.lastSyncAt,
    originalRoster,
    rosterChangeLog,
    crewConfirmed: getFieldValue(node, F.crewConfirmed) === 'Confirmed',
    confirmedBy: getFieldValue(node, F.confirmedBy) ?? '',
    confirmedAt: getFieldValue(node, F.confirmedAt) ?? '',
  };
}

/** Loads every saved report, keyed by report key. */
export async function loadSavedReports(): Promise<Map<string, CommissionReport>> {
  const nodes = await getNodes(COMMISSION_REPORTS_PROJECT_ID);
  const map = new Map<string, CommissionReport>();
  for (const node of nodes) {
    const report = nodeToStoredReport(node);
    if (report != null) map.set(report.reportKey, report);
  }
  return map;
}

/**
 * Loads the frozen dollar amounts saved on every report, keyed by report key.
 * Read-only: reports the values that operational saves wrote, never recalculates.
 * A report that has not had pools persisted (e.g. saved before pools existed, or a
 * roster-required row) reports 0 and null per-eligible figures, so the library can
 * fall back to a saved per-eligible total without inventing a rate-based number.
 */
export async function loadSavedReportTotals(): Promise<Map<string, SavedReportTotals>> {
  const nodes = await getNodes(COMMISSION_REPORTS_PROJECT_ID);
  const map = new Map<string, SavedReportTotals>();
  for (const node of nodes) {
    const reportKey = getFieldValue(node, F.reportKey);
    if (reportKey == null || reportKey.trim().length === 0) continue;

    const retailPool = getFieldNumber(node, F.retailPool) ?? 0;
    const wetsuitPool = getFieldNumber(node, F.wetsuitPool) ?? 0;
    const perStaff = getFieldNumber(node, F.perStaff);
    const tipShare = getFieldNumber(node, F.tipShare);
    const total = getFieldNumber(node, F.total);

    map.set(reportKey, {
      reportKey,
      retailPool,
      wetsuitPool,
      commissionPerEligible: perStaff ?? null,
      tipSharePerEligible: tipShare ?? null,
      totalPerEligible: total ?? null,
    });
  }
  return map;
}

function buildReportFields(
  report: CommissionReport,
  status: CommissionReportStatus,
  updatedBy: string,
): Record<string, string | number> {
  const calculation = calculateCommission(report.roster, report.sales);
  const captain = findCaptain(report.roster);
  const crewNames = report.roster
    .filter((member) => !member.isCaptain)
    .map((member) => `${member.employeeName} (${member.positionTitle})`)
    .join(', ');
  const now = new Date().toISOString();

  const fields: Record<string, string | number> = {
    [F.text]: `${report.date} · ${report.boat} · ${report.trip}`,
    [F.reportDate]: report.date,
    [F.trip]: report.trip,
    [F.captain]: captain?.employeeName ?? '',
    [F.captainId]: captain?.employeeId ?? '',
    [F.crew]: crewNames,
    [F.eligible]: calculation.eligibleCount,
    [F.retailTotal]: calculation.retailTotal,
    [F.retailPool]: calculation.retailPool,
    [F.wetsuitsTotal]: calculation.wetsuitsTotal,
    [F.wetsuitPool]: calculation.wetsuitPool,
    [F.photoTotal]: calculation.photoTotal,
    [F.tips]: calculation.creditCardTips,
    [F.status]: calculation.rosterRequired && status === 'Draft' ? 'Crew Roster Required' : status,
    [F.lastUpdated]: now,
    [F.lastUpdatedBy]: updatedBy,
    [F.rosterJson]: JSON.stringify(report.roster),
    [F.auditJson]: JSON.stringify(report.audit),
    [F.lineItemsJson]: JSON.stringify(report.lineItems),
    [F.financialsJson]: JSON.stringify(report.financials),
    ...(report.lastSyncAt ? { [F.lastSyncAt]: report.lastSyncAt } : {}),
    [F.salesSource]: report.sales.source,
    [F.reportKey]: report.reportKey,
    [F.originalRosterJson]: JSON.stringify(report.originalRoster),
    [F.changeLogJson]: JSON.stringify(report.rosterChangeLog),
    [F.crewConfirmed]: report.crewConfirmed ? 'Confirmed' : 'Not Confirmed',
  };

  if (report.confirmedBy.trim().length > 0) fields[F.confirmedBy] = report.confirmedBy;
  if (report.confirmedAt.trim().length > 0) fields[F.confirmedAt] = report.confirmedAt;

  if (BOAT_OPTIONS.has(report.boat)) {
    fields[F.boat] = report.boat;
  }

  if (!calculation.rosterRequired) {
    fields[F.perStaff] = calculation.commissionPerEligible ?? 0;
    fields[F.tipShare] = calculation.tipSharePerEligible ?? 0;
    fields[F.total] = calculation.totalPerEligible ?? 0;
  }

  return fields;
}

export interface SaveReportResult {
  reportKey: string;
  nodeId: string | null;
  status: CommissionReportStatus;
  lastUpdated: string;
}

/**
 * Saves a report as Draft or Approved. Updates the existing row when the report
 * key already exists so a trip can never gain a duplicate record.
 */
export async function saveCommissionReport(
  report: CommissionReport,
  status: CommissionReportStatus,
  updatedBy: string,
): Promise<SaveReportResult> {
  const fields = buildReportFields(report, status, updatedBy);
  const reportKey = report.reportKey;

  let nodeId = report.nodeId;
  let storedNode: GenesisNode | null = null;
  if (nodeId == null) {
    const nodes = await getNodes(COMMISSION_REPORTS_PROJECT_ID);
    const existing = nodes.find((node) => getFieldValue(node, F.reportKey) === reportKey);
    nodeId = existing?.id ?? null;
    storedNode = existing ?? null;
  } else {
    const nodes = await getNodes(COMMISSION_REPORTS_PROJECT_ID);
    storedNode = nodes.find((node) => node.id === nodeId) ?? null;
  }

  if (nodeId != null) {
    const storedStatus = storedNode != null ? (getFieldValue(storedNode, F.status) ?? 'Draft') : 'Draft';
    if (storedStatus === 'Approved') {
      throw new Error(
        'This commission report is already approved and cannot be overwritten. Contact an administrator to unlock or correct it.',
      );
    }
    if (!storedNode || getFieldValue(storedNode, F.reportKey) !== reportKey) throw new Error('The existing draft could not be matched. No report was overwritten.');
    const result = await updateNode(COMMISSION_REPORTS_PROJECT_ID, nodeId, fields);
    if (result.ignoredKeys.length) throw new Error(`The report saved only partially. These fields were not stored: ${result.ignoredKeys.join(', ')}. Synchronization is not confirmed.`);
  } else {
    const result = await createNode(COMMISSION_REPORTS_PROJECT_ID, fields);
    if (result.ignoredKeys.length) throw new Error(`The report saved only partially. These fields were not stored: ${result.ignoredKeys.join(', ')}. Synchronization is not confirmed.`);
    nodeId = result.id;
    if (!nodeId) {
      const nodes = await getNodes(COMMISSION_REPORTS_PROJECT_ID);
      nodeId = nodes.find((node) => getFieldValue(node, F.reportKey) === reportKey)?.id ?? null;
    }
  }

  return {
    reportKey,
    nodeId,
    status,
    lastUpdated: String(fields[F.lastUpdated]),
  };
}

/* ── Square item mapping ── */

export type { CommissionClass } from '@/lib/commissionCore';

export type SquareObjectType = 'Catalog Item' | 'Category' | 'Item Variation';

export interface SquareItemMapping {
  nodeId: string | null;
  squareObjectId: string;
  objectType: SquareObjectType;
  name: string;
  commissionClass: CommissionClass;
  assignedBy: string;
  assignedOn: string;
  notes: string;
}

function nodeToMapping(node: GenesisNode): SquareItemMapping | null {
  const squareObjectId = getFieldValue(node, M.objectId);
  if (squareObjectId == null || squareObjectId.trim().length === 0) return null;

  const typeRaw = getFieldValue(node, M.objectType);
  const objectType: SquareObjectType =
    typeRaw === 'Category' ? 'Category' : typeRaw === 'Item Variation' ? 'Item Variation' : 'Catalog Item';

  const classRaw = getFieldValue(node, M.commissionClass);
  const commissionClass: CommissionClass =
    classRaw === 'Retail Commission' ||
    classRaw === 'Wetsuit Commission' ||
    classRaw === 'Excluded From Commission'
      ? classRaw
      : 'Unassigned';

  return {
    nodeId: node.id,
    squareObjectId,
    objectType,
    name: getFieldValue(node, M.name) ?? '',
    commissionClass,
    assignedBy: getFieldValue(node, M.assignedBy) ?? '',
    assignedOn: getFieldValue(node, M.assignedOn) ?? '',
    notes: getFieldValue(node, M.notes) ?? '',
  };
}

export async function loadSquareItemMappings(): Promise<SquareItemMapping[]> {
  const nodes = await getNodes(SQUARE_ITEM_MAPPING_PROJECT_ID);
  const mappings: SquareItemMapping[] = [];
  for (const node of nodes) {
    const mapping = nodeToMapping(node);
    if (mapping != null) mappings.push(mapping);
  }
  return mappings;
}

/** Creates or updates one item classification. Keyed on the Square object ID. */
export async function saveSquareItemMapping(
  mapping: SquareItemMapping,
  assignedBy: string,
): Promise<void> {
  const fields: Record<string, string> = {
    [M.text]: mapping.name.trim().length > 0 ? mapping.name : mapping.squareObjectId,
    [M.objectId]: mapping.squareObjectId,
    [M.objectType]: mapping.objectType,
    [M.name]: mapping.name,
    [M.commissionClass]: mapping.commissionClass,
    [M.assignedBy]: assignedBy,
    [M.assignedOn]: new Date().toISOString(),
  };
  if (mapping.notes.trim().length > 0) {
    fields[M.notes] = mapping.notes;
  }

  let nodeId = mapping.nodeId;
  if (nodeId == null) {
    const nodes = await getNodes(SQUARE_ITEM_MAPPING_PROJECT_ID);
    nodeId =
      nodes.find((node) => getFieldValue(node, M.objectId) === mapping.squareObjectId)?.id ?? null;
  }

  if (nodeId != null) {
    await updateNode(SQUARE_ITEM_MAPPING_PROJECT_ID, nodeId, fields);
  } else {
    await createNode(SQUARE_ITEM_MAPPING_PROJECT_ID, fields);
  }
}

/** Builds a fresh unsaved report for a trip that has no stored row yet. */
export function newReportForTrip(
  date: string,
  boat: string,
  trip: string,
  roster: RosterMember[],
): CommissionReport {
  return {
    reportKey: buildReportKey(date, boat, trip),
    nodeId: null,
    date,
    boat,
    trip,
    roster,
    sales: emptySales(),
    status: 'Draft',
    lastUpdated: '',
    lastUpdatedBy: '',
    audit: [],
    lineItems: [],
    financials: null,
    lastSyncAt: '',
    originalRoster: roster,
    rosterChangeLog: [],
    crewConfirmed: false,
    confirmedBy: '',
    confirmedAt: '',
  };
}
