// Isolated, read-only maintenance history reader.
//
// This module composes the EXISTING read services and adds no writes of its own.
// FROGO's maintenance question handler reads history and open items through it;
// work-order creation still goes through the existing confirmation card.
//
// Read sources (all unmodified):
//   - loadWorkOrders()                 existing Fleet Maintenance records
//   - documentedServiceEvent()         existing completed-service interpretation
//   - loadMaintenanceItems()           existing active/overdue/upcoming items
//   - linkServiceEventsToCaptainLogs() existing read-only Captain's Log hour lookup
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { documentedServiceEvent, type ServiceEvent } from '@/lib/serviceHistory';
import { loadMaintenanceItems, type MaintenanceItemsSnapshot } from '@/lib/maintenanceAlerts';
import { linkServiceEventsToCaptainLogs, type LinkedHourReading } from '@/lib/serviceHours';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import type { CalendarItem } from '@/lib/maintenanceCalendar';

/** Shown whenever service hours cannot be verified from a record or a matching log. */
export const HOURS_NOT_RECORDED = 'Hours not recorded';

export type SupportedBoat = 'Calypso' | 'Malolo' | 'Quicksilver';

/** Where the displayed engine hours came from. 'unrecorded' means nothing was verifiable. */
export type HoursSource = 'recorded' | 'captains-log' | 'unrecorded';

export type MaintenanceHistoryQuery = {
  boat?: string;
  item?: string;
  from?: string;
  to?: string;
  limit?: number;
};

export type MaintenanceHistoryEntry = {
  /** Underlying Fleet Maintenance record id. */
  sourceRowId: string;
  /** Event identity as produced by the existing service-history interpreter. */
  eventId: string;
  boat: string;
  equipment: string;
  component: string;
  serviceType: string;
  /** YYYY-MM-DD as recorded by the maintenance record. Empty never occurs; such rows are rejected upstream. */
  date: string;
  workPerformed: string;
  person: string;
  notes: string;
  attachments: string;
  /** Hours exactly as recorded on the maintenance record, or HOURS_NOT_RECORDED. */
  hours: string;
  hoursSource: HoursSource;
  /** Captain's Log readings, only populated when the record had no hours of its own. */
  logHours: {
    value: string;
    label: string;
    meter: string;
    logDate: string;
    sourceUrl: string;
  }[];
};

export type OpenMaintenanceEntry = {
  /** Work-order row id when the item came from a work order, otherwise ''. */
  sourceRowId: string;
  /** Calendar item key from the existing alert service. */
  sourceKey: string;
  source: 'event' | 'workorder' | 'renewal';
  /** Calendar series / event id for calendar-sourced items, '' for work orders. */
  seriesId: string;
  /** Linked work-order id when a calendar event is tied to one, otherwise ''. */
  workOrderId: string;
  boat: string;
  title: string;
  category: string;
  priority: string;
  assignee: string;
  dueDate: string;
  /** Existing computed status: overdue | due-soon | scheduled. */
  status: string;
  recurrenceLabel: string;
};

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const dayOnly = (value: string) => value.slice(0, 10);
const isBlank = (value: string | undefined) => !value || !value.trim();

/** Case-insensitive vessel match, tolerant of the QuickSilver/Quicksilver spelling used across the app. */
function matchesBoat(vessel: string, boat?: string): boolean {
  if (isBlank(boat)) return true;
  return normalize(vessel.replace(/[^a-zA-Z]/g, '')).includes(normalize((boat as string).replace(/[^a-zA-Z]/g, '')));
}

function matchesItem(entry: ServiceEvent, item?: string): boolean {
  if (isBlank(item)) return true;
  const needle = normalize(item as string);
  return [entry.serviceType, entry.equipment, entry.component, entry.workPerformed, entry.notes].some((value) => normalize(value).includes(needle));
}

function withinRange(date: string, from?: string, to?: string): boolean {
  const day = dayOnly(date);
  if (!day) return false;
  if (!isBlank(from) && day < dayOnly(from as string)) return false;
  if (!isBlank(to) && day > dayOnly(to as string)) return false;
  return true;
}

function logReadingsToOutput(readings: LinkedHourReading[] | undefined) {
  return (readings ?? []).map((reading) => ({
    value: reading.value,
    label: reading.label,
    meter: reading.meter,
    logDate: reading.logDate,
    sourceUrl: reading.sourceUrl,
  }));
}

/**
 * Completed maintenance history, newest first.
 *
 * Completed-service interpretation, empty-shell and archived-duplicate
 * filtering all come from loadWorkOrders() + documentedServiceEvent(); nothing
 * here re-implements or relaxes those rules.
 */
