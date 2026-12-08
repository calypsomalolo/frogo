import { getNodes } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { readRecordType, readVessel } from '@/lib/logLibraryCloud';

const LOG_LIBRARY_ID = 'TjPzMUKZ83vUSiVf';

type Boat = 'Calypso' | 'Malolo' | 'QuickSilver';
type LogFields = Record<string, unknown>;

interface LiveLog {
  boat: Boat;
  date: string;
  fields: LogFields;
}

const BOATS: Array<{ label: Boat; match: string }> = [
  { label: 'Calypso', match: 'calypso' },
  { label: 'Malolo', match: 'malolo' },
  { label: 'QuickSilver', match: 'quicksilver' },
];

function resolveBoat(question: string): Boat | null {
  const normalized = question.toLowerCase();
  return BOATS.find((boat) => normalized.includes(boat.match))?.label ?? null;
}

function parseDate(value: string): Date | null {
  const date = new Date(`${value.slice(0, 10)}T12:00:00Z`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDate(value: string): string {
  const date = parseDate(value);
  return date
    ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'Pacific/Honolulu' }).format(date)
    : value;
}

function fieldText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : value == null ? '' : String(value).trim();
}

function hasValue(value: unknown): boolean {
  const text = fieldText(value);
  return text.length > 0 && !['n/a', 'na', 'none', 'null', 'undefined', 'ø', '-'].includes(text.toLowerCase());
}

function logRecordFromNode(node: { fieldValues: Record<string, unknown> }): LiveLog | null {
  const recordType = readRecordType(node as never);
  if (recordType !== "Captain's Log") return null;

  const raw = getFieldValue(node, 'Complete HTML Form Data', '/attributes/@htmlf');
  if (!raw) return null;

  try {
    const fields = JSON.parse(raw) as LogFields;
    const boatName = fieldText(fields.vessel) || readVessel(node as never) || '';
    const date = fieldText(fields.logDate) || getFieldValue(node, 'Log Date', '/attributes/@lgdat') || '';
    const boat = BOATS.find((item) => item.match === boatName.toLowerCase())?.label;
    return boat && date ? { boat, date: date.slice(0, 10), fields } : null;
  } catch {
    return null;
  }
}

async function fetchLiveLogs(boat: Boat | null): Promise<LiveLog[]> {
  const nodes = await getNodes(LOG_LIBRARY_ID);
  return nodes
    .map(logRecordFromNode)
    .filter((log): log is LiveLog => log != null && (boat == null || log.boat === boat))
    .sort((a, b) => b.date.localeCompare(a.date));
}

function requestedDate(question: string): string | null {
  const iso = question.match(/\b(20\d{2}-\d{2}-\d{2})\b/);
  if (iso) return iso[1];
  const lower = question.toLowerCase();
  const now = new Date();
  const hstToday = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu' }).format(now);
  if (lower.includes('yesterday')) {
    const date = new Date(`${hstToday}T12:00:00Z`);
    date.setUTCDate(date.getUTCDate() - 1);
    return date.toISOString().slice(0, 10);
  }
  if (lower.includes('today')) return hstToday;
  return null;
}

function hasLogIntent(question: string): boolean {
  return /engine\s*hours?|captain|crew|trip|generator|fuel|maintenance|problem|issue|incident|safety briefing|operational|captain.?s? logs?|log entry|port engine|starboard|stbd|most recent/i.test(question);
}

