/**
 * Ledger reconciliation for goods-received records.
 *
 * Two jobs, both read-only until the owner approves:
 *
 *   1. Historical reconciliation — find approved receiving records whose landed lines have
 *      no matching perpetual-ledger journal row, preview what importing them would add
 *      (products, quantities, wholesale costs, missing info, duplicates, a total purchase
 *      value), and, only after management approval, journal them WITHOUT increasing stock.
 *      Historical purchases are never proof of current on-hand inventory, and an import must
 *      never double a quantity against a later opening balance.
 *
 *   2. Ledger integrity — the running discrepancy view: approved receipts missing journal
 *      rows, duplicate transaction keys, pending journal writes, missing acquisition costs,
 *      unmatched products, and stock-vs-ledger drift. A material unresolved discrepancy in a
 *      reporting period blocks certification.
 *
 * Nothing here changes stock. Journaling writes only ledger rows, idempotently by
 * `<recordId>:<lineId>`, so a re-import or a retry never posts the same transaction twice.
 */
import {
  getFieldValue,
  getNodes,
} from '@/lib/genesis-data';
import {
  appendLedgerEntry,
  findLedgerRowByKey,
  listLedgerRows,
  type LedgerRow,
} from '@/lib/inventoryLedger';
import { RECEIVING_PROJECT_ID, locationNameForOption } from '@/lib/inventoryReceiving';

/* ── Reconciliation row shapes ── */

export type ReceiptLine = {
  lineId: string;
  stockId: string;
  catalogId: string;
  itemName: string;
  sku: string;
  quantity: number;
  unitPrice: string;
  uom: string;
  pending: boolean;
  journaled: boolean;
  locationOptionId?: string;
};

export type ApprovedReceipt = {
  recordId: string;
  documentId: string;
  vendor: string;
  invoiceNumber: string;
  invoiceDate: string;
  approvedAt: string;
  approvedBy: string;
  location: string;
  items: ReceiptLine[];
};

/** A line of one approved receipt whose ledger journal is missing or not durable. */
export type MissingJournal = {
  recordId: string;
  lineId: string;
  transactionKey: string;
  vendor: string;
  invoiceNumber: string;
  itemName: string;
  sku: string;
  quantity: number;
  uom: string;
  /** Wholesale unit cost as read from the line, null when absent/unparsable. */
  unitCost: number | null;
  /** True when the line landed but its journal write never stuck (pending recovery). */
  pending: boolean;
  /** The original receiving timestamp (HST) from the receipt, for faithful journaling. */
  approvedAt: string;
  /** The original receiving location name, preserved verbatim on historical import. */
  location: string;
};

export type DuplicateKey = {
  transactionKey: string;
  count: number;
  itemName: string;
  reference: string;
};

export type ReconciliationResult = {
  approvedReceipts: ApprovedReceipt[];
  /** Landed receipt lines whose journal row is missing (or not durable). */
  missing: MissingJournal[];
  /** Ledger rows sharing a transaction key, i.e. material duplicates. */
  duplicates: DuplicateKey[];
  /** Landed lines still pending journal recovery. */
  pending: MissingJournal[];
  /** Landed lines with no wholesale acquisition cost. */
  missingCost: MissingJournal[];
  /** Landed lines whose product/SKU is unmatched (no item identity). */
  unmatched: MissingJournal[];
  /** Distinct transaction keys already on the ledger (for dedupe on import). */
  existingKeys: Set<string>;
  /** Total wholesale value of the missing (importable) lines that carry a known cost. */
  importValue: number;
  /** Count of importable missing lines with no known cost (never valued as zero). */
  importUnpriced: number;
};

function parseItems(raw: string | null): ReceiptLine[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown[];
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is Record<string, unknown> =>
          typeof item === 'object' && item != null && typeof (item as Record<string, unknown>).lineId === 'string',
      )
      .map((item) => ({
        lineId: String(item.lineId),
        stockId: typeof item.stockId === 'string' ? item.stockId : '',
        catalogId: typeof item.catalogId === 'string' ? item.catalogId : '',
        itemName: typeof item.itemName === 'string' ? item.itemName : '',
        sku: typeof item.sku === 'string' ? item.sku : '',
        quantity: typeof item.quantity === 'number' ? item.quantity : 0,
        unitPrice: typeof item.unitPrice === 'string' ? item.unitPrice : '',
        uom: typeof item.uom === 'string' ? item.uom : '',
        pending: item.pending === true,
        journaled: item.journaled === true,
        locationOptionId: typeof item.locationOptionId === 'string' ? item.locationOptionId : undefined,
      }));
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

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

