/*
 * The trips inside one Captain's Daily Log, and which of them the incident
 * happened on.
 *
 * A log holds a separate captain and crew for every trip that vessel ran that
 * day - AM Snorkel and Dinner Cruise on Calypso and Quicksilver, AM Snorkel, PM
 * Snorkel and Sunset Cocktail Cruise on Malolo. The CG-2692 must never pick one
 * of those captains by chance: when the incident time does not land inside
 * exactly one trip, the match comes back ambiguous and the crew is asked which
 * trip it was.
 */

export interface LogTrip {
  key: string;
  label: string;
  captain: string;
  firstMate: string;
  secondMate: string;
  crew: string;
  pax: string;
  destination: string;
  depart: string;
  ret: string;
  wind: string;
  visibility: string;
}

function text(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

function firstText(...values: string[]): string {
  for (const v of values) {
    if ((v || '').trim()) return v.trim();
  }
  return '';
}

/** Minutes since midnight for "7:00 AM", "07:00", "0700" or "7:00". */
export function tripClockMinutes(value: string): number | null {
  const raw = (value || '').trim();
  if (!raw) return null;
  const match = raw.match(/^(\d{1,2})[:.]?(\d{2})?\s*(AM|PM|am|pm)?/);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = match[2] ? parseInt(match[2], 10) : 0;
  if (Number.isNaN(hour) || Number.isNaN(minute) || minute > 59) return null;
  const marker = (match[3] || '').toUpperCase();
  if (marker === 'PM' && hour < 12) hour += 12;
  if (marker === 'AM' && hour === 12) hour = 0;
  /* A 4-digit clock with no marker is already 24-hour. Anything after 12 with no
     marker is read as it stands; an afternoon trip typed as "1:30" is handled by
     the window check below, which is why a trip with no clear window is never
     chosen silently. */
  if (hour > 23) return null;
  return hour * 60 + minute;
}

/** Every trip this log actually recorded, in the order they run. */
export function logTrips(data: Record<string, unknown>): LogTrip[] {
  const trips: LogTrip[] = [];

  const am: LogTrip = {
    key: 'am',
    label: 'AM Snorkel',
    captain: text(data, 'captain'),
    firstMate: text(data, 'firstMate'),
    secondMate: text(data, 'secondMate'),
    crew: text(data, 'crew'),
    pax: text(data, 'pax'),
    destination: firstText(text(data, 's1dest'), text(data, 's2dest')),
    depart: firstText(text(data, 't1depart'), text(data, 's1timeIn')),
    ret: firstText(text(data, 't1return'), text(data, 's2timeOut'), text(data, 's1timeOut')),
    wind: firstText(text(data, 's1wind'), text(data, 's2wind'), text(data, 'wind')),
    visibility: firstText(text(data, 's1vis'), text(data, 's2vis')),
  };
  if (am.captain || am.crew || am.pax || am.destination || am.depart) trips.push(am);

  const pm: LogTrip = {
    key: 'pm',
    label: 'PM Snorkel',
    captain: text(data, 'pmCaptain'),
    firstMate: text(data, 'pmFirstMate'),
    secondMate: text(data, 'pmSecondMate'),
    crew: text(data, 'pmCrew'),
    pax: text(data, 'pmPax'),
    destination: firstText(text(data, 'pmDest'), text(data, 'pm2Dest')),
    depart: firstText(text(data, 'pmTimeIn'), text(data, 't2depart')),
    ret: firstText(text(data, 'pmTimeOut'), text(data, 'pm2TimeOut'), text(data, 't2return')),
    wind: firstText(text(data, 'pmWind'), text(data, 'pm2Wind'), text(data, 'wind')),
    visibility: firstText(text(data, 'pmVis'), text(data, 'pm2Vis')),
  };
  if (pm.captain || pm.crew || pm.pax || pm.destination) trips.push(pm);

  const dinner: LogTrip = {
    key: 'dinner',
    label: 'Dinner Cruise',
    captain: text(data, 'dcCaptain'),
    firstMate: '',
    secondMate: '',
    crew: text(data, 'dcCrew'),
    pax: text(data, 'dcPax'),
    destination: '',
    depart: text(data, 't2depart'),
    ret: text(data, 't2return'),
    wind: text(data, 'wind'),
    visibility: '',
  };
  if (dinner.captain || dinner.crew || dinner.pax) trips.push(dinner);

  const sunset: LogTrip = {
    key: 'sunset',
    label: 'Sunset Cocktail Cruise',
    captain: text(data, 'ssCaptain'),
    firstMate: '',
    secondMate: '',
    crew: text(data, 'ssCrew'),
    pax: text(data, 'ssPax'),
    destination: text(data, 'ssDest'),
    depart: firstText(text(data, 'ssTimeIn'), text(data, 't3depart')),
    ret: firstText(text(data, 'ssTimeOut'), text(data, 't3return')),
    wind: text(data, 'wind'),
    visibility: '',
  };
  if (sunset.captain || sunset.crew || sunset.pax || sunset.destination) trips.push(sunset);

  return trips;
}

export interface LogTripMatch {
  trip: LogTrip | null;
  /** True when Frogo cannot tell which trip it was, so the crew must choose. */
  ambiguous: boolean;
  /** Plain-language explanation, shown next to the trip picker. */
  reason: string;
}

/** The window a trip covers, in minutes since midnight, or null when it has no clock times. */
function tripWindow(trip: LogTrip): { start: number; end: number } | null {
  const start = tripClockMinutes(trip.depart);
  const end = tripClockMinutes(trip.ret);
  if (start == null || end == null) return null;
  return end >= start ? { start, end } : { start, end: end + 24 * 60 };
}

function timeLabel(trip: LogTrip): string {
  return trip.depart && trip.ret ? `${trip.depart} - ${trip.ret}` : trip.depart || trip.ret || '';
}

export function tripDescription(trip: LogTrip): string {
  const window = timeLabel(trip);
  return [
    trip.captain ? `Captain ${trip.captain}` : 'No captain recorded',
    window,
    trip.pax ? `${trip.pax} passengers` : '',
    trip.destination,
  ].filter(Boolean).join(' · ');
}

/**
 * Which trip the incident happened on. A trip the crew picked always wins. With
 * one trip on the log there is nothing to choose. Otherwise the incident time
 * has to land inside exactly one trip window, or the answer is ambiguous and no
 * captain is filled in.
 */
export function matchTrip(trips: LogTrip[], incidentTime24: string, chosenKey?: string): LogTripMatch {
  if (trips.length === 0) return { trip: null, ambiguous: false, reason: '' };

  const chosen = (chosenKey || '').trim();
  if (chosen) {
    const picked = trips.find((t) => t.key === chosen);
    if (picked) return { trip: picked, ambiguous: false, reason: `${picked.label} was picked for this incident.` };
  }

  if (trips.length === 1) {
    return { trip: trips[0], ambiguous: false, reason: `${trips[0].label} is the only trip on this log.` };
  }

  const target = tripClockMinutes(incidentTime24);
  if (target == null) {
    return {
      trip: null,
      ambiguous: true,
      reason: `This log has ${trips.length} trips and the incident report has no time, so the trip cannot be identified. Pick the trip the incident happened on.`,
    };
  }

  const covering = trips.filter((trip) => {
    const window = tripWindow(trip);
    if (!window) return false;
    const minutes = target < window.start ? target + 24 * 60 : target;
    return minutes >= window.start && minutes <= window.end;
  });

  if (covering.length === 1) {
    return { trip: covering[0], ambiguous: false, reason: `${covering[0].label} covers ${incidentTime24}${timeLabel(covering[0]) ? ` (${timeLabel(covering[0])})` : ''}.` };
  }
  if (covering.length > 1) {
    return {
      trip: null,
      ambiguous: true,
      reason: `${covering.length} trips on this log cover ${incidentTime24}, so the trip cannot be identified. Pick the trip the incident happened on.`,
    };
  }
  return {
    trip: null,
    ambiguous: true,
    reason: `No trip on this log covers ${incidentTime24}, so the trip cannot be identified. Pick the trip the incident happened on.`,
  };
}
