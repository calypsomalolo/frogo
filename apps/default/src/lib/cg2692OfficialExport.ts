import type { Cg2692Sources, Cg2692SourceDoc, Cg2692Values } from '@/lib/cg2692Data';

const PAGE_1_ART = 'https://files.taskade.com/space-files/998fa5f8-0f0a-4f6d-9537-9b0ffb8faf27/original/CG-2692-Page-1.png';
const PAGE_2_ART = 'https://files.taskade.com/space-files/a1d4619d-8102-4641-83da-2c6f1440bb7a/original/CG-2692-Page-2.png';
const PAGE_3_ART = 'https://files.taskade.com/space-files/7213d6a1-f6d2-4c7a-81d0-ab42971a712b/original/CG-2692-Page-3.png';
const PDF_RENDER_WIDTH = 1224;
const PDF_RENDER_HEIGHT = 1584;

type PositionedField = {
  key: string;
  label: string;
  left: number;
  top: number;
  width: number;
  height: number;
  multiline?: boolean;
};

type CheckPosition = [number, number];

const page1Fields: PositionedField[] = [
  { key: 'vesselName', label: '1. Vessel or Facility Name', left: 3.3, top: 10.1, width: 30, height: 1.4 },
  { key: 'officialNumber', label: '2. Vessel Official Number or IMO Number', left: 36, top: 10.1, width: 29.5, height: 1.4 },
  { key: 'flag', label: '3. Vessel Flag', left: 69, top: 10.1, width: 27.5, height: 1.4 },
  { key: 'vesselLength', label: '4. Vessel Length', left: 3.3, top: 13.3, width: 15.7, height: 1.3 },
  { key: 'grossTonnage', label: '5. Vessel Gross Tons', left: 36, top: 13.3, width: 29.5, height: 1.3 },
  { key: 'propulsion', label: '6. Vessel Propulsion Type', left: 69, top: 13.3, width: 27.5, height: 1.3 },
  { key: 'vesselType', label: '7. Vessel or Facility Type', left: 3.3, top: 16.3, width: 30, height: 1.3 },
  { key: 'vesselService', label: '8. Vessel or Facility Service or Occupation', left: 36, top: 16.3, width: 60.5, height: 1.3 },
  { key: 'vesselsTowedEmpty', label: '9b. Number of vessels towed empty', left: 33.1, top: 20.6, width: 5.6, height: 1 },
  { key: 'vesselsTowedLoaded', label: '9b. Number of vessels towed loaded', left: 33.1, top: 22.2, width: 5.6, height: 1 },
  { key: 'vesselsTowedTotal', label: '9b. Total number of vessels towed', left: 33.1, top: 23.7, width: 5.6, height: 0.9 },
  { key: 'maximumTowLength', label: '9c. Maximum tow length in feet', left: 53.3, top: 20.6, width: 5.4, height: 1 },
  { key: 'maximumTowWidth', label: '9c. Maximum tow width in feet', left: 53.3, top: 22.4, width: 5.4, height: 1 },
  { key: 'casualtyDate', label: '19. Date of occurrence', left: 3.3, top: 86.1, width: 16, height: 1.2 },
  { key: 'casualtyTime', label: '19. Local time of occurrence', left: 20, top: 86.1, width: 10, height: 1.2 },
  { key: 'waterway', label: '20. Body of water or waterway', left: 34, top: 86.2, width: 24, height: 1.1 },
  { key: 'latitude', label: '20. Latitude', left: 64, top: 86.2, width: 8, height: 1.1 },
  { key: 'longitude', label: '20. Longitude', left: 64, top: 87.7, width: 8, height: 1.1 },
  { key: 'riverMileMarker', label: '20. River mile marker', left: 86, top: 86.2, width: 10.5, height: 1.1 },
  { key: 'vesselDamageEstimate', label: '21. Estimated vessel damage cost', left: 8, top: 89.9, width: 10, height: 1 },
  { key: 'cargoDamageEstimate', label: '21. Estimated cargo damage cost', left: 20, top: 89.9, width: 10, height: 1 },
  { key: 'facilityDamageEstimate', label: '21. Estimated facility damage cost', left: 8, top: 91.3, width: 10, height: 0.8 },
  { key: 'otherDamageEstimate', label: '21. Estimated other damage cost', left: 20, top: 91.3, width: 10, height: 0.8 },
  { key: 'propertyDamageDescription', label: '21. Describe the extent of property damage', left: 34.2, top: 89, width: 62.5, height: 2.7, multiline: true },
  { key: 'personsTotal', label: '22. Total number of persons', left: 12.5, top: 95.3, width: 6, height: 1.2 },
  { key: 'totalAboard', label: '22. Persons on board the vessel', left: 35, top: 95.3, width: 6, height: 1.2 },
  { key: 'personsInjured', label: '22. Injured persons', left: 47.5, top: 95.3, width: 6, height: 1.2 },
  { key: 'personsDeceased', label: '22. Deceased persons', left: 65, top: 95.3, width: 6, height: 1.2 },
  { key: 'personsMissing', label: '22. Missing persons', left: 83, top: 95.3, width: 6, height: 1.2 },
];

