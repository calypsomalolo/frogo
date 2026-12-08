/**
 * Shared compliance-document finalization for Safety Inspections and
 * Quarterly Safety Drills.
 *
 * One source of truth for the pieces that both document kinds share:
 *   - a unique, human-readable Document ID,
 *   - an accurate Honolulu (HST) clock for "finalized at" stamps,
 *   - the authenticated user responsible for completion,
 *   - a Kahikolu LTD letterhead document builder that reuses the official
 *     Incident Report styling (navy palette, Georgia company name, US Letter
 *     print CSS) without importing Incident Report code,
 *   - a PDF snapshot export through the existing PDF generator.
 *
 * Nothing in this file writes to storage; it renders snapshots that the
 * caller has already saved and locked.
 */

import { vesselOfficialNumber } from '@/lib/incidentFinalHtml';
import { safetyHtmlToPdfBase64 } from '@/lib/pdfGenerator';

export const KAHIKOLU_COMPANY_NAME = 'KAHIKOLU LTD';

/** The one message every finalized compliance document shows, verbatim. */
export const OFFICIAL_LOCK_MESSAGE =
  'This is an official Kahikolu LTD compliance record. This document has been finalized and cannot be edited.';

/* ── HST clock ── */

const HST_TIME_ZONE = 'Pacific/Honolulu';

/** Current instant formatted for a human, in the vessel's home time zone (HST). */
export function hstNowIso(): string {
  return new Date().toISOString();
}

/** Human-readable completion stamp in HST, e.g. "December 3, 2026 · 1:07 PM HST". */
export function hstStamp(iso?: string): string {
  const value = iso || hstNowIso();
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return `${d.toLocaleString('en-US', { dateStyle: 'long', timeStyle: 'short', timeZone: HST_TIME_ZONE })} HST`;
}

/* ── Document ID ── */

const ID_PREFIX: Record<string, string> = {
  inspection: 'SIM',
  drill: 'SDR',
};

/**
 * Build a unique, stable document ID.
 *
 * `kind` is 'inspection' or 'drill'. `seed` is unique per record (its UUID),
 * so re-running finalization with the same seed yields the same ID and stays
 * idempotent. The suffix is the HST calendar date of the record, so two
 * records for different vessels on the same day never collide.
 *
 * Example: SIM-CALYPSO-20261203-9F2A7C
 */
export function buildDocumentId(kind: 'inspection' | 'drill', vessel: string, recordDate: string, seed: string): string {
  const prefix = ID_PREFIX[kind] ?? 'SID';
  const vesselPart = (vessel || 'VESSEL').trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'VESSEL';
  const datePart = (recordDate || '').slice(0, 10).replace(/-/g, '');
  const seedPart = String(seed || '').replace(/[^A-Za-z0-9]/g, '').slice(0, 6).toUpperCase();
  const suffix = seedPart || Math.random().toString(36).slice(2, 8).toUpperCase();
  return `${prefix}-${vesselPart}-${datePart || 'UNDATED'}-${suffix}`;
}

/* ── Typed finalized snapshot ── */

export interface ComplianceFinalMeta {
  documentId: string;
  documentTitle: string;
  documentType: 'Safety Inspection' | 'Safety Drill';
  vessel: string;
  finalizedAt: string;
  finalizedBy: string;
  /** Base64 PDF snapshot of the document exactly as finalized. */
  pdfBase64: string;
}

export type ComplianceFinalStatus = 'InProgress' | 'Final';

/**
 * The immutable record written into a document's form JSON once it is
 * finalized. `meta` is never mutated after the fact; corrections live in
 * separately dated addenda, not here.
 */
export interface ComplianceLock {
  finalStatus: ComplianceFinalStatus;
  documentId: string;
  finalizedAt: string;
  finalizedBy: string;
  migrationDate?: string;
  /**
   * Permanent archive reference for the official PDF captured at finalization.
   * The file itself lives in the workspace Media library (the same supported
   * storage the Incident Report document uses for photographs and signatures);
   * only this short URL is stored in the record. A reopened document downloads
   * the archived file instead of regenerating it from HTML. Absent only on
   * legacy records finalized before PDF archival was wired.
   */
  pdfMediaUrl?: string;
  /**
   * SHA-256 fingerprint of the exact inspection snapshot this lock finalizes.
   * Written at finalization and checked against the archived document so a
   * retry never locks a record whose archive was built from different content
   * (an edit between upload and lock, or a stale pending archive). Absent on
   * legacy records finalized before archive-identity checks were wired.
   */
  snapshotFingerprint?: string;
}

