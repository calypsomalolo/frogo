import * as React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { listCatalogProducts, type CatalogProduct } from '@/lib/inventoryCatalog';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { SheetCloseButton } from '@/components/SheetCloseButton';
import {
  COUNTABLE_LOCATIONS,
  attentionItems,
  listStockRows,
  matchesQuery,
  productsAtLocation,
  quantityLabel,
  recentAdjustments,
  recentReceipts,
  setReorderPoint,
  statusTone,
  tallyLocations,
  type Adjustment,
  type LocationId,
  type StockRow,
} from '@/lib/inventoryStock';
import { formatHst } from '@/lib/inventoryInvoices';
import InventoryReorderCenter from './InventoryReorderCenter';

/* The inventory dashboard: what each location holds, what needs ordering, what just came
   in and what recently moved. Every number comes from a stock row, never from an order. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const WARN = '#a45a06';

type Tab = 'overview' | 'order' | 'activity';

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: SUB }}>{children}</h2>
      {action}
    </div>
  );
}

function Empty({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-[16px] border px-4 py-6 text-center" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
      <p className="text-[13px] font-bold" style={{ color: INK }}>{title}</p>
      <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: SUB }}>{body}</p>
    </div>
  );
}

/** The way into the Reorder Center: advisory suggestions and the seasonal picture. */
function OpenReorderCenter({ onOpen }: { onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98]"
      style={{ borderColor: A, background: 'rgba(0,168,198,0.10)', color: '#0b6e86' }}
    >
      Reorder Center · suggestions and seasonality
    </button>
  );
}

