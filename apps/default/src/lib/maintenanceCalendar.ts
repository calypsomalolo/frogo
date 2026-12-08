// Native Frogo Maintenance Calendar data layer: reads/writes the Maintenance
// Calendar Events project, expands recurring schedules into occurrences, and
// merges in scheduled dates from existing Fleet Maintenance work orders so
// nothing has to be duplicated by hand.
import { createNode, getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { isVisibleMaintenanceRecord, maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { cachedRevision, getCachedNodes } from '@/lib/rowCache';
import { readOptionId } from '@/lib/maintenanceSelects';
import { createMaintenancePhotoRecord, resolveMaintenancePhotoRecord } from '@/lib/maintenancePhotoRecord';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export const CALENDAR_PROJECT_ID = 'QWeedX4hzWEZvuaT';
export const WORKORDER_PROJECT_ID = '474wkz2BmbpiHfbW';

export const BOATS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export type Boat = (typeof BOATS)[number] | 'Fleet';

export const BOAT_COLORS: Record<string, string> = {
  Calypso: '#0284c7',
  Malolo: '#d97706',
  Quicksilver: '#059669',
  Fleet: '#64748b',
};

export const CATEGORIES = [
  'Scheduled Maintenance',
  'Preventive Maintenance',
  'Repairs',
  'Vessel Inspections',
  'Equipment Service',
  'Haul-outs',
  'Parts Installation',
  'Contractor Appointments',
  'Other',
] as const;

export const PRIORITIES = ['Critical', 'High', 'Medium', 'Low'] as const;

export const RECURRENCE_LABELS: Record<RecurrenceType, string> = {
  none: 'Does not repeat',
  daily: 'Daily',
  weekly: 'Weekly',
  monthly: 'Monthly',
  quarterly: 'Quarterly',
  annually: 'Annually',
  enginehours: 'Every specified engine hours',
  custom: 'Custom interval',
};

export type EventStatus = 'scheduled' | 'completed' | 'cancelled';
export type ComputedStatus = 'overdue' | 'due-soon' | 'scheduled' | 'completed' | 'cancelled';
export type RecurrenceType = 'none' | 'daily' | 'weekly' | 'monthly' | 'quarterly' | 'annually' | 'enginehours' | 'custom';
const RECURRENCE_VALUES: RecurrenceType[] = ['none', 'daily', 'weekly', 'monthly', 'quarterly', 'annually', 'enginehours', 'custom'];
const isRecurringType = (type: RecurrenceType) => type !== 'none' && type !== 'enginehours';

export interface CalendarEventRow {
  id: string;
  title: string;
  boat: string;
  category: string;
  priority: string;
  status: EventStatus;
  employee: string;
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  description: string;
  location: string;
  workOrderId: string;
  recurrence: RecurrenceType;
  recurrenceInterval: number;
  recurrenceEnd: string;
  engineHoursAtSetup: number;
  completedOccurrences: string[];
  cancelledOccurrences: string[];
  attachments: string[];
  createdBy: string;
}

const FIELD = {
  boat: '/attributes/@ceboa',
  category: '/attributes/@cecat',
  priority: '/attributes/@cepri',
  status: '/attributes/@cesta',
  employee: '/attributes/@ceemp',
  date: '/attributes/@cesdt',
  endDate: '/attributes/@ceedt',
  startTime: '/attributes/@cestm',
  endTime: '/attributes/@ceetm',
  allDay: '/attributes/@ceald',
  description: '/attributes/@cedsc',
  location: '/attributes/@celoc',
  workOrderId: '/attributes/@cewoi',
  recurrence: '/attributes/@cerec',
  recurrenceInterval: '/attributes/@cerin',
  recurrenceEnd: '/attributes/@cerel',
  engineHours: '/attributes/@cehrs',
  completedOcc: '/attributes/@cerdn',
  cancelledOcc: '/attributes/@cercn',
  attachments: '/attributes/@ceatt',
  createdBy: '/attributes/@cecby',
} as const;

const val = (node: GenesisNode, key: string) => String(node.fieldValues[`/attributes/${key}`] ?? node.fieldValues[key] ?? '');
const splitList = (value: string) => value.split(/[\n,]/).map((item) => item.trim()).filter(Boolean);
const day = (value: string) => value.slice(0, 10);

/** Cloud DateTime fields need midday-anchored ISO strings; a bare YYYY-MM-DD drifts a day in some timezones. */
function toCloudDate(value: string): string {
  if (!value) return '';
  return value.length === 10 ? `${value}T12:00:00.000Z` : value;
}

function toEventRow(node: GenesisNode): CalendarEventRow {
  const statusRaw = readOptionId(node, '@cesta').toLowerCase();
  const recRaw = readOptionId(node, '@cerec').toLowerCase().replace(/[\s-]/g, '');
  return {
    id: node.id,
    title: String(node.fieldValues['/text'] ?? ''),
    boat: readOptionId(node, '@ceboa'),
    category: readOptionId(node, '@cecat'),
    priority: readOptionId(node, '@cepri'),
    status: (['scheduled', 'completed', 'cancelled'].includes(statusRaw) ? statusRaw : 'scheduled') as EventStatus,
    employee: val(node, '@ceemp'),
    date: val(node, '@cesdt'),
    endDate: val(node, '@ceedt'),
    startTime: val(node, '@cestm'),
    endTime: val(node, '@ceetm'),
    allDay: readOptionId(node, '@ceald').toLowerCase() === 'yes',
    description: val(node, '@cedsc'),
    location: val(node, '@celoc'),
    workOrderId: val(node, '@cewoi'),
    recurrence: (RECURRENCE_VALUES.includes(recRaw as RecurrenceType) ? recRaw : 'none') as RecurrenceType,
    recurrenceInterval: Number(val(node, '@cerin')) || 1,
    recurrenceEnd: val(node, '@cerel'),
    engineHoursAtSetup: Number(val(node, '@cehrs')) || 0,
    completedOccurrences: splitList(val(node, '@cerdn')),
    cancelledOccurrences: splitList(val(node, '@cercn')),
    attachments: splitList(val(node, '@ceatt')),
    createdBy: val(node, '@cecby'),
  };
}

export async function loadCalendarEvents(): Promise<CalendarEventRow[]> {
  const nodes = await getNodes(CALENDAR_PROJECT_ID);
  return nodes.map(toEventRow);
}

const isArchivedDuplicate = (title: string) => title.toLowerCase().startsWith('archived duplicate import summary');
const readWO = (node: GenesisNode, key: string) => String(node.fieldValues[`/attributes/${key}`] ?? node.fieldValues[key] ?? '');
export const toWorkOrderRow = (node: GenesisNode): MaintenanceRow => ({
  id: node.id,
  // Select fields arrive as objects; read their option id so a status or vessel
  // comparison is never made against "[object Object]".
  boat: readOptionId(node, '@boat1'),
  title: String(node.fieldValues['/text'] ?? ''),
  system: readWO(node, '@equip'),
  item: readWO(node, '@item'),
  // Equipment identity fields: without these a record's side and equipment id are
  // lost, and port/starboard (or two units sharing a name) cannot be told apart.
  side: readOptionId(node, '@side1'),
  equipmentId: readWO(node, '@eqid1'),
  lastServiced: readWO(node, '@lsdte'),
  lastServiceHours: readWO(node, '@lshrs'),
  lastServiceWork: readWO(node, '@lswrk'),
  approved: readOptionId(node, '@approved'),
  status: readOptionId(node, '@status'),
  priority: readOptionId(node, '@prior'),
  due: readWO(node, '@due01'),
  person: readWO(node, '@assigned'),
  notes: readWO(node, '@notes1'),
  parts: readWO(node, '@parts1'),
  hours: readWO(node, '@hours'),
  interval: readWO(node, '@interval'),
  history: readWO(node, '@history'),
  documents: readWO(node, '@docs01'),
  percent: readWO(node, '@pcomp'),
  latestUpdate: readWO(node, '@lstup'),
  latestBy: readWO(node, '@lstby'),
  latestAt: readWO(node, '@lstat'),
});

/**
 * The rows of one project snapshot, mapped once. The card, the scope reader and the
 * engine history all ask for the same work orders, so mapping them on every ask would
 * re-parse the whole project three times per card open.
 */
let workOrderRows: { nodes: readonly GenesisNode[]; revision: string; rows: MaintenanceRow[] } | null = null;

function rowsFromSnapshot(nodes: GenesisNode[]): MaintenanceRow[] {
  // A revalidation can answer with the same snapshot object even after its rows were
  // refreshed in place, so the mapping is keyed on the snapshot AND the project
  // revision: a new revision always re-maps, which is how a just-completed record
  // shows its new status without a reload.
  const revision = cachedRevision(WORKORDER_PROJECT_ID) ?? '';
  if (workOrderRows != null && workOrderRows.nodes === nodes && workOrderRows.revision === revision) {
    return workOrderRows.rows;
  }
  const rows = nodes
    .map(toWorkOrderRow)
    .filter(isVisibleMaintenanceRecord)
    .filter((row) => !isArchivedDuplicate(row.title));
  workOrderRows = { nodes, revision: cachedRevision(WORKORDER_PROJECT_ID) ?? '', rows };
  return rows;
}

/** Every open or closed work order that carries a due date - the "existing Frogo maintenance records" the calendar folds in automatically. */
export async function loadWorkOrders(): Promise<MaintenanceRow[]> {
  // Shared snapshot: the card, the scope reader and the engine history reuse one read,
  // and one mapping of that snapshot.
  const nodes = await getCachedNodes(WORKORDER_PROJECT_ID);
  return rowsFromSnapshot(nodes);
}

export async function loadWorkOrderById(id: string): Promise<MaintenanceRow | null> {
  const nodes = await getNodes(WORKORDER_PROJECT_ID);
  const found = nodes.find((node) => node.id === id);
  if (!found) return null;
  const row = toWorkOrderRow(found);
  return isVisibleMaintenanceRecord(row) ? row : null;
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

export const toISODate = (date: Date) => date.toISOString().slice(0, 10);
export const parseDateOnly = (value: string) => new Date(`${day(value)}T12:00:00`);
export const startOfDay = (date: Date) => { const copy = new Date(date); copy.setHours(0, 0, 0, 0); return copy; };
export const addDays = (date: Date, count: number) => { const copy = new Date(date); copy.setDate(copy.getDate() + count); return copy; };
export const startOfWeek = (date: Date) => addDays(startOfDay(date), -date.getDay());
export const startOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth(), 1);
export const endOfMonth = (date: Date) => new Date(date.getFullYear(), date.getMonth() + 1, 0);
const diffDays = (isoA: string, isoB: string) => Math.round((parseDateOnly(isoA).getTime() - parseDateOnly(isoB).getTime()) / 86400000);

function advanceDate(date: Date, type: RecurrenceType, interval: number): Date {
  const next = new Date(date);
  const step = Math.max(1, interval || 1);
  switch (type) {
    case 'weekly': next.setDate(next.getDate() + step * 7); break;
    case 'monthly': next.setMonth(next.getMonth() + step); break;
    case 'quarterly': next.setMonth(next.getMonth() + step * 3); break;
    case 'annually': next.setFullYear(next.getFullYear() + step); break;
    case 'daily':
    case 'custom':
    default: next.setDate(next.getDate() + step); break;
  }
  return next;
}

export interface Occurrence {
  key: string;
  seriesId: string;
  dateISO: string;
  isBase: boolean;
}

/** Expands one calendar-event row into its dated occurrences inside [rangeStart, rangeEnd]. Engine-hours events are not date-generated - they are handled as a single standing reminder. */
export function generateOccurrences(event: CalendarEventRow, rangeStart: Date, rangeEnd: Date, maxCount = 500): Occurrence[] {
  if (!event.date) return [];
  const anchor = parseDateOnly(event.date);
  if (!isRecurringType(event.recurrence)) {
    if (anchor >= startOfDay(rangeStart) && anchor <= rangeEnd) return [{ key: event.id, seriesId: event.id, dateISO: toISODate(anchor), isBase: true }];
    return [];
  }
  const seriesEnd = event.recurrenceEnd ? parseDateOnly(event.recurrenceEnd) : null;
  const occurrences: Occurrence[] = [];
  let cursor = new Date(anchor);
  let count = 0;
  while (count < maxCount) {
    if (seriesEnd && cursor > seriesEnd) break;
    if (cursor > rangeEnd) break;
    if (cursor >= startOfDay(rangeStart)) occurrences.push({ key: `${event.id}::${toISODate(cursor)}`, seriesId: event.id, dateISO: toISODate(cursor), isBase: count === 0 });
    cursor = advanceDate(cursor, event.recurrence, event.recurrenceInterval);
    count += 1;
  }
  return occurrences;
}

function dateBasedStatus(dateISO: string, todayISO: string): ComputedStatus {
  const days = diffDays(dateISO, todayISO);
  if (days < 0) return 'overdue';
  if (days <= 30) return 'due-soon';
  return 'scheduled';
}

/** The five-color status for one occurrence. Marking one recurring occurrence complete/cancelled never touches the series definition, so future occurrences stay Scheduled. */
export function occurrenceComputedStatus(event: CalendarEventRow, occDateISO: string, todayISO: string, currentEngineHours?: number | null): ComputedStatus {
  if (event.recurrence === 'enginehours') {
    if (currentEngineHours != null && event.recurrenceInterval > 0) {
      const remaining = event.engineHoursAtSetup + event.recurrenceInterval - currentEngineHours;
      if (remaining <= 0) return 'overdue';
      if (remaining <= 50) return 'due-soon';
      return 'scheduled';
    }
    return dateBasedStatus(occDateISO, todayISO);
  }
  if (isRecurringType(event.recurrence)) {
    if (event.cancelledOccurrences.includes(occDateISO)) return 'cancelled';
    if (event.completedOccurrences.includes(occDateISO)) return 'completed';
    return dateBasedStatus(occDateISO, todayISO);
  }
  if (event.status === 'cancelled') return 'cancelled';
  if (event.status === 'completed') return 'completed';
  return dateBasedStatus(occDateISO, todayISO);
}

export function workOrderComputedStatus(row: MaintenanceRow, todayISO: string): ComputedStatus {
  const status = row.status.toLowerCase();
  if (status === 'complete' || status === 'completed') return 'completed';
  if (status === 'cancelled' || status === 'deferred') return 'cancelled';
  if (!row.due) return 'scheduled';
  return dateBasedStatus(day(row.due), todayISO);
}

// ---------------------------------------------------------------------------
// Unified calendar item (native events + work-order-derived items)
// ---------------------------------------------------------------------------

export interface CalendarItem {
  key: string;
  source: 'event' | 'workorder' | 'renewal';
  seriesId: string;
  title: string;
  boat: string;
  category: string;
  priority: string;
  employee: string;
  location: string;
  description: string;
  dateISO: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  workOrderId: string;
  recurrenceLabel: string;
  computedStatus: ComputedStatus;
  attachments: string[];
  isBaseOccurrence: boolean;
  event?: CalendarEventRow;
  workOrder?: MaintenanceRow;
}

function eventToItems(event: CalendarEventRow, rangeStart: Date, rangeEnd: Date, todayISO: string, engineHoursByBoat: Map<string, number>): CalendarItem[] {
  if (event.recurrence === 'enginehours') {
    const anchor = event.date ? parseDateOnly(event.date) : null;
    if (!anchor) return [];
    const currentHours = engineHoursByBoat.get(event.boat.toLowerCase());
    return [{
      key: event.id,
      source: 'event',
      seriesId: event.id,
      title: event.title,
      boat: event.boat,
      category: event.category,
      priority: event.priority,
      employee: event.employee,
      location: event.location,
      description: event.description,
      dateISO: toISODate(anchor),
      startTime: event.startTime,
      endTime: event.endTime,
      allDay: event.allDay,
      workOrderId: event.workOrderId,
      recurrenceLabel: RECURRENCE_LABELS.enginehours,
      computedStatus: occurrenceComputedStatus(event, toISODate(anchor), todayISO, currentHours),
      attachments: event.attachments,
      isBaseOccurrence: true,
      event,
    }];
  }
  return generateOccurrences(event, rangeStart, rangeEnd).map((occurrence) => ({
    key: occurrence.key,
    source: 'event',
    seriesId: event.id,
    title: event.title,
    boat: event.boat,
    category: event.category,
    priority: event.priority,
    employee: event.employee,
    location: event.location,
    description: event.description,
    dateISO: occurrence.dateISO,
    startTime: event.startTime,
    endTime: event.endTime,
    allDay: event.allDay,
    workOrderId: event.workOrderId,
    recurrenceLabel: isRecurringType(event.recurrence) ? RECURRENCE_LABELS[event.recurrence] : '',
    computedStatus: occurrenceComputedStatus(event, occurrence.dateISO, todayISO),
    attachments: event.attachments,
    isBaseOccurrence: occurrence.isBase,
    event,
  }));
}

function workOrderToItem(row: MaintenanceRow, todayISO: string): CalendarItem | null {
  if (!row.due) return null;
  return {
    key: `wo-${row.id}`,
    source: 'workorder',
    seriesId: row.id,
    title: row.item || row.title,
    boat: row.boat || 'Fleet',
    category: '',
    priority: row.priority,
    employee: row.person,
    location: '',
    description: row.notes,
    dateISO: day(row.due),
    startTime: '',
    endTime: '',
    allDay: true,
    workOrderId: row.id,
    recurrenceLabel: '',
    computedStatus: workOrderComputedStatus(row, todayISO),
    attachments: row.documents ? splitList(row.documents) : [],
    isBaseOccurrence: true,
    workOrder: row,
  };
}

/** Merges native calendar events with work orders' due dates, in [rangeStart, rangeEnd]. Work orders already represented by a linked calendar event are not shown twice. */
export function buildCalendarItems(events: CalendarEventRow[], workOrders: MaintenanceRow[], rangeStart: Date, rangeEnd: Date, todayISO: string, engineHoursByBoat: Map<string, number> = new Map()): CalendarItem[] {
  const items: CalendarItem[] = [];
  const linkedWorkOrderIds = new Set(events.map((event) => event.workOrderId).filter(Boolean));
  for (const event of events) items.push(...eventToItems(event, rangeStart, rangeEnd, todayISO, engineHoursByBoat));
  for (const row of workOrders) {
    if (linkedWorkOrderIds.has(row.id)) continue;
    const item = workOrderToItem(row, todayISO);
    if (!item) continue;
    const itemDate = parseDateOnly(item.dateISO);
    if (itemDate >= startOfDay(rangeStart) && itemDate <= rangeEnd) items.push(item);
  }
  return items.sort((a, b) => a.dateISO.localeCompare(b.dateISO) || (a.startTime || '').localeCompare(b.startTime || ''));
}

// ---------------------------------------------------------------------------
// Filters
// ---------------------------------------------------------------------------

export interface CalendarFilters {
  boat: string;
  category: string;
  priority: string;
  employee: string;
  status: string;
  dateFrom: string;
  dateTo: string;
  query: string;
}

export const EMPTY_FILTERS: CalendarFilters = { boat: 'all', category: 'all', priority: 'all', employee: 'all', status: 'all', dateFrom: '', dateTo: '', query: '' };

export function itemMatchesFilters(item: CalendarItem, filters: CalendarFilters): boolean {
  if (filters.boat !== 'all' && item.boat.toLowerCase() !== filters.boat.toLowerCase()) return false;
  if (filters.category !== 'all' && item.category !== filters.category) return false;
  if (filters.priority !== 'all' && item.priority.toLowerCase() !== filters.priority.toLowerCase()) return false;
  if (filters.employee !== 'all' && item.employee.toLowerCase() !== filters.employee.toLowerCase()) return false;
  if (filters.status !== 'all' && item.computedStatus !== filters.status) return false;
  if (filters.dateFrom && item.dateISO < filters.dateFrom) return false;
  if (filters.dateTo && item.dateISO > filters.dateTo) return false;
  if (filters.query.trim()) {
    const haystack = `${item.title} ${item.boat} ${item.category} ${item.employee} ${item.location} ${item.description}`.toLowerCase();
    if (!haystack.includes(filters.query.trim().toLowerCase())) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Writes
// ---------------------------------------------------------------------------

export type EventDraft = {
  title: string;
  boat: string;
  category: string;
  priority: string;
  status: EventStatus;
  employee: string;
  date: string;
  endDate: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  description: string;
  location: string;
  workOrderId: string;
  recurrence: RecurrenceType;
  recurrenceInterval: number;
  recurrenceEnd: string;
  engineHoursAtSetup: number;
  attachments: string[];
  createdBy: string;
};

const STATUS_LABEL: Record<EventStatus, string> = { scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled' };
const RECURRENCE_LABEL_BY_VALUE: Record<RecurrenceType, string> = { none: 'None', daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly', annually: 'Annually', enginehours: 'Engine Hours', custom: 'Custom' };

function buildEventFields(draft: EventDraft): Record<string, string | number> {
  return maintenanceWrite({
    '/text': draft.title,
    [FIELD.boat]: draft.boat,
    [FIELD.category]: draft.category,
    [FIELD.priority]: draft.priority,
    [FIELD.status]: STATUS_LABEL[draft.status],
    [FIELD.employee]: draft.employee,
    [FIELD.date]: draft.date ? toCloudDate(draft.date) : '',
    [FIELD.endDate]: draft.endDate ? toCloudDate(draft.endDate) : '',
    [FIELD.startTime]: draft.startTime,
    [FIELD.endTime]: draft.endTime,
    [FIELD.allDay]: draft.allDay ? 'Yes' : 'No',
    [FIELD.description]: draft.description,
    [FIELD.location]: draft.location,
    [FIELD.workOrderId]: draft.workOrderId,
    [FIELD.recurrence]: RECURRENCE_LABEL_BY_VALUE[draft.recurrence],
    [FIELD.recurrenceInterval]: draft.recurrenceInterval,
    [FIELD.recurrenceEnd]: draft.recurrenceEnd ? toCloudDate(draft.recurrenceEnd) : '',
    [FIELD.engineHours]: draft.engineHoursAtSetup,
    [FIELD.attachments]: draft.attachments.join('\n'),
    [FIELD.createdBy]: draft.createdBy,
  } as Record<string, string | number>);
}

export async function createCalendarEvent(draft: EventDraft): Promise<void> {
  await createNode(CALENDAR_PROJECT_ID, buildEventFields(draft) as Record<string, string>);
  notifyMaintenanceDataChanged();
}

/**
 * Creates one calendar event and returns its id. `createNode` returns nothing,
 * so the ids present before the write are compared with the ids after it, which
 * identifies the new event without adding a marker field to the project.
 */
export async function createCalendarEventAndGetId(draft: EventDraft): Promise<string> {
  const before = new Set((await getNodes(CALENDAR_PROJECT_ID)).map((node) => node.id));
  await createNode(CALENDAR_PROJECT_ID, buildEventFields(draft) as Record<string, string>);
  // Announce before the read, so the read below asks the server rather than answering
  // from the snapshot taken before this event existed.
  notifyMaintenanceDataChanged();
  const after = await getNodes(CALENDAR_PROJECT_ID);
  return after.find((node) => !before.has(node.id))?.id ?? '';
}

/** The calendar event linked to a work order, so either record can open the other. */
export async function findEventByWorkOrderId(workOrderId: string): Promise<CalendarEventRow | null> {
  if (!workOrderId) return null;
  const events = await loadCalendarEvents();
  return events.find((event) => event.workOrderId === workOrderId) ?? null;
}

/** The next open occurrence of one event as a calendar item, so any screen can open it in the calendar. */
export async function calendarItemForEvent(eventId: string, todayISO: string): Promise<CalendarItem | undefined> {
  const [events, workOrders] = await Promise.all([loadCalendarEvents(), loadWorkOrders()]);
  const event = events.find((row) => row.id === eventId);
  if (!event || !event.date) return undefined;
  const anchor = parseDateOnly(event.date);
  const items = buildCalendarItems(events, workOrders, addDays(anchor, -1), addDays(anchor, 400), todayISO);
  const matching = items.filter((item) => item.seriesId === eventId);
  return matching.find((item) => item.dateISO >= todayISO) ?? matching[0];
}

/** Points an existing calendar event at a work order created after it. */
export async function linkEventToWorkOrder(eventId: string, workOrderId: string): Promise<void> {
  await updateNode(CALENDAR_PROJECT_ID, eventId, { [FIELD.workOrderId]: workOrderId });
  notifyMaintenanceDataChanged();
}

/**
 * Completing a work order closes only the occurrence it is linked to. A
 * recurring series keeps every future occurrence Scheduled, exactly as marking
 * a single occurrence complete by hand does.
 */
export async function completeLinkedOccurrence(workOrderId: string, todayISO: string): Promise<CalendarEventRow | null> {
  const event = await findEventByWorkOrderId(workOrderId);
  if (!event || !event.date) return null;
  if (!isRecurringType(event.recurrence)) {
    if (event.status !== 'completed') {
      await updateNode(CALENDAR_PROJECT_ID, event.id, { [FIELD.status]: STATUS_LABEL.completed });
      notifyMaintenanceDataChanged();
    }
    return event;
  }
  const open = generateOccurrences(event, parseDateOnly(event.date), addDays(parseDateOnly(todayISO), 365 * 3))
    .filter((occurrence) => !event.completedOccurrences.includes(occurrence.dateISO) && !event.cancelledOccurrences.includes(occurrence.dateISO));
  const target = open.find((occurrence) => occurrence.dateISO >= todayISO) ?? open[open.length - 1];
  if (target) await markOccurrence(event, target.dateISO, 'completed');
  return event;
}

export async function updateCalendarEvent(id: string, draft: EventDraft): Promise<void> {
  await updateNode(CALENDAR_PROJECT_ID, id, buildEventFields(draft) as Record<string, string>);
  notifyMaintenanceDataChanged();
}

export async function deleteCalendarEventFields(id: string, status: EventStatus): Promise<void> {
  await updateNode(CALENDAR_PROJECT_ID, id, { [FIELD.status]: STATUS_LABEL[status] });
  notifyMaintenanceDataChanged();
}

export async function markOccurrence(event: CalendarEventRow, occDateISO: string, kind: 'completed' | 'cancelled'): Promise<void> {
  const field = kind === 'completed' ? FIELD.completedOcc : FIELD.cancelledOcc;
  const list = kind === 'completed' ? event.completedOccurrences : event.cancelledOccurrences;
  const updated = Array.from(new Set([...list, occDateISO]));
  await updateNode(CALENDAR_PROJECT_ID, event.id, { [field]: updated.join(',') });
  notifyMaintenanceDataChanged();
}

export async function unmarkOccurrence(event: CalendarEventRow, occDateISO: string, kind: 'completed' | 'cancelled'): Promise<void> {
  const field = kind === 'completed' ? FIELD.completedOcc : FIELD.cancelledOcc;
  const list = (kind === 'completed' ? event.completedOccurrences : event.cancelledOccurrences).filter((value) => value !== occDateISO);
  await updateNode(CALENDAR_PROJECT_ID, event.id, { [field]: list.join(',') });
  notifyMaintenanceDataChanged();
}

export type AssistantWorkOrderParams = {
  submissionKey?: string;
  boat: string;
  issue: string;
  system: string;
  priority: string;
  technician: string;
  date: string;
  notes: string;
  history: string;
  photoUrls: string[];
};

/**
 * The work order the assistant creates once the crew confirms it. Same fields
 * and same Open status the New Work Order form writes, so it lands in Open Work
 * Orders, Review Due Work and the boat's Maintenance page unchanged.
 */
export async function createAssistantWorkOrder(params: AssistantWorkOrderParams): Promise<string> {
  const key = params.submissionKey || crypto.randomUUID();
  const stamp = new Date().toISOString();
  const result = await createMaintenancePhotoRecord(WORKORDER_PROJECT_ID, maintenanceWrite({
    '/attributes/@phkey': key,
    '/text': `${params.boat} - ${params.issue}`,
    '/attributes/@boat1': params.boat,
    '/attributes/@equip': params.system,
    '/attributes/@item': params.issue,
    '/attributes/@status': 'open',
    '/attributes/@prior': params.priority,
    '/attributes/@assigned': params.technician,
    '/attributes/@due01': params.date,
    '/attributes/@notes1': params.notes,
    '/attributes/@history': params.history,
    '/attributes/@approved': 'approved',
    '/attributes/@created': stamp,
    ...(params.photoUrls.length > 0 ? { '/attributes/@docs01': params.photoUrls.join('\n') } : {}),
  }) as Record<string, string>);
  notifyMaintenanceDataChanged();
  if (result.ignoredKeys.length) throw new Error('Work order saved, but some fields were not accepted. Do not create a second work order.');
  return result.id || await resolveMaintenancePhotoRecord(key);
}

export type NewWorkOrderParams = { submissionKey?: string; boat: string; issue: string; system: string; priority: string; technician: string; date: string; notes: string };

/** Creates exactly one work order and returns its id, so a linked calendar event never spawns a duplicate. */
export async function createLinkedWorkOrder(params: NewWorkOrderParams): Promise<string> {
  const key = params.submissionKey || crypto.randomUUID();
  const stamp = new Date().toISOString();
  const result = await createMaintenancePhotoRecord(WORKORDER_PROJECT_ID, maintenanceWrite({
    '/attributes/@phkey': key,
    '/text': `${params.boat} - ${params.issue}`,
    '/attributes/@boat1': params.boat,
    '/attributes/@equip': params.system,
    '/attributes/@item': params.issue,
    '/attributes/@status': 'scheduled',
    '/attributes/@prior': params.priority,
    '/attributes/@assigned': params.technician,
    '/attributes/@due01': params.date,
    '/attributes/@notes1': params.notes,
    '/attributes/@approved': 'approved',
    '/attributes/@created': stamp,
  }) as Record<string, string>);
  notifyMaintenanceDataChanged();
  if (result.ignoredKeys.length) throw new Error('Work order saved, but some fields were not accepted. Do not create a second work order.');
  return result.id || await resolveMaintenancePhotoRecord(key);
}
