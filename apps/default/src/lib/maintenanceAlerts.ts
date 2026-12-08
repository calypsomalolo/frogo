import { hawaiiToday, shiftDay } from '@/lib/maintenanceBriefingRules';
import { loadEpirbRegistrations } from '@/lib/complianceEquipment';
import { getRenewalAdvanceDays } from '@/stores/epirbRenewalSettingsStore';
import {
  loadCalendarEvents,
  loadWorkOrders,
  occurrenceComputedStatus,
  workOrderComputedStatus,
  RECURRENCE_LABELS,
  type CalendarEventRow,
  type CalendarItem,
  type RecurrenceType,
} from '@/lib/maintenanceCalendar';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

const COMING_UP_LIMIT = 5;
const LOOKAHEAD_DAYS = 540;
const RECURRING: RecurrenceType[] = ['daily', 'weekly', 'monthly', 'quarterly', 'annually', 'custom'];

export type MaintenanceAlertBuckets = {
  todayISO: string;
  tomorrowISO: string;
  overdue: CalendarItem[];
  dueTomorrow: CalendarItem[];
  comingUp: CalendarItem[];
  comingUpTotal: number;
  hasOverflow: boolean;
};

const dayOf = (value: string) => value.slice(0, 10);

export function isNoiseTitle(title: string) {
  const text = title.toLowerCase();
  return text.startsWith('archived duplicate import summary') || text.includes('duplicate import') || text.includes('archived summary');
}

function isActiveStatus(status: CalendarItem['computedStatus']) {
  return status !== 'completed' && status !== 'cancelled';
}

export function priorityRank(priority: string) {
  const value = priority.toLowerCase();
  if (value === 'critical') return 0;
  if (value === 'high') return 1;
  if (value === 'medium') return 2;
  if (value === 'low') return 3;
  return 4;
}

function advanceHawaii(iso: string, type: RecurrenceType, interval: number): string {
  const step = Math.max(1, interval || 1);
  if (type === 'weekly') return shiftDay(iso, step * 7);
  if (type === 'daily' || type === 'custom') return shiftDay(iso, step);
  const [year, month, date] = iso.split('-').map(Number);
  const cursor = new Date(Date.UTC(year, month - 1, date, 12, 0, 0));
  if (type === 'monthly') cursor.setUTCMonth(cursor.getUTCMonth() + step);
  else if (type === 'quarterly') cursor.setUTCMonth(cursor.getUTCMonth() + step * 3);
  else if (type === 'annually') cursor.setUTCFullYear(cursor.getUTCFullYear() + step);
  else cursor.setUTCDate(cursor.getUTCDate() + step);
  return cursor.toISOString().slice(0, 10);
}

function eventDatesInRange(event: CalendarEventRow, fromISO: string, toISO: string): string[] {
  const anchor = dayOf(event.date);
  if (!anchor) return [];
  const isRecurring = RECURRING.includes(event.recurrence);
  if (!isRecurring) {
    const inRange = anchor >= fromISO && anchor <= toISO;
    return inRange ? [anchor] : [];
  }
  const seriesEnd = event.recurrenceEnd ? dayOf(event.recurrenceEnd) : '';
  const dates: string[] = [];
  let cursor = anchor;
  let count = 0;
  while (count < 2500) {
    const pastEnd = Boolean(seriesEnd) && cursor > seriesEnd;
    const pastWindow = cursor > toISO;
    if (pastEnd || pastWindow) break;
    const inWindow = cursor >= fromISO;
    if (inWindow) dates.push(cursor);
    cursor = advanceHawaii(cursor, event.recurrence, event.recurrenceInterval);
    count += 1;
  }
  return dates;
}

export function eventToAlert(event: CalendarEventRow, dateISO: string, todayISO: string): CalendarItem | null {
  if (isNoiseTitle(event.title)) return null;
  const computedStatus = occurrenceComputedStatus(event, dateISO, todayISO);
  if (!isActiveStatus(computedStatus)) return null;
  const isRecurring = RECURRING.includes(event.recurrence);
  return {
    key: isRecurring ? `${event.id}::${dateISO}` : event.id,
    source: 'event',
    seriesId: event.id,
    title: event.title,
    boat: event.boat,
    category: event.category,
    priority: event.priority,
    employee: event.employee,
    location: event.location,
    description: event.description,
    dateISO,
    startTime: event.startTime,
    endTime: event.endTime,
    allDay: event.allDay,
    workOrderId: event.workOrderId,
    recurrenceLabel: isRecurring ? RECURRENCE_LABELS[event.recurrence] : event.recurrence === 'enginehours' ? RECURRENCE_LABELS.enginehours : '',
    computedStatus,
    attachments: event.attachments,
    isBaseOccurrence: dateISO === dayOf(event.date),
    event,
  };
}