type ThresholdSheetProps = {
  row: StockRow;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function ThresholdSheet({ row, onClose, onSaved }: ThresholdSheetProps) {
  const [value, setValue] = useState(row.reorderPoint === null ? '' : String(row.reorderPoint));
  const [note, setNote] = useState(row.reorderNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsed = value.trim() === '' ? null : Number(value.replace(/[^0-9.]/g, ''));
  const valid = parsed === null || (Number.isFinite(parsed) && parsed >= 0);

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      await setReorderPoint(row, parsed, note);
      onSaved(
        parsed === null
          ? `Reorder alert turned off for ${row.name} at ${row.location?.name ?? 'this location'}.`
          : `${row.name} will be flagged when it drops to ${parsed} units or fewer.`,
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The threshold could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9930] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Reorder threshold">
      <button type="button" aria-label="Close" onClick={onClose} className="absolute inset-0 bg-[#0f2233]/45" />
      <div
        className="relative w-full max-w-lg overscroll-contain rounded-t-[22px] border-t px-4 pb-5 pt-3"
        style={{
          borderColor: HAIRLINE,
          background: '#fffdf8',
          paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)',
          maxHeight: '92vh',
          overflowY: 'auto',
        }}
      >
        <div className="mx-auto mb-3 h-1 w-10 rounded-full" style={{ background: HAIRLINE }} />
        <div className="mb-2 flex items-center justify-between gap-2">
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: A }}>Reorder alert</p>
          <SheetCloseButton onClose={onClose} />
        </div>
        <h2 className="mt-0.5 text-[17px] font-bold leading-snug" style={{ color: INK }}>{row.name}</h2>
        <p className="mt-0.5 text-[11.5px]" style={{ color: SUB }}>
          {row.location?.name ?? 'No location'} · {row.quantity} units on hand
        </p>

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="reorder-point">
          Flag when stock drops to
        </label>
        <input
          id="reorder-point"
          inputMode="decimal"
          type="text"
          value={value}
          onChange={(event) => setValue(event.target.value)}
          placeholder="Leave blank for no alert"
          className="mt-1 min-h-12 w-full rounded-xl border px-3 text-[16px] font-bold tabular-nums outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />
        <p className="mt-1 text-[11px] leading-relaxed" style={{ color: SUB }}>
          Units, not cases. Nothing is flagged until a threshold is set here.
        </p>

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="reorder-note">
          Note (optional)
        </label>
        <input
          id="reorder-note"
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. order 2 cases from Sysco"
          className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />

        {error && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#f3c9c4', background: '#fdecea', color: '#b42318' }}>
            {error}
          </p>
        )}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-12 rounded-xl border text-[13.5px] font-bold"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={!valid || saving}
            className="min-h-12 rounded-xl text-[13.5px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{ background: '#0b8a5f' }}
          >
            {saving ? 'Saving…' : 'Save threshold'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function InventoryStockDashboard({
  onBack,
  onOpenCounts,
  onOpenUsage,
}: {
  onBack: () => void;
  onOpenCounts: (locationId: LocationId) => void;
  onOpenUsage: (locationId: LocationId) => void;
}) {
  const [tab, setTab] = useState<Tab>('overview');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [locationFilter, setLocationFilter] = useState<LocationId | 'all'>('all');
  const [query, setQuery] = useState('');
  const [editing, setEditing] = useState<StockRow | null>(null);
  const [notice, setNotice] = useState('');
  const [reorderOpen, setReorderOpen] = useState(false);

  const load = useCallback(async () => {
    try {
      const [stockRows, products] = await Promise.all([listStockRows(), listCatalogProducts()]);
      setRows(stockRows);
      setCatalog(products);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const { tallies, untracked } = useMemo(() => tallyLocations(rows), [rows]);
  const pool = useMemo(
    () => tallies.find((entry) => entry.location.kind === 'pool') ?? null,
    [tallies],
  );
  const attention = useMemo(
    () => attentionItems(rows, locationFilter === 'all' ? undefined : locationFilter),
    [rows, locationFilter],
  );
  const receipts = useMemo(() => recentReceipts(rows, 12), [rows]);
  const adjustments = useMemo(() => recentAdjustments(rows, 20), [rows]);
  const countedTotal = rows.filter((row) => row.lastCountedAt.trim().length > 0).length;

  const thresholded = rows.filter((row) => row.reorderPoint !== null).length;

  /* The gap list: products below their threshold, plus products with no threshold yet at a
     location where stock has been counted, so the crew can set one deliberately. */
  const withoutThreshold = useMemo(
    () =>
      productsAtLocation(rows, catalog, locationFilter === 'all' ? 'warehouse' : locationFilter)
        .filter((product) => product.row !== null && product.reorderPoint === null)
        .filter((product) => matchesQuery([product.name, product.sku], query)),
    [rows, catalog, locationFilter, query],
  );

  const scopeLabel = locationFilter === 'all'
    ? 'All locations'
    : COUNTABLE_LOCATIONS.find((entry) => entry.id === locationFilter)?.name ?? 'Location';

  if (reorderOpen) {
    return <InventoryReorderCenter onBack={() => { setReorderOpen(false); void load(); }} />;
  }

  return (
    <div className="fixed inset-0 z-[9910] flex flex-col" style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}>
      <header
        className="shrink-0 border-b px-4 pb-0"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)',
          borderColor: HAIRLINE,
          background: 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(253,250,243,0.92) 100%)',
        }}
      >
        <div className="flex items-center gap-3 pb-2">
          <InventoryBackButton onBack={onBack} />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Inventory</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Stock Dashboard</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>{scopeLabel}</p>
          </div>
        </div>
        <div className="flex gap-1 pb-2" role="tablist" aria-label="Dashboard sections">
          {([
            ['overview', 'Overview'],
            ['order', 'To order'],
            ['activity', 'Activity'],
          ] as const).map(([key, label]) => {
            const chosen = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() => { setTab(key); setNotice(''); }}
                className="min-h-10 flex-1 rounded-lg text-[12px] font-bold transition-colors"
                style={{
                  background: chosen ? 'rgba(0,168,198,0.14)' : 'transparent',
                  color: chosen ? '#0b6e86' : SUB,
                }}
              >
                {label}
              </button>
            );
          })}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
        {notice && (
          <p className="mb-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#bfe3cf', background: '#e8f5ee', color: '#0f6b3f' }}>
            {notice}
          </p>
        )}

        {phase === 'loading' && (
          <div className="space-y-2" aria-hidden>
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="h-[86px] animate-pulse rounded-[16px] border" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }} />
            ))}
          </div>
        )}

        {phase === 'error' && (
          <div className="rounded-[18px] border px-4 py-5 text-center" style={{ borderColor: '#f3c9c4', background: '#fdecea' }}>
            <p className="text-[13.5px] font-bold" style={{ color: '#b42318' }}>Stock could not be loaded</p>
            <p className="mt-1 text-[12px] leading-relaxed" style={{ color: '#8a3a33' }}>Nothing was changed.</p>
            <button
              type="button"
              onClick={() => { setPhase('loading'); void load(); }}
              className="mt-3 min-h-11 rounded-xl border px-4 text-[13px] font-bold"
              style={{ borderColor: '#f3c9c4', background: '#ffffff', color: '#b42318' }}
            >
              Try again
            </button>
          </div>
        )}

        {phase === 'ready' && tab === 'overview' && (
          <>
            <SectionTitle>By location</SectionTitle>
            <div className="grid grid-cols-2 gap-2.5">
              {tallies
                .filter(({ location }) => location.kind !== 'pool')
                .map(({ location, products, units, low, out }) => (
                <div
                  key={location.id}
                  className="rounded-[16px] border px-3 py-3"
                  style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                >
                  <p className="truncate text-[12.5px] font-bold" style={{ color: INK }}>{location.name}</p>
                  <p className="mt-1 text-[22px] font-bold leading-none tabular-nums" style={{ color: INK }}>{units}</p>
                  <p className="mt-0.5 text-[10px]" style={{ color: SUB }}>units · {products} products</p>
                  <div className="mt-1.5 flex flex-wrap gap-1">
                    {out > 0 && (
                      <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: '#fdecea', color: '#b42318' }}>
                        {out} out
                      </span>
                    )}
                    {low > 0 && (
                      <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: '#fdf1e0', color: WARN }}>
                        {low} low
                      </span>
                    )}
                    {out === 0 && low === 0 && (
                      <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: '#eef3f7', color: SUB }}>
                        nothing flagged
                      </span>
                    )}
                  </div>
                  <div className="mt-2 flex gap-1.5">
                    <button
                      type="button"
                      onClick={() => onOpenCounts(location.id)}
                      className="min-h-9 flex-1 rounded-lg border text-[10.5px] font-bold"
                      style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                    >
                      Count
                    </button>
                    <button
                      type="button"
                      onClick={() => onOpenUsage(location.id)}
                      className="min-h-9 flex-1 rounded-lg border text-[10.5px] font-bold"
                      style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
                    >
                      Use
                    </button>
                  </div>
                </div>
                ))}
            </div>
            {pool && (pool.units !== 0 || pool.products > 0) ? (
              <div className="mt-2.5 flex items-center gap-2 rounded-[14px] border px-3 py-2.5" style={{ borderColor: '#f0dcb4', background: '#fdf6e7' }}>
                <div className="min-w-0 flex-1">
                  <p className="text-[12px] font-bold" style={{ color: INK }}>Unassigned stock</p>
                  <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                    {pool.units} units across {pool.products} product{pool.products === 1 ? '' : 's'} that belong to no vessel yet. Not counted in any location above.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenCounts('unassigned')}
                  className="min-h-11 shrink-0 rounded-lg border px-3 text-[11px] font-bold"
                  style={{ borderColor: '#e6cf9f', background: '#ffffff', color: WARN }}
                >
                  Move it
                </button>
              </div>
            ) : null}
            {untracked > 0 && (
              <p className="mt-2 text-[11px]" style={{ color: WARN }}>
                {untracked} product{untracked === 1 ? '' : 's'} sit{untracked === 1 ? 's' : ''} with no location. Count them at a location to place them.
              </p>
            )}

            <p className="mt-3 text-[11px]" style={{ color: SUB }}>
              {rows.length} stock records · {countedTotal} counted at least once · {thresholded} with a reorder point
            </p>

            <OpenReorderCenter onOpen={() => setReorderOpen(true)} />

            <div className="mt-4">
              <SectionTitle>Needs attention</SectionTitle>
              {attention.length === 0 ? (
                <Empty
                  title="Nothing is below its threshold"
                  body={thresholded === 0 ? 'No reorder points are set yet, so nothing can be flagged. Set one on an item in To order.' : 'Every counted product is above its reorder point.'}
                />
              ) : (
                <ul className="space-y-2">
                  {attention.slice(0, 12).map((item) => {
                    const tone = statusTone(item.status);
                    return (
                      <li
                        key={item.row.rowId}
                        className="rounded-[14px] border px-3 py-2.5"
                        style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <p className="min-w-0 flex-1 truncate text-[12.5px] font-bold" style={{ color: INK }}>{item.row.name}</p>
                          <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: tone.bg, color: tone.text }}>
                            {item.status}
                          </span>
                        </div>
                        <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                          {item.row.location?.name ?? 'No location'} · {item.row.quantity} on hand
                          {item.row.reorderPoint !== null ? ` · alert at ${item.row.reorderPoint}` : ''}
                        </p>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          </>
        )}

        {phase === 'ready' && tab === 'order' && (
          <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Filter by location">
              <button
                type="button"
                onClick={() => setLocationFilter('all')}
                aria-pressed={locationFilter === 'all'}
                className="min-h-11 rounded-xl border text-[12px] font-bold"
                style={{
                  borderColor: locationFilter === 'all' ? A : HAIRLINE,
                  background: locationFilter === 'all' ? 'rgba(0,168,198,0.12)' : '#ffffff',
                  color: locationFilter === 'all' ? '#0b6e86' : INK,
                }}
              >
                All locations
              </button>
              {COUNTABLE_LOCATIONS.map((location) => {
                const chosen = locationFilter === location.id;
                return (
                  <button
                    key={location.id}
                    type="button"
                    onClick={() => setLocationFilter(location.id)}
                    aria-pressed={chosen}
                    className="min-h-11 rounded-xl border text-[12px] font-bold"
                    style={{
                      borderColor: chosen ? A : HAIRLINE,
                      background: chosen ? 'rgba(0,168,198,0.12)' : '#ffffff',
                      color: chosen ? '#0b6e86' : INK,
                    }}
                  >
                    {location.name}
                  </button>
                );
              })}
            </div>

            <OpenReorderCenter onOpen={() => setReorderOpen(true)} />

            <div className="mt-4">
              <SectionTitle>Approaching reorder point</SectionTitle>
              {attention.length === 0 ? (
                <Empty title="Nothing to order" body="No counted product is at or below its reorder point." />
              ) : (
                <ul className="space-y-2">
                  {attention.map((item) => {
                    const tone = statusTone(item.status);
                    return (
                      <li
                        key={item.row.rowId}
                        className="rounded-[14px] border px-3 py-2.5"
                        style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-[12.5px] font-bold" style={{ color: INK }}>{item.row.name}</p>
                            <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                              {item.row.location?.name ?? 'No location'} · {item.row.quantity} on hand
                              {item.row.reorderPoint !== null ? ` · alert at ${item.row.reorderPoint}` : ''}
                              {item.shortfall !== null && item.shortfall > 0 ? ` · ${item.shortfall} short` : ''}
                            </p>
                            {item.row.reorderNote && (
                              <p className="mt-0.5 truncate text-[11px]" style={{ color: WARN }}>{item.row.reorderNote}</p>
                            )}
                          </div>
                          <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: tone.bg, color: tone.text }}>
                            {item.status}
                          </span>
                        </div>
                        <button
                          type="button"
                          onClick={() => setEditing(item.row)}
                          className="mt-2 min-h-9 w-full rounded-lg border text-[11px] font-bold"
                          style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                        >
                          Change threshold
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            <div className="mt-4">
              <SectionTitle>No reorder point set</SectionTitle>
              <input
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search name or SKU"
                aria-label="Search products without a threshold"
                className="min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
                style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
              />
              {withoutThreshold.length === 0 ? (
                <p className="mt-2 text-[11.5px] leading-relaxed" style={{ color: SUB }}>
                  {locationFilter === 'all'
                    ? 'Stock is counted at Shared Storage first here. Pick a location above to see its products.'
                    : 'Every counted product at this location already has a reorder point.'}
                </p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {withoutThreshold.slice(0, 25).map((product) => (
                    <li key={product.catalogId}>
                      <button
                        type="button"
                        onClick={() => product.row && setEditing(product.row)}
                        className="flex min-h-11 w-full items-center gap-2 rounded-xl border px-3 py-2 text-left"
                        style={{ borderColor: HAIRLINE, background: '#ffffff' }}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[12px] font-semibold" style={{ color: INK }}>{product.name}</span>
                          <span className="block truncate text-[10.5px]" style={{ color: SUB }}>{product.sku} · {product.quantity} units</span>
                        </span>
                        <span className="shrink-0 text-[10.5px] font-bold" style={{ color: '#0b6e86' }}>Set</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}

        {phase === 'ready' && tab === 'activity' && (
          <>
            <SectionTitle>Recently received</SectionTitle>
            {receipts.length === 0 ? (
              <Empty title="No deliveries received yet" body="Products land here only when an approved invoice is received into stock." />
            ) : (
              <ul className="space-y-2">
                {receipts.map((receipt) => (
                  <li
                    key={`${receipt.rowId}-${receipt.receivedAt}`}
                    className="rounded-[14px] border px-3 py-2.5"
                    style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                  >
                    <p className="truncate text-[12.5px] font-bold" style={{ color: INK }}>{receipt.name}</p>
                    <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                      {receipt.locationName} · {receipt.vendor || 'Vendor not recorded'}
                      {receipt.documentId ? ` · ${receipt.documentId}` : ''}
                    </p>
                    <p className="mt-0.5 text-[10.5px]" style={{ color: SUB }}>{formatHst(receipt.receivedAt)}</p>
                  </li>
                ))}
              </ul>
            )}

            <div className="mt-4">
              <SectionTitle>Recent adjustments</SectionTitle>
              {adjustments.length === 0 ? (
                <Empty title="No adjustments yet" body="Counts and usage that change a quantity appear here." />
              ) : (
                <ul className="space-y-2">
                  {adjustments.map((entry: Adjustment) => (
                    <li
                      key={`${entry.rowId}-${entry.at}-${entry.kind}`}
                      className="rounded-[14px] border px-3 py-2.5"
                      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[12.5px] font-bold" style={{ color: INK }}>{entry.name}</p>
                          <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                            {entry.locationName} · {entry.kind === 'count' ? 'count' : 'usage'} · {quantityLabel(entry.entered, entry.unit)}
                            {entry.authorizedNegative ? ' · went negative with crew authorization' : ''}
                          </p>
                          {entry.reason && <p className="mt-0.5 line-clamp-2 text-[11px]" style={{ color: INK }}>{entry.reason}</p>}
                          <p className="mt-0.5 text-[10.5px]" style={{ color: SUB }}>
                            {entry.by || 'Crew member'} · {formatHst(entry.at)}
                          </p>
                        </div>
                        <span
                          className="shrink-0 text-[12.5px] font-bold tabular-nums"
                          style={{ color: entry.delta > 0 ? '#0f6b3f' : '#b42318' }}
                        >
                          {entry.delta > 0 ? `+${entry.delta}` : entry.delta}
                        </span>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </div>

      {editing && (
        <ThresholdSheet
          row={editing}
          onClose={() => setEditing(null)}
          onSaved={(message) => {
            setEditing(null);
            setNotice(message);
            void load();
          }}
        />
      )}
    </div>
  );
}

export default InventoryStockDashboard;