const page1PartyFields: PositionedField[] = [
  { key: 'ownerName', label: '13. Owner name', left: 12, top: 59.1, width: 23, height: 1.1 },
  { key: 'ownerPhone', label: '13. Owner telephone', left: 39, top: 59.1, width: 10, height: 1.1 },
  { key: 'ownerAddress', label: '13. Owner address', left: 4.5, top: 62, width: 31, height: 3.6, multiline: true },
  { key: 'ownerEmail', label: '13. Owner email address', left: 40, top: 63.3, width: 10, height: 1.1 },
  { key: 'operatorName', label: '14. Operator or manager name', left: 55.5, top: 59.1, width: 24, height: 1.1 },
  { key: 'operatorPhone', label: '14. Operator telephone', left: 85, top: 59.1, width: 10.5, height: 1.1 },
  { key: 'operatorAddress', label: '14. Operator address', left: 54, top: 62, width: 29, height: 3.6, multiline: true },
  { key: 'operatorEmail', label: '14. Operator email address', left: 85, top: 63.3, width: 10.5, height: 1.1 },
  { key: 'masterName', label: '15. Master or person-in-charge name', left: 12, top: 68, width: 23, height: 1.1 },
  { key: 'masterPhone', label: '15. Master telephone', left: 39, top: 68, width: 10, height: 1.1 },
  { key: 'masterAddress', label: '15. Master address', left: 4.5, top: 71, width: 31, height: 3.4, multiline: true },
  { key: 'masterEmail', label: '15. Master email address', left: 40, top: 72.1, width: 10, height: 1.1 },
  { key: 'agentName', label: '16. Agent name', left: 55.5, top: 68, width: 24, height: 1.1 },
  { key: 'agentPhone', label: '16. Agent telephone', left: 85, top: 68, width: 10.5, height: 1.1 },
  { key: 'agentAddress', label: '16. Agent address', left: 54, top: 71, width: 29, height: 3.4, multiline: true },
  { key: 'agentEmail', label: '16. Agent email address', left: 85, top: 72.1, width: 10.5, height: 1.1 },
  { key: 'diveSupervisorName', label: '17. Dive supervisor name', left: 12, top: 76.8, width: 23, height: 1.1 },
  { key: 'diveSupervisorPhone', label: '17. Dive supervisor telephone', left: 39, top: 76.8, width: 10, height: 1.1 },
  { key: 'diveSupervisorAddress', label: '17. Dive supervisor address', left: 4.5, top: 79.4, width: 31, height: 2.2, multiline: true },
  { key: 'diveSupervisorEmail', label: '17. Dive supervisor email address', left: 40, top: 80, width: 10, height: 1.1 },
  { key: 'pilotName', label: '18. Pilot name', left: 55.5, top: 76.8, width: 24, height: 1.1 },
  { key: 'pilotPhone', label: '18. Pilot telephone', left: 85, top: 76.8, width: 10.5, height: 1.1 },
  { key: 'pilotAddress', label: '18. Pilot address', left: 54, top: 79.4, width: 29, height: 2.2, multiline: true },
  { key: 'pilotEmail', label: '18. Pilot email address', left: 85, top: 80, width: 10.5, height: 1.1 },
];