export function workOrderToAlert(row: MaintenanceRow, todayISO: string): CalendarItem | null {
  if (!row.due || isNoiseTitle(row.title) || isNoiseTitle(row.item)) return null;
  const dateISO = dayOf(row.due);
  const computedStatus = workOrderComputedStatus(row, todayISO);
  if (!isActiveStatus(computedStatus)) return null;
  return {
    key: `wo-${row.id}`,
    source: 'workorder',
    seriesId: row.id,
    title: row.item || row.title,
    boat: row.boat || 'Fleet',
    category: row.system,
    priority: row.priority,
    employee: row.person,
    location: '',
    description: row.notes,
    dateISO,
    startTime: '',
    endTime: '',
    allDay: true,
    workOrderId: row.id,
    recurrenceLabel: '',
    computedStatus,
    attachments: [],
    isBaseOccurrence: true,
    workOrder: row,
  };
}

/**
 * Configurable advance-notice windows for EPIRB registration renewal, in days.
 * Defaults are 90, 60 and 30; a future settings surface can override this list.
 * Renewal obligations are DISTINCT from monthly inspections and from battery/HRU
 * replacement, and never use engine hours.
 */
export const EPIRB_RENEWAL_ADVANCE_DAYS = [90, 60, 30] as const;
/** The operator-configurable notice windows, read live (defaults above). */
const advanceDays = () => getRenewalAdvanceDays();

const BOAT_ID_TO_LABEL: Record<string, string> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

/**
 * Builds renewal-reminder alerts, one per advance window per registration that
 * actually records an expiration date. A registration without a recorded expiry
 * is NOT assigned a date (never fabricated), so it generates no renewal alert.
 */
export async function loadEpirbRenewalAlerts(todayISO: string): Promise<CalendarItem[]> {
  const registrations = await loadEpirbRegistrations('');
  const items: CalendarItem[] = [];
  for (const registration of registrations) {
    const expiry = registration.expirationDate;
    if (!isRealDate(expiry)) continue;
    const boat = BOAT_ID_TO_LABEL[registration.vessel.toLowerCase()] || registration.vessel || 'Fleet';
    const identity = registration.hexId
      ? ` · HEX ${registration.hexId}`
      : registration.model
        ? ` · ${registration.manufacturer ? `${registration.manufacturer} ` : ''}${registration.model}`
        : '';
    // Group the reminder dates by their meaning, relative to today:
    //   - expired: the expiry itself is already in the past.
    //   - insideWindow: expiry is still upcoming, but we are now inside the
    //     final 30-day notice window (so the 90/60/30 notice dates have all
    //     passed yet the registration is NOT expired).
    //   - upcoming: at least one notice date is still in the future.
    // Each registration yields exactly ONE item (the most relevant), so a
    // vessel with several beacons keeps its obligations distinct while a single
    // beacon never double-notifies.
    const notices = advanceDays();
    const isExpired = expiry < todayISO;

    const upcoming = notices.map((advance) => ({
      advance,
      dateISO: shiftDay(expiry, -advance),
    })).filter((w) => w.dateISO >= todayISO).sort((a, b) => a.dateISO.localeCompare(b.dateISO));

    const finalNotice = shiftDay(expiry, -(notices.length > 0 ? Math.min(...notices) : 30));
    const window = isExpired
      ? { advance: 30, dateISO: todayISO, lapsed: true }
      : upcoming.length > 0
        ? upcoming[0] // earliest upcoming reminder
        : { advance: 30, dateISO: finalNotice, imminent: true };

    const dateISO = window.dateISO;
    const isLapsed = 'lapsed' in window && window.lapsed;
    const isImminent = 'imminent' in window && window.imminent;
    const priority = isLapsed || isImminent ? 'High' : window.advance <= 30 ? 'High' : window.advance <= 60 ? 'Medium' : 'Low';
    const description = isLapsed
      ? `Registration expired ${expiry}. Renewal is past due.`
      : isImminent
        ? `Registration expires ${expiry}. Renewal is due within 30 days.`
        : `Registration expires ${expiry}.`;
    items.push({
      key: `renewal-${registration.vessel}-${registration.hexId || registration.model || 'unidentified'}-${window.advance}`,
      source: 'renewal',
      seriesId: `renewal-${registration.vessel}-${registration.hexId || registration.model || 'unidentified'}`,
      title: `EPIRB registration renewal${identity}`,
      boat,
      category: 'Registration renewal',
      priority,
      employee: '',
      location: '',
      description,
      dateISO,
      startTime: '',
      endTime: '',
      allDay: true,
      workOrderId: '',
      recurrenceLabel: '',
      computedStatus: isLapsed ? 'overdue' : 'scheduled',
      attachments: [],
      isBaseOccurrence: true,
    });
  }
  return items.sort(sortAlerts);
}

function isRealDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

function sortAlerts(a: CalendarItem, b: CalendarItem) {
  return a.dateISO.localeCompare(b.dateISO) || priorityRank(a.priority) - priorityRank(b.priority) || (a.startTime || '').localeCompare(b.startTime || '') || a.title.localeCompare(b.title);
}

export function selectMaintenanceAlerts(items: CalendarItem[], todayISO: string): MaintenanceAlertBuckets {
  const tomorrowISO = shiftDay(todayISO, 1);
  const overdue = items.filter((item) => item.dateISO < todayISO).sort(sortAlerts);
  const dueTomorrow = items.filter((item) => item.dateISO === tomorrowISO).sort(sortAlerts);
  const later = items.filter((item) => item.dateISO > tomorrowISO).sort(sortAlerts);
  const comingUpTotal = later.length;
  const comingUpLimitReached = comingUpTotal > COMING_UP_LIMIT;
  const dueOverflow = dueTomorrow.length > 8;
  return {
    todayISO,
    tomorrowISO,
    overdue,
    dueTomorrow,
    comingUp: later.slice(0, COMING_UP_LIMIT),
    comingUpTotal,
    hasOverflow: comingUpLimitReached || dueOverflow,
  };
}

export type MaintenanceItemsSnapshot = {
  todayISO: string;
  tomorrowISO: string;
  rangeEndISO: string;
  items: CalendarItem[];
  events: CalendarEventRow[];
  workOrders: MaintenanceRow[];
};

/** Shared loader: builds the active (non-completed, non-cancelled, non-noise) calendar items in [tomorrow, today + rangeDays], plus any overdue one-off events, plus every overdue-or-open work order with a due date. Callers slice this into whatever window they need. */
export async function loadMaintenanceItems(now: Date, rangeDays: number): Promise<MaintenanceItemsSnapshot> {
  const todayISO = hawaiiToday(now);
  const tomorrowISO = shiftDay(todayISO, 1);
  const rangeEndISO = shiftDay(todayISO, rangeDays);
  const [events, workOrders] = await Promise.all([loadCalendarEvents(), loadWorkOrders()]);
  const linkedWorkOrderIds = new Set(events.map((event) => event.workOrderId).filter(Boolean));
  const items: CalendarItem[] = [];
  const renewalItems = await loadEpirbRenewalAlerts(todayISO);
  for (const renewal of renewalItems) items.push(renewal);
  for (const event of events) {
    if (event.recurrence === 'none') {
      const anchor = dayOf(event.date);
      if (anchor && anchor < todayISO) {
        const pastItem = eventToAlert(event, anchor, todayISO);
        if (pastItem) items.push(pastItem);
      }
    }
    for (const dateISO of eventDatesInRange(event, tomorrowISO, rangeEndISO)) {
      const item = eventToAlert(event, dateISO, todayISO);
      if (item) items.push(item);
    }
  }
  for (const row of workOrders) {
    if (linkedWorkOrderIds.has(row.id)) continue;
    const item = workOrderToAlert(row, todayISO);
    if (item) items.push(item);
  }
  return { todayISO, tomorrowISO, rangeEndISO, items, events, workOrders };
}

export async function loadMaintenanceAlerts(now: Date = new Date()): Promise<MaintenanceAlertBuckets> {
  const { todayISO, items } = await loadMaintenanceItems(now, LOOKAHEAD_DAYS);
  return selectMaintenanceAlerts(items, todayISO);
}

