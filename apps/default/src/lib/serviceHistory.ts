import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export type ServiceEvent = {
  id: string;
  boat: string;
  equipment: string;
  component: string;
  serviceType: string;
  date: string;
  hours: string;
  workPerformed: string;
  person: string;
  notes: string;
  attachments: string;
  sourceRowId: string;
};

const normalize = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');
const stripBoatPrefix = (value: string, boat: string) => value.replace(new RegExp(`^${boat.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-:]\\s*`, 'i'), '').trim();
const dateOnly = (value: string) => value.slice(0, 10);

export function serviceTypeKey(row: Pick<MaintenanceRow, 'boat' | 'system' | 'item' | 'title' | 'side'>): string {
  const title = stripBoatPrefix(row.title || '', row.boat || '');
  return normalize(`${row.system}|${row.side || ''}|${row.item || title}|${title}`);
}

function hasDocumentedWork(row: MaintenanceRow): boolean {
  const source = normalize([row.history, row.item, row.title, row.notes, row.parts, row.lastServiceWork].filter(Boolean).join(' '));
  if (!source || /needs manual review|date needs review|exact day not recorded|source date reads|pending confirmation|month only/i.test(source)) return false;
  return /work:|service|servic|repair|replace|change|inspect|install|clean|flush|maintenance|oil|filter|impeller|zinc|coolant|belt|battery/.test(source);
}

function historyDate(row: MaintenanceRow): string {
  if (row.lastServiced) return dateOnly(row.lastServiced);
  return row.history.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? '';
}

function extract(history: string, label: string): string {
  const match = history.match(new RegExp(`${label}\\s*:\\s*([^|\\n]+)`, 'i'));
  return match?.[1]?.trim() ?? '';
}

function exactComponent(row: MaintenanceRow, title: string): string {
  const system = row.system.trim();
  const side = row.side?.trim() ?? '';
  const specific = row.item.trim() && normalize(row.item) !== normalize(system) ? row.item.trim() : title.trim();
  const identity = specific && normalize(specific) !== normalize(system) ? `${system || 'Equipment'} - ${specific}` : system || specific || 'Other equipment';
  const sideKey = normalize(side);
  const meaningfulSide = side && !['both', 'n/a', 'na', 'none', 'unknown'].includes(sideKey) ? side : '';
  return meaningfulSide && !normalize(identity).includes(normalize(meaningfulSide)) ? `${identity} - ${meaningfulSide}` : identity;
}

export function documentedServiceEvent(row: MaintenanceRow): ServiceEvent | null {
  if (!['complete', 'completed'].includes(row.status.trim().toLowerCase())) return null;
  if (row.approved && /draft|pending|review/i.test(row.approved)) return null;
  const date = historyDate(row);
  if (!date || !hasDocumentedWork(row)) return null;
  const title = stripBoatPrefix(row.title || '', row.boat || '');
  const workPerformed = row.lastServiceWork || extract(row.history, 'Work') || row.item || title;
  if (!workPerformed || /^(maintenance|service|repair)\s+(log|reference|information)$/i.test(workPerformed)) return null;
  return {
    id: `${row.id}:${date}:${serviceTypeKey(row)}`,
    boat: row.boat,
    equipment: row.system || row.item,
    component: exactComponent(row, title),
    serviceType: row.item || title,
    date,
    hours: row.lastServiceHours || row.hours,
    workPerformed,
    person: extract(row.history, 'Completed by') || row.person,
    notes: row.notes,
    attachments: row.documents,
    sourceRowId: row.id,
  };
}

export function serviceHistoryForItem(item: MaintenanceRow, rows: MaintenanceRow[]): ServiceEvent[] {
  return rows
    .filter((row) => item.equipmentId
      ? row.equipmentId === item.equipmentId
      : !row.equipmentId && normalize(row.boat) === normalize(item.boat) && serviceTypeKey(row) === serviceTypeKey(item))
    .map(documentedServiceEvent)
    .filter((event): event is ServiceEvent => Boolean(event))
    .sort((left, right) => right.date.localeCompare(left.date));
}

export function latestServiceForItem(item: MaintenanceRow, rows: MaintenanceRow[]): ServiceEvent | null {
  return serviceHistoryForItem(item, rows)[0] ?? null;
}

export function serviceHistoryLine(event: Pick<ServiceEvent, 'date' | 'workPerformed' | 'person' | 'hours' | 'notes'>): string {
  return [
    `${event.date}: Service completed`,
    `Work: ${event.workPerformed}`,
    event.person && `Completed by: ${event.person}`,
    event.hours && `Hours: ${event.hours}`,
    event.notes && `Notes: ${event.notes}`,
  ].filter(Boolean).join(' | ');
}
