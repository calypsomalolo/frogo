import { findVesselCertificateDocuments } from '@/lib/cg2692Data';
import { certificateValues, readCertificate, type CertificateFacts } from '@/lib/certificateRead';
import type { UscgCloudDocument } from '@/lib/uscgLibraryCloud';
import { emptyReport, isWitnessStatement, isCg2692, saveReport, type IncidentReport } from '@/lib/incidentReportDB';
import { uploadFile, type UploadedFile } from '@/lib/genesis-data/upload';

export const CG2692B_SOURCE_URL = 'https://files.taskade.com/space-files/c51fbdf0-b7a0-488e-90f0-74d6ca0a2aa6/original/CG_2692B.PDF';
export const CG2692B_SOURCE_LABEL = 'CG-2692B (05/25) official USCG form';

export type Cg2692bYesNoRefused = '' | 'Yes' | 'No' | 'Refused';
export type Cg2692bYesNo = '' | 'Yes' | 'No';
export type Cg2692bSpecimen = '' | 'Saliva' | 'Blood' | 'Breath';

export interface Cg2692bPerson {
  id: string;
  name: string;
  uscgCredentialed: Cg2692bYesNo;
  drugUrineWithin32Hours: Cg2692bYesNoRefused;
  alcoholWithin2Hours: Cg2692bYesNoRefused;
  alcoholSpecimen: Cg2692bSpecimen;
  alcoholResult: string;
  drugSpecimenAt?: string;
  alcoholSpecimenAt?: string;
}

export interface Cg2692bLab {
  name: string;
  address: string;
  telephone: string;
  email: string;
}

export interface Cg2692bAttachment extends UploadedFile {
  uploadedAt: string;
  uploadedBy: string;
}

export interface Cg2692bValues {
  vesselName: string;
  officialNumber: string;
  occurrenceDateTime: string;
  reasons: string[];
  explanation: string;
  drugLab: Cg2692bLab;
  alcoholLab: Cg2692bLab;
  reporterName: string;
  signature: string;
  reportDate: string;
  reporterTitle: string;
  reporterAddress: string;
  reporterTelephone: string;
  reporterEmail: string;
}

export interface Cg2692bFinalVersion {
  version: number;
  finalizedAt: string;
  finalizedBy: string;
  fileName: string;
  values: Cg2692bValues;
  people: Cg2692bPerson[];
  attachments: Cg2692bAttachment[];
}

export interface Cg2692bPayload {
  schema: 1;
  form: 'CG-2692B';
  folderId: string;
  primaryReportId: string;
  values: Cg2692bValues;
  people: Cg2692bPerson[];
  attachments: Cg2692bAttachment[];
  locked: boolean;
  finalVersions: Cg2692bFinalVersion[];
  updatedAt: string;
  updatedBy: string;
  complianceCheckedAt: string;
  sources?: Record<string, string>;
  conflicts?: Record<string, string[]>;
}

export const CG2692B_REASONS = [
  'One or more deaths',
  'An injury to a crewmember, passenger, or other person that requires professional medical treatment beyond first aid, and, in the case of a person employed on board a vessel in commercial service, which renders the individual unfit to perform routine vessel duties',
  'Damage to property in excess of $200,000',
  'Actual or constructive total loss of any vessel subject to inspection under 46 USC 3301',
  'Actual or constructive total loss of any self-propelled vessel, not subject to inspection under 46 USC 3301, of 100 gross tons or more',
  'A discharge of oil of 10,000 gallons or more into the navigable waters of the United States, as defined in 33 USC 1321',
  'A discharge of a reportable quantity of a hazardous substance into the navigable waters of the United States',
  'A release of a reportable quantity of a hazardous substance into the environment United States',
] as const;

export const EMPTY_LAB = (): Cg2692bLab => ({ name: '', address: '', telephone: '', email: '' });
export const EMPTY_PERSON = (): Cg2692bPerson => ({ id: crypto.randomUUID(), name: '', uscgCredentialed: '', drugUrineWithin32Hours: '', alcoholWithin2Hours: '', alcoholSpecimen: '', alcoholResult: '', drugSpecimenAt: '', alcoholSpecimenAt: '' });

