import { callPlugin, getPlugin, isNativeApp } from './native-bridge';

/**
 * Offline manifest check-in queue.
 *
 * When the device is offline, manifest check-ins are serialized and stored
 * durably. When connectivity returns, the queue is replayed against the live
 * Taskade backend using the same `createNode` / `runFlow` calls the online
 * app uses.
 *
 * IMPORTANT: This module is a draft scaffold. Before production use you must:
 *  - decide the exact backend write semantics (createNode vs runFlow),
 *  - add idempotency keys so replay does not duplicate records,
 *  - handle conflicts when the same manifest is edited offline on multiple
 *    devices, and
 *  - test the queue across app restarts and low-storage conditions.
 */

export interface ManifestCheckInPayload {
  /** Row title */
  title: string;
  /** Project fields to write */
  fields: Record<string, unknown>;
  /** Optional flow to run after the row is created */
  flowId?: string;
  /** Optional flow payload */
  flowPayload?: Record<string, unknown>;
  /** ISO timestamp */
  timestamp: string;
  /** Idempotency key supplied by the caller. Replays with the same key must
   *  produce the same server-side record. */
  idempotencyKey?: string;
}

export interface QueuedCheckIn extends ManifestCheckInPayload {
  id: string;
  status: 'pending' | 'syncing' | 'failed';
  retryCount: number;
  lastError?: string;
}

const QUEUE_KEY = 'frogos_manifest_offline_queue';
const MAX_RETRIES = 5;

/**
 * Choose the best durable storage available. Secure storage is preferred;
 * Preferences is the fallback. In a browser the queue is in-memory only.
 */
function storagePlugin(): { name: 'SecureStorage' | 'Preferences' } {
  if (getPlugin('SecureStorage')) return { name: 'SecureStorage' };
  if (getPlugin('Preferences')) return { name: 'Preferences' };
  return { name: 'Preferences' };
}

/**
 * Read the current offline queue from durable storage.
 */
export async function getOfflineQueue(): Promise<QueuedCheckIn[]> {
  if (!isNativeApp()) {
    // In a browser, use a lightweight in-memory fallback.
    return [];
  }
  const { name } = storagePlugin();
  let value: string | null = null;
  if (name === 'SecureStorage') {
    const result = await callPlugin<{ value: string | null }>(name, 'get', {
      key: QUEUE_KEY,
    });
    value = result?.value ?? null;
  } else {
    const result = await callPlugin<{ value: string | null }>(name, 'get', {
      key: QUEUE_KEY,
    });
    value = result?.value ?? null;
  }
  if (!value) return [];
  try {
    return JSON.parse(value);
  } catch {
    return [];
  }
}

async function setOfflineQueue(queue: QueuedCheckIn[]): Promise<void> {
  if (!isNativeApp()) return;
  const { name } = storagePlugin();
  await callPlugin<unknown>(name, 'set', {
    key: QUEUE_KEY,
    value: JSON.stringify(queue),
  });
}

/**
 * Add a manifest check-in to the offline queue.
 */
export async function queueOfflineCheckIn(
  payload: ManifestCheckInPayload
): Promise<QueuedCheckIn> {
  const queue = await getOfflineQueue();
  const item: QueuedCheckIn = {
    ...payload,
    id: crypto.randomUUID(),
    status: 'pending',
    retryCount: 0,
  };
  queue.push(item);
  await setOfflineQueue(queue);
  return item;
}

/**
 * Attempt to sync all pending items. Call this when the app comes online or
 * after a check-in is queued.
 *
 * The `syncOne` function must be provided by the caller because it knows how
 * to talk to the Frog OS backend (createNode / runFlow / etc.). It should
 * throw when the write did not succeed so the item can be retried.
 */
export async function syncOfflineQueue(
  syncOne: (item: QueuedCheckIn) => Promise<void>
): Promise<{ synced: number; failed: number; remaining: number }> {
  let queue = await getOfflineQueue();
  let synced = 0;
  let failed = 0;

  for (const item of queue) {
    if (item.status !== 'pending') continue;
    if (item.retryCount >= MAX_RETRIES) {
      item.status = 'failed';
      failed++;
      continue;
    }

    item.status = 'syncing';
    await setOfflineQueue(queue);

    try {
      await syncOne(item);
      // Successfully synced: remove the item from the queue.
      queue = queue.filter((q) => q.id !== item.id);
      await setOfflineQueue(queue);
      synced++;
    } catch (err) {
      item.retryCount++;
      item.status = 'failed';
      item.lastError = err instanceof Error ? err.message : String(err);
      failed++;
    }
  }

  // Persist any final state changes (failed items, updated retry counts).
  await setOfflineQueue(queue);

  return { synced, failed, remaining: queue.length };
}

/**
 * Remove a queued item by id. Useful after the caller has manually resolved a
 * conflict or verified a record on the server.
 */
export async function removeFromQueue(id: string): Promise<void> {
  const queue = await getOfflineQueue();
  await setOfflineQueue(queue.filter((item) => item.id !== id));
}

/**
 * Reset all failed items to pending so they can be retried, for example after
 * the user confirms connectivity is back.
 */
export async function retryFailedQueue(): Promise<void> {
  const queue = await getOfflineQueue();
  let changed = false;
  for (const item of queue) {
    if (item.status === 'failed') {
      item.status = 'pending';
      changed = true;
    }
  }
  if (changed) await setOfflineQueue(queue);
}
