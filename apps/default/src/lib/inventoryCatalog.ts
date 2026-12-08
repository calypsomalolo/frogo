/* Sysco/HFM import projects read by the Product Catalog screen and by invoice review.
   These hold catalog rows, quoted price summaries and order confirmations only.
   Nothing here is a stock or receiving project: no import writes on-hand quantity. */

import { getFieldNumber, getFieldValue, getNodes, type GenesisNode } from '@/lib/genesis-data';
import { readPackInfo, type PackInfo } from '@/lib/inventoryPacks';

export const CATALOG_PROJECT_ID = 'ns9oku5fo4oFmxKh';
export const PRICE_SUMMARY_PROJECT_ID = 'xbR9p9AXuYvVz9z2';
export const PURCHASE_CONFIRMATIONS_PROJECT_ID = 'LxZTvnrD9evFC9oz';

/* The source workbook lists dates as day serials counted from 1900 (a serial of 46337
   reads as 2026-11-11 for the importing team), so the stored rows carry the ISO date
   plus the original serial in brackets. This renders that text back for display. */
export function formatCatalogDate(raw: string | null): string {
  const text = (raw ?? '').trim();
  if (text.length === 0) return '';
  const serial = text.match(/\((\d{4,6})\)/);
  const iso = text.match(/(\d{4}-\d{2}-\d{2})/);
  const base = iso ? iso[1] : text;
  return serial ? `${base} (serial ${serial[1]})` : base;
}

/* The exact form a Sysco SKU is compared in: trimmed and case-folded, nothing else.
   Leading zeroes are significant (0358608 and 358608 are different item numbers), so
   they are kept. This is what decides "same product" for the audit and for stock. */
export function exactSku(value: string): string {
  return value.trim().toLowerCase();
}

/* A looser form used only for ranking search suggestions, where a typed space or dash
   should still find the item. Never used to decide whether two records are one product. */
export function normalizeSku(value: string): string {
  return exactSku(value).replace(/[\s-]/g, '');
}

/** What the imported workbook is expected to contain: one catalog item per SKU. */
export const EXPECTED_CATALOG_ITEMS = 42;

/* Import outcome, counted from the stored rows rather than typed by hand. */
export type CatalogAudit = {
  /** The expected item count, so the screen can say "42 of 42". */
  expected: number;
  catalogRows: number;
  imported: number;
  matchedExisting: number;
  skipped: number;
  failed: number;
  priceRows: number;
  confirmationRows: number;
  unreceived: number;
  duplicatedSkus: number;
  missingDates: number;
  /** SKUs quoted in the price summary that the catalog does not list. */
  missingFromCatalog: string[];
  /** Catalog SKUs the price summary never quoted. Informational, not an import fault. */
  withoutPrice: string[];
  /** Rows with no Sysco SKU, which cannot be matched to an invoice by number. */
  withoutSku: number;
  /** Rows with no product description, which leave the crew reading a bare number. */
  withoutDescription: number;
  /** Rows the import marked Imported. One product each, so this is the count to compare with the workbook. */
  importedRows: number;
  /** Count matches the expectation, and no duplicate, missing or blank record. */
  verified: boolean;
};

export function buildCatalogAudit(
  catalogRows: { sku: string; description?: string; status: string; lastSeen: string }[],
  priceCount: number,
  orderRows: { status: string }[],
  priceSkus: string[] = [],
): CatalogAudit {
  const seen = new Set<string>();
  const duplicates: string[] = [];
  for (const row of catalogRows) {
    const key = exactSku(row.sku);
    if (key.length === 0) continue;
    if (seen.has(key)) duplicates.push(key);
    seen.add(key);
  }
  const catalogSkus = new Set(
    catalogRows.map((row) => exactSku(row.sku)).filter((sku) => sku.length > 0),
  );
  const quotedSkus = new Set(priceSkus.map(exactSku));
  quotedSkus.delete('');
  const missingFromCatalog = Array.from(quotedSkus).filter((sku) => !catalogSkus.has(sku)).sort();
  const withoutPrice = Array.from(catalogSkus).filter((sku) => !quotedSkus.has(sku)).sort();
  const count = (predicate: (s: string) => boolean) =>
    catalogRows.filter((row) => predicate(row.status.toLowerCase())).length;

  const withoutSku = catalogRows.filter((row) => exactSku(row.sku).length === 0).length;
  const withoutDescription = catalogRows.filter((row) => (row.description ?? '').trim().length === 0).length;

  return {
    expected: EXPECTED_CATALOG_ITEMS,
    catalogRows: catalogRows.length,
    imported: count((s) => s === 'imported'),
    matchedExisting: count((s) => s === 'matched'),
    skipped: count((s) => s === 'skipped'),
    failed: count((s) => s === 'failed'),
    priceRows: priceCount,
    confirmationRows: orderRows.length,
    unreceived: orderRows.filter((row) => row.status.toLowerCase().includes('not received')).length,
    duplicatedSkus: duplicates.length,
    missingDates: catalogRows.filter((row) => row.lastSeen.trim().length === 0).length,
    missingFromCatalog,
    withoutPrice,
    withoutSku,
    withoutDescription,
    importedRows: count((s) => s === 'imported') + count((s) => s === 'matched'),
    verified:
      catalogRows.length === EXPECTED_CATALOG_ITEMS &&
      duplicates.length === 0 &&
      missingFromCatalog.length === 0 &&
      withoutSku === 0 &&
      withoutDescription === 0,
  };
}

