// Reusable Compliance Library <-> Equipment Library association.
//
// One connection, used by every future regulated-equipment category (fire
// extinguishers, fixed suppression, life rafts, emergency signaling,
// certificates, service certificates). EPIRB registration is the first and only
// category wired today; the registry below is where each new category plugs in
// without building separate document-infrastructure per type.
//
// Source of truth:
//   - The Compliance Library (uscgLibraryCloud + the permit tracker) is the
//     authoritative source for registration documents and registration data.
//   - The Equipment Library is authoritative for physical specs, battery/HRU
//     expiry, maintenance history and service requirements.
//   A registration is therefore a REFERENCE to the original document plus its
//   extracted fields, never a copy of the document and never an override of a
//   physical check.
//
// Never fabricate: every value below carries either a real source value or an
// explicit "unavailable"/"unverified" marker. A field with no source is empty,
// and the UI renders it as "Not recorded", never as an invented value.

import { loadUscgDocuments, type UscgCloudDocument } from '@/lib/uscgLibraryCloud';
import type { EquipmentRecord } from '@/lib/equipmentLibrary';

/**
 * A single extracted field from a registration document, with whether it was
 * actually found and, when it was, whether a human has verified it against the
 * physical beacon.
 */
export type RegistrationField = {
  /** The value found, or '' when the document does not carry it. */
  value: string;
  /** True only when the value was read from a document (never inferred). */
  available: boolean;
  /** True only when an employee confirmed the value against the physical beacon. */
  verified: boolean;
};

/** Registration data for one physical beacon, referenced by stable ids. */
export type ComplianceRegistration = {
  /** Stable vessel id the document names. */
  vessel: string;
  /** Stable equipment id in the Equipment Library, when the unit is registered there. */
  equipmentId: string;
  /** Beacon HEX ID / UIN, when the document or equipment carries it. */
  hexId: string;
  /** Beacon serial number, when available. */
  serial: string;
  manufacturer: string;
  model: string;
  registeredOwner: string;
  /** Registration authority (e.g. NOAA SARSAT Beacon Registration). Not the manufacturer. */
  issuingAuthority: string;
  /** Registration / issue date (YYYY-MM-DD when a full date is present). */
  registrationDate: string;
  /** Expiration or renewal date (YYYY-MM-DD). Empty means not recorded. */
  expirationDate: string;
  /** The original document's URL (Drive, Taskade Media, or other). */
  documentUrl: string;
  /** Human-readable reference to the document (name or permit reference). */
  documentRef: string;
  /** Document version, when the source carries one. 0 means "not recorded". */
  version: number;
  /** The source the registration was read from. */
  source: 'compliance-library' | 'permit-tracker' | 'equipment';
};

const EMPTY = { value: '', available: false, verified: false } as const;

/** Whether two ids match, ignoring case, spacing and punctuation. */
function idMatch(left: string, right: string): boolean {
  const fold = (value: string) => (value || '').trim().toLowerCase().replace(/[\s-]+/g, '');
  const a = fold(left);
  const b = fold(right);
  return a.length > 0 && a === b;
}

/** True when `haystack` carries anything that reads like an EPIRB registration. */
function isEpirbRegistration(text: string): boolean {
  return /epirb/i.test(text) && /regist|beacon|406|hex|uin|meosar|cospas/i.test(text);
}

/**
 * Extract only clearly-labeled beacon identity from a document's notes. A value
 * is taken when the notes explicitly name it ("Beacon ID: ...", "ACR ...");
 * nothing is inferred from free text, so an unlabeled number is never promoted
 * to a HEX/serial.
 */
