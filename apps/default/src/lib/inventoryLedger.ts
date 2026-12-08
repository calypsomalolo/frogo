/**
 * Perpetual inventory ledger.
 *
 * The ledger project holds ONE ROW PER TRANSACTION: a verified goods receipt, a sale or
 * recipe usage, a complimentary pour, waste or breakage, a supplier return or credit, a
 * transfer between locations, an opening balance, or a physical adjustment. Every row
 * carries its source, a reference, the responsible actor or automation, an HST timestamp,
 * quantity, unit cost, extended cost, and a running balance, so the whole trail can be
 * replayed and reconstructed from a single journal rather than from a stock row's trimmed
 * 40-entry count and usage history.
 *
 * Nothing here invents a cost. A transaction whose acquisition cost is not known carries
 * `unitCost: null` and is flagged, so the valuation and the compliance report can say
 * plainly which lines were priced and which were not, instead of silently assuming a cost.
 */
import {
  createNode,
  getFieldNumber,
  getFieldValue,
  getNodes,
  getTitle,
  type GenesisNode,
} from '@/lib/genesis-data';
import { formatHst } from '@/lib/inventoryInvoices';

export const LEDGER_PROJECT_ID = 'k89NfaEWn9jAkivu';

/* ── Transaction types ── */

export type LedgerType =
  | 'Opening balance'
  | 'Goods received'
  | 'Sale'
  | 'Recipe usage'
  | 'Complimentary'
  | 'Waste / breakage'
  | 'Return / credit'
  | 'Transfer'
  | 'Physical adjustment';

export const LEDGER_TYPES: LedgerType[] = [
  'Opening balance',
  'Goods received',
  'Sale',
  'Recipe usage',
  'Complimentary',
  'Waste / breakage',
  'Return / credit',
  'Transfer',
  'Physical adjustment',
];

const TYPE_OPTION: Record<LedgerType, string> = {
  'Opening balance': 'opt-open',
  'Goods received': 'opt-recv',
  Sale: 'opt-sale',
  'Recipe usage': 'opt-recipe',
  Complimentary: 'opt-comp',
  'Waste / breakage': 'opt-waste',
  'Return / credit': 'opt-ret',
  Transfer: 'opt-xfer',
  'Physical adjustment': 'opt-adj',
};

/** Which types increase vs decrease on-hand stock, and which move it between locations. */
export const TYPE_SIGN: Record<LedgerType, 'in' | 'out' | 'move'> = {
  'Opening balance': 'in',
  'Goods received': 'in',
  Sale: 'out',
  'Recipe usage': 'out',
  Complimentary: 'out',
  'Waste / breakage': 'out',
  'Return / credit': 'out',
  Transfer: 'move',
  'Physical adjustment': 'move',
};

/* ── Fields ── */

const F = {
  type: '/attributes/@ledty',
  sku: '/attributes/@ledsku',
  itemName: '/attributes/@leditm',
  location: '/attributes/@ledloc',
  quantity: '/attributes/@ledqty',
  uom: '/attributes/@leduom',
  unitCost: '/attributes/@ledcst',
  extendedCost: '/attributes/@ledext',
  runningBalance: '/attributes/@ledbal',
  source: '/attributes/@ledsrc',
  reference: '/attributes/@ledref',
  actor: '/attributes/@ledact',
  transactedAt: '/attributes/@leddtt',
  direction: '/attributes/@leddir',
  notes: '/attributes/@lednote',
  transactionKey: '/attributes/@ledtxk',
} as const;

/* ── A ledger row ── */

export type LedgerRow = {
  rowId: string;
  type: LedgerType;
  sku: string;
  itemName: string;
  location: string;
  /** Quantity in units. Positive means added, negative means removed (or the destination side of a transfer). */
  quantity: number;
  uom: string;
  unitCost: number | null;
  extendedCost: number | null;
  runningBalance: number | null;
  source: string;
  reference: string;
  actor: string;
  transactedAt: string;
  direction: string;
  notes: string;
  transactionKey: string;
};

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

