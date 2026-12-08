/*
 * Manifest Check-In persistence.
 *
 * Two Taskade projects back this feature:
 *  - "Manifest Check-Ins" (bWVT2KEA3LVV1Ecb) - one row per uploaded manifest.
 *  - "Manifest Parties" (7mRA73WWa5pi4p6h) - one row per party on that manifest.
 *
 * `createNode` never returns the row it created, so every check-in carries a
 * client-generated Check-In Key from the moment it is created; every later
 * lookup finds the row by that key instead of a Taskade node id.
 *
 * Destinations come from the boat's own Captain's Log for that day - never
 * from a separate picker - so the check-in always matches what the crew
 * actually logged for that trip.
 *
 * Private charters live in the same two projects. A charter row carries
 * tripKey "charter", its name, the reviewed passenger list, and the log of
 * group changes. Its group rows are party rows with partyNumber 0 until the
 * group is confirmed aboard, which assigns the next available number in
 * boarding order - regular manifests keep their existing numbering untouched.
 */

import { createNode, deleteNode, getNodes, updateNode, trackManifestOperation } from './manifestPersistence';
import { getFieldValue, getFieldNumber } from '@/lib/genesis-data/fields';
import type { GenesisNode } from '@/lib/genesis-data';
import { loadLog } from '@/lib/captainLogDB';
import { buildCaptainLogRecordId } from '@/lib/logLibraryCloud';
import { logTrips } from '@/lib/logTripMatch';
import { BOATS, type BoatId } from '@/stores/logbookStore';
import { charterGateway, charterNodes, isRetryable, retryDelay, wait } from './charterRecovery';
import { subscribeToProject } from './manifestSync';

export const CHECKINS_PROJECT_ID = 'bWVT2KEA3LVV1Ecb';
export const PARTIES_PROJECT_ID = '7mRA73WWa5pi4p6h';
export const COMBINED_SESSIONS_PROJECT_ID = 'A3DLKJZmgaQq41pc';

export type TripKey = 'am_snorkel' | 'pm_snorkel' | 'dinner_cruise' | 'sunset_cocktail' | 'charter';
export type CheckInStatus = 'reviewing' | 'checkingin' | 'completed';

const STATUS_VALUE: Record<CheckInStatus, string> = {
  reviewing: 'Reviewing Manifest',
  checkingin: 'Checking In',
  completed: 'Completed',
};

function statusFromField(value: string | null): CheckInStatus {
  if (value === STATUS_VALUE.checkingin || value === 'checkingin') return 'checkingin';
  if (value === STATUS_VALUE.completed || value === 'completed') return 'completed';
  return 'reviewing';
}

export type DestinationPlan = 'pending' | 'one_destination' | 'two_destinations';

export const TRIP_LABELS: Record<TripKey, string> = {
  am_snorkel: 'AM Snorkel',
  pm_snorkel: 'PM Snorkel',
  dinner_cruise: 'Dinner Cruise',
  sunset_cocktail: 'Sunset Cocktail Cruise',
  charter: 'Private Charter',
};

const LOG_TRIP_KEY_TO_TRIP_KEY: Record<string, TripKey> = {
  am: 'am_snorkel',
  pm: 'pm_snorkel',
  dinner: 'dinner_cruise',
  sunset: 'sunset_cocktail',
};

const FALLBACK_DESTINATION = 'Return to Dock';

/**
 * Every new manifest check-in gets these three stages by default, regardless
 * of trip type or what the Captain's Log recorded for the day - boarding
 * happens before any log entry exists, so check-in stages can never depend
 * on it. A party's check-in status at one stage never affects any other
 * stage; they are independent keys in `destinationCheckIns`/`destinationCompletion`.
 */
export const DEFAULT_CHECKIN_STAGES: string[] = [
  'Boarding',
  'Snorkel Stop 1 — destination pending',
  'Snorkel Stop 2 — destination pending',
];

function pendingStop(stageNumber: 1 | 2): string {
  return `Snorkel Stop ${stageNumber} — destination pending`;
}

export const MALOLO_MAX_PASSENGERS = 66;
export const CALYPSO_MAX_PASSENGERS = 149;

export const MALOLO_CHECKIN_STAGES = [
  'Shop Check-In',
  'Boat Check-In',
  'Snorkel Destination 1 — destination pending',
  'Snorkel Destination 2 — destination pending',
];

export const STAY_ONBOARD_STAGES = {
  maloloSunset: ['Shop Check-In', 'Boat Check-In'],
  calypsoDinner: ['Boat Check-In'],
} as const;

export function isStayOnboardTrip(boatId: BoatId, tripKey: TripKey): boolean {
  return (boatId === 'malolo' && tripKey === 'sunset_cocktail') || (boatId === 'calypso' && tripKey === 'dinner_cruise');
}

/** True when an attending party has completed the boat-level boarding stage for this manifest. */
export function isManifestPartyOnBoard(checkIn: ManifestCheckIn, party: ManifestParty): boolean {
  if (party.noShow || party.passengerCount < 1) return false;
  const stage = checkIn.boatId === 'malolo' && checkIn.tripKey !== 'charter'
    ? MALOLO_CHECKIN_STAGES[1]
    : checkIn.boatId === 'calypso' && checkIn.tripKey === 'dinner_cruise'
      ? STAY_ONBOARD_STAGES.calypsoDinner[0]
      : checkIn.destinations[0] ?? 'Boarding';
  const record = party.destinationCheckIns[stage];
  return Boolean(record && record.returned >= party.passengerCount);
}

export function isTransferredToCalypsoParty(party: ManifestParty): boolean {
  return party.transferredToCalypso === true;
}

export function passengerTotalForManifest(
  checkIn: Pick<ManifestCheckIn, 'boatId'>,
  parties: ManifestParty[],
  override?: { nodeId: string; passengerCount: number },
): number {
  return parties.reduce((sum, party) => {
    if (checkIn.boatId === 'malolo' && isTransferredToCalypsoParty(party)) return sum;
    const passengerCount = override && party.nodeId === override.nodeId ? override.passengerCount : party.passengerCount;
    return sum + passengerCount;
  }, 0);
}

export function defaultCheckInStages(boatId: BoatId, tripKey: TripKey, suppliedDestinations: string[] = DEFAULT_CHECKIN_STAGES): string[] {
  if (boatId === 'malolo' && tripKey === 'sunset_cocktail') return [...STAY_ONBOARD_STAGES.maloloSunset];
  if (boatId === 'calypso' && tripKey === 'dinner_cruise') return [...STAY_ONBOARD_STAGES.calypsoDinner];
  if (boatId === 'malolo') return [...MALOLO_CHECKIN_STAGES];
  return [...suppliedDestinations];
}

function destinationStages(destinations: string[], boatId?: BoatId): string[] {
  if (boatId === 'malolo') {
    return [
      ...MALOLO_CHECKIN_STAGES.slice(0, 2),
      destinations[0]?.trim() ? `Snorkel Destination 1 · ${destinations[0].trim()}` : MALOLO_CHECKIN_STAGES[2],
      destinations[1]?.trim() ? `Snorkel Destination 2 · ${destinations[1].trim()}` : MALOLO_CHECKIN_STAGES[3],
    ];
  }
  return [
    'Boarding',
    destinations[0]?.trim() || pendingStop(1),
    destinations[1]?.trim() || pendingStop(2),
  ];
}

/** Normalizes a manifest trip date using the calendar date in Hawaii. */
export function normalizeTripDateForHawaii(value: string): string {
  const trimmed = value.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(parsed);
}

/** Formats an ISO timestamp in Hawaii Standard Time, e.g. "9:42 AM HST". Hawaii has no DST, so this is always HST. */
export function formatHawaiiTime(iso: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    timeZone: 'Pacific/Honolulu',
    timeZoneName: 'short',
  });
}

