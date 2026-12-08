import { BOATS } from '@/stores/logbookStore';
import { loadCaptainLog } from './logLibraryCloud';
import { TRIP_LABELS, type ManifestCheckIn } from './manifestCheckins';

export type OperatingDetail = [string, string];
export interface ManifestCaptainLog {
  available: boolean;
  tripAvailable: boolean;
  message: string;
  captain: string;
  provenance: OperatingDetail[];
  operations: OperatingDetail[];
  weather: OperatingDetail[];
  destinations: Array<{ details: OperatingDetail[] }>;
}
function text(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  return typeof value === 'string' ? value.trim() : typeof value === 'number' ? String(value) : '';
}
function directionSpeed(value: string, calm: string): { direction: string; speed: string } {
  if (!value) return { direction: '', speed: '' };
  if (value === calm) return { direction: calm, speed: '' };
  const match = /^(N|NE|E|SE|S|SW|W|NW)(?:\s+(.*))?$/.exec(value);
  return match ? { direction: match[1], speed: match[2] || '' } : { direction: '', speed: value };
}
function conditions(wind: string, visibility: string, current: string): OperatingDetail[] {
  const w = directionSpeed(wind, 'Calm');
  const c = directionSpeed(current, 'None');
  return [['Wind conditions (as recorded)', wind], ['Wind direction', w.direction], ['Wind speed (as recorded)', w.speed], ['Visibility (as recorded)', visibility], ['Current conditions (as recorded)', current], ['Current direction', c.direction], ['Current speed (as recorded)', c.speed]].filter(([, value]) => Boolean(value)) as OperatingDetail[];
}
export function unavailableCaptainLog(message: string): ManifestCaptainLog {
  return { available: false, tripAvailable: false, message, captain: '', provenance: [], operations: [], weather: [], destinations: [] };
}

async function readLogForReport(vessel: string, date: string) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      loadCaptainLog(vessel, date),
      new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('Captain log read timed out')), 15000); }),
    ]);
  } finally { if (timer !== undefined) clearTimeout(timer); }
}

