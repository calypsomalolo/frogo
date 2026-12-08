// Read-only service history for one main engine, built on top of the existing matcher.
//
// No Fleet Maintenance record is ever changed here. This module only answers "which
// existing records belong to this engine", and every entry keeps the id of the work
// order it came from so the card can open the original record.
//
// Identity rules, in order:
//   1. The existing matcher in recurringMaintenance already resolved a record. Those stay
//      exactly where they are.
//   2. A record naming another piece of equipment, a generator, or a part of the engine
//      room rather than an engine is never claimed.
//   3. A record whose side field states a side belongs to that engine only, unless its
//      text contradicts it, which is never settled here and goes to review.
//   4. A record marked for both engines, or naming port and starboard in its text, is one
//      work order shown on both cards as shared.
//   5. A record with no side anywhere on it goes to review, never to a card.
//   6. A record that names a different vessel than this card is never claimed and never
//      listed for review: another boat's work order is not a Calypso engine question.
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { isCompleteStatus } from '@/lib/workOrderStatusUpdates';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export type ServiceHistorySide = 'Port' | 'Starboard';
/** `own`: this engine's own record. `shared`: one work order covering both engines. */
export type ServiceHistoryMatch = 'own' | 'shared';
export type EngineServiceEntry = {
  row: MaintenanceRow;
  date: string;
  match: ServiceHistoryMatch;
  /** Hours this engine was at when the work was done, when the record states them. */
  hours: string;
};
export type EquipmentServiceHistory = {
  completed: EngineServiceEntry[];
  open: EngineServiceEntry[];
  unassigned: MaintenanceRow[];
};

const fold = (value: string) => (value || '').trim().toLowerCase().replace(/\s+/g, ' ');

/** The boats this fleet runs, folded to one word so "Quick Silver" matches "Quicksilver". */
const FLEET_BOATS = ['calypso', 'malolo', 'quicksilver'] as const;

const vesselsInText = (text: string) =>
  Array.from(fold(text).matchAll(/\b(calypso|malolo|quick\s*silver)\b/g)).map((match) =>
    match[1].replace(/\s+/g, ''),
  );

/** Whether the text names a boat other than this card's, which rules the record out. */
function namesOtherVessel(text: string, boat: string): boolean {
  const wanted = fold(boat).replace(/\s+/g, '');
  if (!wanted) return false;
  const named = vesselsInText(text);
  return named.some((name) => (FLEET_BOATS as readonly string[]).includes(name) && name !== wanted);
}

const PORT_WORD = /\bport\b/;
const STARBOARD_WORD = /\b(starboard|stbd|strbrd|strbd)\b/;
const GENERATOR_WORD = /\b(generator|genset|gen set)\b/;
/** Systems a main engine's own work is filed under. */
const ENGINE_SYSTEM = /^(main engine|main engines|propulsion|engine|cooling|fuel system|exhaust|transmission)$/;
/** Words that name a genuine main engine component. A system label on its own is not enough:
 * "Cooling" also covers the engine room, and "Exhaust" also covers a hull outlet. */
const ENGINE_COMPONENT_WORD = new RegExp(
  '\\b(' +
    [
      'main',
      'mains',
      'mde',
      'engine block',
      'heat exchanger',
      'impeller',
      'impellers',
      'zinc',
      'zincs',
      'coolant',
      'thermostat',
      'aftercooler',
      'intercooler',
      'turbo',
      'turbocharger',
      'sea water pump',
      'raw water pump',
      'raw water filter',
      'fuel lift pump',
      'lift pump',
      'fuel filter',
      'fuel filters',
      'fuel line',
      'fuel lines',
      'injector',
      'injectors',
      'air cleaner',
      'air cleaners',
      'air filter',
      'air filters',
      'sea strainer',
      'strainer',
      'strainers',
      'wet exhaust',
      'exhaust hose',
      'exhaust riser',
      'engine mount',
      'engine mounts',
      'motor mount',
      'motor mounts',
      'transmission',
      'transmissions',
      'gear oil',
      'logic board',
    ].join('|') +
    ')\\b',
);

/** Hardware in the engine room that is not part of either engine. */
const NOT_ENGINE_WORD =
  /\b(engine room|room|rooms|fan|fans|ventilation|blowers?|handrail|handrails|handle|handles|ladder|ladders|light|lights|lighting|sign|signs|panel|panels|door|doors|floor|floors|bulkhead|bulkheads|cabinet|cabinets|gauge|gauges|label|labels|deck|hull|sounder|indicator)\b/;
/** Systems whose only engine work is on the engine itself, never on the boat around it. */
const ENGINE_ONLY_SYSTEM = /^(main engine|main engines|propulsion|engine|transmission)$/;

