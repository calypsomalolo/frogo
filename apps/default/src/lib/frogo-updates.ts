import { useEffect, useRef } from 'react';

const UPDATE_KEY = 'frogo:update-release';
const EXPECTED_KEY = 'frogo:expected-release';
const RESTORE_KEY = 'frogo:update-form-backup';
const UPDATED_KEY = 'frogo:updated-notice';
const DEFER_WINDOW_MS = 30 * 60 * 1000;

export type FrogoRelease = {
  fingerprint: string;
  checkedAt: string;
  buildDate: string;
};

type UpdateParticipant = {
  id: string;
  isDirty: () => boolean;
  isBusy: () => boolean;
  save: () => Promise<boolean>;
  snapshot: () => unknown;
};

type GenericDraft = {
  selector: string;
  value: string | boolean;
  kind: 'input' | 'textarea' | 'select';
};

const participants = new Map<string, UpdateParticipant>();
let activeRequests = 0;
let initialized = false;
let genericDraftDirty = false;
let releaseFetch: typeof window.fetch | null = null;

function storageAvailable() {
  return typeof window !== 'undefined' && typeof window.sessionStorage !== 'undefined';
}

function normalizeHtml(html: string) {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
}

async function digest(text: string) {
  const bytes = new TextEncoder().encode(text);
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
}

export async function getPublishedFrogoRelease(): Promise<FrogoRelease> {
  const request = releaseFetch || window.fetch.bind(window);
  const response = await request(`${window.location.origin}/?frogo-release=${Date.now()}`, {
    cache: 'no-store',
    headers: { 'Cache-Control': 'no-cache' },
  });
  if (!response.ok) throw new Error('The published Frogo release could not be checked.');
  const html = normalizeHtml(await response.text());
  const fingerprint = await digest(html);
  const dateHeader = response.headers.get('date');
  return {
    fingerprint,
    checkedAt: new Date().toISOString(),
    buildDate: dateHeader ? new Date(dateHeader).toISOString() : new Date().toISOString(),
  };
}

export function getCurrentFrogoRelease(): FrogoRelease | null {
  if (!storageAvailable()) return null;
  try {
    const value = window.sessionStorage.getItem(UPDATE_KEY);
    return value ? JSON.parse(value) as FrogoRelease : null;
  } catch {
    return null;
  }
}

export function setCurrentFrogoRelease(release: FrogoRelease) {
  if (storageAvailable()) window.sessionStorage.setItem(UPDATE_KEY, JSON.stringify(release));
}

export function getExpectedFrogoRelease() {
  return storageAvailable() ? window.sessionStorage.getItem(EXPECTED_KEY) : null;
}

export function clearExpectedFrogoRelease() {
  if (storageAvailable()) window.sessionStorage.removeItem(EXPECTED_KEY);
}

export function registerUpdateParticipant(participant: UpdateParticipant) {
  participants.set(participant.id, participant);
  return () => { participants.delete(participant.id); };
}

export function useFrogoUpdateProtection(participant: UpdateParticipant) {
  const ref = useRef(participant);
  ref.current = participant;

  useEffect(() => registerUpdateParticipant({
    id: participant.id,
    isDirty: () => ref.current.isDirty(),
    isBusy: () => ref.current.isBusy(),
    save: () => ref.current.save(),
    snapshot: () => ref.current.snapshot(),
  }), [participant.id]);
}

