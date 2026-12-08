/*
 * Uploads a FareHarbor passenger manifest (PDF or photo) to Frogo Media so it
 * can be handed to the manifest-reading automation as a permanent URL.
 *
 * Reuses the same Frogo Media webhook every other upload in this app saves
 * documents through - it stores any file type and returns a permanent
 * `https://files.taskade.com/...` reference.
 */

const MEDIA_UPLOAD_URL = '/api/taskade/webhooks/01KXGPXXFYC1E78DAX11PGQ6GK/run';
const REQUEST_START_TIMEOUT_MS = 10_000;
const ACTIVITY_TIMEOUT_MS = 90_000;

export interface ManifestUpload {
  fileUrl: string;
  fileId: string;
  fileName: string;
  fileSize: number;
}

export type ManifestUploadState = 'requesting' | 'uploading' | 'receiving';

const MAX_MANIFEST_BYTES = 25 * 1024 * 1024;

export async function validateManifestFile(file: File): Promise<void> {
  const isPdf = file.type === 'application/pdf' || file.name.toLowerCase().endsWith('.pdf');
  const isImage = file.type.startsWith('image/');
  if (!isPdf && !isImage) {
    throw new Error('Choose a PDF or a photo (JPG, PNG, HEIC) of the manifest.');
  }
  if (file.size > MAX_MANIFEST_BYTES) {
    throw new Error('That file is too large. Choose a manifest under 25 MB.');
  }
  if (isPdf) {
    const header = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer());
    if (!header.includes('%PDF-')) throw new Error('Choose a valid PDF document.');
  }
}

/** Uploads the manifest file and returns its permanent Frogo Media reference. */
/**
 * Restored direct transport for the regular FareHarbor manifest picker.
 * It intentionally waits for the media response instead of cancelling an
 * in-flight iPhone or Android file-picker upload after an idle interval.
 */
export function uploadRegularManifestFile(
  file: File,
  onProgress?: (loaded: number, total: number) => void,
  onState?: (state: ManifestUploadState) => void,
): Promise<ManifestUpload> {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', file);
    body.append('filename', file.name);

    const request = new XMLHttpRequest();
    let settled = false;
    let started = false;
    const startTimer = window.setTimeout(() => {
      if (!started) {
        reject(new Error('Frogo Media did not begin within 10 seconds. Check your connection and retry.'));
      }
    }, REQUEST_START_TIMEOUT_MS);

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(startTimer);
      callback();
    };

    request.open('POST', MEDIA_UPLOAD_URL, true);
    request.upload.onloadstart = () => {
      started = true;
      onState?.('uploading');
    };
    request.upload.onprogress = (event) => {
      started = true;
      onState?.('uploading');
      if (event.lengthComputable) onProgress?.(event.loaded, event.total);
    };
    request.onloadstart = () => {
      started = true;
      onState?.('requesting');
    };
    request.onprogress = () => onState?.('receiving');
    request.onerror = () => finish(() => reject(new Error('Frogo Media could not be reached. Check your connection and try again.')));
    request.onabort = () => finish(() => reject(new Error('The file picker cancelled this upload. Choose the PDF again and retry.')));
    request.onload = () => {
      finish(() => {
        if (request.status < 200 || request.status >= 300) {
          const message = request.status === 413
            ? 'That file is too large for Frogo Media to accept.'
            : `Frogo Media could not save this file (${request.status || 'network error'}). Please try again.`;
          reject(new Error(message));
          return;
        }
        try {
          const response = JSON.parse(request.responseText) as {
            fileUrl?: string;
            fileId?: string;
            fileName?: string;
            body?: { fileUrl?: string; fileId?: string; fileName?: string };
          };
          const result = response.body ?? response;
          if (!result.fileUrl) throw new Error('Frogo Media did not return a file reference.');
          resolve({
            fileUrl: result.fileUrl,
            fileId: result.fileId || '',
            fileName: result.fileName || file.name,
            fileSize: file.size,
          });
        } catch (error) {
          reject(error instanceof Error ? error : new Error('Frogo Media did not return a readable response.'));
        }
      });
    };

    onState?.('requesting');
    request.send(body);
  });
}

export function uploadManifestFile(
  file: File,
  onProgress?: (loaded: number, total: number) => void,
  onState?: (state: ManifestUploadState) => void,
): Promise<ManifestUpload> {
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', file, file.name);
    body.append('filename', file.name);

    const request = new XMLHttpRequest();
    const controller = new AbortController();
    let settled = false;
    let requestStarted = false;
    let startTimer = 0;
    let activityTimer = 0;

    const clearTimers = () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(activityTimer);
    };
    const fail = (reason: Error) => {
      if (settled) return;
      settled = true;
      clearTimers();
      reject(reason);
    };
    const succeed = (result: ManifestUpload) => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve(result);
    };
    const noteActivity = (state: ManifestUploadState) => {
      requestStarted = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(activityTimer);
      onState?.(state);
      activityTimer = window.setTimeout(() => {
        controller.abort('Frogo Media stopped responding. Your file is ready to retry.');
      }, ACTIVITY_TIMEOUT_MS);
    };

    controller.signal.addEventListener(
      'abort',
      () => {
        if (request.readyState !== XMLHttpRequest.DONE) request.abort();
        const reason = controller.signal.reason;
        fail(new Error(typeof reason === 'string' ? reason : 'Upload was cancelled. Your file is ready to retry.'));
      },
      { once: true },
    );

    request.open('POST', MEDIA_UPLOAD_URL, true);
    request.upload.onloadstart = () => noteActivity('uploading');
    request.upload.onprogress = (event) => {
      noteActivity('uploading');
      if (event.lengthComputable) onProgress?.(event.loaded, event.total);
    };
    request.onloadstart = () => noteActivity('requesting');
    request.onprogress = () => noteActivity('receiving');
    request.onerror = () => fail(new Error('Frogo Media could not be reached. Check your connection and try again.'));
    request.onabort = () => fail(new Error('Upload was cancelled. Your file is ready to retry.'));
    request.onload = () => {
      noteActivity('receiving');
      if (request.status < 200 || request.status >= 300) {
        const message =
          request.status === 413
            ? 'That file is too large for Frogo Media to accept.'
            : `Frogo Media could not save this file (${request.status || 'network error'}). Please try again.`;
        fail(new Error(message));
        return;
      }
      try {
        const response = JSON.parse(request.responseText) as {
          fileUrl?: string;
          fileId?: string;
          fileName?: string;
          body?: { fileUrl?: string; fileId?: string; fileName?: string };
        };
        const result = response.body ?? response;
        if (!result.fileUrl) throw new Error('Frogo Media did not return a file reference.');
        succeed({
          fileUrl: result.fileUrl,
          fileId: result.fileId || '',
          fileName: result.fileName || file.name,
          fileSize: file.size,
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Frogo Media did not return a readable response.'));
      }
    };

    startTimer = window.setTimeout(() => {
      if (!requestStarted) controller.abort('Frogo Media did not begin within 10 seconds. Check your connection and retry.');
    }, REQUEST_START_TIMEOUT_MS);
    onState?.('requesting');
    request.send(body);
  });
}