const rowText = (row: MaintenanceRow) => `${row.item || ''} ${row.title || ''}`.trim();
const ownEquipmentId = (row: MaintenanceRow) => (row.equipmentId || '').trim();

/** A side named in the record: the first sentence/inline label only, so an hour reading the
 * crew wrote later ("satellite drain, port side...") does not restate the engine's side. */
const claimedText = (text: string) => {
  const lower = fold(text);
  const head = lower.split(/\d/)[0] ?? '';
  const cut = head.split(/[,;(]|\s-\s/)[0] ?? '';
  return cut.trim() || lower;
};

const sidesInAll = (text: string) => {
  const lower = fold(text);
  const port = PORT_WORD.test(lower);
  const starboard = STARBOARD_WORD.test(lower);
  if (port && starboard) return 'both' as const;
  if (port) return 'Port' as const;
  if (starboard) return 'Starboard' as const;
  return null;
};

const sidesIn = (text: string) => {
  // A record that says both sides anywhere covered both engines, whatever reads follow.
  const anywhere = sidesInAll(text);
  if (anywhere === 'both') return anywhere;
  // Otherwise only the opening claim counts: "Starboard main engine ... port hours 12,550"
  // states one engine for the work and the two hour readings underneath it.
  return sidesInAll(claimedText(text));
};

/** The side the record's own side field states, for a blank, both or single side. */
function declaredSide(row: MaintenanceRow): ServiceHistorySide | 'both' | null {
  const raw = fold(row.side || '');
  if (raw === 'port') return 'Port';
  if (raw === 'starboard' || raw === 'stbd') return 'Starboard';
  if (raw === 'both') return 'both';
  return null;
}

/** Whether a record describes main engine work at all (not a generator, not room hardware). */
function isEngineRecord(row: MaintenanceRow): boolean {
  const system = fold(row.system);
  const text = fold(rowText(row));
  if (GENERATOR_WORD.test(text) || GENERATOR_WORD.test(system)) return false;
  if (!ENGINE_SYSTEM.test(system)) return false;
  const component = ENGINE_COMPONENT_WORD.test(text);
  if (!component) return false;
  if (NOT_ENGINE_WORD.test(text) && !ENGINE_ONLY_SYSTEM.test(system)) return false;
  return true;
}

/** Hours for one engine, read from the notes the crew wrote. A shared work order may state
 * each engine's reading separately, so only the reading written against this engine is used
 * there: the record's single hours figure cannot be split between two engines. */
function hoursFor(row: MaintenanceRow, side: ServiceHistorySide, shared: boolean): string {
  const notes = (row.notes || '').replace(/,/g, '');
  const label = side === 'Port' ? 'port|prt' : 'starboard|stbd|strbrd|strbd';
  const stated = notes.match(
    new RegExp(`(?:${label})\\s*(?:hours|hrs|engine hours)?[^0-9]{0,12}(\\d{3,7})`, 'i'),
  );
  if (stated) return stated[1];
  if (shared) return '';
  const recorded = (row.hours || row.lastServiceHours || '').trim();
  return /^\d+(\.\d+)?$/.test(recorded) ? recorded : '';
}

const DATE_ANYWHERE = /\b(\d{4}-\d{2}-\d{2})\b/;

/** The day the work was completed. A due date is never used as a completion date. */
function completedDate(row: MaintenanceRow): string {
  const stored = (row.lastServiced || '').slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}$/.test(stored)) return stored;
  const logged = (row.history || '').match(DATE_ANYWHERE)?.[1] ?? '';
  if (logged) return logged;
  return rowText(row).match(DATE_ANYWHERE)?.[1] ?? '';
}

type Decision =
  | { assigned: ServiceHistoryMatch }
  | { review: true }
  /** Clearly not this card's engine: another side, another id, another boat, not an engine. */
  | null;

/** Decides which engine, if any, an existing work order belongs to. */
function decide(row: MaintenanceRow, side: ServiceHistorySide, equipmentId: string, boat: string): Decision {
  if (namesOtherVessel(rowText(row), boat)) return null;
  // A generator, an engine-room fixture or another system is not either main engine.
  if (!isEngineRecord(row)) return null;

  const rowId = ownEquipmentId(row);
  if (rowId) return rowId === equipmentId ? { assigned: 'own' } : null;

  const declared = declaredSide(row);
  const named = sidesIn(rowText(row));

  // The side field says both engines while the text opens up one engine: the two sources
  // disagree about which engine was opened, so a person settles it and it goes to review.
  if (declared === 'both' && named && named !== 'both') return { review: true };
  if (declared === 'both') return { assigned: 'shared' };

  if (declared === 'Port' || declared === 'Starboard') {
    if (named && named !== 'both' && named !== declared) return { review: true };
    return declared === side ? { assigned: 'own' } : null;
  }

  if (named === 'both') return { assigned: 'shared' };
  if (named) return named === side ? { assigned: 'own' } : null;

  // An engine record with no side stated anywhere: a person has to say which engine it was.
  return { review: true };
}