function safeSelectorValue(value: string) {
  return value.replace(/([\\"'#.\[\]])/g, '\\$1');
}

function elementSelector(element: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement) {
  const marker = element.getAttribute('data-field-id') || element.id || element.name;
  if (marker) {
    const safeMarker = safeSelectorValue(marker);
    return `[data-field-id="${safeMarker}"], #${safeMarker}, [name="${safeMarker}"]`;
  }
  const controls = Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'));
  return `input,textarea,select:nth-of-type(${Math.max(1, controls.indexOf(element) + 1)})`;
}

function captureGenericDrafts(): GenericDraft[] {
  return Array.from(document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>('input, textarea, select'))
    .filter((element) => !element.disabled && element.type !== 'password' && element.type !== 'hidden')
    .map((element) => ({
      selector: elementSelector(element),
      value: element instanceof HTMLInputElement && (element.type === 'checkbox' || element.type === 'radio') ? element.checked : element.value,
      kind: element instanceof HTMLTextAreaElement ? 'textarea' : element instanceof HTMLSelectElement ? 'select' : 'input',
    }));
}

function restoreGenericDrafts() {
  if (!storageAvailable()) return;
  try {
    const raw = window.sessionStorage.getItem(RESTORE_KEY);
    if (!raw) return;
    const stored = JSON.parse(raw) as { generic?: GenericDraft[] } | GenericDraft[];
    const drafts = Array.isArray(stored) ? stored : stored.generic || [];
    window.setTimeout(() => {
      drafts.forEach((draft) => {
        const element = document.querySelector<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>(draft.selector);
        if (!element) return;
        if (typeof draft.value === 'boolean' && element instanceof HTMLInputElement) {
          element.checked = draft.value;
        } else if (typeof draft.value === 'string') {
          element.value = draft.value;
        }
        element.dispatchEvent(new Event('input', { bubbles: true }));
        element.dispatchEvent(new Event('change', { bubbles: true }));
      });
      window.sessionStorage.removeItem(RESTORE_KEY);
    }, 900);
  } catch {
    window.sessionStorage.removeItem(RESTORE_KEY);
  }
}

function installNetworkTracker() {
  if (initialized || typeof window === 'undefined') return;
  initialized = true;
  const originalFetch = window.fetch.bind(window);
  releaseFetch = originalFetch;
  window.fetch = async (...args) => {
    activeRequests += 1;
    try {
      return await originalFetch(...args);
    } finally {
      activeRequests = Math.max(0, activeRequests - 1);
    }
  };

  document.addEventListener('input', (event) => {
    const target = event.target;
    if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement) {
      genericDraftDirty = true;
    }
  }, true);
}

export function useFrogoUpdateRuntime() {
  useEffect(() => {
    installNetworkTracker();
    restoreGenericDrafts();
  }, []);
}

export function isUpdateSafe() {
  const participantBusy = Array.from(participants.values()).some((participant) => participant.isBusy());
  return activeRequests === 0 && !participantBusy;
}

export function hasUnsavedFrogoWork() {
  const participantDirty = Array.from(participants.values()).some((participant) => participant.isDirty());
  return participantDirty || genericDraftDirty;
}

export async function saveFrogoWorkForUpdate() {
  if (!isUpdateSafe()) return false;
  const active = Array.from(participants.values()).filter((participant) => participant.isDirty());
  const saved = await Promise.all(active.map((participant) => participant.save()));
  if (saved.some((result) => !result)) return false;
  genericDraftDirty = false;
  return true;
}

export function preserveFrogoWorkForUpdate() {
  if (!storageAvailable()) return;
  const protectedSnapshots = Array.from(participants.values())
    .filter((participant) => participant.isDirty())
    .map((participant) => ({ id: participant.id, data: participant.snapshot() }));
  window.sessionStorage.setItem(RESTORE_KEY, JSON.stringify({ generic: captureGenericDrafts(), protectedSnapshots }));
}

export function deferUntil() {
  return Date.now() + DEFER_WINDOW_MS;
}

export function reloadIntoRelease(release: FrogoRelease) {
  if (!storageAvailable()) return;
  window.sessionStorage.setItem(UPDATED_KEY, release.fingerprint);
  window.sessionStorage.setItem(EXPECTED_KEY, release.fingerprint);
  window.location.reload();
}

export function getPendingUpdatedRelease() {
  if (!storageAvailable()) return null;
  return window.sessionStorage.getItem(UPDATED_KEY);
}

export function clearUpdatedNotice() {
  if (storageAvailable()) window.sessionStorage.removeItem(UPDATED_KEY);
}
