// Newest valid engine-hour reading per engine, indexed instead of rescanned.
//
// The newest reading for one engine is the Captain's Log with the latest operational
// date (a same-day correction wins on its edit stamp) that holds a positive number in
// that engine's hours column. That ranking never looks at the numbers themselves, so
// the log project is read once, each log's hours are parsed once, and the newest valid
// reading for either engine is read off the index.
//
// The index is rebuilt only when the log rows change, because it is keyed on the exact
// snapshot it was built from. Validation matches loadLatestEngineHours: a log is filed
// under the vessel its own form names, or its vessel column when the form names none,
// and a log whose embedded vessel names a different boat is not this boat's reading.
import { cachedRevision, getCachedNodes } from '@/lib/rowCache';
import { getFieldValue } from '@/lib/genesis-data';
import { F, readRecordType, readVessel, readStatus, readMonth, type CloudRecordMetadata } from '@/lib/logLibraryCloud';
import {
  asBoat,
  parseEngineHours,
  readingForForm,
  valueOf,
  type EngineBoat,
  type EngineReading,
  type EngineSide,
  type LatestEngineHours,
} from '@/lib/engineData';

const LOG_PROJECT_ID = 'TjPzMUKZ83vUSiVf';

type Row = { id: string };

type Indexed = {
  nodeId: string;
  /** The log's vessel column, which is the boat a reading is credited to (null when it names no known boat). */
  boat: EngineBoat | null;
  /** The boat the log is filed under: its form's vessel, else its column, as lowercase text. */
  filedText: string;
  /** The vessel named by the log's own form, when it names one. */
  embedded: EngineBoat | null;
  /** Operational date as a day number, the primary tie-break. */
  day: number;
  /** The reading's own edit stamp, the same-day tie-break, parsed to a number exactly as the reader parses it. */
  stamp: number;
  meta: CloudRecordMetadata;
  /** The captain named on the log, matching how the existing reader credits a reading. */
  captain: string;
  /** Both engines' hours and the rest of the log's engine metrics, parsed once per log. */
  readings: Record<EngineSide, EngineReading>;
  hours: Record<EngineSide, number | null>;
};

/**
 * The columns the newest reading is read from, in the same order the existing reader
 * tries them: the two Captain's Log fields first, then the older spellings a saved log
 * may still carry, so a reading is never lost to a renamed field.
 */
const HOURS_FIELD: Record<EngineSide, string> = { port: '@pengh', starboard: '@sengh' };

/** The field the existing reader credits a reading to, kept in the reading key. */
function hoursField(side: EngineSide): string {
  return HOURS_FIELD[side];
}

/** Built from one exact set of rows: the revision they were read at, or the array itself. */
let cache: { key: string; rows: readonly Row[]; lookup: Indexed[] } | null = null;

function normalise(value: string): string {
  return (value || '').trim().toLowerCase();
}

function parseForm(raw: string): Record<string, unknown> | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** One log, ranked and with both engines' hours parsed once. */
function indexRow(row: Row): Indexed | null {
  const read = (name: string) => getFieldValue(row as never, name) ?? '';
  if (readRecordType(row as never) !== "Captain's Log") return null;
  // A log with no date at all is not dropped here: the reader ranks an unreadable date
  // as 0 and still credits the reading, so the index keeps it and ranks it the same way.
  const completeFormData = read(F.completeFormData);
  const form = parseForm(completeFormData);
  if (!form) return null;
  // Two rules, both the reference reader's own:
  //  - the log is filed under the vessel its form names, or its vessel column when the
  //    form names none (loadAllCaptainLogs filters on exactly that);
  //  - a reading is then credited to the LOG'S COLUMN vessel, and a log whose form names
  //    a different boat is skipped (loadLatestEngineHours does that after the filter).
  // Both boats are kept so selection can reproduce both rules, not a mixture of them.
  const embeddedVessel = valueOf(form, ['vessel', 'boat', 'boatName']);
  const columnVessel = readVessel(row as never);
  // Which boat a log is filed under is decided the way the reader decides it: the raw
  // form vessel, else the raw column, matched as plain lowercase text with no alias
  // canonicalization. A boat the reader cannot name is still kept when its column names
  // one, so selection keeps a row the reference would credit instead of dropping it.
  const filedText = normalise(embeddedVessel || columnVessel);
  if (!filedText) return null;
  const boat = asBoat(columnVessel);
  if (boat == null) return null;

  const rawLogDate = read(F.logDate);
  const createdBy = read(F.createdBy);
  const createdDate = read(F.createdDate);
  const lastEditedBy = read(F.lastEditedBy);
  const lastEditedDate = read(F.lastEditedDate);
  // Same shape the log library builds for a row, so a reading made here carries the
  // same stamps and credits as one made by the reference reader.
  const meta: CloudRecordMetadata = {
    nodeId: row.id,
    recordId: read(F.recordId),
    recordType: "Captain's Log",
    vessel: columnVessel,
    logDate: rawLogDate,
    month: readMonth(row as never),
    year: Number(read(F.year)) || new Date().getFullYear(),
    status: (readStatus(row as never) || 'Draft') as CloudRecordMetadata['status'],
    createdBy,
    createdDate,
    lastEditedBy,
    lastEditedDate,
    signatureData: read(F.signatureData),
    sharedIncidentId: read(F.sharedIncidentId),
    reporterName: read(F.reporterName),
    separateReportId: read(F.separateReportId),
    version: Number(read(F.version)) || 1,
    htmlContent: read(F.note),
    completeFormData,
    title: read(F.text),
    injuredPartyName: read(F.injuredPartyName),
    personRole: read(F.personRole),
    savedAt: read(F.savedAt),
    incidentNumber: Number(read(F.incidentNumber)) || 1,
    parentId: (row as unknown as { parentId?: string | null }).parentId ?? null,
  };
  // The reader's latest-hours path skips a log whose form names another boat before it
  // builds a reading, so it never produces a mismatch flag: neither does this index.
  const embedded = asBoat(embeddedVessel);
  // A boat the reader cannot name is only reached through the form that files the log,
  // so the reading is credited to the filed-under boat when the column has no name.
  const credit = boat;
  const readings = {
    port: readingForForm(meta, credit, 'port', form, false),
    starboard: readingForForm(meta, credit, 'starboard', form, false),
  };
  // The reader ranks on Date.parse of the reading's own date text (logDate.slice(0, 10)),
  // then breaks a same-day tie on the reading's own edit stamp. Reading the raw rows here
  // keeps both exactly, including an unparseable date ranking as 0.
  // The rank is the reading's own date text; the tie-break is the reading's own stamp
  // (last edited, else created, else the date), parsed to milliseconds like the reader.
  const readingDay = readings.port.logDate;
  const readingStamp = readings.port.logTimestamp || readingDay;
  return {
    nodeId: row.id,
    boat,
    filedText,
    embedded,
    // Both already default to 0, exactly as the reader ranks them.
    day: Date.parse(readingDay.slice(0, 10)) || 0,
    stamp: Date.parse(readingStamp) || 0,
    meta,
    captain: readings.port.captain,
    readings,
    hours: {
      port: parseEngineHours(readings.port.hours),
      starboard: parseEngineHours(readings.starboard.hours),
    },
  };
}

