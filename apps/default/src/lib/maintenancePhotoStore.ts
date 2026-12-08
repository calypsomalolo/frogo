export type PhotoState = 'captured' | 'uploading' | 'uploaded' | 'attaching' | 'attached-and-verified' | 'pending-synchronization' | 'failed';
export type StoredUpload = { url: string; attachmentId: string; fileName: string; fileSize: number };
export type PhotoJob = { key: string; file?: Blob; fileName: string; uploaded?: StoredUpload; state: PhotoState; workOrderId?: string; submissionKey?: string; boat?: string; person?: string; phase?: 'before' | 'during' | 'after'; readyToAttach?: boolean; writeStarted?: boolean; associationId?: string; error?: string };
let database: Promise<IDBDatabase> | undefined;
function openDatabase() {
  if (!database) database = new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('frogo-maintenance-photos-v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('jobs', { keyPath: 'key' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = undefined; reject(new Error('Photo recovery storage could not be opened. Keep this screen open.')); };
  });
  return database;
}
export async function putPhotoJob(job: PhotoJob): Promise<void> {
  const db = await openDatabase();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction('jobs', 'readwrite');
    tx.objectStore('jobs').put(job);
    tx.oncomplete = () => resolve();
    tx.onerror = tx.onabort = () => reject(new Error('The photo could not be retained for automatic recovery. Keep this screen open.'));
  });
  window.dispatchEvent(new Event('frogo:photo-sync-updated'));
}
export async function getPhotoJobs(): Promise<PhotoJob[]> {
  const db = await openDatabase();
  return new Promise((resolve, reject) => {
    const request = db.transaction('jobs').objectStore('jobs').getAll();
    request.onsuccess = () => resolve(request.result as PhotoJob[]);
    request.onerror = () => reject(new Error('Pending photos could not be read.'));
  });
}
export async function photoFingerprint(file: Blob): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
