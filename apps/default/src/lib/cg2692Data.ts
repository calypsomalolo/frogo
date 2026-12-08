/**
 * CG-2692 (05/25) - Report of Marine Casualty, Commercial Diving Casualty, or
 * OCS-Related Casualty.
 *
 * This module holds everything the CG-2692 form needs that is not UI:
 *   - the official field registry, in block order, grouped into the ten
 *     working sections the crew fills in
 *   - the automatic collection pass that reads the four sources already in
 *     Frogo (the incident report, Homebase, the vessel's USCG Compliance
 *     library, and the captain's daily log)
 *   - the draft/final record that lives inside the same incident folder
 *
 * Nothing here invents a value. A field that cannot be read from a real source
 * is left blank and reads "Needs review" in the form. Nothing here modifies an
 * incident report, witness statement, COI, COD or captain's log: every source
 * is opened read-only.
 */

import { fetchHomebaseShifts } from '@/lib/homebaseProxy';
import { loadUscgDocuments, type UscgCloudDocument } from '@/lib/uscgLibraryCloud';
import { loadLog } from '@/lib/captainLogDB';
import {
  certificateSummary,
  certificateValues,
  readCertificate,
  type CertificateFacts,
  type CertificateKind,
} from '@/lib/certificateRead';
import { logTrips, matchTrip, tripDescription, type LogTrip } from '@/lib/logTripMatch';
import { emptyReport, isWitnessStatement, isCg2692, saveReport, type IncidentReport } from '@/lib/incidentReportDB';
import { findIncidentManifest } from '@/lib/cg2692Manifest';
import { formatHawaiiTime, normalizeTripDateForHawaii, TRIP_LABELS, MALOLO_MAX_PASSENGERS, CALYPSO_MAX_PASSENGERS } from '@/lib/manifestCheckins';

/* ── Sources ── */

export type Cg2692Source = 'incident' | 'homebase' | 'coi' | 'cod' | 'log' | 'manifest' | 'crew' | 'computed' | 'user';

export const CG2692_SOURCE_LABEL: Record<Cg2692Source, string> = {
  incident: 'Incident Report',
  homebase: 'Homebase',
  coi: 'COI',
  cod: 'COD',
  log: "Captain's Log",
  manifest: 'Manifest Check-In',
  crew: 'Crew Records',
  computed: 'Calculated',
  user: 'Entered by you',
};

export type Cg2692Values = Record<string, string>;
export type Cg2692Sources = Record<string, Cg2692Source>;

/* ── Field registry, in official CG-2692 block order ── */

export type Cg2692FieldType = 'text' | 'textarea' | 'date' | 'time' | 'number' | 'select' | 'multiselect';

export interface Cg2692Field {
  key: string;
  /** Section 1-10 of the working form. */
  section: number;
  /** Official CG-2692 block number. 0 for a working question that is not a block. */
  block: number;
  label: string;
  type: Cg2692FieldType;
  options?: string[];
  required?: boolean;
  help?: string;
  placeholder?: string;
}

export interface Cg2692Section {
  index: number;
  title: string;
  blocks: string;
  intro: string;
}

export const CG2692_SECTIONS: Cg2692Section[] = [
  { index: 1, title: 'Vessel Information', blocks: 'Blocks 1-8', intro: 'Vessel particulars as they appear on the Certificate of Inspection and Certificate of Documentation.' },
  { index: 2, title: 'Reason for Report', blocks: 'Block 9', intro: 'Why this casualty is being reported. Check every item that applies.' },
  { index: 3, title: 'Owner, Operator and Captain', blocks: 'Blocks 10, 11, 15', intro: 'Owner and operator from the documentation, master or person-in-charge on duty at the time.' },
  { index: 4, title: 'Casualty Date and Location', blocks: 'Blocks 12-14', intro: 'When and where the casualty happened.' },
  { index: 5, title: 'Damage and Persons Involved', blocks: 'Blocks 16, 17', intro: 'Damage to the vessel or property, and everyone injured, deceased or missing.' },
  { index: 6, title: 'Drug and Alcohol Questions', blocks: 'Blocks 18, 19', intro: 'Chemical testing after the casualty, and the results.' },
  { index: 7, title: 'Activity and Casualty Description', blocks: 'Blocks 20-22', intro: 'What the vessel was doing, what happened, and the conditions at the time.' },
  { index: 8, title: 'Emergency Response and Additional Comments', blocks: 'Blocks 23-25', intro: 'Response actions, notifications and anything else the Coast Guard should know.' },
  { index: 9, title: 'Person Making the Report', blocks: 'Block 26', intro: 'Who is filing this report and how the Coast Guard can reach them.' },
  { index: 10, title: 'Review and Finalize', blocks: 'Review', intro: 'Source documents, missing fields, conflicts and supplemental forms.' },
];

export const CG2692_REASONS: string[] = [
  'Grounding',
  'Allision or collision',
  'Loss of main propulsion',
  'Loss of primary steering',
  'Loss of electrical power',
  'Failure or damage to a component or control system',
  'Damage affecting seaworthiness or fitness for service',
  'Damage to property',
  'Complete loss of the vessel',
  'Injury requiring professional medical treatment beyond first aid',
  'Injury rendering a person unfit to perform routine duties',
  'Loss of life',
  'A person missing from the vessel',
  'Occupational injury or illness',
  'Discharge of oil or a hazardous substance',
  'Commercial diving casualty',
  'OCS-related casualty',
];

const YES_NO = ['Yes', 'No'];
const YES_NO_UNKNOWN = ['Yes', 'No', 'Not determined'];

