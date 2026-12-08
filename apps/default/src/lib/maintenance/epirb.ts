// Perpetual monthly EPIRB inspections for Calypso, Malolo and Quicksilver.
//
// A scoped extension of the existing maintenance system, never a new one. It reuses the
// Fleet Maintenance work-order project (rows), the shared completion/caching seams and
// the existing maintenance screens: every EPIRB row is an ordinary work order, so the
// Upcoming / Overdue / Recently Completed / vessel / history views all pick it up with
// no new rendering code.
//
// Identity (vessel + equipment + inspection type + month):
//   Each registered EPIRB is scheduled independently by its equipment ID. When an EPIRB
//   is present in the shared equipment library, its permanent `equipmentId` is the
//   identity. A registered unit that is not yet in the library is still identified by
//   its serial, so it keeps its own month-end recurrence instead of riding on another
//   unit's row. The Import Key is `epirb:<vessel>:<equipmentId>:<month>`, which makes
//   generation idempotent and lets a vessel carry several EPIRBs, each with its own
//   checklist and its own schedule.
//
// One outstanding test per registered EPIRB:
//   Each unit holds exactly ONE pending monthly test, the earliest month it still owes.
//   No future month's row is opened behind it, so a load, a refresh or an app start can
//   never pile several future inspections onto one beacon. Completing the outstanding
//   test (or finding it already done) hands the unit straight to the next month, so a
//   December test that is already finished leaves January as the only outstanding one.
//
// Calendar, not engine hours:
//   EPIRB is a calendar-based safety inspection. Its schedule is driven ONLY by the
//   month and Hawaii time; no engine-hour reading, interval, or selection is read for
//   an EPIRB row, and the row never states an hour requirement. The engine-hour
//   machinery lives in the generic maintenance path and is deliberately untouched here.
//
// History is preserved:
//   Existing EPIRB work-order rows (legacy `CA-EPB-*`, `QS-EPB-*` keys and free-text)
//   are never touched, inferred or backfilled. December 2026 is a floor for the first
//   month we START generating under the corrected identity, never claimed to be "the
//   beginning". Genuine missed periods and documented deficiencies remain visible.
//
// Failure representation:
//   The Fleet Maintenance status select has no "failed" or "completed-with-deficiencies"
//   option, and the work-order project holds no separate attention flag. A failed
//   inspection is therefore saved on the row as: status Open (unresolved), priority
//   Critical, and Last Service Work "EPIRB inspection failed - corrective action
//   required". That trio is the deficiency flag the existing screens already surface
//   (Open + Critical reads as "requires attention" in the alert and briefing views).
//   The checklist in Notes remains the source of truth for pass/fail, and the recurring
//   monthly obligation continues independently of the corrective work order.

