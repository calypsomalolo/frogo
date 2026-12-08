import { createNode as create, updateNode as update, deleteNode as remove, getNodes as read, type GenesisNode, type NewNodeFields, type ClientOptions } from '@/lib/genesis-data';

const pending = new Set<Promise<unknown>>();
const failures = new Map<string, Error>();
const failedUpdateChecks = new Map<string, () => Promise<boolean>>();
const requestTimes = new Map<string, number[]>();
const MANIFEST_PROJECTS = new Set(['bWVT2KEA3LVV1Ecb', '7mRA73WWa5pi4p6h', 'A3DLKJZmgaQq41pc']);

async function measureManifestRequest<T>(project: string, method: string, operation: () => Promise<T>, nodeId?: string): Promise<T> {
  if (!MANIFEST_PROJECTS.has(project)) return operation();
  const endpoint = `/api/taskade/projects/${encodeURIComponent(project)}/nodes${nodeId ? `/${encodeURIComponent(nodeId)}` : ''}`;
  const key = `${method} ${endpoint}`;
  const now = Date.now();
  const times = (requestTimes.get(key) ?? []).filter((time) => now - time < 60_000);
  times.push(now);
  requestTimes.set(key, times);
  try {
    const result = await operation();
    console.info('[manifest-gateway-operation]', { endpoint, operation: method, sdkCallsLastMinute: times.length, status: 'success', rateLimitHeaders: 'Not exposed by the data client' });
    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const status = message.match(/failed:\s*(\d{3})/i)?.[1] ?? 'unknown';
    console.warn('[manifest-gateway-operation]', { endpoint, operation: method, sdkCallsLastMinute: times.length, status, rateLimitHeaders: 'Not exposed by the data client' });
    throw error;
  }
}
function track<T>(key: string, operation: () => Promise<T>, write = false): Promise<T> {
  const promise = operation().then((result) => { if (write) failures.delete(key); return result; }, (reason) => {
    const error = reason instanceof Error ? reason : new Error('A Manifest save did not finish.');
    if (write) failures.set(key, error);
    throw error;
  });
  pending.add(promise);
  void promise.then(() => pending.delete(promise), () => pending.delete(promise));
  return promise;
}
function readManifestProject(project: string, options?: ClientOptions): Promise<GenesisNode[]> {
  return measureManifestRequest(project, 'GET', () => read(project, options));
}

export function getNodes(project: string, options?: ClientOptions): Promise<GenesisNode[]> {
  return readManifestProject(project, options);
}
export function createNode(project: string, fields: NewNodeFields, options?: ClientOptions): Promise<void> {
  const key = `create:${project}:${JSON.stringify(fields)}`;
  failedUpdateChecks.set(key, async () => (await readManifestProject(project, options)).some((row) => Object.entries(fields).filter(([field]) => field !== '/text' && field !== 'parentId').every(([field, value]) => String(row.fieldValues[field] ?? '') === value)));
  const promise = track(key, () => measureManifestRequest(project, 'POST', () => create(project, fields, options)), true);
  void promise.then(() => failedUpdateChecks.delete(key), () => undefined);
  return promise;
}
export function updateNode(project: string, id: string, fields: Record<string, string>, options?: ClientOptions): Promise<void> {
  const key = `update:${project}:${id}:${Object.keys(fields).sort().join(',')}`;
  failedUpdateChecks.set(key, async () => {
    const row = (await readManifestProject(project, options)).find((entry) => entry.id === id);
    return Boolean(row && Object.entries(fields).every(([field, value]) => String(row.fieldValues[field] ?? '') === value));
  });
  const promise = track(key, () => measureManifestRequest(project, 'PATCH', () => update(project, id, fields, options), id), true);
  void promise.then(() => failedUpdateChecks.delete(key), () => undefined);
  return promise;
}
export function deleteNode(project: string, id: string, options?: ClientOptions): Promise<void> {
  const key = `delete:${project}:${id}`;
  failedUpdateChecks.set(key, async () => !(await readManifestProject(project, options)).some((row) => row.id === id));
  const promise = track(key, () => measureManifestRequest(project, 'DELETE', () => remove(project, id, options), id), true);
  void promise.then(() => failedUpdateChecks.delete(key), () => undefined);
  return promise;
}
export function trackManifestOperation<T>(operation: () => Promise<T>, key = ''): Promise<T> {
  return track(`operation:${key}`, operation, Boolean(key));
}
export async function waitForManifestSaves(): Promise<void> {
  const deadline = Date.now() + 30000;
  while (pending.size) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([Promise.allSettled([...pending]), new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error('A check-in or tab save is still pending. The session stays open. Wait for its Saved indicator, then retry Finish and Save.')), Math.max(0, deadline - Date.now())); })]);
    } finally { if (timer !== undefined) clearTimeout(timer); }
  }
  for (const key of [...failures.keys()]) {
    const verify = failedUpdateChecks.get(key);
    if (verify && await verify()) { failures.delete(key); failedUpdateChecks.delete(key); }
  }
  if (failures.size) throw new Error(`A previous Manifest save needs retry before finalizing: ${[...failures.values()].map((error) => error.message).join('; ')}`);
}