/** Reads only the cloud source of truth; never substitutes another trip or an offline copy. */
export async function loadManifestCaptainLog(checkIn: Pick<ManifestCheckIn, 'boatId' | 'tripDate' | 'tripKey'>): Promise<ManifestCaptainLog> {
  const boat = BOATS.find((entry) => entry.id === checkIn.boatId);
  if (!boat) return unavailableCaptainLog('Captain\'s Log information unavailable: the operating vessel could not be matched.');
  const date = checkIn.tripDate.slice(0, 10);
  try {
    const saved = await readLogForReport(boat.name, date);
    if (!saved?.meta) return unavailableCaptainLog('Captain\'s Log information unavailable: no saved log was found for this vessel and operating date.');
    const parsed: unknown = JSON.parse(saved.completeFormData || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return unavailableCaptainLog('Captain\'s Log information unavailable: the saved operational data could not be read.');
    const data = parsed as Record<string, unknown>;
    const get = (key: string) => text(data, key);
    const trip = TRIP_LABELS[checkIn.tripKey];
    const mappings: Partial<Record<ManifestCheckIn['tripKey'], { captain: string; crew: string[]; pax: string; out: string; in: string; stops: string[][] }>> = {
      am_snorkel: { captain: 'captain', crew: ['firstMate', 'secondMate', 'crew'], pax: 'pax', out: 't1depart', in: 't1return', stops: [['s1dest', 's1mooring', 's1timeIn', 's1timeOut', 's1wind', 's1vis', 's1current'], ['s2dest', 's2mooring', 's2timeIn', 's2timeOut', 's2wind', 's2vis', 's2current']] },
      pm_snorkel: { captain: 'pmCaptain', crew: ['pmFirstMate', 'pmSecondMate', 'pmCrew'], pax: 'pmPax', out: 't2depart', in: 't2return', stops: [['pmDest', 'pmMooring', 'pmTimeIn', 'pmTimeOut', 'pmWind', 'pmVis', 'pmCurrent'], ['pm2Dest', 'pm2Mooring', 'pm2TimeIn', 'pm2TimeOut', 'pm2Wind', 'pm2Vis', 'pm2Current']] },
      dinner_cruise: { captain: 'dcCaptain', crew: ['dcCrew', 'dcMusician'], pax: 'dcPax', out: 't2depart', in: 't2return', stops: [] },
      sunset_cocktail: { captain: 'ssCaptain', crew: ['ssCrew', 'ssMusician'], pax: 'ssPax', out: 't3depart', in: 't3return', stops: [['ssDest', '', 'ssTimeIn', 'ssTimeOut', '', '', '']] },
    };
    const mapping = mappings[checkIn.tripKey];
    // Trip 2 is PM snorkel on Malolo and dinner on Calypso/Quicksilver.
    const harborSlotMatches = checkIn.tripKey === 'am_snorkel' || (checkIn.boatId === 'malolo' && ['pm_snorkel', 'sunset_cocktail'].includes(checkIn.tripKey)) || (checkIn.boatId !== 'malolo' && checkIn.tripKey === 'dinner_cruise');
    const tripKeys = mapping ? [mapping.captain, mapping.pax, ...mapping.crew, ...mapping.stops.flat(), ...(harborSlotMatches ? [mapping.out, mapping.in] : [])] : [];
    const tripAvailable = Boolean(mapping && tripKeys.some((key) => key && get(key)));
    const captain = tripAvailable && mapping ? get(mapping.captain) : '';
    const operations: OperatingDetail[] = [['Vessel', boat.name], ['Date', date], ['Trip', trip]];
    if (tripAvailable && mapping) {
      operations.push(['Captain', captain || 'Not recorded'], ['Passenger count / PAX (Captain\'s Log)', get(mapping.pax) || 'Not recorded'], ['Time out / depart harbor', harborSlotMatches ? get(mapping.out) || 'Not recorded' : 'Unavailable for this trip'], ['Time in / return harbor', harborSlotMatches ? get(mapping.in) || 'Not recorded' : 'Unavailable for this trip']);
      const crewLabels: Record<string, string> = { firstMate: 'First mate', secondMate: 'Second mate', pmFirstMate: 'First mate', pmSecondMate: 'Second mate', dcMusician: 'Musician', ssMusician: 'Musician' };
      mapping.crew.forEach((key) => { if (get(key)) operations.push([crewLabels[key] || 'Crew', get(key)]); });
    }
    const destinations: ManifestCaptainLog['destinations'] = [];
    const weather: OperatingDetail[] = [];
    if (tripAvailable && mapping) mapping.stops.forEach((keys) => {
      const [name, mooring, arrival, departure, wind, visibility, current] = keys.map(get);
      // Empty/unused stops stay absent, including the second stop on one-destination trips.
      if (!name && !arrival && !departure) return;
      const recorded = conditions(wind, visibility, current);
      destinations.push({ details: [['Destination name', name || 'Not recorded'], ['Mooring / location', mooring || 'Not recorded'], ['Arrival / start time', arrival || 'Not recorded'], ['Departure / finish time', departure || 'Not recorded'], ...recorded] });
      recorded.forEach(([label, value]) => weather.push([`Destination ${destinations.length}${name ? ` (${name})` : ''}: ${label}`, value]));
    });
    [['weather', 'Day-level weather'], ['seaState', 'Day-level sea conditions'], ['wind', 'Day-level wind (as recorded)']].forEach(([key, label]) => { if (get(key)) weather.push([label, get(key)]); });
    if (get('wind')) conditions(get('wind'), '', '').filter(([label]) => label !== 'Wind conditions (as recorded)').forEach(([label, value]) => weather.push([`Day-level ${label.toLowerCase()}`, value]));
    [['notes', 'Day-level log notes'], ['opsNotes', 'Day-level operating notes']].forEach(([key, label]) => { if (get(key)) operations.push([label, get(key)]); });
    const hasData = tripAvailable || weather.length !== 0 || Boolean(get('notes') || get('opsNotes'));
    if (!hasData) return unavailableCaptainLog('Captain\'s Log information unavailable: a log exists for this vessel and date, but no applicable operational or day-level conditions were recorded.');
    return {
      available: true, tripAvailable, captain, operations, weather, destinations,
      message: tripAvailable ? 'Matched by operating vessel, operating date, and trip. Blank fields were not inferred.' : `Trip-specific Captain's Log information unavailable for ${trip}. Only explicitly day-level information is included; no other trip's captain, PAX, times, or destinations were substituted.`,
      provenance: [['Source', 'Captain\'s Daily Log (read-only snapshot)'], ['Source vessel', saved.meta.vessel], ['Source operating date', saved.meta.logDate.slice(0, 10)], ['Source record', saved.meta.recordId], ['Source version', String(saved.meta.version)], ['Source status', saved.meta.status], ['Source last saved', saved.meta.savedAt || saved.meta.lastEditedDate || 'Not recorded']],
    };
  } catch {
    return unavailableCaptainLog('Captain\'s Log information unavailable: the saved log could not be read while preparing this report. Manifest information is preserved.');
  }
}
