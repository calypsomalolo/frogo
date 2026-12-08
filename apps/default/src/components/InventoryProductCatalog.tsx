import * as React from 'react';
import { useMemo, useState } from 'react';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { useLiveNodes } from '@/hooks/use-live-nodes';
import { getFieldValue, getFieldNumber } from '@/lib/genesis-data';
import {
  CATALOG_PROJECT_ID,
  PRICE_SUMMARY_PROJECT_ID,
  PURCHASE_CONFIRMATIONS_PROJECT_ID,
  formatCatalogDate,
  buildCatalogAudit,
} from '@/lib/inventoryCatalog';

/* Sysco/HFM catalog, quoted price summary and order confirmations.
   Catalog rows are catalog-only: nothing here writes stock or receiving records. */

const A = '#00A8C6';
const TEAL = '#0d9488';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const WARN_BG = '#fdf6e8';
const WARN_INK = '#8a5a12';

type Tab = 'catalog' | 'prices' | 'orders';

type CatalogRow = {
  id: string;
  sku: string;
  description: string;
  brand: string;
  pack: string;
  size: string;
  latest: number | null;
  low: number | null;
  high: number | null;
  seen: string;
  lastSeen: string;
  status: string;
};

type PriceRow = {
  id: string;
  sku: string;
  product: string;
  latest: number | null;
  low: number | null;
  high: number | null;
  range: number | null;
  flag: string;
};

type OrderRow = {
  id: string;
  orderNo: string;
  shipDate: string;
  amount: number | null;
  supplier: string;
  status: string;
};

/* Import status as a plain word, whether the row stores the option id or its label. */
function readImportStatus(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (text.startsWith('opt-')) return text.slice(4).replace(/^./, (c) => c.toUpperCase());
  return text;
}