function text(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

/** Every destination the crew actually logged for one trip, in order, never empty. */
function destinationsForLogTripKey(data: Record<string, unknown>, logTripKey: string): string[] {
  let raw: string[];
  if (logTripKey === 'am') raw = [text(data, 's1dest'), text(data, 's2dest')];
  else if (logTripKey === 'pm') raw = [text(data, 'pmDest'), text(data, 'pm2Dest')];
  else if (logTripKey === 'sunset') raw = [text(data, 'ssDest')];
  else raw = [];
  const cleaned = raw.map((d) => d.trim()).filter(Boolean);
  return cleaned.length > 0 ? cleaned : [FALLBACK_DESTINATION];
}

export interface TripOption {
  tripKey: TripKey;
  label: string;
  destinations: string[];
  captain: string;
  pax: string;
}

export interface CaptainsLogLookup {
  found: boolean;
  captainsLogId: string;
  trips: TripOption[];
}

/** Reads the boat's Captain's Log for one day and lists the trips it recorded, with their destinations. */
export async function loadTripOptionsForLog(boatId: BoatId, date: string): Promise<CaptainsLogLookup> {
  const boat = BOATS.find((b) => b.id === boatId);
  const boatName = boat?.name ?? boatId;
  const dateOnly = date.slice(0, 10);
  const captainsLogId = buildCaptainLogRecordId(boatName, dateOnly);

  const loaded = await loadLog(boatName, dateOnly);
  if (!loaded) return { found: false, captainsLogId, trips: [] };

  const data = loaded.data;
  const trips = logTrips(data)
    .map((trip) => {
      const tripKey = LOG_TRIP_KEY_TO_TRIP_KEY[trip.key];
      if (!tripKey) return null;
      const option: TripOption = {
        tripKey,
        label: TRIP_LABELS[tripKey],
        destinations: destinationsForLogTripKey(data, trip.key),
        captain: trip.captain,
        pax: trip.pax,
      };
      return option;
    })
    .filter((t): t is TripOption => t !== null);

  return { found: true, captainsLogId, trips };
}

export type NoShowContactOutcome = 'Called party' | 'Left a message' | 'Spoke to passenger; confirmed they will not attend' | 'Other';

export interface ManifestNoShow {
  outcome: NoShowContactOutcome;
  otherReason?: string;
  recordedAt: string;
  recordedBy: string;
}

/** One passenger on a private charter, as reviewed by the crew. */
export interface CharterPassenger {
  passengerId: string;
  fullName: string;
  lastName: string;
}

export type CharterGroupChangeAction = 'move' | 'split' | 'new_group' | 'name_corrected' | 'passenger_added';

/** One auditable change to a charter's groups, newest-last in storage. */
export interface CharterGroupChange {
  at: string;
  by: string;
  action: CharterGroupChangeAction;
  detail: string;
}

/**
 * The suggested grouping at upload: passengers sharing a last name become one
 * group; everyone else gets their own group. Crew can move, split, and merge
 * these on the boarding screen before any numbers are assigned.
 */
export function suggestCharterGroups(passengers: CharterPassenger[]): Array<{ groupName: string; passengerIds: string[] }> {
  const clusters = new Map<string, CharterPassenger[]>();
  for (const passenger of passengers) {
    const key = (passenger.lastName.trim() || passenger.fullName.trim() || 'Unassigned').toLowerCase();
    const list = clusters.get(key) ?? [];
    list.push(passenger);
    clusters.set(key, list);
  }
  return Array.from(clusters.entries()).map(([, members]) => ({
    groupName: members.length > 1
      ? `${members[0].lastName.trim() || members[0].fullName.trim()} family · ${members.length}`
      : members[0].fullName.trim(),
    passengerIds: members.map((member) => member.passengerId),
  }));
}

/** One party-size adjustment: who changed it, when, and which named passengers are not attending. */
export interface PartyAdjustment {
  bookedCount: number;
  attendingCount: number;
  adjustedBy: string;
  adjustedAt: string;
  /** Manifests with named passengers: the full names of guests who are not attending. */
  nonAttendingNames: string[];
}

export type MaloloShopStatus = 'pending' | 'checked_in' | 'no_show';

export interface ManifestParty {
  nodeId: string | null;
  partyNumber: number;
  partyName: string;
  passengerCount: number;
  bookingBoat: string;
  fareHarborBookingNumber: string;
  /** Destination name -> party count, crew member, and Hawaii-time source timestamp. */
  destinationCheckIns: Record<string, { returned: number; checkedInAt: string; checkedInBy?: string }>;
  /** A separate record so no-show actions never alter boarding or snorkel check-in timestamps. */
  noShow: ManifestNoShow | null;
  /** Malolo only: Shop attendance remains independent from Boat and trip-wide no-show status. */
  maloloShopStatus: MaloloShopStatus;
  /** Charter only: the passengers currently in this group, in display order. */
  passengerNames: CharterPassenger[];
  /** The original FareHarbor booking count, stored the first time the party size is adjusted. */
  bookedCount: number;
  /** The most recent party-size adjustment record, or null if never adjusted. */
  adjustment: PartyAdjustment | null;
  transferredToCalypso?: boolean;
  transferNote: string;
}

export interface ManifestCheckIn {
  nodeId: string | null;
  checkInKey: string;
  boatId: BoatId;
  tripKey: TripKey;
  tripDate: string;
  captainsLogId: string;
  destinations: string[];
  destinationPlan: DestinationPlan;
  status: CheckInStatus;
  totalPassengers: number;
  totalParties: number;
  crewCount: number;
  sourceFiles: Array<{ fileUrl: string; fileName: string; bookingBoat: string }>;
  sourceFileUrl: string;
  sourceFileName: string;
  rawText: string;
  startedBy: string;
  createdAt: string;
  /** Destination name -> when every party was confirmed back for it. */
  destinationCompletion: Record<string, { completedAt: string }>;
  completedAt: string;
  /** True only once final CLOSE / FINISH saves the frozen trip document. */
  hasFinalReport?: boolean;
  isTrashed: boolean;
  trashedAt: string;
  trashedBy: string;
  /** Charter only: the charter's own name. */
  charterName: string;
  /** Charter only: the reviewed passenger list, the source of truth for every group. */
  reviewedPassengers: CharterPassenger[];
  /** Charter only: every group change the crew made, oldest first. */
  groupChanges: CharterGroupChange[];
}

const F = {
  createdAt: '/attributes/@mccat',
  tripDate: '/attributes/@mcdat',
  totalPassengers: '/attributes/@mctot',
  sourceFileName: '/attributes/@mcnam',
  checkInKey: '/attributes/@mckey',
  status: '/attributes/@mcsta',
  startedBy: '/attributes/@mcby',
  sourceFileUrl: '/attributes/@mcsrc',
  captainsLogId: '/attributes/@mclog',
  destinationsJson: '/attributes/@mcdst',
  destinationPlan: '/attributes/@mcdpl',
  rawText: '/attributes/@mcraw',
  completedAt: '/attributes/@mccot',
  tripKey: '/attributes/@mctrp',
  boatId: '/attributes/@mcboa',
  destinationCompletionJson: '/attributes/@mcdcs',
  totalParties: '/attributes/@mcpty',
  sourceFilesJson: '/attributes/@mcsfs',
  crewCount: '/attributes/@mccrw',
  libraryState: '/attributes/@mctrs',
  trashedAt: '/attributes/@mctat',
  trashedBy: '/attributes/@mctby',
  charterName: '/attributes/@mcchr',
  reviewedPassengersJson: '/attributes/@mcpax',
  groupChangesJson: '/attributes/@mcgrp',
  uploadFingerprint: '/attributes/@mcupf',
};

export const DUPLICATE_FILENAME_MESSAGE = 'This filename has already been uploaded. Open the existing manifest or rename your new file.';

export class DuplicateManifestFilenameError extends Error {
  existingCheckInKey: string;
  existingFileName: string;
  existingFileUrl: string;
  existingStatus: CheckInStatus;

  constructor(match: ManifestFilenameMatch) {
    super(DUPLICATE_FILENAME_MESSAGE);
    this.name = 'DuplicateManifestFilenameError';
    this.existingCheckInKey = match.checkInKey;
    this.existingFileName = match.fileName;
    this.existingFileUrl = match.fileUrl;
    this.existingStatus = match.status;
  }
}

export interface ManifestFilenameMatch {
  checkInKey: string;
  fileName: string;
  fileUrl: string;
  status: CheckInStatus;
  processing: boolean;
}

export interface ManifestUploadReservation {
  reservationId: string;
  fileName: string;
}

export function normalizeManifestFilename(fileName: string): string {
  return fileName.trim().toLocaleLowerCase();
}

function sourceNamesFromNode(node: GenesisNode): Array<{ fileName: string; fileUrl: string }> {
  const names: Array<{ fileName: string; fileUrl: string }> = [];
  const sourceFileName = getFieldValue(node, F.sourceFileName) ?? '';
  const sourceFileUrl = getFieldValue(node, F.sourceFileUrl) ?? '';
  if (sourceFileName.trim()) names.push({ fileName: sourceFileName, fileUrl: sourceFileUrl });
  const sourceFiles = parseJsonObject<Array<{ fileName?: string; fileUrl?: string }>>(getFieldValue(node, F.sourceFilesJson), []);
  for (const source of sourceFiles) {
    if (source?.fileName?.trim()) names.push({ fileName: source.fileName, fileUrl: source.fileUrl ?? '' });
  }
  return names;
}

function isProcessingManifestReservation(node: GenesisNode): boolean {
  const title = getFieldValue(node, '/text') ?? '';
  const sourceFileUrl = getFieldValue(node, F.sourceFileUrl) ?? '';
  return title.startsWith('Processing upload ·') && !sourceFileUrl.trim();
}

function matchFromNode(node: GenesisNode, normalizedNames: Set<string>): ManifestFilenameMatch | null {
  const checkInKey = getFieldValue(node, F.checkInKey) ?? '';
  if (!checkInKey || getFieldValue(node, F.libraryState) === 'trashed') return null;
  const status = statusFromField(getFieldValue(node, F.status));
  const source = sourceNamesFromNode(node).find((entry) => normalizedNames.has(normalizeManifestFilename(entry.fileName)));
  if (!source) return null;
  return { checkInKey, fileName: source.fileName, fileUrl: source.fileUrl, status, processing: !source.fileUrl.trim() };
}

export async function findManifestFilenameMatches(fileNames: string[]): Promise<ManifestFilenameMatch[]> {
  const normalizedNames = new Set(fileNames.map(normalizeManifestFilename).filter(Boolean));
  if (!normalizedNames.size) return [];
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  const matches = nodes.map((node) => matchFromNode(node, normalizedNames)).filter((match): match is ManifestFilenameMatch => Boolean(match));
  return Array.from(new Map(matches.map((match) => [match.checkInKey, match])).values());
}

/** Removes only an exact-fingerprint empty reservation with no linked crew data. */
async function removeConfirmedEmptyManifestDuplicates(fileName: string, details: { boatId: BoatId; tripKey: TripKey; tripDate: string; uploadFingerprint?: string }): Promise<void> {
  const normalizedName = normalizeManifestFilename(fileName);
  const fingerprint = details.uploadFingerprint?.trim() ?? '';
  if (!normalizedName || !fingerprint) return;
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  const matching = nodes.filter((node) =>
    getFieldValue(node, F.libraryState) !== 'trashed'
    && getFieldValue(node, F.boatId) === details.boatId
    && getFieldValue(node, F.tripKey) === details.tripKey
    && getFieldValue(node, F.tripDate) === details.tripDate
    && normalizeManifestFilename(getFieldValue(node, F.sourceFileName) ?? '') === normalizedName
    && getFieldValue(node, F.uploadFingerprint) === fingerprint,
  );
  const populated = matching.some((node) => Boolean(getFieldValue(node, F.sourceFileUrl)) && (getFieldNumber(node, F.totalPassengers) ?? 0) > 0 && (getFieldNumber(node, F.totalParties) ?? 0) > 0);
  if (!populated) return;
  const partyNodes = await getNodes(PARTIES_PROJECT_ID);
  for (const node of matching) {
    const checkInKey = getFieldValue(node, F.checkInKey) ?? '';
    const hasLinkedCrewRows = partyNodes.some((party) =>
      getFieldValue(party, P.checkInKey) === checkInKey
      || getFieldValue(party, '/attributes/@tikey') === checkInKey,
    );
    const hasSavedNotes = Object.entries(node.fieldValues).some(([key, value]) => /note/i.test(key) && value.trim());
    const hasManifestData = Boolean(
      getFieldValue(node, F.rawText)
      || getFieldValue(node, F.completedAt)
      || getFieldValue(node, F.destinationCompletionJson)
      || getFieldValue(node, F.destinationsJson)
      || getFieldValue(node, F.captainsLogId)
      || getFieldValue(node, F.charterName)
      || getFieldValue(node, F.reviewedPassengersJson)
      || getFieldValue(node, F.groupChangesJson)
      || getFieldValue(node, '/attributes/@mfhml')
      || getFieldValue(node, '/attributes/@mrids')
    );
    const isEmptyReservation = isProcessingManifestReservation(node)
      && getFieldValue(node, F.uploadFingerprint) === fingerprint
      && (getFieldNumber(node, F.totalPassengers) ?? 0) === 0
      && (getFieldNumber(node, F.totalParties) ?? 0) === 0
      && !hasLinkedCrewRows
      && !hasSavedNotes
      && !hasManifestData;
    if (isEmptyReservation) await deleteNode(CHECKINS_PROJECT_ID, node.id);
  }
}

/** Creates or resumes a shared processing row before file storage or OCR begins. */
export async function reserveManifestFilename(fileName: string, details: { boatId: BoatId; tripKey: TripKey; tripDate: string; startedBy: string; uploadFingerprint?: string }): Promise<ManifestUploadReservation> {
  const trimmedName = fileName.trim();
  if (!trimmedName) throw new Error('The upload has no filename. Rename the file and try again.');
  const fingerprint = details.uploadFingerprint?.trim() ?? '';
  await removeConfirmedEmptyManifestDuplicates(trimmedName, { ...details, uploadFingerprint: fingerprint });
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  const reservation = nodes.find((node) =>
    isProcessingManifestReservation(node)
    && getFieldValue(node, F.libraryState) !== 'trashed'
    && getFieldValue(node, F.boatId) === details.boatId
    && getFieldValue(node, F.tripKey) === details.tripKey
    && getFieldValue(node, F.tripDate) === details.tripDate
    && normalizeManifestFilename(getFieldValue(node, F.sourceFileName) ?? '') === normalizeManifestFilename(trimmedName)
    && Boolean(fingerprint)
    && getFieldValue(node, F.uploadFingerprint) === fingerprint,
  );
  if (reservation) return { reservationId: getFieldValue(reservation, F.checkInKey) ?? '', fileName: trimmedName };
  const existing = nodes.map((node) => matchFromNode(node, new Set([normalizeManifestFilename(trimmedName)]))).find((match): match is ManifestFilenameMatch => Boolean(match));
  if (existing) throw new DuplicateManifestFilenameError(existing);
  const reservationId = crypto.randomUUID();
  await createNode(CHECKINS_PROJECT_ID, {
    '/text': `Processing upload · ${trimmedName}`,
    [F.checkInKey]: reservationId,
    [F.boatId]: details.boatId,
    [F.tripKey]: details.tripKey,
    [F.tripDate]: details.tripDate,
    [F.status]: STATUS_VALUE.reviewing,
    [F.sourceFileName]: trimmedName,
    [F.sourceFileUrl]: '',
    [F.sourceFilesJson]: JSON.stringify([{ fileUrl: '', fileName: trimmedName, bookingBoat: details.boatId }]),
    [F.startedBy]: details.startedBy,
    [F.createdAt]: new Date().toISOString(),
    [F.libraryState]: 'active',
    [F.uploadFingerprint]: fingerprint,
  });
  const matches = await findManifestFilenameMatches([trimmedName]);
  const winner = matches.find((match) => match.checkInKey !== reservationId);
  if (winner) {
    await releaseManifestFilename(reservationId);
    throw new DuplicateManifestFilenameError(winner);
  }
  return { reservationId, fileName: trimmedName };
}

export async function releaseManifestFilename(reservationId: string): Promise<void> {
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  const reservation = nodes.find((node) => getFieldValue(node, F.checkInKey) === reservationId);
  if (!reservation || !isProcessingManifestReservation(reservation)) return;
  const partyNodes = await getNodes(PARTIES_PROJECT_ID);
  const hasLinkedCrewRows = partyNodes.some((party) =>
    getFieldValue(party, P.checkInKey) === reservationId
    || getFieldValue(party, '/attributes/@tikey') === reservationId,
  );
  const hasSavedNotes = Object.entries(reservation.fieldValues).some(([key, value]) => /note/i.test(key) && value.trim());
  const hasManifestData = Boolean(
    getFieldValue(reservation, F.rawText)
    || getFieldValue(reservation, F.completedAt)
    || getFieldValue(reservation, F.destinationCompletionJson)
    || getFieldValue(reservation, F.destinationsJson)
    || getFieldValue(reservation, F.captainsLogId)
    || getFieldValue(reservation, F.charterName)
    || getFieldValue(reservation, F.reviewedPassengersJson)
    || getFieldValue(reservation, F.groupChangesJson)
    || getFieldValue(reservation, '/attributes/@mfhml')
    || getFieldValue(reservation, '/attributes/@mrids')
  );
  if (!hasLinkedCrewRows && !hasSavedNotes && !hasManifestData) await deleteNode(CHECKINS_PROJECT_ID, reservation.id);
}

const P = {
  checkInKey: '/attributes/@mpmid',
  partyNumber: '/attributes/@mpno',
  partyName: '/attributes/@mpnam',
  passengerCount: '/attributes/@mpcnt',
  destinationCheckInsJson: '/attributes/@mpchk',
  maloloShopCheckInJson: '/attributes/@mpshp',
  maloloBoatCheckInJson: '/attributes/@mpbot',
  bookingBoat: '/attributes/@mpbok',
  fareHarborBookingNumber: '/attributes/@mpfhr',
  passengerNamesJson: '/attributes/@mppax',
  bookedCount: '/attributes/@mpbcnt',
  adjustmentRecordJson: '/attributes/@mpadj',
  transferredToCalypso: '/attributes/@mptfc',
  transferNote: '/attributes/@mptfn',
};

const NO_SHOW_RECORD_KEY = '__frogoNoShow';

type PartyStageRecord = { returned: number; checkedInAt: string; checkedInBy?: string };

function partyDataJson(destinationCheckIns: Record<string, PartyStageRecord>, noShow: ManifestNoShow | null): string {
  return JSON.stringify(noShow ? { ...destinationCheckIns, [NO_SHOW_RECORD_KEY]: noShow } : destinationCheckIns);
}

async function currentPartyForWrite(party: ManifestParty): Promise<ManifestParty> {
  if (!party.nodeId) throw new Error('This party has not been saved yet.');
  const nodes = await getNodes(PARTIES_PROJECT_ID);
  const currentNode = nodes.find((node) => node.id === party.nodeId);
  if (!currentNode) throw new Error('This party could not be found. Refresh and try again.');
  return nodeToParty(currentNode);
}

function parseJsonObject<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as T) : fallback;
  } catch {
    return fallback;
  }
}

