// Forward-looking "Maintenance Briefing" report: overdue, due-tomorrow and the
// next 30 days across scheduled calendar events and open work orders. This is
// distinct from the backward-looking 7-Day Maintenance Briefing (completed
// work review) in maintenanceBriefing.ts - do not merge the two.
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import type { CalendarEventRow, CalendarItem } from '@/lib/maintenanceCalendar';
import { workOrderComputedStatus } from '@/lib/maintenanceCalendar';
import { eventToAlert, formatAlertDate, isNoiseTitle, loadMaintenanceItems, priorityRank, workOrderToAlert } from '@/lib/maintenanceAlerts';
import { BRIEFING_BOATS, categorize, explain, longDate, MAJOR, shiftDay, stampFormatter, type BriefingBoat } from '@/lib/maintenanceBriefingRules';
import { statusLabel } from '@/lib/workOrderStatusUpdates';

const WINDOW_DAYS = 30;
const NEXT7_DAYS = 7;

export const NO_MAINTENANCE_TOMORROW_MESSAGE = 'No maintenance is currently due tomorrow.';
export const NO_MAINTENANCE_30_DAYS_MESSAGE = 'No scheduled maintenance is currently recorded for the next 30 days.';

const STATUS_LABEL: Record<CalendarItem['computedStatus'], string> = {
  overdue: 'Overdue',
  'due-soon': 'Due soon',
  scheduled: 'Scheduled',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export type ReportItem = {
  key: string;
  raw: CalendarItem;
  boat: string;
  matchedBoat: BriefingBoat | null;
  title: string;
  explanation: string;
  dateISO: string;
  dateLabel: string;
  timeLabel: string;
  priority: string;
  employee: string;
  status: string;
  category: string;
  isSafetyCritical: boolean;
  isMajorRepair: boolean;
  isInspection: boolean;
  isRoutine: boolean;
  operationalNote: string;
  relatedWorkOrder: MaintenanceRow | null;
};

export type MissingInfoItem = {
  key: string;
  boat: string;
  title: string;
  missing: string[];
  workOrderRow: MaintenanceRow | null;
  eventItem: CalendarItem | null;
};

export type ConflictGroup = { boat: string; dateISO: string; dateLabel: string; items: ReportItem[] };
export type CountGroup = { label: string; count: number };

export type BoatOutlook = {
  boat: BriefingBoat;
  overdue: ReportItem[];
  dueTomorrow: ReportItem[];
  next7: ReportItem[];
  rest30: ReportItem[];
  total: number;
  mostImportant: ReportItem | null;
  operationalNotes: string[];
};

export type MaintenanceBriefingReport = {
  generatedAt: string;
  todayISO: string;
  tomorrowISO: string;
  windowEndISO: string;
  periodLabel: string;
  overdue: ReportItem[];
  dueTomorrow: ReportItem[];
  next7: ReportItem[];
  rest30: ReportItem[];
  upcoming: ReportItem[];
  totals: {
    upcoming: number;
    overdue: number;
    dueTomorrow: number;
    safetyCritical: number;
    majorRepairs: number;
    routine: number;
    inspections: number;
    operationalImpact: number;
  };
  conflicts: ConflictGroup[];
  byWeek: CountGroup[];
  byCategory: CountGroup[];
  byPriority: CountGroup[];
  byBoat: BoatOutlook[];
  missingInfo: MissingInfoItem[];
  managementSummary: string[];
};

function nameList(values: string[]): string {
  if (values.length === 0) return '';
  if (values.length === 1) return values[0];
  return `${values.slice(0, -1).join(', ')} and ${values[values.length - 1]}`;
}

function matchBoat(boat: string): BriefingBoat | null {
  return BRIEFING_BOATS.find((name) => name.toLowerCase() === (boat || '').toLowerCase()) ?? null;
}

const HAULOUT = /haul ?out|dry ?dock/i;
const OUT_OF_SERVICE = /out of service|unavailable|cannot (depart|operate|run)|down for|no charters|charter(s)? (affected|cancel)/i;
const CORE_SYSTEM = /engine|transmission|generator|steering|rudder/i;

function operationalNote(boat: string, text: string, majorRepair: boolean): string {
  if (HAULOUT.test(text)) return `${boat} is scheduled for a haul-out, which takes the boat out of the water and off the charter schedule.`;
  if (OUT_OF_SERVICE.test(text)) return `The record notes ${boat} may be out of service for this work.`;
  if (majorRepair && CORE_SYSTEM.test(text)) return `This is a major repair to a core system on ${boat}, so the boat may not be available for charters until it is finished.`;
  return '';
}

function buildReportItem(item: CalendarItem, workOrdersById: Map<string, MaintenanceRow>): ReportItem {
  const boat = item.boat || 'Fleet';
  const searchText = `${item.title} ${item.category} ${item.description}`;
  const { category: kind } = categorize(searchText);
  const majorRepair = MAJOR.test(searchText);
  const related = item.source === 'event' && item.workOrderId ? workOrdersById.get(item.workOrderId) ?? null : null;
  const status = item.source === 'workorder' && item.workOrder ? statusLabel(item.workOrder.status || item.computedStatus) : STATUS_LABEL[item.computedStatus];
  return {
    key: item.key,
    raw: item,
    boat,
    matchedBoat: matchBoat(boat),
    title: item.title || 'Maintenance item',
    explanation: explain(searchText),
    dateISO: item.dateISO,
    dateLabel: formatAlertDate(item.dateISO),
    timeLabel: item.allDay ? '' : item.startTime || '',
    priority: item.priority || 'Medium',
    employee: item.employee || 'Unassigned',
    status,
    category: item.category || 'Not categorized',
    isSafetyCritical: kind === 'safety',
    isMajorRepair: majorRepair,
    isInspection: kind === 'inspection',
    isRoutine: kind === 'routine',
    operationalNote: operationalNote(boat, searchText, majorRepair),
    relatedWorkOrder: related,
  };
}

function sortItems(a: ReportItem, b: ReportItem): number {
  return a.dateISO.localeCompare(b.dateISO) || priorityRank(a.priority) - priorityRank(b.priority) || a.title.localeCompare(b.title);
}

function daysBetween(fromISO: string, toISO: string): number {
  return Math.round((new Date(`${toISO}T12:00:00Z`).getTime() - new Date(`${fromISO}T12:00:00Z`).getTime()) / 86400000);
}

function buildConflicts(all: ReportItem[]): ConflictGroup[] {
  const groups = new Map<string, ReportItem[]>();
  for (const item of all) {
    if (!item.matchedBoat) continue;
    const key = `${item.matchedBoat}|${item.dateISO}`;
    const list = groups.get(key) ?? [];
    list.push(item);
    groups.set(key, list);
  }
  const conflicts: ConflictGroup[] = [];
  for (const [key, items] of groups) {
    if (items.length < 2) continue;
    const [boat, dateISO] = key.split('|');
    conflicts.push({ boat, dateISO, dateLabel: formatAlertDate(dateISO), items: items.slice().sort(sortItems) });
  }
  return conflicts.sort((a, b) => a.dateISO.localeCompare(b.dateISO));
}

function buildByWeek(upcoming: ReportItem[], todayISO: string): CountGroup[] {
  const weeks: CountGroup[] = [0, 1, 2, 3].map((index) => ({
    label: `${longDate(shiftDay(todayISO, index * 7 + 1))} to ${longDate(shiftDay(todayISO, Math.min((index + 1) * 7, WINDOW_DAYS - 1)))}`,
    count: 0,
  }));
  for (const item of upcoming) {
    const diff = daysBetween(todayISO, item.dateISO);
    const index = Math.min(3, Math.max(0, Math.floor((diff - 1) / 7)));
    weeks[index].count += 1;
  }
  return weeks.filter((week) => week.count > 0);
}

function buildByField(upcoming: ReportItem[], pick: (item: ReportItem) => string): CountGroup[] {
  const map = new Map<string, number>();
  for (const item of upcoming) {
    const label = pick(item);
    map.set(label, (map.get(label) ?? 0) + 1);
  }
  return [...map.entries()].map(([label, count]) => ({ label, count }));
}

function importanceScore(item: ReportItem, bucket: 'overdue' | 'tomorrow' | 'later'): number {
  const base = bucket === 'overdue' ? 0 : bucket === 'tomorrow' ? 100 : 200;
  return base + (item.isSafetyCritical ? 0 : 10) + priorityRank(item.priority);
}

function buildBoatOutlook(boat: BriefingBoat, overdue: ReportItem[], dueTomorrow: ReportItem[], next7: ReportItem[], rest30: ReportItem[]): BoatOutlook {
  const mine = (list: ReportItem[]) => list.filter((item) => item.matchedBoat === boat);
  const boatOverdue = mine(overdue);
  const boatTomorrow = mine(dueTomorrow);
  const boatNext7 = mine(next7);
  const boatRest30 = mine(rest30);
  const tagged = [
    ...boatOverdue.map((item) => ({ item, score: importanceScore(item, 'overdue') })),
    ...boatTomorrow.map((item) => ({ item, score: importanceScore(item, 'tomorrow') })),
    ...boatNext7.map((item) => ({ item, score: importanceScore(item, 'later') })),
    ...boatRest30.map((item) => ({ item, score: importanceScore(item, 'later') })),
  ].sort((a, b) => a.score - b.score || a.item.dateISO.localeCompare(b.item.dateISO));
  const all = [...boatOverdue, ...boatTomorrow, ...boatNext7, ...boatRest30];
  const operationalNotes = [...new Set(all.map((item) => item.operationalNote).filter(Boolean))].slice(0, 3);
  return {
    boat,
    overdue: boatOverdue,
    dueTomorrow: boatTomorrow,
    next7: boatNext7,
    rest30: boatRest30,
    total: all.length,
    mostImportant: tagged[0]?.item ?? null,
    operationalNotes,
  };
}

function eventMissingInfo(event: CalendarEventRow, todayISO: string): MissingInfoItem | null {
  if (event.status === 'completed' || event.status === 'cancelled') return null;
  if (isNoiseTitle(event.title)) return null;
  const missing: string[] = [];
  if (!event.employee.trim()) missing.push('no employee assigned');
  if (!event.category.trim()) missing.push('no category recorded');
  if (!event.priority.trim()) missing.push('no priority set');
  if (missing.length === 0) return null;
  const anchor = event.date.slice(0, 10);
  const eventItem = anchor ? eventToAlert(event, anchor, todayISO) : null;
  return { key: `missing-event-${event.id}`, boat: event.boat || 'Fleet', title: event.title || 'Calendar event', missing, workOrderRow: null, eventItem };
}

function workOrderMissingInfo(row: MaintenanceRow, todayISO: string): MissingInfoItem | null {
  const status = workOrderComputedStatus(row, todayISO);
  if (status === 'completed' || status === 'cancelled') return null;
  if (isNoiseTitle(row.title) || isNoiseTitle(row.item)) return null;
  const missing: string[] = [];
  if (!row.due.trim()) missing.push('no due date recorded');
  if (!row.person.trim()) missing.push('no employee assigned');
  if (!row.priority.trim()) missing.push('no priority set');
  if (missing.length === 0) return null;
  return { key: `missing-wo-${row.id}`, boat: row.boat || 'Fleet', title: row.item || row.title || 'Work order', missing, workOrderRow: row, eventItem: row.due ? workOrderToAlert(row, todayISO) : null };
}

function buildManagementSummary(totals: MaintenanceBriefingReport['totals'], conflicts: ConflictGroup[]): string[] {
  const lines: string[] = [];
  lines.push(`The fleet has ${totals.upcoming} upcoming maintenance item${totals.upcoming === 1 ? '' : 's'} scheduled over the next 30 days, including ${totals.dueTomorrow} due tomorrow.`);
  lines.push(totals.overdue > 0 ? `${totals.overdue} item${totals.overdue === 1 ? ' is' : 's are'} currently overdue and need${totals.overdue === 1 ? 's' : ''} attention.` : 'Nothing is currently overdue.');
  if (totals.safetyCritical > 0) lines.push(`${totals.safetyCritical} of the upcoming item${totals.safetyCritical === 1 ? '' : 's'} ${totals.safetyCritical === 1 ? 'is' : 'are'} safety-critical.`);
  if (totals.majorRepairs > 0) lines.push(`${totals.majorRepairs} major repair${totals.majorRepairs === 1 ? '' : 's'} ${totals.majorRepairs === 1 ? 'is' : 'are'} scheduled.`);
  if (totals.routine > 0) lines.push(`${totals.routine} item${totals.routine === 1 ? '' : 's'} ${totals.routine === 1 ? 'is' : 'are'} routine maintenance.`);
  if (totals.inspections > 0) lines.push(`${totals.inspections} item${totals.inspections === 1 ? '' : 's'} ${totals.inspections === 1 ? 'is' : 'are'} an inspection.`);
  lines.push(totals.operationalImpact > 0 ? `${totals.operationalImpact} item${totals.operationalImpact === 1 ? '' : 's'} may affect boat operations or the charter schedule.` : 'Nothing on the schedule is flagged as likely to affect boat operations.');
  lines.push(conflicts.length > 0
    ? `${conflicts.length} boat-day${conflicts.length === 1 ? '' : 's'} ${conflicts.length === 1 ? 'has' : 'have'} more than one job scheduled: ${nameList(conflicts.slice(0, 3).map((conflict) => `${conflict.boat} on ${conflict.dateLabel}`))}${conflicts.length > 3 ? ', plus more' : ''}.`
    : 'No scheduling conflicts were found across the fleet.');
  return lines;
}

export async function loadMaintenanceBriefingReport(now: Date = new Date()): Promise<MaintenanceBriefingReport> {
  const { todayISO, tomorrowISO, rangeEndISO, items, events, workOrders } = await loadMaintenanceItems(now, WINDOW_DAYS);
  const workOrdersById = new Map(workOrders.map((row) => [row.id, row]));
  const inWindow = items.filter((item) => item.dateISO <= rangeEndISO);
  const built = inWindow.map((item) => buildReportItem(item, workOrdersById)).sort(sortItems);

  const overdue = built.filter((item) => item.dateISO < todayISO);
  const dueTomorrow = built.filter((item) => item.dateISO === tomorrowISO);
  const next7End = shiftDay(todayISO, NEXT7_DAYS);
  const next7 = built.filter((item) => item.dateISO > tomorrowISO && item.dateISO <= next7End);
  const rest30 = built.filter((item) => item.dateISO > next7End && item.dateISO <= rangeEndISO);
  const upcoming = [...dueTomorrow, ...next7, ...rest30];

  const totals = {
    upcoming: upcoming.length,
    overdue: overdue.length,
    dueTomorrow: dueTomorrow.length,
    safetyCritical: upcoming.filter((item) => item.isSafetyCritical).length,
    majorRepairs: upcoming.filter((item) => item.isMajorRepair).length,
    routine: upcoming.filter((item) => item.isRoutine).length,
    inspections: upcoming.filter((item) => item.isInspection).length,
    operationalImpact: upcoming.filter((item) => item.operationalNote).length,
  };

  const conflicts = buildConflicts([...overdue, ...upcoming]);
  const byWeek = buildByWeek(upcoming, todayISO);
  const byCategory = buildByField(upcoming, (item) => item.category).sort((a, b) => b.count - a.count);
  const byPriority = buildByField(upcoming, (item) => item.priority).sort((a, b) => priorityRank(a.label) - priorityRank(b.label));
  const byBoat = BRIEFING_BOATS.map((boat) => buildBoatOutlook(boat, overdue, dueTomorrow, next7, rest30));

  const missingInfo: MissingInfoItem[] = [];
  for (const event of events) {
    const entry = eventMissingInfo(event, todayISO);
    if (entry) missingInfo.push(entry);
  }
  for (const row of workOrders) {
    const entry = workOrderMissingInfo(row, todayISO);
    if (entry) missingInfo.push(entry);
  }

  return {
    generatedAt: stampFormatter.format(now),
    todayISO,
    tomorrowISO,
    windowEndISO: rangeEndISO,
    periodLabel: `${longDate(todayISO)} through ${longDate(rangeEndISO)}`,
    overdue,
    dueTomorrow,
    next7,
    rest30,
    upcoming,
    totals,
    conflicts,
    byWeek,
    byCategory,
    byPriority,
    byBoat,
    missingInfo,
    managementSummary: buildManagementSummary(totals, conflicts),
  };
}

export function buildBriefingPreview(report: MaintenanceBriefingReport): string[] {
  const sentences: string[] = [];

  if (report.dueTomorrow.length === 0) {
    sentences.push(NO_MAINTENANCE_TOMORROW_MESSAGE);
  } else {
    const sorted = report.dueTomorrow.slice().sort((a, b) => priorityRank(a.priority) - priorityRank(b.priority));
    const top = sorted[0];
    const second = sorted.find((item) => item.boat !== top.boat);
    let sentence = `Tomorrow, ${top.boat} is scheduled for ${top.title}`;
    sentence += second ? `, and ${second.boat} has ${second.title} due` : '';
    const extra = report.dueTomorrow.length - (second ? 2 : 1);
    sentence += extra > 0 ? `, plus ${extra} more item${extra === 1 ? '' : 's'}` : '';
    sentences.push(`${sentence}.`);
  }

  if (report.overdue.length > 0) {
    const sorted = report.overdue.slice().sort((a, b) => (a.isSafetyCritical ? 0 : 1) - (b.isSafetyCritical ? 0 : 1) || priorityRank(a.priority) - priorityRank(b.priority));
    const top = sorted[0];
    const noun = top.raw.source === 'workorder' ? 'work order' : 'item';
    const count = report.overdue.length;
    sentences.push(`${count === 1 ? 'One' : count} overdue ${top.boat} ${noun}${count === 1 ? '' : 's'} still ${count === 1 ? 'needs' : 'need'} attention${top.isSafetyCritical ? ' and is safety related' : ''}.`);
  } else {
    const safetySoon = [...report.dueTomorrow, ...report.next7].find((item) => item.isSafetyCritical);
    if (safetySoon) sentences.push(`${safetySoon.boat}'s ${safetySoon.title} is safety-critical and coming up soon.`);
  }

  if (report.totals.upcoming === 0) {
    sentences.push(NO_MAINTENANCE_30_DAYS_MESSAGE);
  } else {
    const parts: string[] = [];
    if (report.totals.safetyCritical > 0) parts.push(`${report.totals.safetyCritical} safety ${report.totals.safetyCritical === 1 ? 'inspection' : 'inspections'}`);
    if (report.totals.routine > 0) parts.push(`${report.totals.routine} routine ${report.totals.routine === 1 ? 'service' : 'services'}`);
    const tail = parts.length > 0 ? `, including ${nameList(parts)}` : '';
    sentences.push(`Over the next 30 days, the fleet has ${report.totals.upcoming} scheduled maintenance item${report.totals.upcoming === 1 ? '' : 's'}${tail}.`);
  }

  return sentences;
}
