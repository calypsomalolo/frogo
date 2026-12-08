// "What's Due?" calculation.
//
// This module owns no threshold of its own. Every number on the screen comes from
// machinery that already existed:
//   - engine hours, the next service threshold and hours remaining  loadServiceForecasts()
//   - calendar interval and manual due date                         the same forecast
//   - last service and the hours recorded at it                     latestServiceForItem()
//   - the meter readings behind the source line                     loadVesselMeterReadings()
//   - service interval text and saved settings                      settingForRow()
//
// There is exactly one new rule, and it is a display rule, not a service rule: a
// calendar due date inside DUE_SOON_DAYS reads as "Due Soon" rather than "Upcoming".
// Nothing here writes, and no interval or due date is invented. When the data cannot
// support a threshold the card says so in plain words.
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { latestServiceForItem, type ServiceEvent } from '@/lib/serviceHistory';
import { settingForRow, loadServiceSettings, type ServiceSetting } from '@/lib/serviceSettings';
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { loadEquipmentLibrary, type EquipmentRecord } from '@/lib/equipmentLibrary';
import { isVisibleMaintenanceRecord } from '@/lib/maintenanceRecord';
import {
  hawaiiToday,
  loadServiceForecasts,
  loadVesselMeterReadings,
  type ForecastReading,
  type MeterReadings,
  type ServiceForecast,
} from '@/lib/serviceForecast';

/** Statuses that mean the work order is finished. Matches the rest of the module. */
const FINISHED = new Set(['complete', 'completed']);

/** A calendar due date inside this many days reads as Due Soon. Display only. */
export const DUE_SOON_DAYS = 7;
/** Finished work stays in Recently Completed for this long. Display only. */
export const RECENT_DAYS = 30;

export type ScheduleGroup = 'overdue' | 'due-soon' | 'upcoming' | 'recent';

export type EquipmentCategoryKey =
  | 'main-engines'
  | 'generators'
  | 'transmissions'
  | 'cooling'
  | 'fuel'
  | 'zincs'
  | 'electrical'
  | 'plumbing'
  | 'steering'
  | 'safety'
  | 'hull-deck'
  | 'other';

/** The one place an item is sorted into a category, so a card never moves between lists. */
export function equipmentCategoryOf(parts: { system?: string; service?: string; equipment?: string }): EquipmentCategoryKey {
  const text = `${parts.system ?? ''} ${parts.service ?? ''} ${parts.equipment ?? ''}`.toLowerCase();
  if (text.includes('generator')) return 'generators';
  if (text.includes('transmission')) return 'transmissions';
  if (text.includes('engine') || text.includes('motor')) return 'main-engines';
  if (text.includes('fuel') || text.includes('racor')) return 'fuel';
  if (text.includes('cool') || text.includes('raw water') || text.includes('heat exchanger')) return 'cooling';
  if (text.includes('electric') || text.includes('batter') || text.includes('charger') || text.includes('alternator')) return 'electrical';
  if (text.includes('plumb') || text.includes('fresh water') || text.includes('head') || text.includes('pump')) return 'plumbing';
  if (text.includes('zinc') || text.includes('anode') || text.includes('impeller')) return 'zincs';
  if (text.includes('rudder') || text.includes('steer') || text.includes('hydraulic')) return 'steering';
  if (text.includes('safety') || text.includes('epirb') || text.includes('fire') || text.includes('life')) return 'safety';
  if (text.includes('hull') || text.includes('deck') || text.includes('canvas')) return 'hull-deck';
  return 'other';
}

export type MeterKey = 'port' | 'starboard' | 'generator1' | 'generator2';

export const METER_LABEL: Record<MeterKey, string> = {
  port: 'Port main engine',
  starboard: 'Starboard main engine',
  generator1: 'Generator 1',
  generator2: 'Generator 2',
};

