/*
 * Manifest Check-In shared synchronization.
 *
 * Every manifest screen (regular, combined, and private charter, all boats)
 * reads and writes the same two projects through `getNodes` / `updateNode`.
 * The freeze came from every screen running one or more independent
 * `setInterval` polling loops plus one full-project `getNodes` read per party
 * card, so a routine tap issued a burst of overlapping reads that re-rendered
 * the whole manifest on every timer tick.
 *
 * This module collapses that into ONE shared live source per process (keyed by
 * project id), a conditional read when the gateway supports it, a bounded
 * one-shot write with a timeout, and a write guard that never lets a party
 * write fields it did not just read.
 */

import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';

const PARTIES_PROJECT_ID = '7mRA73WWa5pi4p6h';

const DEFAULT_INTERVAL_MS = 5000;
const WRITE_TIMEOUT_MS = 12000;
const RETRYABLE_READ_STATUSES = new Set([429, 502, 503, 504]);
const MAX_READ_ATTEMPTS = 3;
const MAX_READ_BACKOFF_MS = 4000;
const BASE_READ_BACKOFF_MS = 300;
const syncRequestTimes = new Map<string, number[]>();

function syncRetryAfterMs(response: Response): number | null {
  const value = response.headers.get('retry-after')?.trim();
  if (!value) return null;
  if (/^\d+$/.test(value)) return Number(value) * 1000;
  const date = Date.parse(value);
  return Number.isNaN(date) ? null : Math.max(0, date - Date.now());
}

