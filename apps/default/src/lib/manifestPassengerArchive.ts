import type { ManifestReportSource } from './manifestFinalHtml';
import { TRIP_LABELS } from './manifestCheckins';
import { BOATS } from '@/stores/logbookStore';

export const PASSENGER_INDEX_FIELD = '/attributes/@mfpix';
export interface IndexedManifestPassenger {
  name: string;
  partyName: string;
  partyNumber: string;
  partyOrdinal: number;
  nameSource: 'passenger' | 'primary_guest' | 'named_absence';
}
export interface ManifestPassengerIndex {
  version: 1;
  checkInKey: string;
  fingerprint: string;
  tripDate: string;
  dateLabel: string;
  vessel: string;
  tripType: string;
  passengers: IndexedManifestPassenger[];
}
export interface PassengerTripReference {
  nodeId: string;
  index: ManifestPassengerIndex;
  passenger: IndexedManifestPassenger;
}
export interface PassengerSearchMatch {
  key: string;
  name: string;
  trips: PassengerTripReference[];
}
export interface ArchivedTable { headers: string[]; rows: string[][] }
export interface ArchivedPassengerSummary {
  passenger: Array<[string, string]>;
  trip: Array<[string, string]>;
  checkIns: Array<{ stage: string; completion: string; table: ArchivedTable }>;
  tab: Array<[string, string]>;
  items: ArchivedTable;
  notes: Array<[string, string]>;
  identityNotice: string;
  operating: Array<[string, string]>;
  weather: Array<[string, string]>;
  destinations: Array<{ title: string; details: Array<[string, string]> }>;
  conditionsNotice: string;
  weatherNotice: string;
  destinationNotice: string;
  hasCaptainSnapshot: boolean;
}
export function normalizePassengerName(value: string): string {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('en-US').replace(/\s+/g, ' ').trim();
}
export function manifestArchiveFingerprint(html: string): string {
  let hash = 2166136261;
  for (let i = 0; i < html.length; i += 1) hash = Math.imul(hash ^ html.charCodeAt(i), 16777619);
  return `${html.length}:${(hash >>> 0).toString(16)}`;
}
function plainText(node: Node): string {
  if (node.nodeType === Node.TEXT_NODE) return node.textContent ?? '';
  if (node instanceof Element && node.tagName === 'BR') return '\n';
  return Array.from(node.childNodes).map(plainText).join('');
}
function savedDocument(html: string): Document {
  // Detached document, text extraction only. Never mount archive markup in the app.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  if (doc.querySelector('h1')?.textContent?.trim() !== 'Completed Manifest Report') throw new Error('This saved report format could not be read. The original report was not changed.');
  return doc;
}
function reportSection(doc: Document, title: string): Element | undefined {
  return Array.from(doc.querySelectorAll('section')).find((section) => section.querySelector('h2')?.textContent?.trim() === title);
}
function readTable(table: Element | null | undefined): ArchivedTable {
  if (!table) return { headers: [], rows: [] };
  return {
    headers: Array.from(table.querySelectorAll('thead th')).map((cell) => plainText(cell).trim()),
    rows: Array.from(table.querySelectorAll('tbody > tr')).map((row) => Array.from(row.children).filter((cell) => cell.tagName === 'TD').map((cell) => plainText(cell).trim())),
  };
}
function tablePairs(table: Element | null | undefined): Array<[string, string]> {
  return readTable(table).rows.map((row) => [row[0] || '', row[1] || '']);
}
function siblingsAfter(heading: Element): Element[] {
  const result: Element[] = [];
  let next = heading.nextElementSibling;
  while (next && next.tagName !== 'H3') { result.push(next); next = next.nextElementSibling; }
  return result;
}
function tablesAfter(heading: Element): Element[] {
  return siblingsAfter(heading).flatMap((element) => element.tagName === 'TABLE' ? [element] : Array.from(element.querySelectorAll('table')));
}
function tripDateLabel(date: string): string {
  const parsed = new Date(`${date.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(parsed.getTime()) ? date : parsed.toLocaleDateString('en-US', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: 'long', day: 'numeric' });
}
function dateSortKey(label: string): string {
  const match = label.match(/^(\w+) (\d{1,2}), (\d{4})$/);
  const months = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  const month = match ? months.indexOf(match[1]) + 1 : 0;
  return match && month ? `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}` : label;
}
function uniquePassengers(passengers: IndexedManifestPassenger[]): IndexedManifestPassenger[] {
  const seen = new Set<string>();
  return passengers.filter((person) => {
    const key = `${person.partyOrdinal}:${normalizePassengerName(person.name)}`;
    if (!person.name.trim() || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
export function buildManifestPassengerIndex(source: ManifestReportSource, html: string): ManifestPassengerIndex {
  const passengers = source.parties.flatMap((party, partyOrdinal) => {
    const base = { partyName: party.partyName, partyNumber: party.partyNumber > 0 ? String(party.partyNumber) : 'Unnumbered group', partyOrdinal };
    return [
      ...party.passengerNames.map((person) => ({ ...base, name: person.fullName, nameSource: 'passenger' as const })),
      { ...base, name: party.partyName, nameSource: 'primary_guest' as const },
      ...(party.adjustment?.nonAttendingNames ?? []).map((name) => ({ ...base, name, nameSource: 'named_absence' as const })),
    ];
  });
  return {
    version: 1, checkInKey: source.checkIn.checkInKey, fingerprint: manifestArchiveFingerprint(html),
    tripDate: source.checkIn.tripDate, dateLabel: tripDateLabel(source.checkIn.tripDate),
    vessel: BOATS.find((boat) => boat.id === source.checkIn.boatId)?.name ?? source.checkIn.boatId,
    tripType: TRIP_LABELS[source.checkIn.tripKey], passengers: uniquePassengers(passengers),
  };
}
/** Pre-index archives are read once during index preparation, never on keystrokes. */
export function indexExistingManifestHtml(checkInKey: string, html: string): ManifestPassengerIndex {
  const doc = savedDocument(html);
  const details = Object.fromEntries(tablePairs(reportSection(doc, 'Trip Information')?.querySelector('table')));
  const rows = readTable(reportSection(doc, 'Party Information')?.querySelector('table')).rows;
  if (!details['Trip date'] || !details.Vessel || !details['Trip type'] || !rows.length) throw new Error('The archived trip or party information could not be indexed. Open the original report to review it.');
  const passengers = rows.flatMap((row, partyOrdinal) => {
    const lines = (row[1] ?? '').split('\n');
    const partyName = lines[0]?.trim() || '';
    const base = { partyName, partyNumber: row[0] || 'Not recorded', partyOrdinal };
    const roster = lines.slice(1).join(', ').split(',').map((name) => name.trim()).filter(Boolean);
    const absenceLines = (row[6] ?? '').split('\n');
    const absent = /not attending per size adjustment/i.test(absenceLines[0] || '') ? absenceLines.slice(1).join(', ').split(',').map((name) => name.trim()).filter(Boolean) : [];
    return [
      ...roster.map((name) => ({ ...base, name, nameSource: 'passenger' as const })),
      { ...base, name: partyName, nameSource: 'primary_guest' as const },
      ...absent.map((name) => ({ ...base, name, nameSource: 'named_absence' as const })),
    ];
  });
  const reviewed = readTable(reportSection(doc, 'Reviewed Charter Passengers')?.querySelector('table')).rows;
  const known = new Set(passengers.map((person) => normalizePassengerName(person.name)));
  reviewed.forEach(([name]) => {
    if (name && !known.has(normalizePassengerName(name))) passengers.push({ name, nameSource: 'passenger', partyName: 'Party association not recorded', partyNumber: 'Not recorded', partyOrdinal: -1 });
  });
  return { version: 1, checkInKey, fingerprint: manifestArchiveFingerprint(html), tripDate: dateSortKey(details['Trip date']), dateLabel: details['Trip date'], vessel: details.Vessel, tripType: details['Trip type'], passengers: uniquePassengers(passengers) };
}
export function readPassengerIndex(raw: string, checkInKey: string, html: string): ManifestPassengerIndex | null {
  try {
    const index: ManifestPassengerIndex = JSON.parse(raw);
    if (index.version !== 1 || index.checkInKey !== checkInKey || index.fingerprint !== manifestArchiveFingerprint(html) || typeof index.tripDate !== 'string' || typeof index.dateLabel !== 'string' || typeof index.vessel !== 'string' || typeof index.tripType !== 'string' || !index.dateLabel || !index.vessel || !index.tripType || !Array.isArray(index.passengers)) return null;
    if (index.passengers.some((person) => typeof person.name !== 'string' || typeof person.partyName !== 'string' || typeof person.partyNumber !== 'string' || !Number.isInteger(person.partyOrdinal) || !['passenger', 'primary_guest', 'named_absence'].includes(person.nameSource))) return null;
    return index;
  } catch { return null; }
}
export function groupPassengerTrips(trips: PassengerTripReference[]): PassengerSearchMatch[] {
  const groups = new Map<string, PassengerSearchMatch>();
  for (const trip of trips) {
    const key = normalizePassengerName(trip.passenger.name);
    const group = groups.get(key) ?? { key, name: trip.passenger.name, trips: [] };
    group.trips.push(trip);
    groups.set(key, group);
  }
  return Array.from(groups.values()).map((group) => ({ ...group, trips: group.trips.sort((a, b) => b.index.tripDate.localeCompare(a.index.tripDate) || a.passenger.partyOrdinal - b.passenger.partyOrdinal) })).sort((a, b) => a.name.localeCompare(b.name));
}
export function readArchivedPassengerSummary(html: string, index: ManifestPassengerIndex, person: IndexedManifestPassenger): ArchivedPassengerSummary {
  if (manifestArchiveFingerprint(html) !== index.fingerprint) throw new Error('This archive no longer matches the search index. Return to the Library and refresh passenger search.');
  const doc = savedDocument(html);
  const partyRows = readTable(reportSection(doc, 'Party Information')?.querySelector('table')).rows;
  const row = partyRows[person.partyOrdinal];
  if (person.partyOrdinal >= 0 && (!row || row[0] !== person.partyNumber || row[1]?.split('\n')[0]?.trim() !== person.partyName)) throw new Error('This passenger reference does not match the archived party. Return to the Library and refresh.');
  const missing = 'Not recorded in this archive';
  const partyLabel = `Party ${person.partyNumber} - ${person.partyName}`;
  const checkIns = Array.from(reportSection(doc, 'Check-In History')?.querySelectorAll('h3') ?? []).map((heading) => {
    const table = readTable(tablesAfter(heading)[0]);
    const savedRow = table.rows[person.partyOrdinal];
    return { stage: plainText(heading), completion: siblingsAfter(heading).find((element) => element.tagName === 'P')?.textContent?.trim() || missing, table: { headers: table.headers, rows: savedRow && savedRow[0] === person.partyNumber ? [savedRow] : [] } };
  });
  const tabHeading = Array.from(reportSection(doc, 'Onboard Guest Tabs')?.querySelectorAll('h3') ?? []).find((heading) => plainText(heading).trim() === partyLabel);
  const tabTables = tabHeading ? tablesAfter(tabHeading) : [];
  const allNotes = tablePairs(reportSection(doc, 'Notes / Exceptions')?.querySelector('table'));
  const notes = allNotes.filter(([record]) => record === partyLabel || !record.startsWith('Party '));
  if (row?.[7] && row[7] !== 'None recorded' && !notes.some(([, text]) => text === row[7])) notes.unshift(['Party crew notes', row[7]]);
  const operatingSection = reportSection(doc, "CAPTAIN'S LOG / OPERATING CONDITIONS");
  const weatherSection = reportSection(doc, 'WEATHER & OCEAN CONDITIONS');
  const destinationSection = reportSection(doc, 'DESTINATION INFORMATION');
  const destinations = Array.from(destinationSection?.querySelectorAll('h3') ?? []).map((heading) => ({
    title: plainText(heading).trim(), details: tablePairs(tablesAfter(heading)[0]),
  })).filter((stop) => stop.details.some(([label, value]) => ['Destination name', 'Arrival / start time', 'Departure / finish time'].includes(label) && value && value !== 'Not recorded'));
  return {
    operating: tablePairs(operatingSection?.querySelector('table')),
    weather: tablePairs(weatherSection?.querySelector('table')),
    destinations,
    conditionsNotice: operatingSection?.querySelector('p')?.textContent?.trim() || "Captain's Log conditions were not included in this archived Manifest.",
    weatherNotice: weatherSection?.querySelector('p')?.textContent?.trim() || 'No weather/ocean conditions were recorded in this archive.',
    destinationNotice: destinationSection?.querySelector('p')?.textContent?.trim() || 'No used destinations could be read from the archived Captain’s Log information.',
    hasCaptainSnapshot: Boolean(operatingSection),
    passenger: [
      ['Full name / recorded name', person.name], ['Party name', person.partyName], ['Party number', person.partyNumber],
      ['Recorded party roster / primary guest', row?.[1] || missing],
      ['Original party size', row?.[2] || missing], ['Adjusted party size', row?.[3] === 'Unchanged' ? 'Unchanged (no size adjustment)' : row?.[3] || missing],
      ['Final onboard status', row ? `${row[4] || 'Not recorded'} confirmed aboard in this party; ${row[5] || 'status not recorded'}` : missing],
      ['No-show information', row?.[6] || missing],
    ],
    trip: [...tablePairs(reportSection(doc, 'Trip Information')?.querySelector('table')), ...(doc.querySelector('.summary .caption')?.textContent?.trim() ? [['Archive provenance', doc.querySelector('.summary .caption')!.textContent!.trim()] as [string, string]] : [])],
    checkIns, tab: tablePairs(tabTables[0]), items: readTable(tabTables[1]), notes,
    identityNotice: person.nameSource === 'primary_guest'
      ? 'This is the saved primary guest / party name. A complete individual passenger roster was not recorded under this name. Check-ins, sizes and Guest Tabs below are party-level records, not proof of this individual’s attendance.'
      : person.nameSource === 'named_absence'
        ? 'This name was recorded as not attending in a party-size adjustment. Check-ins and Guest Tabs below belong to the party and do not imply this passenger was aboard.'
        : 'This is a recorded passenger name. Check-ins, sizes and Guest Tabs below belong to the party; individual attendance is shown only where the archived notes explicitly record it.',
  };
}