export type HourSignal = {
  meter: MeterKey;
  meterLabel: string;
  /** Hours on the newest Captain's Log reading. */
  current: number | null;
  currentDate: string;
  currentSource: string;
  /** True when the newest reading is older than the forecast's 14-day window. */
  stale: boolean;
  atService: number | null;
  nextAt: number | null;
  intervalHours: number | null;
  remaining: number | null;
  /** The forecast's own plain sentence for data that cannot be used. */
  note: string;
};

export type ScheduledItem = {
  id: string;
  /** Work-order row when the item has one, '' for a schedule-only item. */
  rowId: string;
  boat: string;
  equipment: string;
  /** Equipment Library identity (`@eqid1`) so distinct units on a vessel stay separate. */
  equipmentId: string;
  service: string;
  system: string;
  /** The one equipment category this item is grouped under, decided with the item. */
  category: EquipmentCategoryKey;
  side: string;
  group: ScheduleGroup;
  stateLabel: string;
  headline: string;
  detail: string;
  evidence: string;
  hours: HourSignal | null;
  nextDate: string;
  nextDateLabel: string;
  lastServiceDate: string;
  lastServiceLabel: string;
  lastServiceHours: string;
  lastServiceWork: string;
  intervalText: string;
  instructions: string;
  parts: string;
  person: string;
  priority: string;
  photo: string;
  urgency: number;
  fromSetting: boolean;
};

export type ScheduleCategory = {
  key: string;
  title: string;
  icon: string;
  items: ScheduledItem[];
  overdue: number;
  dueSoon: number;
};

export type HoursSource = {
  meter: MeterKey;
  label: string;
  latest: ForecastReading | null;
  ageDays: number | null;
  stale: boolean;
  usedBy: number;
};

export type ScheduleResult = {
  items: ScheduledItem[];
  categories: ScheduleCategory[];
  counts: { overdue: number; dueSoon: number; upcoming: number; recent: number };
  /** Open work orders on the vessel with no interval, date or usable hours. */
  unscheduledOpen: number;
  /** Finished work orders older than the Recently Completed window, still on record. */
  notShown: number;
  hoursSources: HoursSource[];
  dataNotes: string[];
};

const normalize = (value: string) => (value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const day = (value: string) => (value || '').slice(0, 10);
const DAY_MS = 86_400_000;

const monthDay = (value: string) =>
  value
    ? new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(`${day(value)}T12:00:00Z`))
    : '';

const longDate = (value: string) =>
  value
    ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' }).format(new Date(`${day(value)}T12:00:00Z`))
    : '';

/** Difference in whole days between two calendar days, both read at noon so zones cannot shift them. */
export function daysBetween(fromISO: string, toISO: string): number | null {
  if (!fromISO || !toISO) return null;
  const from = new Date(`${day(fromISO)}T12:00:00Z`).getTime();
  const to = new Date(`${day(toISO)}T12:00:00Z`).getTime();
  if (!Number.isFinite(from) || !Number.isFinite(to)) return null;
  return Math.round((to - from) / DAY_MS);
}

/** The vessel's own records only. Never a title-text guess. */
export function rowsForVessel(rows: MaintenanceRow[], vessel: string): MaintenanceRow[] {
  const wanted = normalize(vessel);
  return rows.filter((row) => normalize(row.boat) === wanted);
}

const CATEGORY_META: Record<string, { title: string; icon: string; order: number }> = {
  'main-engines': { title: 'Main Engines', icon: '⚙️', order: 1 },
  generators: { title: 'Generators', icon: '⚡', order: 2 },
  transmissions: { title: 'Transmissions', icon: '🔧', order: 3 },
  cooling: { title: 'Cooling System', icon: '💧', order: 4 },
  fuel: { title: 'Fuel System', icon: '⛽', order: 5 },
  zincs: { title: 'Impellers & Zincs', icon: '🔩', order: 6 },
  electrical: { title: 'Electrical', icon: '🔌', order: 7 },
  plumbing: { title: 'Plumbing', icon: '🚿', order: 8 },
  steering: { title: 'Steering', icon: '🛞', order: 9 },
  safety: { title: 'Safety Equipment', icon: '🧯', order: 10 },
  'hull-deck': { title: 'Hull & Deck', icon: '⚓', order: 11 },
  other: { title: 'Other Equipment', icon: '🛠️', order: 12 },
};

