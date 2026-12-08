export type PendingReportAttempt = {
  attempt: string; stamp: string; marker: string; vessel: string; issue: string; priority: string;
  equipmentLabel: string; equipmentId: string; system: string; side: string; savedAt: string;
};
export const ATTEMPT_FIELD = '/attributes/@phkey';
export const attemptMarker = (attempt: string): string => attempt.split('|')[1] ?? '';
const KEY = 'frogo:maintenance-report-attempt';
export function readPendingReport(): PendingReportAttempt | null {
  try {
    const raw = localStorage.getItem(KEY) || sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PendingReportAttempt;
    return typeof parsed?.attempt === 'string' && parsed.attempt ? parsed : null;
  } catch { return null; }
}
export function writePendingReport(next: Omit<PendingReportAttempt, 'savedAt'>): void {
  localStorage.setItem(KEY, JSON.stringify({ ...next, savedAt: new Date().toISOString() }));
}
export function clearPendingReport(): void {
  try { localStorage.removeItem(KEY); sessionStorage.removeItem(KEY); } catch { /* Nothing is deleted from the workspace. */ }
}
type SavedRow = { id: string; fieldValues: Record<string, unknown> };
/** A dedicated submission key must match exactly once. Never match by time or issue words. */
export function pendingReportLanded(rows: SavedRow[], pending: PendingReportAttempt, _existingIds: string[]): boolean {
  if (!Array.isArray(rows)) throw new Error('Maintenance records could not be read reliably.');
  return rows.filter((row) => String(row.fieldValues[ATTEMPT_FIELD] ?? row.fieldValues['@phkey'] ?? row.fieldValues['Photo Submission Key'] ?? '') === pending.attempt).length === 1;
}