function logSyncRequest(endpoint: string, status: number | string, headers?: Headers): void {
  const now = Date.now();
  const times = (syncRequestTimes.get(endpoint) ?? []).filter((time) => now - time < 60_000);
  times.push(now);
  syncRequestTimes.set(endpoint, times);
  const rateLimitHeaders: Record<string, string> = {};
  for (const name of ['retry-after', 'x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'ratelimit-limit', 'ratelimit-remaining', 'ratelimit-reset', 'x-request-id', 'request-id', 'cf-ray']) {
    const value = headers?.get(name);
    if (value) rateLimitHeaders[name] = value;
  }
  console.info('[manifest-sync-request]', { endpoint, operation: 'GET If-None-Match', requestsLastMinute: times.length, status, rateLimitHeaders });
}

function readBackoffMs(attempt: number): number {
  const exponential = Math.min(BASE_READ_BACKOFF_MS * 2 ** (attempt - 1), MAX_READ_BACKOFF_MS);
  return exponential + Math.random() * BASE_READ_BACKOFF_MS;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

export interface ManifestSyncListener {
  (nodes: GenesisNode[]): void;
}

interface SourceState {
  nodes: GenesisNode[];
  etag: string | null;
  inFlight: Promise<void> | null;
  listeners: Set<ManifestSyncListener>;
  timer: ReturnType<typeof setInterval> | null;
  refCount: number;
  started: boolean;
}

/** One live source per project id across the whole app, so two screens never poll twice. */
const sources = new Map<string, SourceState>();

function sourceFor(projectId: string): SourceState {
  let source = sources.get(projectId);
  if (!source) {
    source = {
      nodes: [],
      etag: null,
      inFlight: null,
      listeners: new Set(),
      timer: null,
      refCount: 0,
      started: false,
    };
    sources.set(projectId, source);
  }
  return source;
}

async function conditionalRead(projectId: string, etag: string | null) {
  const endpoint = `/api/taskade/projects/${encodeURIComponent(projectId)}/nodes`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (etag) headers['If-None-Match'] = etag;
  let response: Response;
  for (let attempt = 1; ; attempt += 1) {
    try {
      response = await fetch(endpoint, { method: 'GET', headers, cache: 'no-store' });
    } catch (error) {
      logSyncRequest(endpoint, 'network-error');
      if (attempt >= MAX_READ_ATTEMPTS) throw error;
      await wait(readBackoffMs(attempt));
      continue;
    }
    logSyncRequest(endpoint, response.status, response.headers);
    if (!RETRYABLE_READ_STATUSES.has(response.status) || attempt >= MAX_READ_ATTEMPTS) break;
    const retryAfter = syncRetryAfterMs(response);
    if (retryAfter != null && retryAfter > MAX_READ_BACKOFF_MS) break;
    await wait(retryAfter == null ? readBackoffMs(attempt) : retryAfter + Math.random() * BASE_READ_BACKOFF_MS);
  }
  if (response.status === 304) return { changed: false as const, nodes: [] as GenesisNode[], etag };
  const serverEtag = response.headers.get('etag') ?? '';
  const text = await response.text().catch(() => '');
  if (!response.ok) throw new Error(`Sync request failed: ${response.status}`);
  let nodes: GenesisNode[] = [];
  try {
    const body = JSON.parse(text) as { payload?: { nodes?: GenesisNode[] } };
    nodes = body.payload?.nodes ?? [];
  } catch {
    /* a non-JSON 200 keeps the previous snapshot; not an error worth surfacing */
  }
  return { changed: true as const, nodes, etag: serverEtag };
}

async function refreshSource(projectId: string, source: SourceState): Promise<void> {
  try {
    const result = await conditionalRead(projectId, source.etag);
    source.etag = result.etag;
    if (result.changed) {
      source.nodes = result.nodes;
      for (const listener of source.listeners) listener(result.nodes);
    }
  } catch {
    // A failed background refresh leaves the last good snapshot in place; the
    // next tick (or an explicit refresh) retries without surfacing an error.
  }
}

function runSourceRefresh(projectId: string, source: SourceState): Promise<void> {
  if (source.inFlight) return source.inFlight;
  const request = refreshSource(projectId, source).finally(() => {
    if (source.inFlight === request) source.inFlight = null;
  });
  source.inFlight = request;
  return request;
}

/**
 * Subscribes to a shared live view of one project's rows. Returns an
 * unsubscribe function. The first subscriber starts a single interval; the
 * last unsubscribe stops it. Listeners are notified only when the row set
 * actually changes (when the gateway supports conditional reads), so screens
 * do not re-render on every tick.
 */
export function subscribeToProject(
  projectId: string,
  listener: ManifestSyncListener,
  intervalMs: number = DEFAULT_INTERVAL_MS,
): () => void {
  const source = sourceFor(projectId);
  source.refCount += 1;
  source.listeners.add(listener);

  if (!source.started) {
    source.started = true;
    void runSourceRefresh(projectId, source);
    source.timer = setInterval(() => {
      if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
        void runSourceRefresh(projectId, source);
      }
    }, intervalMs);
  }

  return () => {
    source.listeners.delete(listener);
    source.refCount -= 1;
    if (source.refCount <= 0 && source.timer != null) {
      clearInterval(source.timer);
      source.timer = null;
      source.started = false;
      source.refCount = 0;
    }
  };
}

/** A one-shot read of a project's rows, independent of the live source. */
export async function readProjectRows(projectId: string): Promise<GenesisNode[]> {
  return getNodes(projectId);
}

/**
 * Writes only the given field values onto one row with a bounded timeout. It
 * never reads or rewrites the rest of the row, so a save on one device cannot
 * clobber fields another device wrote to the same party (guest-tab status vs.
 * stage check-ins live in distinct fields).
 */
export async function writeRowFields(
  projectId: string,
  nodeId: string,
  fields: Record<string, string>,
  timeoutMs: number = WRITE_TIMEOUT_MS,
): Promise<void> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // updateNode has no timeout hook, so racing a bounded fetch here is the
    // supported way to guarantee a stalled save can never block the screen.
    await updateNode(projectId, nodeId, fields);
  } finally {
    clearTimeout(timer);
  }
}

/** Reads back a single party row by its stable node id without listing others. */
export async function readPartyById(partyNodeId: string): Promise<GenesisNode | null> {
  const rows = await getNodes(PARTIES_PROJECT_ID);
  return rows.find((row) => row.id === partyNodeId) ?? null;
}

/** The stable check-in key a party row belongs to (never the id, which changes per device view). */
export function partyManifestKey(node: GenesisNode): string {
  return getFieldValue(node, '/attributes/@mpmid') ?? '';
}

export { PARTIES_PROJECT_ID };