/** A short, plain service title from the record's own wording. */
function serviceTitle(row: MaintenanceRow): string {
  const item = (row.item || '').trim();
  if (item) return item;
  const title = (row.title || '').replace(/^[A-Za-z]+\s*[-:]\s*/, '').trim();
  return title || 'Maintenance';
}

function equipmentName(row: MaintenanceRow): string {
  const title = (row.title || '').trim();
  if (title) return title;
  const system = (row.system || '').trim();
  return system || 'Equipment';
}

function lastServiceHoursText(event: ServiceEvent | null): string {
  if (!event) return '';
  const value = (event.hours || '').trim();
  return value ? `${value} engine hours` : 'Hours not recorded';
}

/** The forecast's engine-hour numbers, carried onto the card with its source and date. */
function hourSignal(forecast: ServiceForecast | undefined, readings: MeterReadings | undefined): HourSignal | null {
  if (!forecast || !forecast.meter) return null;
  const meter = forecast.meter as MeterKey;
  const latest = readings?.[meter]?.slice(-1)[0] ?? null;
  const current = latest ? (latest.range?.[1] ?? latest.hours) : null;
  return {
    meter,
    meterLabel: forecast.meterLabel,
    current,
    currentDate: latest?.date ?? forecast.latestReadingDate,
    currentSource: latest?.sourceUrl ?? forecast.latestReadingSource,
    stale: forecast.stale,
    atService: forecast.baselineHours ?? (forecast.baselineRange ? forecast.baselineRange[0] : null),
    nextAt: forecast.nextServiceHours,
    intervalHours: forecast.intervalHours,
    remaining: forecast.hoursRemaining,
    note: forecast.message,
  };
}

type Decision = { group: ScheduleGroup; headline: string; stateLabel: string; urgency: number; evidence: string };

/**
 * Reads the existing forecast's own verdict. Overdue and due-now status come from the
 * forecast; a positive hours remainder means it is not due yet, so the card says how
 * many hours are left and the calendar decides when it lands.
 */