export const CG2692_FIELDS: Cg2692Field[] = [
  /* ── 1. Vessel Information (Blocks 1-8) ── */
  { key: 'vesselName', section: 1, block: 1, label: 'Name of vessel or facility', type: 'text', required: true },
  { key: 'officialNumber', section: 1, block: 2, label: 'Official number or identification number', type: 'text', required: true },
  { key: 'flag', section: 1, block: 3, label: 'Flag', type: 'text', help: 'As shown on the Certificate of Documentation.' },
  { key: 'vesselLength', section: 1, block: 4, label: 'Vessel length', type: 'text', help: 'In feet, as shown on the COI or COD.' },
  { key: 'grossTonnage', section: 1, block: 5, label: 'Gross tonnage', type: 'text' },
  { key: 'propulsion', section: 1, block: 6, label: 'Propulsion', type: 'text', help: 'Type and horsepower.' },
  { key: 'vesselType', section: 1, block: 7, label: 'Type of vessel or facility', type: 'text' },
  { key: 'vesselService', section: 1, block: 8, label: 'Vessel service or occupation', type: 'text' },

  /* ── 2. Reason for Report (Block 9) ── */
  { key: 'reasons', section: 2, block: 9, label: 'Reason for this report', type: 'multiselect', options: CG2692_REASONS, required: true },
  { key: 'reasonOther', section: 2, block: 9, label: 'Other reason for this report', type: 'text' },
  { key: 'damageThresholdMet', section: 2, block: 9, label: 'Does property damage meet or exceed the reporting threshold?', type: 'select', options: YES_NO_UNKNOWN, help: 'Confirm the current threshold with your local OCMI before answering.' },

  /* ── 3. Owner, Operator and Captain (Blocks 10, 11, 15) ── */
  { key: 'ownerName', section: 3, block: 10, label: 'Owner', type: 'text' },
  { key: 'ownerAddress', section: 3, block: 10, label: 'Owner address', type: 'textarea' },
  { key: 'operatorName', section: 3, block: 11, label: 'Operator or managing company', type: 'text' },
  { key: 'operatorAddress', section: 3, block: 11, label: 'Operator address', type: 'textarea' },
  { key: 'masterName', section: 3, block: 15, label: 'Master or person-in-charge', type: 'text', required: true },
  { key: 'masterLicense', section: 3, block: 15, label: 'MMC or license number', type: 'text' },
  { key: 'masterPhone', section: 3, block: 15, label: 'Master telephone', type: 'text' },
  { key: 'masterAddress', section: 3, block: 15, label: 'Master address', type: 'textarea' },

  /* ── 4. Casualty Date and Location (Blocks 12-14) ── */
  { key: 'casualtyDate', section: 4, block: 12, label: 'Date of casualty', type: 'date', required: true },
  { key: 'casualtyTime', section: 4, block: 13, label: 'Time of casualty', type: 'time', required: true, help: 'Local time.' },
  { key: 'casualtyTimeZone', section: 4, block: 13, label: 'Time zone', type: 'text' },
  { key: 'casualtyLocation', section: 4, block: 14, label: 'Location of casualty', type: 'textarea', required: true, help: 'Harbor, mooring, dive site or waterway.' },
  { key: 'waterway', section: 4, block: 14, label: 'Body of water or waterway', type: 'text' },
  { key: 'portCity', section: 4, block: 14, label: 'Nearest port or city', type: 'text' },
  { key: 'latitude', section: 4, block: 14, label: 'Latitude', type: 'text' },
  { key: 'longitude', section: 4, block: 14, label: 'Longitude', type: 'text' },

  /* ── 5. Damage and Persons Involved (Blocks 16, 17) ── */
  { key: 'vesselDamageDescription', section: 5, block: 16, label: 'Damage to the vessel', type: 'textarea' },
  { key: 'vesselDamageEstimate', section: 5, block: 16, label: 'Estimated cost of vessel damage', type: 'text' },
  { key: 'propertyDamageDescription', section: 5, block: 16, label: 'Damage to other property', type: 'textarea' },
  { key: 'propertyDamageEstimate', section: 5, block: 16, label: 'Estimated cost of other property damage', type: 'text' },
  { key: 'personsInjured', section: 5, block: 17, label: 'Number of persons injured', type: 'number' },
  { key: 'personsDeceased', section: 5, block: 17, label: 'Number of persons deceased', type: 'number' },
  { key: 'personsMissing', section: 5, block: 17, label: 'Number of persons missing', type: 'number' },
  { key: 'personsInvolvedDetail', section: 5, block: 17, label: 'Persons injured, deceased or missing', type: 'textarea', help: 'One person per line: name, passenger or crew, and the injury.' },
  { key: 'passengersAboard', section: 5, block: 17, label: 'Passengers aboard', type: 'number' },
  { key: 'crewAboard', section: 5, block: 17, label: 'Crew aboard', type: 'number' },
  { key: 'totalAboard', section: 5, block: 17, label: 'Total persons aboard', type: 'number' },

  /* ── 6. Drug and Alcohol Questions (Blocks 18, 19) ── */
  { key: 'seriousMarineIncident', section: 6, block: 18, label: 'Was this casualty a serious marine incident?', type: 'select', options: YES_NO_UNKNOWN },
  { key: 'alcoholTestConducted', section: 6, block: 18, label: 'Was alcohol testing conducted?', type: 'select', options: YES_NO },
  { key: 'alcoholTestType', section: 6, block: 18, label: 'Alcohol test type', type: 'select', options: ['Breath', 'Blood', 'Saliva', 'Other'] },
  { key: 'alcoholTestTime', section: 6, block: 18, label: 'Time alcohol testing was completed', type: 'text' },
  { key: 'alcoholTestResults', section: 6, block: 19, label: 'Alcohol test results', type: 'textarea' },
  { key: 'drugTestConducted', section: 6, block: 18, label: 'Was drug testing conducted?', type: 'select', options: YES_NO },
  { key: 'drugTestType', section: 6, block: 18, label: 'Drug test type', type: 'select', options: ['Urine', 'Other'] },
  { key: 'drugTestTime', section: 6, block: 18, label: 'Time drug testing was completed', type: 'text' },
  { key: 'drugTestResults', section: 6, block: 19, label: 'Drug test results', type: 'textarea' },
  { key: 'personsTested', section: 6, block: 18, label: 'Persons tested', type: 'textarea', help: 'One person per line: name and role.' },
  { key: 'testingNotConductedReason', section: 6, block: 18, label: 'If testing was not conducted, why not', type: 'textarea' },

  /* ── 7. Activity and Casualty Description (Blocks 20-22) ── */
  { key: 'vesselActivity', section: 7, block: 20, label: 'Vessel activity at the time of the casualty', type: 'select', required: true, options: ['Underway', 'At anchor', 'Moored', 'At the dock', 'Drifting', 'Aground', 'Loading or unloading passengers', 'In-water passenger activity', 'Other'] },
  { key: 'vesselActivityOther', section: 7, block: 20, label: 'Other activity', type: 'text' },
  { key: 'tripOperation', section: 7, block: 20, label: 'Trip or operation underway', type: 'text' },
  { key: 'casualtyDescription', section: 7, block: 21, label: 'Description of the casualty', type: 'textarea', required: true, help: 'What happened, in order, in plain language.' },
  { key: 'weather', section: 7, block: 22, label: 'Weather', type: 'text' },
  { key: 'wind', section: 7, block: 22, label: 'Wind', type: 'text' },
  { key: 'seaConditions', section: 7, block: 22, label: 'Sea conditions', type: 'text' },
  { key: 'visibility', section: 7, block: 22, label: 'Visibility', type: 'text' },

  /* ── 8. Emergency Response and Additional Comments (Blocks 23-25) ── */
  { key: 'emergencyResponse', section: 8, block: 23, label: 'Emergency response and actions taken', type: 'textarea' },
  { key: 'medicalTreatment', section: 8, block: 23, label: 'Medical treatment given', type: 'textarea' },
  { key: 'uscgNotified', section: 8, block: 23, label: 'Was the Coast Guard notified?', type: 'select', options: YES_NO },
  { key: 'uscgNotifiedDetail', section: 8, block: 23, label: 'Coast Guard unit notified and time', type: 'text' },
  { key: 'otherAgencies', section: 8, block: 23, label: 'Other agencies notified', type: 'text' },
  { key: 'additionalComments', section: 8, block: 24, label: 'Additional comments', type: 'textarea' },
  { key: 'attachments', section: 8, block: 25, label: 'Attachments and supporting documents', type: 'textarea' },

  /* ── 9. Person Making the Report (Block 26) ── */
  { key: 'reporterName', section: 9, block: 26, label: 'Person making this report', type: 'text', required: true },
  { key: 'reporterTitle', section: 9, block: 26, label: 'Title or role', type: 'text' },
  { key: 'reporterCompany', section: 9, block: 26, label: 'Company', type: 'text' },
  { key: 'reporterPhone', section: 9, block: 26, label: 'Telephone', type: 'text' },
  { key: 'reporterEmail', section: 9, block: 26, label: 'Email', type: 'text' },
  { key: 'reporterAddress', section: 9, block: 26, label: 'Address', type: 'textarea' },
  { key: 'reporterSignature', section: 9, block: 26, label: 'Signature', type: 'text', required: true, help: 'Type the full name of the person making this report.' },
  { key: 'reporterDate', section: 9, block: 26, label: 'Date signed', type: 'date', required: true },

  /* ── 10. Review: supplemental forms ── */
  { key: 'needsCg2692b', section: 10, block: 0, label: 'Is CG-2692B also required?', type: 'select', options: ['Yes', 'No', 'Not sure'], help: 'Chemical drug and alcohol testing following a serious marine incident.' },
  { key: 'needsCg2692c', section: 10, block: 0, label: 'Is CG-2692C also required?', type: 'select', options: ['Yes', 'No', 'Not sure'], help: 'Personnel casualty addendum for an injury, illness, death or missing person.' },
  { key: 'needsCg2692d', section: 10, block: 0, label: 'Is CG-2692D also required?', type: 'select', options: ['Yes', 'No', 'Not sure'], help: 'Confirm with your local OCMI whether CG-2692D applies to this casualty.' },
];