/** Every approved receiving record, oldest first, with its lines. */
export async function listApprovedReceipts(): Promise<ApprovedReceipt[]> {
  const nodes = await getNodes(RECEIVING_PROJECT_ID);
  const out: ApprovedReceipt[] = [];
  for (const node of nodes) {
    const items = parseItems(getFieldValue(node, 'Received Items (JSON)', '/attributes/@rcvit'));
    if (items.length === 0) continue;
    out.push({
      recordId: node.id,
      documentId: getFieldValue(node, 'Document ID', '/attributes/@rcvdi') ?? '',
      vendor: getFieldValue(node, 'Supplier', '/attributes/@rcvve') ?? '',
      invoiceNumber: getFieldValue(node, 'Invoice Number', '/attributes/@rcvno') ?? '',
      invoiceDate: getFieldValue(node, 'Invoice Date', '/attributes/@rcvdt') ?? '',
      approvedAt: getFieldValue(node, 'Approved At (HST)', '/attributes/@rcvat') ?? '',
      approvedBy: getFieldValue(node, 'Approved By', '/attributes/@rcvby') ?? '',
      location:
        (items.find((item) => item.locationOptionId)?.locationOptionId &&
          locationNameForOption(items.find((item) => item.locationOptionId)!.locationOptionId!)) ||
        'the location this invoice was received into',
      items,
    });
  }
  return out.sort((a, b) => a.approvedAt.localeCompare(b.approvedAt));
}

/** The durable transaction key for a receipt line. */
export function ledgerKeyForLine(recordId: string, lineId: string): string {
  return `${recordId}:${lineId}`;
}

/**
 * The full reconciliation picture. Read-only: computes missing journals, duplicates,
 * pending writes, missing costs and unmatched products, plus the value an import would
 * add. Never writes stock.
 */
export async function reconcileReceipts(): Promise<ReconciliationResult> {
  const [receipts, ledgerRows] = await Promise.all([listApprovedReceipts(), listLedgerRows()]);

  const existingKeys = new Set<string>();
  const keyCount = new Map<string, LedgerRow[]>();
  for (const row of ledgerRows) {
    if (!row.transactionKey) continue;
    existingKeys.add(row.transactionKey);
    const bucket = keyCount.get(row.transactionKey) ?? [];
    bucket.push(row);
    keyCount.set(row.transactionKey, bucket);
  }

  const missing: MissingJournal[] = [];
  const pending: MissingJournal[] = [];
  const missingCost: MissingJournal[] = [];
  const unmatched: MissingJournal[] = [];

  for (const receipt of receipts) {
    for (const item of receipt.items) {
      if (item.pending) continue; // not landed yet, no journal owed
      const txnKey = ledgerKeyForLine(receipt.recordId, item.lineId);
      const unitCost = numeric(item.unitPrice);
      const entry: MissingJournal = {
        recordId: receipt.recordId,
        lineId: item.lineId,
        transactionKey: txnKey,
        vendor: receipt.vendor,
        invoiceNumber: receipt.invoiceNumber,
        itemName: item.itemName,
        sku: item.sku,
        quantity: item.quantity,
        uom: item.uom,
        unitCost,
        pending: false,
        approvedAt: receipt.approvedAt,
        location: (item.locationOptionId && locationNameForOption(item.locationOptionId)) || receipt.location,
      };

      const hasJournal = existingKeys.has(txnKey);
      if (!hasJournal) missing.push(entry);

      /* A landed line without a durable journal row is a pending write, whether the flag was
         saved or the write simply never stuck. */
      if (!item.journaled && !hasJournal) pending.push({ ...entry, pending: true });
      else if (!item.journaled && hasJournal) {
        /* Journal row exists but the record flag was not saved: durable but flagged for a
           safe retry pass to settle the marker. Count it as pending-marker only. */
        pending.push({ ...entry, pending: true });
      }

      if (unitCost == null) missingCost.push(entry);
      if (!item.itemName.trim() && !item.sku.trim()) unmatched.push(entry);
    }
  }

  const duplicates: DuplicateKey[] = [];
  for (const [key, rows] of keyCount.entries()) {
    if (rows.length > 1) {
      duplicates.push({
        transactionKey: key,
        count: rows.length,
        itemName: rows[0].itemName,
        reference: rows[0].reference,
      });
    }
  }

  let importValue = 0;
  let importUnpriced = 0;
  for (const entry of missing) {
    if (entry.unitCost == null) importUnpriced += 1;
    else importValue += round(entry.unitCost * Math.abs(entry.quantity));
  }

  return {
    approvedReceipts: receipts,
    missing,
    duplicates,
    pending,
    missingCost,
    unmatched,
    existingKeys,
    importValue: round(importValue),
    importUnpriced,
  };
}

