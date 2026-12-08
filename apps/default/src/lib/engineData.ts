import { clearCache, loadAllCaptainLogs, type CloudRecordMetadata } from '@/lib/logLibraryCloud';

export const ENGINE_DATA_UPDATED_EVENT = 'frogo:engine-data-updated';
export const ENGINE_BOATS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export type EngineBoat = typeof ENGINE_BOATS[number];
export type EngineSide = 'port' | 'starboard';

export type EngineReading = {
  key: string;
  boat: EngineBoat;
  side: EngineSide;
  logId: string;
  nodeId: string;
  logDate: string;
  logTimestamp: string;
  captain: string;
  hours: string;
  oilPressure: string;
  rpm: string;
  temperature: string;
  coolant: string;
  voltage: string;
  fuel: string;
  fuelUsage: string;
  warningStatus: string;
  warningNote: string;
  sourceMismatch: boolean;
};

export type EngineSnapshot = {
  readings: EngineReading[];
  latestByMetric: Record<string, EngineReading | null>;
  latestReading: EngineReading | null;
};

const METRICS = ['hours', 'oilPressure', 'rpm', 'temperature', 'coolant', 'voltage', 'fuel', 'fuelUsage'] as const;
const MISSING_VALUES = new Set(['', '-', '—', '.', '..', 'n/a', 'na', 'not recorded', 'none']);

function normalizedKey(key: string): string {
  return key.toLowerCase().replace(/[^a-z0-9]/g, '');
}

export function valueOf(record: Record<string, unknown>, names: string[]): string {
  const keys = new Map(Object.keys(record).map((key) => [normalizedKey(key), key]));
  for (const name of names) {
    const found = keys.get(normalizedKey(name));
    if (found != null) {
      const value = record[found];
      if (value != null) return String(value).trim();
    }
  }
  return '';
}

export function isRecorded(value: string | undefined | null): boolean {
  return value != null && !MISSING_VALUES.has(value.trim().toLowerCase());
}

export function asBoat(value: string): EngineBoat | null {
  const clean = value.trim().toLowerCase();
  if (clean === 'quicksilver' || clean === 'quick silver' || clean === 'quick-silver') return 'Quicksilver';
  if (clean === 'calypso') return 'Calypso';
  if (clean === 'malolo') return 'Malolo';
  return null;
}

function parseFormData(meta: CloudRecordMetadata): Record<string, unknown> | null {
  if (!meta.completeFormData) return null;
  try {
    const parsed = JSON.parse(meta.completeFormData) as unknown;
    return parsed && typeof parsed === 'object' ? parsed as Record<string, unknown> : null;
  } catch {
    return null;
  }
}

function warningFor(record: Record<string, unknown>, side: EngineSide): { status: string; note: string } {
  const prefix = side === 'port' ? '' : 'stbd';
  const checks = side === 'port'
    ? ['oilLevel', 'coolant', 'rudder', 'dripless', 'engMounts']
    : ['stbdOilLevel', 'stbdCoolant', 'stbdRudder', 'stbdDripless', 'stbdEngMounts'];
  const failed = checks.filter((key) => /fail|warn|alarm|abnormal/i.test(valueOf(record, [key])));
  const captainNotes = [
    valueOf(record, ['maintenance', 'maintenanceNeeded']),
    valueOf(record, ['incidents']),
    valueOf(record, ['opsNotes', 'operationsNotes']),
    valueOf(record, ['notes', `${prefix}EngineNote`]),
  ].filter(isRecorded);
  const note = [...failed, ...captainNotes].join(' · ');
  return { status: note ? 'Attention noted' : 'No warning reported', note };
}

