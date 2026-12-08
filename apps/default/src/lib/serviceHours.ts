import { loadAllCaptainLogs, type CloudRecordMetadata } from '@/lib/logLibraryCloud';
import { isRecorded } from '@/lib/engineData';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import type { ServiceEvent } from '@/lib/serviceHistory';

export type LinkedHourReading = {
  value: string;
  label: string;
  logDate: string;
  sourceUrl: string;
  meter: string;
};

type LogForm = Record<string, unknown>;

type ServiceEventWithRow = {
  event: ServiceEvent;
  row: MaintenanceRow;
};

const normalize = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ');
const sourceUrl = (log: CloudRecordMetadata) => `https://www.taskade.com/d/TjPzMUKZ83vUSiVf#node-${log.nodeId}`;

function parseForm(log: CloudRecordMetadata): LogForm {
  try {
    const parsed = JSON.parse(log.completeFormData || '{}') as unknown;
    return parsed && typeof parsed === 'object' ? parsed as LogForm : {};
  } catch {
    return {};
  }
}

function valueOf(form: LogForm, names: string[]): string {
  const keys = new Map(Object.keys(form).map((key) => [normalize(key), key]));
  for (const name of names) {
    const key = keys.get(normalize(name));
    if (key) {
      const value = form[key];
      if (value != null && isRecorded(String(value))) return String(value).trim();
    }
  }
  return '';
}

function readingFor(form: LogForm, exactNames: string[], startNames: string[], endNames: string[], label: string, log: CloudRecordMetadata): LinkedHourReading | null {
  const exact = valueOf(form, exactNames);
  const start = valueOf(form, startNames);
  const end = valueOf(form, endNames);
  if (exact) return { value: exact, label: `Captain’s Log — ${log.logDate.slice(0, 10)}`, logDate: log.logDate.slice(0, 10), sourceUrl: sourceUrl(log), meter: label };
  if (start || end) return { value: [start, end].filter(Boolean).join('–'), label: 'Service-day log hours', logDate: log.logDate.slice(0, 10), sourceUrl: sourceUrl(log), meter: label };
  return null;
}

function componentScope(event: ServiceEvent, row: MaintenanceRow): 'port' | 'starboard' | 'generator1' | 'generator2' | 'vessel' | 'unknown' {
  const text = normalize([event.component, event.equipment, event.serviceType, event.workPerformed, row.title, row.item, row.side || ''].join(' '));
  const side = normalize(row.side || '');
  if (text.includes('generator 2') || text.includes('generator2') || text.includes('second generator') || side.includes('starboard') && text.includes('generator')) return 'generator2';
  if (text.includes('generator 1') || text.includes('generator1') || text.includes('first generator') || side.includes('port') && text.includes('generator')) return 'generator1';
  if (text.includes('generator')) return 'unknown';
  if (text.includes('port') || side.includes('port')) return 'port';
  if (text.includes('starboard') || text.includes('stbd') || side.includes('starboard')) return 'starboard';
  if (text.includes('engine') || text.includes('generator') || text.includes('zinc') || text.includes('anode')) return 'vessel';
  return 'vessel';
}

function readingsForLog(log: CloudRecordMetadata, scope: ReturnType<typeof componentScope>): LinkedHourReading[] {
  const form = parseForm(log);
  const port = readingFor(form, ['portEngHrs', 'portHours', 'portEngineHours', 'engineHoursPort', 'portEngineHour', 'portHrs'], ['portEngHrsStart', 'portEngineHoursStart', 'portHoursStart'], ['portEngHrsEnd', 'portEngineHoursEnd', 'portHoursEnd'], 'Port engine', log);
  const starboard = readingFor(form, ['stbdEngHrs', 'starboardHours', 'starboardEngineHours', 'engineHoursStarboard', 'stbdHours', 'starboardHrs'], ['stbdEngHrsStart', 'starboardHoursStart', 'starboardEngineHoursStart'], ['stbdEngHrsEnd', 'starboardHoursEnd', 'starboardEngineHoursEnd'], 'Starboard engine', log);
  const generator1 = readingFor(form, ['gen1Hrs', 'gen1Hours', 'generator1Hours', 'generator1Hrs', 'genHrs', 'generatorHours', 'genHours', 'portGenHrs', 'portGeneratorHours'], ['gen1HrsStart', 'gen1HoursStart', 'generator1HoursStart', 'genHrsStart'], ['gen1HrsEnd', 'gen1HoursEnd', 'generator1HoursEnd', 'genHrsEnd'], 'Generator 1', log);
  const generator2 = readingFor(form, ['gen2Hrs', 'gen2Hours', 'generator2Hours', 'generator2Hrs', 'starboardGenHrs', 'starboardGeneratorHours'], ['gen2HrsStart', 'gen2HoursStart', 'generator2HoursStart'], ['gen2HrsEnd', 'gen2HoursEnd', 'generator2HoursEnd'], 'Generator 2', log);
  if (scope === 'port') return port ? [port] : [];
  if (scope === 'starboard') return starboard ? [starboard] : [];
  if (scope === 'generator1') return generator1 ? [generator1] : [];
  if (scope === 'generator2') return generator2 ? [generator2] : [];
  if (scope === 'vessel') return [port, starboard].filter((reading): reading is LinkedHourReading => Boolean(reading));
  return [];
}

export async function linkServiceEventsToCaptainLogs(items: ServiceEventWithRow[]): Promise<Map<string, LinkedHourReading[]>> {
  const logs = await loadAllCaptainLogs();
  const byDate = new Map<string, CloudRecordMetadata>();
  logs.forEach((log) => byDate.set(`${normalize(log.vessel)}|${log.logDate.slice(0, 10)}`, log));
  const linked = new Map<string, LinkedHourReading[]>();
  items.forEach(({ event, row }) => {
    if (event.hours) return;
    const log = byDate.get(`${normalize(event.boat)}|${event.date}`);
    if (!log) {
      linked.set(event.id, []);
      return;
    }
    linked.set(event.id, readingsForLog(log, componentScope(event, row)));
  });
  return linked;
}
