/**
 * Kahikolu LTD official incident-report export.
 *
 * Builds a standalone HTML document from a finalized incident report. The file
 * carries all of its own styling, opens outside Frogo with no login, and prints
 * on US Letter. Nothing here writes to storage: it only renders a snapshot that
 * the caller has already saved.
 *
 * Only company and vessel details actually stored in Frogo are printed. No
 * address, phone number, email address or official number is invented.
 */

import type { IncidentReport, IncidentFinalVersion, WitnessStatementRecord } from '@/lib/incidentReportDB';
import { buildWorkRestHistorySection, type WorkRestHistory } from '@/lib/workRestHistory';

export const KAHIKOLU_COMPANY_NAME = 'KAHIKOLU LTD';
export const OFFICIAL_DOCUMENT_TITLE = 'OFFICIAL MARINE INCIDENT REPORT';

/**
 * Vessel official numbers as verified on each vessel's USCG Certificate of
 * Inspection checklist already stored in Frogo (see CoiChecklist).
 * A vessel that is not listed prints no official number rather than a guess.
 */
export const VESSEL_OFFICIAL_NUMBERS: Record<string, string> = {
  calypso: '1254243',
  malolo: '592928',
  quicksilver: '1144887',
};

export function vesselOfficialNumber(vessel: string): string {
  const key = (vessel || '').trim().toLowerCase();
  return VESSEL_OFFICIAL_NUMBERS[key] ?? '';
}

/* ── Required fields for finalizing ── */

export interface MissingRequiredField {
  label: string;
  /** DOM id of the input in the incident report form, so the crew can be taken to it. */
  elementId: string;
}

const REQUIRED_FIELDS: Array<{ label: string; elementId: string; read: (r: IncidentReport) => string }> = [
  { label: 'Vessel', elementId: 'incident-vessel', read: (r) => r.vessel },
  { label: 'Date of incident', elementId: 'incident-date', read: (r) => r.incidentDate },
  { label: 'Approximate time of incident', elementId: 'incident-time', read: (r) => r.incidentTime },
  { label: 'Vessel location', elementId: 'incident-location', read: (r) => r.vesselLocation },
  { label: "Injured party's full name", elementId: 'incident-injured-name', read: (r) => r.injuredName },
  { label: 'Full name of the person providing this report', elementId: 'incident-person-name', read: (r) => r.reporterName || r.personName },
  { label: 'Role of the person providing this report', elementId: 'incident-person-role', read: (r) => r.personRole },
  { label: 'Detailed description of the incident', elementId: 'incident-description', read: (r) => r.incidentDescription },
  { label: 'Signature of the person providing this report', elementId: 'incident-signature', read: (r) => r.signature || r.signatureImageUrl || '' },
  { label: 'Date the report was provided', elementId: 'incident-signature-date', read: (r) => r.signatureDate },
];

/** Every required field still blank, in form order. An empty list means the report is ready. */
export function findMissingRequiredFields(report: IncidentReport): MissingRequiredField[] {
  return REQUIRED_FIELDS
    .filter((f) => !(f.read(report) || '').trim())
    .map((f) => ({ label: f.label, elementId: f.elementId }));
}