import { createNode, deleteNode, getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { readField } from '@/lib/maintenanceSelects';
import { loadEquipmentLibrary } from '@/lib/equipmentLibrary';
import { loadEpirbRegistrations, type ComplianceRegistration } from '@/lib/complianceEquipment';

export const WORKORDER_PROJECT_ID = '474wkz2BmbpiHfbW';

// Display names in the Fleet Maintenance "Boat" select and the app vessel list.
export const EPIRB_VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export type EpirbVessel = (typeof EPIRB_VESSELS)[number];

export const EPIRB_TITLE = 'EPIRB Inspection & Self-Test';
// Must match the existing "EPIRB & Safety" system tab so rows group in the right place.
export const EPIRB_SYSTEM = 'EPIRB & Safety';

/** Days before the month-end deadline that an inspection surfaces as "due soon". */
export const EPIRB_DUE_SOON_DAYS = 7;

/**
 * The one recurrence label every EPIRB row carries. It states the perpetual monthly
 * cycle in words so no screen, form or import can ever read an hour-meter requirement
 * into an EPIRB task.
 */
export const EPIRB_RECURRENCE = 'Monthly on the calendar - no engine hours';

const IMPORT_KEY_PREFIX = 'epirb:';
const EXPIRY_KEY_PREFIX = 'epirb-exp:';
const CORRECTIVE_KEY_PREFIX = 'epirb-corr:';

/**
 * The earliest month the corrected schedule ever opens a requirement for. Scheduling
 * rolls forward from December 2026 only: no artificial backlog is generated for any
 * earlier month, and a month before this floor is never created by rollover. Genuine
 * historical gaps stay visible in the legacy work-order rows and are not backfilled.
 */
export const EPIRB_SCHEDULE_FLOOR = '2026-12';

/** A single checklist verdict: Pass, Fail, or Not Applicable. */
export type ChecklistVerdict = 'pass' | 'fail' | 'na';

export type EpirbChecklistResult = {
  housingAntenna: ChecklistVerdict;
  mountingBracket: ChecklistVerdict;
  floatFreeDeployment: ChecklistVerdict;
  lanyard: ChecklistVerdict;
  batteryExpiration: ChecklistVerdict;
  hydrostaticRelease: ChecklistVerdict;
  cleanliness: ChecklistVerdict;
  selfTest: ChecklistVerdict;
  registrationInfo: ChecklistVerdict;
  registrationRenewal: ChecklistVerdict;
};

type ChecklistItemDef = {
  key: keyof EpirbChecklistResult;
  label: string;
  /** Whether this item only applies to Category I (HRU-equipped) equipment. */
  categoryIOnly?: boolean;
  /** Short manufacturer guidance shown beside the Pass/Fail control. */
  hint: string;
};

/** The ACR-based monthly checklist. HRU and float-free items apply only to Category I. */
export const CHECKLIST_ITEMS: ChecklistItemDef[] = [
  { key: 'housingAntenna', label: 'Beacon housing and antenna', hint: 'Cracks, damage, deterioration, antenna deformation.' },
  { key: 'mountingBracket', label: 'Mounting bracket', hint: 'Correctly seated, securely mounted, readily accessible.' },
  { key: 'floatFreeDeployment', label: 'Float-free deployment', categoryIOnly: true, hint: 'Automatic release and deployment path unobstructed.' },
  { key: 'lanyard', label: 'Lanyard', hint: 'Good condition, correctly stowed, not attached to the vessel or mount.' },
  { key: 'batteryExpiration', label: 'Battery expiration', hint: 'Within the marked expiration date.' },
  { key: 'hydrostaticRelease', label: 'Hydrostatic release unit (HRU)', categoryIOnly: true, hint: 'Correctly installed and within the marked replacement date.' },
  { key: 'cleanliness', label: 'Cleanliness', hint: 'Free of contamination, residue and deterioration.' },
  { key: 'selfTest', label: 'Functional self-test', hint: 'Manufacturer-prescribed self-test only. Never a distress transmission.' },
  { key: 'registrationInfo', label: 'Registration information', hint: 'Beacon identification and registration remain correct.' },
  { key: 'registrationRenewal', label: 'Registration renewal', hint: 'Registration is not overdue.' },
];

/** An empty checklist: nothing yet verified. */
export function emptyChecklist(): EpirbChecklistResult {
  return {
    housingAntenna: 'na',
    mountingBracket: 'na',
    floatFreeDeployment: 'na',
    lanyard: 'na',
    batteryExpiration: 'na',
    hydrostaticRelease: 'na',
    cleanliness: 'na',
    selfTest: 'na',
    registrationInfo: 'na',
    registrationRenewal: 'na',
  };
}

/**
 * Applicable items only: a `categoryIOnly` item is applicable only when the unit is
 * Category I (float-free / HRU equipped); for Category II it is implicitly N/A and must
 * not be required. Returns the item keys the operator must still answer (Pass or Fail).
 */
export function unansweredChecklistItems(unit: EpirbUnit): string[] {
  return CHECKLIST_ITEMS
    .filter((item) => (item.categoryIOnly ? unit.categoryI : true))
    .filter((item) => unit.checklist[item.key] === 'na')
    .map((item) => item.key);
}

/**
 * Whether the checklist is fully answered: every applicable item holds an explicit Pass
 * or Fail. An untouched checklist (all N/A) is NOT complete and must never pass.
 */
export function checklistComplete(unit: EpirbUnit): boolean {
  return unansweredChecklistItems(unit).length === 0;
}

/**
 * Whether the unit passes: the checklist is complete and no applicable item failed.
 * N/A is only allowed where an item is genuinely not applicable (Category I items on a
 * Category II unit), never as a substitute for an unanswered required item.
 */
export function checklistPassed(unit: EpirbUnit): boolean {
  const required = CHECKLIST_ITEMS.filter((item) => (item.categoryIOnly ? unit.categoryI : true));
  const allPassed = required.every((item) => unit.checklist[item.key] === 'pass');
  return checklistComplete(unit) && allPassed;
}

/** One installed unit: its identifier, model info, and its own independent checklist. */
export type EpirbUnit = {
  equipmentId: string;
  serial: string;
  model: string;
  manufacturer: string;
  /** Beacon HEX ID / UIN from the registration, when recorded. */
  hexId: string;
  /** Category I equipment carries an HRU; Category II does not. */
  categoryI: boolean;
  /** Registration reference the inspection snapshot preserves. Empty when none recorded. */
  registration: ComplianceRegistration | null;
  /** Employee-entered discrepancy between the physical beacon and its registration. */
  discrepancy: string;
  checklist: EpirbChecklistResult;
};

export type EpirbInspectionDraft = {
  vessel: EpirbVessel;
  /** Month key `YYYY-MM`, the calendar month this inspection covers. */
  month: string;
  /** Every registered unit aboard the vessel, each with its own checklist. */
  units: EpirbUnit[];
  /** Employee completing the inspection (auto-populated from the signed-in user). */
  employee: string;
  /** Inspection date as YYYY-MM-DD (Hawaii). */
  date: string;
  notes: string;
  /** Photo links, one per line. */
  photos: string;
};

export type EpirbRecord = {
  rowId: string;
  vessel: string;
  equipmentId: string;
  month: string;
  /** Unit serials in order, each with its independent checklist. Empty until recorded. */
  units: EpirbUnit[];
  dueIso: string;
  /** `scheduled` (not yet inspected), `complete` (passed), `failed` (needs correction). */
  status: 'scheduled' | 'complete' | 'failed';
  /** True when a checklist block was actually found on the row; false means not recorded. */
  hasChecklist: boolean;
  batteryExpiration: string;
  hydrostaticExpiration: string;
  employee: string;
  lastServiced: string;
  notes: string;
};

/** The last calendar day of the given `YYYY-MM` month, as a `YYYY-MM-DD` ISO string. */
export function monthEndIso(month: string): string {
  const [year, monthIndex] = month.split('-').map(Number);
  if (!year || !monthIndex || monthIndex < 1 || monthIndex > 12) return '';
  const last = new Date(Date.UTC(year, monthIndex, 0));
  const y = last.getUTCFullYear();
  const m = String(last.getUTCMonth() + 1).padStart(2, '0');
  const d = String(last.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** The `YYYY-MM` key for today in Hawaii. */
export function currentMonthKey(now = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value ?? '';
  const month = parts.find((p) => p.type === 'month')?.value ?? '';
  return `${year}-${month}`;
}

/** The month key `steps` months after `month` (e.g. 2026-12 + 1 -> 2027-01). */
export function addMonthsKey(month: string, steps: number): string {
  const [year, monthIndex] = month.split('-').map(Number);
  const total = year * 12 + (monthIndex - 1) + steps;
  const resultYear = Math.floor(total / 12);
  const resultMonth = (total % 12) + 1;
  return `${resultYear}-${String(resultMonth).padStart(2, '0')}`;
}

/** True when `month` is on or after `EPIRB_SCHEDULE_FLOOR`. Earlier months are skipped. */
function monthOnOrAfterFloor(month: string): boolean {
  return month >= EPIRB_SCHEDULE_FLOOR;
}

/** The legacy per-vessel (pre-equipment-ID) key this schedule used before Dec 2026. */
function legacyVesselMonthKey(vessel: string, month: string): string {
  return `${IMPORT_KEY_PREFIX}${vessel}:${month}`;
}

/** The per-vessel/equipment/month Import Key that makes each requirement idempotent. */
export function epirbImportKey(vessel: string, equipmentId: string, month: string): string {
  const id = equipmentId.trim() || 'unidentified';
  return `${IMPORT_KEY_PREFIX}${vessel}:${id}:${month}`;
}

/** The work-order title used for every EPIRB row, per vessel, equipment and month. */
export function epirbTitle(vessel: string, equipmentId: string, month: string): string {
  const id = equipmentId.trim() ? ` (${equipmentId.trim()})` : '';
  return `${EPIRB_TITLE} - ${vessel}${id} (${month})`;
}

export type EpirbStatus = 'overdue' | 'due-soon' | 'scheduled' | 'complete' | 'failed';

/**
 * Computes the EPIRB status for one occurrence against today in Hawaii.
 * Due soon = within EPIRB_DUE_SOON_DAYS of the month-end deadline (or on it). Overdue =
 * past the deadline with no completion. Failed always wins and stays failed.
 */
export function epirbStatusFor(
  dueIso: string,
  todayISO: string,
  completed: boolean,
  failed: boolean,
): EpirbStatus {
  if (failed) return 'failed';
  if (completed) return 'complete';
  if (!dueIso) return 'scheduled';
  const due = new Date(`${dueIso}T12:00:00`);
  const today = new Date(`${todayISO}T12:00:00`);
  const days = Math.round((due.getTime() - today.getTime()) / 86400000);
  if (days < 0) return 'overdue';
  if (days <= EPIRB_DUE_SOON_DAYS) return 'due-soon';
  return 'scheduled';
}

/** Local Hawaii date and time (HH:mm HST) used to stamp an inspection. */
export function epirbStamp(date: string, now = new Date()): string {
  const time = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(now);
  return `${date} ${time} HST`;
}

/**
 * Registered EPIRBs derived from the shared equipment library for a vessel. Each record
 * whose name or category indicates an EPIRB becomes one independently-scheduled unit.
 * This is a heuristic: the equipment ID is the definitive handle, and a unit present in
 * the library but missing here falls back to serial-based identification at save time.
 */
export async function registeredEpirbs(vessel: string): Promise<EpirbUnit[]> {
  try {
    const [library, registrations] = await Promise.all([
      loadEquipmentLibrary(),
      loadEpirbRegistrations(vessel),
    ]);
    const needle = fold(vessel);
    const units = library
      .filter((record) => {
        const sameVessel = fold(record.vessel) === needle || needle.length === 0;
        const isEpirb = /epirb/i.test(`${record.name} ${record.model} ${record.category}`);
        return sameVessel && isEpirb && (record.status || 'Active').toLowerCase() !== 'replaced';
      })
      .map((record) => {
        // A registration is linked when its HEX/UIN or serial matches the unit's
        // serial; otherwise the unit keeps its registration empty and the vessel's
        // registrations are still surfaced separately, never invented onto a unit.
        const registration =
          registrations.find((reg) => {
            const unitSerial = record.serial.trim();
            if (!unitSerial) return false;
            return idMatch(unitSerial, reg.hexId) || idMatch(unitSerial, reg.serial);
          }) ?? null;
        return {
          equipmentId: record.equipmentId.trim(),
          serial: record.serial.trim(),
          model: record.model.trim(),
          manufacturer: record.manufacturer.trim(),
          hexId: registration?.hexId ?? '',
          categoryI: /category\s*i\b/i.test(`${record.name} ${record.model} ${record.notes}`),
          registration,
          discrepancy: '',
          checklist: emptyChecklist(),
        };
      });

    // A registration with no matching equipment still belongs on the inspection
    // form: it becomes an unidentified unit carrying its own registration data, so
    // the employee can verify the document and add the equipment without losing it.
    const linkedHexIds = new Set(units.map((unit) => fold(unit.hexId)).filter(Boolean));
    const linkedSerials = new Set(units.map((unit) => fold(unit.serial)).filter(Boolean));
    for (const registration of registrations) {
      if (linkedHexIds.has(fold(registration.hexId))) continue;
      if (registration.serial && linkedSerials.has(fold(registration.serial))) continue;
      units.push({
        equipmentId: '',
        serial: registration.serial,
        model: registration.model,
        manufacturer: registration.manufacturer,
        hexId: registration.hexId,
        categoryI: false,
        registration,
        discrepancy: '',
        checklist: emptyChecklist(),
      });
    }

    return units;
  } catch {
    // The library is a convenience for identity; its absence never blocks inspection.
    return [];
  }
}

function idMatch(left: string, right: string): boolean {
  const flat = (value: string) => (value || '').trim().toLowerCase().replace(/[\s-]+/g, '');
  const a = flat(left);
  const b = flat(right);
  return a.length > 0 && a === b;
}

function fold(value: string): string {
  return value.trim().toLowerCase().replace(/\s+/g, '');
}

/** Serializable checklist block stored in the work-order Notes field. */
function serializedChecklist(draft: EpirbInspectionDraft, stamp: string): string {
  const lines: string[] = [
    `EPIRB INSPECTION ${draft.vessel} ${draft.month}`,
    `Inspected: ${stamp}`,
    `Employee: ${draft.employee.trim()}`,
  ];
  draft.units.forEach((unit, index) => {
    const id = unit.equipmentId.trim() || 'unidentified';
    lines.push(`Unit ${index + 1} equipment: ${id}`);
    if (unit.serial.trim()) lines.push(`Unit ${index + 1} serial: ${unit.serial.trim()}`);
    if (unit.hexId.trim()) lines.push(`Unit ${index + 1} hex: ${unit.hexId.trim()}`);
    if (unit.discrepancy.trim()) lines.push(`Unit ${index + 1} discrepancy: ${unit.discrepancy.trim()}`);
    if (unit.model.trim()) lines.push(`Unit ${index + 1} model: ${unit.manufacturer.trim()} ${unit.model.trim()}`.trim());
    const registration = unit.registration;
    if (registration) {
      if (registration.documentRef.trim()) lines.push(`Unit ${index + 1} registration ref: ${registration.documentRef.trim()}`);
      if (registration.expirationDate.trim()) lines.push(`Unit ${index + 1} registration expiry: ${registration.expirationDate.trim()}`);
      if (registration.documentUrl.trim()) lines.push(`Unit ${index + 1} registration doc: ${registration.documentUrl.trim()}`);
      if (registration.version > 0) lines.push(`Unit ${index + 1} registration version: ${registration.version}`);
    }
    lines.push(`Unit ${index + 1} checklist:`);
    for (const item of CHECKLIST_ITEMS) {
      const verdict = unit.checklist[item.key];
      const glyph = verdict === 'pass' ? 'PASS' : verdict === 'fail' ? 'FAIL' : 'N/A';
      lines.push(`Unit ${index + 1} ${glyph} - ${item.label}`);
    }
  });
  if (draft.notes.trim()) lines.push(`Notes: ${draft.notes.trim()}`);
  return lines.join('\n');
}

/** A minimal registration skeleton for a parsed unit; real fields fill in as lines parse. */
function registrationFromParts(_documentRef: string): ComplianceRegistration {
  return {
    vessel: '',
    equipmentId: '',
    hexId: '',
    serial: '',
    manufacturer: '',
    model: '',
    registeredOwner: '',
    issuingAuthority: '',
    registrationDate: '',
    expirationDate: '',
    documentUrl: '',
    documentRef: '',
    version: 0,
    source: 'permit-tracker',
  };
}

function verdictFromGlyph(glyph: string): ChecklistVerdict {
  if (glyph === 'PASS') return 'pass';
  if (glyph === 'FAIL') return 'fail';
  return 'na';
}

/**
 * Parses a stored per-unit checklist block back out of the notes. Returns an empty unit
 * list and `hasChecklist=false` when no checklist lines are present, so the caller never
 * mistakes "not yet recorded" for "all passed".
 */
function parseUnits(notes: string): { units: EpirbUnit[]; hasChecklist: boolean } {
  const lines = notes.split('\n');
  const units: EpirbUnit[] = [];
  let current: EpirbUnit | null = null;
  let currentIndex = -1;
  let hasChecklist = false;
  for (const line of lines) {
    const unitMatch = line.match(/^Unit (\d+) equipment: (.*)$/);
    if (unitMatch) {
      const nextUnit: EpirbUnit = {
        equipmentId: unitMatch[2].trim(),
        serial: '',
        model: '',
        manufacturer: '',
        hexId: '',
        categoryI: false,
        registration: null,
        discrepancy: '',
        checklist: emptyChecklist(),
      };
      units.push(nextUnit);
      current = nextUnit;
      currentIndex = Number(unitMatch[1]) - 1;
      continue;
    }
    const serialMatch = line.match(/^Unit (\d+) serial: (.*)$/);
    if (serialMatch && current && Number(serialMatch[1]) - 1 === currentIndex) {
      current.serial = serialMatch[2].trim();
      continue;
    }
    const hexMatch = line.match(/^Unit (\d+) hex: (.*)$/);
    if (hexMatch && current && Number(hexMatch[1]) - 1 === currentIndex) {
      current.hexId = hexMatch[2].trim();
      continue;
    }
    const discrepancyMatch = line.match(/^Unit (\d+) discrepancy: (.*)$/);
    if (discrepancyMatch && current && Number(discrepancyMatch[1]) - 1 === currentIndex) {
      current.discrepancy = discrepancyMatch[2].trim();
      continue;
    }
    const refMatch = line.match(/^Unit (\d+) registration ref: (.*)$/);
    if (refMatch && current && Number(refMatch[1]) - 1 === currentIndex) {
      current.registration = { ...(current.registration ?? registrationFromParts('')), documentRef: refMatch[2].trim() };
      continue;
    }
    const expiryMatch = line.match(/^Unit (\d+) registration expiry: (.*)$/);
    if (expiryMatch && current && Number(expiryMatch[1]) - 1 === currentIndex) {
      current.registration = { ...(current.registration ?? registrationFromParts('')), expirationDate: expiryMatch[2].trim() };
      continue;
    }
    const docMatch = line.match(/^Unit (\d+) registration doc: (.*)$/);
    if (docMatch && current && Number(docMatch[1]) - 1 === currentIndex) {
      current.registration = { ...(current.registration ?? registrationFromParts('')), documentUrl: docMatch[2].trim() };
      continue;
    }
    const versionMatch = line.match(/^Unit (\d+) registration version: (\d+)$/);
    if (versionMatch && current && Number(versionMatch[1]) - 1 === currentIndex) {
      current.registration = { ...(current.registration ?? registrationFromParts('')), version: Number(versionMatch[2]) };
      continue;
    }
    if (line.startsWith('Serial:') && units.length === 0) {
      // Legacy single-unit record (serial only, pre-equipment-id).
      const nextUnit: EpirbUnit = {
        equipmentId: line.slice('Serial:'.length).trim(),
        serial: line.slice('Serial:'.length).trim(),
        model: '',
        manufacturer: '',
        hexId: '',
        categoryI: false,
        registration: null,
        discrepancy: '',
        checklist: emptyChecklist(),
      };
      units.push(nextUnit);
      current = nextUnit;
      currentIndex = 0;
      continue;
    }
    const checkMatch = line.match(/^Unit (\d+) (PASS|FAIL|N\/A) - (.*)$/);
    if (checkMatch && current && Number(checkMatch[1]) - 1 === currentIndex) {
      hasChecklist = true;
      const item = CHECKLIST_ITEMS.find((entry) => entry.label === checkMatch[3]);
      if (item) current.checklist[item.key] = verdictFromGlyph(checkMatch[2]);
      continue;
    }
    const legacyCheck = line.match(/^(PASS|FAIL) - (.*)$/);
    if (legacyCheck && current) {
      hasChecklist = true;
      const item = CHECKLIST_ITEMS.find((entry) => entry.label === legacyCheck[2]);
      if (item) current.checklist[item.key] = legacyCheck[1] === 'PASS' ? 'pass' : 'fail';
    }
  }
  return { units, hasChecklist };
}

function parseImportKey(node: GenesisNode): { vessel: string; equipmentId: string; month: string } | null {
  const key = readField(node, '@impky');
  if (!key.startsWith(IMPORT_KEY_PREFIX)) return null;
  const rest = key.slice(IMPORT_KEY_PREFIX.length);
  const parts = rest.split(':');
  // New form: <vessel>:<equipmentId>:<month>. Legacy form: <vessel>:<month>.
  if (parts.length >= 3) {
    const month = parts.pop() ?? '';
    const equipmentId = parts.slice(1).join(':');
    return { vessel: parts[0] ?? '', equipmentId, month };
  }
  if (parts.length === 2) {
    return { vessel: parts[0], equipmentId: '', month: parts[1] };
  }
  return null;
}

function rowToEpirbRecord(node: GenesisNode): EpirbRecord {
  const notes = readField(node, '@notes1');
  const status = readField(node, '@status').trim().toLowerCase();
  const lastWork = readField(node, '@lswrk').trim().toLowerCase();
  const { units, hasChecklist } = parseUnits(notes);
  const failed =
    (hasChecklist && units.some((unit) => !checklistPassed(unit))) ||
    lastWork.includes('epirb inspection failed') ||
    lastWork.includes('corrective action required');
  const parsed = parseImportKey(node) ?? { vessel: '', equipmentId: '', month: '' };
  return {
    rowId: node.id,
    vessel: parsed.vessel,
    equipmentId: parsed.equipmentId,
    month: parsed.month,
    units,
    dueIso: readField(node, '@due01').slice(0, 10),
    status: status === 'complete' || status === 'completed' ? 'complete' : failed ? 'failed' : 'scheduled',
    hasChecklist,
    batteryExpiration: '',
    hydrostaticExpiration: '',
    employee: readField(node, '@assigned'),
    lastServiced: readField(node, '@lsdte').slice(0, 10),
    notes,
  };
}

/**
 * Loads every EPIRB work-order row in the Fleet Maintenance project (read-only). Matches
 * rows whose Import Key begins `epirb:`, so historical free-text EPIRB rows and every
 * other maintenance row are left alone.
 */
export async function loadEpirbRecords(): Promise<EpirbRecord[]> {
  const nodes = await getNodes(WORKORDER_PROJECT_ID);
  return nodes
    .filter((node) => readField(node, '@impky').startsWith(IMPORT_KEY_PREFIX))
    .map(rowToEpirbRecord);
}

// ---------------------------------------------------------------------------
// Single-flight: the data layer has no server-side uniqueness on a custom
// Import Key, so two callers (a load() rollover and a form save, or two tabs)
// that both read "not present" and both create would double a row. This map
// makes concurrent calls within one tab resolve to the same row.
// ---------------------------------------------------------------------------
const inflight = new Map<string, Promise<string>>();

/**
 * Ensures one EPIRB requirement exists for (vessel, equipmentId, month). Idempotent and
 * single-flighted: concurrent calls for the same key resolve to the same row, so a
 * rollover re-run or a repeated save never creates a duplicate in this tab.
 */
export async function ensureEpirbRequirement(
  vessel: EpirbVessel,
  equipmentId: string,
  month: string,
): Promise<string> {
  const key = epirbImportKey(vessel, equipmentId, month);
  const pending = inflight.get(key);
  if (pending) return pending;

  const task = (async () => {
    const nodes = await getNodes(WORKORDER_PROJECT_ID);
    // Exact 3-part key first: the canonical identity for this vessel/equipment/month.
    const existing = nodes.find((node) => readField(node, '@impky') === key);
    if (existing) return existing.id;

    // Legacy reconciliation: a 2-part `epirb:<vessel>:<month>` row was the old
    // per-vessel schedule before equipment IDs were included. Reuse it (one row per
    // vessel per month) instead of opening a second, so a vessel without a registered
    // equipment ID never grows a duplicate alongside the old row. The caller migrates
    // the key on first save.
    const legacyKey = legacyVesselMonthKey(vessel, month);
    const legacy = nodes.find((node) => readField(node, '@impky') === legacyKey);
    if (legacy) return legacy.id;

    const dueIso = monthEndIso(month);
    const unitLabel = equipmentId.trim() ? ` (${equipmentId.trim()})` : '';

    await createNode(WORKORDER_PROJECT_ID, maintenanceWrite({
      '/text': epirbTitle(vessel, equipmentId, month),
      '/attributes/@boat1': vessel.toLowerCase(),
      '/attributes/@equip': EPIRB_SYSTEM,
      '/attributes/@item': EPIRB_TITLE,
      '/attributes/@status': 'scheduled',
      '/attributes/@prior': 'high',
      '/attributes/@due01': dueIso,
      '/attributes/@approved': 'approved',
      '/attributes/@impky': key,
      '/attributes/@created': new Date().toISOString(),
      // A calendar inspection: one perpetual monthly recurrence, no hour meter.
      '/attributes/@interval': EPIRB_RECURRENCE,
      '/attributes/@side1': 'na',
      '/attributes/@notes1': `EPIRB INSPECTION ${vessel}${unitLabel} ${month}\nDue: ${dueIso} (month end, Hawaii)\nRecurrence: ${EPIRB_RECURRENCE} - this is the next outstanding test\nEquipment: pending`,
    }) as Record<string, string>);

    notifyMaintenanceDataChanged();
    const after = await getNodes(WORKORDER_PROJECT_ID);
    const match = after.find((node) => readField(node, '@impky') === key);
    return match?.id ?? '';
  })().finally(() => {
    inflight.delete(key);
  });

  inflight.set(key, task);
  return task;
}

/**
 * One unit's schedule, derived from its own rows: the pending months still open, and the
 * latest month a test was completed for it.
 */
type UnitSchedule = {
  pending: string[];
  latestCompleted: string;
};

function scheduleOf(records: EpirbRecord[]): UnitSchedule {
  const pending = records.filter((record) => record.status !== 'complete' && record.month).map((record) => record.month).sort();
  const completed = records.filter((record) => record.status === 'complete' && record.month).map((record) => record.month).sort();
  return { pending, latestCompleted: completed.slice(-1)[0] ?? '' };
}

/**
 * The single month whose test is outstanding for one unit. The earliest still-open
 * month wins, because that is the one the crew must do first. With nothing open, the
 * month follows the latest completion (or the current month, never before the December
 * 2026 floor), so a December test already done rolls the schedule to January.
 */
function outstandingMonth(schedule: UnitSchedule, month: string): string {
  if (schedule.pending.length > 0) return schedule.pending[0];
  const anchor = schedule.latestCompleted || (monthOnOrAfterFloor(month) ? month : EPIRB_SCHEDULE_FLOOR);
  const next = addMonthsKey(anchor, 1);
  return next < EPIRB_SCHEDULE_FLOOR ? EPIRB_SCHEDULE_FLOOR : next;
}

/**
 * Brings the EPIRB schedule to its one-outstanding-test-per-unit shape. Runs on every
 * maintenance load, so it is also the repair path for any duplicate a refresh, a sync or
 * an app start could ever introduce:
 *
 *   1. Reads the EPIRB rows once.
 *   2. Deletes pending duplicates (same vessel, unit and month) and any pending row
 *      dated before the December 2026 floor, keeping the oldest of each. Completed rows
 *      are compliance history and are never touched.
 *   3. Opens the one outstanding test each registered unit should have, and nothing
 *      further - no next month's row sits behind it.
 *
 * Idempotent by construction: a second run finds the row it wrote and changes nothing.
 */
export async function rolloverEpirbSchedule(): Promise<{
  created: string[];
  skipped: string[];
  removed: string[];
}> {
  const month = currentMonthKey();
  const created: string[] = [];
  const skipped: string[] = [];
  const removed: string[] = [];

  const before = await getNodes(WORKORDER_PROJECT_ID);
  const epirbRows = before
    .filter((node) => readField(node, '@impky').startsWith(IMPORT_KEY_PREFIX))
    .map(rowToEpirbRecord);

  // One unit identity per vessel: the equipment id when the row carries one, otherwise
  // the unidentified unit. Completion is tracked per unit, because one vessel can carry
  // several beacons, each on its own monthly cycle.
  const unitOf = (record: EpirbRecord) => record.equipmentId.trim() || 'unidentified';
  const unitKey = (record: EpirbRecord) => `${record.vessel}|${unitOf(record)}`;

  const pendingByUnitMonth = new Map<string, EpirbRecord[]>();
  const doomed: EpirbRecord[] = [];
  for (const record of epirbRows) {
    if (record.status === 'complete') continue;
    if (!record.month || record.month < EPIRB_SCHEDULE_FLOOR) {
      doomed.push(record);
      continue;
    }
    const key = `${unitKey(record)}|${record.month}`;
    const bucket = pendingByUnitMonth.get(key) ?? [];
    bucket.push(record);
    pendingByUnitMonth.set(key, bucket);
  }
  for (const bucket of pendingByUnitMonth.values()) doomed.push(...bucket.slice(1));

  for (const record of doomed) {
    if (!record.rowId) continue;
    try {
      await deleteNode(WORKORDER_PROJECT_ID, record.rowId);
      removed.push(record.rowId);
    } catch {
      // A row that cannot be removed this run is retried on the next load.
    }
  }
  if (removed.length > 0) notifyMaintenanceDataChanged();

  // Work from the surviving rows so a deleted duplicate is never counted as pending.
  const removedIds = new Set(removed);
  const liveRows = epirbRows.filter((record) => !removedIds.has(record.rowId));

  const vessels = EPIRB_VESSELS as readonly EpirbVessel[];
  for (const vessel of vessels) {
    // Registered EPIRBs come from the equipment library. With none registered (or the
    // library unavailable) the vessel still carries one unidentified monthly
    // obligation rather than silently none.
    let units: EpirbUnit[] = await registeredEpirbs(vessel);
    if (units.length === 0) {
      units = [{ equipmentId: '', serial: '', model: '', manufacturer: '', hexId: '', categoryI: false, registration: null, discrepancy: '', checklist: emptyChecklist() }];
    }
    for (const unit of units) {
      const id = unit.equipmentId.trim() || unit.serial.trim() || 'unidentified';
      const unitRows = liveRows.filter((record) => record.vessel === vessel && unitOf(record) === id);
      const target = outstandingMonth(scheduleOf(unitRows), month);
      const key = epirbImportKey(vessel, id, target);
      if (unitRows.some((record) => record.month === target && record.status !== 'complete')) {
        skipped.push(key);
        continue;
      }
      const rowId = await ensureEpirbRequirement(vessel, id, target);
      if (rowId) created.push(key);
    }
  }

  return { created, skipped, removed };
}

/**
 * Records a completed or completed-with-deficiencies inspection on the row for
 * (vessel, equipmentId, month). Idempotent: repeated saves update the same row.
 *
 *   - Pass: the row becomes `complete`; checklist, history, identity and timestamps are
 *     written and the last-service date is stamped in Hawaii time.
 *   - Fail: the row records the checklist (the source of truth), stays Open (unresolved)
 *     at Critical priority with Last Service Work noting a failed inspection, which is
 *     the deficiency flag the existing screens surface. A corrective work order is
 *     raised separately (see raiseCorrectiveWorkOrder); the row stays failed until the
 *     unit is documented as corrected and reinspected.
 */
export async function recordEpirbInspection(
  draft: EpirbInspectionDraft,
): Promise<{ rowId: string; passed: boolean }> {
  // Save against the correct equipment: one row per unit per month. When a draft holds
  // multiple units, each is persisted on its own row so a second EPIRB never rides on
  // the first's verdict.
  const saved: string[] = [];
  let anyFailure = false;
  let firstRowId = '';

  for (const unit of draft.units) {
    const equipmentId = unit.equipmentId.trim() || unit.serial.trim() || 'unidentified';
    const key = epirbImportKey(draft.vessel, equipmentId, draft.month);
    const nodes = await getNodes(WORKORDER_PROJECT_ID);
    let node = nodes.find((candidate) => readField(candidate, '@impky') === key);
    if (!node) {
      const rowId = await ensureEpirbRequirement(draft.vessel, equipmentId, draft.month);
      const after = await getNodes(WORKORDER_PROJECT_ID);
      node = after.find((candidate) => readField(candidate, '@impky') === key);
      if (!node && rowId) {
        node = after.find((candidate) => candidate.id === rowId);
      }
    }
    if (!node) throw new Error('That EPIRB inspection could not be found. Reopen it and try again.');

    const passed = checklistPassed(unit);
    if (!passed) anyFailure = true;
    const stamp = epirbStamp(draft.date);
    // Persist only this unit's checklist/identity on its own row.
    const singleUnitDraft: EpirbInspectionDraft = { ...draft, units: [unit] };
    const checklistLine = serializedChecklist(singleUnitDraft, stamp);

    const existingHistory = readField(node, '@history');
    const historyLine = `${draft.date}: EPIRB ${draft.vessel} ${draft.month} - ${passed ? 'PASS' : 'FAIL'} | Inspected by: ${draft.employee.trim()} | Equipment: ${equipmentId} | Serial: ${unit.serial.trim()}`;

    const write: Record<string, string> = {
      '/attributes/@status': passed ? 'complete' : 'open',
      '/attributes/@prior': passed ? 'high' : 'critical',
      '/attributes/@notes1': checklistLine,
      '/attributes/@history': [existingHistory, historyLine].filter(Boolean).join('\n'),
      '/attributes/@lsdte': draft.date,
      '/attributes/@lswrk': passed ? 'EPIRB inspection passed' : 'EPIRB inspection failed - corrective action required',
      '/attributes/@assigned': draft.employee.trim(),
    };
    if (draft.photos.trim()) {
      const existingDocs = readField(node, '@docs01');
      write['/attributes/@docs01'] = [existingDocs, draft.photos.trim()].filter(Boolean).join('\n');
    }

    await updateNode(WORKORDER_PROJECT_ID, node.id, maintenanceWrite(write) as Record<string, string>);
    saved.push(node.id);
    if (!firstRowId) firstRowId = node.id;

    // A passed inspection on this unit's outstanding test hands the unit over to the next
    // month at once, so the row is retired as history and exactly one future test is
    // outstanding. A failed unit keeps its month open until the corrective action closes.
    if (passed && draft.month >= EPIRB_SCHEDULE_FLOOR) {
      try {
        const after = await getNodes(WORKORDER_PROJECT_ID);
        const unitRows = after
          .filter((candidate) => readField(candidate, '@impky').startsWith(IMPORT_KEY_PREFIX))
          .map(rowToEpirbRecord)
          .filter((record) => record.vessel === draft.vessel && (record.equipmentId.trim() || 'unidentified') === equipmentId);
        const openMonths = unitRows
          .filter((record) => record.status !== 'complete' && record.month)
          .map((record) => record.month)
          .sort();
        if (openMonths.length === 0 || openMonths[0] === draft.month) {
          const next = addMonthsKey(draft.month, 1);
          await ensureEpirbRequirement(draft.vessel, equipmentId, next);
        }
      } catch {
        // The inspection is already saved; the next load opens the follow-up month.
      }
    }
  }

  notifyMaintenanceDataChanged();
  return { rowId: firstRowId, passed: !anyFailure };
}

/**
 * Raises a corrective maintenance work order for a failed EPIRB inspection. Deduplicated
 * per (vessel, equipment, month) so repeated saves or concurrency never open a second
 * corrective order for the same unresolved deficiency.
 */
export async function raiseCorrectiveWorkOrder(
  vessel: EpirbVessel,
  month: string,
  equipmentId: string,
  detail: string,
  technician: string,
): Promise<string> {
  const id = equipmentId.trim() || 'unidentified';
  const key = `${CORRECTIVE_KEY_PREFIX}${vessel}:${id}:${month}`;
  const nodes = await getNodes(WORKORDER_PROJECT_ID);
  const existing = nodes.find((node) => readField(node, '@impky') === key);
  if (existing) return existing.id;

  await createNode(WORKORDER_PROJECT_ID, maintenanceWrite({
    '/text': `${vessel} - EPIRB corrective action (${id}, ${month})`,
    '/attributes/@boat1': vessel.toLowerCase(),
    '/attributes/@equip': EPIRB_SYSTEM,
    '/attributes/@item': 'EPIRB corrective action',
    '/attributes/@status': 'open',
    '/attributes/@prior': 'critical',
    '/attributes/@assigned': technician,
    '/attributes/@due01': monthEndIso(month),
    '/attributes/@notes1': `Corrective action required for failed EPIRB inspection (${vessel} ${id}, ${month}).\n${detail}`,
    '/attributes/@approved': 'approved',
    '/attributes/@impky': key,
    '/attributes/@created': new Date().toISOString(),
  }) as Record<string, string>);

  notifyMaintenanceDataChanged();
  const after = await getNodes(WORKORDER_PROJECT_ID);
  const match = after.find((node) => readField(node, '@impky') === key);
  return match?.id ?? '';
}