function nodeToCheckIn(node: GenesisNode): ManifestCheckIn {
  const boatId = (getFieldValue(node, F.boatId) as BoatId) || 'calypso';
  const tripKey = (getFieldValue(node, F.tripKey) as TripKey) || 'am_snorkel';
  const status = statusFromField(getFieldValue(node, F.status));
  const destinationPlanValue = getFieldValue(node, F.destinationPlan);
  const destinationPlan: DestinationPlan = destinationPlanValue === 'one_destination' || destinationPlanValue === 'two_destinations'
    ? destinationPlanValue
    : 'pending';
  const parsed: ManifestCheckIn = {
    nodeId: node.id,
    checkInKey: getFieldValue(node, F.checkInKey) ?? '',
    boatId,
    tripKey,
    tripDate: getFieldValue(node, F.tripDate) ?? '',
    captainsLogId: getFieldValue(node, F.captainsLogId) ?? '',
    destinations: parseJsonObject<string[]>(getFieldValue(node, F.destinationsJson), []),
    destinationPlan,
    status,
    totalPassengers: getFieldNumber(node, F.totalPassengers) ?? 0,
    totalParties: getFieldNumber(node, F.totalParties) ?? 0,
    crewCount: getFieldNumber(node, F.crewCount) ?? 0,
    sourceFiles: parseJsonObject(getFieldValue(node, F.sourceFilesJson), []),
    sourceFileUrl: getFieldValue(node, F.sourceFileUrl) ?? '',
    sourceFileName: getFieldValue(node, F.sourceFileName) ?? '',
    rawText: getFieldValue(node, F.rawText) ?? '',
    startedBy: getFieldValue(node, F.startedBy) ?? '',
    createdAt: getFieldValue(node, F.createdAt) ?? '',
    destinationCompletion: parseJsonObject(getFieldValue(node, F.destinationCompletionJson), {}),
    completedAt: getFieldValue(node, F.completedAt) ?? '',
    hasFinalReport: Boolean(getFieldValue(node, '/attributes/@mfhml')),
    isTrashed: getFieldValue(node, F.libraryState) === 'trashed',
    trashedAt: getFieldValue(node, F.trashedAt) ?? '',
    trashedBy: getFieldValue(node, F.trashedBy) ?? '',
    charterName: getFieldValue(node, F.charterName) ?? '',
    reviewedPassengers: parseJsonObject<CharterPassenger[]>(getFieldValue(node, F.reviewedPassengersJson), []),
    groupChanges: parseJsonObject<CharterGroupChange[]>(getFieldValue(node, F.groupChangesJson), []),
  };
  if (isStayOnboardTrip(boatId, tripKey)) return { ...parsed, destinations: defaultCheckInStages(boatId, tripKey) };
  if (destinationPlan === 'one_destination' && tripKey !== 'charter') return { ...parsed, destinations: parsed.destinations.slice(0, boatId === 'malolo' && parsed.destinations[0] === 'Shop Check-In' ? 3 : 2) };
  return parsed;
}

function nodeToParty(node: GenesisNode): ManifestParty {
  const persisted = parseJsonObject<Record<string, unknown>>(getFieldValue(node, P.destinationCheckInsJson), {});
  const noShowValue = persisted[NO_SHOW_RECORD_KEY];
  const noShow = noShowValue && typeof noShowValue === 'object'
    ? noShowValue as ManifestNoShow
    : null;
  const destinationCheckIns = Object.fromEntries(
    Object.entries(persisted).filter(([stage]) => stage !== NO_SHOW_RECORD_KEY),
  ) as Record<string, PartyStageRecord>;
  const shop = getFieldValue(node, P.maloloShopCheckInJson);
  const boat = getFieldValue(node, P.maloloBoatCheckInJson);
  const shopRecord = parseJsonObject<PartyStageRecord & { status?: MaloloShopStatus }>(shop, { returned: 0, checkedInAt: '' });
  const maloloShopStatus: MaloloShopStatus = shopRecord.status === 'checked_in' || shopRecord.status === 'no_show'
    ? shopRecord.status
    : shopRecord.returned > 0 ? 'checked_in' : 'pending';
  if (shop) destinationCheckIns[MALOLO_CHECKIN_STAGES[0]] = shopRecord;
  if (boat) destinationCheckIns[MALOLO_CHECKIN_STAGES[1]] = parseJsonObject<PartyStageRecord>(boat, { returned: 0, checkedInAt: '' });
  return {
    nodeId: node.id,
    partyNumber: getFieldNumber(node, P.partyNumber) ?? 0,
    partyName: getFieldValue(node, P.partyName) ?? '',
    passengerCount: getFieldNumber(node, P.passengerCount) ?? 0,
    bookingBoat: getFieldValue(node, P.bookingBoat) ?? '',
    fareHarborBookingNumber: getFieldValue(node, P.fareHarborBookingNumber) ?? '',
    destinationCheckIns,
    noShow,
    maloloShopStatus,
    passengerNames: parseJsonObject<CharterPassenger[]>(getFieldValue(node, P.passengerNamesJson), []),
    bookedCount: getFieldNumber(node, P.bookedCount) ?? 0,
    adjustment: parseJsonObject<PartyAdjustment | null>(getFieldValue(node, P.adjustmentRecordJson), null),
    transferredToCalypso: (getFieldValue(node, P.transferredToCalypso) ?? '').replace(/\s+/g, '').toLowerCase() === 'yes',
    transferNote: getFieldValue(node, P.transferNote) ?? '',
  };
}

export interface NewManifestCheckIn {
  boatId: BoatId;
  tripKey: TripKey;
  tripDate: string;
  captainsLogId: string;
  destinations: string[];
  crewCount?: number;
  sourceFiles?: Array<{ fileUrl: string; fileName: string; bookingBoat: string }>;
  sourceFileUrl: string;
  sourceFileName: string;
  rawText: string;
  startedBy: string;
  /** The processing reservation row to hydrate after the file is parsed. */
  reservationId?: string;
  /** Stable file fingerprint from the device picker, used to avoid duplicate saves after a retry. */
  uploadFingerprint?: string;
  parties: Array<{ partyNumber: number; partyName: string; passengerCount: number; bookingBoat?: string; transferredToCalypso?: boolean }>;
}

/** Creates or hydrates one check-in row and its party rows. Returns the stable key used to find it again. */
async function createManifestCheckInImpl(input: NewManifestCheckIn): Promise<string> {
  const fingerprint = input.uploadFingerprint?.trim() ?? '';
  const existingNodes = await getNodes(CHECKINS_PROJECT_ID);
  const reservation = input.reservationId
    ? existingNodes.find((node) => getFieldValue(node, F.checkInKey) === input.reservationId && getFieldValue(node, F.libraryState) !== 'trashed')
    : undefined;
  const fingerprintMatch = fingerprint
    ? existingNodes.find((node) =>
        getFieldValue(node, F.uploadFingerprint) === fingerprint
        && getFieldValue(node, F.boatId) === input.boatId
        && getFieldValue(node, F.tripDate) === input.tripDate
        && getFieldValue(node, F.tripKey) === input.tripKey
        && getFieldValue(node, F.libraryState) !== 'trashed',
      )
    : undefined;
  const existing = reservation ?? fingerprintMatch;
  const checkInKey = existing ? getFieldValue(existing, F.checkInKey) ?? '' : crypto.randomUUID();
  if (!checkInKey) throw new Error('The manifest reservation is missing its key. Choose the PDF again.');

  const createdAt = existing ? getFieldValue(existing, F.createdAt) || new Date().toISOString() : new Date().toISOString();
  const previousDestinationCompletion = existing ? getFieldValue(existing, F.destinationCompletionJson) || '{}' : '{}';
  const previousDestinationPlan = existing ? getFieldValue(existing, F.destinationPlan) || 'pending' : 'pending';
  const totalPassengers = input.parties.reduce((sum, party) => sum + (input.boatId === 'malolo' && party.transferredToCalypso ? 0 : party.passengerCount), 0);
  const checkInFields: Record<string, string> = {
    '/text': `${input.tripDate} · ${TRIP_LABELS[input.tripKey]} · ${input.parties.length} parties`,
    [F.checkInKey]: checkInKey,
    [F.boatId]: input.boatId,
    [F.tripKey]: input.tripKey,
    [F.tripDate]: input.tripDate,
    [F.captainsLogId]: input.captainsLogId,
    [F.destinationsJson]: JSON.stringify(defaultCheckInStages(input.boatId, input.tripKey, input.destinations)),
    [F.status]: STATUS_VALUE.checkingin,
    [F.totalPassengers]: String(totalPassengers),
    [F.totalParties]: String(input.parties.length),
    [F.crewCount]: String(input.crewCount ?? 0),
    [F.sourceFilesJson]: JSON.stringify(input.sourceFiles ?? [{ fileUrl: input.sourceFileUrl, fileName: input.sourceFileName, bookingBoat: input.boatId }]),
    [F.sourceFileUrl]: input.sourceFileUrl,
    [F.sourceFileName]: input.sourceFileName,
    [F.rawText]: input.rawText.slice(0, 20000),
    [F.startedBy]: input.startedBy,
    [F.createdAt]: createdAt,
    [F.destinationCompletionJson]: previousDestinationCompletion,
    [F.destinationPlan]: previousDestinationPlan,
    [F.libraryState]: 'active',
    [F.uploadFingerprint]: fingerprint,
  };

  if (existing?.id) await updateNode(CHECKINS_PROJECT_ID, existing.id, checkInFields);
  else await createNode(CHECKINS_PROJECT_ID, checkInFields);

  const existingParties = (await getNodes(PARTIES_PROJECT_ID)).filter((node) => getFieldValue(node, P.checkInKey) === checkInKey);
  for (const party of input.parties) {
    const alreadySaved = existingParties.some((node) => getFieldNumber(node, P.partyNumber) === party.partyNumber);
    if (alreadySaved) continue;
    await createNode(PARTIES_PROJECT_ID, {
      '/text': `${party.partyName} · ${party.passengerCount}`,
      [P.checkInKey]: checkInKey,
      [P.partyNumber]: String(party.partyNumber),
      [P.partyName]: party.partyName,
      [P.passengerCount]: String(party.passengerCount),
      [P.bookingBoat]: party.bookingBoat ?? input.boatId,
      [P.destinationCheckInsJson]: '{}',
      [P.transferredToCalypso]: party.transferredToCalypso ? 'Yes' : 'No',
    });
  }

  const savedRoster = await loadManifestCheckIn(checkInKey);
  if (!savedRoster?.checkIn.nodeId || savedRoster.parties.length !== input.parties.length) throw new Error('Initial roster save is incomplete. Open this Manifest to review missing parties before finishing.');
  await updateNode(CHECKINS_PROJECT_ID, savedRoster.checkIn.nodeId, {
    '/attributes/@mrids': JSON.stringify(savedRoster.parties.map((party) => ({ id: party.nodeId, name: party.partyName }))),
  });
  return checkInKey;
}

export interface LoadedManifestCheckIn {
  checkIn: ManifestCheckIn;
  parties: ManifestParty[];
}

