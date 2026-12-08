import { isCompleteStatus, statusLabel, toStatusValue } from '@/lib/workOrderStatusUpdates';

/**
 * The three views a crew member sees. They are display labels only: the stored
 * status values on the work order never change, they are just grouped here.
 */
export type TriageGroup = 'needs-fixing' | 'in-progress' | 'completed';

export const TRIAGE_GROUPS: { id: TriageGroup; label: string; short: string }[] = [
  { id: 'needs-fixing', label: 'Needs Fixing', short: 'Needs Fixing' },
  { id: 'in-progress', label: 'In Progress', short: 'In Progress' },
  { id: 'completed', label: 'Completed', short: 'Completed' },
];

/** Which of the three views an existing status belongs to. */
export function triageGroup(status: string): TriageGroup {
  if (isCompleteStatus(status)) return 'completed';
  const value = toStatusValue(status);
  if (value === 'inprogress') return 'in-progress';
  // A job with a scheduled date but nobody on it is not being worked on yet, so it
  // stays in the outstanding list rather than showing as active work.
  return 'needs-fixing';
}

export type UrgencyTone = 'urgent' | 'none' | 'attention' | 'progress' | 'done';

/**
 * Colour is one signal among several: every card also shows an icon, the priority
 * word and the status word, so the meaning survives without colour.
 */
export const TONE_STYLES: Record<UrgencyTone, { bg: string; border: string; text: string; dot: string }> = {
  urgent: { bg: '#FDECEA', border: '#C4392B', text: '#8A2B20', dot: '#C4392B' },
  none: { bg: '#F1F4F8', border: '#C3CBD5', text: '#33414F', dot: '#7B8794' },
  attention: { bg: '#FEF3E4', border: '#DE7C10', text: '#8A4A05', dot: '#DE7C10' },
  progress: { bg: '#E8F1FA', border: '#1F6FB2', text: '#12508A', dot: '#1F6FB2' },
  done: { bg: '#E9F5EE', border: '#2E7D4F', text: '#1E5B37', dot: '#2E7D4F' },
};

/**
 * Tone from the work order's own recorded priority and status. Only a priority the
 * record actually carries is coloured: nothing is inferred, and no safety class is
 * ever invented.
 */
export function urgencyTone(priority: string, status: string): UrgencyTone {
  const group = triageGroup(status);
  if (group === 'completed') return 'done';
  if (group === 'in-progress') return 'progress';
  const raw = priority.trim().toLowerCase();
  if (raw === 'critical' || raw === 'urgent') return 'urgent';
  if (raw === 'high' || raw === 'medium') return 'attention';
  return 'none';
}

/** Urgent first, then attention, then in-progress, then done. */
export const TONE_RANK: Record<UrgencyTone, number> = { urgent: 0, attention: 1, progress: 2, none: 3, done: 3 };

/** Sorting only: urgent work rises above everything else that is still open. */
const sortRank = (tone: UrgencyTone) => (tone === 'urgent' ? 0 : 1);

/** Urgent first, then everything else, so the top of the list is always the real priority order. */
export const urgencySortRank = (priority: string, status: string) => sortRank(urgencyTone(priority, status));

export const priorityLabel = (priority: string) => {
  const raw = priority.trim().toLowerCase();
  if (!raw) return 'No priority set';
  if (raw === 'critical') return 'Urgent';
  if (raw === 'high') return 'High';
  if (raw === 'medium') return 'Medium';
  if (raw === 'low') return 'Low';
  return `${raw.charAt(0).toUpperCase()}${raw.slice(1)}`;
};

export const statusWord = (status: string) => statusLabel(status);
