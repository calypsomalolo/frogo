/**
 * Calypso Dinner Cruise Captain's Log: the pieces of information the captain
 * must confirm before the log can be finalized, plus the Hawaii-time clock that
 * decides when the mandatory entry popup turns on.
 *
 * PAX and musician are the captain's own entries. A musician typed into the
 * field, or a tap on "No Musician", records the confirmation on the log itself
 * (`dcMusicianConfirmed`), so it travels with the saved record and a musician
 * suggested by the Homebase schedule never counts on its own. Captain and crew
 * stay Homebase-populated.
 *
 * Dinner Cruise scope is strict: the log's own trip rows say which trips ran
 * that day, so the Calypso / Quicksilver dinner row only counts when the day is
 * a dinner day (Homebase dinner shift, or the snack / sunset row is empty).
 */

import type { Shift } from '@/stores/calendarStore';

export type RequirementState = 'missing' | 'complete';

export type DinnerRequirement = {
  key: 'pax' | 'musician' | 'captainCrew';
  label: string;
  state: RequirementState;
  /** One short line the banner shows for a missing item. */
  note: string;
  elementId: string;
};

const NO_MUSICIAN = 'no musician';
const CONFIRMED = 'yes';

export function isNoMusician(value: unknown): boolean {
  return String(value ?? '').trim().toLowerCase() === NO_MUSICIAN;
}

function text(value: unknown): string {
  return String(value ?? '').trim();
}

/**
 * Passenger count: whole numbers of zero or greater. Anything else counts as
 * missing, so the captain has to give the count for tonight (a dinner cruise
 * with no passengers is a legitimate 0, and nothing is ever assumed for them).
 */