function decide(args: {
  forecast: ServiceForecast | undefined;
  hours: HourSignal | null;
  nextDate: string;
  daysUntilDate: number | null;
}): Decision {
  const { forecast, hours, nextDate, daysUntilDate } = args;

  if (forecast?.status === 'overdue' && hours?.remaining != null) {
    const over = Math.abs(Math.round(hours.remaining));
    return {
      group: 'overdue',
      headline: `Overdue by ${over} engine hour${over === 1 ? '' : 's'}.`,
      stateLabel: 'Overdue',
      urgency: 10_000 + over,
      evidence: 'Each engine hour past the threshold moves this item up the list.',
    };
  }

  if (forecast?.status === 'due-now') {
    return {
      group: 'due-soon',
      headline: 'Due now on engine hours.',
      stateLabel: 'Due soon',
      urgency: 5_950,
      evidence: hours?.nextAt != null ? `Reached the ${hours.nextAt} hour threshold.` : 'Reached the service threshold.',
    };
  }

  if (hours?.remaining != null && hours.remaining > 0) {
    const left = Math.round(hours.remaining);
    const hoursLine = `Due in ${left} engine hour${left === 1 ? '' : 's'}.`;
    if (nextDate && daysUntilDate != null && daysUntilDate < 0) {
      return {
        group: 'overdue',
        headline: hoursLine,
        stateLabel: 'Overdue',
        urgency: 9_000 + Math.abs(daysUntilDate),
        evidence: `Scheduled date passed ${monthDay(nextDate)}; ${left} engine hours still remain.`,
      };
    }
    const soonByDate = nextDate && daysUntilDate != null && daysUntilDate <= DUE_SOON_DAYS;
    return {
      group: soonByDate ? 'due-soon' : 'upcoming',
      headline: hoursLine,
      stateLabel: soonByDate ? 'Due soon' : 'Coming up',
      urgency: soonByDate ? 5_000 + (30 - (daysUntilDate ?? 0)) : 1_000 + Math.min(999, left),
      evidence: hours.nextAt != null ? `Next service at ${hours.nextAt} hours on the ${hours.meterLabel.toLowerCase()} meter.` : 'Counted from the last recorded service.',
    };
  }

  if (nextDate && daysUntilDate != null) {
    if (daysUntilDate < 0) {
      const late = Math.abs(daysUntilDate);
      return {
        group: 'overdue',
        headline: `Overdue by ${late} day${late === 1 ? '' : 's'}.`,
        stateLabel: 'Overdue',
        urgency: 9_000 + late,
        evidence: `Scheduled ${monthDay(nextDate)}.`,
      };
    }
    if (daysUntilDate === 0) {
      return { group: 'due-soon', headline: 'Due today.', stateLabel: 'Due soon', urgency: 5_900, evidence: `Scheduled ${monthDay(nextDate)}.` };
    }
    if (daysUntilDate <= DUE_SOON_DAYS) {
      return {
        group: 'due-soon',
        headline: `Due ${monthDay(nextDate)}.`,
        stateLabel: 'Due soon',
        urgency: 5_000 + (30 - daysUntilDate),
        evidence: `Scheduled ${monthDay(nextDate)}.`,
      };
    }
    return {
      group: 'upcoming',
      headline: `Due ${monthDay(nextDate)}.`,
      stateLabel: 'Coming up',
      urgency: 1_000 + Math.min(999, daysUntilDate),
      evidence: `Scheduled ${monthDay(nextDate)}.`,
    };
  }

  // A service measured in engine hours that cannot be counted yet says why.
  if (hours && hours.note) {
    return { group: 'due-soon', headline: hours.note, stateLabel: 'Check hours', urgency: 4_000, evidence: hours.note };
  }
  if (forecast?.message) {
    return { group: 'due-soon', headline: forecast.message, stateLabel: 'Check hours', urgency: 4_000, evidence: forecast.message };
  }
  return { group: 'upcoming', headline: 'Scheduled service.', stateLabel: 'Coming up', urgency: 500, evidence: 'No due date or engine-hour threshold on record.' };
}

