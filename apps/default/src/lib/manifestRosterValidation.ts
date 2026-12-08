import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldNumber, getFieldValue } from '@/lib/genesis-data/fields';
import { CHECKINS_PROJECT_ID, PARTIES_PROJECT_ID, loadManifestCheckIn, type LoadedManifestCheckIn } from './manifestCheckins';
import { getNodes, createNode, updateNode, trackManifestOperation } from './manifestPersistence';

export const ROSTER_MEMBERSHIP = '/attributes/@mrids';
export interface SourceBooking { bookingId: string; name: string; count: number }
export interface RosterIssue { partyId?: string; label: string; field: string; detail: string }
export class ManifestRosterError extends Error {
  readonly issues: RosterIssue[];
  readonly missingBookings: SourceBooking[];
  constructor(issues: RosterIssue[], missingBookings: SourceBooking[] = []) {
    super(`Manifest review required. No final report was saved. ${issues.map((issue) => `${issue.label}: ${issue.field} - ${issue.detail}`).join('; ')}`);
    this.name = 'ManifestRosterError';
    this.issues = issues;
    this.missingBookings = missingBookings;
  }
}
const normalized = (value: string) => value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
/** Recovery candidates come from saved source text, never from visible tiles or inferred attendance. */
export function sourceBookings(raw: string): SourceBooking[] {
  const blocks = [...raw.matchAll(/Booking\s+#(\d+)([\s\S]*?)(?=Booking\s+#\d+|$)/g)];
  const result = new Map<string, SourceBooking>();
  for (const match of blocks) {
    const lines = match[2].normalize('NFKC').split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
    const name = lines.find((line) => line.includes(',') && !/@|Phone:|Customers:|Restrictions:|Comments:/.test(line));
    const stop = lines.findIndex((line) => /^(?:Waivers:|Comments:|Wetsuit:|Not checked in|All checked in)/i.test(line));
    const header = stop === -1 ? lines : lines.slice(0, stop);
    const pax = header.find((line) => /^Pax\s+\d+$/i.test(line));
    const countLines = header.filter((line) => /^\d+\s+(Adults?|Child|Children|Infants?|Youths?|Seniors?)(?:\s+\d+\s+(Adults?|Child|Children|Infants?|Youths?|Seniors?))*$/i.test(line));
    const count = pax ? Number(pax.match(/\d+/)?.[0]) : countLines.reduce((sum, line) => sum + [...line.matchAll(/(\d+)\s+(?:Adults?|Child|Children|Infants?|Youths?|Seniors?)/gi)].reduce((n, item) => n + Number(item[1]), 0), 0);
    if (name && count) result.set(match[1], { bookingId: match[1], name: name.replace(/\s*[»]+.*$/, '').trim(), count });
  }
  return [...result.values()];
}
export function rosterIssues(loaded: LoadedManifestCheckIn, session: GenesisNode, rows: GenesisNode[], requireStages = true): ManifestRosterError | null {
  const { checkIn, parties } = loaded;
  const issues: RosterIssue[] = [];
  const ids = new Set(parties.map((party) => party.nodeId));
  const add = (label: string, field: string, detail: string, partyId?: string) => issues.push({ label, field, detail, partyId });
  for (const [path, label] of [['/attributes/@mcboa', 'Boat'], ['/attributes/@mctrp', 'Trip type'], ['/attributes/@mcdat', 'Trip date'], ['/attributes/@mckey', 'Session identity']] as const) if (!getFieldValue(session, path)) add('Session', label, 'Required saved value is missing.');
  for (const [path, label, array] of [['/attributes/@mcdst', 'Required stages', true], ['/attributes/@mcdcs', 'Stage completion history', false], ['/attributes/@mcpax', 'Reviewed charter passengers', true], ['/attributes/@mcgrp', 'Charter changes', true]] as const) {
    const raw = getFieldValue(session, path);
    if (!raw) continue;
    try { const parsed = JSON.parse(raw); if (!parsed || typeof parsed !== 'object' || (array ? !Array.isArray(parsed) : Array.isArray(parsed))) throw new Error(); }
    catch { add('Session', label, 'Saved history is unreadable or has an invalid format.'); }
  }
  if (requireStages && !checkIn.destinations.length) add('Session', 'Required stages', 'No check-in stages are saved.');
  let membership: Array<{ id: string; name: string }> = [];
  const rawMembership = getFieldValue(session, ROSTER_MEMBERSHIP);
  if (rawMembership) {
    try { const parsed = JSON.parse(rawMembership); if (!Array.isArray(parsed) || parsed.some((p) => !p?.id || !p.name)) throw new Error(); membership = parsed; }
    catch { add('Session', 'Roster membership', 'Saved party identity list is unreadable.'); }
  }
  if (checkIn.tripKey !== 'charter') for (const member of membership) if (!ids.has(member.id)) add(member.name, 'Party record', 'Saved party ID is missing. Restore or review this party before finishing.', member.id);
  const bookings = checkIn.tripKey === 'charter' ? [] : sourceBookings(checkIn.rawText);
  const present = (booking: SourceBooking) => parties.some((party) => party.fareHarborBookingNumber === booking.bookingId || normalized(party.partyName) === normalized(booking.name));
  const missingBookings = bookings.filter((booking) => !present(booking));
  // Corrected source names require an explicit crew-reviewed booking link, never an inferred match.
  if (checkIn.tripKey !== 'charter') {
    for (const booking of missingBookings) add(booking.name, `Booking #${booking.bookingId}`, `Source lists ${booking.count} booked passenger(s), but no matching saved party was found. Review name corrections before restoring.`);
  }
  if (checkIn.tripKey !== 'charter' && parties.length < checkIn.totalParties) add('Session', 'Party membership', `${parties.length} saved party records; ${checkIn.totalParties} expected. Review the original source and the missing records before finishing.`);
  if (!parties.length) add('Session', 'Roster', 'No saved parties found.');
  const numbers = new Map<number, string>();
  for (const party of parties) {
    const label = `Party ${party.partyNumber || 'unnumbered'} - ${party.partyName || 'Name missing'}`;
    const row = rows.find((entry) => entry.id === party.nodeId);
    if (!row || !party.nodeId) { add(label, 'Party ID', 'Party is not saved.'); continue; }
    if (!party.partyName.trim()) add(label, 'Party name', 'Required name is blank.', party.nodeId);
    const count = getFieldNumber(row, '/attributes/@mpcnt');
    if (count == null || !Number.isInteger(count) || count < 0) add(label, 'Passenger count', 'A non-negative whole attending count is required.', party.nodeId);
    if (party.partyNumber > 0) {
      if (numbers.has(party.partyNumber)) add(label, 'Party number', `Also used by ${numbers.get(party.partyNumber)}. Stable IDs are preserved; review numbering.`, party.nodeId);
      numbers.set(party.partyNumber, party.partyName);
    }
    for (const field of ['/attributes/@mpchk', '/attributes/@mpshp', '/attributes/@mpbot', '/attributes/@mpadj', '/attributes/@mppax']) {
      const raw = getFieldValue(row, field);
      if (raw) try {
        const value = JSON.parse(raw);
        if (field === '/attributes/@mppax' ? !Array.isArray(value) : !value || typeof value !== 'object' || Array.isArray(value)) throw new Error();
        if (field === '/attributes/@mpadj' && !Array.isArray(value.nonAttendingNames)) throw new Error();
      } catch { add(label, field === '/attributes/@mpadj' ? 'Adjustment record' : field === '/attributes/@mppax' ? 'Passenger names' : 'Check-in history', 'Saved JSON is unreadable or has an invalid format.', party.nodeId); }
    }
    if (party.adjustment && (party.adjustment.attendingCount !== count || !party.adjustment.adjustedAt || !party.adjustment.adjustedBy)) add(label, 'Adjustment', 'Attending count, crew name, or adjustment timestamp is missing/inconsistent.', party.nodeId);
    if (party.noShow && (!party.noShow.recordedAt || !party.noShow.recordedBy || !party.noShow.outcome)) add(label, 'No-show history', 'Reason, crew name, and timestamp are required.', party.nodeId);
    if (requireStages && !party.noShow && party.passengerCount > 0) for (const stage of checkIn.destinations) {
      const record = party.destinationCheckIns[stage];
      if (stage === 'Shop Check-In' && party.maloloShopStatus === 'no_show') continue;
      if (!record || !Number.isFinite(record.returned) || record.returned < party.passengerCount || !record.checkedInAt || !record.checkedInBy) add(label, stage, 'Count, check-in time, or crew name is missing/incomplete.', party.nodeId);
    }
  }
  if (requireStages) for (const stage of checkIn.destinations) if (!checkIn.destinationCompletion[stage]?.completedAt) add('Session', stage, 'Stage completion timestamp is missing.');
  if (checkIn.tripKey === 'charter' && Array.isArray(checkIn.reviewedPassengers) && parties.every((party) => Array.isArray(party.passengerNames))) {
    const actual = parties.flatMap((party) => party.passengerNames.map((person) => person.passengerId));
    const expected = new Set(checkIn.reviewedPassengers.map((person) => person.passengerId));
    for (const person of checkIn.reviewedPassengers) if (!actual.includes(person.passengerId)) add(person.fullName, 'Charter membership', 'Passenger is missing from every saved party.');
    if (!expected.size || expected.size !== checkIn.reviewedPassengers.length || new Set(actual).size !== actual.length || actual.some((id) => !expected.has(id))) add('Charter', 'Passenger IDs', 'Missing, duplicate, or unknown passenger IDs.');
    for (const party of parties) if (party.passengerCount !== party.passengerNames.length && !party.adjustment) add(party.partyName, 'Charter count', 'Saved count does not match named members and has no adjustment.');
  }
  for (const row of rows.filter((r) => getFieldValue(r, '/attributes/@tikey') === checkIn.checkInKey && getFieldValue(r, '/attributes/@tiid1'))) {
    const partyId = getFieldValue(row, '/attributes/@tiprt') || '';
    if (!ids.has(partyId)) add(getFieldValue(row, '/attributes/@tinam') || 'Guest Tab item', 'Linked party', 'Tab item refers to a missing party.', partyId);
    if (!getFieldValue(row, '/attributes/@tinam') || (getFieldNumber(row, '/attributes/@tiqty') ?? 0) < 1) add('Guest Tab item', 'Item name / quantity', 'Saved item name or positive quantity is missing.', partyId);
  }
  return issues.length ? new ManifestRosterError(issues, missingBookings) : null;
}
export function reviewStageCompletion(key: string, stage: string, reviewer: string): Promise<void> {
  return trackManifestOperation(async () => {
    if (!reviewer.trim()) throw new Error('Enter the reviewing crew member name.');
    const loaded = await loadManifestCheckIn(key);
    if (!loaded?.checkIn.nodeId || loaded.checkIn.status === 'completed' || !loaded.checkIn.destinations.includes(stage)) throw new Error('Open this active Manifest before reviewing its stage.');
    const incomplete = loaded.parties.filter((party) => {
      if (party.noShow || party.passengerCount === 0 || (stage === 'Shop Check-In' && party.maloloShopStatus === 'no_show')) return false;
      const record = party.destinationCheckIns[stage];
      return !record || !Number.isFinite(record.returned) || record.returned < party.passengerCount || !record.checkedInAt || !record.checkedInBy;
    });
    if (!loaded.parties.length || incomplete.length) throw new Error(`Review ${stage} attendance first: ${incomplete.map((party) => party.partyName).join(', ') || 'no saved parties'}.`);
    if (loaded.checkIn.destinationCompletion[stage]?.completedAt) return;
    await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
      '/attributes/@mcdcs': JSON.stringify({ ...loaded.checkIn.destinationCompletion, [stage]: { completedAt: new Date().toISOString(), completedBy: reviewer.trim() } }),
    });
  });
}
export async function linkReviewedBooking(key: string, booking: SourceBooking, partyId: string): Promise<void> {
  const loaded = await loadManifestCheckIn(key);
  const party = loaded?.parties.find((entry) => entry.nodeId === partyId);
  if (!loaded || loaded.checkIn.status === 'completed' || !party) throw new Error('Open the active Manifest and choose one of its saved parties.');
  if (!sourceBookings(loaded.checkIn.rawText).some((source) => source.bookingId === booking.bookingId)) throw new Error('This booking is not in the saved source.');
  if (loaded.parties.some((entry) => entry.fareHarborBookingNumber === booking.bookingId && entry.nodeId !== partyId)) throw new Error('This booking is already linked to another saved party.');
  if (party.fareHarborBookingNumber && party.fareHarborBookingNumber !== booking.bookingId) throw new Error('The selected party already has a different booking number. Review its original document.');
  await updateNode(PARTIES_PROJECT_ID, partyId, { '/attributes/@mpfhr': booking.bookingId });
}
export function restoreReviewedBooking(key: string, booking: SourceBooking): Promise<void> {
  return trackManifestOperation(() => restoreReviewedBookingImpl(key, booking), `restore:${key}:${booking.bookingId}`);
}
async function restoreReviewedBookingImpl(key: string, booking: SourceBooking): Promise<void> {
  const loaded = await loadManifestCheckIn(key);
  if (!loaded?.checkIn.nodeId || loaded.checkIn.status === 'completed') throw new Error('Open the active Manifest before restoring a reviewed booking.');
  const found = loaded.parties.some((party) => party.fareHarborBookingNumber === booking.bookingId || normalized(party.partyName) === normalized(booking.name));
  if (found) return;
  const source = sourceBookings(loaded.checkIn.rawText).find((entry) => entry.bookingId === booking.bookingId);
  if (!source || source.name !== booking.name || source.count !== booking.count) throw new Error('Source booking changed. Review it again.');
  const used = new Set(loaded.parties.map((party) => party.partyNumber));
  let number = 1; while (used.has(number)) number += 1;
  await createNode(PARTIES_PROJECT_ID, { '/text': `${source.name} · ${source.count}`, '/attributes/@mpmid': key, '/attributes/@mpnam': source.name, '/attributes/@mpno': String(number), '/attributes/@mpcnt': String(source.count), '/attributes/@mpbcnt': String(source.count), '/attributes/@mpfhr': source.bookingId, '/attributes/@mpbok': loaded.checkIn.boatId, '/attributes/@mpchk': '{}' });
  const latest = await loadManifestCheckIn(key);
  if (!latest) throw new Error('Restored booking could not be retrieved. Refresh before retrying.');
  // Keep the expected count until all legacy missing parties are explicitly reviewed.
  await updateNode(CHECKINS_PROJECT_ID, latest.checkIn.nodeId as string, { '/attributes/@mcpty': String(Math.max(latest.checkIn.totalParties, latest.parties.length)), '/attributes/@mctot': String(latest.parties.reduce((sum, party) => sum + party.passengerCount, 0)) });
  await getNodes(PARTIES_PROJECT_ID);
}
