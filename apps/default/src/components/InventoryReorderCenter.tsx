import * as React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { listCatalogProducts, type CatalogProduct } from '@/lib/inventoryCatalog';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { SheetCloseButton } from '@/components/SheetCloseButton';
import {
  COUNTABLE_LOCATIONS,
  listStockRows,
  type LocationId,
} from '@/lib/inventoryStock';
import {
  DEFAULT_DAYS_OF_COVER,
  DEFAULT_LEAD_TIME_DAYS,
  buildSeasonality,
  listPlanningRows,
  listPurchaseHistory,
  readiness,
  recommendationsFor,
  recordSuggestions,
  savePlanningSettings,
  supplierHistory,
  todayHst,
  type PlanningRow,
  type PurchaseRecord,
  type ReorderRecommendation,
  type Seasonality,
} from '@/lib/inventoryPlanning';
import { ReorderSuggestionCard } from '@/components/inventory/ReorderSuggestionCard';

/* Reorder Center: the advisory order, the seasonal purchasing pattern and what each
   location still needs before its advice is real. Every number is either a count the crew
   made, a usage entry the crew logged, or a purchase the ship placed. Nothing here orders
   anything, and nothing here writes a quantity. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const GREEN = '#0f6b3f';
const GREEN_BG = '#e8f5ee';
const AMBER = '#a45a06';
const AMBER_BG = '#fdf1e0';
const RED = '#b42318';
const RED_BG = '#fdecea';
const SLATE_BG = '#eef3f7';
const MONTH_LETTERS = ['J', 'F', 'M', 'A', 'M', 'J', 'J', 'A', 'S', 'O', 'N', 'D'];

type Tab = 'reorder' | 'season' | 'readiness';

function card(): React.CSSProperties {
  return { borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' };
}

function money(value: number | null): string {
  if (value === null) return '—';
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
}

function dayLabel(iso: string): string {
  if (!iso || iso.length < 10) return '—';
  return new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  }).format(new Date(`${iso}T12:00:00Z`));
}

function SectionTitle({ children, action }: { children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="mb-2 flex items-center justify-between gap-2">
      <h2 className="text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: SUB }}>{children}</h2>
      {action}
    </div>
  );
}

function BasisChip({ basis }: { basis: ReorderRecommendation['basis'] }) {
  if (basis === 'verified-usage') {
    return (
      <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: GREEN_BG, color: GREEN }}>
        Verified usage
      </span>
    );
  }
  if (basis === 'purchasing-estimate') {
    return (
      <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: AMBER_BG, color: AMBER }}>
        Estimate
      </span>
    );
  }
  return (
    <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: SLATE_BG, color: SUB }}>
      Awaiting count
    </span>
  );
}

function NumberField({
  id,
  label,
  hint,
  value,
  onChange,
  placeholder,
}: {
  id: string;
  label: string;
  hint?: string;
  value: string;
  onChange: (next: string) => void;
  placeholder?: string;
}) {
  return (
    <div>
      <label className="block text-[11px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }} htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        inputMode="decimal"
        type="text"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="mt-1 min-h-12 w-full rounded-xl border px-3 text-[16px] font-bold tabular-nums outline-none focus:ring-2"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
      />
      {hint && <p className="mt-1 text-[10.5px] leading-snug" style={{ color: SUB }}>{hint}</p>}
    </div>
  );
}

function toNumber(raw: string): number | null {
  const clean = raw.trim();
  if (clean === '') return null;
  const parsed = Number(clean.replace(/[^0-9.]/g, ''));
  return Number.isFinite(parsed) ? parsed : null;
}

type SettingsSheetProps = {
  row: PlanningRow;
  onClose: () => void;
  onSaved: (message: string) => void;
};

function SettingsSheet({ row, onClose, onSaved }: SettingsSheetProps) {
  const [minimum, setMinimum] = useState(row.minimumStock === null ? '' : String(row.minimumStock));
  const [threshold, setThreshold] = useState(row.reorderPoint === null ? '' : String(row.reorderPoint));
  const [lead, setLead] = useState(row.leadTimeDays === null ? String(DEFAULT_LEAD_TIME_DAYS) : String(row.leadTimeDays));
  const [multiple, setMultiple] = useState(row.orderMultiple === null ? '' : String(row.orderMultiple));
  const [cover, setCover] = useState(row.daysOfCover === null ? String(DEFAULT_DAYS_OF_COVER) : String(row.daysOfCover));
  const [note, setNote] = useState(row.reorderNote);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /* A catalog product with no row here has nothing to save settings onto. */
  const hasRow = row.rowId.indexOf('catalog:') !== 0;

  const minValue = toNumber(minimum);
  const thresholdValue = toNumber(threshold);
  const leadValue = toNumber(lead);
  const multipleValue = toNumber(multiple);
  const coverValue = toNumber(cover);
  const valid =
    [minValue, thresholdValue, leadValue, multipleValue, coverValue].every((value) => value === null || (value >= 0 && value < 100000)) &&
    (leadValue === null || leadValue >= 1) &&
    (coverValue === null || coverValue >= 1);

  const save = async () => {
    if (!valid || saving || !hasRow) return;
    setSaving(true);
    setError('');
    try {
      await savePlanningSettings(row, {
        minimumStock: minValue === null || minValue <= 0 ? null : minValue,
        reorderPoint: thresholdValue === null || thresholdValue <= 0 ? null : thresholdValue,
        leadTimeDays: leadValue === null || leadValue <= 0 ? null : leadValue,
        orderMultiple: multipleValue === null || multipleValue <= 0 ? null : multipleValue,
        daysOfCover: coverValue === null || coverValue <= 0 ? null : coverValue,
        note,
      });
      onSaved(`Reorder settings saved for ${row.name} at ${row.location?.name ?? 'this location'}. Nothing was ordered.`);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'The settings could not be saved. Try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9930] flex items-end justify-center" role="dialog" aria-modal="true" aria-label="Reorder settings">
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
          <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: A }}>Reorder settings</p>
          <SheetCloseButton onClose={onClose} />
        </div>
        <h2 className="mt-0.5 text-[17px] font-bold leading-snug" style={{ color: INK }}>{row.name}</h2>
        <p className="mt-0.5 text-[11.5px]" style={{ color: SUB }}>
          {row.location?.name ?? 'No location'} · {row.counted ? `${row.quantity} units counted` : 'not counted yet'}
        </p>

        <div className="mt-3 grid grid-cols-2 gap-2.5">
          <NumberField
            id="plan-minimum"
            label="Minimum stock"
            hint="Never go below this."
            value={minimum}
            onChange={setMinimum}
            placeholder="units"
          />
          <NumberField
            id="plan-threshold"
            label="Reorder point"
            hint="Order when at or below."
            value={threshold}
            onChange={setThreshold}
            placeholder="units"
          />
          <NumberField
            id="plan-lead"
            label="Lead time (days)"
            hint="Order to delivery."
            value={lead}
            onChange={setLead}
            placeholder={String(DEFAULT_LEAD_TIME_DAYS)}
          />
          <NumberField
            id="plan-cover"
            label="Days of cover"
            hint="How long an order should last."
            value={cover}
            onChange={setCover}
            placeholder={String(DEFAULT_DAYS_OF_COVER)}
          />
          <div className="col-span-2">
            <NumberField
              id="plan-multiple"
              label="Order multiple (optional)"
              hint="Round suggestions up to a case or pack. Leave blank for whole units."
              value={multiple}
              onChange={setMultiple}
              placeholder="e.g. 12"
            />
          </div>
        </div>

        <label className="mt-3 block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }} htmlFor="plan-note">
          Note (optional)
        </label>
        <input
          id="plan-note"
          type="text"
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder="e.g. order 2 cases from Sysco"
          className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        />

        <p className="mt-3 rounded-xl border px-3 py-2 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
          Advice is advisory. Saving here changes when and how much the app suggests, never what is on the shelf and never an order.
        </p>

        {error && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#f3c9c4', background: RED_BG, color: RED }}>
            {error}
          </p>
        )}

        {hasRow ? (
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
              {saving ? 'Saving…' : 'Save settings'}
            </button>
          </div>
        ) : (
          <div className="mt-3">
            <p className="rounded-xl border px-3 py-2.5 text-[11.5px] leading-relaxed" style={{ borderColor: HAIRLINE, background: AMBER_BG, color: AMBER }}>
              This product has no stock row at {row.location?.name ?? 'this location'} yet, so there is nothing to save settings onto. It appears in the count list there first.
            </p>
            <button
              type="button"
              onClick={onClose}
              className="mt-2 min-h-12 w-full rounded-xl border text-[13.5px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Close
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function MonthBars({ season }: { season: Seasonality }) {
  const max = Math.max(...season.months.map((month) => month.spend), 1);
  return (
    <div>
      <div className="flex h-[104px] items-end gap-1">
        {season.months.map((month) => {
          const height = month.spend > 0 ? Math.max(6, Math.round((month.spend / max) * 96)) : 3;
          const isPeak = season.peak?.key === month.key;
          const isTrough = season.trough?.key === month.key && month.key !== season.peak?.key;
          return (
            <div key={month.key} className="flex min-w-0 flex-1 flex-col items-center justify-end gap-1">
              <span className="text-[8.5px] font-bold tabular-nums" style={{ color: SUB }}>
                {month.spend > 0 ? Math.round(month.spend / 100) / 10 : ''}
              </span>
              <div
                className="w-full rounded-t-[4px]"
                style={{
                  height,
                  background: isPeak ? A : isTrough ? '#e6cf9f' : '#b9ddea',
                }}
                aria-hidden
              />
            </div>
          );
        })}
      </div>
      <div className="mt-1 flex gap-1">
        {season.months.map((month) => (
          <span key={month.key} className="min-w-0 flex-1 text-center text-[8.5px] font-bold uppercase" style={{ color: SUB }}>
            {MONTH_LETTERS[month.monthIndex]}
          </span>
        ))}
      </div>
      <p className="mt-1.5 text-[10.5px] leading-snug" style={{ color: SUB }}>
        {season.months[0]?.label ?? ''} to {season.months[season.months.length - 1]?.label ?? ''} · bars are thousands of dollars ordered
      </p>
    </div>
  );
}

export function InventoryReorderCenter({ onBack }: { onBack: () => void }) {
  const [tab, setTab] = useState<Tab>('reorder');
  const [locationId, setLocationId] = useState<LocationId>('calypso');
  const [rows, setRows] = useState<PlanningRow[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [phase, setPhase] = useState<'loading' | 'ready' | 'error'>('loading');
  const [editing, setEditing] = useState<PlanningRow | null>(null);
  const [notice, setNotice] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [recording, setRecording] = useState('');

  const load = useCallback(async () => {
    try {
      const [stockRows, products, history] = await Promise.all([
        listStockRows(),
        listCatalogProducts(),
        listPurchaseHistory(),
      ]);
      setRows(await listPlanningRows(stockRows));
      setCatalog(products);
      setPurchases(history);
      setPhase('ready');
    } catch {
      setPhase('error');
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const today = useMemo(() => todayHst(), []);
  const recommendations = useMemo(
    () => recommendationsFor(rows, catalog, locationId, today),
    [rows, catalog, locationId, today],
  );
  const season = useMemo(() => buildSeasonality(purchases, today), [purchases, today]);
  const supplier = useMemo(() => supplierHistory(purchases), [purchases]);
  const locationReady = useMemo(() => readiness(rows, catalog, locationId), [rows, catalog, locationId]);

  const needing = recommendations.filter((item) => item.urgency === 'order-now' || item.urgency === 'soon');
  const awaiting = recommendations.filter((item) => item.urgency === 'awaiting-count');
  const resting = recommendations.filter((item) => item.urgency === 'watch');
  const visibleResting = showAll ? resting : resting.slice(0, 5);

  const orderValue = recommendations.reduce((sum, item) => sum + (item.estimatedCost ?? 0), 0);

  const locationName = COUNTABLE_LOCATIONS.find((entry) => entry.id === locationId)?.name ?? 'Location';

  /* Remembering that a manager saw a suggestion is what lets the next visit say whether it
     changed. It writes one number on the settings row and never touches stock. */
  const markSeen = async (item: ReorderRecommendation) => {
    setRecording(item.rowId);
    try {
      await recordSuggestions([item]);
      setRows((current) =>
        current.map((row) =>
          row.rowId === item.rowId ? { ...row, lastSuggested: item.suggestedUnits } : row,
        ),
      );
      setNotice(`Noted the ${item.suggestedUnits ?? 0} unit suggestion for ${item.name}. Nothing was ordered.`);
    } catch {
      setNotice(`Could not note that suggestion. It is still advisory only, and nothing was ordered.`);
    } finally {
      setRecording('');
    }
  };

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
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Reorder Center</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>Advisory only · nothing is ordered for you</p>
          </div>
        </div>
        <div className="flex gap-1 pb-2" role="tablist" aria-label="Reorder sections">
          {([
            ['reorder', 'Reorder'],
            ['season', 'Seasonality'],
            ['readiness', 'Ready for stock'],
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
          <p className="mb-3 rounded-xl border px-3 py-2 text-[12px] leading-relaxed" style={{ borderColor: '#bfe3cf', background: GREEN_BG, color: GREEN }}>
            {notice}
          </p>
        )}

        {phase === 'loading' && (
          <div className="space-y-2" aria-hidden>
            {[0, 1, 2, 3].map((key) => (
              <div key={key} className="h-[92px] animate-pulse rounded-[16px] border" style={card()} />
            ))}
          </div>
        )}

        {phase === 'error' && (
          <div className="rounded-[18px] border px-4 py-5 text-center" style={{ borderColor: '#f3c9c4', background: RED_BG }}>
            <p className="text-[13.5px] font-bold" style={{ color: RED }}>Reorder advice could not be loaded</p>
            <p className="mt-1 text-[12px] leading-relaxed" style={{ color: '#8a3a33' }}>Nothing was changed and nothing was ordered.</p>
            <button
              type="button"
              onClick={() => { setPhase('loading'); void load(); }}
              className="mt-3 min-h-11 rounded-xl border px-4 text-[13px] font-bold"
              style={{ borderColor: '#f3c9c4', background: '#ffffff', color: RED }}
            >
              Try again
            </button>
          </div>
        )}

        {phase === 'ready' && (
          <>
            <div className="grid grid-cols-2 gap-2" role="group" aria-label="Choose a location">
              {COUNTABLE_LOCATIONS.map((location) => {
                const chosen = location.id === locationId;
                return (
                  <button
                    key={location.id}
                    type="button"
                    onClick={() => { setLocationId(location.id); setNotice(''); }}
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
          </>
        )}

        {phase === 'ready' && tab === 'reorder' && (
          <>
            <div className="mt-3 grid grid-cols-3 gap-2">
              <div className="rounded-[14px] border px-2.5 py-2.5" style={card()}>
                <p className="text-[20px] font-bold leading-none tabular-nums" style={{ color: needing.length > 0 ? AMBER : INK }}>{needing.length}</p>
                <p className="mt-1 text-[10px] leading-tight" style={{ color: SUB }}>to consider ordering</p>
              </div>
              <div className="rounded-[14px] border px-2.5 py-2.5" style={card()}>
                <p className="text-[20px] font-bold leading-none tabular-nums" style={{ color: INK }}>{awaiting.length}</p>
                <p className="mt-1 text-[10px] leading-tight" style={{ color: SUB }}>awaiting first count</p>
              </div>
              <div className="rounded-[14px] border px-2.5 py-2.5" style={card()}>
                <p className="text-[20px] font-bold leading-none tabular-nums" style={{ color: INK }}>{money(orderValue)}</p>
                <p className="mt-1 text-[10px] leading-tight" style={{ color: SUB }}>{orderValue > 0 ? 'quoted value, not an order' : 'quoted value'}</p>
              </div>
            </div>

            {needing.length === 0 && awaiting.length === 0 && resting.length === 0 ? (
              <div className="mt-4 rounded-[16px] border px-4 py-6 text-center" style={card()}>
                <p className="text-[13px] font-bold" style={{ color: INK }}>No stock rows at {locationName} yet</p>
                <p className="mt-1 text-[11.5px] leading-relaxed" style={{ color: SUB }}>
                  Advice needs a counted product. Count stock at {locationName} and each product appears here with its own suggestion.
                </p>
                <p className="mt-2 text-[11px] font-bold" style={{ color: AMBER }}>Awaiting Initial Stock Count</p>
              </div>
            ) : null}

            {needing.length > 0 && (
              <div className="mt-4">
                <SectionTitle>Suggested orders</SectionTitle>
                <ul className="space-y-2">
                  {needing.map((item) => (
                    <ReorderSuggestionCard
                      key={item.rowId}
                      item={item}
                      palette={{ ink: INK, sub: SUB, amber: AMBER, red: RED, hairline: HAIRLINE, slate: SLATE_BG, action: '#0b6e86', seen: '#0b8a5f' }}
                      recording={recording === item.rowId}
                      onAdjust={() => setEditing(item.row)}
                      onSeen={() => void markSeen(item)}
                    />
                  ))}
                </ul>
              </div>
            )}

            {awaiting.length > 0 && (
              <div className="mt-4">
                <SectionTitle>Awaiting Initial Stock Count</SectionTitle>
                <p className="mb-1.5 text-[11px] leading-relaxed" style={{ color: SUB }}>
                  {awaiting.length} product{awaiting.length === 1 ? '' : 's'} here have no count, so there is no stock level to order against yet. Nothing is assumed to be zero.
                </p>
                <ul className="space-y-1.5">
                  {awaiting.slice(0, 8).map((item) => (
                    <li key={item.rowId} className="flex items-center gap-2 rounded-xl border px-3 py-2.5" style={card()}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold" style={{ color: INK }}>{item.name}</span>
                        <span className="block truncate text-[10.5px]" style={{ color: SUB }}>
                          {item.sku || 'No SKU'} · {item.rowId.indexOf('catalog:') === 0 ? 'no stock row here yet' : 'no count yet, so no level to order against'}
                        </span>
                      </span>
                      <span className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: SLATE_BG, color: SUB }}>
                        {item.rowId.indexOf('catalog:') === 0 ? 'catalog' : 'row'}
                      </span>
                    </li>
                  ))}
                </ul>
                {awaiting.length > 8 && (
                  <p className="mt-1.5 text-[11px]" style={{ color: SUB }}>and {awaiting.length - 8} more in the same state.</p>
                )}
              </div>
            )}

            {resting.length > 0 && (
              <div className="mt-4">
                <SectionTitle
                  action={
                    resting.length > 5 ? (
                      <button
                        type="button"
                        onClick={() => setShowAll((value) => !value)}
                        className="text-[11px] font-bold"
                        style={{ color: '#0b6e86' }}
                      >
                        {showAll ? 'Show less' : `Show all ${resting.length}`}
                      </button>
                    ) : undefined
                  }
                >
                  Covered for now
                </SectionTitle>
                <ul className="space-y-1.5">
                  {visibleResting.map((item) => (
                    <li key={item.rowId} className="flex items-center gap-2 rounded-xl border px-3 py-2" style={card()}>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[12px] font-semibold" style={{ color: INK }}>{item.name}</span>
                        <span className="block truncate text-[10.5px]" style={{ color: SUB }}>
                          {item.headline} · {item.onHand === null ? 'not counted' : `${item.onHand} on hand`}
                        </span>
                      </span>
                      <BasisChip basis={item.basis} />
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <p className="mt-4 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
              Suggestions use logged usage where the crew has recorded it. Where there is no usage yet, the number is an estimate from the counted stock and the level you set, and it says so. Nothing here places an order.
            </p>
          </>
        )}

        {phase === 'ready' && tab === 'season' && (
          <>
            <SectionTitle>Purchasing by month</SectionTitle>
            <div className="rounded-[16px] border px-3 py-3" style={card()}>
              <MonthBars season={season} />
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-[14px] border px-3 py-2.5" style={card()}>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }}>Busiest month</p>
                <p className="mt-0.5 text-[13px] font-bold" style={{ color: INK }}>{season.peak ? season.peak.label : '—'}</p>
                <p className="text-[10.5px]" style={{ color: SUB }}>{season.peak ? money(season.peak.spend) : 'no orders yet'}</p>
              </div>
              <div className="rounded-[14px] border px-3 py-2.5" style={card()}>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }}>Quietest month</p>
                <p className="mt-0.5 text-[13px] font-bold" style={{ color: INK }}>{season.trough ? season.trough.label : '—'}</p>
                <p className="text-[10.5px]" style={{ color: SUB }}>{season.trough ? money(season.trough.spend) : 'no orders yet'}</p>
              </div>
              <div className="rounded-[14px] border px-3 py-2.5" style={card()}>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }}>Typical month</p>
                <p className="mt-0.5 text-[13px] font-bold" style={{ color: INK }}>{money(season.averageMonthSpend)}</p>
                <p className="text-[10.5px]" style={{ color: SUB }}>{season.monthsWithOrders} months with orders</p>
              </div>
              <div className="rounded-[14px] border px-3 py-2.5" style={card()}>
                <p className="text-[10px] font-bold uppercase tracking-[0.12em]" style={{ color: SUB }}>Peak to quiet swing</p>
                <p className="mt-0.5 text-[13px] font-bold" style={{ color: INK }}>
                  {season.swingPercent === null ? '—' : `${season.swingPercent > 0 ? '+' : ''}${season.swingPercent}%`}
                </p>
                <p className="text-[10.5px]" style={{ color: SUB }}>of a typical month</p>
              </div>
            </div>

            <div className="mt-3 rounded-[16px] border px-3 py-3" style={card()}>
              <p className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>This month vs last year</p>
              <div className="mt-1.5 flex items-end justify-between gap-3">
                <div>
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: SUB }}>Last 3 months</p>
                  <p className="text-[17px] font-bold tabular-nums" style={{ color: INK }}>{money(season.lastNinetyDays.spend)}</p>
                  <p className="text-[10.5px]" style={{ color: SUB }}>{season.lastNinetyDays.orders} orders</p>
                </div>
                <div className="text-right">
                  <p className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: SUB }}>
                    {season.sameMonthLastYear?.month ?? 'Year ago'}
                  </p>
                  <p className="text-[17px] font-bold tabular-nums" style={{ color: INK }}>{money(season.sameMonthLastYear?.spend ?? null)}</p>
                  <p className="text-[10.5px]" style={{ color: SUB }}>
                    {season.sameMonthLastYear ? `${season.sameMonthLastYear.orders} orders` : 'not in the window'}
                  </p>
                </div>
              </div>
            </div>

            <div className="mt-3">
              <SectionTitle>Supplier cadence</SectionTitle>
              <div className="rounded-[16px] border px-3 py-3" style={card()}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[13px] font-bold" style={{ color: INK }}>Sysco / HFM</p>
                  <span className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: AMBER_BG, color: AMBER }}>
                    Purchase history
                  </span>
                </div>
                <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1.5 text-[11.5px]">
                  <div>
                    <dt style={{ color: SUB }}>Orders on record</dt>
                    <dd className="font-bold tabular-nums" style={{ color: INK }}>{supplier.orders}</dd>
                  </div>
                  <div>
                    <dt style={{ color: SUB }}>Usually orders every</dt>
                    <dd className="font-bold tabular-nums" style={{ color: INK }}>
                      {supplier.daysBetweenOrders === null ? '—' : `${supplier.daysBetweenOrders} days`}
                    </dd>
                  </div>
                  <div>
                    <dt style={{ color: SUB }}>Recorded spend</dt>
                    <dd className="font-bold tabular-nums" style={{ color: INK }}>{money(supplier.totalSpend)}</dd>
                  </div>
                  <div>
                    <dt style={{ color: SUB }}>Marked not received</dt>
                    <dd className="font-bold tabular-nums" style={{ color: INK }}>{supplier.notReceived}</dd>
                  </div>
                </dl>
                <p className="mt-2 text-[10.5px] leading-relaxed" style={{ color: SUB }}>
                  {supplier.firstOrder ? `${dayLabel(supplier.firstOrder)} to ${dayLabel(supplier.lastOrder)}.` : 'No dated orders yet.'}{' '}
                  Order confirmations say what was bought, never what was delivered or used. Received quantities come only from approved invoices.
                </p>
              </div>
            </div>

            <p className="mt-3 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
              {season.confident
                ? 'The pattern rests on a full year of orders. A big month is a buying month, not necessarily a big-usage month, so check it against logged usage before you act on it.'
                : `Only ${season.monthsWithOrders} month${season.monthsWithOrders === 1 ? '' : 's'} of orders fall in this window, so treat this as a rough shape rather than a seasonal pattern.`}
            </p>
          </>
        )}

        {phase === 'ready' && tab === 'readiness' && (
          <>
            <SectionTitle>What {locationName} needs</SectionTitle>
            <div className="rounded-[16px] border px-3 py-3" style={card()}>
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-[13px] font-bold" style={{ color: INK }}>
                  {locationReady.countedProducts} of {locationReady.catalogProducts} products counted
                </p>
                <span className="text-[11px] font-bold tabular-nums" style={{ color: SUB }}>
                  {locationReady.withSettings} with settings
                </span>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full" style={{ background: SLATE_BG }}>
                <div
                  className="h-full rounded-full transition-all"
                  style={{
                    width: `${locationReady.catalogProducts === 0 ? 0 : Math.min(100, Math.round((locationReady.countedProducts / locationReady.catalogProducts) * 100))}%`,
                    background: A,
                  }}
                />
              </div>
              <p className="mt-2 text-[11px] leading-relaxed" style={{ color: SUB }}>
                {locationReady.countedProducts === 0
                  ? 'No product has been counted here yet, so every suggestion reads Awaiting Initial Stock Count.'
                  : `${locationReady.notStarted} catalog product${locationReady.notStarted === 1 ? '' : 's'} have no stock row here yet; ${locationReady.awaitingCount} row${locationReady.awaitingCount === 1 ? '' : 's'} exist but have never been counted.`}
              </p>
            </div>

            <div className="mt-3">
              <SectionTitle>Every location</SectionTitle>
              <ul className="space-y-2">
                {COUNTABLE_LOCATIONS.map((location) => {
                  const state = readiness(rows, catalog, location.id);
                  const pct = state.catalogProducts === 0 ? 0 : Math.min(100, Math.round((state.countedProducts / state.catalogProducts) * 100));
                  return (
                    <li key={location.id} className="rounded-[14px] border px-3 py-2.5" style={card()}>
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-[12.5px] font-bold" style={{ color: INK }}>{location.name}</p>
                        <span
                          className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
                          style={
                            state.countedProducts === 0
                              ? { background: SLATE_BG, color: SUB }
                              : pct >= 80
                                ? { background: GREEN_BG, color: GREEN }
                                : { background: AMBER_BG, color: AMBER }
                          }
                        >
                          {state.countedProducts === 0 ? 'Awaiting Initial Stock Count' : `${pct}% counted`}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full" style={{ background: SLATE_BG }}>
                        <div className="h-full rounded-full" style={{ width: `${pct}%`, background: A }} />
                      </div>
                      <p className="mt-1 text-[10.5px]" style={{ color: SUB }}>
                        {state.countedProducts} counted · {state.withSettings} with reorder settings · {state.notStarted} not started
                      </p>
                    </li>
                  );
                })}
              </ul>
            </div>

            <p className="mt-3 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)', color: SUB }}>
              Suggestions get sharper as two things arrive together: a first count on each product at each location, and the crew logging what they take. Until then, the app shows the count it has and refuses to invent the rest.
            </p>
          </>
        )}
      </div>

      {editing && (
        <SettingsSheet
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

export default InventoryReorderCenter;