function reconcileVisibleStayOnboardRecords(checkIn: ManifestCheckIn, parties: ManifestParty[]): LoadedManifestCheckIn {
  if (checkIn.boatId !== 'calypso' || checkIn.tripKey !== 'dinner_cruise') return { checkIn, parties };
  const destinationCompletion = { ...checkIn.destinationCompletion };
  if (!destinationCompletion['Boat Check-In'] && destinationCompletion.Boarding) {
    destinationCompletion['Boat Check-In'] = destinationCompletion.Boarding;
  }
  const visibleParties = parties.map((party) => {
    if (party.destinationCheckIns['Boat Check-In'] || !party.destinationCheckIns.Boarding) return party;
    return {
      ...party,
      destinationCheckIns: {
        ...party.destinationCheckIns,
        'Boat Check-In': party.destinationCheckIns.Boarding,
      },
    };
  });
  return { checkIn: { ...checkIn, destinationCompletion }, parties: visibleParties };
}

export interface CombinedManifestSession {
  nodeId: string | null;
  combinedKey: string;
  tripDate: string;
  tripKey: TripKey;
  sourceCheckInKeys: string[];
  createdBy: string;
  createdAt: string;
  isTrashed: boolean;
  trashedAt: string;
  trashedBy: string;
}

const C = {
  combinedKey: '/attributes/@cmbky',
  tripDate: '/attributes/@cmbdt',
  tripKey: '/attributes/@cmbtr',
  sourceCheckInKeys: '/attributes/@cmbsr',
  createdBy: '/attributes/@cmbby',
  createdAt: '/attributes/@cmbat',
  libraryState: '/attributes/@cmsts',
  trashedAt: '/attributes/@cmatb',
  trashedBy: '/attributes/@cmby',
};

function nodeToCombinedSession(node: GenesisNode): CombinedManifestSession {
  return {
    nodeId: node.id,
    combinedKey: getFieldValue(node, C.combinedKey) ?? '',
    tripDate: getFieldValue(node, C.tripDate) ?? '',
    tripKey: (getFieldValue(node, C.tripKey) as TripKey) || 'am_snorkel',
    sourceCheckInKeys: parseJsonObject<string[]>(getFieldValue(node, C.sourceCheckInKeys), []),
    createdBy: getFieldValue(node, C.createdBy) ?? '',
    createdAt: getFieldValue(node, C.createdAt) ?? '',
    isTrashed: getFieldValue(node, C.libraryState) === 'trashed',
    trashedAt: getFieldValue(node, C.trashedAt) ?? '',
    trashedBy: getFieldValue(node, C.trashedBy) ?? '',
  };
}

export async function loadManifestCheckIn(checkInKey: string): Promise<LoadedManifestCheckIn | null> {
  const [checkInNodes, partyNodes] = await Promise.all([getNodes(CHECKINS_PROJECT_ID), getNodes(PARTIES_PROJECT_ID)]);
  const checkInNode = checkInNodes.find((node) => getFieldValue(node, F.checkInKey) === checkInKey);
  if (!checkInNode) return null;
  const checkIn = nodeToCheckIn(checkInNode);
  if (checkIn.isTrashed) return null;
  const parties = partyNodes
    .filter((node) => getFieldValue(node, P.checkInKey) === checkInKey && !getFieldValue(node, '/attributes/@tiid1'))
    .map(nodeToParty)
    .sort((a, b) => a.partyNumber - b.partyNumber);
  return reconcileVisibleStayOnboardRecords(checkIn, parties);
}

export async function loadCharterManifestCheckIn(checkInKey: string): Promise<LoadedManifestCheckIn | null> {
  const checkInNodes = await charterNodes<GenesisNode>(CHECKINS_PROJECT_ID);
  const found = checkInNodes.find((node) => getFieldValue(node, F.checkInKey) === checkInKey);
  if (!found) return null;
  const checkIn = nodeToCheckIn(found);
  if (checkIn.isTrashed) return null;
  const parties = (await charterNodes<GenesisNode>(PARTIES_PROJECT_ID))
    .filter((node) => getFieldValue(node, P.checkInKey) === checkInKey && !getFieldValue(node, '/attributes/@tiid1'))
    .map(nodeToParty).sort((a, b) => a.partyNumber - b.partyNumber);
  return { checkIn, parties };
}

export function loadedFromNodes(checkInKey: string, checkInNodes: GenesisNode[], partyNodes: GenesisNode[]): LoadedManifestCheckIn | null {
  const checkInNode = checkInNodes.find((node) => getFieldValue(node, F.checkInKey) === checkInKey);
  if (!checkInNode) return null;
  const checkIn = nodeToCheckIn(checkInNode);
  if (checkIn.isTrashed) return null;
  const parties = partyNodes
    .filter((node) => getFieldValue(node, P.checkInKey) === checkInKey && !getFieldValue(node, '/attributes/@tiid1'))
    .map(nodeToParty)
    .sort((a, b) => a.partyNumber - b.partyNumber);
  return reconcileVisibleStayOnboardRecords(checkIn, parties);
}

/** Shared one-second source for a single manifest. Each callback receives only its own parties. */
export function subscribeManifestCheckIn(checkInKey: string, listener: (loaded: LoadedManifestCheckIn | null) => void): () => void {
  let checkInNodes: GenesisNode[] | null = null;
  let partyNodes: GenesisNode[] | null = null;
  const publish = () => {
    if (checkInNodes && partyNodes) listener(loadedFromNodes(checkInKey, checkInNodes, partyNodes));
  };
  const stopCheckIns = subscribeToProject(CHECKINS_PROJECT_ID, (nodes) => { checkInNodes = nodes; publish(); }, 1000);
  const stopParties = subscribeToProject(PARTIES_PROJECT_ID, (nodes) => { partyNodes = nodes; publish(); }, 1000);
  return () => { stopCheckIns(); stopParties(); };
}

/** Manifest check-ins not yet completed, newest first - so a crew member can resume one. */
export async function listOpenManifestCheckIns(): Promise<ManifestCheckIn[]> {
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  return nodes
    .filter((node) => !isProcessingManifestReservation(node))
    .map(nodeToCheckIn)
    .filter((checkIn) => !checkIn.isTrashed && checkIn.status !== 'completed' && checkIn.checkInKey)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

/** Active manifests for the library. */
export async function listAllManifestCheckIns(): Promise<ManifestCheckIn[]> {
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  return nodes
    .filter((node) => !isProcessingManifestReservation(node))
    .map(nodeToCheckIn)
    .filter((checkIn) => !checkIn.isTrashed && checkIn.checkInKey)
    .sort((a, b) => (b.tripDate || '').localeCompare(a.tripDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function listTrashedManifestCheckIns(): Promise<ManifestCheckIn[]> {
  const nodes = await getNodes(CHECKINS_PROJECT_ID);
  return nodes
    .map(nodeToCheckIn)
    .filter((checkIn) => checkIn.isTrashed && checkIn.checkInKey)
    .sort((a, b) => (b.trashedAt || '').localeCompare(a.trashedAt || ''));
}

export async function trashManifestCheckIn(checkIn: ManifestCheckIn, managerName: string): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This manifest cannot be moved to trash yet.');
  await updateNode(CHECKINS_PROJECT_ID, checkIn.nodeId, {
    [F.libraryState]: 'trashed',
    [F.trashedAt]: new Date().toISOString(),
    [F.trashedBy]: managerName.trim(),
  });
}

export async function restoreManifestCheckIn(checkIn: ManifestCheckIn): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This manifest cannot be restored yet.');
  await updateNode(CHECKINS_PROJECT_ID, checkIn.nodeId, {
    [F.libraryState]: 'active',
    [F.trashedAt]: '',
    [F.trashedBy]: '',
  });
}

export async function listCombinedManifestSessions(): Promise<CombinedManifestSession[]> {
  const nodes = await getNodes(COMBINED_SESSIONS_PROJECT_ID);
  return nodes
    .map(nodeToCombinedSession)
    .filter((session) => !session.isTrashed && session.combinedKey && session.sourceCheckInKeys.length >= 2 && session.sourceCheckInKeys.length <= 3)
    .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
}

export async function listTrashedCombinedManifestSessions(): Promise<CombinedManifestSession[]> {
  const nodes = await getNodes(COMBINED_SESSIONS_PROJECT_ID);
  return nodes
    .map(nodeToCombinedSession)
    .filter((session) => session.isTrashed && session.combinedKey)
    .sort((a, b) => (b.trashedAt || '').localeCompare(a.trashedAt || ''));
}

export async function trashCombinedManifestSession(session: CombinedManifestSession, managerName: string): Promise<void> {
  if (!session.nodeId) throw new Error('This combined manifest cannot be moved to trash yet.');
  await updateNode(COMBINED_SESSIONS_PROJECT_ID, session.nodeId, {
    [C.libraryState]: 'trashed',
    [C.trashedAt]: new Date().toISOString(),
    [C.trashedBy]: managerName.trim(),
  });
}

export async function restoreCombinedManifestSession(session: CombinedManifestSession): Promise<void> {
  if (!session.nodeId) throw new Error('This combined manifest cannot be restored yet.');
  await updateNode(COMBINED_SESSIONS_PROJECT_ID, session.nodeId, {
    [C.libraryState]: 'active',
    [C.trashedAt]: '',
    [C.trashedBy]: '',
  });
}

export async function createCombinedManifestSession(input: {
  tripDate: string;
  tripKey: TripKey;
  sourceCheckInKeys: string[];
  createdBy: string;
}): Promise<CombinedManifestSession> {
  const sourceCheckInKeys = Array.from(new Set(input.sourceCheckInKeys)).filter(Boolean);
  if (sourceCheckInKeys.length < 2 || sourceCheckInKeys.length > 3) {
    throw new Error('Choose two or three different manifests to combine.');
  }
  const combinedKey = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  await createNode(COMBINED_SESSIONS_PROJECT_ID, {
    '/text': `${input.tripDate} · ${TRIP_LABELS[input.tripKey]} · ${sourceCheckInKeys.length} boats`,
    [C.combinedKey]: combinedKey,
    [C.tripDate]: input.tripDate,
    [C.tripKey]: input.tripKey,
    [C.sourceCheckInKeys]: JSON.stringify(sourceCheckInKeys),
    [C.createdBy]: input.createdBy.trim(),
    [C.createdAt]: createdAt,
    [C.libraryState]: 'active',
  });
  return { nodeId: null, combinedKey, tripDate: input.tripDate, tripKey: input.tripKey, sourceCheckInKeys, createdBy: input.createdBy.trim(), createdAt, isTrashed: false, trashedAt: '', trashedBy: '' };
}

export async function loadCombinedManifestSources(session: CombinedManifestSession): Promise<LoadedManifestCheckIn[]> {
  // Read both backing projects once and slice by check-in key, instead of one
  // full two-project read per source manifest. Combined manifests read up to
  // three boats, so this removes two redundant full-party reads per sync.
  const [checkInNodes, partyNodes] = await Promise.all([getNodes(CHECKINS_PROJECT_ID), getNodes(PARTIES_PROJECT_ID)]);
  const checkIns = new Map(
    checkInNodes
      .filter((node) => session.sourceCheckInKeys.includes(getFieldValue(node, F.checkInKey) ?? ''))
      .map((node) => [getFieldValue(node, F.checkInKey) as string, node])
      .filter((entry): entry is [string, GenesisNode] => Boolean(entry[0])),
  );
  return session.sourceCheckInKeys
    .map((checkInKey): LoadedManifestCheckIn | null => {
      const node = checkIns.get(checkInKey);
      if (!node) return null;
      const checkIn = nodeToCheckIn(node);
      if (checkIn.isTrashed) return null;
      const parties = partyNodes
        .filter((partyNode) => getFieldValue(partyNode, P.checkInKey) === checkInKey)
        .map(nodeToParty)
        .sort((a, b) => a.partyNumber - b.partyNumber);
      return reconcileVisibleStayOnboardRecords(checkIn, parties);
    })
    .filter((entry): entry is LoadedManifestCheckIn => entry !== null);
}

function renameStageValue<T>(values: Record<string, T>, oldStage: string, newStage: string): Record<string, T> {
  if (!oldStage || oldStage === newStage || !Object.prototype.hasOwnProperty.call(values, oldStage)) return values;
  const next = { ...values, [newStage]: values[oldStage] };
  delete next[oldStage];
  return next;
}

/**
 * Updates only manifests for the same boat, date, and trip after the Captain's
 * Log supplies or changes destinations. Stage data migrates by stop index, so
 * saved party check-ins, crew names, and timestamps are never overwritten.
 * Charters never match a logged trip key, so they are left alone here.
 */
async function syncManifestDestinationsForCaptainLogImpl(
  boatId: BoatId,
  tripDate: string,
  tripKey: TripKey,
  loggedDestinations: string[],
): Promise<void> {
  const [checkInNodes, partyNodes] = await Promise.all([getNodes(CHECKINS_PROJECT_ID), getNodes(PARTIES_PROJECT_ID)]);
  const matching = checkInNodes
    .map(nodeToCheckIn)
    .filter((checkIn) => !checkIn.isTrashed && checkIn.boatId === boatId && checkIn.tripDate === tripDate.slice(0, 10) && checkIn.tripKey === tripKey);

  for (const checkIn of matching) {
    if (!checkIn.nodeId || isStayOnboardTrip(checkIn.boatId, checkIn.tripKey)) continue;
    const isMaloloSequence = checkIn.boatId === 'malolo' && checkIn.destinations[0] === MALOLO_CHECKIN_STAGES[0];
    const allNextStages = destinationStages(loggedDestinations, isMaloloSequence ? 'malolo' : undefined);
    const isOneDestinationTrip = checkIn.destinationPlan === 'one_destination';
    const nextStages = isOneDestinationTrip ? allNextStages.slice(0, isMaloloSequence ? 3 : 2) : allNextStages;
    const previousStages = checkIn.destinations.length > 0 ? checkIn.destinations : DEFAULT_CHECKIN_STAGES;
    const completion = previousStages.reduce((value, oldStage, index) => renameStageValue(value, oldStage, nextStages[index] ?? oldStage), checkIn.destinationCompletion);

    await updateNode(CHECKINS_PROJECT_ID, checkIn.nodeId, {
      [F.destinationsJson]: JSON.stringify(nextStages),
      [F.destinationCompletionJson]: JSON.stringify(completion),
    });

    const manifestParties = partyNodes
      .filter((node) => getFieldValue(node, P.checkInKey) === checkIn.checkInKey)
      .map(nodeToParty);
    for (const party of manifestParties) {
      if (!party.nodeId) continue;
      const destinationCheckIns = previousStages.reduce(
        (value, oldStage, index) => renameStageValue(value, oldStage, nextStages[index] ?? oldStage),
        party.destinationCheckIns,
      );
      if (destinationCheckIns !== party.destinationCheckIns) {
        await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
          [P.destinationCheckInsJson]: partyDataJson(destinationCheckIns, party.noShow),
        });
      }
    }
  }
}