function toLedgerRow(node: GenesisNode): LedgerRow {
  const typeRaw = getFieldValue(node, 'Transaction Type', F.type) ?? '';
  const type = (LEDGER_TYPES.find((kind) => kind === typeRaw) ??
    LEDGER_TYPES.find((kind) => TYPE_OPTION[kind] === typeRaw) ??
    'Goods received') as LedgerType;
  return {
    rowId: node.id,
    type,
    sku: (getFieldValue(node, 'SKU', F.sku) ?? '').trim(),
    itemName: (getTitle(node, 'Item Name', 'SKU') ?? '').trim(),
    location: (getFieldValue(node, 'Location', F.location) ?? '').trim(),
    quantity: round(getFieldNumber(node, 'Quantity', F.quantity) ?? 0),
    uom: getFieldValue(node, 'Unit of Measure', F.uom) ?? '',
    unitCost: getFieldNumber(node, 'Unit Cost', F.unitCost),
    extendedCost: getFieldNumber(node, 'Extended Cost', F.extendedCost),
    runningBalance: getFieldNumber(node, 'Running Balance', F.runningBalance),
    source: getFieldValue(node, 'Source', F.source) ?? '',
    reference: getFieldValue(node, 'Source Reference', F.reference) ?? '',
    actor: getFieldValue(node, 'Actor / Automation', F.actor) ?? '',
    transactedAt: getFieldValue(node, 'Transacted At (HST)', F.transactedAt) ?? '',
    direction: getFieldValue(node, 'Direction', F.direction) ?? '',
    notes: getFieldValue(node, 'Notes', F.notes) ?? '',
    transactionKey: getFieldValue(node, 'Transaction Key', F.transactionKey) ?? '',
  };
}

/** The ledger row that carries this transaction key, or null when none does. */
export async function findLedgerRowByKey(transactionKey: string): Promise<LedgerRow | null> {
  const clean = transactionKey.trim();
  if (!clean) return null;
  const nodes = await getNodes(LEDGER_PROJECT_ID);
  for (const node of nodes) {
    if ((getFieldValue(node, 'Transaction Key', F.transactionKey) ?? '').trim() === clean) {
      return toLedgerRow(node);
    }
  }
  return null;
}

/** Every ledger row, newest first. */
export async function listLedgerRows(): Promise<LedgerRow[]> {
  const nodes = await getNodes(LEDGER_PROJECT_ID);
  return nodes
    .map(toLedgerRow)
    .sort((a, b) => b.transactedAt.localeCompare(a.transactedAt));
}

/* ── Writing a transaction ── */

export type LedgerEntryInput = {
  type: LedgerType;
  sku: string;
  itemName?: string;
  location: string;
  /** Positive to add, negative to remove. A transfer writes two rows. */
  quantity: number;
  uom?: string;
  /** Acquisition cost per unit. Omit (null) when the cost is not known; never guess. */
  unitCost?: number | null;
  source: string;
  reference?: string;
  actor: string;
  notes?: string;
  /** The moment this happened, as an ISO instant. Defaults to now. */
  at?: string;
  /**
   * A stable, unique identifier for this specific transaction (for a goods-received
   * line, `<receivingRecordId>:<lineId>`). When it is present and a ledger row already
   * carries that key, the write is skipped and the existing row returned, so an approval
   * retried after a timeout never posts the same transaction twice.
   */
  transactionKey?: string;
};

function signOf(type: LedgerType, quantity: number): number {
  const base = TYPE_SIGN[type];
  if (base === 'move') return quantity < 0 ? -1 : 1;
  return base === 'in' ? 1 : -1;
}

/**
 * Appends one transaction to the ledger. The extended cost is unit cost times the absolute
 * quantity only when a unit cost is actually present. A missing cost is saved as an empty
 * field, not a zero, so a zero cost is never confused with an unknown one.
 */
