// Completing a scheduled service from "What's Due?".
//
// This writes to the SAME Fleet Maintenance record the work order already uses, with
// the same completion fields the existing completion path writes, so history,
// last-service and recurrence keep working exactly as before:
//   @status, @history, @notes1, @lsdte, @lshrs, @lswrk, @docs01
//
// What it deliberately does NOT do:
//   - it never writes the interval (@interval), so no unrelated schedule is reset
//   - it never creates a second maintenance record
//   - it refuses to run twice for the same record and service date
//
// The next service requirement is calculated from this write by the existing readers
// (serviceSettings interval + this record's last-service date and hours), which is why
// no next date is stored here.
import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { completeLinkedOccurrence, findEventByWorkOrderId, type CalendarEventRow } from '@/lib/maintenanceCalendar';
import { hawaiiToday } from '@/lib/serviceForecast';
import { invalidateCachedNodes } from '@/lib/rowCache';
import { readField } from '@/lib/maintenanceSelects';

export const FLEET_PROJECT_ID = '474wkz2BmbpiHfbW';

const HAWAII_ZONE = 'Pacific/Honolulu';

export type CompletionDraft = {
  workPerformed: string;
  hours: string;
  parts: string;
  notes: string;
  person: string;
  /** Service date as YYYY-MM-DD. */
  date: string;
  /** Photo links, one per line. */
  photos: string;
};

export type CompletionResult = {
  /** True when the record was already complete before this call; nothing was written. */
  alreadyComplete: boolean;
  calendar: {
    attempted: boolean;
    updated: boolean;
    reason: string;
  };
  /** Filled in when a supporting write did not save, so the crew is told plainly. */
  warnings: string[];
};

/** Local Hawaii date and time, used to stamp the completion note. */
export function hawaiiStamp(now = new Date()): { date: string; stamp: string } {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: HAWAII_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const find = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const hour = find('hour') === '24' ? '00' : find('hour');
  const date = `${find('year')}-${find('month')}-${find('day')}`;
  return { date, stamp: `${date} ${hour}:${find('minute')} HST` };
}

/** The line appended to the record's history, matching the existing completion wording. */
export function historyLine(draft: CompletionDraft, stamp: string): string {
  return [
    `${draft.date}: Service completed`,
    `Work: ${draft.workPerformed.trim()}`,
    draft.person.trim() && `Completed by: ${draft.person.trim()}`,
    draft.hours.trim() && `Hours: ${draft.hours.trim()}`,
    draft.parts.trim() && `Parts: ${draft.parts.trim()}`,
    draft.notes.trim() && `Notes: ${draft.notes.trim()}`,
    `Recorded ${stamp}`,
  ]
    .filter(Boolean)
    .join(' | ');
}

// The status field is a Select, so its stored form is an object. Reading the option id
// is what lets the duplicate guard recognise a service that is already complete.
const text = (node: GenesisNode, key: string) => readField(node, key);

/**
 * Completes one scheduled service on its existing record.
 *
 * The duplicate guard is the record itself: a service already recorded for the same
 * date (the last-service date, or a history line for that date) means the crew member
 * pressed the button twice or the record was finished elsewhere, so nothing is written.
 */
export async function completeScheduledService(rowId: string, draft: CompletionDraft): Promise<CompletionResult> {
  const warnings: string[] = [];
  const nodes = await getNodes(FLEET_PROJECT_ID);
  const node = nodes.find((candidate) => candidate.id === rowId);
  if (!node) throw new Error('That maintenance record could not be found. Reopen it and try again.');

  const status = text(node, '@status').trim().toLowerCase();
  const lastDate = text(node, '@lsdte').slice(0, 10);
  const history = text(node, '@history');
  const alreadyComplete = (status === 'complete' || status === 'completed') && (!lastDate || lastDate === draft.date) && history.includes(`${draft.date}: Service completed`);
  if (alreadyComplete) {
    return { alreadyComplete: true, calendar: { attempted: false, updated: false, reason: 'This service was already recorded.' }, warnings };
  }

  const { stamp } = hawaiiStamp();
  const existingHistory = history;
  const existingNotes = text(node, '@notes1');
  const existingDocs = text(node, '@docs01');

  const write: Record<string, string> = {
    '/attributes/@status': 'complete',
    '/attributes/@history': [existingHistory, historyLine(draft, stamp)].filter(Boolean).join('\n'),
    '/attributes/@lsdte': draft.date,
    '/attributes/@lswrk': draft.workPerformed.trim(),
  };
  if (draft.hours.trim()) write['/attributes/@lshrs'] = draft.hours.trim();
  if (draft.notes.trim()) write['/attributes/@notes1'] = [existingNotes, `${draft.date}: ${draft.notes.trim()}`].filter(Boolean).join('\n');
  if (draft.parts.trim()) write['/attributes/@parts1'] = [text(node, '@parts1'), draft.parts.trim()].filter(Boolean).join('\n');
  if (draft.photos.trim()) write['/attributes/@docs01'] = [existingDocs.startsWith('data:image') ? '' : existingDocs, draft.photos.trim()].filter(Boolean).join('\n');

  await updateNode(FLEET_PROJECT_ID, rowId, maintenanceWrite(write) as Record<string, string>);

  // The shared row cache would otherwise keep serving the pre-completion row, so the
  // "What's Due?" screen and the home metrics would still show the service as due.
  invalidateCachedNodes(FLEET_PROJECT_ID);

  // The linked calendar occurrence is a supporting write: the record is already saved,
  // so a calendar problem is reported, never rolled back and never hidden.
  let calendar: CompletionResult['calendar'] = { attempted: false, updated: false, reason: 'No linked calendar event.' };
  try {
    const event: CalendarEventRow | null = await findEventByWorkOrderId(rowId);
    if (event) {
      calendar = { attempted: true, updated: false, reason: 'The calendar event was found but not updated.' };
      const updated = await completeLinkedOccurrence(rowId, hawaiiToday());
      calendar = {
        attempted: true,
        updated: Boolean(updated),
        reason: updated ? 'Linked calendar occurrence closed.' : 'The calendar event has no date to close.',
      };
      if (!updated) warnings.push('The maintenance record saved, but the calendar event still shows as open.');
    }
  } catch (cause) {
    calendar = { attempted: true, updated: false, reason: cause instanceof Error ? cause.message : 'The calendar did not respond.' };
    warnings.push('The maintenance record saved, but the calendar did not update. Open the calendar to close it.');
  }

  notifyMaintenanceDataChanged();
  return { alreadyComplete: false, calendar, warnings };
}