function readingFor(meta: CloudRecordMetadata, boat: EngineBoat, side: EngineSide, form: Record<string, unknown>, sourceMismatch: boolean): EngineReading {
  const isPort = side === 'port';
  const warning = warningFor(form, side);
  const hours = isPort
    ? valueOf(form, ['@pengh', 'portEngHrs', 'portHours', 'portEngineHours', 'engineHoursPort', 'portEngineHour', 'portHrs'])
    : valueOf(form, ['@sengh', 'stbdEngHrs', 'starboardHours', 'starboardEngineHours', 'engineHoursStarboard', 'stbdHours', 'starboardHrs']);
  const oilPressure = isPort
    ? valueOf(form, ['oilPSI', 'oilPressure', 'portOilPSI', 'portOilPressure'])
    : valueOf(form, ['stbdOilPSI', 'starboardOilPSI', 'starboardOilPressure', 'stbdOilPressure']);
  const rpm = isPort
    ? valueOf(form, ['rpm', 'rpms', 'portRPM', 'portRPMs'])
    : valueOf(form, ['stbdRpm', 'starboardRPM', 'starboardRPMs', 'stbdRPM']);
  const temperature = isPort
    ? valueOf(form, ['temp', 'temperature', 'engineTemp', 'portTemperature', 'portEngineTemp'])
    : valueOf(form, ['stbdTemp', 'starboardTemperature', 'starboardEngineTemp', 'stbdEngineTemp']);
  const coolant = isPort
    ? valueOf(form, ['coolantTemperature', 'coolantTemp', 'coolant'])
    : valueOf(form, ['stbdCoolantTemperature', 'stbdCoolantTemp', 'starboardCoolantTemperature', 'stbdCoolant']);
  const voltage = isPort
    ? valueOf(form, ['vdc', 'voltage', 'portVoltage', 'portVdc'])
    : valueOf(form, ['stbdVdc', 'starboardVoltage', 'starboardVdc', 'stbdVoltage']);
  const fuel = isPort
    ? valueOf(form, ['fuelPercent', 'fuel', 'portFuel', 'portFuelPercent'])
    : valueOf(form, ['stbdFuelPercent', 'stbdFuel', 'starboardFuel', 'starboardFuelPercent']);
  const fuelUsage = isPort
    ? valueOf(form, ['fuelAdded', 'fuelUsage', 'portFuelAdded', 'portFuelUsage'])
    : valueOf(form, ['stbdFuelAdded', 'stbdFuelUsage', 'starboardFuelAdded', 'starboardFuelUsage']);
  const logId = meta.recordId || meta.nodeId;
  const logDate = meta.logDate.slice(0, 10);
  return {
    key: `${boat}:${logId}:${logDate}:${side}`,
    boat,
    side,
    logId,
    nodeId: meta.nodeId,
    logDate,
    logTimestamp: meta.lastEditedDate || meta.createdDate || logDate,
    captain: valueOf(form, ['captain']) || meta.lastEditedBy || meta.createdBy,
    hours,
    oilPressure,
    rpm,
    temperature,
    coolant,
    voltage,
    fuel,
    fuelUsage,
    warningStatus: warning.status,
    warningNote: warning.note,
    sourceMismatch,
  };
}

/** A reading built from one parsed log form, matching how the reader credits it. */
export function readingForForm(
  meta: CloudRecordMetadata,
  boat: EngineBoat,
  side: EngineSide,
  form: Record<string, unknown>,
  sourceMismatch: boolean,
): EngineReading {
  return readingFor(meta, boat, side, form, sourceMismatch);
}

function hasEngineData(reading: EngineReading): boolean {
  return METRICS.some((metric) => isRecorded(reading[metric])) || isRecorded(reading.warningNote);
}

function dateRank(reading: EngineReading): number {
  const value = Date.parse(reading.logTimestamp || reading.logDate);
  return Number.isNaN(value) ? 0 : value;
}

function newestFirst(readings: EngineReading[]): EngineReading[] {
  return [...readings].sort((left, right) => dateRank(right) - dateRank(left));
}

export function snapshotFor(readings: EngineReading[], boat: EngineBoat, side: EngineSide): EngineSnapshot {
  const scoped = newestFirst(readings.filter((reading) => reading.boat === boat && reading.side === side));
  const latestByMetric = Object.fromEntries(METRICS.map((metric) => [metric, scoped.find((reading) => isRecorded(reading[metric])) ?? null]));
  return { readings: scoped, latestByMetric, latestReading: scoped[0] ?? null };
}