export async function appendLedgerEntry(input: LedgerEntryInput): Promise<{ rowId: string }> {
  if (!input.sku.trim() && !input.itemName?.trim()) {
    throw new Error('A ledger entry needs a SKU or an item name.');
  }
  if (!input.location.trim()) {
    throw new Error('A ledger entry needs a location.');
  }
  if (!Number.isFinite(input.quantity)) {
    throw new Error('Enter a quantity for this entry.');
  }
  const at = input.at ?? new Date().toISOString();
  const qty = round(input.quantity);
  const unitCost = input.unitCost == null ? null : round(input.unitCost);
  const extendedCost = unitCost == null ? null : round(unitCost * Math.abs(qty));

  const transactionKey = (input.transactionKey ?? '').trim();

  /* Idempotency: when this transaction names a key and a row already carries it, the write
     is skipped and the existing row is handed back. The check-then-write is not atomic (the
     platform offers no compare-and-set), so two writers can still both pass the check; the
     transaction key is a durable dedupe on retry and recovery, not a lock between two
     simultaneous approvals, which the receiving flow guards against at the stock layer. */
  if (transactionKey) {
    const existingRow = await findLedgerRowByKey(transactionKey);
    if (existingRow) {
      return { rowId: existingRow.rowId };
    }
  }

  const fields: Record<string, string | number | boolean> = {
    [F.type]: TYPE_OPTION[input.type],
    [F.sku]: input.sku.trim(),
    [F.itemName]: (input.itemName ?? input.sku).trim(),
    [F.location]: input.location.trim(),
    [F.quantity]: qty,
    [F.source]: input.source.trim(),
    [F.reference]: (input.reference ?? '').trim(),
    [F.actor]: input.actor.trim(),
    [F.transactedAt]: at,
    [F.direction]: signOf(input.type, qty) >= 0 ? 'In' : 'Out',
    [F.notes]: (input.notes ?? '').trim(),
    '/text': `${input.type} · ${input.itemName ?? input.sku} · ${formatHst(at)}`,
  };
  if (transactionKey) fields[F.transactionKey] = transactionKey;
  if (input.uom) fields[F.uom] = input.uom.trim();
  // Only set costs when they exist, so "unknown" reads as empty rather than $0.
  if (unitCost != null) fields[F.unitCost] = unitCost;
  if (extendedCost != null) fields[F.extendedCost] = extendedCost;

  const result = await createNode(LEDGER_PROJECT_ID, fields);
  if (result.ignoredKeys.length > 0) {
    throw new Error(
      `The ledger entry was only partly saved (${result.ignoredKeys.join(', ')}). Try again.`,
    );
  }
  return { rowId: result.id };
}

/* ── Valuation ── */

export type Valuation = {
  units: number;
  /** Wholesale value over the rows that carry a known unit cost. */
  valued: number;
  /** Rows counted but without a known cost; these are not priced. */
  unpricedUnits: number;
  /** Distinct rows without a known cost. */
  unpricedRows: number;
  /** Rows with no cost at all (nothing valued and nothing unpriced). */
  uncostedRows: number;
};

/**
 * Last-cost valuation: each stock quantity is priced at its most recent known unit cost.
 * Rows whose cost is not known are counted separately as `unpriced`, never folded into the
 * dollar value with an assumed price.
 */
export function valueRows(
  rows: { itemName: string; quantity: number; unitCost: number | null }[],
): Valuation {
  let units = 0;
  let valued = 0;
  let unpricedUnits = 0;
  let unpricedRows = 0;
  let uncostedRows = 0;
  for (const row of rows) {
    units += row.quantity;
    if (row.unitCost == null) {
      if (row.quantity > 0) {
        unpricedUnits += row.quantity;
        unpricedRows += 1;
      } else {
        uncostedRows += 1;
      }
      continue;
    }
    valued += row.quantity * row.unitCost;
  }
  return {
    units: round(units),
    valued: round(valued),
    unpricedUnits: round(unpricedUnits),
    unpricedRows,
    uncostedRows,
  };
}