export const CG2692_FIELDS_BY_KEY: Record<string, Cg2692Field> = CG2692_FIELDS.reduce<Record<string, Cg2692Field>>(
  (acc, field) => {
    acc[field.key] = field;
    return acc;
  },
  {},
);

export function cg2692FieldsForSection(section: number): Cg2692Field[] {
  return CG2692_FIELDS.filter((f) => f.section === section);
}

/* ── Multi-select helpers: stored as a single " | " joined string ── */

const MULTI_SEP = ' | ';

export function multiValues(value: string | undefined): string[] {
  return (value || '').split(MULTI_SEP).map((v) => v.trim()).filter(Boolean);
}

export function multiHas(value: string | undefined, option: string): boolean {
  return multiValues(value).includes(option);
}

export function multiToggle(value: string | undefined, option: string): string {
  const current = multiValues(value);
  const next = current.includes(option) ? current.filter((v) => v !== option) : [...current, option];
  return next.join(MULTI_SEP);
}

export function multiDisplay(value: string | undefined): string {
  return multiValues(value).join(', ');
}

/* ── The stored record ── */

export interface Cg2692SourceDoc {
  kind: 'COI' | 'COD' | 'Incident Report' | 'Witness Statement' | "Captain's Log" | 'Manifest Check-In' | 'Homebase' | 'Crew Records';
  name: string;
  date: string;
  url?: string;
  detail?: string;
}

export interface Cg2692FinalVersion {
  version: number;
  finalizedAt: string;
  finalizedBy: string;
  fileName: string;
  values: Cg2692Values;
  sources: Cg2692Sources;
  documents: Cg2692SourceDoc[];
}

export interface Cg2692Payload {
  schema: 1;
  folderId: string;
  primaryReportId: string;
  values: Cg2692Values;
  sources: Cg2692Sources;
  conflicts: Record<string, string[]>;
  documents: Cg2692SourceDoc[];
  /** True once a final CG-2692 has been generated. A locked record is read-only. */
  locked: boolean;
  finalVersions: Cg2692FinalVersion[];
  lastAutofillAt: string;
  /** The trip on the captain's log this casualty happened on, once it is known. */
  tripKey: string;
  updatedAt: string;
  updatedBy: string;
}

export function emptyCg2692Payload(folderId: string, primaryReportId: string): Cg2692Payload {
  return {
    schema: 1,
    folderId,
    primaryReportId,
    values: {},
    sources: {},
    conflicts: {},
    documents: [],
    locked: false,
    finalVersions: [],
    lastAutofillAt: '',
    tripKey: '',
    updatedAt: new Date().toISOString(),
    updatedBy: '',
  };
}

/** The CG-2692 records stored inside one incident folder, oldest first. */
export function findCg2692Records(folderRecords: IncidentReport[]): IncidentReport[] {
  return folderRecords
    .filter(isCg2692)
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''));
}

export function readCg2692Payload(record: IncidentReport): Cg2692Payload | null {
  const raw = record.cg2692 as unknown;
  if (!raw || typeof raw !== 'object') return null;
  const payload = raw as Partial<Cg2692Payload>;
  if (!payload.values || typeof payload.values !== 'object') return null;
  return {
    schema: 1,
    folderId: payload.folderId || record.parentIncidentId || '',
    primaryReportId: payload.primaryReportId || '',
    values: payload.values as Cg2692Values,
    sources: (payload.sources as Cg2692Sources) || {},
    conflicts: (payload.conflicts as Record<string, string[]>) || {},
    documents: (payload.documents as Cg2692SourceDoc[]) || [],
    locked: payload.locked === true,
    finalVersions: (payload.finalVersions as Cg2692FinalVersion[]) || [],
    lastAutofillAt: payload.lastAutofillAt || '',
    tripKey: payload.tripKey || '',
    updatedAt: payload.updatedAt || record.savedAt || '',
    updatedBy: payload.updatedBy || '',
  };
}