function engineHours(question: string, logs: LiveLog[], requested: string | null): string {
  const lower = question.toLowerCase();
  const requestedRange = /last\s+(seven|7)\s+days|this\s+week|this\s+month/.test(lower);
  const matching = requested ? logs.filter((log) => log.date === requested) : logs;
  const readings = matching.filter((log) => hasValue(log.fields.portEngHrs) || hasValue(log.fields.stbdEngHrs));
  if (readings.length === 0) {
    const boat = logs[0]?.boat ?? 'requested';
    return `No engine-hour entry was found in the available ${boat} Captain’s Logs.`;
  }

  if (requestedRange) {
    const now = new Date();
    const start = new Date(now);
    if (/this\s+month/.test(lower)) start.setDate(1);
    else start.setDate(start.getDate() - 6);
    const startDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu' }).format(start);
    const rangeReadings = readings.filter((log) => log.date >= startDate);
    if (rangeReadings.length === 0) return `No engine-hour entry was found in the available ${readings[0].boat} Captain’s Logs for that period.`;
    const lines = rangeReadings.slice().reverse().map((log) => {
      const port = hasValue(log.fields.portEngHrs) ? fieldText(log.fields.portEngHrs) : 'Not recorded';
      const starboard = hasValue(log.fields.stbdEngHrs) ? fieldText(log.fields.stbdEngHrs) : 'Not recorded';
      return `${formatDate(log.date)} - Port: ${port} hours, Starboard: ${starboard} hours`;
    });
    return `${rangeReadings[0].boat} Engine Hours\n\n${lines.join('\n')}\n\nSource: ${rangeReadings[0].boat} Captain’s Logs - ${formatDate(rangeReadings[rangeReadings.length - 1].date)} to ${formatDate(rangeReadings[0].date)}`;
  }

  const latest = readings[0];
  const port = hasValue(latest.fields.portEngHrs) ? fieldText(latest.fields.portEngHrs) : 'Not recorded';
  const starboard = hasValue(latest.fields.stbdEngHrs) ? fieldText(latest.fields.stbdEngHrs) : 'Not recorded';
  return `${latest.boat} Engine Hours\n\nPort Engine: ${port} hours\nStarboard Engine: ${starboard} hours\n\nLast recorded: ${formatDate(latest.date)} Captain’s Log\n\nSource: ${latest.boat} Captain’s Log - ${formatDate(latest.date)}`;
}

function operationalSummary(question: string, logs: LiveLog[], requested: string | null): string {
  const lower = question.toLowerCase();
  const dateLogs = requested ? logs.filter((log) => log.date === requested) : logs;
  const latest = dateLogs[0];
  if (!latest) return 'No matching Captain’s Log was found in the current cloud records.';

  if (/captain/.test(lower)) {
    const captain = fieldText(latest.fields.captain) || 'Not recorded';
    return `Captain: ${captain}\n\nSource: ${latest.boat} Captain’s Log - ${formatDate(latest.date)}`;
  }

  const issueFields = ['maintenance', 'incidents', 'notes', 'opsNotes', 'sideProjects'];
  const issueLogs = dateLogs.filter((log) => issueFields.some((key) => hasValue(log.fields[key])));
  if (/maintenance|problem|issue|generator|engine/.test(lower)) {
    if (issueLogs.length === 0) return `No matching maintenance or issue entry was found in the available ${latest.boat} Captain’s Logs.`;
    const lines = issueLogs.slice(0, 7).flatMap((log) => issueFields
      .filter((key) => hasValue(log.fields[key]))
      .map((key) => `${formatDate(log.date)}: ${fieldText(log.fields[key])}`));
    return `Live Captain’s Log findings for ${latest.boat}:\n\n${lines.join('\n')}\n\nSource: ${latest.boat} Captain’s Logs - ${formatDate(issueLogs[issueLogs.length - 1].date)} to ${formatDate(issueLogs[0].date)}`;
  }

  const fields = Object.entries(latest.fields)
    .filter(([, value]) => hasValue(value))
    .slice(0, 28)
    .map(([key, value]) => `${key}: ${fieldText(value)}`);
  return `Live ${latest.boat} Captain’s Log - ${formatDate(latest.date)}\n\n${fields.join('\n')}\n\nSource: ${latest.boat} Captain’s Log - ${formatDate(latest.date)}`;
}

export async function getLiveOperationalContext(question: string): Promise<string | null> {
  if (!hasLogIntent(question)) return null;
  const boat = resolveBoat(question);
  if (!boat) return 'LIVE OPERATIONAL RECORDS: The question appears to require a Captain’s Log lookup, but no vessel was specified. Ask for Calypso, Malolo, or QuickSilver.';

  const logs = await fetchLiveLogs(boat);
  if (logs.length === 0) return `LIVE OPERATIONAL RECORDS: No ${boat} Captain’s Log records are currently available.`;

  const requested = requestedDate(question);
  const lower = question.toLowerCase();
  const answer = /engine\s*hours?|port engine|starboard|stbd/.test(lower)
    ? engineHours(question, logs, requested)
    : operationalSummary(question, logs, requested);

  return `[LIVE OPERATIONAL RECORDS - READ ONLY]\n${answer}\n[/LIVE OPERATIONAL RECORDS]`;
}