const page1ReasonGroups: Array<{ key: string; options: string[]; positions: CheckPosition[] }> = [
  {
    key: 'reasons',
    options: [
      'Unintended grounding or unintended bridge allision',
      'Intended grounding or intended bridge allision creating a hazard',
      'Loss of main propulsion, steering, or maneuverability control',
      'Material adverse effect on seaworthiness or fitness for service',
      'Loss of life',
      'Injury requiring professional medical treatment beyond first aid',
      'Property damage in excess of $75,000',
      'Significant harm to the environment',
    ],
    positions: [[7.3, 27.7], [7.3, 29.4], [7.3, 31], [7.3, 32.7], [7.3, 33.9], [7.3, 35.5], [7.3, 37.2], [7.3, 38.8]],
  },
  {
    key: 'commercialDivingReasons',
    options: ['Loss of life', 'Diving injury causing incapacity for more than 72 hours', 'Diving injury requiring hospitalization for more than 24 hours'],
    positions: [[7.3, 41.8], [7.3, 43.4], [7.3, 45]],
  },
  {
    key: 'ocsFacilityReasons',
    options: ['Death', 'Injury to 5 or more persons in a single incident', 'Injury causing incapacity for more than 72 hours', 'Damage to primary lifesaving or firefighting equipment', 'Facility damage exceeding $25,000 from vessel collision', 'Floating OCS facility damage exceeding $25,000'],
    positions: [[7.3, 47.7], [7.3, 49.3], [7.3, 51], [7.3, 52.6], [7.3, 54.3], [7.3, 55.7]],
  },
];

const towingOptions = ['Pushing Ahead', 'Towing Astern', 'Towing Alongside'];
const page2TextFields: PositionedField[] = [
  { key: 'page2TestingNarrative', label: '24c. Individuals with evidence of use, intoxication, or refusal', left: 3.1, top: 18.5, width: 93.5, height: 10.8, multiline: true },
  { key: 'page2ActivityOperation', label: '25a. Activity or operation being conducted', left: 5.3, top: 35.2, width: 89.1, height: 10.1, multiline: true },
  { key: 'casualtyDescription', label: '25b. Description of the casualty', left: 5.3, top: 49, width: 89.1, height: 20.8, multiline: true },
  { key: 'page2Comments', label: '25c. Other comments and emergency response equipment', left: 5.3, top: 73, width: 89.1, height: 12, multiline: true },
  { key: 'reporterName', label: '26. Reporter printed name', left: 3.4, top: 88.4, width: 30, height: 1.5 },
  { key: 'reporterSignature', label: '27. Reporter signature, entered by the reporter', left: 35.5, top: 88.7, width: 42, height: 1.5 },
  { key: 'reporterDate', label: '28. Date', left: 79.3, top: 88.4, width: 16, height: 1.5 },
  { key: 'reporterTitle', label: '29. Reporter title', left: 3.4, top: 91.6, width: 31, height: 1.5 },
  { key: 'reporterAddress', label: '30. Reporter address', left: 35.5, top: 91.6, width: 60, height: 1.7, multiline: true },
  { key: 'reporterPhone', label: '31. Reporter telephone number', left: 3.4, top: 94.8, width: 31, height: 1.5 },
  { key: 'reporterEmail', label: '32. Reporter email', left: 35.5, top: 94.8, width: 60, height: 1.5 },
];

const page2Choices: Array<{ value: string; left: number; top: number; width: number }> = [
  { value: 'Yes', left: 5.4, top: 6.7, width: 6.1 },
  { value: 'No', left: 11.8, top: 6.7, width: 6 },
  { value: 'Not at this Time, But is likely to Become an SMI', left: 18, top: 6.7, width: 77 },
  { value: 'Yes', left: 5.4, top: 13.8, width: 6.1 },
  { value: 'No', left: 11.9, top: 13.8, width: 6.1 },
  { value: 'Yes', left: 52.8, top: 13.8, width: 6 },
  { value: 'No', left: 59.4, top: 13.8, width: 6 },
  { value: 'Yes', left: 5.7, top: 31, width: 6 },
  { value: 'No', left: 12, top: 31, width: 6 },
];

