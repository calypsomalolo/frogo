/**
 * The Dinner Cruise finalization rule, kept callable from the shared Captain's Log write.
 *
 * "Final" means the log is being handed in: marked Complete, or already gone home (a PDF was
 * produced). Drafts are never blocked. Only a Calypso Dinner Cruise log with a missing
 * passenger count, musician, or Homebase captain and crew is affected; every other vessel and
 * trip type evaluates to no rule at all.
 */
import {
  dinnerCruiseBlocking,
  dinnerCruiseRequirements,
  isDinnerCruiseLog,
} from '@/lib/dinnerCruiseRequirements';
import { useCalendarStore } from '@/stores/calendarStore';

function text(value: unknown): string {
  return String(value ?? '').trim();
}

/** The row sheet a record represents: its own fields with its saved form data laid over them. */
export function captainLogSheet(
  data: Record<string, unknown>,
  completeFormData: unknown,
): Record<string, unknown> {
  const sheet: Record<string, unknown> = { ...data };
  try {
    const form = typeof completeFormData === 'string'
      ? JSON.parse(completeFormData || '{}')
      : (completeFormData ?? {});
    if (form && typeof form === 'object') {
      Object.assign(sheet, form as Record<string, unknown>);
    }
  } catch {
    /* A draft without parseable form data is judged on its own fields. */
  }
  return sheet;
}

/** Whether this record is being handed in, rather than saved as a draft. */
export function isFinalizingLog(data: Record<string, unknown>): boolean {
  return /complet|final/i.test(text(data.status)) || text(data.pdfUrl) !== '';
}

/** Every Dinner Cruise requirement still missing on this record, worded for the captain. */
export function dinnerCruiseFinalizeBlocker(sheet: Record<string, unknown>): string | null {
  const blocking = dinnerCruiseBlocking(dinnerCruiseRequirements(sheet));
  if (blocking.length === 0) return null;
  const labels = blocking
    .map((item) => (item.key === 'pax' ? 'passenger count' : item.label.toLowerCase()))
    .join(', ');
  return `This Dinner Cruise log cannot be finalized yet. Still missing: ${labels}.`;
}

export type FinalizeRuleResult = {
  /** Whether this record is a Calypso Dinner Cruise log the rule applies to. */
  applies: boolean;
  /** The message naming what is missing, or null when nothing is missing. */
  blocker: string | null;
  /** The record being handed in while the rule finds something missing. */
  blocksFinalize: boolean;
  /** The shared record would be created completed without its required entry. */
  blocksNewRecord: boolean;
  /** The shared record would be completed without its required entry. */
  blocksExistingCompletion: boolean;
};

/**
 * Evaluates the rule from the shared write, which carries the log's form data rather than the
 * editor's own object. A throw is only ever for a finalized log that is missing its entry.
 */
export async function evaluateFinalizeRule(
  boatName: string,
  logDate: string,
  completeFormData: string,
): Promise<FinalizeRuleResult> {
  const none: FinalizeRuleResult = {
    applies: false,
    blocker: null,
    blocksFinalize: false,
    blocksNewRecord: false,
    blocksExistingCompletion: false,
  };
  if (!/calypso/i.test(boatName)) return none;

  const sheet = captainLogSheet({}, completeFormData);
  const shifts = useCalendarStore.getState().shifts ?? [];
  if (!isDinnerCruiseLog('calypso', shifts, logDate, sheet)) return none;

  const blocker = dinnerCruiseFinalizeBlocker(sheet);
  if (!blocker) return { ...none, applies: true };

  /* Only the hand-in is blocked: a saved draft with a gap stays a draft. */
  const status = text(sheet.status);
  const finalByStatus = /complet|final/i.test(status);
  const finalByExport = text(sheet.pdfUrl) !== '';
  return {
    applies: true,
    blocker,
    blocksFinalize: finalByStatus || finalByExport,
    blocksNewRecord: finalByStatus,
    blocksExistingCompletion: finalByStatus || finalByExport,
  };
}

/** True when saving this payload must be refused outright. */
export async function finalizeRuleRefusal(
  boatName: string,
  logDate: string,
  data: Record<string, unknown>,
  completeFormData: string,
): Promise<string | null> {
  if (!/calypso/i.test(boatName)) return null;
  const sheet = captainLogSheet({ ...data, vessel: boatName }, completeFormData);
  const shifts = useCalendarStore.getState().shifts ?? [];
  if (!isDinnerCruiseLog('calypso', shifts, logDate, sheet)) return null;
  if (!isFinalizingLog(sheet)) return null;
  return dinnerCruiseFinalizeBlocker(sheet);
}