/* ââ Catalog products, for matching an invoice line ââ */

/** One catalog product, as invoice review needs it. Catalog rows are never stock rows. */
export type CatalogProduct = {
  rowId: string;
  sku: string;
  description: string;
  brand: string;
  pack: string;
  size: string;
  vendor: string;
  /** Latest quoted cost from the import. A quote, not an invoice cost. */
  latestCost: number | null;
  lowCost: number | null;
  highCost: number | null;
  packInfo: PackInfo;
};

const C = {
  sku: '/attributes/@catsku',
  description: '/attributes/@catds',
  brand: '/attributes/@catbr',
  pack: '/attributes/@catpk',
  size: '/attributes/@catsz',
  vendor: '/attributes/@catvb',
  latest: '/attributes/@catlq',
  low: '/attributes/@catlo',
  high: '/attributes/@cathi',
} as const;

export function toCatalogProduct(node: GenesisNode): CatalogProduct {
  const pack = getFieldValue(node, 'Pack', C.pack) ?? '';
  const size = getFieldValue(node, 'Size', C.size) ?? '';
  return {
    rowId: node.id,
    sku: (getFieldValue(node, 'Sysco SKU', C.sku) ?? '').trim(),
    description: (getFieldValue(node, 'Description', C.description) ?? '').trim(),
    brand: getFieldValue(node, 'Brand', C.brand) ?? '',
    pack,
    size,
    vendor: getFieldValue(node, 'Vendor', C.vendor) ?? '',
    latestCost: getFieldNumber(node, 'Latest Quoted Cost', C.latest),
    lowCost: getFieldNumber(node, 'Low Quoted Cost', C.low),
    highCost: getFieldNumber(node, 'High Quoted Cost', C.high),
    packInfo: readPackInfo(pack, size),
  };
}

/** Every catalog product, by description. Read only: nothing here writes stock. */
export async function listCatalogProducts(): Promise<CatalogProduct[]> {
  const rows = await getNodes(CATALOG_PROJECT_ID);
  return rows
    .map(toCatalogProduct)
    .filter((row) => row.description.length > 0 || row.sku.length > 0)
    .sort((a, b) => a.description.localeCompare(b.description, undefined, { sensitivity: 'base' }));
}

function normalizeText(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

function scoreProduct(product: CatalogProduct, lineSku: string, lineText: string): number {
  /* Identity is the exact SKU: 0358608 and 358608 are different Sysco items, so leading
     zeroes are kept when deciding that two numbers are the same product. */
  const sku = exactSku(lineSku);
  if (sku && exactSku(product.sku) === sku) return 100;
  const text = normalizeText(lineText);
  if (!text) return 0;
  const description = normalizeText(product.description);
  if (description && description === text) return 80;
  if (description && (text.includes(description) || description.includes(text))) return 60;
  // A printed line often drops words; count how many of its words the product carries.
  const words = text.split(' ').filter((word) => word.length > 2);
  if (words.length === 0) return 0;
  const hits = words.filter((word) => description.includes(word)).length;
  const ratio = hits / words.length;
  return ratio >= 0.6 ? Math.round(ratio * 50) : 0;
}

export type CatalogSuggestion = {
  product: CatalogProduct;
  score: number;
  /** Exact SKU number on the line, which is authoritative. */
  exactSku: boolean;
};

/**
 * Best catalog candidates for a printed line. An exact SKU always ranks first; a
 * description only suggests, so the crew still confirms.
 */
export function suggestCatalogProducts(
  products: CatalogProduct[],
  line: { sku: string; description: string },
  limit = 4,
): CatalogSuggestion[] {
  return products
    .map((product) => {
      const score = scoreProduct(product, line.sku, line.description);
      return { product, score, exactSku: score === 100 };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score || a.product.description.localeCompare(b.product.description))
    .slice(0, limit);
}

/** True when the catalog holds no product with this exact SKU. */
export function skuMissingFromCatalog(products: CatalogProduct[], sku: string): boolean {
  const clean = exactSku(sku);
  if (!clean) return false;
  return !products.some((product) => exactSku(product.sku) === clean);
}