export async function readMaintenanceHistory(query: MaintenanceHistoryQuery = {}): Promise<MaintenanceHistoryEntry[]> {
  const rows = await loadWorkOrders();
  const events = rows
    .map((row) => ({ row, event: documentedServiceEvent(row) }))
    .filter((entry): entry is { row: MaintenanceRow; event: ServiceEvent } => Boolean(entry.event))
    .filter(({ event }) => matchesBoat(event.boat, query.boat))
    .filter(({ event }) => matchesItem(event, query.item))
    .filter(({ event }) => withinRange(event.date, query.from, query.to))
    .sort((left, right) => right.event.date.localeCompare(left.event.date));

  const limited = typeof query.limit === 'number' && query.limit > 0 ? events.slice(0, query.limit) : events;
  if (!limited.length) return [];

  // Captain's Logs are only read when a selected record has no hours of its own,
  // so a history that is fully recorded costs no log retrieval at all.
  const needsLogHours = limited.filter(({ event }) => !(event.hours || '').trim());
  const linked = needsLogHours.length
    ? await linkServiceEventsToCaptainLogs(needsLogHours.map(({ row, event }) => ({ event, row })))
    : new Map<string, LinkedHourReading[]>();

  return toHistoryEntries(limited, linked);
}

/**
 * The same completed-service interpretation, for records the caller already holds
 * (an equipment card reads only its own rows, so it never re-reads the fleet).
 */
export async function readMaintenanceHistoryForRows(rows: MaintenanceRow[]): Promise<MaintenanceHistoryEntry[]> {
  const events = rows
    .map((row) => ({ row, event: documentedServiceEvent(row) }))
    .filter((entry): entry is { row: MaintenanceRow; event: ServiceEvent } => Boolean(entry.event))
    .sort((left, right) => right.event.date.localeCompare(left.event.date));
  if (!events.length) return [];
  const needsLogHours = events.filter(({ event }) => !(event.hours || '').trim());
  const linked = needsLogHours.length
    ? await linkServiceEventsToCaptainLogs(needsLogHours.map(({ row, event }) => ({ event, row })))
    : new Map<string, LinkedHourReading[]>();
  return toHistoryEntries(events, linked);
}

function toHistoryEntries(
  events: { row: MaintenanceRow; event: ServiceEvent }[],
  linked: Map<string, LinkedHourReading[]>,
): MaintenanceHistoryEntry[] {
  return events.map(({ event }) => {
    const recordedHours = (event.hours || '').trim();
    if (recordedHours) {
      return {
        sourceRowId: event.sourceRowId,
        eventId: event.id,
        boat: event.boat,
        equipment: event.equipment,
        component: event.component,
        serviceType: event.serviceType,
        date: event.date,
        workPerformed: event.workPerformed,
        person: event.person,
        notes: event.notes,
        attachments: event.attachments,
        hours: recordedHours,
        hoursSource: 'recorded' as const,
        logHours: [],
      };
    }
    const logHours = logReadingsToOutput(linked.get(event.id));
    const verified = logHours.length > 0;
    return {
      sourceRowId: event.sourceRowId,
      eventId: event.id,
      boat: event.boat,
      equipment: event.equipment,
      component: event.component,
      serviceType: event.serviceType,
      date: event.date,
      workPerformed: event.workPerformed,
      person: event.person,
      notes: event.notes,
      attachments: event.attachments,
      hours: verified ? logHours.map((reading) => `${reading.meter}: ${reading.value}`).join(', ') : HOURS_NOT_RECORDED,
      hoursSource: verified ? ('captains-log' as const) : ('unrecorded' as const),
      logHours,
    };
  });
}

const OPEN_LOOKAHEAD_DAYS = 180;

function toOpenEntry(item: CalendarItem): OpenMaintenanceEntry {
  const dueDate = item.dateISO || dayOnly(item.workOrder?.due ?? item.event?.date ?? '');
  // Status comes straight from the existing alert service, never recomputed here.
  const status = item.computedStatus;
  return {
    sourceRowId: item.workOrder?.id ?? '',
    sourceKey: item.key,
    source: item.source,
    seriesId: item.seriesId,
    workOrderId: item.workOrderId || item.workOrder?.id || '',
    boat: item.boat,
    title: item.title,
    category: item.category,
    priority: item.priority,
    assignee: item.employee,
    dueDate,
    status,
    recurrenceLabel: item.recurrenceLabel,
  };
}

/**
 * Open, overdue and upcoming maintenance for a vessel.
 *
 * Reuses loadMaintenanceItems() so status definitions (overdue, due-soon,
 * scheduled; completed and cancelled excluded) stay exactly as the rest of the
 * app defines them.
 */
export async function readOpenMaintenance(
  query: { boat?: string } = {},
  now: Date = new Date()
): Promise<OpenMaintenanceEntry[]> {
  const snapshot: MaintenanceItemsSnapshot = await loadMaintenanceItems(now, OPEN_LOOKAHEAD_DAYS);
  return snapshot.items
    .filter((item) => matchesBoat(item.boat, query.boat))
    .map(toOpenEntry)
    .sort((left, right) => {
      if (left.status === 'overdue' && right.status !== 'overdue') return -1;
      if (right.status === 'overdue' && left.status !== 'overdue') return 1;
      return left.dueDate.localeCompare(right.dueDate) || left.title.localeCompare(right.title);
    });
}
