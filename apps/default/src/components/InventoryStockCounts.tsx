import { useCallback, useEffect, useMemo, useState } from 'react';
import { listCatalogProducts, type CatalogProduct } from '@/lib/inventoryCatalog';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { SheetCloseButton } from '@/components/SheetCloseButton';
import {
  COUNTABLE_LOCATIONS,
  listStockRows,
  matchesQuery,
  productsAtLocation,
  recordCount,
  statusTone,
  type LocationId,
  type ProductAtLocation,
  type StockLocation,
  type StockRow,
} from '@/lib/inventoryStock';
import { UNIT_WORD, availableUnits, type QuantityUnit } from '@/lib/inventoryPacks';
import { formatHst } from '@/lib/inventoryInvoices';

/* Counting stock on one vessel or in shared storage.
   The list is the catalog joined to that location's rows, so a product nobody has counted
   there yet still appears, at zero, ready for its first count. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const WARN = '#a45a06';

type Phase = 'loading' | 'ready' | 'error';

function LocationPicker({
  value,
  onChange,
}: {
  value: LocationId;
  onChange: (id: LocationId) => void;
}) {
  return (
    <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose a location">
      {COUNTABLE_LOCATIONS.map((location) => {
        const chosen = location.id === value;
        return (
          <button
            key={location.id}
            type="button"
            onClick={() => onChange(location.id)}
            aria-pressed={chosen}
            className="min-h-12 rounded-xl border px-2 text-[13px] font-bold transition-transform active:scale-[0.97]"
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
  );
}

type CountSheetProps = {
  location: StockLocation;
  product: ProductAtLocation;
  by: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function CountSheet({ location, product, by, onClose, onSaved }: CountSheetProps) {
  const units = useMemo(() => ['each', ...availableUnits(product.packInfo)] as QuantityUnit[], [product.packInfo]);
  const [unit, setUnit] = useState<QuantityUnit>(units.includes('case') ? 'case' : 'each');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const parsed = Number(amount.replace(/[^0-9.]/g, ''));
  const valid = Number.isFinite(parsed) && parsed >= 0 && amount.trim().length > 0;

  const perUnit = unit === 'case' ? product.packInfo.perCase : unit === 'pack' ? product.packInfo.perPack : 1;
  const resulting = valid && perUnit !== null ? Math.round(parsed * perUnit * 1000) / 1000 : null;

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await recordCount({ product, location, entered: parsed, unit, by, reason });
      const change = result.delta === 0 ? 'no change' : `${result.delta > 0 ? '+' : ''}${result.delta}`;
      const journaled = result.ledgerRowId !== null;
      onSaved(
        `${product.name} counted at ${location.name}: ${result.quantity} units (${change}).${
          journaled ? '' : ' Warning: the count saved but was not journaled to the ledger.'
        }`
      );
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The count could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9930] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={`Count ${product.name}`}>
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
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: A }}>
            Count at {location.name}
          </p>
          <SheetCloseButton onClose={onClose} />
        </div>
        {/* tap-outside dismissal stays available; the button above is the visible way out */}
        <h2 className="mt-0.5 text-[17px] font-bold leading-snug" style={{ color: INK }}>{product.name}</h2>
        <p className="mt-0.5 text-[11.5px]" style={{ color: SUB }}>
          SKU {product.sku || 'not listed'}
          {product.packLabel ? ` · ${product.packLabel}` : ''}
        </p>
        <p className="mt-1.5 text-[12px]" style={{ color: INK }}>
          On hand now: <strong>{product.quantity} units</strong>
          {product.row ? ` · last counted ${formatHst(product.row.lastCountedAt)}` : ' · never counted here'}
        </p>

        <div className="mt-3.5 flex gap-2" role="group" aria-label="Count in">
          {units.map((option) => {
            const chosen = option === unit;
            return (
              <button
                key={option}
                type="button"
                onClick={() => setUnit(option)}
                aria-pressed={chosen}
                className="min-h-11 flex-1 rounded-xl border text-[12.5px] font-bold transition-transform active:scale-[0.97]"
                style={{
                  borderColor: chosen ? A : HAIRLINE,
                  background: chosen ? 'rgba(0,168,198,0.12)' : '#ffffff',
                  color: chosen ? '#0b6e86' : INK,
                }}
              >
                {UNIT_WORD[option]}s
              </button>
            );
          })}
        </div>

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="count-amount">
          How many did you count
        </label>
        <input
          id="count-amount"
          inputMode="decimal"
          type="text"
          value={amount}
          onChange={(event) => setAmount(event.target.value)}
          placeholder="0"
          className="mt-1 min-h-12 w-full rounded-xl border px-3 text-[18px] font-bold tabular-nums outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />
        {resulting !== null && resulting !== product.quantity && (
          <p className="mt-1.5 text-[12px]" style={{ color: WARN }}>
            This will set stock to {resulting} units (was {product.quantity}).
          </p>
        )}
        {unit !== 'each' && perUnit === null && (
          <p className="mt-1.5 text-[12px]" style={{ color: WARN }}>
            The catalog does not state how many units a {UNIT_WORD[unit]} holds, so this cannot be counted that way. Count units instead.
          </p>
        )}

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="count-reason">
          Note (optional)
        </label>
        <input
          id="count-reason"
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="e.g. weekly count, found an extra case"
          className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />

        {error && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#f3c9c4', background: '#fdecea', color: '#b42318' }}>
            {error}
          </p>
        )}

        <p className="mt-2.5 text-[10.5px] leading-relaxed" style={{ color: SUB }}>
          Recorded by {by || 'a crew member'} with the Hawaii time of this count.
        </p>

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
            {saving ? 'Saving…' : 'Save count'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function InventoryStockCounts({
  onBack,
  capturedBy,
  initialLocation,
}: {
  onBack: () => void;
  capturedBy: string;
  initialLocation?: LocationId;
}) {
  const [location, setLocation] = useState<LocationId>(initialLocation ?? 'warehouse');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [query, setQuery] = useState('');
  const [onlyAttention, setOnlyAttention] = useState(false);
  const [counting, setCounting] = useState<ProductAtLocation | null>(null);
  const [notice, setNotice] = useState('');
  const [noticeError, setNoticeError] = useState(false);

  const load = useCallback(async () => {
    try {
      const [stockRows, products] = await Promise.all([listStockRows(), listCatalogProducts()]);
      setRows(stockRows);
      setCatalog(products);
      setPhase('ready');
    } catch {
      setPhase(rows.length > 0 ? 'ready' : 'error');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const current = COUNTABLE_LOCATIONS.find((entry) => entry.id === location) ?? COUNTABLE_LOCATIONS[3];

  const products = useMemo(
    () => productsAtLocation(rows, catalog, current.id),
    [rows, catalog, current.id],
  );

  const visible = useMemo(
    () =>
      products.filter((product) => {
        if (!matchesQuery([product.name, product.sku], query)) return false;
        if (!onlyAttention) return true;
        return product.status === 'Low' || product.status === 'Out of Stock';
      }),
    [products, query, onlyAttention],
  );

  const counted = products.filter((product) => product.row !== null && product.quantity > 0).length;

  return (
    <div className="fixed inset-0 z-[9910] flex flex-col" style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}>
      <header
        className="shrink-0 border-b px-4 pb-3"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)',
          borderColor: HAIRLINE,
          background: 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(253,250,243,0.92) 100%)',
        }}
      >
        <div className="flex items-center gap-3">
          <InventoryBackButton onBack={onBack} />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Inventory</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Stock Counts</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>{current.name}</p>
          </div>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
        <LocationPicker value={location} onChange={(id) => { setLocation(id); setNotice(''); }} />

        <div className="mt-3 flex gap-2">
          <div className="relative min-w-0 flex-1">
            <svg
              aria-hidden
              width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2" strokeLinecap="round"
              className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2"
            >
              <circle cx="11" cy="11" r="7" />
              <line x1="20" y1="20" x2="16.6" y2="16.6" />
            </svg>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or SKU"
              aria-label="Search products"
              className="min-h-11 w-full rounded-xl border pl-9 pr-3 text-[14px] outline-none focus:ring-2"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            />
          </div>
          <button
            type="button"
            onClick={() => setOnlyAttention((value) => !value)}
            aria-pressed={onlyAttention}
            className="min-h-11 shrink-0 rounded-xl border px-3 text-[12px] font-bold"
            style={{
              borderColor: onlyAttention ? WARN : HAIRLINE,
              background: onlyAttention ? '#fdf1e0' : '#ffffff',
              color: onlyAttention ? WARN : INK,
            }}
          >
            Low only
          </button>
        </div>

        {notice && (
          <p
            className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed"
            style={
              noticeError
                ? { borderColor: '#f3c9c4', background: '#fdecea', color: '#b42318' }
                : { borderColor: '#bfe3cf', background: '#e8f5ee', color: '#0f6b3f' }
            }
          >
            {notice}
          </p>
        )}

        {phase === 'loading' && (
          <div className="mt-3 space-y-2" aria-hidden>
            {[0, 1, 2, 3, 4].map((key) => (
              <div key={key} className="h-[68px] animate-pulse rounded-[16px] border" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }} />
            ))}
          </div>
        )}

        {phase === 'error' && (
          <div className="mt-4 rounded-[18px] border px-4 py-5 text-center" style={{ borderColor: '#f3c9c4', background: '#fdecea' }}>
            <p className="text-[13.5px] font-bold" style={{ color: '#b42318' }}>Stock could not be loaded</p>
            <p className="mt-1 text-[12px] leading-relaxed" style={{ color: '#8a3a33' }}>
              Nothing was changed. Check the signal and try again.
            </p>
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

        {phase === 'ready' && (
          <>
            <p className="mt-3 text-[11px]" style={{ color: SUB }}>
              {counted} of {products.length} products counted at {current.name}
            </p>
            <ul className="mt-2 space-y-2">
              {visible.map((product) => {
                const tone = statusTone(product.status);
                return (
                  <li key={product.catalogId}>
                    <button
                      type="button"
                      onClick={() => { setCounting(product); setNotice(''); }}
                      className="flex min-h-[72px] w-full items-center gap-3 rounded-[16px] border px-3.5 py-3 text-left transition-transform active:scale-[0.985]"
                      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-bold leading-tight" style={{ color: INK }}>
                          {product.name}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px]" style={{ color: SUB }}>
                          {product.sku || 'No SKU'}
                          {product.packLabel ? ` · ${product.packLabel}` : ''}
                        </span>
                        <span className="mt-1 flex items-center gap-1.5">
                          <span aria-hidden className="h-1.5 w-1.5 rounded-full" style={{ background: tone.dot }} />
                          <span className="text-[10.5px] font-semibold" style={{ color: tone.text }}>{product.status}</span>
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[17px] font-bold tabular-nums leading-none" style={{ color: INK }}>
                          {product.quantity}
                        </span>
                        <span className="mt-1 block text-[10px]" style={{ color: SUB }}>units</span>
                      </span>
                      <svg aria-hidden width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#8aa4b5" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
                        <polyline points="9 18 15 12 9 6" />
                      </svg>
                    </button>
                  </li>
                );
              })}
            </ul>
            {visible.length === 0 && (
              <div className="mt-4 rounded-[18px] border px-4 py-8 text-center" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }}>
                <p className="text-[13.5px] font-bold" style={{ color: INK }}>
                  {query ? 'No product matches that search' : 'Nothing needs attention here'}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed" style={{ color: SUB }}>
                  {query ? 'Try the SKU number, or a shorter part of the name.' : 'Every product at this location is above its reorder point.'}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {counting && (
        <CountSheet
          location={current}
          product={counting}
          by={capturedBy}
          onClose={() => setCounting(null)}
          onSaved={(message) => {
            setCounting(null);
            setNotice(message);
            setNoticeError(false);
            void load();
          }}
        />
      )}
    </div>
  );
}

export default InventoryStockCounts;
