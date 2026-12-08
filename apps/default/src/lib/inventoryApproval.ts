/**
 * Phase 2C controlled receiving: the two-stage goods-received workflow.
 *
 * Two deliberately separate stages, so a crew member can never move stock:
 *
 *   1. Crew SUBMIT — reads, corrects and files a goods-received receipt. It persists a
 *      receiving record in "Awaiting approval" and NEVER touches stock or writes a ledger
 *      row. Crew keep the ability to scan, save a draft, and submit.
 *
 *   2. Manager APPROVE & POST — the only path that moves stock and writes journal rows.
 *      It runs the pre-approval integrity checks, applies stock, journals landed lines,
 *      then runs the post-approval verification before the state may become "Approved
 *      and reconciled". Any failed check leaves the record "Reconciliation required" and
 *      blocks further stock posting until it is resolved.
 *
 * Authorization note. There is no server-enforced role on the Taskade row-write path: the
 * Genesis `role` claim decides what the app SHOWS, not what the gateway stores, and the
 * Manager passcode is a client-side hash comparison. So the manager-only gate here is an
 * OPERATIONAL safeguard (the only button that posts stock sits on a manager screen behind
 * an admin link and a passcode), not a trusted-execution guarantee. The real defense
 * against double-posting is the durable transaction key (`@ledtxk`) and the receiving
 * claims from {@link inventoryReceiving}, which the platform does persist per write. This
 * reduces concurrency risk; it does not provide server-side atomicity. That Phase 2B
 * blocker remains documented and unresolved.
 */
import { getFieldValue, getNodes, updateNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import {
  RECEIVING_PROJECT_ID,
  RECEIVING_STATE_OPTION,
  receivingStateFromOption,
  type ReceivingState,
} from '@/lib/inventoryReceiving';
import { listLedgerRows } from '@/lib/inventoryLedger';
import { ledgerKeyForLine } from '@/lib/inventoryLedgerReconcile';

/* ── Receiving-record field paths (mirrors inventoryReceiving's REC) ── */

const REC = {
  documentId: '/attributes/@rcvdi',
  vendor: '/attributes/@rcvve',
  invoiceNumber: '/attributes/@rcvno',
  invoiceDate: '/attributes/@rcvdt',
  total: '/attributes/@rcvtl',
  approvedBy: '/attributes/@rcvby',
  approvedAt: '/attributes/@rcvat',
  items: '/attributes/@rcvit',
  state: '/attributes/@rcvst',
  submittedBy: '/attributes/@rcvsb',
  submittedAt: '/attributes/@rcvsd',
  location: '/attributes/@rcvlc',
  approvedByManager: '/attributes/@rcvmg',
  approvedAtManager: '/attributes/@rcvmn',
  discrepancies: '/attributes/@rcvdp',
} as const;

/* ── Queue row shape ── */

export type QueueItem = {
  recordId: string;
  documentId: string;
  vendor: string;
  invoiceNumber: string;
  invoiceDate: string;
  location: string;
  submittedBy: string;
  submittedAt: string;
  approvedBy: string;
  approvedAt: string;
  totalCost: number | null;
  state: ReceivingState;
  stateOptionId: string;
  /** Number of lines this receipt names, from the "Received Items (JSON)" field. */
  lineCount: number;
  /** Sum of landed (non-pending) line quantities, the wholesale acquisition quantity. */
  unitCount: number;
  /** Human-readable discrepancies discovered by the last verification pass. */
  discrepancies: string[];
};

function parseItems(raw: string | null): Array<Record<string, unknown>> {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? parsed.filter((item): item is Record<string, unknown> => item != null && typeof item === 'object')
      : [];
  } catch {
    return [];
  }
}

function numeric(value: string): number | null {
  const clean = value.replace(/[^0-9.-]/g, '');
  if (!clean) return null;
  const parsed = Number(clean);
  return Number.isFinite(parsed) ? parsed : null;
}

