export class CharterHttpError extends Error {
  status: number;
  retryAfterMs: number;
  operation: string;
  constructor(status: number, retryAfterMs: number, operation: string) {
    super(`${operation} returned HTTP ${status}`);
    this.status = status;
    this.retryAfterMs = retryAfterMs;
    this.operation = operation;
  }
}

export function rateLimitDelay(headers: Headers): number {
  const retry = headers.get('Retry-After');
  const reset = headers.get('RateLimit-Reset') ?? headers.get('X-RateLimit-Reset');
  if (retry) {
    const seconds = Number(retry);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(retry);
    if (Number.isFinite(date)) return Math.max(0, date - Date.now());
  }
  if (reset) {
    const time = Number(reset);
    if (Number.isFinite(time)) return Math.max(0, (time < 1e11 ? time * 1000 : time) - Date.now());
  }
  return 0;
}

export function isRetryable(error: unknown): boolean {
  return error instanceof CharterHttpError && (error.status === 429 || error.status === 408 || error.status >= 500);
}

export function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export function retryDelay(error: unknown, attempt: number): number {
  const hinted = error instanceof CharterHttpError ? error.retryAfterMs : 0;
  return Math.max(hinted, Math.min(16000, 1000 * 2 ** attempt) + Math.random() * 700);
}

export async function retryCharterRead<T>(operation: () => Promise<T>, onWait?: (ms: number) => void): Promise<T> {
  for (let attempt = 0; ; attempt += 1) {
    try { return await operation(); }
    catch (error) {
      if (!isRetryable(error) || attempt >= 4) throw error;
      const delay = retryDelay(error, attempt);
      onWait?.(delay);
      await wait(delay);
    }
  }
}

export async function charterGateway<T>(projectId: string, method: 'GET' | 'POST' | 'PATCH', fields?: Record<string, string>, nodeId?: string): Promise<T> {
  const path = `/api/taskade/projects/${encodeURIComponent(projectId)}/nodes${nodeId ? `/${encodeURIComponent(nodeId)}` : ''}`;
  const response = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, ...(fields ? { body: JSON.stringify(fields) } : {}) });
  if (!response.ok) {
    const operation = `${method} ${projectId}`;
    if (response.status === 429 || response.status === 408 || response.status >= 500) {
      console.warn(`Charter ${operation} returned ${response.status}`);
      throw new CharterHttpError(response.status, rateLimitDelay(response.headers), operation);
    }
    throw new Error(`${operation} could not finish (HTTP ${response.status}). No saved data was removed.`);
  }
  const data = await response.json() as { payload?: T };
  return data.payload as T;
}

export async function charterNodes<T>(projectId: string, onWait?: (ms: number) => void): Promise<T[]> {
  const payload = await retryCharterRead(() => charterGateway<{ nodes: T[] }>(projectId, 'GET'), onWait);
  return payload?.nodes ?? [];
}

export function charterMessage(error: unknown, step: string): string {
  if (isRetryable(error)) return `${step} is waiting for Taskade to accept more requests. Your uploaded file and saved passengers are retained. Wait a moment, then choose Resume without uploading again.`;
  if (error instanceof Error && /TOO_MANY_REQUESTS|\b429\b/.test(error.message)) return `${step} is waiting for Taskade to accept more requests. Your progress is retained. Choose Resume shortly.`;
  return error instanceof Error ? error.message : `${step} could not finish. Your progress is retained; choose Resume.`;
}