/** Saves a corrected passenger name back onto the party record. */
async function updatePartyNameImpl(party: ManifestParty, partyName: string): Promise<void> {
  if (!party.nodeId) throw new Error('This passenger name cannot be saved yet.');
  const nextName = partyName.trim();
  await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
    '/text': nextName ? `${nextName} · ${party.passengerCount}` : party.partyName,
    [P.partyName]: nextName,
  });
}

/** Correct a regular manifest party on the check-in screen without changing its boarding record. */
async function correctManifestPartyImpl(checkInKey: string, party: ManifestParty, name: string, count: number): Promise<void> {
  const partyName = name.trim();
  if (!partyName) throw new Error('Enter a party name.');
  if (!Number.isInteger(count) || count < 1) throw new Error('Passenger count must be at least 1.');
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded?.checkIn.nodeId || loaded.checkIn.tripKey === 'charter') throw new Error('This manifest is not available for correction.');
  const current = await currentPartyForWrite(party);
  if (!loaded.parties.some((entry) => entry.nodeId === current.nodeId)) throw new Error('This party is no longer on the manifest.');
  if (count !== current.passengerCount && (current.noShow || Object.values(current.destinationCheckIns).some((record) => record.returned > 0))) {
    throw new Error('Undo this party’s check-in or no-show before changing its passenger count.');
  }
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, {
    '/text': `${partyName} · ${count}`,
    [P.partyName]: partyName,
    [P.passengerCount]: String(count),
  });
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalPassengers]: String(passengerTotalForManifest(loaded.checkIn, loaded.parties, { nodeId: current.nodeId as string, passengerCount: count })),
  });
}

/**
 * Adjusts the party size at the first check-in stage. Stores the original booked count the first
 * time, then updates the working passengerCount to the attending count. Does not reset boarding
 * status, party number, timestamps, or guest tabs. For Malolo, the same passengerCount is read by
 * both shop and boat stages since they share the party row, so the sync is automatic on reload.
 */
async function adjustPartySizeImpl(
  checkInKey: string,
  party: ManifestParty,
  attendingCount: number,
  adjustedBy: string,
  nonAttendingNames: string[],
): Promise<ManifestParty> {
  if (!party.nodeId) throw new Error('This party has not been saved yet.');
  if (!Number.isInteger(attendingCount) || attendingCount < 0) throw new Error('Attending count must be zero or more.');
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded?.checkIn.nodeId) throw new Error('This manifest could not be found.');
  const current = loaded.parties.find((entry) => entry.nodeId === party.nodeId);
  if (!current) throw new Error('This party is no longer on the manifest.');

  const originalBooked = current.bookedCount > 0 ? current.bookedCount : current.passengerCount;
  if (attendingCount === current.passengerCount && !nonAttendingNames.length) return current;

  const adjustment: PartyAdjustment = {
    bookedCount: originalBooked,
    attendingCount,
    adjustedBy: adjustedBy.trim(),
    adjustedAt: new Date().toISOString(),
    nonAttendingNames: nonAttendingNames.map((n) => n.trim()).filter(Boolean),
  };

  const fields: Record<string, string> = {
    [P.passengerCount]: String(attendingCount),
    [P.bookedCount]: String(originalBooked),
    [P.adjustmentRecordJson]: JSON.stringify(adjustment),
  };

  if (attendingCount === 0) {
    fields['/text'] = `${current.partyName} · 0 (adjusted from ${originalBooked})`;
  } else {
    fields['/text'] = `${current.partyName} · ${attendingCount}`;
  }

  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, fields);

  const newTotalPassengers = passengerTotalForManifest(loaded.checkIn, loaded.parties, { nodeId: current.nodeId as string, passengerCount: attendingCount });
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalPassengers]: String(newTotalPassengers),
  });

  const refreshed = await loadManifestCheckIn(checkInKey);
  const updated = refreshed?.parties.find((entry) => entry.nodeId === current.nodeId);
  if (!updated) throw new Error('The adjustment was saved, but the party could not be reloaded.');
  return updated;
}

/** Adds a party without creating any boarding or snorkel check-in records. */
async function addPartyToManifestImpl(
  checkInKey: string,
  input: { partyName: string; passengerCount: number; fareHarborBookingNumber?: string },
): Promise<LoadedManifestCheckIn> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This manifest could not be found. Refresh and try again.');

  const partyName = input.partyName.trim();
  const passengerCount = Math.floor(input.passengerCount);
  if (!partyName) throw new Error('Enter a party name.');
  if (!Number.isFinite(passengerCount) || passengerCount < 1) throw new Error('Passenger count must be at least 1.');

  const usedNumbers = new Set(loaded.parties.map((party) => party.partyNumber).filter((number) => number > 0));
  let partyNumber = 1;
  while (usedNumbers.has(partyNumber)) partyNumber += 1;

  const fields: Record<string, string> = {
    '/text': `${partyName} · ${passengerCount}`,
    [P.checkInKey]: checkInKey,
    [P.partyNumber]: String(partyNumber),
    [P.partyName]: partyName,
    [P.passengerCount]: String(passengerCount),
    [P.bookingBoat]: loaded.checkIn.boatId,
    [P.destinationCheckInsJson]: '{}',
  };
  const bookingNumber = input.fareHarborBookingNumber?.trim() ?? '';
  if (bookingNumber) fields[P.fareHarborBookingNumber] = bookingNumber;

  await createNode(PARTIES_PROJECT_ID, fields);
  const savedParties = (await getNodes(PARTIES_PROJECT_ID)).filter((node) => getFieldValue(node, P.checkInKey) === checkInKey).map(nodeToParty);
  const totalParties = Math.max(loaded.checkIn.totalParties + 1, savedParties.length);
  const totalPassengers = passengerTotalForManifest(loaded.checkIn, savedParties);
  const sessionRow = (await getNodes(CHECKINS_PROJECT_ID)).find((node) => node.id === loaded.checkIn.nodeId);
  const rawMembership = sessionRow ? getFieldValue(sessionRow, '/attributes/@mrids') : null;
  const membershipFields: Record<string, string> = {};
  if (rawMembership) {
    const members = JSON.parse(rawMembership) as Array<{ id: string; name: string }>;
    if (!Array.isArray(members)) throw new Error('Party saved, but the membership list needs review. No existing IDs were overwritten.');
    const byId = new Map(members.map((member) => [member.id, member]));
    for (const party of savedParties) if (party.nodeId) byId.set(party.nodeId, { id: party.nodeId, name: party.partyName });
    membershipFields['/attributes/@mrids'] = JSON.stringify([...byId.values()]);
  }
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    '/text': `${loaded.checkIn.tripDate} · ${TRIP_LABELS[loaded.checkIn.tripKey]} · ${totalParties} parties`,
    [F.totalParties]: String(totalParties),
    [F.totalPassengers]: String(totalPassengers),
    ...membershipFields,
  });

  const refreshed = await loadManifestCheckIn(checkInKey);
  if (!refreshed) throw new Error('The party was saved, but the manifest could not be refreshed.');
  return refreshed;
}

export interface MaloloTransferSource {
  checkInKey: string;
  label: string;
}

export interface CalypsoTransferAvailability {
  sources: MaloloTransferSource[];
  selectedSource: MaloloTransferSource | null;
  parties: ManifestParty[];
  skippedExistingBookings: number;
  skippedMissingBookingIds: number;
  currentPassengers: number;
  transferPassengers: number;
  projectedPassengers: number;
  availableSpaces: number;
}

function bookingKey(value: string): string {
  return value.trim().toLowerCase();
}

async function calypsoTransferAvailabilityImpl(checkInKey: string, selectedSourceKey?: string): Promise<CalypsoTransferAvailability> {
  const [checkInNodes, partyNodes] = await Promise.all([getNodes(CHECKINS_PROJECT_ID), getNodes(PARTIES_PROJECT_ID)]);
  const targetNode = checkInNodes.find((node) => getFieldValue(node, F.checkInKey) === checkInKey);
  if (!targetNode) throw new Error('This Calypso manifest could not be found.');
  const target = nodeToCheckIn(targetNode);
  if (target.isTrashed || target.boatId !== 'calypso') throw new Error('Transfers are available only on an active Calypso manifest.');
  const targetTripDate = normalizeTripDateForHawaii(target.tripDate);
  const transferredPartiesBySource = new Map<string, ManifestParty[]>();
  for (const node of partyNodes) {
    const sourceKey = getFieldValue(node, P.checkInKey) ?? '';
    if (!sourceKey) continue;
    const party = nodeToParty(node);
    if (!isTransferredToCalypsoParty(party)) continue;
    const existing = transferredPartiesBySource.get(sourceKey) ?? [];
    existing.push(party);
    transferredPartiesBySource.set(sourceKey, existing);
  }

  const sources = checkInNodes
    .map(nodeToCheckIn)
    .filter((source) => !source.isTrashed
      && source.status !== 'completed'
      && source.boatId === 'malolo'
      && normalizeTripDateForHawaii(source.tripDate) === targetTripDate
      && source.tripKey === target.tripKey
      && source.checkInKey
      && (transferredPartiesBySource.get(source.checkInKey)?.length ?? 0) > 0)
    .sort((a, b) => (b.tripDate || '').localeCompare(a.tripDate || '') || (b.createdAt || '').localeCompare(a.createdAt || ''))
    .map((source) => ({ checkInKey: source.checkInKey, label: `Malolo · ${TRIP_LABELS[source.tripKey]} · ${source.tripDate}` }));
  const selectedSource = sources.length === 1 ? sources[0] : sources.find((source) => source.checkInKey === selectedSourceKey) ?? null;
  const currentParties = partyNodes.filter((node) => getFieldValue(node, P.checkInKey) === target.checkInKey).map(nodeToParty);
  const currentPassengers = passengerTotalForManifest(target, currentParties);
  if (!selectedSource) return { sources, selectedSource: null, parties: [], skippedExistingBookings: 0, skippedMissingBookingIds: 0, currentPassengers, transferPassengers: 0, projectedPassengers: currentPassengers, availableSpaces: Math.max(0, CALYPSO_MAX_PASSENGERS - currentPassengers) };

  const matchingCalypsoKeys = new Set(
    checkInNodes
      .map(nodeToCheckIn)
      .filter((entry) => !entry.isTrashed
        && entry.boatId === 'calypso'
        && normalizeTripDateForHawaii(entry.tripDate) === targetTripDate
        && entry.tripKey === target.tripKey)
      .map((entry) => entry.checkInKey),
  );
  const presentBookings = new Set(
    partyNodes
      .filter((node) => matchingCalypsoKeys.has(getFieldValue(node, P.checkInKey) ?? ''))
      .map(nodeToParty)
      .map((party) => bookingKey(party.fareHarborBookingNumber))
      .filter(Boolean),
  );
  const sourceParties = transferredPartiesBySource.get(selectedSource.checkInKey) ?? [];
  const seenBookings = new Set<string>();
  let skippedExistingBookings = 0;
  let skippedMissingBookingIds = 0;
  const parties = sourceParties.filter((party) => {
    const key = bookingKey(party.fareHarborBookingNumber);
    if (!key) { skippedMissingBookingIds += 1; return false; }
    if (presentBookings.has(key) || seenBookings.has(key)) { skippedExistingBookings += 1; return false; }
    seenBookings.add(key);
    return true;
  });
  const transferPassengers = parties.reduce((sum, party) => sum + party.passengerCount, 0);
  const projectedPassengers = currentPassengers + transferPassengers;
  return { sources, selectedSource, parties, skippedExistingBookings, skippedMissingBookingIds, currentPassengers, transferPassengers, projectedPassengers, availableSpaces: Math.max(0, CALYPSO_MAX_PASSENGERS - currentPassengers) };
}

