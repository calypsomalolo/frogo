import { createNode, getNodesIfChanged, type GenesisNode } from '@/lib/genesis-data';
import { GatewayInvalidFieldsError } from '@/lib/genesis-gateway';
import { readOptionId } from '@/lib/maintenanceSelects';
async function freshNodes(projectId: string): Promise<GenesisNode[]> {
  const result = await getNodesIfChanged(projectId, null);
  if (!result.changed || !Array.isArray(result.nodes)) throw new Error('The saved records could not be verified.');
  return result.nodes;
}
import { getFieldValue } from '@/lib/genesis-data/fields';
import { runFlow, type FlowOutput } from '@/lib/genesis-flows';
import { getPhotoJobs, putPhotoJob, photoFingerprint } from '@/lib/maintenancePhotoStore';
import { resolveMaintenancePhotoRecord } from '@/lib/maintenancePhotoRecord';

const PHOTO_PROJECT_ID = 'BowDgvC7wgPTmMxC';
const PHOTO_FLOW_ID = '01M1FP27EK0B33R550TFRCH21K';

const FIELD = {
  workOrder: '/attributes/@wopwo1',
  phase: '/attributes/@wopph1',
  uploadedBy: '/attributes/@wopby1',
  attachmentId: '/attributes/@wopaid',
  uploadedAt: '/attributes/@wopat1',
  boat: '/attributes/@wopbt1',
  fileName: '/attributes/@wopfnm',
  fileSize: '/attributes/@wopfsz',
  url: '/attributes/@wopurl',
  caption: '/attributes/@wopcap',
} as const;

const BOAT_OPTION: Record<string, string> = { calypso: 'calypso', malolo: 'malolo', quicksilver: 'quicksilver' };

export type UploadedPhoto = { url: string; attachmentId: string; fileName: string; fileSize: number };

export type WorkOrderPhoto = { id: string; url: string; attachmentId: string; fileName: string; uploadedAt: string; caption: string; workOrderId?: string };

const MAX_EDGE = 2000;
const TARGET_BYTES = 1_400_000;

/**
 * Re-encodes oversized photos so a 12MP phone capture uploads reliably while
 * maintenance detail (part numbers, corrosion, serial plates) stays readable.
 * Small files are returned untouched.
 */
export async function compressPhoto(file: File): Promise<File> {
  const isImage = file.type.startsWith('image/');
  if (!isImage) return file;
  const heic = /image\/hei[cf]/i.test(file.type) || /\.hei[cf]$/i.test(file.name);
  const needsWork = file.size > TARGET_BYTES || heic;
  if (!needsWork) return file;
  try {
    const bitmap = await loadBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) return file;
    context.drawImage(bitmap, 0, 0, width, height);
    if ('close' in bitmap && typeof bitmap.close === 'function') bitmap.close();
    for (const quality of [0.82, 0.7, 0.58]) {
      const blob = await toBlob(canvas, quality);
      if (!blob) return file;
      const smallEnough = blob.size <= TARGET_BYTES;
      const lastAttempt = quality === 0.58;
      if (smallEnough || lastAttempt) {
        const smaller = blob.size < file.size;
        if (!smaller && !heic) return file;
        return new File([blob], renameToJpeg(file.name), { type: 'image/jpeg', lastModified: Date.now() });
      }
    }
    return file;
  } catch {
    return file;
  }
}

const renameToJpeg = (name: string) => `${name.replace(/\.[^.]+$/, '') || 'photo'}.jpg`;

const toBlob = (canvas: HTMLCanvasElement, quality: number) => new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));

