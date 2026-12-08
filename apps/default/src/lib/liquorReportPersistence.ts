/**
 * Maui County DLC-028(h) — Report Library persistence.
 *
 * One row per vessel + license + period. The row key is `vessel::periodFrom::periodTo`,
 * so saving a draft and then finalizing it updates the SAME row instead of creating a
 * duplicate. The completed official PDF is stored as a base64 string so an authorized
 * user can reopen, review, download and print a historical report exactly as generated.
 *
 * This module only persists. It never certifies, submits, or emails a report.
 */

import { getNodes, createNode, updateNode } from '@/lib/genesis-data';
import type { GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';

export const LIQUOR_REPORT_LIBRARY_PROJECT_ID = 'KWybzRJDo45Wuk64';

export type LiquorReportStatus = 'Draft' | 'Final';

export interface LiquorReportFieldValues {
  licensee: string;
  tradeName: string;
  licenseNumber: string;
  premisesAddress: string;
  fiscalYear: string;
  periodFrom: string;
  periodTo: string;
  /** Field 1 */
  grossLiquorSales: number | null;
  /** Field 2 */
  beginningInventory: number | null;
  beginningInventoryDate: string;
  /** Field 3 */
  liquorPurchased: number | null;
  purchaseFrom: string;
  purchaseTo: string;
  /** Field 4 */
  endingInventory: number | null;
  endingInventoryDate: string;
  /** Field 5 */
  costOfLiquorSold: number | null;
  /** 'GENERAL' checkbox when this vessel's license excludes alcohol. */
  generalExcludingAlcohol: boolean;
  /** Signature block — print full legal name/title. */
  printNameTitle: string;
  signaturePhone: string;
  signatureEmail: string;
  signatureDate: string;
}

export interface LiquorReconciliationRecord {
  squareLocation: string;
  /** Gross liquor sales derived from verified Square alcohol-category line items. */
  squareGrossLiquorSales: number | null;
  /** Square transaction ids counted, for de-duplication and audit. */
  squareTransactions: number;
  /** Line items that could not be classified as liquor or non-liquor. */
  unassignedSquareItems: Array<{ name: string; amount: number }>;
  /** Human-readable note about the source of each financial value. */
  notes: string[];
}

export interface StoredLiquorReport {
  nodeId: string | null;
  reportKey: string;
  vessel: string;
  licenseNumber: string;
  periodLabel: string;
  periodFrom: string;
  periodTo: string;
  status: LiquorReportStatus;
  preparedBy: string;
  generatedAt: string;
  fields: LiquorReportFieldValues;
  reconciliation: LiquorReconciliationRecord;
  /** Base64-encoded official PDF, or null when the report was saved without export. */
  pdfBase64: string | null;
}

const F = {
  text: '/text',
  reportKey: 'Report Key',
  vessel: 'Vessel',
  licenseNumber: 'License Number',
  periodLabel: 'Period Label',
  periodFrom: 'Period From',
  periodTo: 'Period To',
  status: 'Status',
  preparedBy: 'Prepared By',
  generatedAt: 'Generated At',
  pdf: 'Report Preview Base64',
  reconciliation: 'Reconciliation JSON',
  fields: 'Field Values JSON',
} as const;

export function buildLiquorReportKey(vessel: string, from: string, to: string): string {
  return [vessel.trim(), from, to].join('::');
}

function safeParse<T>(raw: string | null, fallback: T): T {
  if (raw == null || raw.trim().length === 0) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function emptyFields(): LiquorReportFieldValues {
  return {
    licensee: '',
    tradeName: '',
    licenseNumber: '',
    premisesAddress: '',
    fiscalYear: '',
    periodFrom: '',
    periodTo: '',
    grossLiquorSales: null,
    beginningInventory: null,
    beginningInventoryDate: '',
    liquorPurchased: null,
    purchaseFrom: '',
    purchaseTo: '',
    endingInventory: null,
    endingInventoryDate: '',
    costOfLiquorSold: null,
    generalExcludingAlcohol: false,
    printNameTitle: '',
    signaturePhone: '',
    signatureEmail: '',
    signatureDate: '',
  };
}

function emptyReconciliation(): LiquorReconciliationRecord {
  return { squareLocation: '', squareGrossLiquorSales: null, squareTransactions: 0, unassignedSquareItems: [], notes: [] };
}

function nodeToReport(node: GenesisNode): StoredLiquorReport | null {
  const key = getFieldValue(node, F.reportKey);
  if (key == null || key.trim().length === 0) return null;
  return {
    nodeId: node.id,
    reportKey: key,
    vessel: getFieldValue(node, F.vessel) ?? '',
    licenseNumber: getFieldValue(node, F.licenseNumber) ?? '',
    periodLabel: getFieldValue(node, F.periodLabel) ?? '',
    periodFrom: getFieldValue(node, F.periodFrom) ?? '',
    periodTo: getFieldValue(node, F.periodTo) ?? '',
    status: getFieldValue(node, F.status) === 'Final' ? 'Final' : 'Draft',
    preparedBy: getFieldValue(node, F.preparedBy) ?? '',
    generatedAt: getFieldValue(node, F.generatedAt) ?? '',
    fields: safeParse<LiquorReportFieldValues>(getFieldValue(node, F.fields), emptyFields()),
    reconciliation: safeParse<LiquorReconciliationRecord>(getFieldValue(node, F.reconciliation), emptyReconciliation()),
    pdfBase64: getFieldValue(node, F.pdf) ?? null,
  };
}

/** Loads every saved report, newest first. */
export async function listLiquorReports(): Promise<StoredLiquorReport[]> {
  const nodes = await getNodes(LIQUOR_REPORT_LIBRARY_PROJECT_ID);
  const reports = nodes.map(nodeToReport).filter((report): report is StoredLiquorReport => report != null);
  return reports.sort((a, b) => b.generatedAt.localeCompare(a.generatedAt));
}

/** Saves (or updates, keyed on report key) a report row. Returns the stored node id. */
export async function saveLiquorReport(input: {
  reportKey: string;
  vessel: string;
  licenseNumber: string;
  periodLabel: string;
  preparedBy: string;
  status: LiquorReportStatus;
  fields: LiquorReportFieldValues;
  reconciliation: LiquorReconciliationRecord;
  pdfBase64: string | null;
}): Promise<string> {
  const generatedAt = new Date().toISOString();
  const writeFields: Record<string, string> = {
    [F.text]: `${input.vessel} — ${input.periodLabel}`,
    [F.reportKey]: input.reportKey,
    [F.vessel]: input.vessel,
    [F.licenseNumber]: input.licenseNumber,
    [F.periodLabel]: input.periodLabel,
    [F.periodFrom]: input.fields.periodFrom,
    [F.periodTo]: input.fields.periodTo,
    [F.status]: input.status,
    [F.preparedBy]: input.preparedBy,
    [F.generatedAt]: generatedAt,
    [F.reconciliation]: JSON.stringify(input.reconciliation),
    [F.fields]: JSON.stringify(input.fields),
  };
  if (input.pdfBase64 != null) {
    writeFields[F.pdf] = input.pdfBase64;
  }

  const existing = await listLiquorReports();
  const match = existing.find((report) => report.reportKey === input.reportKey);

  if (match?.nodeId != null) {
    await updateNode(LIQUOR_REPORT_LIBRARY_PROJECT_ID, match.nodeId, writeFields);
    return match.nodeId;
  }
  const created = await createNode(LIQUOR_REPORT_LIBRARY_PROJECT_ID, writeFields);
  if (created.id == null) {
    throw new Error(
      `The report was saved but the row could not be confirmed. Check for ignored fields: ${created.ignoredKeys.join(', ') || 'none reported'}.`,
    );
  }
  return created.id;
}