function buildLookup(logs: readonly Row[]): Indexed[] {
  const lookup: Indexed[] = [];
  for (const row of logs) {
    const indexed = indexRow(row);
    if (indexed) lookup.push(indexed);
  }
  return lookup;
}

/**
 * The newest valid reading for one engine. Reads the cached Captain's Log snapshot;
 * the full index is built once per snapshot, never once per card.
 */
export async function loadIndexedEngineHours(boat: EngineBoat, side: EngineSide): Promise<LatestEngineHours> {
  // A card opened right after a log was saved must not read the snapshot taken before
  // that save: the log library's writer invalidates this project, and a read that finds
  // a snapshot past its freshness window goes to the server instead of answering from it.
  const logs = (await getCachedNodes(LOG_PROJECT_ID)) as unknown as readonly Row[];
  // The index is keyed on the exact rows it was built from: the project revision when
  // the reader holds one, otherwise the array itself. A revision that moved (a log saved,
  // corrected, or deleted) rebuilds it, so an edited row in the middle of the list can
  // never be served from an index built before that edit.
  const revision = cachedRevision(LOG_PROJECT_ID);
  const key = revision != null ? `rev:${revision}` : `rows:${logs.length}:${logs[0]?.id ?? ''}:${logs[logs.length - 1]?.id ?? ''}`;
  if (cache == null || cache.key !== key || cache.rows !== logs) {
    cache = { key, rows: logs, lookup: buildLookup(logs) };
  }
  const lookup = cache.lookup;
  // The boat is named exactly as the reference reader names it, because that name is
  // part of every reading key it returns.
  const wanted = asBoat(boat);
  if (wanted == null) return { boat, side, reading: null, hours: '', logDate: '', updatedAt: '' };
  let best: Indexed | null = null;
  let bestDay = 0;
  let bestStamp = 0;
  for (const entry of lookup) {
    // The reference reader files a log under its raw form vessel, else its raw column
    // vessel, compared as plain lowercase text with no alias mapping, then skips any
    // whose form names another boat and credits the rest to the column vessel. Mirror
    // that exactly, including the fact that a filed-under alias does NOT match.
    if (entry.filedText !== wanted.toLowerCase()) continue;
    if (entry.embedded != null && entry.embedded !== wanted) continue;
    if (entry.boat !== wanted) continue;
    if (entry.hours[side] == null) continue;
    // The reader's own ranking: operational date first, then the reading's edit stamp.
    // Both already default to 0, and the first row wins a full tie.
    if (!best || entry.day > bestDay || (entry.day === bestDay && entry.stamp > bestStamp)) {
      best = entry;
      bestDay = entry.day;
      bestStamp = entry.stamp;
    }
  }
  if (!best) return { boat: wanted, side, reading: null, hours: '', logDate: '', updatedAt: '' };
  const parsed = best.hours[side] as number;
  const figure = String(parsed);
  const reading = best.readings[side];
  return {
    boat: wanted,
    side,
    reading: {
      // Same reading, same key shape the reference reader returns, so anything that
      // dedupes or compares readings sees one form whether it came from here or not.
      ...reading,
      key: `${reading.key}|${hoursField(side)}`,
    },
    hours: figure,
    logDate: reading.logDate,
    updatedAt: reading.logTimestamp,
  };
}
