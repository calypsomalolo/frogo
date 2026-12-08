/**
 * Commission Reports — core types, roster derivation and calculation.
 *
 * Roster source is the PROTECTED Homebase Calendar Sync project, read through
 * `fetchShiftsFromProject()`. This module never writes to Homebase.
 *
 * Calculation mirrors the Calypso 2026 commission worksheet:
 *   Retail Commission Pool   = Retail Total   x 10%
 *   Wetsuit Commission Pool  = Wetsuits Total x 50%
 *   Commission Per Eligible  = (Retail Pool + Wetsuit Pool) / Total Eligible Staff
 *   Tip Share Per Eligible   = Credit Card Tips / Total Eligible Staff
 *   Total Per Eligible       = Commission Per Eligible + Tip Share Per Eligible
 *
 * When Total Eligible Staff is 0 nothing is divided: the report reports
 * ROSTER_REQUIRED_MESSAGE instead of a number. No spreadsheet error strings are
 * ever produced.
 */

import type { Shift } from '@/stores/calendarStore';

export const ROSTER_REQUIRED_MESSAGE = 'Crew roster required.';

export const SQUARE_PENDING_MESSAGE =
  'Square connection setup is in progress. Crew information can be reviewed now, and sales data will populate after the secure Square connection is completed.';

export const RETAIL_COMMISSION_RATE = 0.1;
export const WETSUIT_COMMISSION_RATE = 0.5;

export type CommissionReportStatus = 'Draft' | 'Approved';

export type CrewPosition = 'Captain' | 'Crew' | 'Trainee';

export interface RosterMember {
  /** Stable internal key: Homebase employee ID when present, else normalised name. */
  employeeKey: string;
  /** Homebase employee ID exactly as synced. Empty when Homebase has none on the shift. */
  employeeId: string;
  employeeName: string;
  /** Raw Homebase role/assignment text, e.g. "1 Calypso AM Captain". */
  role: string;
  /** Position title with the numeric assignment code and boat prefix removed. */
  positionTitle: string;
  position: CrewPosition;
  isCaptain: boolean;
  isTrainee: boolean;
  /** Counted in the split. Trainees default to false; an admin may override either way. */
  eligible: boolean;
  /** True when an admin changed eligibility away from the Homebase-derived default. */
  overridden: boolean;
  /** Added by an admin rather than derived from Homebase. */
  manual: boolean;
  /** True when a name, eligibility or addition was manually changed for this report only. Homebase itself is never touched. */
  manuallyAdjusted: boolean;
  startTime: string;
  endTime: string;
  homebaseShiftId: string;
}

export interface TripKey {
  date: string;
  boat: string;
  trip: string;
}

/** One itemized line from a Square order, with its full money breakdown in cents-derived dollars. */
export interface SquareLineItemDetail {
  /** Square order line item UID. */
  uid: string;
  name: string;
  variationName: string;
  catalogObjectId: string;
  /** Quantity as reported by Square, e.g. "1" or "2.5". */
  quantity: string;
  /** Gross sale in dollars (quantity x unit price). */
  gross: number;
  /** Total discount applied to this line, in dollars. */
  discount: number;
  /** Net sale in dollars after discounts and before tax. */
  net: number;
  salesTax?: number;
  refunds?: number;
  /** Line-level classification, including the keyword-derived Photo Sales and Tip classes. */
  commissionClass: LineClass;
  occurredAt: string;
  squareOrderId: string;
}

/**
 * A per-day financial summary in dollars. Gross, discounts, refunds, taxes and
 * tips are additive so the UI can itemize sales the way Square reports them.
 */
export interface SquareDayFinancials {
  grossSales: number;
  discounts: number;
  refunds: number;
  netSales: number;
  salesTax: number;
  creditCardTips: number;
}

export interface CommissionSalesTotals {
  retailTotal: number;
  wetsuitsTotal: number;
  /** Photo sales for display and audit only — excluded from every commission pool. */
  photoTotal: number;
  creditCardTips: number;
  /** 'square' once real Square figures were loaded, 'pending' before that. */
  source: 'square' | 'pending';
  /** Itemized line items from Square orders, when a refresh has populated them. */
  lineItems: SquareLineItemDetail[];
  /** All-in day summary (gross, discounts, refunds, net, tax, tips). Empty until first refresh. */
  financials: SquareDayFinancials | null;
  /** ISO timestamp of the most recent successful Square refresh. Empty when never synced. */
  lastSyncAt: string;
}

export interface CommissionCalculation {
  eligibleCount: number;
  retailTotal: number;
  retailPool: number;
  wetsuitsTotal: number;
  wetsuitPool: number;
  /** Photo revenue for display only — never in the commission or tip pools. */
  photoTotal: number;
  creditCardTips: number;
  /** Null when eligibleCount is 0 — nothing is divided. */
  commissionPerEligible: number | null;
  tipSharePerEligible: number | null;
  totalPerEligible: number | null;
  rosterRequired: boolean;
}