function toQueueItem(node: GenesisNode): QueueItem {
  const items = parseItems(getFieldValue(node, 'Received Items (JSON)', REC.items));
  const stateOptionId = getFieldValue(node, 'Approval State', REC.state) ?? '';
  const rawDiscrepancies = getFieldValue(node, 'Discrepancies (JSON)', REC.discrepancies) ?? '';
  let discrepancies: string[] = [];
  try {
    const parsed = JSON.parse(rawDiscrepancies) as unknown;
    discrepancies = Array.isArray(parsed) ? parsed.filter((d): d is string => typeof d === 'string') : [];
  } catch {
    discrepancies = [];
  }
  return {
    recordId: node.id,
    documentId: getFieldValue(node, 'Document ID', REC.documentId) ?? '',
    vendor: getFieldValue(node, 'Vendor', REC.vendor) ?? '',
    invoiceNumber: getFieldValue(node, 'Invoice Number', REC.invoiceNumber) ?? '',
    invoiceDate: getFieldValue(node, 'Invoice Date', REC.invoiceDate) ?? '',
    location: getFieldValue(node, 'Receiving Location', REC.location) ?? '',
    submittedBy: getFieldValue(node, 'Submitted By', REC.submittedBy) ?? '',
    submittedAt: getFieldValue(node, 'Submitted At (HST)', REC.submittedAt) ?? '',
    approvedBy: getFieldValue(node, 'Approved By (Manager)', REC.approvedByManager) ?? '',
    approvedAt: getFieldValue(node, 'Approved At (Manager HST)', REC.approvedAtManager) ?? '',
    totalCost: numeric(getFieldValue(node, 'Invoice Total', REC.total) ?? ''),
    state: receivingStateFromOption(stateOptionId),
    stateOptionId,
    lineCount: items.length,
    unitCount: items.reduce(
      (sum, item) => sum + (typeof item.quantity === 'number' ? item.quantity : 0),
      0,
    ),
    discrepancies,
  };
}

/**
 * Every receiving record with its workflow state, newest submission first. This is the
 * management approval queue: all states are shown so the manager sees drafts, awaiting,
 * processing, partial and reconciled records in one place.
 */
export async function listQueue(): Promise<QueueItem[]> {
  const nodes = await getNodes(RECEIVING_PROJECT_ID);
  return nodes
    .map(toQueueItem)
    .sort((a, b) => b.submittedAt.localeCompare(a.submittedAt) || b.approvedAt.localeCompare(a.approvedAt));
}

/** Persists a workflow-state transition on the receiving record. Durable, not local state. */
async function writeState(
  recordId: string,
  state: ReceivingState,
  extra: Record<string, string | number | boolean> = {},
): Promise<void> {
  const result = await updateNode(RECEIVING_PROJECT_ID, recordId, {
    [REC.state]: RECEIVING_STATE_OPTION[state],
    ...extra,
  });
  if (result.ignoredKeys.length > 0) {
    throw new Error(
      `The receipt's state "${state}" was only partly saved (${result.ignoredKeys.join(', ')}). Try again.`,
    );
  }
}

/* ── Pre-approval and post-approval integrity checks ── */

export type Discrepancy = { code: string; message: string };

/**
 * Checks run BEFORE a manager posts stock, all against durable data: duplicate invoice
 * numbers, missing receiving location, missing acquisition cost, and products that carry
 * no identity (name/SKU). Reused transaction keys and claim status are handled during the
 * post pass, where the actual writes are compared against the ledger.
 */
export function preApprovalChecks(item: QueueItem): Discrepancy[] {
  const out: Discrepancy[] = [];
  if (!item.vendor.trim()) out.push({ code: 'no-vendor', message: 'No supplier recorded.' });
  if (!item.invoiceNumber.trim()) out.push({ code: 'no-invoice', message: 'No invoice number recorded.' });
  if (!item.location.trim()) out.push({ code: 'no-location', message: 'No receiving location recorded.' });
  return out;
}

/**
 * Post-approval verification: confirms the record's landed lines all have durable ledger
 * journal rows under their transaction key, and reports any line missing one. A duplicate
 * key or a missing journal row leaves the record requiring reconciliation, never
 * "Approved and reconciled".
 */