const ESCAPE_MAP: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value: string | undefined | null): string => (value ?? '').replace(/[&<>"']/g, (char) => ESCAPE_MAP[char]);
const escapeLines = (value: string | undefined | null): string => escapeHtml(value).replace(/\n/g, '<br>');

function fitFontSize(value: string, field: PositionedField): number {
  const boxWidth = PDF_RENDER_WIDTH * field.width / 100;
  const boxHeight = PDF_RENDER_HEIGHT * field.height / 100;
  for (let size = 11; size >= 6; size -= 0.5) {
    const columns = Math.max(1, boxWidth / (size * 0.54));
    const rows = value.split('\n').reduce((total, line) => total + Math.max(1, Math.ceil(line.length / columns)), 0);
    if (rows * size * 1.12 <= boxHeight) return size;
  }
  return 6;
}

function renderFields(fields: PositionedField[], values: Cg2692Values, page: 'screen' | 'pdf'): string {
  return fields.map((field) => {
    let value = values[field.key] || '';
    if (field.key === 'page2ActivityOperation' && !Object.prototype.hasOwnProperty.call(values, field.key)) {
      value = [values.vesselActivity === 'Other' ? values.vesselActivityOther : values.vesselActivity, values.tripOperation].filter((part) => (part || '').trim()).join(' - ');
    }
    if (field.key === 'page2Comments' && !Object.prototype.hasOwnProperty.call(values, field.key)) {
      value = [values.emergencyResponse, values.medicalTreatment, values.additionalComments].filter((part) => (part || '').trim()).join('\n');
    }
    if (!value || (field.key === 'reporterSignature' && !value.trim())) return '';
    const fontSize = page === 'pdf' ? `${fitFontSize(value, field)}px` : field.multiline ? 'clamp(6px, 0.68vw, 10px)' : 'clamp(7px, 0.75vw, 11px)';
    const style = `left:${field.left}%;top:${field.top}%;width:${field.width}%;height:${field.height}%;font-size:${fontSize}`;
    const className = `overlay ${field.multiline ? 'multiline' : ''} ${page === 'screen' ? 'screen-overlay' : 'pdf-overlay'}`;
    return `<div class="${className}" style="${style}" aria-label="${escapeHtml(field.label)}">${escapeLines(value)}</div>`;
  }).join('');
}

function renderPage1(values: Cg2692Values, page: 'screen' | 'pdf'): string {
  const checks: string[] = [];
  page1ReasonGroups.forEach((group) => {
    group.options.forEach((option, index) => {
      if (!multiHas(values[group.key], option)) return;
      const [left, top] = group.positions[index];
      checks.push(`<span class="mark" style="left:${left}%;top:${top}%">✓</span>`);
    });
  });
  (['Feet', 'Meters'] as const).forEach((option, index) => {
    if (values.vesselLengthUnit === option) checks.push(`<span class="mark centered" style="left:${21 + index * 5.8}%;top:13.4%">✓</span>`);
  });
  towingOptions.forEach((option, index) => {
    if (values.towingArrangement === option) checks.push(`<span class="mark centered" style="left:10.3%;top:${19.8 + index * 1.55}%">✓</span>`);
  });
  (['Yes', 'No'] as const).forEach((option, index) => {
    if (values.towBargeCausedDamage === option) checks.push(`<span class="mark centered" style="left:${69.8 + index * 6.5}%;top:20.4%">✓</span>`);
  });
  const overlays = renderFields([...page1Fields, ...page1PartyFields], values, page) + checks.join('');
  return pageMarkup('cover', PAGE_1_ART, 'Official U.S. Coast Guard CG-2692, May 2025, Page 1', 'Official CG-2692 Page 1', overlays);
}

function renderPage2(values: Cg2692Values, page: 'screen' | 'pdf'): string {
  const overlays = renderFields(page2TextFields, values, page);
  const checks = page2Choices.map((choice, index) => {
    const key = index < 3 ? 'seriousMarineIncident' : index < 5 ? 'page2EvidenceUse' : index < 7 ? 'page2TestingRefusal' : 'page2AlcoholContributed';
    if (values[key] !== choice.value) return '';
    return `<span class="mark" style="left:${choice.left}%;top:${choice.top}%;width:${choice.width}%">✓</span>`;
  }).join('');
  return pageMarkup('log-wrapper', PAGE_2_ART, 'Official U.S. Coast Guard CG-2692, May 2025, Page 2', 'Official CG-2692 Page 2', overlays + checks);
}

function renderPage3(): string {
  return pageMarkup('log-wrapper', PAGE_3_ART, 'Official U.S. Coast Guard CG-2692 instructions, May 2025, Page 3', 'Official CG-2692 Page 3', '');
}

function pageMarkup(pageClass: string, imageUrl: string, alt: string, label: string, overlays: string): string {
  return `<section class="official-page ${pageClass}" aria-label="${escapeHtml(label)}"><img class="artwork" src="${imageUrl}" alt="${escapeHtml(alt)}">${overlays}</section>`;
}

function createPages(values: Cg2692Values, page: 'screen' | 'pdf'): string[] {
  return [renderPage1(values, page), renderPage2(values, page), renderPage3()];
}

const SHARED_STYLE = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  .official-page { position: relative; overflow: hidden; background: #fff; }
  .artwork { position: absolute; inset: 0; display: block; width: 100%; height: 100%; object-fit: fill; }
  .overlay { position: absolute; z-index: 2; overflow: hidden; color: #111; font-family: Arial, Helvetica, sans-serif; font-weight: 500; line-height: 1.05; overflow-wrap: anywhere; white-space: pre-wrap; }
  .multiline { line-height: 1.12; }
  .mark { position: absolute; z-index: 3; display: flex; align-items: flex-start; justify-content: flex-start; color: #111; font-family: Arial, Helvetica, sans-serif; font-size: clamp(7px, 0.75vw, 11px); font-weight: 900; line-height: 1; }
  .mark.centered { width: 1.8%; height: 1.3%; align-items: center; justify-content: center; }
  .pdf-overlay { font-size: 9px; }
  .pdf-overlay.multiline { font-size: 8px; }
`;

const SCREEN_STYLE = `
  @page { size: letter; margin: 0; }
  html, body { width: 100%; min-height: 100%; margin: 0; background: #e8e7e1; font-family: Arial, Helvetica, sans-serif; }
  body { padding: 16px 0; }
  .official-page { width: min(8.5in, 100%); aspect-ratio: 8.5 / 11; margin: 0 auto 16px; box-shadow: 0 3px 18px rgba(0,0,0,0.16); }
  .overlay { font-size: clamp(7px, 0.75vw, 11px); }
  .overlay.multiline { font-size: clamp(6px, 0.68vw, 10px); }
  @media print {
    html, body { width: 8.5in; height: auto; min-height: 0; background: #fff; }
    body { padding: 0; }
    .official-page { width: 8.5in; height: 11in; margin: 0; box-shadow: none; break-after: page; page-break-after: always; }
    .official-page:last-child { break-after: auto; page-break-after: auto; }
  }
`;

const PDF_STYLE = `
  ${SHARED_STYLE}
  html, body { width: ${PDF_RENDER_WIDTH}px; height: ${PDF_RENDER_HEIGHT}px; margin: 0; padding: 0; overflow: hidden; background: #fff; }
  .official-page { width: ${PDF_RENDER_WIDTH}px; height: ${PDF_RENDER_HEIGHT}px; margin: 0; }
`;

export interface Cg2692DocumentMeta {
  version: number;
  finalizedAt: string;
  finalizedBy: string;
  folderTitle: string;
}

function formatDate(value: string): string {
  const dateOnly = (value || '').slice(0, 10);
  if (!dateOnly) return '';
  const [year, month, day] = dateOnly.split('-');
  return year && month && day ? `${month}/${day}/${year}` : dateOnly;
}

function sanitizeSegment(value: string, fallback: string): string {
  const cleaned = (value || '').normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
}

export function buildCg2692FileName(params: { vessel: string; injuredName: string; casualtyDate: string; version?: number }): string {
  const vessel = sanitizeSegment(params.vessel, 'Vessel');
  const subject = sanitizeSegment(params.injuredName, 'Incident');
  const date = sanitizeSegment((params.casualtyDate || '').slice(0, 10), 'Undated');
  const revision = params.version && params.version > 1 ? `_Rev${params.version}` : '';
  return `CG-2692_${vessel}_${subject}_${date}${revision}.html`;
}

export function buildCg2692PdfPages(values: Cg2692Values): string[] {
  return createPages(values, 'pdf').map((page) => `<style>${PDF_STYLE}</style>${page}`);
}

export function buildCg2692Html(
  values: Cg2692Values,
  _sources: Cg2692Sources,
  _documents: Cg2692SourceDoc[],
  meta: Cg2692DocumentMeta,
): string {
  const title = `CG-2692 - ${values.vesselName || ''} - ${formatDate(values.casualtyDate)}`;
  const pages = createPages(values, 'screen').join('\n');
  return `<!DOCTYPE html><html lang="en"><head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(title)}</title><meta name="description" content="Official U.S. Coast Guard CG-2692 (05/25), version ${meta.version}"><style>${SHARED_STYLE}${SCREEN_STYLE}</style></head><body>${pages}</body></html>`;
}

function multiHas(value: string | undefined, option: string): boolean {
  return (value || '').split(' | ').map((part) => part.trim()).filter(Boolean).includes(option);
}