async function addMaloloTransfersToCalypsoImpl(checkInKey: string, sourceCheckInKey: string): Promise<LoadedManifestCheckIn> {
  const availability = await calypsoTransferAvailabilityImpl(checkInKey, sourceCheckInKey);
  if (!availability.selectedSource) throw new Error('Choose the matching Malolo manifest before adding transfers.');
  if (availability.projectedPassengers > CALYPSO_MAX_PASSENGERS) {
    throw new Error(`Cannot add transfers: ${availability.currentPassengers} current + ${availability.transferPassengers} new = ${availability.projectedPassengers} passengers. Calypso has ${availability.availableSpaces} spaces available.`);
  }
  if (!availability.parties.length) {
    const current = await loadManifestCheckIn(checkInKey);
    if (!current) throw new Error('This Calypso manifest could not be refreshed.');
    return current;
  }
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded?.checkIn.nodeId || loaded.checkIn.boatId !== 'calypso') throw new Error('This Calypso manifest could not be found.');
  const usedNumbers = new Set(loaded.parties.map((party) => party.partyNumber).filter((number) => number > 0));
  let nextPartyNumber = 1;
  const nextNumber = () => { while (usedNumbers.has(nextPartyNumber)) nextPartyNumber += 1; usedNumbers.add(nextPartyNumber); return nextPartyNumber++; };
  for (const party of availability.parties) {
    await createNode(PARTIES_PROJECT_ID, {
      '/text': `${party.partyName} · ${party.passengerCount}`,
      [P.checkInKey]: checkInKey,
      [P.partyNumber]: String(nextNumber()),
      [P.partyName]: party.partyName,
      [P.passengerCount]: String(party.passengerCount),
      [P.bookingBoat]: 'Malolo',
      [P.fareHarborBookingNumber]: party.fareHarborBookingNumber,
      [P.destinationCheckInsJson]: '{}',
      [P.transferNote]: 'Transferred from Malolo',
      [P.transferredToCalypso]: 'No',
    });
  }
  const saved = await loadManifestCheckIn(checkInKey);
  if (!saved?.checkIn.nodeId) throw new Error('Transfers were saved, but Calypso could not be refreshed.');
  const membership = saved.parties.filter((party) => party.nodeId).map((party) => ({ id: party.nodeId as string, name: party.partyName }));
  await updateNode(CHECKINS_PROJECT_ID, saved.checkIn.nodeId, {
    '/text': `${saved.checkIn.tripDate} · ${TRIP_LABELS[saved.checkIn.tripKey]} · ${saved.parties.length} parties`,
    [F.totalParties]: String(saved.parties.length),
    [F.totalPassengers]: String(passengerTotalForManifest(saved.checkIn, saved.parties)),
    '/attributes/@mrids': JSON.stringify(membership),
  });
  const refreshed = await loadManifestCheckIn(checkInKey);
  if (!refreshed) throw new Error('Transfers were saved, but the manifest could not be refreshed.');
  return refreshed;
}

/** Malolo shop and boat use independent cloud fields so simultaneous stage writes cannot replace each other. */
async function setMaloloPartyCheckInImpl(
  checkInKey: string,
  party: ManifestParty,
  stage: 'shop' | 'boat',
  checkedIn: boolean,
  checkedInBy: string,
): Promise<ManifestParty> {
  if (!party.nodeId) throw new Error('This party has not been saved yet.');
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || loaded.checkIn.boatId !== 'malolo' || loaded.checkIn.destinations[0] !== MALOLO_CHECKIN_STAGES[0]) {
    throw new Error('This Malolo manifest is no longer available.');
  }
  const current = loaded.parties.find((entry) => entry.nodeId === party.nodeId);
  if (!current) throw new Error('This party is no longer on the manifest.');
  const destination = loaded.checkIn.destinations[stage === 'shop' ? 0 : 1];
  if (loaded.checkIn.status === 'completed' || loaded.checkIn.destinationCompletion[destination]) {
    throw new Error('This check-in stage is closed. The latest manifest has been reloaded.');
  }
  const existing = current.destinationCheckIns[destination];
  const alreadyCheckedIn = current.passengerCount > 0 && (existing?.returned ?? 0) >= current.passengerCount;
  if (alreadyCheckedIn === checkedIn) return current;

  const field = stage === 'shop' ? P.maloloShopCheckInJson : P.maloloBoatCheckInJson;
  const record: PartyStageRecord & { status?: MaloloShopStatus } = checkedIn
    ? { returned: current.passengerCount, checkedInAt: new Date().toISOString(), checkedInBy: checkedInBy.trim(), ...(stage === 'shop' ? { status: 'checked_in' as const } : {}) }
    : { returned: 0, checkedInAt: '', checkedInBy: '', ...(stage === 'shop' ? { status: 'pending' as const } : {}) };
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, { [field]: JSON.stringify(record) });
  const savedNodes = await getNodes(PARTIES_PROJECT_ID);
  const savedNode = savedNodes.find((node) => node.id === current.nodeId);
  if (!savedNode) throw new Error('The check-in could not be verified. Review the shared manifest.');
  const saved = nodeToParty(savedNode);
  const savedCheckedIn = saved.passengerCount > 0 && (saved.destinationCheckIns[destination]?.returned ?? 0) >= saved.passengerCount;
  if (savedCheckedIn !== checkedIn) throw new Error('The check-in could not be verified. Review the shared manifest.');
  return saved;
}

/** Records a Malolo Shop No-Show without changing Boat attendance, trip-wide no-show state, or manifest membership. */
async function setMaloloShopNoShowImpl(
  checkInKey: string,
  party: ManifestParty,
  noShowAtShop: boolean,
  recordedBy: string,
): Promise<ManifestParty> {
  if (!party.nodeId) throw new Error('This party has not been saved yet.');
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || loaded.checkIn.boatId !== 'malolo' || loaded.checkIn.destinations[0] !== MALOLO_CHECKIN_STAGES[0]) {
    throw new Error('This Malolo manifest is no longer available.');
  }
  const current = loaded.parties.find((entry) => entry.nodeId === party.nodeId);
  const shop = loaded.checkIn.destinations[0];
  if (!current || loaded.checkIn.destinationCompletion[shop]) throw new Error('The Shop Check-In changed. Refresh and try again.');
  const record: PartyStageRecord & { status: MaloloShopStatus } = noShowAtShop
    ? { returned: 0, checkedInAt: new Date().toISOString(), checkedInBy: recordedBy.trim(), status: 'no_show' }
    : { returned: 0, checkedInAt: '', checkedInBy: '', status: 'pending' };
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, { [P.maloloShopCheckInJson]: JSON.stringify(record) });
  const saved = await currentPartyForWrite(current);
  if ((saved.maloloShopStatus === 'no_show') !== noShowAtShop) throw new Error('The Shop No-Show could not be verified. Review the shared manifest.');
  return saved;
}

/** Records how many of a party have checked back in at one destination. */
async function updatePartyDestinationCheckInImpl(
  party: ManifestParty,
  destination: string,
  returned: number,
  checkedInBy: string,
): Promise<void> {
  const current = await currentPartyForWrite(party);
  const clamped = Math.max(0, Math.min(returned, current.passengerCount));
  const record: PartyStageRecord = { returned: clamped, checkedInAt: new Date().toISOString(), checkedInBy: checkedInBy.trim() };
  if (destination === 'Shop Check-In' || destination === 'Boat Check-In') {
    const shop = destination === 'Shop Check-In';
    await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, {
      [shop ? P.maloloShopCheckInJson : P.maloloBoatCheckInJson]: JSON.stringify(shop ? { ...record, status: clamped > 0 ? 'checked_in' : 'pending' } : record),
    });
    return;
  }
  const next = { ...current.destinationCheckIns, [destination]: record };
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, {
    [P.destinationCheckInsJson]: partyDataJson(next, current.noShow),
  });
}

/** Records a confirmed no-show without touching any boarding or snorkel check-in record. */
async function recordPartyNoShowImpl(
  party: ManifestParty,
  outcome: NoShowContactOutcome,
  recordedBy: string,
  otherReason?: string,
): Promise<ManifestNoShow> {
  const current = await currentPartyForWrite(party);
  const trimmedOtherReason = otherReason?.trim() ?? '';
  if (outcome === 'Other' && !trimmedOtherReason) throw new Error('Enter the no-show reason.');
  const noShow: ManifestNoShow = {
    outcome,
    ...(outcome === 'Other' ? { otherReason: trimmedOtherReason } : {}),
    recordedAt: new Date().toISOString(),
    recordedBy: recordedBy.trim(),
  };
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, {
    [P.destinationCheckInsJson]: partyDataJson(current.destinationCheckIns, noShow),
  });
  return noShow;
}

/** Removes only the no-show record. Existing boarding and snorkel timestamps remain untouched. */
async function undoPartyNoShowImpl(party: ManifestParty): Promise<void> {
  const current = await currentPartyForWrite(party);
  await updateNode(PARTIES_PROJECT_ID, current.nodeId as string, {
    [P.destinationCheckInsJson]: partyDataJson(current.destinationCheckIns, null),
  });
}

/** Marks one destination fully accounted for on the check-in record itself. */
async function markDestinationCompleteImpl(checkIn: ManifestCheckIn, destination: string): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This check-in has not been saved yet.');
  const latest = await loadManifestCheckIn(checkIn.checkInKey);
  if (!latest?.checkIn.nodeId) throw new Error('The saved session could not be read before completing this stage.');
  const next = {
    ...latest.checkIn.destinationCompletion,
    [destination]: latest.checkIn.destinationCompletion[destination] ?? { completedAt: new Date().toISOString() },
  };
  await updateNode(CHECKINS_PROJECT_ID, latest.checkIn.nodeId, {
    [F.destinationCompletionJson]: JSON.stringify(next),
  });
}

/** Saves the crew's destination-count choice on the trip record. */
async function setManifestDestinationPlanImpl(checkIn: ManifestCheckIn, destinationPlan: DestinationPlan): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This check-in has not been saved yet.');
  await updateNode(CHECKINS_PROJECT_ID, checkIn.nodeId, {
    [F.destinationPlan]: destinationPlan,
  });
}

/** Completes a trip after Destination 1 and limits its visible stages without changing any party record. */
async function completeOneDestinationManifestImpl(checkIn: ManifestCheckIn): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This check-in has not been saved yet.');
  await updateNode(CHECKINS_PROJECT_ID, checkIn.nodeId, {
    [F.destinationsJson]: JSON.stringify(checkIn.destinations.slice(0, checkIn.boatId === 'malolo' && checkIn.destinations[0] === MALOLO_CHECKIN_STAGES[0] ? 3 : 2)),
    [F.destinationPlan]: 'one_destination' satisfies DestinationPlan,
  });
}

/** Validates final stages without ending the trip. Only End Trip & Archive Manifest writes Completed. */
export async function completeManifestCheckIn(checkIn: ManifestCheckIn): Promise<void> {
  if (!checkIn.nodeId) throw new Error('This check-in has not been saved yet.');
  const missingStages = checkIn.destinations.filter((stage) => !checkIn.destinationCompletion[stage]);
  if (missingStages.length) throw new Error('Complete every required check-in stage before opening guest tabs.');
}

/* ── Private Charter records ── */

export interface NewCharterManifest {
  boatId: BoatId;
  tripDate: string;
  charterName: string;
  sourceFileUrl: string;
  sourceFileName: string;
  rawText: string;
  startedBy: string;
  passengers: CharterPassenger[];
  groups: Array<{ groupName: string; passengerIds: string[] }>;
}

/**
 * Creates the charter check-in row and its group rows. Every group starts
 * with partyNumber 0 - numbers are assigned one by one when the group is
 * confirmed aboard, in boarding order.
 */
