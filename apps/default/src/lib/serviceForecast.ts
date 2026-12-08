import { loadAllCaptainLogs, type CloudRecordMetadata } from '@/lib/logLibraryCloud';
import { isRecorded } from '@/lib/engineData';
import { latestServiceForItem, type ServiceEvent } from '@/lib/serviceHistory';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { settingForRow, type ServiceSetting } from '@/lib/serviceSettings';

export type ForecastMeter = 'port' | 'starboard' | 'generator1' | 'generator2' | null;

export type ServiceForecast = {
  rowId: string;
  intervalText: string;
  intervalHours: number | null;
  calendarIntervalDays: number | null;
  meter: ForecastMeter;
  meterLabel: string;
  lastService: ServiceEvent | null;
  baselineHours: number | null;
  baselineRange: [number, number] | null;
  baselineLabel: string;
  latestHours: number | null;
  latestRange: [number, number] | null;
  latestReadingDate: string;
  latestReadingSource: string;
  nextServiceHours: number | null;
  hoursRemaining: number | null;
  averageDailyUsage: number | null;
  estimatedDueDate: string | null;
  calendarDueDate: string | null;
  manualDueDate: string | null;
  effectiveDueDate: string | null;
  dueKind: 'estimated' | 'calendar' | 'both' | 'hours' | 'unavailable' | 'due-now' | null;
  stale: boolean;
  status: 'ready' | 'due-now' | 'overdue' | 'not-enough-history' | 'zero-usage' | 'invalid-baseline' | 'unavailable';
  message: string;
};

/** One day's meter reading exactly as this module already parses it. */
export type ForecastReading = { date: string; hours: number; range?: [number, number]; sourceUrl: string };

type LogReading = ForecastReading;
/** Every recognized meter on one vessel, oldest reading first. */
export type MeterReadings = Record<Exclude<ForecastMeter, null>, LogReading[]>;

const HAWAII_ZONE = 'Pacific/Honolulu';
const day = (value: string) => value.slice(0, 10);
const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
const dateValue = (value: string) => new Date(`${day(value)}T12:00:00Z`);
const sourceUrl = (log: CloudRecordMetadata) => `https://www.taskade.com/d/TjPzMUKZ83vUSiVf#node-${log.nodeId}`;

/** Today's calendar day in Hawaii, as `YYYY-MM-DD`. */
export function hawaiiToday() {
  return new Intl.DateTimeFormat('en-CA', { timeZone: HAWAII_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
}

/** A stamp in Hawaii time, for history lines written by a completion. */
export function hawaiiStamp(): { date: string; label: string } {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: HAWAII_ZONE, year: 'numeric', month: '2-digit', day: '2-digit' }).format(now);
  const label = new Intl.DateTimeFormat('en-US', { timeZone: HAWAII_ZONE, hour: 'numeric', minute: '2-digit', hour12: true }).format(now);
  return { date, label };
}

function formOf(log: CloudRecordMetadata): Record<string, unknown> {
  try {
    const value = JSON.parse(log.completeFormData || '{}') as unknown;
    return value && typeof value === 'object' ? value as Record<string, unknown> : {};
  } catch {
    return {};
  }
}

function formValue(form: Record<string, unknown>, names: string[]) {
  const keys = new Map(Object.keys(form).map((key) => [normalize(key), key]));
  for (const name of names) {
    const key = keys.get(normalize(name));
    const value = key ? String(form[key] ?? '').replace(/,/g, '').trim() : '';
    if (value && isRecorded(value) && Number.isFinite(Number(value))) return Number(value);
  }
  return null;
}