export function parsePax(value: unknown): number | null {
  const raw = text(value);
  if (raw === '') return null;
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

export type DinnerCruiseOptions = {
  /** The musician the Homebase schedule suggests for this date. */
  scheduleMusician?: string;
  /** Set when the captain has typed a name or tapped No Musician in this session. */
  musicianConfirmed?: boolean;
};

/** Whether this saved log already carries the captain's own musician entry. */
export function isMusicianConfirmed(log: Record<string, unknown>): boolean {
  const flag = log.dcMusicianConfirmed;
  return flag === true || String(flag ?? '').trim().toLowerCase() === CONFIRMED;
}

export function dinnerCruiseRequirements(
  log: Record<string, unknown>,
  options: DinnerCruiseOptions = {},
): DinnerRequirement[] {
  const paxValue = text(log.dcPax);
  const paxNumber = parsePax(paxValue);
  const paxFilled = paxNumber !== null;

  const musician = text(log.dcMusician);
  const confirmed = options.musicianConfirmed === true || isMusicianConfirmed(log);
  /*
   * A name in the field is the captain's own entry: a typed name always counts,
   * the scheduled name counts once it is confirmed, and "No Musician" counts.
   */
  const musicianFilled = musician !== '' && (confirmed || isNoMusician(musician));
  const musicianNote = musicianFilled
    ? isNoMusician(musician)
      ? 'No musician tonight.'
      : musician
    : musician === ''
      ? 'Enter the musician’s name, or choose No Musician.'
      : `${musician} came from the schedule. Confirm it, or choose No Musician.`;

  const captainName = text(log.dcCaptain) || text(log.captain);
  const crewName = text(log.dcCrew);

  let crewState: RequirementState = 'complete';
  let crewNote = `Captain ${captainName} · Crew ${crewName}`;
  if (!captainName && !crewName) {
    crewState = 'missing';
    crewNote = 'Homebase did not fill the dinner cruise captain or crew. Enter them in the Dinner Cruise row.';
  } else if (!captainName) {
    crewState = 'missing';
    crewNote = 'Homebase did not fill the dinner cruise captain. Enter it in the Dinner Cruise row.';
  } else if (!crewName) {
    crewState = 'missing';
    crewNote = 'Homebase did not fill the dinner cruise crew. Enter it in the Dinner Cruise row.';
  }

  return [
    {
      key: 'pax',
      label: 'PAX / Passenger Count',
      state: paxFilled ? 'complete' : 'missing',
      note: paxFilled
        ? `${paxNumber} passengers`
        : paxValue === ''
          ? 'Enter tonight’s passenger count.'
          : 'Passenger count must be a whole number, 0 or more.',
      elementId: 'field-dcPax',
    },
    {
      key: 'musician',
      label: 'Musician Name',
      state: musicianFilled ? 'complete' : 'missing',
      note: musicianNote,
      elementId: 'field-dcMusician',
    },
    {
      key: 'captainCrew',
      label: 'Captain and Crew',
      state: crewState,
      note: crewNote,
      elementId: !captainName ? 'field-dcCaptain' : 'field-dcCrew',
    },
  ];
}

/** Everything that still has to be dealt with before the log is finalized. */
export function dinnerCruiseBlocking(requirements: DinnerRequirement[]): DinnerRequirement[] {
  return requirements.filter((item) => item.state !== 'complete');
}

/** True when a Homebase shift for that day is a Calypso dinner cruise (DC) shift. */
export function hasDinnerCruiseShift(shifts: Shift[], logDate: string): boolean {
  const day = logDate.slice(0, 10);
  return (shifts || []).some((shift) => {
    if (!/calypso/i.test(shift.vessel || '')) return false;
    if ((shift.date || '').slice(0, 10) !== day) return false;
    const role = (shift.role || '').toLowerCase().trim().replace(/\s+/g, ' ');
    const stripped = role.replace(/[^a-z0-9\s]/g, '');
    const dept = (shift.department || '').toLowerCase().trim();
    return /\bdc\b/i.test(role) || /\bdc\b/i.test(stripped)
      || role.includes('dinner') || dept.includes('dinner');
  });
}

/**
 * Whether this Calypso log is the Dinner Cruise log.
 *
 * The scope is the log's own page, not an inference: a Calypso page carries the dinner cruise
 * row when it has the Aloha/Sunset destination row, and no Aloha Snorkel destination row. So this
 * is true exactly when Homebase has a Dinner Cruise shift for the day OR the log has the dinner
 * row, and false the moment the page shows an Aloha Snorkel row (that page belongs to another
 * trip). Every other vessel returns false. Nothing about completion, exports, or blank pages can
 * move a page into scope.
 */
export function isDinnerCruiseLog(
  boatId: string,
  shifts: Shift[],
  logDate: string,
  log: Record<string, unknown>,
): boolean {
  if (boatId !== 'calypso') return false;
  /* A filled Aloha Snorkel destination row is another trip's page, whatever Homebase says. */
  if (text(log.s1dest) !== '' || text(log.s2dest) !== '') return false;
  if (hasDinnerCruiseShift(shifts, logDate)) return true;
  return text(log.dcAloha) !== '';
}

/* ── Hawaii clock ── */

const HST_ZONE = 'Pacific/Honolulu';
export const DINNER_CRUISE_ACTIVATION_HOUR = 17;

type HstClock = { year: number; month: number; day: number; hour: number; minute: number };

function hstClock(date: Date): HstClock {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: HST_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return {
    year: read('year'),
    month: read('month'),
    day: read('day'),
    /* Intl renders midnight as 24 in some engines. */
    hour: read('hour') % 24,
    minute: read('minute'),
  };
}

/** Whether the chosen calendar day is the current (or a later) day in Hawaii. */
export function isHstDayOrLater(date: Date, logDate: string): boolean {
  const day = logDate.slice(0, 10);
  if (!day) return false;
  const clock = hstClock(date);
  const todayHst = `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`;
  return day >= todayHst;
}

/** Whether it is at or after 5:00 PM in Hawaii right now. */
export function isDinnerCruiseWindowOpen(date: Date = new Date()): boolean {
  return hstClock(date).hour >= DINNER_CRUISE_ACTIVATION_HOUR;
}

/** Milliseconds until 5:00 AM / 5:00 PM Hawaii, whichever comes first (never under a second). */
export function msUntilNextHstBoundary(date: Date = new Date()): number {
  const clock = hstClock(date);
  const nowMinutes = clock.hour * 60 + clock.minute;
  const next = nowMinutes < 5 * 60 ? 5 * 60 : nowMinutes < 17 * 60 ? 17 * 60 : 29 * 60;
  return Math.max(1000, (next - nowMinutes) * 60_000);
}

/** "Nov 13, 2026 at 5:12 PM HST" - the Hawaii-time stamp kept with a saved entry. */
export function formatHstStamp(iso: string | Date): string {
  const date = typeof iso === 'string' ? new Date(iso) : iso;
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: HST_ZONE,
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  }).format(date) + ' HST';
}

/** The Hawaii calendar day of a moment, as YYYY-MM-DD. */
export function hstToday(date: Date = new Date()): string {
  const clock = hstClock(date);
  return `${clock.year}-${String(clock.month).padStart(2, '0')}-${String(clock.day).padStart(2, '0')}`;
}