async function createCharterManifestImpl(input: NewCharterManifest): Promise<string> {
  const checkInKey = crypto.randomUUID();
  const createdAt = new Date().toISOString();
  const passengers = input.passengers;
  if (passengers.length === 0 || passengers.some((passenger) => !passenger.fullName.trim())) {
    throw new Error('Correct every passenger name before saving the charter.');
  }
  const memberMap = new Map(passengers.map((passenger) => [passenger.passengerId, passenger]));
  if (memberMap.size !== passengers.length) throw new Error('Duplicate passenger IDs were found. Refresh and try again.');
  const assigned = input.groups.flatMap((group) => group.passengerIds);
  if (assigned.length !== passengers.length || new Set(assigned).size !== passengers.length || assigned.some((id) => !memberMap.has(id))) {
    throw new Error('Every passenger must belong to exactly one group. Review the names and try again.');
  }
  const groups = input.groups.map((group) => ({
    groupName: group.groupName.trim() || 'Unnamed group',
    members: group.passengerIds.map((id) => memberMap.get(id) as CharterPassenger),
  }));
  const previous = (await charterNodes<GenesisNode>(CHECKINS_PROJECT_ID)).map(nodeToCheckIn).find((row) =>
    row.tripKey === 'charter' && !row.isTrashed && row.sourceFileUrl === input.sourceFileUrl && row.tripDate === input.tripDate && row.boatId === input.boatId,
  );
  const key = previous?.checkInKey ?? checkInKey;
  if (previous && (previous.reviewedPassengers.length !== passengers.length || previous.reviewedPassengers.some((person, index) => person.passengerId !== passengers[index].passengerId))) {
    throw new Error('This uploaded document already has a different reviewed list. Open the existing charter in the Library. No party was overwritten.');
  }
  if (!previous) {
    const fields: Record<string, string> = {
      '/text': `${input.charterName} · ${input.tripDate} · ${passengers.length} passengers`,
      [F.checkInKey]: key, [F.boatId]: input.boatId, [F.tripKey]: 'charter', [F.tripDate]: input.tripDate,
      [F.captainsLogId]: '', [F.destinationsJson]: JSON.stringify(DEFAULT_CHECKIN_STAGES),
      [F.status]: STATUS_VALUE.checkingin, [F.totalPassengers]: String(passengers.length), [F.totalParties]: String(groups.length),
      [F.crewCount]: '0', [F.sourceFilesJson]: JSON.stringify([{ fileUrl: input.sourceFileUrl, fileName: input.sourceFileName, bookingBoat: input.boatId }]),
      [F.sourceFileUrl]: input.sourceFileUrl, [F.sourceFileName]: input.sourceFileName, [F.rawText]: input.rawText.slice(0, 20000),
      [F.startedBy]: input.startedBy, [F.createdAt]: createdAt, [F.destinationCompletionJson]: '{}',
      [F.destinationPlan]: 'pending', [F.libraryState]: 'active', [F.charterName]: input.charterName.trim(),
      [F.reviewedPassengersJson]: JSON.stringify(passengers), [F.groupChangesJson]: '[]',
    };
    try { await charterGateway(CHECKINS_PROJECT_ID, 'POST', fields); }
    catch (error) {
      // A timed-out write may have succeeded. Never retry a create before checking its unique key.
      const found = (await charterNodes<GenesisNode>(CHECKINS_PROJECT_ID)).some((node) => getFieldValue(node, F.checkInKey) === key);
      if (!found) throw error;
    }
  }

  await restoreMissingCharterPassengers(key, { boatId: input.boatId, tripDate: input.tripDate, sourceFileUrl: input.sourceFileUrl });
  return key;
}

/** Validate the complete manifest-specific membership before boarding can be shown. */
function charterMembership(checkIn: ManifestCheckIn, parties: ManifestParty[]): { missing: CharterPassenger[]; count: number } {
  if (!checkIn.checkInKey || checkIn.tripKey !== 'charter' || !checkIn.boatId || !/^\d{4}-\d{2}-\d{2}$/.test(checkIn.tripDate) || !checkIn.sourceFileUrl) {
    throw new Error('Charter identity is incomplete. No passengers were restored. Check the boat, trip date, and document.');
  }
  const master = new Map(checkIn.reviewedPassengers.map((person) => [person.passengerId, person]));
  if (!master.size || master.size !== checkIn.reviewedPassengers.length || master.has('')) throw new Error('Saved passenger IDs are incomplete or duplicated. No parties were changed.');
  const ids = parties.flatMap((party) => party.passengerNames.map((person) => person.passengerId));
  if (new Set(ids).size !== ids.length || ids.some((id) => !master.has(id))) {
    throw new Error('A passenger appears in multiple parties or is not in this charter. No parties were changed.');
  }
  if (parties.some((party) => party.passengerCount !== party.passengerNames.length)) {
    throw new Error('A party count does not match its saved members. Review this charter before boarding.');
  }
  return { missing: checkIn.reviewedPassengers.filter((person) => !ids.includes(person.passengerId)), count: ids.length };
}

/** Fill only missing IDs from this charter's saved list; never replace an existing party or its check-ins. */
async function restoreMissingCharterPassengersImpl(
  checkInKey: string,
  expected?: { boatId: BoatId; tripDate: string; sourceFileUrl: string },
): Promise<LoadedManifestCheckIn> {
  const loaded = await loadCharterManifestCheckIn(checkInKey);
  if (!loaded?.checkIn.nodeId || loaded.checkIn.checkInKey !== checkInKey) throw new Error('This charter is not available for reconciliation.');
  const { checkIn } = loaded;
  if (expected && (checkIn.boatId !== expected.boatId || checkIn.tripDate !== expected.tripDate || checkIn.sourceFileUrl !== expected.sourceFileUrl)) {
    throw new Error('The saved boat, trip date, or document does not match this charter. No passengers were restored.');
  }
  const initialMissing = charterMembership(checkIn, loaded.parties).missing;
  const readParties = async () => (await charterNodes<GenesisNode>(PARTIES_PROJECT_ID))
    .filter((node) => getFieldValue(node, P.checkInKey) === checkInKey).map(nodeToParty);
  const missingGroups = suggestCharterGroups(initialMissing);
  const people = new Map(initialMissing.map((person) => [person.passengerId, person]));
  for (const group of missingGroups) {
    // Re-read each time: an interrupted save or a second device may have written some members.
    const current = await readParties();
    charterMembership(checkIn, current);
    const present = new Set(current.flatMap((party) => party.passengerNames.map((person) => person.passengerId)));
    const members = group.passengerIds.filter((id) => !present.has(id)).map((id) => people.get(id) as CharterPassenger);
    if (!members.length) continue;
    const groupName = members.length === group.passengerIds.length ? group.groupName : suggestCharterGroups(members)[0].groupName;
    const fields: Record<string, string> = {
      '/text': `${groupName} · ${members.length}`,
      [P.checkInKey]: checkInKey, [P.partyNumber]: '0', [P.partyName]: groupName,
      [P.passengerCount]: String(members.length), [P.bookingBoat]: checkIn.boatId,
      [P.destinationCheckInsJson]: '{}', [P.passengerNamesJson]: JSON.stringify(members),
    };
    for (let attempt = 0; ; attempt += 1) {
      try { await charterGateway(PARTIES_PROJECT_ID, 'POST', fields); break; }
      catch (error) {
        const latest = await readParties();
        charterMembership(checkIn, latest);
        const saved = new Set(latest.flatMap((party) => party.passengerNames.map((person) => person.passengerId)));
        if (members.every((person) => saved.has(person.passengerId))) break;
        if (!isRetryable(error) || attempt >= 4) throw error;
        await wait(retryDelay(error, attempt));
      }
    }
    await wait(350);
  }
  const verified = await loadCharterManifestCheckIn(checkInKey);
  if (!verified || verified.checkIn.nodeId !== checkIn.nodeId || verified.checkIn.boatId !== checkIn.boatId || verified.checkIn.tripDate !== checkIn.tripDate || verified.checkIn.sourceFileUrl !== checkIn.sourceFileUrl) {
    throw new Error('The charter identity changed during processing. Boarding was not opened. Retry from the Library.');
  }
  const result = charterMembership(verified.checkIn, verified.parties);
  if (result.missing.length || result.count !== verified.checkIn.reviewedPassengers.length) {
    throw new Error(`Only ${result.count} of ${verified.checkIn.reviewedPassengers.length} saved passengers are in parties. Processing is incomplete. Retry reconciliation.`);
  }
  if (verified.checkIn.totalParties !== verified.parties.length || verified.checkIn.totalPassengers !== result.count) {
    await charterGateway(CHECKINS_PROJECT_ID, 'PATCH', { [F.totalParties]: String(verified.parties.length), [F.totalPassengers]: String(result.count) }, checkIn.nodeId);
  }
  return verified;
}

/** Corrects a misread name everywhere it lives: the reviewed list and every group holding the passenger. */
async function updateCharterPassengerNameImpl(
  checkInKey: string,
  passengerId: string,
  fullName: string,
  lastName: string,
  by: string,
): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This charter could not be found. Refresh and try again.');
  const trimmedName = fullName.trim();
  if (!trimmedName) throw new Error('Enter the passenger name.');

  const passengers = loaded.checkIn.reviewedPassengers.map((passenger) =>
    passenger.passengerId === passengerId
      ? {
          ...passenger,
          fullName: trimmedName,
          lastName: lastName.trim() || trimmedName.split(/\s+/).filter(Boolean).pop() || trimmedName,
        }
      : passenger,
  );
  const corrected = passengers.find((passenger) => passenger.passengerId === passengerId);
  if (!corrected) return;

  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.reviewedPassengersJson]: JSON.stringify(passengers),
  });
  for (const party of loaded.parties) {
    if (!party.nodeId || !party.passengerNames.some((passenger) => passenger.passengerId === passengerId)) continue;
    await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
      [P.passengerNamesJson]: JSON.stringify(party.passengerNames.map((passenger) => (passenger.passengerId === passengerId ? corrected : passenger))),
    });
  }

  const before = loaded.checkIn.reviewedPassengers.find((passenger) => passenger.passengerId === passengerId);
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.groupChangesJson]: JSON.stringify([
      ...loaded.checkIn.groupChanges,
      {
        at: new Date().toISOString(),
        by: by.trim(),
        action: 'name_corrected',
        detail: `Corrected "${before?.fullName ?? ''}" to "${trimmedName}"`,
      } satisfies CharterGroupChange,
    ]),
  });
}

/** Moves passengers between groups. Each passenger leaves their old group, so nobody can be checked in twice. */
async function moveCharterPassengersImpl(
  checkInKey: string,
  moves: Array<{ passengerId: string; toGroupNodeId: string }>,
  by: string,
): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This charter could not be found. Refresh and try again.');
  const master = new Map(loaded.checkIn.reviewedPassengers.map((passenger) => [passenger.passengerId, passenger]));
  const changes: CharterGroupChange[] = [];
  const byTrimmed = by.trim();

  for (const move of moves) {
    const passenger = master.get(move.passengerId);
    if (!passenger) continue;
    const target = loaded.parties.find((party) => party.nodeId === move.toGroupNodeId);
    if (!target?.nodeId) throw new Error('Choose a group to move this passenger into.');
    if (target.passengerNames.some((entry) => entry.passengerId === move.passengerId)) continue;
    const source = loaded.parties.find(
      (party) => party.nodeId !== move.toGroupNodeId && party.passengerNames.some((entry) => entry.passengerId === move.passengerId),
    );

    if (source?.nodeId) {
      const remaining = source.passengerNames.filter((entry) => entry.passengerId !== move.passengerId);
      await updateNode(PARTIES_PROJECT_ID, source.nodeId, {
        '/text': `${source.partyName} · ${remaining.length}`,
        [P.passengerNamesJson]: JSON.stringify(remaining),
        [P.passengerCount]: String(remaining.length),
      });
    }
    await updateNode(PARTIES_PROJECT_ID, target.nodeId, {
      '/text': `${target.partyName} · ${target.passengerNames.length + 1}`,
      [P.passengerNamesJson]: JSON.stringify([...target.passengerNames, passenger]),
      [P.passengerCount]: String(target.passengerNames.length + 1),
    });
    changes.push({
      at: new Date().toISOString(),
      by: byTrimmed,
      action: 'move',
      detail: `Moved ${passenger.fullName} from ${source?.partyName ?? 'the list'} to ${target.partyName}`,
    });
  }

  if (changes.length > 0) {
    await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
      [F.groupChangesJson]: JSON.stringify([...loaded.checkIn.groupChanges, ...changes]),
    });
  }
}

