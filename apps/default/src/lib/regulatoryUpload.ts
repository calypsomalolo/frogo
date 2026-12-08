/*
 * Frogo Media upload for regulatory documents (permits, licences, insurance
 * certificates, business licences). It is the same Taskade Media webhook every
 * other document flow in this app saves through, which stores any file type and
 * returns a permanent `https://files.taskade.com/...` reference.
 *
 * The Compliance Library uploader stays untouched: it is PDF-only and locked.
 */

const MEDIA_UPLOAD_URL = '/api/taskade/webhooks/01KXGPXXFYC1E78DAX11PGQ6GK/run';
const MAX_BYTES = 25 * 1024 * 1024;
const START_TIMEOUT_MS = 20_000;

export interface RegulatoryUpload {
  fileUrl: string;
  fileId: string;
  fileName: string;
  fileSize: number;
}

export const REGULATORY_ACCEPT = '.pdf,.jpg,.jpeg,.png,.heic,.heif,.doc,.docx,.xls,.xlsx';
const ALLOWED_EXTENSIONS = ['pdf', 'jpg', 'jpeg', 'png', 'heic', 'heif', 'doc', 'docx', 'xls', 'xlsx'];

export function validateRegulatoryFile(file: File): void {
  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  if (!ALLOWED_EXTENSIONS.includes(extension)) {
    throw new Error('Choose a PDF, photo, Word or Excel file.');
  }
  if (file.size > MAX_BYTES) {
    throw new Error('That file is larger than 25 MB. Choose a smaller copy.');
  }
}

/**
 * Waits for the media response instead of cancelling an in-flight phone upload
 * after an idle interval, so a slow connection on the water still finishes.
 */
export function uploadManifestFileLive(file: File): Promise<RegulatoryUpload> {
  validateRegulatoryFile(file);
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', file);
    body.append('filename', file.name);

    const request = new XMLHttpRequest();
    let settled = false;
    let started = false;
    const startTimer = window.setTimeout(() => {
      if (!started) {
        settled = true;
        reject(new Error('Frogo Media did not begin within 20 seconds. Check the connection and try again.'));
      }
    }, START_TIMEOUT_MS);

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(startTimer);
      callback();
    };

    request.open('POST', MEDIA_UPLOAD_URL, true);
    request.upload.onloadstart = () => { started = true; };
    request.upload.onprogress = () => { started = true; };
    request.onloadstart = () => { started = true; };
    request.onerror = () => finish(() => reject(new Error('Frogo Media could not be reached. Check the connection and try again.')));
    request.onabort = () => finish(() => reject(new Error('The upload was cancelled. Choose the file again to retry.')));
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

    request.send(body);
  });
}