/**
 * Journals the given historical receipt lines, without touching stock, idempotently by
 * transaction key. Used by the admin historical import after management approval. Returns
 * how many rows were newly written (a row already carrying the key is skipped).
 */
export async function importHistoricalLines(
  lines: MissingJournal[],
  actor: string,
): Promise<{ written: number; skipped: number; failed: { key: string; reason: string }[] }> {
  let written = 0;
  let skipped = 0;
  const failed: { key: string; reason: string }[] = [];
  for (const line of lines) {
    try {
      const existing = await findLedgerRowByKey(line.transactionKey);
      if (existing) {
        skipped += 1;
        continue;
      }
      await appendLedgerEntry({
        type: 'Goods received',
        sku: line.sku,
        itemName: line.itemName,
        location: line.location,
        quantity: line.quantity,
        uom: line.uom || '',
        unitCost: line.unitCost,
        source: line.vendor ? `Supplier: ${line.vendor}` : 'Goods received',
        reference: line.invoiceNumber ? `Invoice ${line.invoiceNumber} · record ${line.recordId}` : `Record ${line.recordId}`,
        actor: actor || 'Historical import',
        notes: `Historical journal import · record ${line.recordId} · line ${line.lineId}`,
        at: line.approvedAt,
        transactionKey: line.transactionKey,
      });
      written += 1;
    } catch (reason) {
      failed.push({
        key: line.transactionKey,
        reason: reason instanceof Error ? reason.message : String(reason),
      });
    }
  }
  return { written, skipped, failed };
}

/**
 * Material unresolved receipt/ledger discrepancies for a reporting period: approved
 * receipts inside the period whose journal is missing, duplicate transaction keys, pending
 * writes, missing costs, or unmatched products. Certification must be blocked until these
 * are resolved, because any one of them can understate the period's purchase value.
 */
export function unresolvedDiscrepancies(
  result: ReconciliationResult,
  from: string,
  to: string,
): { severity: 'warning'; message: string }[] {
  const gaps: { severity: 'warning'; message: string }[] = [];
  const inWindow = (at: string) => !!at && at >= from && at < to;

  const missingInPeriod = result.missing.filter(
    (entry) => {
      const receipt = result.approvedReceipts.find((r) => r.recordId === entry.recordId);
      return receipt != null && inWindow(receipt.approvedAt);
    },
  );
  if (missingInPeriod.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${missingInPeriod.length} approved goods-received line(s) in this period have no ledger journal entry. Reconcile before certifying.`,
    });
  }
  const dupesInPeriod = result.duplicates.filter((d) => {
    const receipt = result.approvedReceipts.find((r) => ledgerKeyForLine(r.recordId, d.transactionKey.split(':')[1] ?? '') === d.transactionKey);
    return receipt != null && inWindow(receipt.approvedAt);
  });
  if (dupesInPeriod.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${dupesInPeriod.length} transaction key(s) are duplicated on the ledger in this period. Resolve duplicates before certifying.`,
    });
  }
  const pendingInPeriod = result.pending.filter((p) => {
    const receipt = result.approvedReceipts.find((r) => r.recordId === p.recordId);
    return receipt != null && inWindow(receipt.approvedAt);
  });
  if (pendingInPeriod.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${pendingInPeriod.length} receipt line(s) have a pending journal write. Recover them before certifying.`,
    });
  }
  const unpricedInPeriod = result.missingCost.filter((p) => {
    const receipt = result.approvedReceipts.find((r) => r.recordId === p.recordId);
    return receipt != null && inWindow(receipt.approvedAt);
  });
  if (unpricedInPeriod.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${unpricedInPeriod.length} receipt line(s) have no acquisition cost, so the period's purchase value is understated.`,
    });
  }
  const unmatchedInPeriod = result.unmatched.filter((u) => {
    const receipt = result.approvedReceipts.find((r) => r.recordId === u.recordId);
    return receipt != null && inWindow(receipt.approvedAt);
  });
  if (unmatchedInPeriod.length > 0) {
    gaps.push({
      severity: 'warning',
      message: `${unmatchedInPeriod.length} receipt line(s) have no matched product identity (name/SKU). Resolve them before certifying.`,
    });
  }
  return gaps;
}