export interface CommissionPayoutLine {
  employeeKey: string;
  employeeName: string;
  employeeId: string;
  positionTitle: string;
  commission: number;
  tipShare: number;
  total: number;
}

export type RosterChangeType = 'auto_fill' | 'added' | 'removed' | 'eligibility_changed' | 'unlocked';

export interface RosterChangeEntry {
  type: RosterChangeType;
  employeeKey: string;
  employeeName: string;
  by: string;
  at: string;
  reason: string;
}

export interface CommissionReport {
  /** Deterministic identity: one report per boat per trip per day. */
  reportKey: string;
  nodeId: string | null;
  date: string;
  boat: string;
  trip: string;
  roster: RosterMember[];
  sales: CommissionSalesTotals;
  status: CommissionReportStatus;
  lastUpdated: string;
  lastUpdatedBy: string;
  audit: SquareAuditEntry[];
  /** Itemized line items and day financials from the most recent Square refresh. */
  lineItems: SquareLineItemDetail[];
  financials: SquareDayFinancials | null;
  /** ISO timestamp of the most recent successful Square refresh; empty when never synced. */
  lastSyncAt: string;
  /** The roster exactly as Homebase reported it at the most recent auto-fill. Never edited directly. */
  originalRoster: RosterMember[];
  /** Every manual edit, auto-fill and unlock affecting this report's roster, newest last. */
  rosterChangeLog: RosterChangeEntry[];
  /** True once the Captain has reviewed and confirmed this exact roster for this boat/trip/date. */
  crewConfirmed: boolean;
  confirmedBy: string;
  confirmedAt: string;
}

export interface SquareAuditEntry {
  kind: 'order' | 'payment' | 'refund';
  /** Square order ID, payment ID or refund ID — retained for audit and de-duplication. */
  squareId: string;
  label: string;
  amount: number;
  classification: 'Retail Commission' | 'Wetsuit Commission' | 'Excluded From Commission' | 'Unassigned' | 'Tip' | 'Photo Sales' | 'Refund';
  occurredAt: string;
}

/**
 * How a Square catalog object counts toward commission. The source of truth for
 * this union (commissionCloud re-exports it) so commissionCore can type
 * line-item classifications without importing the cloud module.
 */
/** Classification a Square item can be saved AS in the mapping project. The catalog
 *  mapping union is deliberately narrower than line-level classification: a mapped
 *  record can never carry a keyword-derived class such as Photo or Tip (see
 *  `LineClass`). */
export type CommissionClass =
  | 'Retail Commission'
  | 'Wetsuit Commission'
  | 'Excluded From Commission'
  | 'Unassigned';

/** How one Square line item counts in the four pools. Photo sales are shown, but
 *  excluded from every crew commission pool. Tip lines join the tip pool. */
export type LineClass = CommissionClass | 'Photo Sales' | 'Tip';

/* ── Money helpers ── */

/** Rounds to cents without ever producing NaN or Infinity in the UI. */
export function money(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100) / 100;
}