async function loadBitmap(file: File): Promise<ImageBitmap | HTMLImageElement> {
  const canDecode = typeof createImageBitmap === 'function';
  if (canDecode) {
    try {
      return await createImageBitmap(file);
    } catch {
      /* falls through to the img decode path below */
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'sync';
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('decode failed'));
      image.src = url;
    });
    return image;
  } finally {
    setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

/**
 * Uploads one photo to Frogo's shared media storage and returns its permanent
 * URL and attachment id. Reuses the shared Work Order Photo Upload flow through the
 * Genesis Flows SDK, so the gateway converts the File into a real media URL that the
 * flow's Save-file step accepts (the old hand-built request sent raw form data that
 * skipped that conversion).
 */
const uploads = new Map<string, Promise<UploadedPhoto>>();
export async function uploadPhoto(file: File, onProgress?: (percent: number) => void): Promise<UploadedPhoto> {
  const key = await photoFingerprint(file);
  const old = (await getPhotoJobs()).find((job) => job.key === key);
  if (old?.uploaded) { onProgress?.(100); return old.uploaded; }
  const running = uploads.get(key);
  if (running) return running;
  const task = performUpload(file, key, onProgress);
  uploads.set(key, task);
  try { return await task; } finally { uploads.delete(key); }
}
async function performUpload(file: File, key: string, onProgress?: (percent: number) => void): Promise<UploadedPhoto> {
  const old = (await getPhotoJobs()).find((job) => job.key === key);
  await putPhotoJob({ ...old, key, file, fileName: file.name, state: 'uploading' });
  onProgress?.(10);
  let output: FlowOutput | undefined;
  try {
    const result = await runFlow(PHOTO_FLOW_ID, { file, filename: file.name }, { idempotencyKey: `maintenance-photo-${key}` });
    output = result.output;
  } catch (error) {
    const message = error instanceof Error ? error.message : '';
    const current = (await getPhotoJobs()).find((job) => job.key === key);
    await putPhotoJob({ ...current, key, file, fileName: file.name, state: 'pending-synchronization', error: message || 'Upload confirmation is pending.' });
    if (/turn|off|disabled|403|forbidden/i.test(message)) {
      throw new Error('Photo storage is not ready yet. Retry in a moment, or report the problem.');
    }
    throw new Error('The photo could not be uploaded. Check the connection and retry.');
  }
  const url = String(output?.fileUrl ?? '').trim();
  const attachmentId = String(output?.fileId ?? '').trim();
  if (!/^https:\/\//i.test(url)) {
    await putPhotoJob({ ...old, key, file, fileName: file.name, state: 'failed', error: 'Storage did not return a permanent photo link.' });
    throw new Error('Storage did not return a permanent photo link. The photo is retained; contact maintenance management.');
  }
  const uploaded = { url, attachmentId, fileName: String(output?.fileName ?? '').trim() || file.name, fileSize: file.size };
  const current = (await getPhotoJobs()).find((job) => job.key === key);
  await putPhotoJob({ ...current, key, file, fileName: file.name, state: 'uploaded', uploaded });
  onProgress?.(100);
  return uploaded;
}

/**
 * Permanently links already-uploaded photos to a saved work order id.
 *
 * Every photo is checked against the ones already linked to that work order, so a
 * retried attachment pass (after a failed upload, or a second press of a retry
 * button) never creates a second gallery row for the same picture.
 */
export async function linkPhotosToWorkOrder(workOrderId: string, boat: string, uploadedBy: string, photos: UploadedPhoto[]) {
  if (!workOrderId) throw new Error('A saved work-order ID is required to attach photos.');
  const keys: string[] = [];
  const jobs = await getPhotoJobs();
  for (const photo of photos) {
    const prior = jobs.find((job) => job.workOrderId === workOrderId && job.uploaded?.url === photo.url);
    const key = prior?.key || `association:${workOrderId}:${photo.attachmentId || photo.url}`;
    keys.push(key);
    const existing = prior || jobs.find((job) => job.key === key);
    if (existing?.state === 'attached-and-verified') continue;
    await putPhotoJob({ ...existing, key, workOrderId, boat, person: uploadedBy, readyToAttach: true, fileName: photo.fileName, uploaded: photo, state: 'pending-synchronization' });
  }
  await synchronizeMaintenancePhotos(false);
  const remaining = await getPhotoJobs();
  if (keys.some((key) => remaining.find((job) => job.key === key)?.state !== 'attached-and-verified')) {
    throw new Error('Report saved - photos will synchronize automatically.');
  }
}

/** Binds captured bytes before the form can navigate away, including failed uploads. */
export async function retainMaintenancePhotos(workOrderId: string, submissionKey: string, boat: string, person: string, drafts: Array<{ file: File; uploaded?: UploadedPhoto }>, phase?: 'before' | 'during' | 'after', readyToAttach = true): Promise<void> {
  for (const draft of drafts) {
    const fingerprint = await photoFingerprint(draft.file);
    const key = `association:${submissionKey || workOrderId}:${fingerprint}`;
    const jobs = await getPhotoJobs();
    const old = jobs.find((job) => job.key === key);
    const cached = jobs.find((job) => job.key === fingerprint);
    await putPhotoJob({ ...old, key, file: draft.file, fileName: draft.file.name, uploaded: draft.uploaded || old?.uploaded || cached?.uploaded, workOrderId, submissionKey, boat, person, phase: phase || old?.phase, readyToAttach, state: old?.state === 'attached-and-verified' ? old.state : 'pending-synchronization' });
  }
  if (drafts.length) reconcileLater(submissionKey || workOrderId);
}

const reconciliationTimers = new Map<string, number[]>();
function reconcileLater(scope: string) {
  if (reconciliationTimers.has(scope)) return;
  const timers = [5000, 30000, 120000].map((delay) => window.setTimeout(() => {
    void synchronizeMaintenancePhotos(false).catch((error) => window.dispatchEvent(new CustomEvent('frogo:photo-sync-error', { detail: String(error) })));
    if (delay === 120000) reconciliationTimers.delete(scope);
  }, delay));
  reconciliationTimers.set(scope, timers);
}
let syncInFlight: Promise<void> | undefined;
export function synchronizeMaintenancePhotos(resumeUploads = true): Promise<void> {
  if (syncInFlight) return syncInFlight;
  const run = async () => {
    if (!navigator.onLine) return;
    let jobs = await getPhotoJobs();
    for (const job of jobs) {
      if (job.state === 'attached-and-verified' || (!job.workOrderId && !job.submissionKey)) continue;
      if (job.readyToAttach === false) {
        // A new-record stage becomes attachable only with evidence the primary write landed.
        if (job.workOrderId || !job.submissionKey) continue;
        try {
          const savedId = await resolveMaintenancePhotoRecord(job.submissionKey);
          if (!savedId) continue;
          job.workOrderId = savedId; job.readyToAttach = true; await putPhotoJob(job);
        } catch { continue; }
      }
      try {
        if (!job.workOrderId && job.submissionKey) job.workOrderId = await resolveMaintenancePhotoRecord(job.submissionKey);
        if (!job.workOrderId) continue;
        if (!job.uploaded && job.file && resumeUploads) {
          job.uploaded = await uploadPhoto(new File([job.file], job.fileName, { type: job.file.type }));
          await putPhotoJob(job);
        }
        if (!job.uploaded) continue;
        const uploaded = job.uploaded;
        const fleet = await freshNodes('474wkz2BmbpiHfbW');
        if (!Array.isArray(fleet)) throw new Error('Maintenance records could not be read reliably.');
        const target = fleet.find((row) => row.id === job.workOrderId);
        if (!target) { await putPhotoJob(job); continue; }
        const actualBoat = readOptionId(target, '@boat1') || getFieldValue(target, 'Boat') || '';
        if (actualBoat && job.boat && actualBoat.toLowerCase() !== job.boat.toLowerCase()) throw new Error('The vessel does not match the saved work order. Attachment held for review.');
        const linked = await loadWorkOrderPhotos(job.workOrderId);
        if (linked.some((photo) => photo.url === uploaded.url || (uploaded.attachmentId && photo.attachmentId === uploaded.attachmentId))) {
          job.state = 'attached-and-verified'; job.error = ''; await putPhotoJob(job); continue;
        }
        // An uncertain POST is read-only from here on. Never recreate against a stale list.
        const claimed = (await getPhotoJobs()).find((other) => other.key !== job.key && other.workOrderId === job.workOrderId && other.uploaded?.url === uploaded.url && other.writeStarted);
        if (job.writeStarted || claimed) {
          job.state = 'pending-synchronization';
          job.error = 'Attachment confirmation is pending. No second attachment will be created.';
          await putPhotoJob(job); continue;
        }
        job.state = 'attaching'; job.writeStarted = true;
        await putPhotoJob(job);
        const fields: Record<string, string | number> = {
          '/text': `${job.boat || 'Fleet'} - ${uploaded.fileName}`,
          [FIELD.workOrder]: job.workOrderId, [FIELD.url]: uploaded.url,
          [FIELD.fileName]: uploaded.fileName, [FIELD.uploadedAt]: new Date().toISOString(),
        };
        if (job.phase) fields[FIELD.phase] = job.phase;
        if (uploaded.attachmentId) fields[FIELD.attachmentId] = uploaded.attachmentId;
        if (uploaded.fileSize > 0) fields[FIELD.fileSize] = uploaded.fileSize;
        if (job.person) fields[FIELD.uploadedBy] = job.person;
        const boatOption = BOAT_OPTION[(job.boat || '').toLowerCase()];
        if (boatOption) fields[FIELD.boat] = boatOption;
        const result = await createNode(PHOTO_PROJECT_ID, fields);
        job.associationId = result.id || undefined;
        if (result.ignoredKeys.length) throw new Error('Some photo fields were not saved: ' + result.ignoredKeys.join(', '));
        job.state = 'pending-synchronization'; await putPhotoJob(job);
        for (let attempt = 0; attempt < 3; attempt += 1) {
          if (attempt) await new Promise((resolve) => setTimeout(resolve, attempt * 600));
          const verified = await loadWorkOrderPhotos(job.workOrderId);
          if (verified.some((photo) => photo.url === uploaded.url && (!job.associationId || photo.id === job.associationId))) {
            job.state = 'attached-and-verified'; job.error = ''; await putPhotoJob(job); break;
          }
        }
      } catch (error) {
        job.state = error instanceof GatewayInvalidFieldsError ? 'failed' : 'pending-synchronization';
        if (error instanceof GatewayInvalidFieldsError) job.writeStarted = false;
        job.error = error instanceof Error ? error.message : 'Photo synchronization did not finish.';
        await putPhotoJob(job);
      }
    }
    jobs = await getPhotoJobs();
    window.dispatchEvent(new Event('frogo:photo-sync-updated'));
  };
  const locks = navigator.locks;
  const pending: Promise<void> = locks ? Promise.resolve(locks.request('frogo-maintenance-photo-sync', async () => { await run(); })).then(() => undefined) : run();
  syncInFlight = pending.finally(() => { syncInFlight = undefined; });
  return syncInFlight;
}
if (typeof window !== 'undefined') {
  const resume = () => { void synchronizeMaintenancePhotos().catch((error) => window.dispatchEvent(new CustomEvent('frogo:photo-sync-error', { detail: String(error) }))); };
  window.addEventListener('online', resume);
  window.addEventListener('pageshow', resume);
  resume();
  // Bounded read/attach reconciliation only. Never run an upload flow on a timer.
  for (const delay of [5000, 30000, 120000]) window.setTimeout(() => { void synchronizeMaintenancePhotos(false).catch(() => undefined); }, delay);
}

const READ = {
  workOrder: ['Work Order ID', FIELD.workOrder],
  attachmentId: ['Attachment ID', FIELD.attachmentId],
  uploadedAt: ['Uploaded At', FIELD.uploadedAt],
  fileName: ['File Name', FIELD.fileName],
  url: ['Photo URL', FIELD.url],
  caption: ['Caption', FIELD.caption],
} as const;

const read = (node: GenesisNode, keys: readonly string[]) => getFieldValue(node, ...keys) ?? '';

/**
 * Equipment photos are linked to the equipment's own records, so the equipment
 * card shows the newest photo already on file. Nothing is uploaded here.
 */
export async function loadPhotosForWorkOrders(workOrderIds: string[]): Promise<WorkOrderPhoto[]> {
  const ids = new Set(workOrderIds.filter(Boolean));
  if (!ids.size) return [];
  const nodes = await freshNodes(PHOTO_PROJECT_ID);
  return nodes
    .filter((node) => ids.has(read(node, READ.workOrder).trim()) && read(node, READ.url).trim().length > 0)
    .map((node) => ({
      id: node.id,
      url: read(node, READ.url),
      attachmentId: read(node, READ.attachmentId),
      fileName: read(node, READ.fileName) || 'Photo',
      uploadedAt: read(node, READ.uploadedAt),
      caption: read(node, READ.caption),
      workOrderId: read(node, READ.workOrder).trim(),
    }))
    .sort((left, right) => (right.uploadedAt || '').localeCompare(left.uploadedAt || ''));
}

/** Loads every photo permanently linked to one work order id. */
export async function loadWorkOrderPhotos(workOrderId: string): Promise<WorkOrderPhoto[]> {
  if (!workOrderId) return [];
  const nodes = await freshNodes(PHOTO_PROJECT_ID);
  return nodes
    .filter((node) => read(node, READ.workOrder).trim() === workOrderId && read(node, READ.url).trim().length > 0)
    .map((node) => ({
      id: node.id,
      url: read(node, READ.url),
      attachmentId: read(node, READ.attachmentId),
      fileName: read(node, READ.fileName) || 'Photo',
      uploadedAt: read(node, READ.uploadedAt),
      caption: read(node, READ.caption),
    }));
}