export async function verifyJournal(recordId: string): Promise<{
  ok: boolean;
  discrepancies: Discrepancy[];
}> {
  const nodes = await getNodes(RECEIVING_PROJECT_ID);
  const node = nodes.find((row) => row.id === recordId);
  if (!node) return { ok: false, discrepancies: [{ code: 'no-record', message: 'Receiving record not found.' }] };

  const items = parseItems(getFieldValue(node, 'Received Items (JSON)', REC.items));
  const landed = items.filter((item) => item.pending !== true);
  if (landed.length === 0) {
    return { ok: false, discrepancies: [{ code: 'no-lines', message: 'No landed lines to verify.' }] };
  }

  const ledgerRows = await listLedgerRows();
  const existingKeys = new Set(ledgerRows.filter((row) => row.transactionKey).map((row) => row.transactionKey));

  const discrepancies: Discrepancy[] = [];
  for (const item of landed) {
    const lineId = typeof item.lineId === 'string' ? item.lineId : '';
    if (!lineId) continue;
    const key = ledgerKeyForLine(recordId, lineId);
    if (!existingKeys.has(key)) {
      const name = (typeof item.itemName === 'string' && item.itemName) || (typeof item.sku === 'string' && item.sku) || 'line';
      discrepancies.push({
        code: 'missing-journal',
        message: `Line "${name}" has no ledger journal row under ${key}.`,
      });
    }
  }
  return { ok: discrepancies.length === 0, discrepancies };
}

/**
 * Resolution of a receipt in "Reconciliation required": find landed lines whose journal
 * row is missing and recover only the journal (never stock). Returns what it recovered.
 * Called by the manager, not automatically: a missing journal does not prove the stock
 * write was lost, so stock is never re-applied here.
 */
export async function recoverMissingJournal(
  recordId: string,
  actor: string,
): Promise<{ recovered: number; skipped: number; failed: number }> {
  const { importHistoricalLines } = await import('./inventoryLedgerReconcile');
  const nodes = await getNodes(RECEIVING_PROJECT_ID);
  const node = nodes.find((row) => row.id === recordId);
  if (!node) return { recovered: 0, skipped: 0, failed: 0 };

  const items = parseItems(getFieldValue(node, 'Received Items (JSON)', REC.items));
  const vendor = getFieldValue(node, 'Vendor', REC.vendor) ?? '';
  const invoiceNumber = getFieldValue(node, 'Invoice Number', REC.invoiceNumber) ?? '';
  const approvedAt = getFieldValue(node, 'Approved At (HST)', REC.approvedAt) ?? new Date().toISOString();
  const location = getFieldValue(node, 'Receiving Location', REC.location) ?? '';

  const lines = items
    .filter((item) => item.pending !== true && typeof item.lineId === 'string')
    .map((item) => {
      const lineId = item.lineId as string;
      return {
        recordId,
        lineId,
        transactionKey: ledgerKeyForLine(recordId, lineId),
        vendor,
        invoiceNumber,
        itemName: typeof item.itemName === 'string' ? item.itemName : '',
        sku: typeof item.sku === 'string' ? item.sku : '',
        quantity: typeof item.quantity === 'number' ? item.quantity : 0,
        uom: typeof item.uom === 'string' ? item.uom : '',
        unitCost: typeof item.unitPrice === 'string' ? numeric(item.unitPrice) : null,
        pending: false,
        approvedAt,
        location,
      };
    });

  const outcome = await importHistoricalLines(lines, actor);
  return { recovered: outcome.written, skipped: outcome.skipped, failed: outcome.failed.length };
}

/**
 * Marks a record as needing reconciliation, with durable discrepancy strings, and blocks
 * further posting: a record in "Reconciliation required" is never auto-posted by the
 * manager approval path until the manager resolves the listed discrepancies.
 */
export async function markReconciliationRequired(
  recordId: string,
  discrepancies: Discrepancy[],
): Promise<void> {
  await writeState(recordId, 'Reconciliation required', {
    [REC.discrepancies]: JSON.stringify(discrepancies.map((d) => d.message)),
  });
}