function meterValues(log: CloudRecordMetadata): MeterReadings {
  const form = formOf(log);
  const exact = (names: string[]) => formValue(form, names);
  const range = (exactNames: string[], startNames: string[], endNames: string[]) => {
    const direct = exact(exactNames);
    if (direct != null) return { hours: direct, range: undefined as [number, number] | undefined };
    const first = exact(startNames);
    const last = exact(endNames);
    if (first != null && last != null) return { hours: first, range: [Math.min(first, last), Math.max(first, last)] as [number, number] };
    return { hours: first ?? last, range: undefined as [number, number] | undefined };
  };
  const reading = (value: { hours: number | null; range?: [number, number] }): LogReading | null => value.hours == null ? null : { date: day(log.logDate), hours: value.hours, range: value.range, sourceUrl: sourceUrl(log) };
  return {
    port: [reading(range(['portEngHrs', 'portHours', 'portEngineHours', 'engineHoursPort', 'portHrs'], ['portEngHrsStart', 'portHoursStart'], ['portEngHrsEnd', 'portHoursEnd']))].filter(Boolean) as LogReading[],
    starboard: [reading(range(['stbdEngHrs', 'starboardHours', 'starboardEngineHours', 'engineHoursStarboard', 'stbdHours', 'starboardHrs'], ['stbdEngHrsStart', 'starboardHoursStart'], ['stbdEngHrsEnd', 'stbdHoursEnd']))].filter(Boolean) as LogReading[],
    generator1: [reading({ hours: exact(['gen1Hrs', 'gen1Hours', 'generator1Hours', 'generator1Hrs', 'portGenHrs', 'portGeneratorHours']) })].filter(Boolean) as LogReading[],
    generator2: [reading({ hours: exact(['gen2Hrs', 'gen2Hours', 'generator2Hours', 'generator2Hrs', 'starboardGenHrs', 'starboardGeneratorHours']) })].filter(Boolean) as LogReading[],
  };
}

/**
 * True for an EPIRB inspection row. Those rows are a calendar obligation, so no engine
 * meter, hour interval or hour reading ever applies to them.
 */
function isEpirbRow(row: MaintenanceRow): boolean {
  return /epirb/i.test(`${row.system} ${row.item} ${row.title}`);
}

function parseIntervals(value: string) {
  const text = normalize(value);
  const hoursMatch = text.match(/(?:every|each|after)?\s*(\d+(?:\.\d+)?)\s*(?:engine\s*)?(?:hours?|hrs?)/);
  const calendarMatch = text.match(/(?:every|each|after)?\s*(\d+(?:\.\d+)?)?\s*(day|week|month|quarter|year)s?/);
  const calendarIntervalDays = calendarMatch ? Math.round((Number(calendarMatch[1] || 1)) * ({ day: 1, week: 7, month: 30, quarter: 91, year: 365 } as Record<string, number>)[calendarMatch[2]]) : null;
  return { hours: hoursMatch ? Number(hoursMatch[1]) : null, calendarIntervalDays };
}

function meterFor(row: MaintenanceRow, settings: ServiceSetting[]): { meter: ForecastMeter; label: string } {
  const saved = settingForRow(row, settings);
  if (saved?.meter) {
    const meter = saved.meter.trim().toLowerCase();
    if (meter === 'port' || meter === 'starboard' || meter === 'generator1' || meter === 'generator2') {
      return { meter, label: meter === 'port' ? 'Port engine' : meter === 'starboard' ? 'Starboard engine' : meter === 'generator1' ? 'Generator 1' : 'Generator 2' };
    }
  }
  const text = normalize([row.system, row.item, row.title, row.notes].join(' '));
  const side = normalize(row.side || '');
  if (text.includes('generator 2') || text.includes('generator2') || text.includes('second generator') || (text.includes('generator') && (side.includes('starboard') || side.includes('stbd')))) return { meter: 'generator2', label: 'Generator 2' };
  if (text.includes('generator 1') || text.includes('generator1') || text.includes('first generator') || (text.includes('generator') && side.includes('port'))) return { meter: 'generator1', label: 'Generator 1' };
  if (text.includes('generator')) return { meter: null, label: 'Generator meter not identified' };
  if (side.includes('port') || text.includes('port engine')) return { meter: 'port', label: 'Port engine' };
  if (side.includes('starboard') || side.includes('stbd') || text.includes('starboard engine')) return { meter: 'starboard', label: 'Starboard engine' };
  if (text.includes('transmission') && text.includes('port')) return { meter: 'port', label: 'Associated port engine meter' };
  if (text.includes('transmission') && (text.includes('starboard') || text.includes('stbd'))) return { meter: 'starboard', label: 'Associated starboard engine meter' };
  if (text.includes('main engine') && !text.includes('both')) return { meter: null, label: 'Select associated engine meter' };
  return { meter: null, label: 'No component meter selected' };
}

