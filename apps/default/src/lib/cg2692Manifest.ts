import { getFieldValue } from '@/lib/genesis-data/fields';
import type { GenesisNode } from '@/lib/genesis-data';
import { BOATS, type BoatId } from '@/stores/logbookStore';
import {
  CHECKINS_PROJECT_ID,
  isManifestPartyOnBoard,
  isTransferredToCalypsoParty,
  MALOLO_CHECKIN_STAGES,
  STAY_ONBOARD_STAGES,
  listAllManifestCheckIns,
  loadCharterManifestCheckIn,
  loadManifestCheckIn,
  normalizeTripDateForHawaii,
  type LoadedManifestCheckIn,
  type ManifestCheckIn,
  type ManifestParty,
  type TripKey,
} from './manifestCheckins';
import { charterNodes } from './charterRecovery';

const CHECKIN_KEY = '/attributes/@mckey';
const BOAT_ID = '/attributes/@mcboa';
const TRIP_KEY = '/attributes/@mctrp';
const TRIP_DATE = '/attributes/@mcdat';
const LIBRARY_STATE = '/attributes/@mctrs';
const CHARTER_NAME = '/attributes/@mcchr';

const MANIFEST_TRIP_BY_LOG_KEY: Record<string, TripKey> = {
  am: 'am_snorkel',
  pm: 'pm_snorkel',
  dinner: 'dinner_cruise',
  sunset: 'sunset_cocktail',
};

export interface IncidentManifestMatch {
  checkIn: ManifestCheckIn;
  parties: ManifestParty[];
  boardedParties: ManifestParty[];
  boardedPassengers: number;
  boardingTimes: Record<string, string>;
  charterName: string;
  sourceFileName: string;
  warning: string;
}

interface ManifestRef {
  checkInKey: string;
  boatId: BoatId;
  tripKey: TripKey;
  tripDate: string;
  charterName: string;
  charter: boolean;
}

interface LoadedCandidate {
  loaded: LoadedManifestCheckIn;
  charter: boolean;
  charterName: string;
  sourceFileName: string;
  boardedParties: ManifestParty[];
  boardingTimes: Record<string, string>;
  boardedPassengers: number;
}

function normalize(value: string): string {
  return (value || '').trim().toLowerCase();
}

function boatForName(value: string): BoatId | null {
  return BOATS.find((boat) => normalize(boat.name) === normalize(value) || normalize(boat.id) === normalize(value))?.id ?? null;
}

