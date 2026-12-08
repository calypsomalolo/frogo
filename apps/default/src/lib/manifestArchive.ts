import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { CHECKINS_PROJECT_ID, PARTIES_PROJECT_ID, loadedFromNodes, loadManifestCheckIn, type LoadedManifestCheckIn } from './manifestCheckins';
import { loadManifestCaptainLog } from './manifestCaptainLog';
import { tabFromRows } from './manifestTabs';
import { waitForManifestSaves } from './manifestPersistence';
import { ROSTER_MEMBERSHIP } from './manifestRosterValidation';
import { buildFinalManifestHtml, manifestReportFileName, type ManifestArchiveMeta, type ManifestReportSource } from './manifestFinalHtml';
import { buildManifestPassengerIndex, PASSENGER_INDEX_FIELD } from './manifestPassengerArchive';

const HTML = '/attributes/@mfhml';
const META = '/attributes/@mfarc';
const HISTORY = '/attributes/@mfhst';
export interface SavedManifestArchive { html: string; meta: ManifestArchiveMeta }
interface HistoricalManifestArchive extends SavedManifestArchive { preservedAt: string }
export class ManifestUnsettledTabsError extends Error {
  readonly count: number;
  constructor(count: number) { super(`${count} Guest Tab(s) remain open. Their status must be explicitly preserved when finalizing.`); this.name = 'ManifestUnsettledTabsError'; this.count = count; }
}
function archiveFromNode(node: GenesisNode, key: string): SavedManifestArchive | null {
  const html = getFieldValue(node, HTML);
  if (!html) return null;
  let meta: ManifestArchiveMeta;
  try { meta = JSON.parse(getFieldValue(node, META) ?? '') as ManifestArchiveMeta; }
  catch { throw new Error('The saved report details could not be read. No archived data was changed.'); }
  if (!meta || meta.version !== 1 || meta.checkInKey !== key || !meta.fileName || !meta.finalizedAt) throw new Error('The saved report details do not match this Manifest. No archived data was changed.');
  return { html, meta };
}
function archiveHistoryFromNode(node: GenesisNode, key: string): HistoricalManifestArchive[] {
  const raw = getFieldValue(node, HISTORY);
  if (!raw) return [];
  try { const parsed = JSON.parse(raw); return Array.isArray(parsed) ? parsed.filter((entry) => entry?.html && entry.meta?.checkInKey === key && entry.preservedAt) : []; }
  catch { throw new Error('Previous report history could not be read. No history was overwritten.'); }
}
export async function loadManifestArchiveState(key: string): Promise<{ completed: boolean; archive: SavedManifestArchive | null }> {
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  const node = nodes.find((row) => getFieldValue(row, '/attributes/@mckey') === key);
  if (!node || (getFieldValue(node, '/attributes/@mctrs') ?? '').toLowerCase() === 'trashed') throw new Error('This Manifest is not available in the Library.');
  return { completed: (getFieldValue(node, '/attributes/@mcsta') ?? '').toLowerCase() === 'completed', archive: archiveFromNode(node, key) };
}
function savedNotes(node: GenesisNode | undefined): string[] {
  return node ? Array.from(new Set(['/note', 'Notes', 'Crew Notes', 'Check-In Notes', 'Custom Notes'].map((key) => getFieldValue(node, key)?.trim() ?? '').filter(Boolean))) : [];
}
function jsonNotes(value: unknown): string[] {
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  return ['note', 'notes', 'customNotes', 'checkInNotes'].flatMap((key) => typeof record[key] === 'string' && String(record[key]).trim() ? [String(record[key]).trim()] : []);
}
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`).join(',')}}`;
  return JSON.stringify(value) ?? '';
}
export function manifestSnapshotSignature(session: GenesisNode, rows: GenesisNode[], key: string): string {
  const excluded = new Set([HTML, META, HISTORY, PASSENGER_INDEX_FIELD, '/attributes/@mccot', '/attributes/@mcsta', ROSTER_MEMBERSHIP]);
  const fields = Object.fromEntries(Object.entries(session.fieldValues).filter(([field]) => (field.startsWith('/attributes/') || field === '/note') && !excluded.has(field)));
  const relevant = rows.filter((row) => getFieldValue(row, '/attributes/@mpmid') === key || getFieldValue(row, '/attributes/@tikey') === key).sort((a, b) => a.id.localeCompare(b.id)).map((row) => ({ id: row.id, fields: Object.fromEntries(Object.entries(row.fieldValues).filter(([field]) => field.startsWith('/attributes/') || field === '/note' || field === '/text')) }));
  const value = canonical({ fields, rows: relevant });
  let a = 2166136261; let b = 5381;
  for (let index = 0; index < value.length; index += 1) { a = Math.imul(a ^ value.charCodeAt(index), 16777619); b = Math.imul(b, 33) ^ value.charCodeAt(index); }
  return `${value.length}:${(a >>> 0).toString(16)}:${(b >>> 0).toString(16)}`;
}
async function readSnapshot(key: string) {
  const [sessions, rows] = await Promise.all([getNodes(CHECKINS_PROJECT_ID), getNodes(PARTIES_PROJECT_ID)]);
  const session = sessions.find((row) => getFieldValue(row, '/attributes/@mckey') === key);
  const loaded = loadedFromNodes(key, sessions, rows);
  if (!session || !loaded?.checkIn.nodeId) throw new Error('This Manifest could not be loaded. Check your connection and retry.');
  return { session, rows, loaded, signature: manifestSnapshotSignature(session, rows, key) };
}
export async function loadManifestReportSource(key: string): Promise<{ source: ManifestReportSource; loaded: LoadedManifestCheckIn; session: GenesisNode; rows: GenesisNode[]; signature: string }> {
  const snapshot = await readSnapshot(key);
  const captainsLog = await loadManifestCaptainLog(snapshot.loaded.checkIn);
  const { loaded, session, rows } = snapshot;
  const notes: Record<string, string[]> = { session: [...savedNotes(session), ...jsonNotes(loaded.checkIn)] };
  const tabs: ManifestReportSource['tabs'] = {};
  for (const party of loaded.parties) {
    if (!party.nodeId) continue;
    const row = rows.find((entry) => entry.id === party.nodeId);
    tabs[party.nodeId] = tabFromRows(rows, party.nodeId, key);
    notes[party.nodeId] = [...savedNotes(row), ...jsonNotes(party), ...jsonNotes(party.adjustment), ...jsonNotes(party.noShow), ...Object.entries(party.destinationCheckIns).flatMap(([stage, value]) => jsonNotes(value).map((note) => `${stage}: ${note}`))];
  }
  const sessionName = loaded.checkIn.charterName || getFieldValue(session, '/text', 'Title', 'Name') || loaded.checkIn.sourceFileName || `${loaded.checkIn.boatId} ${loaded.checkIn.tripDate}`;
  return { ...snapshot, source: { ...loaded, tabs, notes, captain: captainsLog.captain, captainLookupFailed: !captainsLog.available || !captainsLog.tripAvailable, captainsLog, sessionName } };
}
export type ManifestArchiveProgress = (progress: number, status: string) => void;
export function downloadManifestArchive(archive: SavedManifestArchive): void {
  const url = URL.createObjectURL(new Blob([archive.html], { type: 'text/html;charset=utf-8' }));
  const link = document.createElement('a');
  try { link.href = url; link.download = archive.meta.fileName; link.style.display = 'none'; document.body.appendChild(link); link.click(); }
  finally { link.remove(); window.setTimeout(() => URL.revokeObjectURL(url), 60000); }
}
const finalizing = new Map<string, Promise<SavedManifestArchive>>();
export function finalizeManifestArchive(key: string, finalizedBy: string, _allowUnsettledTabs = false, onProgress?: ManifestArchiveProgress): Promise<SavedManifestArchive> {
  const existing = finalizing.get(key);
  if (existing) return existing;
  const promise = saveArchive(key, finalizedBy, onProgress);
  finalizing.set(key, promise);
  void promise.then(() => finalizing.delete(key), () => finalizing.delete(key));
  return promise;
}
async function saveArchive(key: string, finalizedBy: string, onProgress?: ManifestArchiveProgress): Promise<SavedManifestArchive> {
  const progress = (step: number, status: string) => onProgress?.(Math.round(step / 5 * 100), status);
  progress(0, 'Waiting for saved check-in and tab changes');
  await waitForManifestSaves();
  const current = await loadManifestArchiveState(key);
  if (current.completed && current.archive) { progress(5, 'Saved report found in the Manifest Library'); return current.archive; }
  const snapshot = await loadManifestReportSource(key);
  const { source, session } = snapshot;
  progress(1, 'Current manifest and guest-tab records loaded');
  const previous = archiveFromNode(session, key);
  const history = archiveHistoryFromNode(session, key);
  const previousSignature = (previous?.meta as (ManifestArchiveMeta & { sourceSignature?: string }) | undefined)?.sourceSignature;
  const reuse = Boolean(previous && previousSignature === snapshot.signature);
  const meta: ManifestArchiveMeta & { sourceSignature: string } = reuse && previous ? { ...previous.meta, sourceSignature: snapshot.signature } : { version: 1, checkInKey: key, fileName: manifestReportFileName(source.checkIn), finalizedAt: new Date().toISOString(), finalizedBy: finalizedBy.trim() || source.checkIn.startedBy, sourceSignature: snapshot.signature };
  source.checkIn = { ...source.checkIn, completedAt: meta.finalizedAt };
  const html = reuse && previous ? previous.html : buildFinalManifestHtml(source, meta);
  const passengerIndex = buildManifestPassengerIndex(source, html);
  progress(2, 'Rich HTML report prepared from the loaded records');
  if (previous && !reuse && !history.some((entry) => entry.meta.finalizedAt === previous.meta.finalizedAt)) history.push({ ...previous, preservedAt: new Date().toISOString() });
  const fields = {
    [HTML]: html,
    [META]: JSON.stringify(meta),
    [HISTORY]: JSON.stringify(history),
    [PASSENGER_INDEX_FIELD]: JSON.stringify(passengerIndex),
    [ROSTER_MEMBERSHIP]: JSON.stringify(source.parties.map((party) => ({ id: party.nodeId, name: party.partyName }))),
    '/attributes/@mcsta': 'Completed',
    '/attributes/@mccot': meta.finalizedAt,
  };
  if (new Blob([JSON.stringify(fields)]).size > 250 * 1024) throw new Error('This full report exceeds the save limit. Nothing was truncated or cleared. Keep the session open and contact support.');
  try {
    await updateNode(CHECKINS_PROJECT_ID, source.checkIn.nodeId as string, fields);
  } catch (error) {
    try {
      const recovered = await loadManifestArchiveState(key);
      if (recovered.completed && recovered.archive?.html === html) return recovered.archive;
    } catch { /* Preserve the original write error so the screen can offer a retry. */ }
    throw error;
  }
  progress(3, 'Saved report retrieved from the Manifest Library');
  const saved = await loadManifestArchiveState(key);
  if (!saved.completed || saved.archive?.html !== html) throw new Error('The saved report could not be verified in the Manifest Library. Your screen remains open; retry Finish and Save.');
  progress(5, 'Manifest saved and verified');
  return saved.archive;
}
export async function reopenManifestTrip(key: string): Promise<void> {
  const state = await loadManifestArchiveState(key);
  if (!state.completed || !state.archive) throw new Error('Only an archived Manifest can be reopened.');
  const loaded = await loadManifestCheckIn(key);
  if (!loaded?.checkIn.nodeId) throw new Error('This archived Manifest could not be loaded.');
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, { '/attributes/@mcsta': 'Checking In', '/attributes/@mccot': '' });
  if ((await loadManifestArchiveState(key)).completed) throw new Error('The trip could not be reopened. Party, tab and archived HTML were not changed.');
}
