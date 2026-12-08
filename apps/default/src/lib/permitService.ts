/**
 * Permit Service
 * Fetches live permit/document nodes from the Vessel Permit Documents project
 * and formats a structured answer directly — no external AI call needed.
 */

import axios from 'axios';

const PERMIT_PROJECT_ID = '7ZUvNcPNJFXqWQmG';
const PERMIT_API = `/api/taskade/projects/${PERMIT_PROJECT_ID}/nodes`;

// ─── Types ──────────────────────────────────────────────────────────────────

interface RawNode {
  id: string;
  parentId: string | null;
  fieldValues: {
    '/text'?: string;
    '/attributes/note'?: string;
  };
}

// ─── Permit keyword detection ────────────────────────────────────────────────
// IMPORTANT: This must be VERY specific to avoid hijacking normal questions.
// Only intercept when the user is clearly asking about vessel permits, licenses,
// certificates-of-inspection, or document expiry status — NOT generic uses of
// words like "document", "valid", "expired", "certificate", etc.

// Phrases that strongly signal a permit/document-status question
const STRONG_PERMIT_PHRASES = [
  'permit status', 'permit document', 'vessel permit', 'vessel document',
  'vessel license', 'vessel registration', 'vessel cert',
  'permit expir', 'license expir', 'certificate expir',
  'show me the permit', 'show permits', 'show the permit',
  'check permit', 'check permits', 'check the permit',
  'permit registry', 'document registry', 'permit list',
  'certificate of inspection', 'coi prep', 'coi check', 'coi status',
  'cod status', 'cod expir',
  'mooring permit', 'harbor permit', 'harbour permit',
  'uscg certificate', 'uscg inspection', 'uscg doc',
  'renewal status', 'renewal date', 'up to date',
  'what permits', 'which permits', 'all permits',
  'current permit', 'current permits', 'current cert',
  'permit and cert', 'permits and cert',
  'document expir', 'docs expir',
  'on file',
];

// Only match if the question contains one of these specific multi-word phrases
export function isPermitQuestion(text: string): boolean {
  const lower = text.toLowerCase();
  return STRONG_PERMIT_PHRASES.some(phrase => lower.includes(phrase));
}

// ─── Fetch raw nodes ─────────────────────────────────────────────────────────

async function fetchPermitNodes(): Promise<RawNode[]> {
  const res = await axios.get(PERMIT_API);
  const data = res.data;
  // API returns { ok: true, payload: { nodes: [...] } }
  return data?.payload?.nodes ?? [];
}


// ─── Date helpers ─────────────────────────────────────────────────────────────

function daysFromNow(dateStr: string): number | null {
  const d = new Date(dateStr.trim());
  if (isNaN(d.getTime())) return null;
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function statusEmoji(days: number | null): string {
  if (days === null) return '📄';
  if (days < 0) return '🔴';
  if (days <= 90) return '⚠️';
  return '✅';
}

function expiryLabel(days: number | null): string {
  if (days === null) return '';
  if (days < 0) return ' — **EXPIRED** ' + Math.abs(days) + ' days ago';
  if (days === 0) return ' — **EXPIRES TODAY**';
  if (days <= 90) return ' — expires in **' + days + ' days**';
  return ' — expires in ' + days + ' days';
}

function childrenOf(nodes: RawNode[], id: string): RawNode[] {
  return nodes.filter(n => n.parentId === id);
}

function renderPermitEntry(lines: string[], title: string, note: string, children: RawNode[]) {
  if (!title) return;

  const combined = title + ' ' + note;
  const expiryMatch = combined.match(
    /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:tember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)[.\s,]+\d{1,2}[,.\s]+\d{4}\b|\b\d{1,2}[\/\-]\d{1,2}[\/\-]\d{2,4}\b|\b\d{4}[\/\-]\d{1,2}[\/\-]\d{1,2}\b/i
  );

  const days = expiryMatch ? daysFromNow(expiryMatch[0]) : null;
  lines.push(statusEmoji(days) + ' **' + title + '**' + expiryLabel(days));
  if (note) lines.push('   _' + note + '_');
  for (const child of children) {
    const ct = (child.fieldValues['/text'] ?? '').trim();
    if (ct) lines.push('   • ' + ct);
  }
}

function formatPermitAnswer(nodes: RawNode[]): string {
  const sectionNode = nodes.find(
    n => n.parentId === null && (n.fieldValues['/text'] ?? '').toLowerCase().includes('current permit')
  );

  const permitNodes = sectionNode
    ? childrenOf(nodes, sectionNode.id)
    : nodes.filter(n => n.parentId !== null);

  if (permitNodes.length === 0) {
    return 'No permit documents are currently listed in the registry. Please check the Permit Documents page directly.';
  }

  const lines: string[] = ['**📋 Vessel Permit Documents — Live Registry**\n'];
  const vesselNames = ['calypso', 'quicksilver', 'malolo'];

  for (const permit of permitNodes) {
    const title = (permit.fieldValues['/text'] ?? '').trim();
    const note = (permit.fieldValues['/attributes/note'] ?? '').trim();
    const children = childrenOf(nodes, permit.id);
    const titleLower = title.toLowerCase();
    const isVesselHeader =
      children.length > 0 &&
      vesselNames.some(v => titleLower === v || titleLower.startsWith(v + ' '));

    if (isVesselHeader) {
      lines.push('\n### 🚢 ' + title);
      for (const child of children) {
        const ct = (child.fieldValues['/text'] ?? '').trim();
        const cn = (child.fieldValues['/attributes/note'] ?? '').trim();
        renderPermitEntry(lines, ct, cn, childrenOf(nodes, child.id));
      }
    } else {
      renderPermitEntry(lines, title, note, children);
    }
  }

  lines.push('\n_Data sourced live from the Vessel Permit Documents registry._');
  return lines.join('\n');
}

// ─── Main export ─────────────────────────────────────────────────────────────

/**
 * Fetch live permit data and return a formatted markdown answer.
 * Parses node structure directly — no external API call needed.
 */
export async function answerPermitQuestion(_userQuestion: string): Promise<string> {
  const nodes = await fetchPermitNodes();
  return formatPermitAnswer(nodes);
}