function newId(): string {
  try {
    if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  } catch { /* fall through */ }
  return `cg2692-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/**
 * A CG-2692 is stored as its own record inside the same incident folder, exactly
 * like a witness statement: the folder, the incident reports and every
 * attachment stay untouched.
 */
export function buildCg2692Carrier(params: {
  folderId: string;
  primary: IncidentReport;
  id?: string;
}): IncidentReport {
  const { folderId, primary } = params;
  const base = emptyReport(primary.boatName, params.id || newId());
  return {
    ...base,
    recordKind: 'cg2692',
    parentIncidentId: folderId,
    folderTitle: primary.folderTitle,
    incidentNumber: primary.incidentNumber ?? 1,
    vessel: primary.vessel || primary.boatName,
    boatName: primary.boatName,
    incidentDate: primary.incidentDate,
    injuredName: primary.injuredName,
    personName: primary.personName || primary.reporterName,
    personRole: 'CG-2692',
    reporterName: primary.reporterName || primary.personName,
    title: `CG-2692 - ${primary.vessel || primary.boatName} - ${primary.incidentDate}`,
    status: 'open',
    createdAt: new Date().toISOString(),
  };
}

/** Saves the CG-2692 record through the same verified incident pipeline. */
export async function saveCg2692(
  carrier: IncidentReport,
  payload: Cg2692Payload,
  savedBy: string,
  html = '',
): Promise<IncidentReport> {
  const stamped: Cg2692Payload = { ...payload, updatedAt: new Date().toISOString(), updatedBy: savedBy || 'Crew' };
  const reporter = (stamped.values.reporterName || carrier.reporterName || savedBy || 'Crew').trim();
  const next: IncidentReport = {
    ...carrier,
    recordKind: 'cg2692',
    personRole: 'CG-2692',
    personName: reporter,
    reporterName: reporter,
    incidentDate: stamped.values.casualtyDate || carrier.incidentDate,
    vessel: stamped.values.vesselName || carrier.vessel,
    status: stamped.locked ? 'resolved' : 'open',
    finalStatus: stamped.locked ? 'Final' : 'Draft',
    htmlContent: html || carrier.htmlContent || '',
    savedAt: new Date().toISOString(),
    cg2692: stamped as unknown as Record<string, unknown>,
  };
  return saveReport(next);
}

/* ── Missing and conflicting information ── */

export interface Cg2692MissingField {
  key: string;
  label: string;
  block: number;
  section: number;
}

export function findMissingCg2692Fields(values: Cg2692Values): Cg2692MissingField[] {
  return CG2692_FIELDS.filter((f) => f.required && !(values[f.key] || '').trim()).map((f) => ({
    key: f.key,
    label: f.label,
    block: f.block,
    section: f.section,
  }));
}

/** Every automatically filled field that is still blank, so the crew can see what to chase. */
export function findBlankFields(values: Cg2692Values): Cg2692MissingField[] {
  return CG2692_FIELDS.filter((f) => f.section !== 10 && !(values[f.key] || '').trim()).map((f) => ({
    key: f.key,
    label: f.label,
    block: f.block,
    section: f.section,
  }));
}

/* ── Automatic collection ── */

export interface Cg2692Autofill {
  values: Cg2692Values;
  sources: Cg2692Sources;
  conflicts: Record<string, string[]>;
  documents: Cg2692SourceDoc[];
  notes: string[];
  coi?: UscgCloudDocument;
  cod?: UscgCloudDocument;
  /** Every trip on the captain's log for that date, so the crew can pick one. */
  tripChoices: LogTrip[];
  /** The trip actually used. Blank when none could be identified. */
  tripKey: string;
  /** True when the crew has to say which trip the casualty happened on. */
  tripAmbiguous: boolean;
  /** Why the trip was chosen, or why it could not be. */
  tripReason: string;
  /** How the two certificates were read on this pass. */
  certificateStatus: 'read' | 'cached' | 'unread' | 'unavailable';
  /** When the certificates were last actually read off the documents. */
  certificateReadAt: string;
}

export interface Cg2692AutofillOptions {
  /**
   * 'cache' uses certificate text already read on this device and never waits on
   * the reader; 'read' reads the COI and COD now; 'refresh' re-reads them even
   * when they are cached.
   */
  certificates?: 'cache' | 'read' | 'refresh';
  /** The trip the crew picked, when the incident time could not decide it. */
  tripKey?: string;
}

function normalizeVesselKey(value: string): string {
  return (value || '').trim().toLowerCase();
}

function to24Hour(time: string, amPm: string): string {
  const raw = (time || '').trim();
  if (!raw) return '';
  const match = raw.match(/^(\d{1,2})[:.]?(\d{2})?/);
  if (!match) return '';
  let hour = parseInt(match[1], 10);
  const minute = match[2] ? parseInt(match[2], 10) : 0;
  if (Number.isNaN(hour)) return '';
  const marker = (amPm || '').toUpperCase();
  if (marker === 'PM' && hour < 12) hour += 12;
  if (marker === 'AM' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return '';
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function countNames(value: string): number {
  return (value || '')
    .split(/[,\n/]|\band\b/i)
    .map((v) => v.trim())
    .filter((v) => v.length > 1).length;
}

function logText(data: Record<string, unknown>, key: string): string {
  const value = data[key];
  if (value == null) return '';
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number') return String(value);
  return '';
}

/** Newest non-deleted document of a kind for one vessel, preferring one that is not expired. */
function pickDocument(documents: UscgCloudDocument[], vessel: string, match: RegExp): UscgCloudDocument | undefined {
  const vesselKey = normalizeVesselKey(vessel);
  const candidates = documents.filter((d) => {
    if (d.deleted) return false;
    if (normalizeVesselKey(d.vessel) !== vesselKey) return false;
    return match.test(`${d.category} ${d.title}`);
  });
  if (candidates.length === 0) return undefined;
  const sortKey = (d: UscgCloudDocument) => d.issueDate || d.uploadDate || d.uploadedAt || '';
  const today = new Date().toISOString().slice(0, 10);
  const valid = candidates.filter((d) => !d.expirationDate || d.expirationDate >= today);
  const pool = valid.length > 0 ? valid : candidates;
  return [...pool].sort((a, b) => sortKey(b).localeCompare(sortKey(a)))[0];
}

export async function findVesselCertificateDocuments(vessel: string, refresh = false): Promise<{ coi?: UscgCloudDocument; cod?: UscgCloudDocument }> {
  const documents = await loadUscgDocuments(refresh);
  return {
    coi: pickDocument(documents, vessel, /certificate of inspection|COI/i),
    cod: pickDocument(documents, vessel, /certificate of documentation|documentation|\\bCOD\\b|\\bDOC\\b/i),
  };
}

interface CrewContact {
  name: string;
  phone: string;
  email: string;
  role: string;
}

/** Contact details for one crew member, read from the crew records project. */
async function loadCrewContact(name: string): Promise<CrewContact | null> {
  const target = (name || '').trim().toLowerCase();
  if (!target) return null;
  try {
    const res = await fetch('/api/taskade/projects/tQaMWHWXQsyeWhN7/nodes');
    if (!res.ok) return null;
    const data = await res.json();
    const nodes: Array<{ fieldValues?: Record<string, string | undefined> }> = data?.payload?.nodes ?? [];
    for (const node of nodes) {
      const fields = node.fieldValues || {};
      const blob = fields['/attributes/@blob1'];
      let memberName = '';
      let phone = fields['/attributes/@phn01'] || '';
      let email = fields['/attributes/@eml01'] || '';
      let role = fields['/attributes/@role1'] || '';
      if (blob) {
        try {
          const parsed = JSON.parse(blob) as { name?: string; phone?: string; email?: string; role?: string };
          memberName = parsed.name || '';
          phone = phone || parsed.phone || '';
          email = email || parsed.email || '';
          role = role || parsed.role || '';
        } catch { /* summary fields below are enough */ }
      }
      memberName = memberName || fields['/text'] || '';
      if (memberName.trim().toLowerCase() === target) {
        return { name: memberName.trim(), phone: (phone || '').trim(), email: (email || '').trim(), role: (role || '').trim() };
      }
    }
  } catch { /* crew records unavailable - contact stays blank */ }
  return null;
}

/** Minutes since midnight for a "7:00 AM" style clock string, or null. */
function clockMinutes(value: string): number | null {
  const match = (value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return null;
  let hour = parseInt(match[1], 10);
  const minute = parseInt(match[2], 10);
  const marker = (match[3] || '').toUpperCase();
  if (marker === 'PM' && hour < 12) hour += 12;
  if (marker === 'AM' && hour === 12) hour = 0;
  return hour * 60 + minute;
}

interface LogStopObservation {
  label: string;
  start: string;
  end: string;
  destination: string;
  mooring: string;
  wind: string;
  visibility: string;
  current: string;
}

function closestLogObservation(data: Record<string, unknown>, tripKey: string, incidentTime24: string): { observation: LogStopObservation | null; ambiguous: boolean; aligned: boolean } {
  const definitions: Record<string, Array<[string, string, string, string, string, string, string]>> = {
    am: [['s1timeIn', 's1timeOut', 's1dest', 's1mooring', 's1wind', 's1vis', 's1current'], ['s2timeIn', 's2timeOut', 's2dest', 's2mooring', 's2wind', 's2vis', 's2current']],
    pm: [['pmTimeIn', 'pmTimeOut', 'pmDest', 'pmMooring', 'pmWind', 'pmVis', 'pmCurrent'], ['pm2TimeIn', 'pm2TimeOut', 'pm2Dest', 'pm2Mooring', 'pm2Wind', 'pm2Vis', 'pm2Current']],
    sunset: [['ssTimeIn', 'ssTimeOut', 'ssDest', 'ssMooring', 'ssWind', 'ssVis', 'ssCurrent']],
  };
  const observations = (definitions[tripKey] || []).map((keys, index) => {
    const [startKey, endKey, destinationKey, mooringKey, windKey, visibilityKey, currentKey] = keys;
    return {
      label: `Stop ${index + 1}`,
      start: logText(data, startKey),
      end: logText(data, endKey),
      destination: logText(data, destinationKey),
      mooring: logText(data, mooringKey),
      wind: logText(data, windKey),
      visibility: logText(data, visibilityKey),
      current: logText(data, currentKey),
    };
  }).filter((entry) => entry.wind || entry.visibility || entry.current || entry.destination || entry.mooring);
  if (observations.length === 0) return { observation: null, ambiguous: false, aligned: false };

  const target = clockMinutes(incidentTime24);
  const ranked = observations.map((observation) => {
    const start = clockMinutes(observation.start);
    const end = clockMinutes(observation.end);
    if (target == null || start == null || end == null) return { observation, distance: null as number | null };
    const distance = target < start ? start - target : target > end ? target - end : 0;
    return { observation, distance };
  });
  const timed = ranked.filter((entry): entry is { observation: LogStopObservation; distance: number } => entry.distance !== null);
  if (timed.length === 0) return { observation: observations[0], ambiguous: false, aligned: false };
  timed.sort((a, b) => a.distance - b.distance);
  if (timed.length > 1 && timed[0].distance === timed[1].distance) return { observation: null, ambiguous: true, aligned: true };
  return { observation: timed[0].observation, ambiguous: false, aligned: true };
}

export interface CaptainMatch {
  name: string;
  shiftLabel: string;
  startTime: string;
  endTime: string;
  department: string;
  /** Every captain Homebase had on that vessel that day, for the conflict note. */
  alternatives: string[];
}

/**
 * The captain assigned to this vessel at the incident's date and time, read from
 * Homebase. Never the person working today: the lookup is made for the
 * incident's own date, and when the vessel had more than one captain shift that
 * day the one whose shift covers the incident time is used.
 */
export async function findHomebaseCaptain(
  vessel: string,
  incidentDate: string,
  incidentTime24: string,
): Promise<{ match: CaptainMatch | null; error: string | null }> {
  const date = (incidentDate || '').slice(0, 10);
  if (!date) return { match: null, error: 'No incident date, so Homebase could not be checked.' };
  const result = await fetchHomebaseShifts(date, date);
  if (!result.connected) {
    return { match: null, error: result.error || 'Homebase could not be reached.' };
  }
  const vesselKey = normalizeVesselKey(vessel);
  const captains = result.shifts.filter((s) => {
    if (normalizeVesselKey(s.vessel) !== vesselKey) return false;
    return /captain|master/i.test(`${s.role} ${s.department}`);
  });
  if (captains.length === 0) {
    return { match: null, error: `Homebase has no captain shift for ${vessel} on ${date}.` };
  }
  const target = clockMinutes(incidentTime24 ? `${incidentTime24}` : '');
  const targetMinutes = target ?? (() => {
    const [h, m] = (incidentTime24 || '').split(':');
    const hour = parseInt(h || '', 10);
    const minute = parseInt(m || '', 10);
    return Number.isNaN(hour) ? null : hour * 60 + (Number.isNaN(minute) ? 0 : minute);
  })();

  let chosen = captains[0];
  if (targetMinutes != null && captains.length > 1) {
    const covering = captains.find((s) => {
      const start = clockMinutes(s.startTime);
      const end = clockMinutes(s.endTime);
      if (start == null || end == null) return false;
      return end >= start ? targetMinutes >= start && targetMinutes <= end : targetMinutes >= start || targetMinutes <= end;
    });
    if (covering) chosen = covering;
  }
  return {
    match: {
      name: chosen.employeeName,
      shiftLabel: `${chosen.role}${chosen.department ? ` - ${chosen.department}` : ''}`,
      startTime: chosen.startTime,
      endTime: chosen.endTime,
      department: chosen.department,
      alternatives: captains.filter((s) => s.employeeName !== chosen.employeeName).map((s) => `${s.employeeName} (${s.role} ${s.startTime}-${s.endTime})`),
    },
    error: null,
  };
}

/**
 * Reads every available source for this incident and returns the values that
 * can be filled in, each tagged with the source it came from. Anything that
 * cannot be read is simply absent - never guessed, never NA/UNK/NONE.
 */
export async function collectCg2692Autofill(
  folderRecords: IncidentReport[],
  options: Cg2692AutofillOptions = {},
): Promise<Cg2692Autofill> {
  const values: Cg2692Values = {};
  const sources: Cg2692Sources = {};
  const conflicts: Record<string, string[]> = {};
  const documents: Cg2692SourceDoc[] = [];
  const notes: string[] = [];
  const certificateMode = options.certificates ?? 'read';
  let tripChoices: LogTrip[] = [];
  let tripKey = '';
  let tripAmbiguous = false;
  let tripReason = '';
  let certificateStatus: Cg2692Autofill['certificateStatus'] = 'unread';
  let certificateReadAt = '';

  const set = (key: string, value: string, source: Cg2692Source) => {
    const clean = (value || '').trim();
    if (!clean) return;
    if ((values[key] || '').trim()) return;
    values[key] = clean;
    sources[key] = source;
  };
  const append = (key: string, value: string, source: Cg2692Source) => {
    const clean = (value || '').trim();
    if (!clean) return;
    const current = (values[key] || '').trim();
    if (current.split('\n').includes(clean)) return;
    values[key] = current ? `${current}\n${clean}` : clean;
    if (!sources[key]) sources[key] = source;
  };

  const reports = folderRecords.filter((r) => !isWitnessStatement(r) && !isCg2692(r));
  const witnesses = folderRecords.filter(isWitnessStatement);
  const primary = reports[0];
  if (!primary) {
    notes.push('No incident report was found in this folder, so nothing could be filled in automatically.');
    return {
      values, sources, conflicts, documents, notes,
      tripChoices, tripKey, tripAmbiguous, tripReason, certificateStatus, certificateReadAt,
    };
  }

  /* ── 1. The incident report(s) in this folder ── */
  const vessel = primary.vessel || primary.boatName;
  const incidentDate = (primary.incidentDate || '').slice(0, 10);
  const incidentTime24 = to24Hour(primary.incidentTime, primary.amPm);

  set('vesselName', vessel, 'incident');
  set('casualtyDate', incidentDate, 'incident');
  set('casualtyTime', incidentTime24, 'incident');
  set('casualtyLocation', primary.vesselLocation, 'incident');
  set('casualtyDescription', primary.incidentDescription, 'incident');
  set('casualtyTimeZone', 'HST (Hawaii Standard Time)', 'computed');

  const injuredLines = reports
    .filter((r) => (r.injuredName || '').trim())
    .map((r) => {
      const role = r.injuredStatus === 'Other' ? r.injuredStatusOther : r.injuredStatus;
      const details = [
        r.injuredConditions ? `Known conditions: ${r.injuredConditions.trim()}` : '',
        r.injuredHealth ? `Overall health: ${r.injuredHealth.trim()}` : '',
        r.injuredHeight ? `Height: ${r.injuredHeight.trim()}` : '',
        r.injuredWeight ? `Weight: ${r.injuredWeight.trim()}` : '',
        r.injuredBuild ? `Build: ${r.injuredBuild.trim()}` : '',
        r.injuredAddress ? `Address: ${r.injuredAddress.trim()}` : '',
      ].filter(Boolean).join('; ');
      return [r.injuredName.trim(), role ? role : '', details].filter(Boolean).join(' - ');
    });
  if (injuredLines.length > 0) {
    set('personsInvolvedDetail', injuredLines.join('\n'), 'incident');
    set('personsInjured', String(injuredLines.length), 'incident');
  }

  const treatment: string[] = [];
  if (primary.cprPerformed) treatment.push('CPR performed');
  if (primary.aedUsed) treatment.push('AED used');
  if (primary.oxygenAdministered) treatment.push('Oxygen administered');
  if (primary.bandageFirstAid) treatment.push('Bandage / first aid given');
  if ((primary.otherAction || '').trim()) treatment.push(primary.otherAction.trim());
  if (treatment.length > 0) set('medicalTreatment', treatment.join('\n'), 'incident');

  const response: string[] = [];
  if ((primary.uscgActions || '').trim()) response.push(primary.uscgActions.trim());
  const assisting = (primary.assistingPersons || [])
    .filter((p) => (p.firstName || p.lastName || '').trim())
    .map((p) => `Assisted by ${[p.firstName, p.lastName].filter(Boolean).join(' ')} (${p.type})`);
  response.push(...assisting);
  if (primary.usedFlotationDevice === true) {
    const kind = primary.flotationDeviceType === 'Other' ? primary.flotationDeviceOther : primary.flotationDeviceType;
    response.push(`Flotation device in use${kind ? `: ${kind}` : ''}`);
  }
  if (response.length > 0) set('emergencyResponse', response.join('\n'), 'incident');

  const comments: string[] = [];
  const witnessNames = [
    ...(primary.witnesses || [])
      .filter((w) => (w.firstName || w.lastName || '').trim())
      .map((w) => `${[w.firstName, w.lastName].filter(Boolean).join(' ')} (${w.type})`),
    ...witnesses.map((w) => `${(w.personName || w.reporterName || 'Witness').trim()}${w.personRole ? ` (${w.personRole})` : ''}`),
  ];
  if (witnessNames.length > 0) comments.push(`Witnesses: ${witnessNames.join('; ')}`);
  const statementLines = [
    ...reports
      .filter((report) => report.statementsMade === true && (report.statementsText || '').trim())
      .map((report) => `${(report.personName || report.reporterName || report.injuredName || 'Incident participant').trim()} statement: ${report.statementsText.trim()}`),
    ...witnesses
      .filter((report) => (report.statementsText || '').trim())
      .map((report) => `${(report.personName || report.reporterName || 'Witness').trim()} statement${report.statementDate ? ` (${report.statementDate}${report.statementTime ? ` ${report.statementTime}` : ''})` : ''}: ${report.statementsText.trim()}`),
    ...(primary.witnesses || [])
      .filter((witness) => (witness.statement || '').trim())
      .map((witness) => `${[witness.firstName, witness.lastName].filter(Boolean).join(' ')} statement: ${witness.statement.trim()}`),
  ];
  comments.push(...statementLines);
  if (primary.medicalTreatmentBeyondFirstAid) comments.push(`Professional medical treatment beyond first aid: ${primary.medicalTreatmentBeyondFirstAid}`);
  if (primary.routineDutiesUnfit) comments.push(`Routine duties status: ${primary.routineDutiesUnfit}`);
  if (comments.length > 0) set('additionalComments', comments.join('\n'), 'incident');

  const attachmentLines = [
    `${reports.length} Kahikolu LTD incident report${reports.length !== 1 ? 's' : ''} in this incident folder`,
    ...(witnesses.length > 0 ? [`${witnesses.length} witness statement${witnesses.length !== 1 ? 's' : ''}`] : []),
    ...((primary.alcoholTestStripPhotoName || '').trim() ? [`Alcohol test strip photo: ${primary.alcoholTestStripPhotoName}`] : []),
  ];
  set('attachments', attachmentLines.join('\n'), 'incident');

  set('reporterCompany', 'Kahikolu LTD', 'computed');

  documents.push({
    kind: 'Incident Report',
    name: primary.folderTitle || `${vessel} incident report`,
    date: incidentDate,
    detail: `${reports.length} report${reports.length !== 1 ? 's' : ''}${witnesses.length > 0 ? `, ${witnesses.length} witness statement${witnesses.length !== 1 ? 's' : ''}` : ''}`,
  });

  /* ── 2. Homebase: the captain assigned to this vessel at that date and time ── */
  let captainName = '';
  try {
    const { match, error } = await findHomebaseCaptain(vessel, incidentDate, incidentTime24);
    if (match) {
      captainName = match.name;
      set('masterName', match.name, 'homebase');
      documents.push({
        kind: 'Homebase',
        name: `${match.name} - ${match.shiftLabel}`,
        date: incidentDate,
        detail: `Shift ${match.startTime} - ${match.endTime}`,
      });
      if (match.alternatives.length > 0) {
        conflicts.masterName = [
          `Homebase: ${match.name} (shift covering ${incidentTime24 || 'the incident time'})`,
          ...match.alternatives.map((a) => `Homebase also had: ${a}`),
        ];
      }
      const contact = await loadCrewContact(match.name);
      if (contact) {
        set('masterPhone', contact.phone, 'crew');
        if (contact.phone || contact.email) {
          documents.push({
            kind: 'Crew Records',
            name: `${contact.name} contact details`,
            date: '',
            detail: [contact.phone, contact.email].filter(Boolean).join(' · '),
          });
        }
      }
    } else if (error) {
      notes.push(error);
    }
  } catch (e) {
    notes.push(e instanceof Error ? `Homebase lookup failed: ${e.message}` : 'Homebase lookup failed.');
  }

  /* ── 3. USCG Compliance library: newest valid COI and COD for this vessel ── */
  let coi: UscgCloudDocument | undefined;
  let cod: UscgCloudDocument | undefined;
  try {
    const docs = await loadUscgDocuments();
    coi = pickDocument(docs, vessel, /certificate of inspection|\bCOI\b/i);
    cod = pickDocument(docs, vessel, /certificate of documentation|documentation|\bCOD\b|\bDOC\b/i);
    if (coi) {
      documents.push({ kind: 'COI', name: coi.title, date: coi.issueDate || coi.uploadDate, url: coi.fileUrl, detail: coi.expirationDate ? `Expires ${coi.expirationDate}` : '' });
    } else {
      notes.push(`No Certificate of Inspection is stored for ${vessel} in the USCG Compliance library.`);
    }
    if (cod) {
      documents.push({ kind: 'COD', name: cod.title, date: cod.issueDate || cod.uploadDate, url: cod.fileUrl, detail: cod.expirationDate ? `Expires ${cod.expirationDate}` : '' });
    } else {
      notes.push(`No Certificate of Documentation is stored for ${vessel} in the USCG Compliance library.`);
    }
  } catch {
    notes.push('The USCG Compliance library could not be read, so COI and COD details were not filled in.');
  }

  /* ── 3b. The COI and COD are read, page by page, and Blocks 1-8 plus the owner
     and operator are filled in from what is printed on them. The files are only
     opened for reading: nothing is renamed, replaced or re-uploaded. ── */
  {
    const readOne = async (kind: CertificateKind, doc: UscgCloudDocument | undefined) => {
      if (!doc) return null;
      const result = await readCertificate(kind, { fileUrl: doc.fileUrl, vessel }, {
        force: certificateMode === 'refresh',
        cacheOnly: certificateMode === 'cache',
      });
      if (result.error) notes.push(result.error);
      return result;
    };

    const [coiRead, codRead] = await Promise.all([readOne('COI', coi), readOne('COD', cod)]);

    const coiFacts = coiRead?.facts ?? null;
    const codFacts = codRead?.facts ?? null;
    for (const item of certificateValues(coiFacts, codFacts)) {
      set(item.key, item.value, item.source);
    }

    const stamps = [coiRead?.readAt || '', codRead?.readAt || ''].filter(Boolean).sort();
    certificateReadAt = stamps.length > 0 ? stamps[stamps.length - 1] : '';
    if (coiFacts || codFacts) {
      const live = (coiRead && !coiRead.fromCache && coiRead.facts) || (codRead && !codRead.fromCache && codRead.facts);
      certificateStatus = live ? 'read' : 'cached';
    } else if (certificateMode === 'cache') {
      certificateStatus = 'unread';
    } else if (coi || cod) {
      certificateStatus = 'unavailable';
    }

    const noteFacts = (kind: CertificateKind, doc: UscgCloudDocument | undefined, facts: CertificateFacts | null) => {
      if (!doc) return;
      const index = documents.findIndex((d) => d.kind === kind && d.name === doc.title);
      if (index < 0) return;
      const summary = certificateSummary(facts);
      const readNote = facts
        ? summary || 'Read, but no vessel particulars were printed on it'
        : certificateMode === 'cache' ? 'Not read yet' : 'Could not be read';
      documents[index] = {
        ...documents[index],
        detail: [documents[index].detail || '', readNote].filter(Boolean).join(' · '),
      };
    };
    noteFacts('COI', coi, coiFacts);
    noteFacts('COD', cod, codFacts);
  }

  /* ── 4. The captain's daily log for this vessel and date ── */
  try {
    const boatLabel = (primary.boatName || vessel).charAt(0).toUpperCase() + (primary.boatName || vessel).slice(1).toLowerCase();
    const log = incidentDate ? await loadLog(boatLabel, incidentDate) : null;
    if (log && log.data) {
      const d = log.data as Record<string, unknown>;
      const logWeatherRaw = logText(d, 'weather');
      const logWeather = logWeatherRaw ? `Day-level log: ${logWeatherRaw}` : '';
      const logSea = logText(d, 'seaState');

      /* Which trip the casualty happened on decides whose name goes in Block 15.
         When the incident time does not land inside exactly one trip, no captain
         is filled in and the crew is asked to pick the trip. */
      tripChoices = logTrips(d);
      const match = matchTrip(tripChoices, incidentTime24, options.tripKey);
      tripAmbiguous = match.ambiguous;
      tripReason = match.reason;
      tripKey = match.trip ? match.trip.key : '';
      const trip = match.trip;

      const stopMatch = closestLogObservation(d, trip?.key || '', incidentTime24);
      const stop = stopMatch.observation;
      if (stopMatch.ambiguous) notes.push('Two Captain’s Log stop observations are equally close to the incident time. Stop-specific conditions were left blank for review.');
      else if (stop && !stopMatch.aligned && incidentTime24) notes.push('Captain’s Log stop conditions were available, but the stop times could not be aligned to the incident time. The first recorded stop is labeled in the field.');
      const stopLabel = stop ? `${stop.destination || stop.label}${stop.start ? `, recorded ${stop.start}` : ''}` : '';
      const dayWind = logText(d, 'wind');
      const dayVisibility = logText(d, 'visibility');
      const logWind = stop?.wind ? `${stop.wind}${stopLabel ? ` (${stopLabel})` : ''}` : dayWind ? `Day-level log: ${dayWind}` : '';
      const logVis = stop?.visibility ? `${stop.visibility}${stopLabel ? ` (${stopLabel})` : ''}` : dayVisibility ? `Day-level log: ${dayVisibility}` : '';
      const observedSea = [
        logSea ? `Day-level log: ${logSea}` : '',
        stop?.current ? `Current${stopLabel ? ` at ${stopLabel}` : ''}: ${stop.current}` : '',
        stop?.mooring ? `Mooring${stopLabel ? ` at ${stopLabel}` : ''}: ${stop.mooring}` : '',
      ].filter(Boolean).join('; ');
      const logCaptain = trip?.captain || '';
      const logPax = trip?.pax || '';
      const logCrew = trip?.crew || '';
      const logDest = trip?.destination || '';

      set('weather', logWeather, 'log');
      set('wind', logWind, 'log');
      set('seaConditions', observedSea, 'log');
      set('visibility', logVis, 'log');

      if (trip) {
        const tripWindow = [trip.depart, trip.ret].filter(Boolean).join(' - ');
        const tripLabel = [trip.label, tripWindow, logDest].filter(Boolean).join(' · ');
        set('tripOperation', tripLabel, 'log');
        set('passengersAboard', logPax.replace(/[^0-9]/g, ''), 'log');

        const mates = [trip.firstMate, trip.secondMate].filter((v) => (v || '').trim()).length;
        const crewCount = countNames(logCrew) + mates + (logCaptain ? 1 : 0);
        if (crewCount > 0) set('crewAboard', String(crewCount), 'log');
        const paxNumber = parseInt(logPax.replace(/[^0-9]/g, ''), 10);
        if (!Number.isNaN(paxNumber) && crewCount > 0) set('totalAboard', String(paxNumber + crewCount), 'computed');

        if (!(values.casualtyLocation || '').trim() && logDest) set('casualtyLocation', logDest, 'log');

        if (logCaptain) {
          if (!(values.masterName || '').trim()) {
            set('masterName', logCaptain, 'log');
          } else if (captainName && logCaptain.trim().toLowerCase() !== captainName.trim().toLowerCase()) {
            conflicts.masterName = [
              ...(conflicts.masterName || [`Homebase: ${captainName}`]),
              `Captain's Log (${trip.label}): ${logCaptain}`,
            ];
          }
        }
      } else if (tripAmbiguous) {
        notes.push(tripReason);
      }

      /* The crew's own weather note on the incident report is kept as a conflict
         rather than silently replaced, so the captain can pick the right one. */
      const reportWeather = (primary.weatherConditions || '').trim();
      if (reportWeather && logWeatherRaw && reportWeather.toLowerCase() !== logWeatherRaw.toLowerCase()) {
        conflicts.weather = [`Captain's Log: ${logWeather}`, `Incident Report: ${reportWeather}`];
      } else if (reportWeather && !logWeather) {
        set('weather', reportWeather, 'incident');
      }

      [
        ['notes', 'Captain’s Log notes'],
        ['opsNotes', 'Captain’s Log operating notes'],
        ['incidents', 'Captain’s Log incident notes'],
      ].forEach(([key, label]) => {
        const value = logText(d, key);
        if (value) append('additionalComments', `${label}: ${value}`, 'log');
      });

      documents.push({
        kind: "Captain's Log",
        name: `${boatLabel} Captain's Log`,
        date: incidentDate,
        detail: trip
          ? `${trip.label} · ${tripDescription(trip)}`
          : `${tripChoices.length} trip${tripChoices.length !== 1 ? 's' : ''} on this log · trip not identified yet`,
      });
    } else {
      notes.push(`No captain's log was found for ${vessel} on ${incidentDate || 'the incident date'}.`);
      const reportWeather = (primary.weatherConditions || '').trim();
      if (reportWeather) set('weather', reportWeather, 'incident');
    }
  } catch {
    notes.push("The captain's log could not be read, so weather and persons-aboard were not filled in.");
    const reportWeather = (primary.weatherConditions || '').trim();
    if (reportWeather) set('weather', reportWeather, 'incident');
  }

  if ((values.additionalComments || '').includes('Captain’s Log')) sources.additionalComments = 'computed';

  /* ── 5. Read-only Manifest Check-In: match the exact vessel, date and trip ── */
  try {
    const manifestResult = await findIncidentManifest(vessel, incidentDate, incidentTime24, tripKey);
    if (manifestResult.note) notes.push(manifestResult.note);
    const manifest = manifestResult.match;
    if (manifest) {
      const checkIn = manifest.checkIn;
      const tripLabel = manifest.charterName || TRIP_LABELS[checkIn.tripKey];
      const statusLabel = checkIn.status === 'completed' ? 'Completed' : 'In progress';
      const detail = [
        tripLabel,
        statusLabel,
        `${manifest.boardedPassengers} confirmed passengers aboard across ${manifest.boardedParties.length} boarded parties`,
        checkIn.crewCount > 0 ? `${checkIn.crewCount} crew recorded` : '',
        manifest.sourceFileName ? `Source: ${manifest.sourceFileName}` : '',
        manifest.warning,
      ].filter(Boolean).join(' · ');
      documents.push({
        kind: 'Manifest Check-In',
        name: `${vessel} · Matched Manifest Check-In`,
        date: normalizeTripDateForHawaii(checkIn.tripDate),
        detail,
      });
      if (manifest.warning) notes.push(manifest.warning);
      if (!tripKey || checkIn.tripKey === 'charter') {
        const operation = checkIn.tripKey === 'charter' ? `Private Charter · ${tripLabel}` : tripLabel;
        if (!(values.tripOperation || '').trim() || ['log', 'computed', 'manifest'].includes(sources.tripOperation || '')) {
          values.tripOperation = operation;
          sources.tripOperation = 'computed';
        }
      }
      if (checkIn.tripKey === 'charter' && tripKey) {
        const logTripLabel = tripChoices.find((choice) => choice.key === tripKey)?.label || tripKey;
        notes.push(`Captain’s Log indicates ${logTripLabel}, while the matched Manifest Check-In is for a Private Charter. Review the trip match.`);
      }

      const replaceDerived = (key: string, value: string) => {
        const clean = (value || '').trim();
        if (!clean) return;
        const current = (values[key] || '').trim();
        if (current && !['log', 'computed', 'manifest'].includes(sources[key] || '')) return;
        values[key] = clean;
        sources[key] = 'computed';
      };
      const logPassengers = (values.passengersAboard || '').trim();
      if (manifest.boardedPassengers > 0) {
        if (logPassengers && Number(logPassengers) !== manifest.boardedPassengers) {
          notes.push(`Captain's Log PAX (${logPassengers}) differs from the ${manifest.boardedPassengers} passengers with confirmed boarding in Manifest Check-In. The confirmed boarding count is used.`);
        }
        replaceDerived('passengersAboard', String(manifest.boardedPassengers));
      } else if (['log', 'computed', 'manifest'].includes(sources.passengersAboard || '')) {
        delete values.passengersAboard;
        delete sources.passengersAboard;
        notes.push('The matched manifest has no saved party boarding confirmations, so the Captain’s Log passenger estimate was not used as an aboard count.');
      }

      if (checkIn.crewCount > 0) {
        const logCrew = (values.crewAboard || '').trim();
        if (logCrew && Number(logCrew) !== checkIn.crewCount) {
          notes.push(`Captain's Log crew count (${logCrew}) differs from the ${checkIn.crewCount} crew recorded in Manifest Check-In. The saved manifest crew count is used.`);
        }
        replaceDerived('crewAboard', String(checkIn.crewCount));
      }
      const passengers = Number(values.passengersAboard || 0);
      const crew = Number(values.crewAboard || 0);
      if (passengers + crew > 0 && (sources.passengersAboard === 'computed' || sources.crewAboard === 'computed')) {
        values.totalAboard = String(passengers + crew);
        sources.totalAboard = 'computed';
      } else if (sources.totalAboard === 'computed') {
        delete values.totalAboard;
        delete sources.totalAboard;
      }

      const capacity = checkIn.boatId === 'malolo' ? MALOLO_MAX_PASSENGERS : checkIn.boatId === 'calypso' ? CALYPSO_MAX_PASSENGERS : null;
      if (capacity != null && manifest.boardedPassengers > capacity) {
        notes.push(`${manifest.boardedPassengers} passengers are confirmed aboard, above the ${checkIn.boatId === 'malolo' ? 'Malolo' : 'Calypso'} reference capacity of ${capacity}. The count is shown without adjustment; review the source records.`);
      }
      if (manifest.sourceFileName) {
        append('attachments', `Saved Manifest Check-In: ${manifest.sourceFileName}`, 'computed');
        sources.attachments = 'computed';
      }

      const normalizePerson = (value: string) => (value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
      const detailLines = (values.personsInvolvedDetail || '').split('\n').filter(Boolean);
      let personDetailsChanged = false;
      for (const report of reports) {
        const injuredName = (report.injuredName || '').trim();
        if (!injuredName || report.injuredStatus === 'Employee') continue;
        const nameKey = normalizePerson(injuredName);
        const party = manifest.boardedParties.find((candidate) =>
          normalizePerson(candidate.partyName) === nameKey
          || candidate.passengerNames.some((passenger) => normalizePerson(passenger.fullName) === nameKey),
        );
        if (!party) continue;
        const matchedPassenger = party.passengerNames.find((passenger) => normalizePerson(passenger.fullName) === nameKey);
        const boardingAt = manifest.boardingTimes[party.partyName] || '';
        const boarding = boardingAt ? formatHawaiiTime(boardingAt) : '';
        const note = `Manifest match: ${matchedPassenger?.fullName || party.partyName}, party ${party.partyNumber || 'unassigned'} (${party.passengerCount} passengers)${boarding ? `, boarded ${boarding}` : ''}.`;
        const lineIndex = detailLines.findIndex((line) => normalizePerson(line.split(' - ')[0]) === nameKey);
        if (lineIndex >= 0) detailLines[lineIndex] = `${detailLines[lineIndex]}; ${note}`;
        else detailLines.push(`${injuredName} - ${note}`);
        personDetailsChanged = true;
      }
      if (personDetailsChanged) {
        values.personsInvolvedDetail = detailLines.join('\n');
        sources.personsInvolvedDetail = 'computed';
      }
    } else {
      documents.push({
        kind: 'Manifest Check-In',
        name: `${vessel} · Matched Manifest Check-In`,
        date: incidentDate,
        detail: manifestResult.note || 'No matching saved Manifest Check-In was available.',
      });
    }
  } catch {
    notes.push('Manifest Check-In could not be read. Existing incident and Captain’s Log values were left untouched.');
  }

  /* ── Block 26 defaults to the captain on duty, and stays editable ── */
  if (captainName) {
    set('reporterName', captainName, 'homebase');
    set('reporterSignature', captainName, 'homebase');
    const contact = await loadCrewContact(captainName);
    if (contact) {
      set('reporterPhone', contact.phone, 'crew');
      set('reporterEmail', contact.email, 'crew');
      set('reporterTitle', /captain|master/i.test(contact.role) ? contact.role : 'Captain', 'crew');
    } else {
      set('reporterTitle', 'Captain', 'computed');
    }
  }
  set('reporterDate', new Date().toISOString().slice(0, 10), 'computed');

  return {
    values, sources, conflicts, documents, notes, coi, cod,
    tripChoices, tripKey, tripAmbiguous, tripReason, certificateStatus, certificateReadAt,
  };
}

/** People this report can be filed by, so Block 26 can be switched without typing. */
export interface Cg2692ReporterOption {
  name: string;
  role: string;
  source: Cg2692Source;
}

export function cg2692ReporterOptions(folderRecords: IncidentReport[], captainName: string): Cg2692ReporterOption[] {
  const options: Cg2692ReporterOption[] = [];
  const seen = new Set<string>();
  const push = (name: string, role: string, source: Cg2692Source) => {
    const clean = (name || '').trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    options.push({ name: clean, role: role || '', source });
  };
  push(captainName, 'Captain', 'homebase');
  for (const record of folderRecords) {
    if (isCg2692(record)) continue;
    push(record.reporterName || record.personName, record.personRole || (isWitnessStatement(record) ? 'Witness' : 'Reporter'), 'incident');
  }
  return options;
}