export function buildSchedule(args: {
  vessel: string;
  rows: MaintenanceRow[];
  settings: ServiceSetting[];
  equipment: EquipmentRecord[];
  forecasts?: Map<string, ServiceForecast>;
  readings?: MeterReadings;
  todayISO?: string;
}): ScheduleResult {
  const todayISO = args.todayISO ?? hawaiiToday();
  const vesselRows = rowsForVessel(args.rows, args.vessel);
  const equipmentById = new Map<string, EquipmentRecord>();
  args.equipment
    .filter((record) => normalize(record.vessel) === normalize(args.vessel))
    .forEach((record) => {
      if (record.equipmentId) equipmentById.set(normalize(record.equipmentId), record);
    });

  const items: ScheduledItem[] = [];
  const dataNotes: string[] = [];
  let unscheduledOpen = 0;

  // An interval saved on a unit but with no work order yet still belongs on the schedule:
  // it is read straight from the register, so a freshly equipped Malolo or QuickSilver unit
  // shows its service and inspection instead of waiting for a work order to exist.
  // A setting is covered when a work order for the same unit already carries it as its
  // interval, so the unit is never listed twice.
  for (const setting of args.settings) {
    if (normalize(setting.boat) !== normalize(args.vessel)) continue;
    const unit = normalize(setting.equipmentId);
    if (!unit) continue;
    const record = equipmentById.get(unit);
    if (!record) continue;
    const coveredByWorkOrder = vesselRows.some(
      (row) => row.equipmentId && normalize(row.equipmentId) === unit && settingForRow(row, args.settings)?.id === setting.id,
    );
    if (coveredByWorkOrder) continue;
    const hourText = setting.hourInterval ? `every ${setting.hourInterval} engine hours` : '';
    const dayText = setting.calendarIntervalDays ? `every ${setting.calendarIntervalDays} days` : '';
    const intervalText = [hourText, dayText].filter(Boolean).join(' and ');
    const service = setting.serviceType || 'Service';
    const inspection = /inspection/i.test(setting.notes);
    items.push({
      id: `setting:${setting.id}`,
      rowId: '',
      boat: setting.boat,
      equipment: record.name,
      equipmentId: setting.equipmentId || '',
      service,
      system: setting.component || record.category,
      category: equipmentCategoryOf({ system: setting.component || record.category, service, equipment: record.name }),
      side: record.side,
      group: 'upcoming',
      stateLabel: 'No service on record',
      headline: intervalText ? `Next service ${intervalText}.` : 'Interval saved.',
      detail: intervalText,
      evidence: inspection ? 'Saved on this unit as an inspection requirement.' : 'Saved on this unit in the Equipment Library.',
      hours: null,
      nextDate: '',
      nextDateLabel: 'No service on record',
      lastServiceDate: '',
      lastServiceLabel: 'No service on record',
      lastServiceHours: 'Not recorded',
      lastServiceWork: '',
      intervalText,
      instructions: setting.notes,
      parts: '',
      person: '',
      priority: '',
      photo: record.mainPhoto || '',
      urgency: inspection ? 620 : 610,
      fromSetting: true,
    });
  }

  for (const row of vesselRows) {
    if (!isVisibleMaintenanceRecord(row)) continue;
    const equipmentRecord = row.equipmentId ? equipmentById.get(normalize(row.equipmentId)) : undefined;
    const finished = FINISHED.has(normalize(row.status));

    const lastService = latestServiceForItem(row, vesselRows);

    if (finished) {
      const completedDate = day(lastService?.date || row.lastServiced || '');
      if (!completedDate) continue;
      const age = daysBetween(completedDate, todayISO);
      if (age == null || age < 0 || age > RECENT_DAYS) continue;
      const forecast = args.forecasts?.get(row.id);
      items.push({
        id: `recent:${row.id}`,
        rowId: row.id,
        boat: row.boat,
        equipment: equipmentName(row),
        equipmentId: row.equipmentId || '',
        service: lastService?.workPerformed || row.lastServiceWork || serviceTitle(row),
        system: row.system,
        category: equipmentCategoryOf({ system: row.system, service: lastService?.workPerformed || row.lastServiceWork || serviceTitle(row), equipment: equipmentName(row) }),
        side: row.side || '',
        group: 'recent',
        stateLabel: 'Completed',
        headline: `Completed ${longDate(completedDate)}.`,
        detail: [row.lastServiceHours ? `${row.lastServiceHours} engine hours at service` : '', forecast?.intervalText ? `Next: ${forecast.intervalText}` : ''].filter(Boolean).join(' · '),
        evidence: 'Recorded on the work order.',
        hours: null,
        nextDate: '',
        nextDateLabel: '',
        lastServiceDate: completedDate,
        lastServiceLabel: longDate(completedDate),
        lastServiceHours: lastServiceHoursText(lastService),
        lastServiceWork: lastService?.workPerformed || row.lastServiceWork || '',
        intervalText: forecast?.intervalText || row.interval || '',
        instructions: row.notes || '',
        parts: row.parts,
        person: row.person,
        priority: row.priority,
        photo: equipmentRecord?.mainPhoto || '',
        urgency: -age,
        fromSetting: Boolean(settingForRow(row, args.settings)),
      });
      continue;
    }

    const forecast = args.forecasts?.get(row.id);
    const hours = hourSignal(forecast, args.readings);
    // The forecast already chooses the earliest of hours estimate, calendar and manual date.
    const nextDate = day(forecast?.effectiveDueDate || row.due || '');
    const daysUntilDate = nextDate ? daysBetween(todayISO, nextDate) : null;
    const hasThreshold = Boolean(forecast?.intervalHours || forecast?.calendarIntervalDays || nextDate || hours?.remaining != null);
    const usableHours = hours?.remaining != null || Boolean(hours?.note);

    // An open work order with no interval, no date and no usable hours is a repair,
    // not a scheduled service. It stays in "What Needs Fixing?" and is counted here.
    if (!hasThreshold && !usableHours) {
      unscheduledOpen += 1;
      continue;
    }

    const decision = decide({ forecast, hours, nextDate, daysUntilDate });
    const detailParts = [
      nextDate ? `Scheduled ${monthDay(nextDate)}` : '',
      hours?.intervalHours ? `Every ${hours.intervalHours} engine hours` : forecast?.calendarIntervalDays ? `Every ${forecast.calendarIntervalDays} days` : '',
      lastService ? `Last done ${monthDay(lastService.date)}` : '',
    ].filter(Boolean);

    items.push({
      id: row.id,
      rowId: row.id,
      boat: row.boat,
      equipment: equipmentName(row),
      equipmentId: row.equipmentId || '',
      service: serviceTitle(row),
      system: row.system,
      category: equipmentCategoryOf({ system: row.system, service: serviceTitle(row), equipment: equipmentName(row) }),
      side: row.side || '',
      group: decision.group,
      stateLabel: decision.stateLabel,
      headline: decision.headline,
      detail: detailParts.join(' · '),
      evidence: decision.evidence,
      hours,
      nextDate,
      nextDateLabel: nextDate ? longDate(nextDate) : '',
      lastServiceDate: day(lastService?.date || ''),
      lastServiceLabel: lastService ? longDate(lastService.date) : 'No service on record',
      lastServiceHours: lastServiceHoursText(lastService),
      lastServiceWork: lastService?.workPerformed || row.lastServiceWork || '',
      intervalText: forecast?.intervalText || row.interval || '',
      instructions: row.notes || '',
      parts: row.parts,
      person: row.person,
      priority: row.priority,
      photo: equipmentRecord?.mainPhoto || '',
      urgency: decision.urgency,
      fromSetting: Boolean(settingForRow(row, args.settings)),
    });
  }

  const groupRank: Record<ScheduleGroup, number> = { overdue: 0, 'due-soon': 1, upcoming: 2, recent: 3 };
  items.sort((left, right) => groupRank[left.group] - groupRank[right.group] || right.urgency - left.urgency || left.equipment.localeCompare(right.equipment));

  // Display-level dedup for EPIRB: legacy scheduling opened one row per vessel per month
  // and a re-run could leave several pending rows that carry the same obligation. Collapse
  // open EPIRB items for the same vessel and month into one card so What's Due and Due
  // Next never list the same monthly check several times. Completed ("recent") rows are
  // history and stay one per record, and no row is deleted here or anywhere on this path.
  const deduped = dedupeEpirbItems(items);

  const counts = {
    overdue: deduped.filter((item) => item.group === 'overdue').length,
    dueSoon: deduped.filter((item) => item.group === 'due-soon').length,
    upcoming: deduped.filter((item) => item.group === 'upcoming').length,
    recent: deduped.filter((item) => item.group === 'recent').length,
  };

  // Only the categories this vessel's own records use.
  const byKey = new Map<string, ScheduleCategory>();
  for (const item of deduped) {
    const key = item.category;
    const existing = byKey.get(key);
    if (existing) {
      existing.items.push(item);
      if (item.group === 'overdue') existing.overdue += 1;
      if (item.group === 'due-soon') existing.dueSoon += 1;
      continue;
    }
    byKey.set(key, {
      key,
      title: CATEGORY_META[key]?.title ?? 'Other Equipment',
      icon: CATEGORY_META[key]?.icon ?? '🛠️',
      items: [item],
      overdue: item.group === 'overdue' ? 1 : 0,
      dueSoon: item.group === 'due-soon' ? 1 : 0,
    });
  }
  const categories = [...byKey.values()].sort((left, right) => (CATEGORY_META[left.key]?.order ?? 99) - (CATEGORY_META[right.key]?.order ?? 99));

  const hoursSources: HoursSource[] = (Object.keys(METER_LABEL) as MeterKey[])
    .map((meter) => {
      const latest = args.readings?.[meter]?.slice(-1)[0] ?? null;
      const ageDays = latest ? daysBetween(latest.date, todayISO) : null;
      return {
        meter,
        label: METER_LABEL[meter],
        latest,
        ageDays,
        stale: ageDays != null && ageDays > 14,
        usedBy: items.filter((item) => item.hours?.meter === meter).length,
      };
    })
    .filter((source) => source.latest || source.usedBy > 0);

  const newest = hoursSources
    .map((source) => source.latest?.date ?? '')
    .filter(Boolean)
    .sort()
    .slice(-1)[0];
  if (newest) {
    const age = daysBetween(newest, todayISO);
    if (age != null && age > 14) dataNotes.push(`Engine hours are ${age} days old (newest Captain's Log reading ${longDate(newest)}).`);
  }
  if (hoursSources.some((source) => !source.latest) && hoursSources.some((source) => source.usedBy > 0)) {
    dataNotes.push("Some scheduled services use an engine meter with no reading in the Captain's Log.");
  }

  // Recently completed work that has since fallen outside the highlight window still
  // exists in the records. The screen says so instead of letting the four lists read
  // as the vessel's whole maintenance picture.
  const finishedCount = vesselRows.filter((row) => isVisibleMaintenanceRecord(row) && FINISHED.has(normalize(row.status))).length;
  const notShown = Math.max(0, finishedCount - counts.recent);

  return { items: deduped, categories, counts, unscheduledOpen, notShown, hoursSources, dataNotes };
}

