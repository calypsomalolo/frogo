import { useCallback, useEffect, useMemo, useState } from 'react';
import { listCatalogProducts, type CatalogProduct } from '@/lib/inventoryCatalog';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { SheetCloseButton } from '@/components/SheetCloseButton';
import {
  COUNTABLE_LOCATIONS,
  listStockRows,
  matchesQuery,
  productsAtLocation,
  quantityLabel,
  recentAdjustments,
  recordUsage,
  type Adjustment,
  type LocationId,
  type ProductAtLocation,
  type StockLocation,
  type StockRow,
} from '@/lib/inventoryStock';
import { UNIT_WORD, availableUnits, type QuantityUnit } from '@/lib/inventoryPacks';
import { formatHst } from '@/lib/inventoryInvoices';

/* Taking stock off one location for use aboard. The deduction always names the location,
   so using a case on Calypso never moves the same product in shared storage. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const DANGER = '#b42318';
const WARN = '#a45a06';

type UseSheetProps = {
  location: StockLocation;
  product: ProductAtLocation;
  by: string;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function UseSheet({ location, product, by, onClose, onSaved }: UseSheetProps) {
  const units = useMemo(() => ['each', ...availableUnits(product.packInfo)] as QuantityUnit[], [product.packInfo]);
  const [unit, setUnit] = useState<QuantityUnit>('each');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [allowNegative, setAllowNegative] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [needsNegative, setNeedsNegative] = useState(false);

  const parsed = Number(amount.replace(/[^0-9.]/g, ''));
  const valid = Number.isFinite(parsed) && parsed > 0 && amount.trim().length > 0;
  const perUnit = unit === 'case' ? product.packInfo.perCase : unit === 'pack' ? product.packInfo.perPack : 1;
  const taking = valid && perUnit !== null ? Math.round(parsed * perUnit * 1000) / 1000 : null;
  const after = taking === null ? null : Math.round((product.quantity - taking) * 1000) / 1000;

  const save = async () => {
    if (!valid || saving) return;
    setSaving(true);
    setError('');
    try {
      const result = await recordUsage({
        product,
        location,
        entered: parsed,
        unit,
        reason,
        by,
        allowNegative,
      });
      const journaled = result.ledgerRowId !== null;
      onSaved(
        `${result.taken} units of ${product.name} used at ${location.name}. ${result.quantity} left.${
          journaled ? '' : ' Warning: usage saved but not journaled to the ledger.'
        }`
      );
    } catch (failure) {
      const message = failure instanceof Error ? failure.message : 'The usage could not be saved. Try again.';
      setError(message);
      if (message.toLowerCase().includes('below zero')) setNeedsNegative(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9930] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={`Use ${product.name}`}>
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
            Use at {location.name}
          </p>
          <SheetCloseButton onClose={onClose} />
        </div>
        <h2 className="mt-0.5 text-[17px] font-bold leading-snug" style={{ color: INK }}>{product.name}</h2>
        <p className="mt-0.5 text-[11.5px]" style={{ color: SUB }}>
          SKU {product.sku || 'not listed'}
          {product.packLabel ? ` · ${product.packLabel}` : ''}
        </p>
        <p className="mt-1.5 text-[12px]" style={{ color: INK }}>
          On hand at {location.name}: <strong>{product.quantity} units</strong>
        </p>

        {!product.row && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#f3c9c4', background: '#fdecea', color: DANGER }}>
            There is no stock record for this product at {location.name} yet. Count it before using it, so the numbers stay true.
          </p>
        )}

        <div className="mt-3.5 flex gap-2" role="group" aria-label="Use in">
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

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="use-amount">
          How many did you use
        </label>
        <input
          id="use-amount"
          inputMode="decimal"
          type="text"
          value={amount}
          onChange={(event) => { setAmount(event.target.value); setNeedsNegative(false); }}
          placeholder="0"
          className="mt-1 min-h-12 w-full rounded-xl border px-3 text-[18px] font-bold tabular-nums outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />
        {after !== null && (
          <p className="mt-1.5 text-[12px]" style={{ color: after < 0 ? DANGER : SUB }}>
            {after < 0
              ? `That is more than is on hand. It would leave ${after} units.`
              : `${after} units would be left at ${location.name}.`}
          </p>
        )}

        {/* Offered the moment the entry would cross zero, because the save is blocked until
            it is ticked. Waiting for a failed save would leave the crew with no way through. */}
        {(needsNegative || (after !== null && after < 0)) && (
          <label className="mt-3 flex items-start gap-2.5 rounded-xl border px-3 py-2.5" style={{ borderColor: '#f3c9c4', background: '#fdf3f2' }}>
            <input
              type="checkbox"
              checked={allowNegative}
              onChange={(event) => setAllowNegative(event.target.checked)}
              className="mt-0.5 h-5 w-5 shrink-0"
            />
            <span className="text-[12px] leading-relaxed" style={{ color: DANGER }}>
              Yes, allow this use to take stock below zero. This is recorded as an authorized adjustment.
            </span>
          </label>
        )}

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="use-reason">
          What was it used for
        </label>
        <input
          id="use-reason"
          type="text"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          placeholder="e.g. breakfast service, snorkel trip"
          className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />

        {error && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#f3c9c4', background: '#fdecea', color: DANGER }}>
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
            disabled={!valid || saving || !product.row}
            className="min-h-12 rounded-xl text-[13.5px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{ background: '#b4531f' }}
          >
            {saving ? 'Saving…' : 'Record use'}
          </button>
        </div>
      </div>
    </div>
  );
}