/* ── File naming ── */

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = (value || '')
    .normalize('NFKD')
    .replace(/[^A-Za-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

/**
 * Incident_Report_[Vessel]_[Injured-Party-Name]_[YYYY-MM-DD]_[Report-ID].html
 * A revised final version keeps the same name with _Rev[N] appended, so an
 * earlier official document is never overwritten by a later one.
 */
export function buildFinalFileName(report: IncidentReport, version = 1): string {
  const vessel = sanitizeSegment(report.vessel || report.boatName, 'Vessel');
  const injured = sanitizeSegment(report.injuredName, 'Injured-Party');
  const date = sanitizeSegment((report.incidentDate || '').slice(0, 10), 'Undated');
  const id = sanitizeSegment(report.id, 'Report');
  const rev = version > 1 ? `_Rev${version}` : '';
  return `Incident_Report_${vessel}_${injured}_${date}_${id}${rev}.html`;
}

/* ── Rendering helpers ── */

const esc = (value: string | undefined | null): string =>
  (value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Escapes text and keeps the paragraph breaks the crew typed. */
const escMultiline = (value: string | undefined | null): string =>
  esc(value)
    .split(/\n{2,}/)
    .map((para) => `<p>${para.replace(/\n/g, '<br>')}</p>`)
    .join('');

function formatDate(value: string): string {
  const dateOnly = (value || '').slice(0, 10);
  if (!dateOnly) return '';
  const [y, m, d] = dateOnly.split('-');
  if (!y || !m || !d) return dateOnly;
  return `${m}/${d}/${y}`;
}

function formatStamp(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short' });
}

function incidentTimeLabel(report: IncidentReport): string {
  const time = (report.incidentTime || '').trim();
  if (!time) return '';
  return `${time}${report.amPm ? ` ${report.amPm}` : ''}`;
}

interface Row {
  label: string;
  value: string;
}

function rows(items: Row[]): string {
  const filled = items.filter((item) => (item.value || '').trim());
  if (filled.length === 0) return '';
  return `<dl class="pairs">${filled
    .map((item) => `<div class="pair"><dt>${esc(item.label)}</dt><dd>${esc(item.value)}</dd></div>`)
    .join('')}</dl>`;
}

/** A section is printed only when it has content of its own. */
function section(title: string, body: string): string {
  if (!body.trim()) return '';
  return `<section class="block"><h2>${esc(title)}</h2>${body}</section>`;
}

function checkedList(items: Array<{ label: string; checked: boolean }>): string {
  const selected = items.filter((item) => item.checked);
  if (selected.length === 0) return '';
  return `<ul class="checks">${selected
    .map((item) => `<li><span class="mark">&#10003;</span>${esc(item.label)}</li>`)
    .join('')}</ul>`;
}

const yesNo = (value: boolean | null | undefined): string =>
  value === true ? 'Yes' : value === false ? 'No' : '';

const CHECKLIST_LABELS: Record<string, string> = {
  safetyAddressed: 'Immediate safety concerns addressed',
  uscgContacted: 'United States Coast Guard contacted',
  separateReports: 'Separate report created for every captain, crew member, passenger, or witness involved',
  paxWitnessList: 'Passenger and witness list completed',
  liabilityWaiver: 'Liability waiver located and stored',
  manifestLocated: 'Manifest located and stored',
  enteredInVesselLog: 'Incident entered into vessel log',
  breathalyzerRequired: 'Breathalyzer test required',
  breathalyzerCompleted: 'Breathalyzer test completed',
  drugTestRequired: 'Drug test required',
  drugTestScheduled: 'Management notified to schedule drug test',
  workRestRequired: '96-hour work/rest history required',
  workRestCompleted: '96-hour work/rest history completed',
  managementNotified: 'Management notified',
  marineCasualtyReviewed: "Captain's Manual marine-casualty procedure reviewed",
};

const NOTIFICATION_KEYS = ['uscgContacted', 'managementNotified', 'enteredInVesselLog', 'separateReports'];
const CORRECTIVE_KEYS = [
  'breathalyzerRequired',
  'breathalyzerCompleted',
  'drugTestRequired',
  'drugTestScheduled',
  'workRestRequired',
  'workRestCompleted',
  'marineCasualtyReviewed',
];
const RECORDS_KEYS = ['liabilityWaiver', 'manifestLocated', 'paxWitnessList', 'safetyAddressed'];

function checklistSection(report: IncidentReport, keys: string[]): string {
  const chk = report.checklist || {};
  return checkedList(keys.map((key) => ({ label: CHECKLIST_LABELS[key] || key, checked: Boolean(chk[key]) })));
}

/** The witness's own name as it should be printed. */
export function witnessDisplayName(statement: WitnessStatementRecord): string {
  return (statement.personName || statement.reporterName || '').trim() || 'Unnamed witness';
}

function witnessStatementTime(statement: WitnessStatementRecord): string {
  const date = formatDate(statement.statementDate || statement.signatureDate || '');
  const time = (statement.statementTime || '').trim();
  if (date && time) return `${date} at ${time}`;
  return date || time;
}

/**
 * Every witness statement filed against the incident, merged into the same
 * document as the primary report and printed after the report's own content.
 * Each one is its own clearly labeled record: "Witness Statement - [Name]".
 */
function witnessStatementsSection(statements: WitnessStatementRecord[]): string {
  const filled = statements.filter(
    (s) => (s.personName || s.reporterName || s.statementsText || '').trim(),
  );
  if (filled.length === 0) return '';

  const cards = filled
    .map((s) => {
      const name = witnessDisplayName(s);
      const when = witnessStatementTime(s);
      const detail = rows([
        { label: 'Role or relationship to the incident', value: s.personRole || '' },
        { label: 'Telephone', value: s.reporterTelephone || '' },
        { label: 'Contact information', value: s.reporterAddress || '' },
        { label: 'Statement given', value: when },
        { label: 'Statement ID', value: s.id },
      ]);
      const body = (s.statementsText || '').trim()
        ? `<div class="narrative">${escMultiline(s.statementsText)}</div>`
        : '';
      const signature = (s.signatureImageUrl || (s.signature || '').trim())
        ? `<div class="sign-line">${s.signatureImageUrl ? `<img src="${esc(s.signatureImageUrl)}" alt="Witness signature" style="max-width:320px;max-height:100px;object-fit:contain">` : esc(s.signature)}</div><p class="sign-caption">Signature of witness${
            formatDate(s.signatureDate || '') ? ` &middot; ${esc(formatDate(s.signatureDate || ''))}` : ''
          }</p>`
        : '';
      return `<div class="witness-card">
        <p class="wname">Witness Statement - ${esc(name)}</p>
        ${when ? `<p class="wmeta">Statement given ${esc(when)}</p>` : ''}
        ${detail}
        ${body}
        ${signature}
      </div>`;
    })
    .join('');

  return `<section class="block witness-statements"><h2>Witness Statements</h2>${cards}</section>`;
}

/* ── Document ── */

export interface FinalDocumentMeta {
  /** 1 for the first official document, 2+ for a revised final version. */
  version: number;
  finalizedAt: string;
  finalizedBy: string;
}

const DOCUMENT_STYLES = `
  @page { size: Letter; margin: 0.6in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html { -webkit-text-size-adjust: 100%; }
  body {
    background: #ffffff;
    color: #10192b;
    font-family: "Helvetica Neue", Helvetica, Arial, sans-serif;
    font-size: 11.5pt;
    line-height: 1.5;
    padding: 28px 34px 48px;
    max-width: 8in;
    margin: 0 auto;
  }
  .letterhead { border-bottom: 2px solid #14305c; padding-bottom: 14px; margin-bottom: 6px; text-align: center; }
  .letterhead .company {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 25pt;
    font-weight: 700;
    letter-spacing: 0.16em;
    color: #0d2547;
  }
  .letterhead .doc-title {
    margin-top: 6px;
    font-size: 12pt;
    font-weight: 700;
    letter-spacing: 0.22em;
    text-transform: uppercase;
    color: #14305c;
  }
  .letterhead .company-contact { margin-top: 6px; font-size: 9.5pt; color: #3a4a63; }
  .rule-thin { border-top: 1px solid #14305c; margin: 10px 0 16px; }
  .identity { display: table; width: 100%; border-collapse: collapse; margin-bottom: 18px; }
  .identity .ident-row { display: table-row; }
  .identity .ident-cell { display: table-cell; width: 50%; padding: 3px 10px 3px 0; vertical-align: top; font-size: 10.5pt; }
  .identity .ident-cell .k { font-weight: 700; color: #14305c; letter-spacing: 0.04em; text-transform: uppercase; font-size: 8.5pt; display: block; }
  .identity .ident-cell .v { color: #10192b; }
  .status-final {
    display: inline-block; border: 1.5px solid #14305c; padding: 2px 12px;
    font-weight: 700; letter-spacing: 0.18em; font-size: 9.5pt; color: #14305c;
  }
  .block { margin-bottom: 20px; break-inside: avoid; page-break-inside: avoid; }
  .block h2 {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 12.5pt;
    font-weight: 700;
    color: #14305c;
    letter-spacing: 0.06em;
    text-transform: uppercase;
    border-bottom: 1px solid #14305c;
    padding-bottom: 4px;
    margin-bottom: 10px;
  }
  .pairs { display: table; width: 100%; }
  .pair { display: table-row; }
  .pair dt, .pair dd { display: table-cell; padding: 3px 0; vertical-align: top; font-size: 10.5pt; }
  .pair dt { width: 38%; font-weight: 700; color: #24344d; padding-right: 14px; }
  .pair dd { color: #10192b; border-bottom: 0.5px solid #d3dbe6; }
  .narrative p { margin-bottom: 9px; font-size: 11pt; text-align: left; }
  .narrative p:last-child { margin-bottom: 0; }
  ul.checks { list-style: none; }
  ul.checks li { font-size: 10.5pt; padding: 2px 0 2px 0; }
  ul.checks .mark { display: inline-block; width: 18px; color: #14305c; font-weight: 700; }
  table.grid { width: 100%; border-collapse: collapse; margin-top: 4px; }
  table.grid th, table.grid td { border: 0.75px solid #b8c4d4; padding: 5px 7px; font-size: 10pt; text-align: left; vertical-align: top; }
  table.grid th { background: #eef2f7; color: #14305c; font-weight: 700; letter-spacing: 0.04em; }
  table.grid thead { display: table-header-group; }
  .statement-block { margin-top: 10px; break-inside: avoid; page-break-inside: avoid; }
  .statement-block .who { font-weight: 700; font-size: 10.5pt; color: #14305c; }
  .witness-card {
    border: 0.75px solid #b8c4d4;
    padding: 10px 12px 14px;
    margin-top: 12px;
    break-inside: avoid;
    page-break-inside: avoid;
  }
  .witness-statements { page-break-before: always; break-before: page; }
  .witness-card:first-of-type { margin-top: 2px; }
  .witness-card .wname { font-family: Georgia, "Times New Roman", serif; font-size: 11.5pt; font-weight: 700; color: #14305c; }
  .witness-card .wmeta { font-size: 9pt; color: #3a4a63; margin-top: 2px; }
  .witness-card .sign-line { margin-top: 14px; font-size: 13pt; }
  .photo-figure { margin-top: 12px; break-inside: avoid; page-break-inside: avoid; text-align: center; }
  .photo-figure img { max-width: 100%; max-height: 5.5in; border: 0.75px solid #b8c4d4; }
  .photo-figure figcaption { margin-top: 5px; font-size: 9.5pt; color: #3a4a63; font-style: italic; }
  .sign-block { margin-top: 24px; break-inside: avoid; page-break-inside: avoid; }
  .sign-line { border-bottom: 1px solid #10192b; padding-bottom: 4px; margin-top: 20px; font-family: Georgia, serif; font-size: 15pt; font-style: italic; }
  .sign-caption { font-size: 9pt; color: #3a4a63; margin-top: 4px; letter-spacing: 0.04em; text-transform: uppercase; }
  .certification { font-size: 10pt; color: #24344d; margin-top: 4px; }
  .doc-footer { margin-top: 30px; border-top: 1px solid #14305c; padding-top: 8px; font-size: 8.5pt; color: #3a4a63; text-align: center; }
  @media print {
    body { padding: 0; max-width: none; }
    .doc-footer { position: static; }
  }
`;

/**
 * The reusable body of one incident report's official record: vessel and
 * incident detail, injured party, description, treatment, checklist items,
 * and the preparer's own signature. Shared by a single finalized report
 * (wrapped in its own document by buildOfficialIncidentHtml) and by every
 * report merged into a combined incident-folder package
 * (buildIncidentFolderPackageHtml), so one report prints identically wherever
 * it appears. `witnessCount` is passed in rather than read from a records
 * array so a folder package can report the whole folder's witness count on
 * every report section, not just the witnesses attached to that one report.
 */
function buildReportRecordSections(
  report: IncidentReport,
  meta: FinalDocumentMeta,
  witnessCount: number,
): string {
  const vessel = report.vessel || report.boatName || '';
  const officialNumber = vesselOfficialNumber(report.boatName || vessel);
  const injured = (report.injuredName || '').trim();
  const person = (report.reporterName || report.personName || '').trim();
  const finalizedStamp = formatStamp(meta.finalizedAt);
  const revisionLabel = meta.version > 1 ? `Revised final version ${meta.version}` : '';

  const identity = `
    <div class="identity">
      <div class="ident-row">
        <div class="ident-cell"><span class="k">Vessel</span><span class="v">${esc(vessel)}</span></div>
        <div class="ident-cell"><span class="k">Vessel Official Number</span><span class="v">${esc(officialNumber || 'Not recorded in Frogo')}</span></div>
      </div>
      <div class="ident-row">
        <div class="ident-cell"><span class="k">Incident Date</span><span class="v">${esc(formatDate(report.incidentDate))}</span></div>
        <div class="ident-cell"><span class="k">Incident Time</span><span class="v">${esc(incidentTimeLabel(report))}</span></div>
      </div>
      <div class="ident-row">
        <div class="ident-cell"><span class="k">Incident Location</span><span class="v">${esc(report.vesselLocation)}</span></div>
        <div class="ident-cell"><span class="k">Report ID</span><span class="v">${esc(report.id)}</span></div>
      </div>
      <div class="ident-row">
        <div class="ident-cell"><span class="k">Finalized</span><span class="v">${esc(finalizedStamp)}</span></div>
        <div class="ident-cell"><span class="k">Report Status</span><span class="v"><span class="status-final">FINAL</span></span></div>
      </div>
    </div>`;

  const reportIdentification = section('Report Identification', rows([
    { label: 'Incident file', value: report.folderTitle || '' },
    { label: 'Incident ID', value: report.parentIncidentId || report.id },
    { label: 'Report ID', value: report.id },
    { label: 'Injured party this report concerns', value: injured },
    { label: 'Report prepared by', value: person },
    { label: 'Role of preparer', value: report.personRole },
    { label: 'Report first created', value: formatStamp(report.createdAt) },
    { label: 'Witness statements attached', value: witnessCount > 0 ? String(witnessCount) : '' },
    { label: 'Finalized', value: finalizedStamp },
    { label: 'Finalized by', value: meta.finalizedBy },
    { label: 'Revision', value: revisionLabel },
  ]));

  const vesselInformation = section('Vessel Information', rows([
    { label: 'Vessel name', value: vessel },
    { label: 'Official number', value: officialNumber },
    { label: 'Operating company', value: 'Kahikolu LTD' },
  ]));

  const dateTimeLocation = section('Incident Date, Time and Location', rows([
    { label: 'Date of incident', value: formatDate(report.incidentDate) },
    { label: 'Approximate time', value: incidentTimeLabel(report) },
    { label: 'Vessel location', value: report.vesselLocation },
    { label: 'Weather conditions', value: report.weatherConditions },
  ]));

  const injuredInformation = section('Injured Party Information', rows([
    { label: 'Full name', value: injured },
    {
      label: 'Status aboard',
      value: report.injuredStatus === 'Other'
        ? `Other: ${report.injuredStatusOther}`
        : report.injuredStatus,
    },
    { label: 'Height', value: report.injuredHeight },
    { label: 'Weight', value: report.injuredWeight },
    { label: 'Build', value: report.injuredBuild },
  ]));

  const contactInformation = section('Contact Information', rows([
    { label: 'Injured party address', value: report.injuredAddress },
    { label: 'Reporting party address', value: report.reporterAddress },
    { label: 'Reporting party telephone', value: report.reporterTelephone },
  ]));

  const flotationAnswer = yesNo(report.usedFlotationDevice);
  const classification = section('Incident Classification', rows([
    {
      label: 'Status of reporting party',
      value: report.reporterStatus === 'Other'
        ? `Other: ${report.reporterStatusOther}`
        : report.reporterStatus,
    },
    { label: 'Injured party was using a flotation device', value: flotationAnswer },
    { label: 'Professional medical treatment beyond first aid administered', value: report.medicalTreatmentBeyondFirstAid || '' },
    { label: 'Injury rendered employee unfit for routine vessel duties', value: report.injuredStatus === 'Employee' ? report.routineDutiesUnfit || '' : '' },
    {
      label: 'Flotation device type',
      value: report.usedFlotationDevice
        ? (report.flotationDeviceType === 'Other' ? `Other: ${report.flotationDeviceOther}` : report.flotationDeviceType)
        : '',
    },
  ]));

  const description = section(
    'Detailed Description of Incident',
    (report.incidentDescription || '').trim()
      ? `<div class="narrative">${escMultiline(report.incidentDescription)}</div>`
      : '',
  );

  const medical = section('Injury or Medical Information', rows([
    { label: 'Overall health', value: report.injuredHealth },
    { label: 'Known medical conditions', value: report.injuredConditions },
  ]));

  const treatmentChecks = checkedList([
    { label: 'CPR performed', checked: Boolean(report.cprPerformed) },
    { label: 'AED used', checked: Boolean(report.aedUsed) },
    { label: 'Oxygen administered', checked: Boolean(report.oxygenAdministered) },
    { label: 'Bandage / first aid applied', checked: Boolean(report.bandageFirstAid) },
  ]);
  const treatment = section(
    'First Aid or Medical Treatment Provided',
    treatmentChecks + rows([{ label: 'Other action taken', value: report.otherAction }]),
  );

  const assisting = (report.assistingPersons || []).filter((p) => (p.firstName || p.lastName || '').trim());
  const crewInformation = section(
    'Crew and Assisting Persons',
    assisting.length > 0
      ? `<table class="grid"><thead><tr><th>Name</th><th>Passenger / Crew</th></tr></thead><tbody>${assisting
          .map((p) => `<tr><td>${esc(`${p.firstName} ${p.lastName}`.trim())}</td><td>${esc(p.type)}</td></tr>`)
          .join('')}</tbody></table>`
      : '',
  );

  const emergencyResponse = section('Emergency Response', rows([
    { label: 'Actions observed being taken by USCG', value: report.uscgActions },
  ]));

  const witnesses = (report.witnesses || []).filter((w) => (w.firstName || w.lastName || w.statement || '').trim());
  const witnessTable = witnesses.length > 0
    ? `<table class="grid"><thead><tr><th>Name</th><th>Passenger / Crew</th><th>Contact information</th></tr></thead><tbody>${witnesses
        .map((w) => `<tr><td>${esc(`${w.firstName} ${w.lastName}`.trim())}</td><td>${esc(w.type)}</td><td>${esc(w.contactInfo)}</td></tr>`)
        .join('')}</tbody></table>`
    : '';
  const witnessNotes = witnesses
    .filter((w) => (w.statement || '').trim())
    .map((w) => `<div class="statement-block"><p class="who">${esc(`${w.firstName} ${w.lastName}`.trim() || 'Witness')} statement</p><div class="narrative">${escMultiline(w.statement)}</div></div>`)
    .join('');
  const witnessListSection = section('Witnesses Present', witnessTable + witnessNotes);

  const verbalStatements = section(
    'Statements Made at the Time of the Incident',
    rows([{ label: 'Verbal statements were made', value: yesNo(report.statementsMade) }])
      + (report.statementsMade && (report.statementsText || '').trim()
        ? `<div class="narrative">${escMultiline(report.statementsText)}</div>`
        : ''),
  );

  const preparer = section('Person Providing This Report', rows([
    { label: 'Full name', value: person },
    { label: 'Role in this incident', value: report.personRole },
    { label: 'Address', value: report.reporterAddress },
    { label: 'Telephone', value: report.reporterTelephone },
    {
      label: 'Status',
      value: report.reporterStatus === 'Other' ? `Other: ${report.reporterStatusOther}` : report.reporterStatus,
    },
  ]));

  const notifications = section('Notifications Made', checklistSection(report, NOTIFICATION_KEYS));
  const agencyDetails = section(
    'Coast Guard or Agency Notification Details',
    checkedList([{ label: CHECKLIST_LABELS.uscgContacted, checked: Boolean((report.checklist || {}).uscgContacted) }])
      + rows([{ label: 'Actions observed being taken by USCG', value: report.uscgActions }]),
  );
  const corrective = section('Corrective and Follow-Up Actions', checklistSection(report, CORRECTIVE_KEYS));
  const records = section('Supporting Records Secured', checklistSection(report, RECORDS_KEYS));

  const photo = report.alcoholTestStripPhoto
    ? `<figure class="photo-figure"><img src="${esc(report.alcoholTestStripPhoto)}" alt="Alcohol test strip photographed for this incident report"><figcaption>${esc(
        report.alcoholTestStripPhotoName || 'Alcohol test strip photograph',
      )} - ${esc(vessel)}, ${esc(formatDate(report.incidentDate))}, injured party ${esc(injured || 'not recorded')}</figcaption></figure>`
    : '';
  const attachments = section('Attached Photographs and Supporting Documents', photo);

  const signatures = `
    <section class="block sign-block">
      <h2>Signatures and Certification</h2>
      <p class="certification">The person named below certifies that the information recorded in this report is true and complete to the best of their knowledge.</p>
      <div class="sign-line">${report.signatureImageUrl ? `<img src="${esc(report.signatureImageUrl)}" alt="Signature of person providing report" style="max-width:320px;max-height:100px;object-fit:contain">` : esc(report.signature)}</div>
      <p class="sign-caption">Signature of person providing report</p>
      ${rows([
        { label: 'Printed name', value: person },
        { label: 'Role', value: report.personRole },
        { label: 'Date report provided', value: formatDate(report.signatureDate) },
        { label: 'Finalized in Frogo by', value: meta.finalizedBy },
        { label: 'Finalized date and time', value: finalizedStamp },
      ])}
    </section>`;

  return [
    identity, reportIdentification, vesselInformation, dateTimeLocation, injuredInformation,
    contactInformation, classification, description, medical, treatment, emergencyResponse,
    verbalStatements, witnessListSection, preparer, crewInformation, notifications, agencyDetails,
    corrective, records, attachments, signatures,
  ].join('\n');
}

/**
 * The complete standalone official document for one injured party's report,
 * including every witness statement filed against the same incident.
 * Every applicable field is printed exactly as it was entered.
 */
export function buildOfficialIncidentHtml(
  report: IncidentReport,
  meta: FinalDocumentMeta,
  witnessStatementRecords: WitnessStatementRecord[] = [],
  workRestHistories: WorkRestHistory[] = [],
): string {
  const vessel = report.vessel || report.boatName || '';
  const injured = (report.injuredName || '').trim();
  const finalizedStamp = formatStamp(meta.finalizedAt);
  const revisionLabel = meta.version > 1 ? `Revised final version ${meta.version}` : '';
  const body = buildReportRecordSections(report, meta, witnessStatementRecords.length);
  const signedWitnessStatements = witnessStatementsSection(witnessStatementRecords);
  const workRestSection = workRestHistories.map(buildWorkRestHistorySection).join('\n');
  const title = `Kahikolu LTD Official Incident Report - ${vessel} - ${formatDate(report.incidentDate)}${injured ? ` - ${injured}` : ''}`;

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${DOCUMENT_STYLES}</style>
</head>
<body>
<header class="letterhead">
  <div class="company">${esc(KAHIKOLU_COMPANY_NAME)}</div>
  <div class="doc-title">${esc(OFFICIAL_DOCUMENT_TITLE)}</div>
</header>
<div class="rule-thin"></div>
${body}
${signedWitnessStatements}
${workRestSection}
<footer class="doc-footer">
  ${esc(KAHIKOLU_COMPANY_NAME)} &middot; ${esc(OFFICIAL_DOCUMENT_TITLE)} &middot; Report ID ${esc(report.id)} &middot; Incident ID ${esc(report.parentIncidentId || report.id)}<br>
  Status FINAL${revisionLabel ? ` &middot; ${esc(revisionLabel)}` : ''} &middot; Finalized ${esc(finalizedStamp)}
</footer>
</body>
</html>`;
}

/**
 * One combined official package for an entire incident folder: every incident
 * report filed for the same injured party and incident date, each printed as
 * its own clearly labeled "Incident Report - [Name]" record, followed by
 * every witness statement filed against the same incident, each labeled
 * "Witness Statement - [Name]". One Kahikolu LTD letterhead covers the whole
 * package, and the package is FINAL: every report inside it is treated as
 * finalized once this document is built.
 */
export function buildIncidentFolderPackageHtml(
  folderTitle: string,
  mainReports: IncidentReport[],
  witnessStatementRecords: WitnessStatementRecord[],
  meta: FinalDocumentMeta,
  workRestHistories: WorkRestHistory[] = [],
): string {
  const first = mainReports[0];
  const vessel = first?.vessel || first?.boatName || '';
  const incidentDate = first?.incidentDate || '';
  const finalizedStamp = formatStamp(meta.finalizedAt);
  const revisionLabel = meta.version > 1 ? `Revised final version ${meta.version}` : '';
  const witnessCount = witnessStatementRecords.length;

  const recordSections = mainReports
    .map((report, idx) => {
      const person = (report.reporterName || report.personName || '').trim() || 'Unnamed reporter';
      const roleNote = (report.personRole || '').trim() ? ` &middot; ${esc(report.personRole)}` : '';
      const pageBreak = idx > 0 ? ' style="page-break-before: always"' : '';
      return `<section class="report-record"${pageBreak}>
        <h1 class="report-record-heading">Incident Report - ${esc(person)}${roleNote}</h1>
        ${buildReportRecordSections(report, meta, witnessCount)}
      </section>`;
    })
    .join('\n');

  const signedWitnessStatements = witnessStatementsSection(witnessStatementRecords);
  const workRestSection = workRestHistories.map(buildWorkRestHistorySection).join('\n');
  const title = `Kahikolu LTD Official Incident Package - ${vessel} - ${formatDate(incidentDate)}${folderTitle ? ` - ${folderTitle}` : ''}`;
  const reportCountLabel = `${mainReports.length} report${mainReports.length === 1 ? '' : 's'}`;
  const witnessCountLabel = witnessCount > 0 ? ` &middot; ${witnessCount} witness statement${witnessCount === 1 ? '' : 's'}` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>${DOCUMENT_STYLES}
  .report-record { margin-bottom: 10px; }
  .report-record-heading {
    font-family: Georgia, "Times New Roman", serif;
    font-size: 14pt;
    font-weight: 700;
    color: #0d2547;
    letter-spacing: 0.04em;
    border-bottom: 2px solid #14305c;
    padding-bottom: 6px;
    margin: 4px 0 16px;
  }
</style>
</head>
<body>
<header class="letterhead">
  <div class="company">${esc(KAHIKOLU_COMPANY_NAME)}</div>
  <div class="doc-title">${esc(OFFICIAL_DOCUMENT_TITLE)}</div>
  <p class="company-contact">${esc(folderTitle)}${vessel ? ` &middot; ${esc(vessel)}` : ''}${incidentDate ? ` &middot; ${esc(formatDate(incidentDate))}` : ''}</p>
</header>
<div class="rule-thin"></div>
${recordSections || '<p style="text-align:center;color:#3a4a63;padding:24px 0;">No incident reports were saved in this folder.</p>'}
${signedWitnessStatements}
${workRestSection}
<footer class="doc-footer">
  ${esc(KAHIKOLU_COMPANY_NAME)} &middot; ${esc(OFFICIAL_DOCUMENT_TITLE)} &middot; Incident Folder: ${esc(folderTitle)}<br>
  Status FINAL${revisionLabel ? ` &middot; ${esc(revisionLabel)}` : ''} &middot; Finalized ${esc(finalizedStamp)} &middot; ${reportCountLabel}${witnessCountLabel}
</footer>
</body>
</html>`;
}

/**
 * Rebuilds the official document for a stored final version, witness statements
 * included as they stood when it was finalized. The photograph is taken from the
 * live report, because the snapshot deliberately does not carry a second copy of
 * the image data.
 */
export function renderStoredFinalVersion(
  version: IncidentFinalVersion,
  liveReport: IncidentReport,
): string {
  const merged: IncidentReport = {
    ...liveReport,
    ...version.snapshot,
    id: liveReport.id,
    alcoholTestStripPhoto: liveReport.alcoholTestStripPhoto,
    alcoholTestStripPhotoName: liveReport.alcoholTestStripPhotoName,
  } as IncidentReport;
  return buildOfficialIncidentHtml(
    merged,
    {
      version: version.version,
      finalizedAt: version.finalizedAt,
      finalizedBy: version.finalizedBy,
    },
    version.witnessStatements ?? [],
    version.workRestHistories ?? [],
  );
}

/**
 * A single witness statement on its own page, for reading or printing one
 * statement without the rest of the incident report.
 */
export function buildWitnessStatementHtml(statement: IncidentReport): string {
  const name = witnessDisplayName(statement);
  const vessel = statement.vessel || statement.boatName || '';
  const when = witnessStatementTime(statement);
  const detail = rows([
    { label: 'Witness name', value: name },
    { label: 'Role or relationship to the incident', value: statement.personRole || '' },
    { label: 'Telephone', value: statement.reporterTelephone || '' },
    { label: 'Contact information', value: statement.reporterAddress || '' },
    { label: 'Statement given', value: when },
    { label: 'Vessel', value: vessel },
    { label: 'Incident date', value: formatDate(statement.incidentDate) },
    { label: 'Incident location', value: statement.vesselLocation || '' },
    { label: 'Injured party', value: statement.injuredName || '' },
    { label: 'Statement ID', value: statement.id },
    { label: 'Incident ID', value: statement.parentIncidentId || '' },
  ]);
  const body = (statement.statementsText || '').trim()
    ? `<div class="narrative">${escMultiline(statement.statementsText)}</div>`
    : '';
  const signature = (statement.signatureImageUrl || (statement.signature || '').trim())
    ? `<div class="sign-line">${statement.signatureImageUrl ? `<img src="${esc(statement.signatureImageUrl)}" alt="Witness signature" style="max-width:320px;max-height:100px;object-fit:contain">` : esc(statement.signature)}</div><p class="sign-caption">Signature of witness${
        formatDate(statement.signatureDate || '') ? ` &middot; ${esc(formatDate(statement.signatureDate || ''))}` : ''
      }</p>`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(`Witness Statement - ${name} - ${formatDate(statement.incidentDate)}`)}</title>
<style>${DOCUMENT_STYLES}</style>
</head>
<body>
<header class="letterhead">
  <div class="company">${esc(KAHIKOLU_COMPANY_NAME)}</div>
  <div class="doc-title">Witness Statement</div>
</header>
<div class="rule-thin"></div>
<section class="block">
  <h2>Witness Statement</h2>
  ${detail}
</section>
${section('Statement', body)}
${signature ? `<section class="block sign-block">${signature}</section>` : ''}
<footer class="doc-footer">
  ${esc(KAHIKOLU_COMPANY_NAME)} &middot; Witness Statement &middot; Statement ID ${esc(statement.id)}<br>
  Incident ID ${esc(statement.parentIncidentId || '')} &middot; Vessel ${esc(vessel)} &middot; Incident ${esc(formatDate(statement.incidentDate))}
</footer>
</body>
</html>`;
}
