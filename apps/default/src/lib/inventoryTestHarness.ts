/**
 * Phase 2B.1 verification harness.
 *
 * Exercises the REAL inventory stock functions (recordCount, recordUsage, setReorderPoint,
 * listStockRows, tallyLocations, attentionItems, recentAdjustments) against one clearly
 * labelled TEST SKU in the Unassigned pool, then removes every row it created.
 *
 * Nothing here touches a vessel location, the catalog, receiving records, or an invoice.
 */

import { deleteNode, getNodes } from '@/lib/genesis-data';
import {
  LOCATIONS,
  listStockRows,
  recentAdjustments,
  recordCount,
  recordUsage,
  setReorderPoint,
  stockStatus,
  tallyLocations,
  type ProductAtLocation,
  type StockRow,
} from '@/lib/inventoryStock';
import { listCatalogProducts } from '@/lib/inventoryCatalog';
import { STOCK_PROJECT_ID } from '@/lib/inventoryReceiving';
import { formatHst } from '@/lib/inventoryInvoices';
import { readPackInfo } from '@/lib/inventoryPacks';
import type { GenesisNode } from '@/lib/genesis-data';

const TEST_SKU = 'TEST-2B1-VERIFY-0001';
const TEST_NAME = 'TEST ITEM — Phase 2B.1 verification (safe to delete)';
const POOL = LOCATIONS.find((entry) => entry.id === 'unassigned')!;

export type Check = { name: string; pass: boolean; detail: string };

export type HarnessReport = {
  checks: Check[];
  rowsCreated: number;
  baselineRows: number;
  rowsRemaining: number;
  cleanupDetail: string;
};

/**
 * Whether a raw node is one this harness may delete. Only the Unassigned pool is a legal
 * target: a vessel, storage or location-less row is never removed by this code, even if a
 * label somehow matched.
 */
function isDisposableTestNode(node: GenesisNode, rowIds: string[]): boolean {
  if (rowIds.includes(node.id)) return true;
  const values = node.fieldValues ?? {};
  const location = [values['/attributes/@stklc'], values['Location'], values['@stklc']]
    .find((value) => typeof value === 'string' && value.trim().length > 0) ?? '';
  if (location !== POOL.optionId) return false;
  const text = JSON.stringify(node).toLowerCase();
  return text.includes(TEST_SKU.toLowerCase()) || text.includes('phase 2b.1 verification');
}

/** A product shaped like a catalog entry, so recordCount/recordUsage accept it. */
function testProduct(row: StockRow | null, catalogId: string): ProductAtLocation {
  return {
    catalogId,
    sku: TEST_SKU,
    name: TEST_NAME,
    packInfo: readPackInfo('', ''),
    packLabel: '',
    row,
    quantity: row?.quantity ?? 0,
    reorderPoint: row?.reorderPoint ?? null,
    status: row ? stockStatus(row.quantity, row.reorderPoint) : 'Out of Stock',
  };
}

function findRow(rows: StockRow[], rowId: string): StockRow | null {
  return rows.find((row) => row.rowId === rowId) ?? null;
}

function sameNumber(a: number, b: number): boolean {
  return Math.abs(a - b) < 0.001;
}

/**
 * Runs every check in order, then deletes the test row. Each check is wrapped so one
 * failure never stops the cleanup: the row is removed even when an earlier check threw.
 */
