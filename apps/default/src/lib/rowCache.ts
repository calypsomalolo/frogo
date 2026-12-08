// One shared reader for a project's rows, so the library and an equipment card opened
// from it reuse the same snapshot instead of each downloading the project again.
//
// Three guarantees, all read only:
//  - concurrent readers of the same project join one in-flight request, so opening a
//    card while the library is still loading costs no second request;
//  - a snapshot is reused for a short freshness window, and a revalidation uses the
//    project revision (ETag), so an unchanged project answers 304 and sends no rows;
//  - an invalidation (a write, or a forced read) is never answered with rows taken
//    before it. A reader that joins a request spanning an invalidation, or whose own
//    request fails after one, gets its own fresh request instead of the old rows.
// A 304 keeps the snapshot and extends its freshness; newer rows always replace it,
// so a stale snapshot can never win over newer records.
import { gatewayRequest, type ClientOptions, type GatewayResponse } from '@/lib/genesis-gateway';
import { getNodesIfChanged, type GenesisNode } from '@/lib/genesis-data';

/** How long a snapshot is reused without asking the server again. */
export const ROW_CACHE_FRESH_MS = 30_000;

/** How long the last snapshot is served when its revalidation fails, so a blip never blanks a screen. */
export const ROW_CACHE_FAILURE_GRACE_MS = 5 * 60_000;

type Entry = {
  nodes: GenesisNode[] | null;
  etag: string | null;
  fetchedAt: number;
  inflight: Promise<GenesisNode[]> | null;
  /** Bumped by every invalidation or forced read, so an older request can be told apart. */
  generation: number;
};

const entries = new Map<string, Entry>();

function entryFor(projectId: string): Entry {
  const existing = entries.get(projectId);
  if (existing) return existing;
  const created: Entry = { nodes: null, etag: null, fetchedAt: 0, inflight: null, generation: 0 };
  entries.set(projectId, created);
  return created;
}

/**
 * Reads from the server revision: 304 keeps the snapshot, a change replaces it.
 * A read whose generation is no longer current returns `null`, which means "ask
 * again": the rows it describes were taken before a write the caller must see.
 */
async function revalidate(
  projectId: string,
  entry: Entry,
  generation: number,
  options?: ClientOptions,
): Promise<GenesisNode[] | null> {
  let result: Awaited<ReturnType<typeof getNodesIfChanged>>;
  try {
    result = await getNodesIfChanged(projectId, entry.etag, options);
  } catch (error) {
    // A failed revalidation says nothing about the rows, so the last snapshot is the
    // best answer for a short while - but only when no write superseded it, and only
    // for a snapshot this generation is allowed to serve.
    const held = entry.nodes;
    if (held == null) throw error;
    if (entry.generation !== generation) return null;
    if (Date.now() - entry.fetchedAt < ROW_CACHE_FAILURE_GRACE_MS) return held;
    throw error;
  }
  if (entry.generation !== generation) return null;
  entry.etag = result.etag;
  entry.fetchedAt = Date.now();
  if (result.changed) entry.nodes = result.nodes;
  return entry.nodes ?? [];
}

async function readProject(projectId: string, options?: ClientOptions): Promise<GenesisNode[]> {
  // Two attempts at most: the second only happens when an invalidation landed while
  // the first request was out, so the loop terminates.
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const entry = entryFor(projectId);
    if (entry.inflight) {
      const generation = entry.generation;
      const joined = await entry.inflight;
      if (entry.generation === generation) return joined;
      continue;
    }
    if (entry.nodes && Date.now() - entry.fetchedAt < ROW_CACHE_FRESH_MS) return entry.nodes;
    const generation = entry.generation;
    const request: Promise<GenesisNode[] | null> = revalidate(projectId, entry, generation, options).finally(() => {
      if (entry.inflight === request) entry.inflight = null;
    });
    // The stored promise is typed as the shared result; a superseded read surfaces as a
    // retry in the loop below rather than as rows from before the write.
    entry.inflight = request as Promise<GenesisNode[]>;
    const result = await request;
    if (result != null) return result;
  }
  return freshRead(projectId, options);
}

/** One request nobody else is waiting on, used when a shared read was superseded. */
async function freshRead(projectId: string, options?: ClientOptions, attempt = 0): Promise<GenesisNode[]> {
  const entry = entryFor(projectId);
  const generation = entry.generation;
  const data = await gatewayRequest<GatewayResponse<{ nodes: GenesisNode[] }>>(
    `/projects/${encodeURIComponent(projectId)}/nodes`,
    { method: 'GET' },
    options,
  );
  const nodes = data.payload?.nodes ?? [];
  // A write landed while this request was out, so these rows were taken before it.
  // Reading again is the only way to know we hand back post-write state; give up
  // after a few rounds rather than loop forever under a steady stream of writes.
  if (entry.generation !== generation) {
    if (attempt >= 3) throw new Error('The project is changing too quickly to read a stable snapshot.');
    return freshRead(projectId, options, attempt + 1);
  }
  entry.nodes = nodes;
  entry.etag = null;
  entry.fetchedAt = Date.now();
  return nodes;
}

/**
 * A project's rows: reused while fresh, revalidated by revision after that, and
 * shared with any other reader already asking for the same project.
 */
export async function getCachedNodes(projectId: string, options?: ClientOptions): Promise<GenesisNode[]> {
  return readProject(projectId, options);
}

/** The rows currently held for a project, without asking the server. */
export function projectRowsHeld(projectId: string): GenesisNode[] | null {
  return entries.get(projectId)?.nodes ?? null;
}

/**
 * One unconditional read that also records the snapshot. Not joined with other
 * readers: a caller asking for this wants the server, never a request in flight.
 */
export async function freshProjectNodes(projectId: string, options?: ClientOptions): Promise<GenesisNode[]> {
  const entry = entryFor(projectId);
  const generation = ++entry.generation;
  const data = await gatewayRequest<GatewayResponse<{ nodes: GenesisNode[] }>>(
    `/projects/${encodeURIComponent(projectId)}/nodes`,
    { method: 'GET' },
    options,
  );
  const nodes = data.payload?.nodes ?? [];
  // A newer invalidation or forced read already superseded this one, so these rows were
  // taken before a write: read once more rather than hand back a snapshot that can lose
  // to the newer one.
  if (entry.generation !== generation) return freshRead(projectId, options);
  entry.nodes = nodes;
  entry.etag = null;
  entry.fetchedAt = Date.now();
  entry.inflight = null;
  return nodes;
}

/** The last snapshot held for a project, without asking the server. */
export function peekCachedNodes(projectId: string): GenesisNode[] | null {
  return entries.get(projectId)?.nodes ?? null;
}

/**
 * The project revision the last snapshot was read at. Two snapshots holding the same
 * revision hold the same rows, which is what a derived index keys on instead of a
 * guess made from the row count and the first and last row.
 */
export function cachedRevision(projectId: string): string | null {
  const entry = entries.get(projectId);
  if (!entry?.nodes) return null;
  return entry.etag ?? `fresh:${entry.fetchedAt}`;
}

/** Makes the next read of these projects fresh. Called after a write or a sync. */
export function invalidateCachedNodes(...projectIds: string[]): void {
  if (!projectIds.length) {
    for (const entry of entries.values()) entry.generation += 1;
    entries.clear();
    return;
  }
  for (const projectId of projectIds) {
    const entry = entries.get(projectId);
    if (!entry) continue;
    entry.fetchedAt = 0;
    // A request already in flight may predate the write, so drop it rather than
    // let it answer the next reader with rows from before.
    entry.generation += 1;
    entry.inflight = null;
  }
}