export function formatAlertDate(iso: string) {
  if (!iso) return 'Date not set';
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${iso}T12:00:00Z`));
}

export function alertTimeLabel(item: CalendarItem) {
  if (item.allDay) return '';
  return item.startTime || '';
}

export type MaintenanceBriefingSentence = {
  key: string;
  before: string;
  itemLabel: string;
  after: string;
  item: CalendarItem;
};

export type MaintenanceBriefing = {
  sentences: MaintenanceBriefingSentence[];
  isEmpty: boolean;
};

const TERM_HINTS: { match: RegExp; hint: string }[] = [
  { match: /epirb/i, hint: 'emergency beacon' },
  { match: /\bcoi\b/i, hint: 'Certificate of Inspection' },
  { match: /\bro system\b/i, hint: 'water maker' },
  { match: /racor/i, hint: 'fuel filter' },
  { match: /genset/i, hint: 'generator' },
];

const SAFETY_TITLE = /safety|epirb|life ?raft|life ?jacket|life ?ring|flare|fire|extinguish|bilge alarm|man overboard|first aid|emergency|steering|rudder|gate|rail|watertight|alarm/i;

function isSafetyTitle(title: string) {
  return SAFETY_TITLE.test(title || '');
}

function termHint(title: string): string {
  const found = TERM_HINTS.find((entry) => entry.match.test(title || ''));
  return found ? ` (${found.hint})` : '';
}

function possessive(boat: string) {
  if (!boat || boat === 'Fleet') return 'The fleet';
  return `${boat}'s`;
}

function itemLabelFor(item: CalendarItem) {
  return `${possessive(item.boat)} ${item.title || 'maintenance item'}${termHint(item.title)}`;
}

function relativeDayPhrase(dateISO: string, todayISO: string) {
  const diff = Math.round((new Date(`${dateISO}T12:00:00Z`).getTime() - new Date(`${todayISO}T12:00:00Z`).getTime()) / 86400000);
  if (diff <= 0) return 'today';
  if (diff === 1) return 'tomorrow';
  if (diff <= 6) return new Intl.DateTimeFormat('en-US', { weekday: 'long' }).format(new Date(`${dateISO}T12:00:00Z`));
  return formatAlertDate(dateISO);
}

export function buildMaintenanceBriefing(buckets: MaintenanceAlertBuckets): MaintenanceBriefing {
  const sentences: MaintenanceBriefingSentence[] = [];
  const overdueSorted = [...buckets.overdue].sort((a, b) => {
    const safetyDiff = (isSafetyTitle(a.title) ? 0 : 1) - (isSafetyTitle(b.title) ? 0 : 1);
    if (safetyDiff !== 0) return safetyDiff;
    const priorityDiff = priorityRank(a.priority) - priorityRank(b.priority);
    if (priorityDiff !== 0) return priorityDiff;
    return a.dateISO.localeCompare(b.dateISO);
  });

  if (overdueSorted.length > 0) {
    const top = overdueSorted[0];
    const extra = overdueSorted.length - 1;
    const tail = extra > 0 ? `, along with ${extra} other overdue item${extra === 1 ? '' : 's'}` : '';
    const safety = isSafetyTitle(top.title);
    sentences.push({
      key: `overdue-${top.key}`,
      before: '',
      itemLabel: itemLabelFor(top),
      after: safety ? ` is overdue and safety related, so it needs attention now${tail}.` : ` is overdue and still needs to be completed${tail}.`,
      item: top,
    });
  }

  if (buckets.dueTomorrow.length > 0) {
    const top = buckets.dueTomorrow[0];
    const extra = buckets.dueTomorrow.length - 1;
    const tail = extra > 0 ? `, plus ${extra} more item${extra === 1 ? '' : 's'} due tomorrow` : '';
    sentences.push({
      key: `tomorrow-${top.key}`,
      before: sentences.length > 0 ? 'Also, ' : '',
      itemLabel: itemLabelFor(top),
      after: ` is due tomorrow${tail}.`,
      item: top,
    });
  }

  if (buckets.comingUp.length > 0) {
    const top = buckets.comingUp[0];
    sentences.push({
      key: `next-${top.key}`,
      before: sentences.length > 0 ? 'Looking ahead, ' : '',
      itemLabel: itemLabelFor(top),
      after: ` is scheduled for ${relativeDayPhrase(top.dateISO, buckets.todayISO)}.`,
      item: top,
    });
  }

  return { sentences, isEmpty: sentences.length === 0 };
}