function extractIdentityFromNotes(notes: string): {
  hexId: string;
  model: string;
  manufacturer: string;
} {
  const text = notes || '';
  let hexId = '';
  // "Beacon ID: 2DCC7 55E06 FFBFF" (UIN/HEX) or an explicit "HEX"/"UIN" label.
  const beacon = text.match(/beacon\s+(?:id|uin|hex)\s*[:=]?\s*([0-9A-F][0-9A-F\s]{5,})/i);
  if (beacon && beacon[1]) hexId = beacon[1].trim();
  if (!hexId) {
    const hex = text.match(/\b(?:hex|uin)\s*[:=]?\s*([0-9A-F][0-9A-F\s]{5,})/i);
    if (hex && hex[1]) hexId = hex[1].trim();
  }
  // Manufacturer + model are only taken when a known EPIRB maker token appears.
  // The model token stops at trailing punctuation so "ACR RLB-38." reads "RLB-38".
  const modelToken = text.match(/\b(ACR|Ocean\s*Signal|McMurdo|Kannad|GME|Jotron|RescueME|SAILOR)\s+([A-Z0-9][A-Z0-9\-./ ]{0,24})/i);
  const model = modelToken?.[2].replace(/[\s.,;:]+$/, '').trim() ?? '';
  let manufacturer = '';
  if (/(ACR|Ocean\s*Signal|McMurdo|Kannad|GME|Jotron|SAILOR)/i.test(text)) {
    manufacturer =
      text.match(/(ACR|Ocean\s*Signal|McMurdo|Kannad|GME|Jotron|SAILOR)/i)?.[1].trim() ?? '';
  }
  return { hexId, model, manufacturer };
}

/**
 * A category's document matcher. Each future regulated category implements one
 * of these; today only EPIRB is wired, so this registry is the single extension
 * point for fire extinguishers, life rafts, etc.
 */
type ComplianceMatcher = {
  /** Selects a compliance document as belonging to this category. */
  matches: (document: UscgCloudDocument) => boolean;
  /** Category label used on the equipment card and alerts. */
  label: string;
};

const CATEGORY_MATCHERS: Record<string, ComplianceMatcher> = {
  epirb: {
    label: 'EPIRB Registration',
    matches: (document) =>
      isEpirbRegistration(`${document.category || ''} ${document.title || ''}`),
  },
};

/**
 * A permit-tracker row (the older `PERMIT_DOC` registry) that names an EPIRB
 * registration. These rows carry vessel, a date-like value and a Drive URL, but
 * no extracted beacon identity, so their fields become "unavailable" rather than
 * invented.
 */
export type PermitEpirbReference = {
  vessel: string;
  docName: string;
  /** The date-ish value the row stores; may be issue or expiry, unverifiable here. */
  dateValue: string;
  driveUrl: string;
};

const PERMIT_PROJECT_ID = 'EGd27J8oqLaWVDHM';

/**
 * Reads the older permit-tracker registry for EPIRB registration references.
 * This is the one place that knows the `PERMIT_DOC | vessel | docName | expiry |
 * permitNo | driveUrl | imageUrl` encoding; other code reads documents through
 * uscgLibraryCloud, so this list is the fallback only for registrations that
 * never became a full Compliance Library document.
 */
export async function loadPermitEpirbReferences(): Promise<PermitEpirbReference[]> {
  try {
    const { getNodes, getTitle } = await import('@/lib/genesis-data');
    const nodes = await getNodes(PERMIT_PROJECT_ID);
    const references: PermitEpirbReference[] = [];
    for (const node of nodes) {
      const text = getTitle(node, '/text') ?? '';
      if (!text.startsWith('PERMIT_DOC')) continue;
      const parts = text.split(' | ');
      if (parts.length < 5) continue;
      const [, vessel, docName, dateValue, , driveUrl] = parts;
      if (!isEpirbRegistration(docName || '')) continue;
      if (!vessel || !driveUrl) continue;
      references.push({ vessel, docName, dateValue, driveUrl });
    }
    return references;
  } catch {
    // The permit tracker is a fallback; its absence never blocks inspection.
    return [];
  }
}

/**
 * All EPIRB registrations for a vessel, merged from the authoritative compliance
 * library and the older permit tracker, deduplicated by document reference.
 * Values are returned raw: nothing is inferred when a source does not carry it.
 */