function dateMinutes(iso: string): { date: string; minutes: number } | null {
  const date = new Date(iso);
  if (!iso || Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(date);
  const hour = Number(parts.find((part) => part.type === 'hour')?.value);
  const minute = Number(parts.find((part) => part.type === 'minute')?.value);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return { date: normalizeTripDateForHawaii(iso), minutes: hour * 60 + minute };
}

function timeMinutes(value: string): number | null {
  const match = (value || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  return hour < 24 && minute < 60 ? hour * 60 + minute : null;
}

function boardingStageFor(checkIn: ManifestCheckIn): string {
  if (checkIn.boatId === 'malolo' && checkIn.tripKey !== 'charter') return MALOLO_CHECKIN_STAGES[1];
  if (checkIn.boatId === 'calypso' && checkIn.tripKey === 'dinner_cruise') return STAY_ONBOARD_STAGES.calypsoDinner[0];
  return checkIn.destinations[0] ?? 'Boarding';
}

async function manifestRefs(boatId: BoatId, date: string): Promise<ManifestRef[]> {
  const dateOnly = normalizeTripDateForHawaii(date);
  const [listed, charterRows] = await Promise.all([
    listAllManifestCheckIns(),
    charterNodes<GenesisNode>(CHECKINS_PROJECT_ID),
  ]);
  const refs = new Map<string, ManifestRef>();

  for (const checkIn of listed) {
    if (checkIn.isTrashed || checkIn.boatId !== boatId || normalizeTripDateForHawaii(checkIn.tripDate) !== dateOnly) continue;
    if (checkIn.tripKey === 'charter') continue;
    refs.set(checkIn.checkInKey, {
      checkInKey: checkIn.checkInKey,
      boatId: checkIn.boatId,
      tripKey: checkIn.tripKey,
      tripDate: checkIn.tripDate,
      charterName: '',
      charter: false,
    });
  }

  for (const row of charterRows) {
    const checkInKey = getFieldValue(row, CHECKIN_KEY) ?? '';
    const rowBoat = getFieldValue(row, BOAT_ID) as BoatId | null;
    const tripKey = getFieldValue(row, TRIP_KEY) as TripKey | null;
    const tripDate = getFieldValue(row, TRIP_DATE) ?? '';
    if (!checkInKey || getFieldValue(row, LIBRARY_STATE) === 'trashed' || rowBoat !== boatId || tripKey !== 'charter' || normalizeTripDateForHawaii(tripDate) !== dateOnly) continue;
    refs.set(checkInKey, { checkInKey, boatId: rowBoat, tripKey, tripDate, charterName: getFieldValue(row, CHARTER_NAME) ?? '', charter: true });
  }
  return [...refs.values()];
}

async function loadCandidate(ref: ManifestRef): Promise<LoadedCandidate | null> {
  const loaded = ref.charter
    ? await loadCharterManifestCheckIn(ref.checkInKey)
    : await loadManifestCheckIn(ref.checkInKey);
  if (!loaded || loaded.checkIn.isTrashed) return null;
  const boardedParties = loaded.parties.filter((party) =>
    isManifestPartyOnBoard(loaded.checkIn, party)
    && !(loaded.checkIn.boatId === 'malolo' && isTransferredToCalypsoParty(party)),
  );
  const boardingStage = boardingStageFor(loaded.checkIn);
  const boardingTimes: Record<string, string> = {};
  for (const party of boardedParties) {
    const checkedInAt = party.destinationCheckIns[boardingStage]?.checkedInAt?.trim();
    if (checkedInAt) boardingTimes[party.partyName] = checkedInAt;
  }
  return {
    loaded,
    charter: ref.charter,
    charterName: ref.charterName || loaded.checkIn.charterName,
    sourceFileName: loaded.checkIn.sourceFileName,
    boardedParties,
    boardingTimes,
    boardedPassengers: boardedParties.reduce((sum, party) => sum + party.passengerCount, 0),
  };
}

function closestCandidate(candidates: LoadedCandidate[], incidentDate: string, incidentTime: string): LoadedCandidate | null {
  if (candidates.length === 1) return candidates[0];
  const target = timeMinutes(incidentTime);
  if (target == null) return null;
  const ranked = candidates.map((candidate) => {
    const recorded = Object.values(candidate.boardingTimes)
      .map(dateMinutes)
      .filter((value): value is { date: string; minutes: number } => value !== null && value.date === incidentDate && value.minutes <= target);
    const latest = recorded.reduce<number | null>((best, value) => best == null || value.minutes > best ? value.minutes : best, null);
    return { candidate, distance: latest == null ? null : target - latest };
  });
  if (ranked.some((entry) => entry.distance === null)) return null;
  const identified = ranked
    .filter((entry): entry is { candidate: LoadedCandidate; distance: number } => entry.distance !== null)
    .sort((a, b) => a.distance - b.distance);
  if (identified.length === 0 || (identified.length > 1 && identified[0].distance === identified[1].distance)) return null;
  return identified[0].candidate;
}

export async function findIncidentManifest(
  vessel: string,
  incidentDate: string,
  incidentTime24: string,
  logTripKey = '',
): Promise<{ match: IncidentManifestMatch | null; note: string }> {
  const boatId = boatForName(vessel);
  const dateOnly = normalizeTripDateForHawaii(incidentDate);
  if (!boatId || !dateOnly) return { match: null, note: 'Manifest Check-In was not matched because the vessel or incident date could not be identified.' };

  try {
    const refs = await manifestRefs(boatId, dateOnly);
    if (refs.length === 0) return { match: null, note: `No saved Manifest Check-In matched ${vessel} on ${dateOnly}.` };
    const expectedTrip = logTripKey ? MANIFEST_TRIP_BY_LOG_KEY[logTripKey] : undefined;
    const tripRefs = expectedTrip ? refs.filter((ref) => ref.charter || ref.tripKey === expectedTrip) : refs;
    if (expectedTrip && tripRefs.length === 0) return { match: null, note: `No saved Manifest Check-In matched ${vessel}, ${dateOnly}, and the selected trip.` };

    const loaded = (await Promise.all(tripRefs.map(loadCandidate))).filter((candidate): candidate is LoadedCandidate => candidate !== null);
    if (loaded.length === 0) return { match: null, note: `Matching Manifest Check-In records for ${vessel} on ${dateOnly} could not be read.` };
    const chosen = closestCandidate(loaded, dateOnly, incidentTime24);
    if (!chosen) return { match: null, note: `More than one Manifest Check-In matched ${vessel} on ${dateOnly}; the boarding timestamps do not identify one trip uniquely. No manifest values were copied.` };

    const checkIn = chosen.loaded.checkIn;
    const incidentMinutes = timeMinutes(incidentTime24);
    const boardedParties = chosen.boardedParties.filter((party) => {
      const timestamp = chosen.boardingTimes[party.partyName];
      if (!timestamp || incidentMinutes == null) return true;
      const boarding = dateMinutes(timestamp);
      return Boolean(boarding && boarding.date === dateOnly && boarding.minutes <= incidentMinutes);
    });
    let warning = '';
    if (checkIn.status !== 'completed') warning = 'This Manifest Check-In is still in progress; only parties with a saved boarding confirmation are counted.';
    if (incidentMinutes != null && boardedParties.length < chosen.boardedParties.length) {
      warning = [warning, 'Parties checked in after the incident time are excluded from the aboard count.'].filter(Boolean).join(' ');
    }
    if (boardedParties.some((party) => !chosen.boardingTimes[party.partyName])) {
      warning = [warning, 'Some confirmed boarding records have no timestamp.'].filter(Boolean).join(' ');
    }
    return {
      match: {
        checkIn,
        parties: chosen.loaded.parties,
        boardedParties,
        boardedPassengers: boardedParties.reduce((sum, party) => sum + party.passengerCount, 0),
        boardingTimes: chosen.boardingTimes,
        charterName: chosen.charterName,
        sourceFileName: chosen.sourceFileName,
        warning,
      },
      note: '',
    };
  } catch (error) {
    return {
      match: null,
      note: error instanceof Error
        ? `Manifest Check-In could not be read: ${error.message}`
        : 'Manifest Check-In could not be read. No manifest values were copied.',
    };
  }
}