export function emptyCg2692bPayload(folderId: string, primaryReportId: string): Cg2692bPayload {
  return {
    schema: 1, form: 'CG-2692B', folderId, primaryReportId,
    values: { vesselName: '', officialNumber: '', occurrenceDateTime: '', reasons: [], explanation: '', drugLab: EMPTY_LAB(), alcoholLab: EMPTY_LAB(), reporterName: '', signature: '', reportDate: '', reporterTitle: '', reporterAddress: '', reporterTelephone: '', reporterEmail: '' },
    people: [EMPTY_PERSON()], attachments: [], locked: false, finalVersions: [], updatedAt: new Date().toISOString(), updatedBy: '', complianceCheckedAt: '',
  };
}

export function isCg2692b(report: Pick<IncidentReport, 'recordKind'>): boolean { return report.recordKind === 'cg2692b'; }
export function findCg2692bRecords(records: IncidentReport[]): IncidentReport[] { return records.filter(isCg2692b).sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')); }
export function readCg2692bPayload(record: IncidentReport): Cg2692bPayload | null {
  const raw = record.cg2692b;
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Partial<Cg2692bPayload>;
  if (!p.values || !p.people) return null;
  return { ...emptyCg2692bPayload(p.folderId || record.parentIncidentId || '', p.primaryReportId || ''), ...p, values: { ...emptyCg2692bPayload('', '').values, ...(p.values as Cg2692bValues) }, people: (p.people || []).map((person) => ({ ...EMPTY_PERSON(), ...person, id: person.id || crypto.randomUUID() })), attachments: (p.attachments || []) as Cg2692bAttachment[], finalVersions: (p.finalVersions || []) as Cg2692bFinalVersion[], sources: p.sources || {}, conflicts: p.conflicts || {} };
}

export function buildCg2692bCarrier(folderId: string, primary: IncidentReport, id = crypto.randomUUID()): IncidentReport {
  const base = emptyReport(primary.boatName, id);
  return { ...base, recordKind: 'cg2692b', parentIncidentId: folderId, folderTitle: primary.folderTitle, incidentNumber: primary.incidentNumber ?? 1, vessel: primary.vessel || primary.boatName, incidentDate: primary.incidentDate, injuredName: primary.injuredName, personName: primary.personName || primary.reporterName, personRole: 'CG-2692B', reporterName: primary.reporterName, title: `CG-2692B - ${primary.vessel || primary.boatName} - ${primary.incidentDate}`, createdAt: new Date().toISOString() };
}

export async function collectCg2692bAutofill(folderRecords: IncidentReport[], folderId: string, primaryReportId: string, options: { refresh?: boolean } = {}): Promise<{ payload: Cg2692bPayload; notes: string[] }> {
  const reports = folderRecords.filter((r) => !isWitnessStatement(r) && !isCg2692(r) && !isCg2692b(r));
  const primary = reports.find((r) => r.id === primaryReportId) || reports[0];
  const payload = emptyCg2692bPayload(folderId, primaryReportId);
  const notes: string[] = [];
  if (!primary) return { payload, notes: ['No incident report was found in this folder.'] };
  const vessel = primary.vessel || primary.boatName;
  let coiFacts: CertificateFacts | null = null;
  let codFacts: CertificateFacts | null = null;
  let complianceCheckedAt = '';
  try {
    const { coi, cod } = await findVesselCertificateDocuments(vessel, options.refresh === true);
    complianceCheckedAt = new Date().toISOString();
    const readOne = async (kind: 'COI' | 'COD', doc: UscgCloudDocument | undefined) => {
      if (!doc) return null;
      const result = await readCertificate(kind, { fileUrl: doc.fileUrl, vessel }, { force: options.refresh === true });
      if (result.error) notes.push(result.error);
      return result.facts;
    };
    [coiFacts, codFacts] = await Promise.all([readOne('COI', coi), readOne('COD', cod)]);
    if (!coi && !cod) notes.push(`No matching COI or COD was found for ${vessel} in the USCG Compliance Library.`);
  } catch {
    notes.push('USCG Compliance records could not be read. No vessel number was guessed.');
  }

  const sources: Record<string, string> = {};
  const certificate = certificateValues(coiFacts, codFacts);
  const certificateValue = (key: string) => certificate.find((entry) => entry.key === key);
  const certName = certificateValue('vesselName');
  const official = certificateValue('officialNumber');
  const imo = codFacts?.imoNumber || coiFacts?.imoNumber || '';
  const occurrenceTime = primary.incidentTime ? `${primary.incidentTime}${primary.amPm ? ` ${primary.amPm}` : ''}` : '';
  const values: Cg2692bValues = {
    ...payload.values,
    vesselName: certName?.value || vessel,
    officialNumber: official?.value || imo,
    occurrenceDateTime: [primary.incidentDate, occurrenceTime].filter(Boolean).join(' '),
    reporterName: primary.reporterName || primary.personName || '',
    reporterAddress: primary.reporterAddress || '',
    reporterTelephone: primary.reporterTelephone || '',
  };
  if (certName) sources.vesselName = certName.source.toUpperCase(); else sources.vesselName = 'Incident Report';
  if (official) sources.officialNumber = official.source.toUpperCase(); else if (imo) sources.officialNumber = 'COI/COD';
  if (values.occurrenceDateTime) sources.occurrenceDateTime = 'Incident Report';
  if (values.reporterName) sources.reporterName = 'Incident Report';
  if (values.reporterAddress) sources.reporterAddress = 'Incident Report';
  if (values.reporterTelephone) sources.reporterTelephone = 'Incident Report';

  const verified = reports.map((report) => report.chemicalTestingEvidence).filter((evidence): evidence is NonNullable<IncidentReport['chemicalTestingEvidence']> => Boolean(evidence?.verified && evidence.verifiedBy.trim() && evidence.sourceDescription.trim()));
  const verifiedPeople = verified.flatMap((evidence) => evidence?.people.filter((person) => person.directlyInvolved && person.name.trim()).map((person) => ({ person, evidence })) || []);
  if (verifiedPeople.length) {
    payload.people = verifiedPeople.map(({ person }) => ({
      id: person.id || crypto.randomUUID(), name: person.name, uscgCredentialed: person.uscgCredentialed,
      drugUrineWithin32Hours: person.drugUrineWithin32Hours, alcoholWithin2Hours: person.alcoholWithin2Hours,
      alcoholSpecimen: person.alcoholSpecimen, alcoholResult: person.alcoholResult,
      drugSpecimenAt: person.drugSpecimenAt, alcoholSpecimenAt: person.alcoholSpecimenAt,
    }));
    sources.people = 'Verified incident testing record';
  } else {
    notes.push('No verified structured testing records were found. The test-strip photo and checklist are not used as test results.');
  }
  const primaryEvidence = verified.find((evidence) => evidence && evidence.people.some((person) => person.directlyInvolved && person.name.trim()));
  if (primaryEvidence) {
    values.explanation = primaryEvidence.explanation || '';
    values.drugLab = { ...EMPTY_LAB(), ...primaryEvidence.drugLab };
    values.alcoholLab = { ...EMPTY_LAB(), ...primaryEvidence.alcoholLab };
    if (values.explanation) sources.explanation = 'Verified incident testing record';
    if (values.drugLab.name || values.drugLab.address || values.drugLab.telephone || values.drugLab.email) sources.drugLab = 'Verified incident testing record';
    if (values.alcoholLab.name || values.alcoholLab.address || values.alcoholLab.telephone || values.alcoholLab.email) sources.alcoholLab = 'Verified incident testing record';
  }
  payload.values = values;
  payload.sources = sources;
  payload.conflicts = {};
  payload.complianceCheckedAt = complianceCheckedAt;
  return { payload, notes };
}

export function mergeCg2692bAutofill(current: Cg2692bPayload, incoming: Cg2692bPayload): Cg2692bPayload {
  if (current.locked) return current;
  const values = { ...current.values };
  const sources = { ...(current.sources || {}) };
  const conflicts = Object.fromEntries(Object.entries(current.conflicts || {}).map(([key, entries]) => [key, [...entries]]));
  const addConflict = (key: string, prior: string, next: string, source: string) => {
    const entries = conflicts[key] || [];
    const candidates = [`Saved: ${prior}`, `${source}: ${next}`];
    conflicts[key] = [...new Set([...entries, ...candidates])];
  };
  for (const key of Object.keys(incoming.values) as Array<keyof Cg2692bValues>) {
    if (key === 'drugLab' || key === 'alcoholLab') {
      const oldLab = values[key] || EMPTY_LAB();
      const newLab = incoming.values[key] || EMPTY_LAB();
      const mergedLab = { ...oldLab };
      for (const labKey of Object.keys(newLab) as Array<keyof Cg2692bLab>) {
        const next = newLab[labKey].trim();
        const prior = oldLab[labKey].trim();
        const path = `${key}.${labKey}`;
        if (!prior && next) { mergedLab[labKey] = next; sources[path] = incoming.sources?.[key] || 'Verified incident testing record'; }
        else if (prior && next && prior !== next) addConflict(path, prior, next, incoming.sources?.[key] || 'Verified incident testing record');
      }
      values[key] = mergedLab;
      continue;
    }
    if (key === 'reasons') continue;
    const next = incoming.values[key];
    if (typeof next !== 'string' || !next.trim()) continue;
    const prior = values[key];
    const path = String(key);
    if (!prior.trim()) { (values[key] as string) = next; sources[path] = incoming.sources?.[path] || 'Source records'; }
    else if (prior.trim() !== next.trim()) addConflict(path, prior, next, incoming.sources?.[path] || 'Source records');
  }

  const people = current.people.map((person) => ({ ...person }));
  for (const candidate of incoming.people.filter((person) => person.name.trim())) {
    const existing = people.find((person) => person.name.trim().toLowerCase() === candidate.name.trim().toLowerCase());
    if (!existing) { people.push({ ...candidate }); continue; }
    for (const key of ['uscgCredentialed', 'drugUrineWithin32Hours', 'alcoholWithin2Hours', 'alcoholSpecimen', 'alcoholResult', 'drugSpecimenAt', 'alcoholSpecimenAt'] as const) {
      const next = candidate[key];
      const prior = existing[key];
      const path = `people.${existing.id}.${key}`;
      if (!prior && next) existing[key] = next as never;
      else if (prior && next && prior !== next) addConflict(path, prior, next, 'Verified incident testing record');
    }
  }
  return { ...current, values, people, sources, conflicts, complianceCheckedAt: incoming.complianceCheckedAt || current.complianceCheckedAt, updatedAt: new Date().toISOString() };
}

export async function saveCg2692b(carrier: IncidentReport, payload: Cg2692bPayload, savedBy: string, html = ''): Promise<IncidentReport> {
  const stamped = { ...payload, updatedAt: new Date().toISOString(), updatedBy: savedBy || 'Crew' };
  const reporter = (stamped.values.reporterName || savedBy || 'Crew').trim();
  return saveReport({ ...carrier, recordKind: 'cg2692b', personRole: 'CG-2692B', personName: reporter, reporterName: reporter, incidentDate: stamped.values.occurrenceDateTime.slice(0, 10) || carrier.incidentDate, vessel: stamped.values.vesselName || carrier.vessel, status: stamped.locked ? 'resolved' : 'open', finalStatus: stamped.locked ? 'Final' : 'Draft', htmlContent: html || carrier.htmlContent || '', savedAt: stamped.updatedAt, cg2692b: stamped as unknown as Record<string, unknown> });
}

export async function uploadCg2692bAttachment(file: File, uploadedBy: string): Promise<Cg2692bAttachment> {
  const stored = await uploadFile(file);
  return { ...stored, uploadedAt: new Date().toISOString(), uploadedBy: uploadedBy || 'Crew' };
}

export function missingCg2692b(payload: Cg2692bPayload): string[] {
  const v = payload.values;
  const missing: string[] = [];
  if (!v.vesselName.trim()) missing.push('1. Vessel Name');
  if (!v.officialNumber.trim()) missing.push('2. Vessel Official Number or IMO Number');
  if (!v.occurrenceDateTime.trim()) missing.push('3. Date/Time (local) of Occurrence');
  if (payload.people.some((p) => p.name.trim() && p.drugUrineWithin32Hours === 'No' || p.name.trim() && p.alcoholWithin2Hours === 'No') && !v.explanation.trim()) missing.push('7. Explanation for missed or absent testing');
  if (!v.reporterName.trim()) missing.push('10. Name (PRINT)');
  if (!v.reportDate.trim()) missing.push('12. Date');
  return missing;
}

export function buildCg2692bFileName(values: Cg2692bValues, version = 1, ext = 'html'): string {
  const safe = (v: string, fallback: string) => (v || fallback).replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
  const rev = version > 1 ? `_Rev${version}` : '';
  return `CG-2692B_${safe(values.vesselName, 'Vessel')}_${safe(values.occurrenceDateTime.slice(0, 10), 'Undated')}${rev}.${ext}`;
}