export async function loadEpirbRegistrations(vessel: string): Promise<ComplianceRegistration[]> {
  const [documents, permitRefs] = await Promise.all([
    loadUscgDocuments().catch(() => [] as UscgCloudDocument[]),
    loadPermitEpirbReferences(),
  ]);

  const registrations: ComplianceRegistration[] = [];
  const seenRefs = new Set<string>();

  const push = (registration: ComplianceRegistration) => {
    const ref = registration.documentRef || registration.documentUrl || registration.hexId;
    const key = `${registration.vessel}|${ref}`.toLowerCase();
    if (!ref || seenRefs.has(key)) return;
    seenRefs.add(key);
    registrations.push(registration);
  };

  for (const document of documents) {
    if (!CATEGORY_MATCHERS.epirb.matches(document)) continue;
    if (vessel && !idMatch(document.vessel, vessel)) continue;
    // Only clearly-labeled identity from the document's own notes is used; the
    // rest stays empty and renders as "Not recorded", never invented.
    const identity = extractIdentityFromNotes(document.notes);
    push({
      vessel: document.vessel || vessel,
      equipmentId: '',
      hexId: identity.hexId,
      serial: '',
      manufacturer: identity.manufacturer,
      model: identity.model,
      registeredOwner: '',
      issuingAuthority: document.issuingAuthority || '',
      registrationDate: document.issueDate || '',
      expirationDate: document.expirationDate || '',
      documentUrl: document.fileUrl || '',
      documentRef: document.title || document.fileName || '',
      version: document.version || 0,
      source: 'compliance-library',
    });
  }

  for (const ref of permitRefs) {
    if (vessel && !idMatch(ref.vessel, vessel)) continue;
    // The tracker's date-like value has no verified meaning (issue vs expiry), so
    // it is never promoted to a verified expiration. It is surfaced as an
    // explicit unverified marker on the document ref, never as a renewal date.
    const unverifiedNote = ref.dateValue ? ` (unverified date ${ref.dateValue})` : '';
    push({
      vessel: ref.vessel,
      equipmentId: '',
      hexId: '',
      serial: '',
      manufacturer: '',
      model: '',
      registeredOwner: '',
      issuingAuthority: '',
      registrationDate: '',
      expirationDate: '',
      documentUrl: ref.driveUrl,
      documentRef: `${ref.docName}${unverifiedNote}`,
      version: 0,
      source: 'permit-tracker',
    });
  }

  return registrations;
}

/**
 * Associates each registration with a physical equipment record by stable ids.
 * A registration is linked to a unit when the unit's HEX/UIN or serial matches
 * what the document names; where there is no matching unit, the association is
 * left resolved only to the vessel, and the caller offers a prepopulated
 * registration workflow instead of inventing an equipment record.
 */
export type Association = {
  registration: ComplianceRegistration;
  equipment: EquipmentRecord | null;
  /** Why the registration is (or is not) linked to a specific unit. */
  basis: 'hex' | 'serial' | 'vessel-only' | 'none';
};

export async function associateEpirbRegistrations(
  vessel: string,
  equipment: EquipmentRecord[],
): Promise<Association[]> {
  const registrations = await loadEpirbRegistrations(vessel);
  const units = equipment.filter((record) => idMatch(record.vessel, vessel));

  return registrations.map((registration) => {
    const byHex = registration.hexId
      ? units.find((unit) => idMatch(unit.serial, registration.hexId))
      : undefined;
    if (byHex) return { registration, equipment: byHex, basis: 'hex' };
    const bySerial = registration.serial
      ? units.find((unit) => idMatch(unit.serial, registration.serial))
      : undefined;
    if (bySerial) return { registration, equipment: bySerial, basis: 'serial' };
    return { registration, equipment: null, basis: 'vessel-only' };
  });
}

/** Registration summary for the inspection screen. Empty when none is recorded. */
export type RegistrationSummary = {
  has: boolean;
  registrations: ComplianceRegistration[];
  /** True when the vessel has at least one recorded registration but some unit is unlinked. */
  partiallyLinked: boolean;
};

/**
 * A concise, screen-ready summary of a vessel's EPIRB registrations. Never
 * throws: an unavailable library yields `{ has: false, ... }`, which the UI
 * renders as "Not recorded" rather than an error.
 */
export async function registrationSummaryFor(
  vessel: string,
  equipment: EquipmentRecord[],
): Promise<RegistrationSummary> {
  const associations = await associateEpirbRegistrations(vessel, equipment);
  return {
    has: associations.length > 0,
    registrations: associations.map((association) => association.registration),
    partiallyLinked: associations.some((association) => association.basis === 'vessel-only'),
  };
}

export { EMPTY };