export async function loadEngineReadings(): Promise<EngineReading[]> {
  const logs = await loadAllCaptainLogs();
  const keys = new Set<string>();
  const readings: EngineReading[] = [];
  for (const log of logs) {
    const boat = asBoat(log.vessel);
    const form = parseFormData(log);
    if (!boat || !form) continue;
    const embeddedBoat = asBoat(valueOf(form, ['vessel', 'boat', 'boatName']));
    const sourceMismatch = embeddedBoat != null && embeddedBoat !== boat;
    for (const side of ['port', 'starboard'] as const) {
      const reading = readingFor(log, boat, side, form, sourceMismatch);
      if (!hasEngineData(reading) || keys.has(reading.key)) continue;
      keys.add(reading.key);
      readings.push(reading);
    }
  }
  return newestFirst(readings);
}

/** The Captain's Log columns the engine-hour card reads on this project. */
const HOURS_FIELD: Record<EngineSide, string> = { port: '@pengh', starboard: '@sengh' };

/** A reading counts only when the field holds nothing but a positive number. */
export function parseEngineHours(value: string | undefined | null): number | null {
  if (value == null) return null;
  const text = value.trim().replace(/,/g, '');
  if (!isRecorded(text)) return null;
  if (!/^\d+(\.\d+)?$/.test(text)) return null;
  const parsed = Number(text);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

export type LatestEngineHours = {
  boat: EngineBoat;
  side: EngineSide;
  /** The newest valid reading, or null when no Captain's Log has one. */
  reading: EngineReading | null;
  hours: string;
  /** The log's own operational date (YYYY-MM-DD). */
  logDate: string;
  /** The server's last-edited stamp for that log, used to break same-day ties. */
  updatedAt: string;
};

/**
 * The newest Captain's Log Bearing a valid engine-hour reading for one engine.
 *
 * Reads the logs directly rather than waiting for the hours refresh automation, so a
 * saved log shows on the card straight away. Blank, non-numeric and zero readings are
 * skipped and the search continues back through older Calypso logs, so a day that
 * recorded the other engine only never blanks this one. Nothing is written back.
 */
export async function loadLatestEngineHours(boat: EngineBoat, side: EngineSide): Promise<LatestEngineHours> {
  const logs = await loadAllCaptainLogs(boat);
  const field = HOURS_FIELD[side];
  let best: { reading: EngineReading; rank: number } | null = null;
  for (const log of logs) {
    const form = parseFormData(log);
    if (!form) continue;
    const embeddedBoat = asBoat(valueOf(form, ['vessel', 'boat', 'boatName']));
    if (embeddedBoat != null && embeddedBoat !== boat) continue;
    const reading = readingFor(log, boat, side, form, false);
    const parsed = parseEngineHours(reading.hours);
    if (parsed == null) continue;
    // The log's operational date decides; a same-day correction wins on its edit stamp.
    const rank = Date.parse(reading.logDate.slice(0, 10)) || 0;
    const stamp = Date.parse(reading.logTimestamp) || 0;
    if (!best || rank > best.rank || (rank === best.rank && stamp > (Date.parse(best.reading.logTimestamp) || 0))) {
      best = { reading: { ...reading, key: `${reading.key}|${field}` }, rank };
    }
  }
  if (!best) return { boat, side, reading: null, hours: '', logDate: '', updatedAt: '' };
  return {
    boat,
    side,
    reading: best.reading,
    hours: String(parseEngineHours(best.reading.hours)),
    logDate: best.reading.logDate,
    updatedAt: best.reading.logTimestamp,
  };
}

export async function refreshEngineReadings(): Promise<EngineReading[]> {
  clearCache();
  return loadEngineReadings();
}

export function notifyEngineDataChanged(): void {
  // The log project's cached rows predate this save, so drop them before announcing it:
  // the engine-hour index is rebuilt from the next shared read instead of a per-card scan,
  // and a card opened right after the save sees the new row, never the old snapshot.
  clearCache();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(ENGINE_DATA_UPDATED_EVENT));
}