function serviceBaseline(event: ServiceEvent | null, readings: LogReading[]) {
  if (event?.hours != null && String(event.hours).trim() !== '') {
    const numeric = Number(String(event.hours).replace(/,/g, ''));
    if (Number.isFinite(numeric) && numeric >= 0) return { baselineHours: numeric, baselineRange: null as [number, number] | null, label: 'Recorded at service.' };
  }
  const sameDay = event ? readings.filter((reading) => reading.date === day(event.date)) : [];
  if (!sameDay.length) return { baselineHours: null, baselineRange: null, label: 'No valid service baseline.' };
  return { baselineHours: sameDay[0].hours, baselineRange: null as [number, number] | null, label: `Captain’s Log — ${sameDay[0].date}.` };
}

function addDaysISO(value: string, days: number) {
  const date = dateValue(value);
  date.setUTCDate(date.getUTCDate() + Math.max(0, Math.ceil(days)));
  return date.toISOString().slice(0, 10);
}

function forecastFor(row: MaintenanceRow, allRows: MaintenanceRow[], logs: CloudRecordMetadata[], settings: ServiceSetting[]): ServiceForecast {
  const savedSetting = settingForRow(row, settings);
  const intervalText = row.interval.trim() || [savedSetting?.hourInterval ? `Every ${savedSetting.hourInterval} hours` : '', savedSetting?.calendarIntervalDays ? `Every ${savedSetting.calendarIntervalDays} days` : ''].filter(Boolean).join(' and ');
  const parsedInterval = parseIntervals(intervalText);
  // EPIRB is a calendar inspection: monthly by definition, never counted in engine hours.
  // A saved hour interval or a stray reading on such a row is ignored so the card can
  // only ever say "due this month", never "due in N engine hours".
  const calendarOnly = isEpirbRow(row);
  const interval = {
    hours: calendarOnly ? null : savedSetting?.hourInterval ?? parsedInterval.hours,
    calendarIntervalDays: savedSetting?.calendarIntervalDays ?? parsedInterval.calendarIntervalDays,
  };
  const { meter, label: meterLabel } = meterFor(row, settings);
  const lastService = latestServiceForItem(row, allRows);
  const readings = logs.filter((log) => normalize(log.vessel) === normalize(row.boat)).flatMap((log) => meter ? meterValues(log)[meter] : []).sort((a, b) => a.date.localeCompare(b.date));
  const baseline = serviceBaseline(lastService, readings);
  const baselineReading = readings.find((reading) => lastService && reading.date === day(lastService.date));
  if (baselineReading?.range) {
    baseline.baselineHours = null;
    baseline.baselineRange = baselineReading.range;
    baseline.label = `Service-day log hours: ${baselineReading.range[0]}-${baselineReading.range[1]}.`;
  }
  const postService = lastService ? readings.filter((reading) => reading.date >= day(lastService.date)) : [];
  const latest = readings[readings.length - 1] ?? null;
  const currentDate = hawaiiToday();
  const stale = Boolean(latest && Math.round((dateValue(currentDate).getTime() - dateValue(latest.date).getTime()) / 86400000) > 14);
  const nextServiceHours = interval.hours != null && baseline.baselineHours != null ? baseline.baselineHours + interval.hours : null;
  const latestUpper = latest?.range?.[1] ?? latest?.hours ?? null;
  const hoursRemaining = nextServiceHours != null && latestUpper != null ? nextServiceHours - latestUpper : nextServiceHours != null && baseline.baselineHours != null ? interval.hours : null;
  const validProgress = postService.length >= 2 && postService.every((reading, index) => index === 0 || reading.hours >= postService[index - 1].hours);
  const accumulated = validProgress && postService.length >= 2 ? postService[postService.length - 1].hours - postService[0].hours : null;
  const elapsedDays = validProgress && postService.length >= 2 ? Math.max(1, Math.round((dateValue(postService[postService.length - 1].date).getTime() - dateValue(postService[0].date).getTime()) / 86400000)) : 0;
  const averageDailyUsage = accumulated != null && accumulated > 0 ? accumulated / elapsedDays : accumulated === 0 ? 0 : null;
  const estimatedDueDate = latest && hoursRemaining != null && hoursRemaining <= 0 ? currentDate : latest && averageDailyUsage && averageDailyUsage > 0 && hoursRemaining != null ? addDaysISO(latest.date, hoursRemaining / averageDailyUsage) : null;
  const calendarDueDate = lastService && interval.calendarIntervalDays ? addDaysISO(day(lastService.date), interval.calendarIntervalDays) : null;
  const manualDueDate = row.due ? day(row.due) : null;
  const effectiveDueDate = [estimatedDueDate, calendarDueDate, manualDueDate].filter(Boolean).sort()[0] ?? null;
  const dueKind = estimatedDueDate && calendarDueDate ? 'both' : estimatedDueDate ? hoursRemaining != null && hoursRemaining <= 0 ? 'due-now' : 'estimated' : calendarDueDate ? 'calendar' : interval.hours != null ? 'hours' : 'unavailable';
  const hasBaseline = baseline.baselineHours != null || baseline.baselineRange != null;
  const status = hoursRemaining != null && hoursRemaining < 0 ? 'overdue' : hoursRemaining != null && hoursRemaining === 0 ? 'due-now' : !meter || !lastService || !hasBaseline ? 'unavailable' : !validProgress && postService.length > 1 ? 'invalid-baseline' : interval.hours != null && postService.length < 2 ? 'not-enough-history' : averageDailyUsage === 0 ? 'zero-usage' : 'ready';
  const message = status === 'not-enough-history' ? 'Not enough usage history' : status === 'zero-usage' ? 'Average usage is zero' : status === 'invalid-baseline' ? 'Meter readings are inconsistent' : status === 'unavailable' ? (!intervalText ? 'Set service interval.' : 'Hours unavailable') : '';
  return { rowId: row.id, intervalText, intervalHours: interval.hours, calendarIntervalDays: interval.calendarIntervalDays, meter, meterLabel, lastService, baselineHours: baseline.baselineHours, baselineRange: baseline.baselineRange, baselineLabel: baseline.label, latestHours: latest?.hours ?? null, latestRange: latest?.range ?? null, latestReadingDate: latest?.date ?? '', latestReadingSource: latest?.sourceUrl ?? '', nextServiceHours, hoursRemaining, averageDailyUsage, estimatedDueDate, calendarDueDate, manualDueDate, effectiveDueDate, dueKind, stale, status, message };
}