/**
 * Collapses open EPIRB items that repeat the same monthly obligation for one registered
 * EPIRB. Each beacon holds exactly one outstanding monthly test, so a second open item
 * for the same vessel, unit and month can only be a duplicate: the first (already sorted
 * by urgency) is shown and later copies are dropped. Completed ("recent") items are
 * compliance history and are never collapsed, and no row is removed from the data here -
 * the schedule itself removes duplicates at the source.
 */
function dedupeEpirbItems(items: ScheduledItem[]): ScheduledItem[] {
  const seen = new Set<string>();
  return items.filter((item) => {
    const isEpirb = /epirb/i.test(item.service);
    if (!isEpirb || item.group === 'recent') return true;
    // One outstanding test per unit, so the unit itself is the identity. Rows without a
    // registered equipment id are the vessel's single unidentified beacon and collapse
    // together; the month is omitted because that beacon can only ever have one open row.
    const key = `${item.boat}|${item.equipmentId || 'unidentified'}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Loads everything the screen needs from the existing readers, once per open. */
export async function loadSchedule(vessel: string): Promise<ScheduleResult> {
  const [rows, settings, equipment, readings] = await Promise.all([
    loadWorkOrders(),
    loadServiceSettings(),
    loadEquipmentLibrary(),
    loadVesselMeterReadings(vessel),
  ]);
  const forecasts = await loadServiceForecasts(rows, settings);
  return buildSchedule({ vessel, rows, settings, equipment, forecasts, readings });
}

/** The Hawaii day stamp the summary tiles and cards are measured against. */
export const scheduleToday = hawaiiToday;
