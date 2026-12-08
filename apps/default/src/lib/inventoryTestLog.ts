/**
 * TEMPORARY: durable sink for the Phase 2B.1 harness report, so the run survives a console
 * reset. Deleted together with the harness when verification is finished.
 */

const KEY = 'phase2b1-verification-report';

export function saveReport(report: unknown): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(report));
  } catch {
    /* A full or blocked store must never break the verification run itself. */
  }
}

export function loadReport<T>(): T | null {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function clearReport(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}