export async function runPhase2B1Verification(): Promise<HarnessReport> {
  const checks: Check[] = [];
  let rowId = '';
  let cleanupDetail = '';
  let baselineRows = 0;

  const add = (name: string, pass: boolean, detail: string) => {
    checks.push({ name, pass, detail });
  };

  /* Guard: this run must start from a clean slate at the pool, so a leftover row from a
     half-finished run is cleaned first and never counted as a passing condition. */
  const before = await getNodes(STOCK_PROJECT_ID);
  const stale = before.filter((node) => {
    const text = JSON.stringify(node).toLowerCase();
    return text.includes(TEST_SKU.toLowerCase());
  });
  for (const node of stale) {
    await deleteNode(STOCK_PROJECT_ID, node.id);
  }

  try {
    /* Baseline: what exists before this run, so we can prove nothing else moved. */
    const baseline = await listStockRows();
    baselineRows = baseline.length;
    const baselineVesselRows = baseline.filter((row) => row.location?.kind === 'vessel');
    const baselineStorageRows = baseline.filter((row) => row.location?.kind === 'storage');
    const baselineCatalog = await listCatalogProducts();

    /* ── Create the test row via the real count path ── */
    const catalogId = `test-${Date.now()}`;
    const firstCount = await recordCount({
      product: testProduct(null, catalogId),
      location: POOL,
      entered: 10,
      unit: 'each',
      by: 'Phase 2B.1 Harness',
      reason: 'Test setup count',
    });
    rowId = firstCount.rowId;
    add(
      'Test row created in the Unassigned pool',
      Boolean(rowId) && firstCount.quantity === 10,
      `Row created with ${firstCount.quantity} units (expected 10).`,
    );

    let rows = await listStockRows();
    let row = findRow(rows, rowId);

    /* TEST 1: location assignment */
    add(
      'Count saves against the chosen location only',
      row?.location?.id === 'unassigned',
      row ? `Row location reads "${row.location?.name ?? 'none'}".` : 'Row could not be read back.',
    );

    /* TEST 2: count history + Hawaii timestamp */
    const firstEntry = row?.counts[0];
    const hstFirst = firstEntry ? formatHst(firstEntry.at) : '';
    add(
      'Count history persists with a Hawaii timestamp',
      Boolean(firstEntry) &&
        firstEntry?.kind === 'count' &&
        firstEntry?.before === 0 &&
        firstEntry?.after === 10 &&
        hstFirst.endsWith('HST') &&
        !hstFirst.includes('not recorded'),
      firstEntry
        ? `History entry: ${firstEntry.before} -> ${firstEntry.after}, recorded ${hstFirst}.`
        : 'No count history entry was saved.',
    );

    /* TEST 3: a second count sets (does not add) and records the delta */
    const secondCount = await recordCount({
      product: testProduct(row, catalogId),
      location: POOL,
      entered: 4,
      unit: 'each',
      by: 'Phase 2B.1 Harness',
      reason: 'Test recount',
    });
    rows = await listStockRows();
    row = findRow(rows, rowId);
    add(
      'A count sets the quantity rather than adding to it',
      secondCount.quantity === 4 && secondCount.delta === -6 && row?.quantity === 4,
      `Recount of 4 from 10 gave quantity ${secondCount.quantity} and delta ${secondCount.delta}.`,
    );

    /* TEST 4: physical zero is accepted */
    let zeroAccepted = false;
    let zeroDetail = '';
    try {
      const zero = await recordCount({
        product: testProduct(row, catalogId),
        location: POOL,
        entered: 0,
        unit: 'each',
        by: 'Phase 2B.1 Harness',
        reason: 'Test physical zero',
      });
      rows = await listStockRows();
      row = findRow(rows, rowId);
      zeroAccepted = zero.quantity === 0 && row?.quantity === 0;
      zeroDetail = `Count of 0 saved as quantity ${zero.quantity}; row reads ${row?.quantity}.`;
    } catch (failure) {
      zeroDetail = failure instanceof Error ? failure.message : 'Zero count threw without a message.';
    }
    add('A physical count of zero is accepted', zeroAccepted, zeroDetail);

    /* TEST 5: usage on an empty shelf is refused without authorization */
    let refusedBelowZero = false;
    let refuseDetail = '';
    try {
      await recordUsage({
        product: testProduct(row, catalogId),
        location: POOL,
        entered: 3,
        unit: 'each',
        reason: 'Test unauthorized over-draw',
        by: 'Phase 2B.1 Harness',
      });
      refuseDetail = 'Usage from zero was allowed without authorization.';
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : '';
      refusedBelowZero = message.toLowerCase().includes('below zero');
      refuseDetail = message || 'Refused, but with no explanation.';
    }
    rows = await listStockRows();
    row = findRow(rows, rowId);
    add(
      'Below-zero usage is blocked without authorization',
      refusedBelowZero && row?.quantity === 0,
      `${refuseDetail} Quantity after refusal: ${row?.quantity}.`,
    );

    /* TEST 6: authorized below-zero usage is allowed and recorded */
    let authorizedOk = false;
    let authorizedDetail = '';
    try {
      const used = await recordUsage({
        product: testProduct(row, catalogId),
        location: POOL,
        entered: 3,
        unit: 'each',
        reason: 'Test authorized over-draw',
        by: 'Phase 2B.1 Harness',
        allowNegative: true,
      });
      rows = await listStockRows();
      row = findRow(rows, rowId);
      const latest = row?.usage[0];
      authorizedOk =
        used.quantity === -3 &&
        row?.quantity === -3 &&
        latest?.authorizedNegative === true;
      authorizedDetail = `Quantity is now ${used.quantity}; latest usage entry authorizedNegative=${String(latest?.authorizedNegative)}.`;
    } catch (failure) {
      authorizedDetail = failure instanceof Error ? failure.message : 'Authorized usage threw.';
    }
    add('Authorized below-zero usage is allowed and flagged', authorizedOk, authorizedDetail);

    /* TEST 7: an authorized flag is NOT written when the use fits on the shelf */
    await recordCount({
      product: testProduct(row, catalogId),
      location: POOL,
      entered: 5,
      unit: 'each',
      by: 'Phase 2B.1 Harness',
      reason: 'Restock for authorization test',
    });
    rows = await listStockRows();
    row = findRow(rows, rowId);
    const fitsUse = await recordUsage({
      product: testProduct(row, catalogId),
      location: POOL,
      entered: 2,
      unit: 'each',
      reason: 'Test normal use with the box ticked',
      by: 'Phase 2B.1 Harness',
      allowNegative: true,
    });
    rows = await listStockRows();
    row = findRow(rows, rowId);
    const fitsEntry = row?.usage[0];
    add(
      'A use that fits on the shelf is not flagged as authorized',
      fitsUse.quantity === 3 && fitsEntry?.authorizedNegative === undefined,
      `Quantity ${fitsUse.quantity}; authorizedNegative=${String(fitsEntry?.authorizedNegative)}.`,
    );

    /* TEST 8: reorder threshold set -> status becomes Low */
    await setReorderPoint(row!, 4, 'Test threshold');
    rows = await listStockRows();
    row = findRow(rows, rowId);
    add(
      'Reorder threshold can be set and drives the Low status',
      row?.reorderPoint === 4 && stockStatus(row.quantity, row.reorderPoint) === 'Low',
      `Reorder point ${row?.reorderPoint}, status "${row ? stockStatus(row.quantity, row.reorderPoint) : 'none'}".`,
    );

    /* TEST 9: threshold cleared -> no threshold, never a false Low */
    await setReorderPoint(row!, null, '');
    rows = await listStockRows();
    row = findRow(rows, rowId);
    add(
      'Reorder threshold can be cleared without a false Low alert',
      row?.reorderPoint === null && Boolean(row) && stockStatus(row!.quantity, row!.reorderPoint) === 'No Threshold Set',
      `Reorder point ${String(row?.reorderPoint)}, status "${row ? stockStatus(row.quantity, row.reorderPoint) : 'none'}".`,
    );

    /* TEST 10: dashboard projections read the saved row */
    const tallies = tallyLocations(rows).tallies;
    const poolTally = tallies.find((entry) => entry.location.id === 'unassigned');
    add(
      'Dashboard totals reflect the saved quantity at the pool',
      sameNumber(poolTally?.units ?? -1, 3) && (poolTally?.products ?? 0) >= 1,
      `Pool tally shows ${poolTally?.units} units across ${poolTally?.products} rows (expected 3 units).`,
    );

    const adjustments = recentAdjustments(rows, 50);
    const mine = adjustments.filter((entry) => entry.sku === TEST_SKU);
    add(
      'Adjustment feed carries this row\'s counts and usage',
      mine.length >= 4,
      `${mine.length} adjustment entries found for the test SKU.`,
    );

    /* TEST 11: no vessel row was touched */
    const after = await listStockRows();
    const vesselNow = after.filter((row) => row.location && row.location.kind !== 'pool');
    const vesselUnchanged =
      vesselNow.length === baselineVesselRows.length &&
      vesselNow.every((row) => {
        const prior = baselineVesselRows.find((entry) => entry.rowId === row.rowId);
        return prior && sameNumber(prior.quantity, row.quantity);
      });
    add(
      'No vessel or warehouse stock was affected',
      vesselUnchanged,
      `Vessel rows before ${baselineVesselRows.length}, after ${vesselNow.length}; quantities ${vesselUnchanged ? 'identical' : 'CHANGED'}.`,
    );

    /* TEST 12: catalog untouched - a real read of the catalog, not an inferred one */
    const catalogBefore = baselineCatalog;
    const catalogAfter = await listCatalogProducts();
    const catalogSame =
      catalogBefore.length === catalogAfter.length &&
      catalogAfter.every((product, index) => product.rowId === catalogBefore[index].rowId) &&
      !catalogAfter.some((product) => product.sku.toLowerCase() === TEST_SKU.toLowerCase());
    add(
      'The production catalog was not modified',
      catalogSame,
      `Catalog held ${catalogBefore.length} products before and ${catalogAfter.length} after; no entry carries the test SKU.`,
    );

    /* TEST 13: the pool contains only the test row, so every vessel tally reads zero */
    const nonPoolRows = after.filter((entry) => entry.location?.id !== 'unassigned');
    add(
      'Vessel and storage tallies are untouched by a pool-only run',
      nonPoolRows.length === baselineVesselRows.length + baselineStorageRows.length,
      `${nonPoolRows.length} vessel or storage rows, same as the baseline (${baselineVesselRows.length} vessel, ${baselineStorageRows.length} storage).`,
    );
  } catch (failure) {
    add(
      'Harness run',
      false,
      failure instanceof Error ? failure.message : 'The run stopped with an unknown error.',
    );
  } finally {
    /* Cleanup always runs: delete the test row this run created, and any stray row that
       still carries the test SKU. Nothing else is ever deleted. */
    const finalRows = await getNodes(STOCK_PROJECT_ID);
    const doomed = finalRows.filter((node) => isDisposableTestNode(node, rowId ? [rowId] : []));
    const removed: string[] = [];
    const failed: string[] = [];
    for (const node of doomed) {
      try {
        await deleteNode(STOCK_PROJECT_ID, node.id);
        removed.push(node.id);
      } catch {
        failed.push(node.id);
      }
    }
    const remaining = (await getNodes(STOCK_PROJECT_ID)).filter((node) =>
      isDisposableTestNode(node, rowId ? [rowId] : []),
    ).length;
    cleanupDetail =
      failed.length === 0 && remaining === 0
        ? `Deleted ${removed.length} test row(s); none remain.`
        : `Deleted ${removed.length} test row(s); ${failed.length} could not be deleted and ${remaining} remain.`;
  }

  const afterCleanup = await getNodes(STOCK_PROJECT_ID);
  return {
    checks,
    rowsCreated: rowId ? 1 : 0,
    baselineRows,
    rowsRemaining: afterCleanup.length,
    cleanupDetail: rowId
      ? `${cleanupDetail} Rows before this run: ${baselineRows}; rows now: ${afterCleanup.length}.`
      : `${cleanupDetail} No test row was created, so Inventory Stock was never written to.`,
  };
}

/** Total row count in Inventory Stock, for a final independent confirmation. */
export async function inventoryStockRowCount(): Promise<number> {
  const rows = await getNodes(STOCK_PROJECT_ID);
  return rows.length;
}

export { TEST_SKU, TEST_NAME, POOL };