export async function loadEngineServiceHistory(
  boat: string,
  side: ServiceHistorySide,
  equipmentId: string,
  alreadyResolved: MaintenanceRow[],
): Promise<EquipmentServiceHistory> {
  const all = await loadWorkOrders();
  const wanted = fold(boat);
  const vesselRows = wanted ? all.filter((row) => fold(row.boat) === wanted) : [];
  const resolvedIds = new Set(alreadyResolved.map((row) => row.id));

  const own: MaintenanceRow[] = [];
  const shared: MaintenanceRow[] = [];
  /** Records no engine side can be settled from. Listed once, on the Port card, because a
   * record with no side is not evidence for either engine. */
  const reviewCandidates: MaintenanceRow[] = [];

  for (const row of vesselRows) {
    if (resolvedIds.has(row.id)) continue;
    // A record carrying an equipment id is claimed by the card that id names, so it never
    // appears anywhere else.
    if (ownEquipmentId(row)) continue;
    const decision = decide(row, side, equipmentId, boat);
    if (decision === null) continue;
    if ('review' in decision) {
      if (side === 'Port') reviewCandidates.push(row);
      continue;
    }
    if (decision.assigned === 'shared') shared.push(row);
    else own.push(row);
  }

  const entry = (row: MaintenanceRow, match: ServiceHistoryMatch): EngineServiceEntry => {
    // An id-less record that reaches both cards is shared by meaning even when it did not
    // name a side; a record with this card's id is this engine's own.
    const resolved: ServiceHistoryMatch = match === 'own' && !ownEquipmentId(row) ? 'shared' : match;
    return {
      row,
      date: completedDate(row),
      match: resolved,
      hours: hoursFor(row, side, resolved === 'shared'),
    };
  };

  // One entry per work order, even if a record could be reached twice.
  const seen = new Set<string>();
  const combined: EngineServiceEntry[] = [];
  for (const [rows, match] of [
    [alreadyResolved, 'own'],
    [own, 'own'],
    [shared, 'shared'],
  ] as const) {
    for (const row of rows) {
      if (seen.has(row.id)) continue;
      seen.add(row.id);
      combined.push(entry(row, match));
    }
  }

  const unassigned: MaintenanceRow[] = [];
  const addReview = (row: MaintenanceRow) => {
    if (seen.has(row.id)) return;
    if (unassigned.some((item) => item.id === row.id)) return;
    unassigned.push(row);
  };
  for (const row of reviewCandidates) addReview(row);

  const completed = combined
    .filter((item) => isCompleteStatus(item.row.status) && /^\d{4}-\d{2}-\d{2}$/.test(item.date))
    .sort((left, right) => right.date.localeCompare(left.date) || left.row.id.localeCompare(right.row.id));

  // Completed work with no service date on the record stays visible as a review item
  // rather than being dropped or given a guessed date.
  for (const item of combined) {
    if (!isCompleteStatus(item.row.status)) continue;
    if (/^\d{4}-\d{2}-\d{2}$/.test(item.date)) continue;
    addReview(item.row);
  }

  const open = combined
    .filter((item) => !isCompleteStatus(item.row.status))
    .sort(
      (left, right) =>
        (left.row.due || '9999-12-31').slice(0, 10).localeCompare((right.row.due || '9999-12-31').slice(0, 10)) ||
        (left.row.item || left.row.title).localeCompare(right.row.item || right.row.title),
    );

  unassigned.sort(
    (left, right) =>
      completedDate(right).localeCompare(completedDate(left)) ||
      (left.item || left.title).localeCompare(right.item || right.title),
  );

  return { completed, open, unassigned };
}

/** Work performed, hours and person for one record, as the record itself states them. */
export function describeService(row: MaintenanceRow): { work: string; hours: string; person: string } {
  return {
    work: row.lastServiceWork || row.item || row.title,
    hours: (row.lastServiceHours || row.hours || '').trim(),
    person: (row.person || '').trim(),
  };
}

const isPhoto = (url: string) =>
  /^data:image\//i.test(url) || /\.(jpe?g|png|gif|webp|heic|heif)(\?|#|$)/i.test(url);

export const recordAttachments = (row: MaintenanceRow): { url: string; photo: boolean }[] =>
  (row.documents || '')
    .split(/[\n,]/)
    .map((value) => value.trim())
    .filter((value) => /^https?:\/\//i.test(value) || /^data:image\//i.test(value))
    .map((url) => ({ url, photo: isPhoto(url) }));