/* ── Official letterhead document ── */

/** Palette consistent with Incidents: Calypso/Malolo/Quicksilver navy letterhead. */
const LETTERHEAD_CSS = `
  @page { size: Letter; margin: 0.6in; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { background:#fff; color:#10192b; font-family:"Helvetica Neue",Helvetica,Arial,sans-serif; font-size:11.5pt; line-height:1.5; padding:28px 34px 48px; max-width:8in; margin:0 auto; }
  .letterhead { border-bottom:2px solid #14305c; padding-bottom:14px; margin-bottom:6px; text-align:center; }
  .letterhead .company { font-family:Georgia,"Times New Roman",serif; font-size:25pt; font-weight:700; letter-spacing:0.16em; color:#0d2547; }
  .letterhead .doc-title { margin-top:6px; font-size:12pt; font-weight:700; letter-spacing:0.22em; text-transform:uppercase; color:#14305c; }
  .letterhead .company-contact { margin-top:6px; font-size:9.5pt; color:#3a4a63; }
  .document-id { text-align:center; font-size:9.5pt; letter-spacing:0.12em; color:#3a4a63; margin-top:4px; text-transform:uppercase; }
  .status-final { display:inline-block; border:1.5px solid #14305c; padding:2px 12px; font-weight:700; letter-spacing:0.18em; font-size:9.5pt; color:#14305c; }
  .identity { display:table; width:100%; border-collapse:collapse; margin:18px 0; }
  .ident-row { display:table-row; }
  .ident-cell { display:table-cell; width:50%; padding:3px 10px 3px 0; vertical-align:top; font-size:10.5pt; }
  .ident-cell .k { font-weight:700; color:#14305c; letter-spacing:0.04em; text-transform:uppercase; font-size:8.5pt; display:block; }
  .block { margin-bottom:20px; break-inside:avoid; page-break-inside:avoid; }
  .block h2 { font-family:Georgia,"Times New Roman",serif; font-size:12.5pt; font-weight:700; color:#14305c; letter-spacing:0.06em; text-transform:uppercase; border-bottom:1px solid #14305c; padding-bottom:4px; margin-bottom:10px; }
  table.grid { width:100%; border-collapse:collapse; margin-top:4px; }
  table.grid th, table.grid td { border:0.75px solid #b8c4d4; padding:5px 7px; font-size:10pt; text-align:left; vertical-align:top; }
  table.grid th { background:#eef2f7; color:#14305c; font-weight:700; letter-spacing:0.04em; }
  .note { white-space:pre-wrap; font-size:10.5pt; color:#10192b; }
  .sign-line { border-bottom:1px solid #10192b; padding-bottom:4px; margin-top:20px; font-family:Georgia,serif; font-size:15pt; font-style:italic; }
  .sign-caption { font-size:9pt; color:#3a4a63; margin-top:4px; letter-spacing:0.04em; text-transform:uppercase; }
  .certification { font-size:10pt; color:#24344d; margin-top:6px; }
  .footer { margin-top:30px; border-top:1px solid #14305c; padding-top:8px; font-size:8.5pt; color:#3a4a63; text-align:center; }
  .verdict { display:inline-flex; align-items:center; gap:6px; padding:3px 10px; border-radius:4px; font-weight:700; font-size:9.5pt; border:1px solid #cbd5e1; background:#f1f5f9; color:#475569; -webkit-print-color-adjust:exact; print-color-adjust:exact; }
  .verdict-pass { background:#15803d; border-color:#15803d; color:#ffffff; }
  .verdict-fail { background:#b91c1c; border-color:#b91c1c; color:#ffffff; }
  @media print { body { padding:0; max-width:none; } }
`;