/**
 * The recognized meter readings for one vessel, oldest first, read with the same keys
 * and the same start/end range handling the forecast uses. The "What's Due?" screen
 * reuses this so its source line and baseline agree with the forecast beside it.
 */
export async function loadVesselMeterReadings(vessel: string): Promise<MeterReadings> {
  const logs = await loadAllCaptainLogs();
  const meters: MeterReadings = { port: [], starboard: [], generator1: [], generator2: [] };
  logs
    .filter((log) => normalize(log.vessel) === normalize(vessel))
    .forEach((log) => {
      const values = meterValues(log);
      (Object.keys(meters) as (keyof MeterReadings)[]).forEach((meter) => {
        meters[meter].push(...values[meter]);
      });
    });
  (Object.keys(meters) as (keyof MeterReadings)[]).forEach((meter) => {
    meters[meter].sort((left, right) => left.date.localeCompare(right.date));
  });
  return meters;
}

export async function loadServiceForecasts(rows: MaintenanceRow[], settings: ServiceSetting[] = []): Promise<Map<string, ServiceForecast>> {
  const logs = await loadAllCaptainLogs();
  const forecasts = new Map<string, ServiceForecast>();
  rows.filter((row) => Boolean(row.interval || row.lastServiced || row.lastServiceHours || settingForRow(row, settings))).forEach((row) => forecasts.set(row.id, forecastFor(row, rows, logs, settings)));
  return forecasts;
}
