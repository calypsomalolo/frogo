import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { CHECKINS_PROJECT_ID } from './manifestCheckins';
import { addPassengerConditions } from './manifestPassengerConditions';
import { groupPassengerTrips, indexExistingManifestHtml, PASSENGER_INDEX_FIELD, readPassengerIndex, readArchivedPassengerSummary, type PassengerSearchMatch, type PassengerTripReference } from './manifestPassengerArchive';

export interface PassengerSearchCatalog {
  matches: PassengerSearchMatch[];
  indexedReports: number;
  pendingReports: number;
  unreadableReports: number;
  unsavedIndexes: number;
}
function value(row: GenesisNode, field: string): string { return getFieldValue(row, `/attributes/${field}`) || ''; }
function sessionDateLabel(tripDate: string): string {
  const parsed = new Date(`${tripDate}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return tripDate;
  return new Intl.DateTimeFormat('en-US', {
    month: 'long',
    day: 'numeric',
    year: 'numeric',
    timeZone: 'Pacific/Honolulu',
  }).format(parsed);
}
function completedArchive(row: GenesisNode): boolean { return value(row, '@mcsta') === 'completed' && value(row, '@mctrs') !== 'trashed'; }
function validArchiveDetails(row: GenesisNode, key: string): boolean {
  try { const meta = JSON.parse(value(row, '@mfarc')); return meta?.version === 1 && meta.checkInKey === key && Boolean(meta.fileName && meta.finalizedAt); }
  catch { return false; }
}
export async function loadPassengerSearchCatalog(): Promise<PassengerSearchCatalog> {
  const rows = await getNodes(CHECKINS_PROJECT_ID);
  const result: PassengerSearchCatalog = { matches: [], indexedReports: 0, pendingReports: 0, unreadableReports: 0, unsavedIndexes: 0 };
  const references: PassengerTripReference[] = [];
  const writes: Array<{ nodeId: string; encoded: string }> = [];
  for (const row of rows) {
    if (!completedArchive(row)) continue;
    const html = value(row, '@mfhml');
    if (!html) { result.pendingReports += 1; continue; }
    const key = value(row, '@mckey');
    if (!key || !validArchiveDetails(row, key)) { result.unreadableReports += 1; continue; }
    try {
      const stored = getFieldValue(row, PASSENGER_INDEX_FIELD) || '';
      const sessionTripDate = value(row, '@mcdat');
      let index = readPassengerIndex(stored, key, html);
      if (!index) index = indexExistingManifestHtml(key, html);
      if (sessionTripDate && (index.tripDate !== sessionTripDate || index.dateLabel !== sessionDateLabel(sessionTripDate))) {
        index = { ...index, tripDate: sessionTripDate, dateLabel: sessionDateLabel(sessionTripDate) };
      }
      const encoded = JSON.stringify(index);
      if (encoded !== stored) {
        if (new Blob([encoded]).size <= 240 * 1024) writes.push({ nodeId: row.id, encoded });
        else result.unsavedIndexes += 1;
      }
      references.push(...index.passengers.map((passenger) => ({ nodeId: row.id, index, passenger })));
      result.indexedReports += 1;
    } catch { result.unreadableReports += 1; }
  }
  result.matches = groupPassengerTrips(references);
  // Only derived search metadata is written. Never patch HTML, status, parties or tabs.
  for (let offset = 0; offset < writes.length; offset += 4) {
    await Promise.all(writes.slice(offset, offset + 4).map(async (write) => {
      try { await updateNode(CHECKINS_PROJECT_ID, write.nodeId, { [PASSENGER_INDEX_FIELD]: write.encoded }); }
      catch { result.unsavedIndexes += 1; }
    }));
  }
  return result;
}
export async function loadArchivedPassengerTrips(references: PassengerTripReference[]) {
  const rows = await getNodes(CHECKINS_PROJECT_ID);
  const byId = new Map(rows.map((row) => [row.id, row]));
  return Promise.all(references.map(async (reference) => {
    try {
      const row = byId.get(reference.nodeId);
      if (!row || !completedArchive(row) || !validArchiveDetails(row, reference.index.checkInKey)) throw new Error('This archived Manifest is no longer available in the Library.');
      const html = value(row, '@mfhml');
      if (!html) throw new Error('The saved HTML report is unavailable.');
      const archived = readArchivedPassengerSummary(html, reference.index, reference.passenger);
      const summary = await addPassengerConditions(archived, reference.index);
      return { reference, summary, error: '' };
    } catch (error) {
      return { reference, summary: null, error: error instanceof Error ? error.message : 'This historical record could not be read. Retry or open the original Manifest.' };
    }
  }));
}