const money = (n: number | null) =>
  n == null ? '—' : `$${n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function toCatalogRow(node: Parameters<typeof getFieldValue>[0]): CatalogRow {
  return {
    id: node.id,
    sku: String(getFieldValue(node, 'Sysco SKU', '@catsku') ?? ''),
    description: String(getFieldValue(node, 'Description', '@catds') ?? ''),
    brand: String(getFieldValue(node, 'Brand', '@catbr') ?? ''),
    pack: String(getFieldValue(node, 'Pack', '@catpk') ?? ''),
    size: String(getFieldValue(node, 'Size', '@catsz') ?? ''),
    latest: getFieldNumber(node, 'Latest Quoted Cost', '@catlq'),
    low: getFieldNumber(node, 'Low Quoted Cost', '@catlo'),
    high: getFieldNumber(node, 'High Quoted Cost', '@cathi'),
    seen: String(getFieldValue(node, 'Times Seen', '@catse') ?? ''),
    lastSeen: formatCatalogDate(getFieldValue(node, 'Last Seen Date', '@catld')),
    /* The select reads back as its option id in some paths and its label in others; the
       audit counts on the readable word, so both forms land on the same label. */
    status: readImportStatus(getFieldValue(node, 'Import Status', '@catst')),
  };
}

function toPriceRow(node: Parameters<typeof getFieldValue>[0]): PriceRow {
  return {
    id: node.id,
    sku: String(getFieldValue(node, 'Sysco SKU', '@prsku') ?? ''),
    product: String(getFieldValue(node, 'Product', '@prds') ?? ''),
    latest: getFieldNumber(node, 'Latest Price', '@prlat'),
    low: getFieldNumber(node, 'Low Price', '@prlow'),
    high: getFieldNumber(node, 'High Price', '@prhigh'),
    range: getFieldNumber(node, 'Range', '@prrng'),
    flag: String(getFieldValue(node, 'Review Flag', '@prrev') ?? ''),
  };
}

function toOrderRow(node: Parameters<typeof getFieldValue>[0]): OrderRow {
  return {
    id: node.id,
    orderNo: String(getFieldValue(node, 'Order Number', '@ordno') ?? ''),
    shipDate: formatCatalogDate(getFieldValue(node, 'Ship Date', '@orddt')),
    amount: getFieldNumber(node, 'Amount Ordered', '@ordam'),
    supplier: String(getFieldValue(node, 'Supplier', '@ordsup') ?? ''),
    status: String(getFieldValue(node, 'Record Status', '@ordst') ?? ''),
  };
}

function Card({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="rounded-[18px] border px-4 py-4"
      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)', boxShadow: '0 2px 8px rgba(15,47,79,0.06)' }}
    >
      {children}
    </div>
  );
}

function SkeletonRow() {
  return (
    <div className="animate-pulse rounded-xl border px-3 py-3" style={{ borderColor: HAIRLINE, background: '#ffffff' }}>
      <div className="h-3 w-2/3 rounded" style={{ background: '#e6f0f6' }} />
      <div className="mt-2 h-2.5 w-1/3 rounded" style={{ background: '#eef5f9' }} />
    </div>
  );
}

/** Sysco/HFM catalog, quoted price ranges and order confirmations, all read-only. */
export function InventoryProductCatalog({ onBack }: { onBack: () => void }) {
  const catalog = useLiveNodes(CATALOG_PROJECT_ID);
  const prices = useLiveNodes(PRICE_SUMMARY_PROJECT_ID);
  const orders = useLiveNodes(PURCHASE_CONFIRMATIONS_PROJECT_ID);

  const [tab, setTab] = useState<Tab>('catalog');
  const [query, setQuery] = useState('');
  const [reviewOnly, setReviewOnly] = useState(false);

  const catalogRows = useMemo(() => catalog.nodes.map(toCatalogRow), [catalog.nodes]);
  const priceRows = useMemo(() => prices.nodes.map(toPriceRow), [prices.nodes]);
  const orderRows = useMemo(
    () => orders.nodes.map(toOrderRow).sort((a, b) => b.orderNo.localeCompare(a.orderNo)),
    [orders.nodes],
  );

  const flaggedSkus = useMemo(
    () => new Set(priceRows.filter((r) => r.flag.trim().length > 0).map((r) => r.sku)),
    [priceRows],
  );

  const q = query.trim().toLowerCase();
  const matches = (haystack: string[]) => !q || haystack.some((h) => h.toLowerCase().includes(q));

  const shownCatalog = useMemo(
    () =>
      catalogRows
        .filter((r) => matches([r.sku, r.description, r.brand]))
        .filter((r) => (reviewOnly ? flaggedSkus.has(r.sku) : true))
        .sort((a, b) => a.description.localeCompare(b.description)),
    [catalogRows, q, reviewOnly, flaggedSkus],
  );

  const shownPrices = useMemo(
    () => priceRows.filter((r) => matches([r.sku, r.product])).sort((a, b) => a.product.localeCompare(b.product)),
    [priceRows, q],
  );

  const shownOrders = useMemo(
    () => orderRows.filter((r) => matches([r.orderNo, r.shipDate, r.supplier])),
    [orderRows, q],
  );

  const audit = useMemo(
    () => buildCatalogAudit(catalogRows, priceRows.length, orderRows, priceRows.map((row) => row.sku)),
    [catalogRows, priceRows, orderRows],
  );

  /* The audit compares the catalog against the quoted prices, so it is only readable once
     both of those projects have answered: a half-loaded pair would read as missing SKUs. */
  const auditPending = (catalog.loading && catalog.updatedAt == null) || (prices.loading && prices.updatedAt == null);

  const active = tab === 'catalog' ? catalog : tab === 'prices' ? prices : orders;
  const firstLoad = active.loading && active.updatedAt == null;
  const loudError = active.error != null && active.updatedAt == null;
  const staleError = active.error != null && active.updatedAt != null;

  const TABS: { id: Tab; label: string; count: number }[] = [
    { id: 'catalog', label: 'Catalog', count: catalogRows.length },
    { id: 'prices', label: 'Quoted prices', count: priceRows.length },
    { id: 'orders', label: 'Confirmations', count: orderRows.length },
  ];

  const placeholder = tab === 'catalog' ? 'Search SKU, item or brand' : tab === 'prices' ? 'Search SKU or item' : 'Search order number or date';

  return (
    <div className="flex h-full flex-col" style={{ background: '#f7fbfd' }}>
      <header
        className="shrink-0 border-b px-4 pb-3"
        style={{ borderColor: HAIRLINE, background: '#ffffff', paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <div className="flex items-center gap-3">
          <InventoryBackButton onBack={onBack} />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Inventory</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Sysco / HFM Catalog</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>
              {firstLoad ? 'Loading…' : `${catalogRows.length} items · ${orderRows.length} order confirmations`}
            </p>
          </div>
        </div>

        <div className="mt-3 flex gap-1.5" role="tablist" aria-label="Catalog sections">
          {TABS.map((t) => {
            const on = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={on}
                onClick={() => setTab(t.id)}
                className="min-h-9 flex-1 rounded-lg border px-2 text-[11px] font-bold"
                style={on
                  ? { borderColor: TEAL, background: `${TEAL}14`, color: TEAL }
                  : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
              >
                {t.label} <span className="tabular-nums opacity-70">{t.count}</span>
              </button>
            );
          })}
        </div>

        <div className="relative mt-2.5">
          <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2" strokeLinecap="round" className="absolute left-3 top-1/2 -translate-y-1/2">
            <circle cx="11" cy="11" r="7" />
            <line x1="20" y1="20" x2="16.65" y2="16.65" />
          </svg>
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={placeholder}
            aria-label={placeholder}
            className="h-11 w-full rounded-xl border pl-9 pr-3 text-[13px] outline-none focus-visible:ring-2"
            style={{ borderColor: HAIRLINE, background: '#fbfdff', color: INK }}
          />
        </div>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}
      >
        <div className="mb-3 rounded-xl border px-3.5 py-3" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.8)' }}>
          <div className="flex items-start justify-between gap-2">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em]" style={{ color: A }}>Import audit</p>
            <span
              className="shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide"
              style={
                auditPending
                  ? { background: WARN_BG, color: WARN_INK }
                  : audit.verified
                    ? { background: 'rgba(13,148,136,0.12)', color: TEAL }
                    : { background: WARN_BG, color: WARN_INK }
              }
            >
              {auditPending ? 'Checking' : audit.verified ? 'Verified' : 'Check needed'}
            </span>
          </div>
          <p className="mt-1 text-[11.5px] leading-relaxed tabular-nums" style={{ color: SUB }}>
            {audit.catalogRows} of {audit.expected} catalog items · {audit.importedRows} from the workbook
          </p>
          <p className="text-[11.5px] leading-relaxed tabular-nums" style={{ color: SUB }}>
            {audit.imported} imported, {audit.matchedExisting} matched existing, {audit.skipped} skipped, {audit.failed} failed
          </p>
          <p className="text-[11.5px] leading-relaxed tabular-nums" style={{ color: SUB }}>
            {audit.priceRows} quoted price rows · {audit.confirmationRows} confirmations, {audit.unreceived} unreceived
          </p>
          <p className="text-[11.5px] leading-relaxed tabular-nums" style={{ color: SUB }}>
            {audit.missingFromCatalog.length === 0
              ? 'Every quoted SKU has a catalog item'
              : `${audit.missingFromCatalog.length} quoted SKU${audit.missingFromCatalog.length === 1 ? '' : 's'} missing from the catalog`}
            {' · '}
            {audit.duplicatedSkus === 0 ? 'no duplicate SKUs' : `${audit.duplicatedSkus} duplicate SKUs`}
          </p>
          <p className="text-[11.5px] leading-relaxed tabular-nums" style={{ color: SUB }}>
            {audit.withoutSku === 0 ? 'every SKU present' : `${audit.withoutSku} without a SKU`}
            {' · '}
            {audit.withoutDescription === 0 ? 'every description present' : `${audit.withoutDescription} without a description`}
          </p>
          {(audit.duplicatedSkus > 0 ||
            audit.missingDates > 0 ||
            audit.missingFromCatalog.length > 0 ||
            audit.withoutSku > 0 ||
            audit.withoutDescription > 0) && (
            <p className="mt-1.5 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold" style={{ background: WARN_BG, color: WARN_INK }}>
              {audit.missingFromCatalog.length > 0 ? `Missing SKUs: ${audit.missingFromCatalog.join(', ')}. ` : ''}
              {audit.duplicatedSkus > 0 ? `${audit.duplicatedSkus} duplicate SKUs. ` : ''}
              {audit.withoutSku > 0 ? `${audit.withoutSku} rows without a SKU. ` : ''}
              {audit.withoutDescription > 0 ? `${audit.withoutDescription} rows without a description. ` : ''}
              {audit.missingDates > 0 ? `${audit.missingDates} rows without a last-seen date` : ''}
            </p>
          )}
        </div>

        <div className="mb-3 flex items-center justify-between gap-2">
          {tab === 'catalog' ? (
            <button
              type="button"
              onClick={() => setReviewOnly((v) => !v)}
              aria-pressed={reviewOnly}
              className="min-h-9 rounded-full border px-3 text-[11px] font-bold"
              style={reviewOnly
                ? { borderColor: TEAL, background: `${TEAL}14`, color: TEAL }
                : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
            >
              Needs review {flaggedSkus.size > 0 ? `(${flaggedSkus.size})` : ''}
            </button>
          ) : (
            <span className="text-[11px]" style={{ color: SUB }}>
              {tab === 'prices' ? 'Quoted ranges, not invoice costs' : 'Not proof of delivery'}
            </span>
          )}
          <span className="text-[11px]" style={{ color: SUB }}>
            Showing {tab === 'catalog' ? shownCatalog.length : tab === 'prices' ? shownPrices.length : shownOrders.length}
          </span>
        </div>

        {loudError && (
          <div className="mb-3 rounded-xl border px-3.5 py-3" style={{ borderColor: '#f2c6c6', background: '#fdf2f2' }}>
            <p className="text-[12px] font-bold" style={{ color: '#a3232a' }}>This list could not be loaded</p>
            <p className="mt-1 text-[11px]" style={{ color: SUB }}>Check the connection and try again.</p>
            <button
              type="button"
              onClick={() => { void active.refresh(); }}
              className="mt-2 min-h-9 rounded-lg border px-3 text-[11px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Try again
            </button>
          </div>
        )}

        {staleError && (
          <p className="mb-3 text-[11px]" style={{ color: SUB }}>
            Showing the most recent records. The last refresh did not finish.
          </p>
        )}

        {firstLoad && (
          <div className="space-y-2">
            {[0, 1, 2, 3, 4].map((i) => <SkeletonRow key={i} />)}
          </div>
        )}

        {!firstLoad && !loudError && tab === 'catalog' && shownCatalog.length === 0 && (
          <Card>
            <p className="text-[14px] font-bold" style={{ color: INK }}>
              {catalogRows.length === 0 ? 'No catalog items yet' : 'No items match that search'}
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: SUB }}>
              {catalogRows.length === 0
                ? 'Import a Sysco purchase history workbook to fill the catalog. Items show up here as soon as the import finishes.'
                : 'Try a Sysco SKU, an item name like BUN or GLOVE, or a brand like KARAT.'}
            </p>
          </Card>
        )}

        {!firstLoad && !loudError && tab === 'prices' && shownPrices.length === 0 && (
          <Card>
            <p className="text-[14px] font-bold" style={{ color: INK }}>No price summaries yet</p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: SUB }}>
              Quoted low, high and latest amounts per SKU appear here after an import.
            </p>
          </Card>
        )}

        {!firstLoad && !loudError && tab === 'orders' && shownOrders.length === 0 && (
          <Card>
            <p className="text-[14px] font-bold" style={{ color: INK }}>No order confirmations yet</p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: SUB }}>
              Order numbers, ship dates and confirmed amounts land here after an import.
            </p>
          </Card>
        )}

        {tab === 'catalog' && (
          <ul className="space-y-2">
            {shownCatalog.map((row) => (
              <li key={row.id}>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-bold leading-tight" style={{ color: INK }}>{row.description}</p>
                      <p className="mt-1 truncate text-[11px]" style={{ color: SUB }}>
                        <span className="font-mono tabular-nums">{row.sku}</span>
                        {' · '}{row.brand}
                        {' · '}{row.pack} × {row.size}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[14px] font-bold tabular-nums" style={{ color: INK }}>{money(row.latest)}</p>
                      <p className="text-[10px] uppercase tracking-[0.12em]" style={{ color: SUB }}>latest quote</p>
                    </div>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: SUB }}>
                    <span className="tabular-nums">Low {money(row.low)}</span>
                    <span className="tabular-nums">High {money(row.high)}</span>
                    {row.seen && <span className="tabular-nums">Seen {row.seen}×</span>}
                    {row.lastSeen && <span>Last {row.lastSeen}</span>}
                  </div>
                  {flaggedSkus.has(row.sku) && (
                    <p className="mt-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold" style={{ background: WARN_BG, color: WARN_INK }}>
                      Needs review before this price is used for costing
                    </p>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}

        {tab === 'prices' && (
          <ul className="space-y-2">
            {shownPrices.map((row) => (
              <li key={row.id}>
                <Card>
                  <p className="truncate text-[13px] font-bold leading-tight" style={{ color: INK }}>{row.product}</p>
                  <p className="mt-1 font-mono text-[11px] tabular-nums" style={{ color: SUB }}>{row.sku}</p>
                  <div className="mt-2 grid grid-cols-4 gap-2">
                    {[
                      { label: 'Latest', value: row.latest },
                      { label: 'Low', value: row.low },
                      { label: 'High', value: row.high },
                      { label: 'Range', value: row.range },
                    ].map((cell) => (
                      <div key={cell.label}>
                        <p className="text-[9px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }}>{cell.label}</p>
                        <p className="text-[12.5px] font-bold tabular-nums" style={{ color: INK }}>{money(cell.value)}</p>
                      </div>
                    ))}
                  </div>
                  {row.flag.trim().length > 0 && (
                    <p className="mt-2 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold" style={{ background: WARN_BG, color: WARN_INK }}>
                      {row.flag}
                    </p>
                  )}
                </Card>
              </li>
            ))}
          </ul>
        )}

        {tab === 'orders' && (
          <ul className="space-y-2">
            {shownOrders.map((row) => (
              <li key={row.id}>
                <Card>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <p className="font-mono text-[13.5px] font-bold tabular-nums leading-tight" style={{ color: INK }}>
                        Order {row.orderNo}
                      </p>
                      <p className="mt-1 text-[11px]" style={{ color: SUB }}>
                        {row.shipDate || 'No ship date'} · {row.supplier}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="text-[14px] font-bold tabular-nums" style={{ color: INK }}>{money(row.amount)}</p>
                      <p className="text-[10px] uppercase tracking-[0.12em]" style={{ color: SUB }}>ordered</p>
                    </div>
                  </div>
                  <p className="mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10.5px] font-bold" style={{ background: WARN_BG, color: WARN_INK }}>
                    <span aria-hidden className="inline-block h-1.5 w-1.5 rounded-full" style={{ background: WARN_INK }} />
                    {row.status || 'Order confirmation - not received'}
                  </p>
                </Card>
              </li>
            ))}
          </ul>
        )}

        <p className="mt-4 rounded-xl border px-3.5 py-3 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
          Catalog only. Quoted amounts come from order confirmations, not invoice-verified costs, and a confirmation is
          not proof of delivery. On-hand quantities stay in Inventory Stock and only change when a delivery is approved.
          Items here are searchable while reviewing a delivery: matching a line by its Sysco SKU is what connects this
          catalog to Goods Receiving.
        </p>
      </div>
    </div>
  );
}

export default InventoryProductCatalog;