export function formatMoney(value: number | null): string {
  if (value == null || !Number.isFinite(value)) return ROSTER_REQUIRED_MESSAGE;
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

/* ── Trip derivation from Homebase assignment text ── */

const BOAT_NAMES = ['Calypso', 'Malolo', 'Quicksilver'] as const;

/**
 * Commission-eligible trips per boat, in display order. Quicksilver has none
 * yet — commission reports are not created for it (see `detectTrip`).
 */
export const ELIGIBLE_TRIPS_BY_BOAT: Record<string, readonly string[]> = {
  Calypso: ['AM Snorkel', 'Dinner Cruise'],
  Malolo: ['AM Snorkel', 'PM Snorkel', 'Sunset Cocktail Cruise'],
};

/** Pulls the boat name out of an assignment string or vessel field. */
export function detectBoat(shift: Shift): string {
  const haystack = `${shift.vessel} ${shift.role} ${shift.department}`;
  for (const boat of BOAT_NAMES) {
    const pattern = new RegExp(`\\b${boat}\\b`, 'i');
    if (pattern.test(haystack)) return boat;
  }
  const vessel = shift.vessel.trim();
  return vessel.length > 0 ? vessel : 'Unassigned Boat';
}

/**
 * Maps a Homebase shift to one of its boat's commission-eligible trips.
 * Returns null when the shift does not belong to any eligible trip — every
 * Quicksilver shift included, since Quicksilver has no eligible trips yet —
 * so the caller leaves it out of commission reports entirely instead of
 * showing it as an "Unspecified Trip".
 *
 * Calypso: "DC" / "Dinner Cruise" / the Calypso Dinner Cruise department -> Dinner Cruise
 *          "AM" / "AM Snorkel"                                          -> AM Snorkel
 * Malolo:  "Sunset" / "Cocktail" / "Sunset Cocktail Cruise"              -> Sunset Cocktail Cruise
 *          "AM"                                                          -> AM Snorkel
 *          "PM"                                                          -> PM Snorkel
 */
export function detectTrip(shift: Shift, boat: string): string | null {
  const haystack = `${shift.role} ${shift.department} ${shift.employeeName}`;

  if (boat === 'Calypso') {
    if (
      /\bDC\b/.test(haystack) ||
      /dinner\s*cruise/i.test(haystack) ||
      /calypso dinner cruise/i.test(shift.department)
    ) {
      return 'Dinner Cruise';
    }
    if (/\bAM\b/.test(haystack) || /am snorkel/i.test(haystack)) return 'AM Snorkel';
    return null;
  }

  if (boat === 'Malolo') {
    if (/sunset/i.test(haystack) || /cocktail/i.test(haystack)) return 'Sunset Cocktail Cruise';
    if (/\bAM\b/.test(haystack)) return 'AM Snorkel';
    if (/\bPM\b/.test(haystack)) return 'PM Snorkel';
    return null;
  }

  return null;
}

/** Strips the leading assignment number and boat name: "1 Calypso AM Captain" -> "Captain". */
export function cleanPositionTitle(role: string): string {
  let title = role.trim();
  title = title.replace(/^\d+\s*/, '');
  for (const boat of BOAT_NAMES) {
    title = title.replace(new RegExp(`\\b${boat}\\b`, 'ig'), '');
  }
  title = title.replace(/\b(AM|PM|DC)\b/g, '');
  title = title.replace(/\s{2,}/g, ' ').trim();
  return title.length > 0 ? title : role.trim();
}

export function isTraineeRole(role: string): boolean {
  return /\btrain(ee|ing)\b|\btrng\b/i.test(role);
}

export function isCaptainRole(role: string): boolean {
  if (isTraineeRole(role)) return false;
  return /\bcaptain\b/i.test(role);
}

/** Internal identity key: employee ID wins so spelling and nickname drift cannot duplicate a person. */
export function buildEmployeeKey(employeeId: string, employeeName: string): string {
  const id = employeeId.trim();
  if (id.length > 0) return `id:${id.toLowerCase()}`;
  const normalised = employeeName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');
  return `name:${normalised}`;
}

export function buildReportKey(date: string, boat: string, trip: string): string {
  const slug = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-');
  return `commissionDaily:${date.slice(0, 10)}:${slug(boat)}:${slug(trip)}`;
}

/* ── Roster derivation ── */

function shiftToMember(shift: Shift): RosterMember {
  const trainee = isTraineeRole(shift.role);
  const captain = isCaptainRole(shift.role);
  return {
    employeeKey: buildEmployeeKey(shift.employeeId, shift.employeeName),
    employeeId: shift.employeeId,
    employeeName: shift.employeeName.split('—')[0].trim() || shift.employeeName,
    role: shift.role,
    positionTitle: cleanPositionTitle(shift.role),
    position: trainee ? 'Trainee' : captain ? 'Captain' : 'Crew',
    isCaptain: captain,
    isTrainee: trainee,
    eligible: !trainee,
    overridden: false,
    manual: false,
    manuallyAdjusted: false,
    startTime: shift.startTime,
    endTime: shift.endTime,
    homebaseShiftId: shift.homebaseShiftId,
  };
}

/**
 * Groups published Homebase shifts into one roster per boat per trip per day.
 * Duplicate people on the same trip collapse on their employee key.
 */
export function buildTripRosters(shifts: Shift[]): Array<TripKey & { roster: RosterMember[] }> {
  const groups = new Map<string, TripKey & { roster: RosterMember[]; seen: Set<string> }>();

  for (const shift of shifts) {
    const name = shift.employeeName.trim();
    const role = shift.role.trim();
    if (name.length === 0 || role.length === 0) continue;
    if (/^open shift$/i.test(name)) continue;

    const date = shift.date.slice(0, 10);
    if (date.length !== 10) continue;

    const boat = detectBoat(shift);
    const trip = detectTrip(shift, boat);
    if (trip == null) continue;
    const key = buildReportKey(date, boat, trip);

    let group = groups.get(key);
    if (group == null) {
      group = { date, boat, trip, roster: [], seen: new Set<string>() };
      groups.set(key, group);
    }

    const member = shiftToMember(shift);
    if (group.seen.has(member.employeeKey)) continue;
    group.seen.add(member.employeeKey);
    group.roster.push(member);
  }

  return Array.from(groups.values())
    .map(({ date, boat, trip, roster }) => ({
      date,
      boat,
      trip,
      roster: roster.sort((a, b) => {
        if (a.isCaptain !== b.isCaptain) return a.isCaptain ? -1 : 1;
        if (a.isTrainee !== b.isTrainee) return a.isTrainee ? 1 : -1;
        return a.employeeName.localeCompare(b.employeeName);
      }),
    }))
    .sort((a, b) => (a.date === b.date ? a.boat.localeCompare(b.boat) : b.date.localeCompare(a.date)));
}

export function findCaptain(roster: RosterMember[]): RosterMember | null {
  return roster.find((member) => member.isCaptain) ?? null;
}

/** Today's calendar date in Hawaii Standard Time, regardless of the device's own timezone. */
export function hawaiiToday(): string {
  return new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' });
}

/**
 * Every boat/trip assignment for one Captain on one Hawaii-local date, derived
 * from the same Homebase shift data already displayed elsewhere in the app.
 * A Captain with two trips today gets two entries; the caller must have the
 * user pick one before a report opens.
 */
export function findCaptainAssignments(
  shifts: Shift[],
  captainName: string,
  date: string,
): Array<TripKey & { roster: RosterMember[] }> {
  const trimmed = captainName.trim().toLowerCase();
  if (trimmed.length === 0) return [];
  return buildTripRosters(shifts).filter(
    (trip) =>
      trip.date === date &&
      trip.roster.some((member) => member.isCaptain && member.employeeName.trim().toLowerCase() === trimmed),
  );
}

/** Every distinct Captain named on a published Homebase shift for this date, for the Select Captain step. */
export function findCaptainsOnDate(shifts: Shift[], date: string): string[] {
  const names = new Set<string>();
  for (const shift of shifts) {
    if (shift.date.slice(0, 10) !== date) continue;
    if (!isCaptainRole(shift.role)) continue;
    const name = shift.employeeName.split('—')[0].trim();
    if (name.length > 0) names.add(name);
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/** Re-derives one specific trip's roster fresh from Homebase — used by "Auto-Fill Again". */
export function findTripRoster(
  shifts: Shift[],
  date: string,
  boat: string,
  trip: string,
): RosterMember[] | null {
  const key = buildReportKey(date, boat, trip);
  const match = buildTripRosters(shifts).find(
    (candidate) => buildReportKey(candidate.date, candidate.boat, candidate.trip) === key,
  );
  return match?.roster ?? null;
}

export function eligibleMembers(roster: RosterMember[]): RosterMember[] {
  return roster.filter((member) => member.eligible);
}

/* ── Calculation ── */

export function calculateCommission(
  roster: RosterMember[],
  sales: CommissionSalesTotals,
): CommissionCalculation {
  const eligibleCount = eligibleMembers(roster).length;

  const retailTotal = money(sales.retailTotal);
  const wetsuitsTotal = money(sales.wetsuitsTotal);
  const photoTotal = money(sales.photoTotal);
  const creditCardTips = money(sales.creditCardTips);

  const retailPool = money(retailTotal * RETAIL_COMMISSION_RATE);
  const wetsuitPool = money(wetsuitsTotal * WETSUIT_COMMISSION_RATE);

  if (eligibleCount === 0) {
    return {
      eligibleCount: 0,
      retailTotal,
      retailPool,
      wetsuitsTotal,
      wetsuitPool,
      photoTotal,
      creditCardTips,
      commissionPerEligible: null,
      tipSharePerEligible: null,
      totalPerEligible: null,
      rosterRequired: true,
    };
  }

  const commissionPerEligible = money((retailPool + wetsuitPool) / eligibleCount);
  const tipSharePerEligible = money(creditCardTips / eligibleCount);

  return {
    eligibleCount,
    retailTotal,
    retailPool,
    wetsuitsTotal,
    wetsuitPool,
    photoTotal,
    creditCardTips,
    commissionPerEligible,
    tipSharePerEligible,
    totalPerEligible: money(commissionPerEligible + tipSharePerEligible),
    rosterRequired: false,
  };
}

export function buildPayoutLines(
  roster: RosterMember[],
  calculation: CommissionCalculation,
): CommissionPayoutLine[] {
  if (calculation.rosterRequired) return [];
  const commission = calculation.commissionPerEligible ?? 0;
  const tipShare = calculation.tipSharePerEligible ?? 0;

  return eligibleMembers(roster).map((member) => ({
    employeeKey: member.employeeKey,
    employeeName: member.employeeName,
    employeeId: member.employeeId,
    positionTitle: member.positionTitle,
    commission,
    tipShare,
    total: money(commission + tipShare),
  }));
}

export function emptySales(): CommissionSalesTotals {
  return {
    retailTotal: 0,
    wetsuitsTotal: 0,
    photoTotal: 0,
    creditCardTips: 0,
    source: 'pending',
    lineItems: [],
    financials: null,
    lastSyncAt: '',
  };
}
