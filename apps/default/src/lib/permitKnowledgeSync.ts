/**
 * permitKnowledgeSync.ts
 *
 * Keeps the "Vessel Permit Documents — Live Registry" knowledge project
 * in sync with whatever the manager adds/edits/deletes on the Permit
 * Documents page.  The agent reads this project as a knowledge source,
 * so every change here is immediately visible to it.
 *
 * Strategy
 * --------
 * Each PermitDoc gets ONE node in the knowledge project whose title is a
 * human-readable summary the agent can parse.  We store the original
 * PermitDoc id as a prefix so we can find and update/delete the right
 * node later without keeping extra state.
 *
 * Node title format:
 *   [PDOC:<permitDocId>] <vessel> | <docName> | Expires: <date> | No: <permitNo> | URL: <url>
 *
 * The node description (/attributes/note) contains a longer natural-language
 * paragraph for richer agent context.
 */

const KB_PROJECT_ID = '7ZUvNcPNJFXqWQmG';
const SECTION_PARENT_ID = 'a1b2c3d4-0001-4000-8000-000000000009'; // "Current Permit Documents" heading
const API_BASE = `/api/taskade/projects/${KB_PROJECT_ID}/nodes`;
const PREFIX = '[PDOC:';

// ─── Helpers ──────────────────────────────────────────────────────────────────

export interface PermitDocLike {
  id: string;
  vessel: string;
  docName: string;
  expiryDate: string;
  permitNo?: string;
  driveUrl?: string;
}

function fmtDate(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  } catch {
    return iso;
  }
}

function daysUntil(iso: string): number {
  const now = new Date(); now.setHours(0, 0, 0, 0);
  const d = new Date(iso); d.setHours(0, 0, 0, 0);
  return Math.round((d.getTime() - now.getTime()) / 86_400_000);
}

function statusLabel(days: number): string {
  if (days < 0) return `EXPIRED ${Math.abs(days)} days ago`;
  if (days === 0) return 'EXPIRES TODAY';
  if (days <= 30) return `EXPIRES SOON — ${days} days remaining`;
  if (days <= 90) return `Expiring in ${days} days`;
  return `Valid — ${days} days remaining`;
}

/** Build the short title stored in /text */
function buildTitle(doc: PermitDocLike): string {
  const parts = [
    `${PREFIX}${doc.id}]`,
    doc.vessel,
    doc.docName,
    `Expires: ${fmtDate(doc.expiryDate)}`,
  ];
  if (doc.permitNo) parts.push(`No: ${doc.permitNo}`);
  if (doc.driveUrl) parts.push(`URL: ${doc.driveUrl}`);
  return parts.join(' | ');
}

/** Build the rich description stored in /attributes/note */
function buildNote(doc: PermitDocLike): string {
  const days = daysUntil(doc.expiryDate);
  const lines = [
    `Vessel: ${doc.vessel}`,
    `Document: ${doc.docName}`,
    `Expiry Date: ${fmtDate(doc.expiryDate)} (${statusLabel(days)})`,
  ];
  if (doc.permitNo) lines.push(`Permit / Doc Number: ${doc.permitNo}`);
  if (doc.driveUrl) lines.push(`Document URL: ${doc.driveUrl}`);
  lines.push('');
  lines.push(
    `This document was added to the Calypso Safety Portal permit tracker by the operations team. ` +
    `${days < 0 ? `It is currently EXPIRED — the operations team should renew it immediately.` : days <= 30 ? `It is expiring very soon and should be renewed urgently.` : `It is currently valid.`}`
  );
  return lines.join('\n');
}

// ─── Read helpers ─────────────────────────────────────────────────────────────

interface KbNode { id: string; text: string; }

async function fetchKbNodes(): Promise<KbNode[]> {
  const res = await fetch(API_BASE);
  if (!res.ok) return [];
  const data = await res.json();
  const nodes: Array<{ id: string; fieldValues: { '/text'?: string }; parentId: string | null }> =
    data?.payload?.nodes ?? [];
  // Only look at nodes that are children of our section heading
  return nodes
    .filter(n => n.parentId === SECTION_PARENT_ID)
    .map(n => ({ id: n.id, text: n.fieldValues['/text'] ?? '' }));
}

/** Find the kb node id for a given permitDoc id */
async function findKbNodeId(permitDocId: string): Promise<string | null> {
  const nodes = await fetchKbNodes();
  const marker = `${PREFIX}${permitDocId}]`;
  const found = nodes.find(n => n.text.startsWith(marker));
  return found?.id ?? null;
}

// ─── Public API ───────────────────────────────────────────────────────────────

/**
 * Called after a new permit document is added.
 * Creates a new knowledge node under the "Current Permit Documents" section.
 */
export async function kbAddDoc(doc: PermitDocLike): Promise<void> {
  try {
    await fetch(API_BASE, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        parentId: SECTION_PARENT_ID,
        '/text': buildTitle(doc),
        '/attributes/note': buildNote(doc),
      }),
    });
  } catch {
    // Non-fatal — don't block the main flow
  }
}

/**
 * Called after a permit document is edited.
 * Finds the existing knowledge node and updates it in place.
 */
export async function kbUpdateDoc(doc: PermitDocLike): Promise<void> {
  try {
    const nodeId = await findKbNodeId(doc.id);
    if (!nodeId) {
      // Node not found — create it instead (handles edge cases)
      await kbAddDoc(doc);
      return;
    }
    await fetch(`${API_BASE}/${nodeId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        '/text': buildTitle(doc),
        '/attributes/note': buildNote(doc),
      }),
    });
  } catch {
    // Non-fatal
  }
}

/**
 * Called after a permit document is deleted.
 * Finds and removes the corresponding knowledge node.
 */
export async function kbDeleteDoc(permitDocId: string): Promise<void> {
  try {
    const nodeId = await findKbNodeId(permitDocId);
    if (!nodeId) return;
    await fetch(`${API_BASE}/${nodeId}`, { method: 'DELETE' });
  } catch {
    // Non-fatal
  }
}