/** Creates a new group and moves the chosen passengers into it, out of their current groups. Used for splits. */
async function createCharterGroupWithPassengersImpl(
  checkInKey: string,
  groupName: string,
  passengerIds: string[],
  by: string,
): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This charter could not be found. Refresh and try again.');
  const name = groupName.trim();
  if (!name) throw new Error('Enter a name for the new group.');
  const master = new Map(loaded.checkIn.reviewedPassengers.map((passenger) => [passenger.passengerId, passenger]));
  const members = passengerIds.map((id) => master.get(id)).filter((member): member is CharterPassenger => Boolean(member));
  if (members.length === 0) throw new Error('Choose at least one passenger for the new group.');
  const byTrimmed = by.trim();
  const changes: CharterGroupChange[] = [];

  await createNode(PARTIES_PROJECT_ID, {
    '/text': `${name} · ${members.length}`,
    [P.checkInKey]: checkInKey,
    [P.partyNumber]: '0',
    [P.partyName]: name,
    [P.passengerCount]: String(members.length),
    [P.bookingBoat]: loaded.checkIn.boatId,
    [P.destinationCheckInsJson]: '{}',
    [P.passengerNamesJson]: JSON.stringify(members),
  });

  for (const party of loaded.parties) {
    if (!party.nodeId) continue;
    const removed = party.passengerNames.filter((passenger) => !passengerIds.includes(passenger.passengerId));
    if (removed.length === party.passengerNames.length) continue;
    await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
      '/text': `${party.partyName} · ${removed.length}`,
      [P.passengerNamesJson]: JSON.stringify(removed),
      [P.passengerCount]: String(removed.length),
    });
    changes.push({
      at: new Date().toISOString(),
      by: byTrimmed,
      action: 'split',
      detail: `Moved ${party.passengerNames.length - removed.length} passenger(s) from ${party.partyName} to ${name}`,
    });
  }

  changes.push({
    at: new Date().toISOString(),
    by: byTrimmed,
    action: 'new_group',
    detail: `Created group "${name}" with ${members.length} passenger(s)`,
  });

  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalParties]: String(loaded.parties.length + 1),
    [F.groupChangesJson]: JSON.stringify([...loaded.checkIn.groupChanges, ...changes]),
  });
}

/** Creates an empty group the crew can move passengers into during boarding. */
async function createEmptyCharterGroupImpl(checkInKey: string, groupName: string, by: string): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This charter could not be found. Refresh and try again.');
  const name = groupName.trim();
  if (!name) throw new Error('Enter a name for the new group.');

  await createNode(PARTIES_PROJECT_ID, {
    '/text': `${name} · 0`,
    [P.checkInKey]: checkInKey,
    [P.partyNumber]: '0',
    [P.partyName]: name,
    [P.passengerCount]: '0',
    [P.bookingBoat]: loaded.checkIn.boatId,
    [P.destinationCheckInsJson]: '{}',
    [P.passengerNamesJson]: '[]',
  });

  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalParties]: String(loaded.parties.length + 1),
    [F.groupChangesJson]: JSON.stringify([
      ...loaded.checkIn.groupChanges,
      {
        at: new Date().toISOString(),
        by: by.trim(),
        action: 'new_group',
        detail: `Created empty group "${name}"`,
      } satisfies CharterGroupChange,
    ]),
  });
}

/** Removes only an empty, unnumbered group. Groups holding passengers or check-ins are protected. */
async function removeCharterGroupImpl(checkInKey: string, party: ManifestParty): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId || !party.nodeId) throw new Error('This group cannot be removed yet.');
  if (party.passengerNames.length > 0 || Object.keys(party.destinationCheckIns).length > 0 || party.partyNumber > 0) {
    throw new Error('Only an empty, unnumbered group can be removed. Move its passengers first.');
  }
  await deleteNode(PARTIES_PROJECT_ID, party.nodeId);
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalParties]: String(Math.max(0, loaded.parties.length - 1)),
  });
}

/** Adds a missing passenger into one group and the reviewed list together. */
async function addCharterPassengerImpl(
  checkInKey: string,
  fullName: string,
  by: string,
  targetGroupNodeId: string,
): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !loaded.checkIn.nodeId) throw new Error('This charter could not be found. Refresh and try again.');
  const name = fullName.trim();
  if (!name) throw new Error('Enter the passenger name.');
  const target = loaded.parties.find((party) => party.nodeId === targetGroupNodeId);
  if (!target?.nodeId) throw new Error('Choose a group for this passenger.');

  const passenger: CharterPassenger = {
    passengerId: crypto.randomUUID(),
    fullName: name,
    lastName: name.split(/\s+/).filter(Boolean).pop() ?? name,
  };

  await updateNode(PARTIES_PROJECT_ID, target.nodeId, {
    '/text': `${target.partyName} · ${target.passengerNames.length + 1}`,
    [P.passengerNamesJson]: JSON.stringify([...target.passengerNames, passenger]),
    [P.passengerCount]: String(target.passengerNames.length + 1),
  });
  await updateNode(CHECKINS_PROJECT_ID, loaded.checkIn.nodeId, {
    [F.totalPassengers]: String(loaded.checkIn.reviewedPassengers.length + 1),
    [F.reviewedPassengersJson]: JSON.stringify([...loaded.checkIn.reviewedPassengers, passenger]),
    [F.groupChangesJson]: JSON.stringify([
      ...loaded.checkIn.groupChanges,
      {
        at: new Date().toISOString(),
        by: by.trim(),
        action: 'passenger_added',
        detail: `Added ${name} to ${target.partyName}`,
      } satisfies CharterGroupChange,
    ]),
  });
}

/**
 * Confirms one charter group aboard: assigns the next available party number
 * starting at 1 in the order groups check in, and stamps the Hawaii-time
 * boarding check-in on the same row so snorkel stages reuse the same number.
 */
async function confirmCharterPartyOnBoardImpl(
  checkInKey: string,
  party: ManifestParty,
  by: string,
): Promise<{ partyNumber: number; checkedInAt: string }> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !party.nodeId) throw new Error('This group cannot be confirmed yet.');
  if (party.partyNumber > 0) throw new Error('This group is already on board.');
  if (party.passengerCount < 1) throw new Error('Add at least one passenger to this group first.');

  const usedNumbers = new Set(loaded.parties.map((entry) => entry.partyNumber).filter((number) => number > 0));
  let partyNumber = 1;
  while (usedNumbers.has(partyNumber)) partyNumber += 1;

  const boardingStage = loaded.checkIn.destinations[0] ?? 'Boarding';
  const checkedInAt = new Date().toISOString();
  const nextCheckIns = {
    ...party.destinationCheckIns,
    [boardingStage]: { returned: party.passengerCount, checkedInAt, checkedInBy: by.trim() },
  };
  await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
    [P.partyNumber]: String(partyNumber),
    [P.destinationCheckInsJson]: partyDataJson(nextCheckIns, party.noShow),
  });
  return { partyNumber, checkedInAt };
}

/** Undoes a boarding confirmation: clears the boarding record and frees the number for the next group to board. */
async function undoCharterPartyBoardingImpl(checkInKey: string, party: ManifestParty): Promise<void> {
  const loaded = await loadManifestCheckIn(checkInKey);
  if (!loaded || !party.nodeId) throw new Error('This group cannot be updated yet.');
  const boardingStage = loaded.checkIn.destinations[0] ?? 'Boarding';
  const nextCheckIns = { ...party.destinationCheckIns };
  delete nextCheckIns[boardingStage];
  await updateNode(PARTIES_PROJECT_ID, party.nodeId, {
    [P.partyNumber]: '0',
    [P.destinationCheckInsJson]: partyDataJson(nextCheckIns, party.noShow),
  });
}

const manifestCreateInFlight = new Map<string, Promise<string>>();

export const createManifestCheckIn = (...args: Parameters<typeof createManifestCheckInImpl>): Promise<string> => {
  const input = args[0];
  const key = input.reservationId?.trim() || input.uploadFingerprint?.trim() || `${input.sourceFileUrl}:${input.tripDate}:${input.boatId}:${input.tripKey}`;
  const inFlight = manifestCreateInFlight.get(key);
  if (inFlight) return inFlight;
  const promise = trackManifestOperation(() => createManifestCheckInImpl(...args));
  manifestCreateInFlight.set(key, promise);
  void promise.then(
    () => { if (manifestCreateInFlight.get(key) === promise) manifestCreateInFlight.delete(key); },
    () => { if (manifestCreateInFlight.get(key) === promise) manifestCreateInFlight.delete(key); },
  );
  return promise;
};
export const syncManifestDestinationsForCaptainLog = (...args: Parameters<typeof syncManifestDestinationsForCaptainLogImpl>) => trackManifestOperation(() => syncManifestDestinationsForCaptainLogImpl(...args));
export const updatePartyName = (...args: Parameters<typeof updatePartyNameImpl>) => trackManifestOperation(() => updatePartyNameImpl(...args));
export const correctManifestParty = (...args: Parameters<typeof correctManifestPartyImpl>) => trackManifestOperation(() => correctManifestPartyImpl(...args));
export const adjustPartySize = (...args: Parameters<typeof adjustPartySizeImpl>) => trackManifestOperation(() => adjustPartySizeImpl(...args));
export const addPartyToManifest = (...args: Parameters<typeof addPartyToManifestImpl>) => trackManifestOperation(() => addPartyToManifestImpl(...args));
export const getCalypsoTransferAvailability = (...args: Parameters<typeof calypsoTransferAvailabilityImpl>) => calypsoTransferAvailabilityImpl(...args);
export const addMaloloTransfersToCalypso = (...args: Parameters<typeof addMaloloTransfersToCalypsoImpl>) => trackManifestOperation(() => addMaloloTransfersToCalypsoImpl(...args));
export const setMaloloPartyCheckIn = (...args: Parameters<typeof setMaloloPartyCheckInImpl>) => trackManifestOperation(() => setMaloloPartyCheckInImpl(...args));
export const setMaloloShopNoShow = (...args: Parameters<typeof setMaloloShopNoShowImpl>) => trackManifestOperation(() => setMaloloShopNoShowImpl(...args));
export const updatePartyDestinationCheckIn = (...args: Parameters<typeof updatePartyDestinationCheckInImpl>) => trackManifestOperation(() => updatePartyDestinationCheckInImpl(...args));
export const recordPartyNoShow = (...args: Parameters<typeof recordPartyNoShowImpl>) => trackManifestOperation(() => recordPartyNoShowImpl(...args));
export const undoPartyNoShow = (...args: Parameters<typeof undoPartyNoShowImpl>) => trackManifestOperation(() => undoPartyNoShowImpl(...args));
export const markDestinationComplete = (...args: Parameters<typeof markDestinationCompleteImpl>) => trackManifestOperation(() => markDestinationCompleteImpl(...args));
export const setManifestDestinationPlan = (...args: Parameters<typeof setManifestDestinationPlanImpl>) => trackManifestOperation(() => setManifestDestinationPlanImpl(...args));
export const completeOneDestinationManifest = (...args: Parameters<typeof completeOneDestinationManifestImpl>) => trackManifestOperation(() => completeOneDestinationManifestImpl(...args));
const charterCreateInFlight = new Map<string, Promise<string>>();

export const createCharterManifest = (...args: Parameters<typeof createCharterManifestImpl>): Promise<string> => {
  const input = args[0];
  const key = `${input.boatId}:${input.tripDate}:${input.sourceFileUrl}`;
  const inFlight = charterCreateInFlight.get(key);
  if (inFlight) return inFlight;
  const promise = trackManifestOperation(() => createCharterManifestImpl(...args));
  charterCreateInFlight.set(key, promise);
  void promise.then(
    () => { if (charterCreateInFlight.get(key) === promise) charterCreateInFlight.delete(key); },
    () => { if (charterCreateInFlight.get(key) === promise) charterCreateInFlight.delete(key); },
  );
  return promise;
};
export const restoreMissingCharterPassengers = (...args: Parameters<typeof restoreMissingCharterPassengersImpl>) => trackManifestOperation(() => restoreMissingCharterPassengersImpl(...args));
export const updateCharterPassengerName = (...args: Parameters<typeof updateCharterPassengerNameImpl>) => trackManifestOperation(() => updateCharterPassengerNameImpl(...args));
export const moveCharterPassengers = (...args: Parameters<typeof moveCharterPassengersImpl>) => trackManifestOperation(() => moveCharterPassengersImpl(...args));
export const createCharterGroupWithPassengers = (...args: Parameters<typeof createCharterGroupWithPassengersImpl>) => trackManifestOperation(() => createCharterGroupWithPassengersImpl(...args));
export const createEmptyCharterGroup = (...args: Parameters<typeof createEmptyCharterGroupImpl>) => trackManifestOperation(() => createEmptyCharterGroupImpl(...args));
export const removeCharterGroup = (...args: Parameters<typeof removeCharterGroupImpl>) => trackManifestOperation(() => removeCharterGroupImpl(...args));
export const addCharterPassenger = (...args: Parameters<typeof addCharterPassengerImpl>) => trackManifestOperation(() => addCharterPassengerImpl(...args));
export const confirmCharterPartyOnBoard = (...args: Parameters<typeof confirmCharterPartyOnBoardImpl>) => trackManifestOperation(() => confirmCharterPartyOnBoardImpl(...args));
export const undoCharterPartyBoarding = (...args: Parameters<typeof undoCharterPartyBoardingImpl>) => trackManifestOperation(() => undoCharterPartyBoardingImpl(...args));