export function InventoryStockUsage({
  onBack,
  capturedBy,
  initialLocation,
}: {
  onBack: () => void;
  capturedBy: string;
  initialLocation?: LocationId;
}) {
  const [tab, setTab] = useState<'record' | 'history'>('record');
  const [location, setLocation] = useState<LocationId>(initialLocation ?? 'calypso');
  const [rows, setRows] = useState<StockRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [query, setQuery] = useState('');
  const [using, setUsing] = useState<ProductAtLocation | null>(null);
  const [notice, setNotice] = useState('');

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

  const current = COUNTABLE_LOCATIONS.find((entry) => entry.id === location) ?? COUNTABLE_LOCATIONS[0];

  const products = useMemo(
    () => productsAtLocation(rows, catalog, current.id),
    [rows, catalog, current.id],
  );

  /* Only products that actually hold stock at this location can be used here. */
  const usable = useMemo(
    () => products.filter((product) => product.row !== null && matchesQuery([product.name, product.sku], query)),
    [products, query],
  );

  const usageHistory: Adjustment[] = useMemo(() => recentAdjustments(rows, 60, 'usage'), [rows]);

  const filteredHistory = useMemo(
    () =>
      usageHistory.filter((entry) =>
        matchesQuery(
          [entry.name, entry.sku, entry.locationName, entry.reason ?? '', entry.by],
          query,
        ),
      ),
    [usageHistory, query],
  );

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
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Stock Usage</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>
              {tab === 'record' ? current.name : 'Every deduction, newest first'}
            </p>
          </div>
        </div>
        <div className="flex gap-1 pb-2" role="tablist" aria-label="Usage sections">
          {(['record', 'history'] as const).map((key) => {
            const chosen = tab === key;
            return (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={chosen}
                onClick={() => { setTab(key); setNotice(''); }}
                className="min-h-10 flex-1 rounded-lg text-[12.5px] font-bold transition-colors"
                style={{
                  background: chosen ? 'rgba(0,168,198,0.14)' : 'transparent',
                  color: chosen ? '#0b6e86' : SUB,
                }}
              >
                {key === 'record' ? 'Record use' : 'Usage history'}
              </button>
            );
          })}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
        {tab === 'record' && (
          <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose a location">
              {COUNTABLE_LOCATIONS.map((entry) => {
                const chosen = entry.id === location;
                return (
                  <button
                    key={entry.id}
                    type="button"
                    onClick={() => setLocation(entry.id)}
                    aria-pressed={chosen}
                    className="min-h-12 rounded-xl border px-2 text-[13px] font-bold transition-transform active:scale-[0.97]"
                    style={{
                      borderColor: chosen ? A : HAIRLINE,
                      background: chosen ? 'rgba(0,168,198,0.12)' : '#ffffff',
                      color: chosen ? '#0b6e86' : INK,
                    }}
                  >
                    {entry.name}
                  </button>
                );
              })}
            </div>

            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search name or SKU"
              aria-label="Search products"
              className="mt-3 min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            />

            {notice && (
              <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#bfe3cf', background: '#e8f5ee', color: '#0f6b3f' }}>
                {notice}
              </p>
            )}

            {phase === 'loading' && (
              <div className="mt-3 space-y-2" aria-hidden>
                {[0, 1, 2, 3].map((key) => (
                  <div key={key} className="h-[62px] animate-pulse rounded-[16px] border" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }} />
                ))}
              </div>
            )}

            {phase === 'error' && (
              <div className="mt-4 rounded-[18px] border px-4 py-5 text-center" style={{ borderColor: '#f3c9c4', background: '#fdecea' }}>
                <p className="text-[13.5px] font-bold" style={{ color: DANGER }}>Stock could not be loaded</p>
                <p className="mt-1 text-[12px] leading-relaxed" style={{ color: '#8a3a33' }}>Nothing was changed.</p>
                <button
                  type="button"
                  onClick={() => { setPhase('loading'); void load(); }}
                  className="mt-3 min-h-11 rounded-xl border px-4 text-[13px] font-bold"
                  style={{ borderColor: '#f3c9c4', background: '#ffffff', color: DANGER }}
                >
                  Try again
                </button>
              </div>
            )}

            {phase === 'ready' && (
              <ul className="mt-3 space-y-2">
                {usable.map((product) => (
                  <li key={product.catalogId}>
                    <button
                      type="button"
                      onClick={() => { setUsing(product); setNotice(''); }}
                      className="flex min-h-[66px] w-full items-center gap-3 rounded-[16px] border px-3.5 py-3 text-left transition-transform active:scale-[0.985]"
                      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[13.5px] font-bold leading-tight" style={{ color: INK }}>{product.name}</span>
                        <span className="mt-0.5 block truncate text-[11px]" style={{ color: SUB }}>
                          {product.sku || 'No SKU'}
                          {product.packLabel ? ` · ${product.packLabel}` : ''}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-[15px] font-bold tabular-nums leading-none" style={{ color: INK }}>{product.quantity}</span>
                        <span className="mt-1 block text-[10px]" style={{ color: SUB }}>units</span>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}

            {phase === 'ready' && usable.length === 0 && (
              <div className="mt-4 rounded-[18px] border px-4 py-8 text-center" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }}>
                <p className="text-[13.5px] font-bold" style={{ color: INK }}>
                  {query ? 'No product matches that search' : `Nothing is counted at ${current.name} yet`}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed" style={{ color: SUB }}>
                  {query ? 'Try the SKU number, or a shorter part of the name.' : 'Count stock at this location first, then usage can come off it.'}
                </p>
              </div>
            )}
          </>
        )}

        {tab === 'history' && (
          <>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search product, vessel or reason"
              aria-label="Search usage history"
              className="min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            />
            <p className="mt-3 text-[11px]" style={{ color: SUB }}>
              {filteredHistory.length} deduction{filteredHistory.length === 1 ? '' : 's'} recorded
            </p>
            <ul className="mt-2 space-y-2">
              {filteredHistory.map((entry) => (
                <li
                  key={`${entry.rowId}-${entry.at}`}
                  className="rounded-[16px] border px-3.5 py-3"
                  style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
                >
                  <div className="flex items-start justify-between gap-2">
                    <p className="min-w-0 flex-1 truncate text-[13px] font-bold" style={{ color: INK }}>{entry.name}</p>
                    <span className="shrink-0 text-[13px] font-bold tabular-nums" style={{ color: DANGER }}>{entry.delta}</span>
                  </div>
                  <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>
                    {entry.locationName} · {quantityLabel(entry.entered, entry.unit)} used
                  </p>
                  {entry.authorizedNegative && (
                    <p className="mt-0.5 text-[10.5px] font-bold" style={{ color: WARN }}>Authorized below zero</p>
                  )}
                  {entry.reason && <p className="mt-1 line-clamp-2 text-[11.5px] leading-snug" style={{ color: INK }}>{entry.reason}</p>}
                  <p className="mt-1 text-[10.5px]" style={{ color: SUB }}>
                    {entry.by || 'Crew member'} · {formatHst(entry.at)}
                  </p>
                </li>
              ))}
            </ul>
            {filteredHistory.length === 0 && (
              <div className="mt-4 rounded-[18px] border px-4 py-8 text-center" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }}>
                <p className="text-[13.5px] font-bold" style={{ color: INK }}>
                  {usageHistory.length === 0 ? 'No usage recorded yet' : 'Nothing matches that search'}
                </p>
                <p className="mt-1 text-[12px] leading-relaxed" style={{ color: SUB }}>
                  {usageHistory.length === 0 ? 'Deductions you record will appear here with who took them and when.' : 'Try a product name, a vessel, or the reason.'}
                </p>
              </div>
            )}
          </>
        )}
      </div>

      {using && (
        <UseSheet
          location={current}
          product={using}
          by={capturedBy}
          onClose={() => setUsing(null)}
          onSaved={(message) => {
            setUsing(null);
            setNotice(message);
            void load();
          }}
        />
      )}
    </div>
  );
}

export default InventoryStockUsage;