const esc = (value: string | undefined | null): string =>
  (value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * A checklist result cell inside the archived official document. A Pass or Fail
 * answer keeps the same solid colored button the inspector selected, so the
 * locked report shows its verdicts at a glance (and prints in color).
 */
function verdictCell(value: string | undefined | null): string {
  const raw = (value ?? '').trim();
  if (!raw) return '<span class="verdict">Not recorded</span>';
  if (raw === 'Pass') return '<span class="verdict verdict-pass">&#10003; Pass</span>';
  if (raw === 'Fail') return '<span class="verdict verdict-fail">&#10005; Fail</span>';
  return esc(raw);
}

function officialNumber(vessel: string): string {
  return vesselOfficialNumber(vessel);
}

/** One identity row rendered in the letterhead identity table. */
function identity(title: string, value: string): string {
  return `<div class="ident-row"><div class="ident-cell"><span class="k">${title}</span><span class="v">${esc(value || '—')}</span></div></div>`;
}

export interface SafetyDocumentSection {
  heading: string;
  rows: Array<{ label: string; value: string }>;
}

export interface SafetyDocumentContent {
  vessel: string;
  conductedDate: string;
  conductedStamp?: string;
  responsiblePerson: string;
  crew?: string[];
  sections: SafetyDocumentSection[];
  findings: string[];
  correctiveActions: string[];
  notes: string;
  signatures: Array<{ crewMember: string; signature: string }>;
  supportingDocs?: string[];
}

export interface SafetyDocumentMeta {
  documentTitle: string;
  documentType: 'Safety Inspection' | 'Safety Drill';
  documentId: string;
  finalizedAt: string;
  finalizedBy: string;
  migrationDate?: string;
}

/**
 * Build the official Kahikolu LTD compliance document as standalone HTML.
 * Mirrors Incident Report letterhead and layout, includes every required
 * field, and ends with the Completed & Locked designation and exact lock
 * message.
 */
export function buildOfficialSafetyHtml(content: SafetyDocumentContent, meta: SafetyDocumentMeta): string {
  const official = officialNumber(content.vessel);
  const findingsRows = (content.findings.length
    ? content.findings
    : ['None recorded']).map((f) => `<li>${esc(f)}</li>`).join('');
  const correctiveRows = (content.correctiveActions.length
    ? content.correctiveActions
    : ['None recorded']).map((c) => `<li>${esc(c)}</li>`).join('');
  const crewLine = (content.crew && content.crew.filter(Boolean).length
    ? content.crew.filter(Boolean).map((c) => esc(c)).join(', ')
    : '—');
  const sectionHtml = content.sections.map((section) => {
    const rows = section.rows.map((row) => `<tr><td>${esc(row.label)}</td><td>${verdictCell(row.value)}</td></tr>`).join('');
    return `<div class="block"><h2>${esc(section.heading)}</h2><table class="grid"><thead><tr><th>Item</th><th>Result</th></tr></thead><tbody>${rows}</tbody></table></div>`;
  }).join('');
  const signatureHtml = content.signatures.length
    ? content.signatures.map((s) => `<div><div class="sign-line">${esc(s.signature || '')}</div><div class="sign-caption">${esc(s.crewMember || 'Crew member')} · ${esc(content.conductedDate)}</div></div>`).join('')
    : '<div class="note">No signatures recorded at finalization.</div>';
  const supportHtml = (content.supportingDocs && content.supportingDocs.length)
    ? `<div class="block"><h2>Supporting Documentation</h2><ul>${content.supportingDocs.map((d) => `<li>${esc(d)}</li>`).join('')}</ul></div>`
    : '';

  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(meta.documentTitle)} — ${esc(meta.documentId)}</title><style>${LETTERHEAD_CSS}</style></head><body>
<header class="letterhead">
  <div class="company">${KAHIKOLU_COMPANY_NAME}</div>
  <div class="doc-title">${esc(meta.documentTitle)}</div>
  ${official ? `<div class="company-contact">USCG Official No. ${esc(official)}</div>` : ''}
  <div class="document-id">Document ID: ${esc(meta.documentId)}</div>
</header>
<div style="text-align:center; margin:10px 0 16px;"><span class="status-final">COMPLETED &amp; LOCKED</span></div>
<div class="identity">
  ${identity('Vessel', content.vessel)}
  ${identity('Date conducted', content.conductedDate)}
  ${identity('Date / time conducted', content.conductedStamp || content.conductedDate)}
  ${identity('Responsible personnel', content.responsiblePerson)}
  ${identity('Participating crew', crewLine)}
  ${identity('Finalized (HST)', hstStamp(meta.finalizedAt))}
  ${identity('Finalized by', meta.finalizedBy)}
  ${meta.migrationDate ? identity('Migrated to locked archive', hstStamp(meta.migrationDate)) : ''}
</div>
${sectionHtml}
<div class="block"><h2>Findings &amp; Deficiencies</h2><ul>${findingsRows}</ul></div>
<div class="block"><h2>Corrective Actions</h2><ul>${correctiveRows}</ul></div>
<div class="block"><h2>Additional Notes</h2><div class="note">${esc(content.notes || 'No additional notes')}</div></div>
${supportHtml}
<div class="block"><h2>Signatures &amp; Acknowledgments</h2>${signatureHtml}</div>
<div class="certification">${esc(OFFICIAL_LOCK_MESSAGE)}</div>
<div class="footer">${esc(meta.documentType)} · ${esc(meta.documentId)} · Finalized ${hstStamp(meta.finalizedAt)}</div>
</body></html>`;
}

/** Build the official HTML and produce its permanent PDF snapshot as base64. */
export async function buildOfficialSafetyPdf(content: SafetyDocumentContent, meta: Omit<SafetyDocumentMeta, 'documentId'> & { documentId: string }): Promise<string> {
  const html = buildOfficialSafetyHtml(content, meta);
  return safetyHtmlToPdfBase64(html);
}

/**
 * Turn a raw base64 PDF (no data-URI prefix) into a `File` ready for `uploadFile`,
 * so the archived document can be stored permanently in the workspace Media
 * library and a later reopen downloads it instead of regenerating it.
 */
export function pdfBase64ToFile(pdfBase64: string, fileName: string): File {
  const bytes = Uint8Array.from(atob(pdfBase64), (c) => c.charCodeAt(0));
  return new File([bytes], fileName, { type: 'application/pdf' });
}

/** A stable archive filename for one finalized compliance document. */
export function buildPdfFileName(vessel: string, documentId: string): string {
  const vesselPart = (vessel || 'Vessel').trim().replace(/[^A-Za-z0-9]+/g, '-') || 'Vessel';
  return `${vesselPart}-Safety-Inspection-${documentId}.pdf`;
}

/**
 * SHA-256 fingerprint of a finalized snapshot, derived from its exact HTML and
 * the stable document id. The finalized instant is deliberately EXCLUDED so the
 * identity is stable across retries: a retry that regenerates the same
 * inspection produces the same fingerprint and correctly reuses the pending
 * archive instead of uploading a duplicate. A content edit changes the HTML,
 * changes the fingerprint, and invalidates any stale archive. Falls back to a
 * stable FNV-1a over the same payload when WebCrypto is unavailable.
 */
export async function snapshotFingerprint(html: string, documentId: string): Promise<string> {
  const payload = `${documentId}\n${html}`;
  try {
    const bytes = new TextEncoder().encode(payload);
    const hash = await crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash)).map((byte) => byte.toString(16).padStart(2, '0')).join('');
  } catch {
    // No WebCrypto (insecure context): fall back to a deterministic non-secret
    // FNV-1a over the same payload. Identity is still tied to document id +
    // content, which is all the archive check needs.
    let hash = 0x811c9dc5;
    for (let i = 0; i < payload.length; i++) {
      hash ^= payload.charCodeAt(i);
      hash = Math.imul(hash, 0x01000193);
    }
    return (hash >>> 0).toString(16).padStart(8, '0');
  }
}

/**
 * Fetch an archived PDF from its permanent Media URL and confirm it is a
 * non-empty, readable PDF. Throws a descriptive error when it is unreachable,
 * returns a non-OK status, or does not carry the PDF signature, so a caller
 * can refuse to lock a record whose permanent document cannot be read back.
 */
export async function verifyArchivedPdf(url: string): Promise<void> {
  let res: Response;
  try {
    res = await fetch(url);
  } catch {
    throw new Error('The archived official document could not be reached.');
  }
  if (!res.ok) {
    throw new Error(`The archived official document could not be loaded (${res.status}).`);
  }
  const blob = await res.blob();
  if (blob.size === 0) {
    throw new Error('The archived official document is empty.');
  }
  const signature = await blob.slice(0, 5).arrayBuffer();
  const bytes = new Uint8Array(signature);
  // "%PDF-" is the required header for every PDF file.
  const isPdf =
    bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46 && bytes[4] === 0x2d;
  if (!isPdf) {
    throw new Error('The archived official document is not a readable PDF.');
  }
}
