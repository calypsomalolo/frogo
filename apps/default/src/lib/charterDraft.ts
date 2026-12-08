import type { CharterPassengerRead } from './manifestCharterRead';

export interface CharterDraft {
  fingerprint: string;
  charterName: string;
  fileUrl: string;
  fileName: string;
  rawText: string;
  passengers: CharterPassengerRead[];
  sourceRows: number;
  unmatchedRows: number;
  unreadable: string;
  state: 'uploaded' | 'extracted' | 'saving' | 'finished';
  checkInKey?: string;
}

export function draftKey(boatId: string, tripDate: string): string {
  return `frogo:charter:${boatId}:${tripDate}`;
}

export function readDraft(key: string): CharterDraft | null {
  try {
    const draft = JSON.parse(localStorage.getItem(key) || 'null') as CharterDraft | null;
    return draft?.fileUrl && typeof draft.fileUrl === 'string' ? draft : null;
  } catch { return null; }
}

export function saveDraft(key: string, draft: CharterDraft): void {
  localStorage.setItem(key, JSON.stringify(draft));
}

export async function fileFingerprint(file: File): Promise<string> {
  const hash = await crypto.subtle.digest('SHA-256', await file.arrayBuffer());
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

const active = new Set<string>();
export function acquireCharterJob(key: string): boolean {
  if (active.has(key)) return false;
  const other = Number(localStorage.getItem(`${key}:active`) || '0');
  if (other > Date.now()) return false;
  active.add(key);
  localStorage.setItem(`${key}:active`, String(Date.now() + 180000));
  return true;
}

export function extendCharterJob(key: string): void {
  if (active.has(key)) localStorage.setItem(`${key}:active`, String(Date.now() + 180000));
}

export function releaseCharterJob(key: string): void {
  active.delete(key);
  localStorage.removeItem(`${key}:active`);
}
