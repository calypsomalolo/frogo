import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, Camera, Check, ChevronRight, Clock, Info, LifeBuoy, Search, Wrench, X } from 'lucide-react';
import { Clock3 } from 'lucide-react';
import { EpirbInspectionForm } from '@/components/maintenance/EpirbInspectionForm';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { loadSchedule, RECENT_DAYS, type ScheduleCategory, type ScheduledItem, type ScheduleResult } from '@/lib/maintenance/scheduledMaintenance';
import { completeScheduledService, hawaiiStamp, type CompletionResult } from '@/lib/maintenance/completeScheduled';
import { linkPhotosToWorkOrder } from '@/lib/workOrderPhotos';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';

const VESSEL_LABEL: Record<string, string> = { calypso: 'Calypso', malolo: 'Malolo', quicksilver: 'QuickSilver' };
const labelOf = (name: string) => VESSEL_LABEL[name.trim().toLowerCase()] ?? name;

type TabKey = 'overdue' | 'due-soon' | 'upcoming' | 'recent';

const TABS: { key: TabKey; title: string; blurb: string; icon: string; color: string; tint: string }[] = [
  { key: 'overdue', title: 'Overdue', blurb: 'Past due now', icon: '🔴', color: '#C0392B', tint: '#FDECEA' },
  { key: 'due-soon', title: 'Due Soon', blurb: 'Coming up fast', icon: '🟠', color: '#C9761A', tint: '#FDF2E3' },
  { key: 'upcoming', title: 'Upcoming', blurb: 'Later on', icon: '🔵', color: '#1F6FB2', tint: '#E9F2FA' },
  { key: 'recent', title: 'Recently Completed', blurb: 'Last 30 days', icon: '🟢', color: '#2E7D4F', tint: '#EAF4EE' },
];

/**
 * "What's Due?" for one vessel: four tap targets, one search box, then large cards
 * for the set the crew member picked. It opens on the work that needs attention today
 * (Overdue, or Due Soon when nothing is overdue) and the counts come from the same
 * calculation the cards are drawn from, so a tile can never disagree with its list.
 */
export function ScheduledDueScreen({ vessel, onBack }: { vessel: string; onBack: () => void }) {
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<TabKey>('overdue');
  const [query, setQuery] = useState('');
  const [openItem, setOpenItem] = useState<ScheduledItem | null>(null);
  const [completedNotice, setCompletedNotice] = useState('');
  const [showEpirb, setShowEpirb] = useState(false);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      const next = await loadSchedule(vessel);
      setResult(next);
      setTab(next.counts.overdue > 0 ? 'overdue' : next.counts.dueSoon > 0 ? 'due-soon' : 'upcoming');
    } catch {
      setError('The maintenance schedule could not be loaded. Check your connection, then try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      setLoading(true);
      setError('');
      try {
        const next = await loadSchedule(vessel);
        if (cancelled) return;
        setResult(next);
        setTab(next.counts.overdue > 0 ? 'overdue' : next.counts.dueSoon > 0 ? 'due-soon' : 'upcoming');
      } catch {
        if (!cancelled) setError('The maintenance schedule could not be loaded. Check your connection, then try again.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [vessel]);

  const searched = useMemo(() => {
    if (!result) return [];
    const needle = query.trim().toLowerCase();
    if (!needle) return result.items;
    return result.items.filter((item) =>
      [item.equipment, item.service, item.system, item.headline, item.detail, item.stateLabel].join(' ').toLowerCase().includes(needle),
    );
  }, [result, query]);

  const visible = useMemo(() => {
    const inTab = searched.filter((item) => item.group === tab);
    // Search reaches every set, so a match is never hidden behind the open tile.
    return query.trim() && inTab.length === 0 ? searched.slice(0, 40) : inTab;
  }, [searched, tab, query]);

  const categories = useMemo(() => groupCategories(visible), [visible]);

  const openDetail = (item: ScheduledItem) => {
    setCompletedNotice('');
    setOpenItem(item);
  };

  return (
    <div className="fixed inset-0 z-[9995] flex flex-col overflow-hidden bg-[#F7F8FA] text-[#17212B] [color-scheme:light]">
      <header className="shrink-0" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[680px] items-center gap-2 px-3 py-2">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to maintenance home"
            className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">{labelOf(vessel)}</p>
            <h1 className="truncate text-[20px] font-extrabold leading-tight text-white">What&apos;s Due?</h1>
          </div>
          <button
            type="button"
            onClick={() => setShowEpirb(true)}
            aria-label="Monthly EPIRB check"
            className="flex min-h-11 items-center gap-1.5 rounded-xl bg-white/10 px-3 text-[13px] font-bold text-white hover:bg-white/20 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <LifeBuoy size={18} />
            <span className="hidden sm:inline">EPIRB</span>
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[680px] px-4 pb-28 pt-4">
          {loading && !result ? (
            <div className="space-y-3" aria-busy="true">
              <div className="grid grid-cols-2 gap-3">
                {[0, 1, 2, 3].map((key) => (
                  <div key={key} className="h-[104px] animate-pulse rounded-2xl border-2 border-[#E2E6EC] bg-white motion-reduce:animate-none" />
                ))}
              </div>
              <p className="pt-2 text-center text-[15px] font-semibold text-[#52606D]">Checking {labelOf(vessel)}&apos;s schedule...</p>
            </div>
          ) : error ? (
            <div className="rounded-2xl border-2 border-red-200 bg-red-50 px-4 py-6 text-center">
              <AlertTriangle className="mx-auto text-red-600" size={28} />
              <p className="mt-2 text-[15px] font-bold">{error}</p>
              <button type="button" onClick={() => void load()} className="mt-4 min-h-12 rounded-xl border-2 border-[#C9D2DC] bg-white px-5 text-[15px] font-extrabold">
                Try again
              </button>
            </div>
          ) : result ? (
            <>
              {completedNotice ? (
                <p className="mb-3 flex items-start gap-2 rounded-2xl border-2 border-[#2E7D4F]/30 bg-[#EAF4EE] px-3 py-3 text-[14px] font-semibold text-[#1B5E3A]">
                  <Check size={18} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{completedNotice}</span>
                </p>
              ) : null}

              <section aria-label="Maintenance summary" className="grid grid-cols-2 gap-3">
                {TABS.map((entry) => {
                  const count = countFor(result, entry.key);
                  const active = tab === entry.key;
                  return (
                    <button
                      key={entry.key}
                      type="button"
                      onClick={() => {
                        setTab(entry.key);
                        setQuery('');
                      }}
                      aria-pressed={active}
                      className="flex min-h-[104px] flex-col justify-between rounded-2xl bg-white p-3.5 text-left transition-transform duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25 motion-reduce:transition-none"
                      style={{
                        border: active ? `3px solid ${MAINTENANCE_NAVY}` : '3px solid #E2E6EC',
                        boxShadow: active ? '0 12px 26px -16px rgba(18,41,74,0.55)' : '0 3px 12px -10px rgba(18,41,74,0.4)',
                      }}
                    >
                      <span className="flex w-full items-center justify-between gap-2">
                        <span className="text-[15px] font-extrabold leading-tight" style={{ color: '#17212B' }}>
                          {entry.title}
                        </span>
                        <span aria-hidden className="text-[16px] leading-none">
                          {entry.icon}
                        </span>
                      </span>
                      <span className="flex w-full items-end justify-between gap-2">
                        <span className="text-[34px] font-black leading-none tabular-nums" style={{ color: '#17212B' }}>
                          {count}
                        </span>
                        <span className="pb-1 text-[12px] font-bold" style={{ color: entry.color }}>
                          {entry.blurb}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </section>

              {result.dataNotes.length > 0 ? (
                <ul className="mt-3 space-y-1">
                  {result.dataNotes.map((note) => (
                    <li key={note} className="flex items-start gap-2 rounded-xl bg-[#FFF7E6] px-3 py-2 text-[13px] font-semibold text-[#7A5200]">
                      <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
                      <span>{note}</span>
                    </li>
                  ))}
                </ul>
              ) : null}

              {/* Counting must never hide work: whatever is not on a card is named here. */}
              {result.notShown > 0 && !query ? (
                <p className="mt-2 rounded-xl border border-[#E2E6EC] bg-white px-3 py-2 text-[13px] font-semibold text-[#52606D]">
                  {result.notShown} more completed {result.notShown === 1 ? 'service is' : 'services are'} on record for this vessel, finished before the last {RECENT_DAYS} days, so {result.notShown === 1 ? 'it is' : 'they are'} not counted above. Nothing has been removed.
                </p>
              ) : null}

              <div className="sticky top-0 z-10 -mx-4 mt-4 bg-[#F7F8FA]/95 px-4 py-2 backdrop-blur">
                <label className="flex min-h-12 items-center gap-2 rounded-xl border-2 border-[#DDE3EA] bg-white px-3">
                  <Search size={18} className="shrink-0 text-[#52606D]" aria-hidden />
                  <span className="sr-only">Search scheduled maintenance</span>
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search equipment or service"
                    className="min-h-11 w-full bg-transparent text-[15px] font-semibold outline-none placeholder:font-normal placeholder:text-[#7B8794]"
                  />
                  {query ? (
                    <button type="button" onClick={() => setQuery('')} aria-label="Clear search" className="flex h-11 w-11 items-center justify-center rounded-lg text-[#52606D]">
                      <X size={18} />
                    </button>
                  ) : null}
                </label>
              </div>

              {result.hoursSources.length > 0 && !query ? (
                <div className="mt-3 rounded-xl border border-[#E2E6EC] bg-white px-3 py-2.5">
                  <p className="text-[12px] font-extrabold uppercase tracking-[0.08em] text-[#52606D]">Engine hours from Captain&apos;s Log</p>
                  <ul className="mt-1 space-y-1">
                    {result.hoursSources.map((source) => {
                      const value = source.latest ? `${(source.latest.range?.[1] ?? source.latest.hours).toLocaleString()} hrs` : 'No reading';
                      return (
                        <li key={source.meter} className="flex items-baseline justify-between gap-2 text-[13px]">
                          <span className="min-w-0 truncate font-semibold text-[#17212B]">{source.label}</span>
                          <span className="shrink-0 tabular-nums font-bold text-[#17212B]">
                            {value}
                            <span className="ml-1.5 font-semibold text-[#52606D]">
                              {source.latest ? `${source.latest.date}${source.stale ? ' · old' : ''}` : 'missing'}
                            </span>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              ) : null}

              {result.unscheduledOpen > 0 && !query ? (
                <p className="mt-3 rounded-xl border border-[#E2E6EC] bg-white px-3 py-2.5 text-[13px] font-semibold text-[#52606D]">
                  {result.unscheduledOpen} open {result.unscheduledOpen === 1 ? 'repair has' : 'repairs have'} no service schedule. Those are under <span className="font-extrabold text-[#17212B]">What Needs Fixing?</span>
                </p>
              ) : null}

              {visible.length === 0 ? (
                <div className="mt-4 rounded-2xl border-2 border-[#E2E6EC] bg-white px-4 py-8 text-center">
                  <CalendarDays className="mx-auto text-[#2E7D4F]" size={30} aria-hidden />
                  <p className="mt-2 text-[16px] font-extrabold">
                    {query ? `No match for "${query}".` : tab === 'overdue' ? `Nothing is overdue on ${labelOf(vessel)}.` : tab === 'due-soon' ? 'Nothing is due soon.' : tab === 'recent' ? 'No service finished in the last 30 days.' : 'Nothing scheduled further out.'}
                  </p>
                  <p className="mt-1 text-[14px] text-[#52606D]">
                    {query ? 'Try a different word, or clear the search.' : 'Tap another tile above to see that list.'}
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-5">
                  {categories.map((category) => (
                    <section key={category.key} aria-labelledby={`cat-${category.key}`}>
                      <h2 id={`cat-${category.key}`} className="mb-2 flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.08em] text-[#52606D]">
                        <span aria-hidden className="text-[15px] leading-none">
                          {category.icon}
                        </span>
                        {category.title}
                        <span className="font-bold normal-case tracking-normal text-[#8592A0]">
                          {category.items.length} {category.items.length === 1 ? 'item' : 'items'}
                          {category.overdue ? ` · ${category.overdue} overdue` : ''}
                        </span>
                      </h2>
                      <ul className="space-y-3">
                        {category.items.map((item) => (
                          <li key={item.id}>
                            <ScheduleCard item={item} onOpen={() => openDetail(item)} />
                          </li>
                        ))}
                      </ul>
                    </section>
                  ))}
                </div>
              )}
            </>
          ) : null}
        </div>
      </main>

      {openItem ? (
        <ScheduledItemDetail
          item={openItem}
          vessel={vessel}
          onClose={() => setOpenItem(null)}
          onCompleted={(notice) => {
            setOpenItem(null);
            setCompletedNotice(notice);
            void load();
          }}
        />
      ) : null}

      {showEpirb ? (
        <div className="fixed inset-0 z-[9999] bg-black/40 p-3 backdrop-blur-sm">
          <EpirbInspectionForm
            onDone={() => {
              setShowEpirb(false);
              void load();
            }}
          />
        </div>
      ) : null}
    </div>
  );
}

function countFor(result: ScheduleResult, key: TabKey): number {
  if (key === 'overdue') return result.counts.overdue;
  if (key === 'due-soon') return result.counts.dueSoon;
  if (key === 'upcoming') return result.counts.upcoming;
  return result.counts.recent;
}

/** Keeps the equipment categories the vessel's own records use, in the order already calculated. */
function groupCategories(items: ScheduledItem[]): ScheduleCategory[] {
  const order: string[] = [];
  const byKey = new Map<string, ScheduleCategory>();
  for (const item of items) {
    const key = categoryKeyOf(item);
    let found = byKey.get(key);
    if (!found) {
      found = { key, title: CATEGORY_TITLES[key]?.title ?? 'Other Equipment', icon: CATEGORY_TITLES[key]?.icon ?? '🛠️', items: [], overdue: 0, dueSoon: 0 };
      byKey.set(key, found);
      order.push(key);
    }
    found.items.push(item);
    if (item.group === 'overdue') found.overdue += 1;
    if (item.group === 'due-soon') found.dueSoon += 1;
  }
  return order.map((key) => byKey.get(key) as ScheduleCategory);
}

const CATEGORY_TITLES: Record<string, { title: string; icon: string }> = {
  'main-engines': { title: 'Main Engines', icon: '⚙️' },
  generators: { title: 'Generators', icon: '⚡' },
  transmissions: { title: 'Transmissions', icon: '🔧' },
  cooling: { title: 'Cooling System', icon: '💧' },
  fuel: { title: 'Fuel System', icon: '⛽' },
  zincs: { title: 'Impellers & Zincs', icon: '🔩' },
  electrical: { title: 'Electrical', icon: '🔌' },
  plumbing: { title: 'Plumbing', icon: '🚿' },
  steering: { title: 'Steering', icon: '🛞' },
  safety: { title: 'Safety Equipment', icon: '🧯' },
  'hull-deck': { title: 'Hull & Deck', icon: '⚓' },
  other: { title: 'Other Equipment', icon: '🛠️' },
};

function categoryKeyOf(item: ScheduledItem): string {
  return item.category;
}

const STATE_COLOR: Record<string, { fg: string; bg: string }> = {
  Overdue: { fg: '#A2271B', bg: '#FDECEA' },
  'Due soon': { fg: '#8A5300', bg: '#FDF2E3' },
  'Check hours': { fg: '#6A4A00', bg: '#FFF7E6' },
  'Coming up': { fg: '#17527F', bg: '#E9F2FA' },
  Completed: { fg: '#1B5E3A', bg: '#EAF4EE' },
};

/** One large card. The status is written out, and its icon and shape differ, so colour is never the only signal. */
function ScheduleCard({ item, onOpen }: { item: ScheduledItem; onOpen: () => void }) {
  const tone = STATE_COLOR[item.stateLabel] ?? { fg: '#17527F', bg: '#E9F2FA' };
  const [photoFailed, setPhotoFailed] = useState(false);
  return (
    <button
      type="button"
      onClick={onOpen}
      className="flex w-full items-stretch gap-3 rounded-2xl border-2 border-[#E2E6EC] bg-white p-3.5 text-left transition-transform duration-200 active:scale-[0.995] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/20 motion-reduce:transition-none"
    >
      <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#EEF2F7]" aria-hidden>
        {item.photo && !photoFailed ? (
          <img src={item.photo} alt="" className="h-full w-full object-cover" onError={() => setPhotoFailed(true)} />
        ) : item.group === 'recent' ? (
          <Check size={26} className="text-[#2E7D4F]" />
        ) : item.system.toLowerCase().includes('generator') ? (
          <span className="text-[24px]">⚡</span>
        ) : (
          <Wrench size={24} className="text-[#12294A]" />
        )}
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-start justify-between gap-2">
          <span className="min-w-0">
            <span className="block truncate text-[17px] font-extrabold leading-tight text-[#17212B]">{item.equipment}</span>
            <span className="mt-0.5 block truncate text-[13px] font-semibold text-[#52606D]">{item.service}</span>
          </span>
          <span className="shrink-0 rounded-full px-2.5 py-1 text-[12px] font-black" style={{ background: tone.bg, color: tone.fg }}>
            {item.stateLabel}
          </span>
        </span>
        <span className="mt-2 block text-[15px] font-bold leading-snug text-[#17212B]">{item.headline}</span>
        {item.detail ? <span className="mt-1 block text-[13px] leading-snug text-[#52606D]">{item.detail}</span> : null}
      </span>
      <ChevronRight size={20} className="mt-4 shrink-0 text-[#9AA6B4]" aria-hidden />
    </button>
  );
}

/** Detail and the completion form for one scheduled service. */
function ScheduledItemDetail({
  item,
  vessel,
  onClose,
  onCompleted,
}: {
  item: ScheduledItem;
  vessel: string;
  onClose: () => void;
  onCompleted: (notice: string) => void;
}) {
  const alreadyDone = item.group === 'recent';
  const [formOpen, setFormOpen] = useState(false);
  return (
    <div className="fixed inset-0 z-[9999] flex flex-col overflow-hidden bg-[#F7F8FA] text-[#17212B] [color-scheme:light]">
      <header className="shrink-0" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[680px] items-center gap-2 px-3 py-2">
          <button
            type="button"
            onClick={onClose}
            aria-label="Back to the due list"
            className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">
              {labelOf(vessel)} · {item.system || 'Equipment'}
            </p>
            <h1 className="truncate text-[19px] font-extrabold leading-tight text-white">{item.equipment}</h1>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[680px] px-4 pb-40 pt-4">
          <section className="rounded-2xl border-2 border-[#E2E6EC] bg-white p-4">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#52606D]">What needs to be done</p>
            <p className="mt-1 text-[18px] font-extrabold leading-snug">{item.service}</p>
            <p className="mt-1 text-[15px] font-semibold text-[#52606D]">{item.headline}</p>
            {item.detail ? <p className="mt-1 text-[14px] text-[#52606D]">{item.detail}</p> : null}
            {item.instructions ? <p className="mt-3 whitespace-pre-wrap rounded-xl bg-[#F7F8FA] p-3 text-[14px] leading-6">{item.instructions}</p> : null}
            {item.evidence ? (
              <p className="mt-3 flex items-start gap-2 text-[13px] font-semibold text-[#6A4A00]">
                <Info size={15} className="mt-0.5 shrink-0" aria-hidden />
                <span>{item.evidence}</span>
              </p>
            ) : null}
          </section>

          {item.hours ? (
            <section className="mt-3 rounded-2xl border-2 border-[#E2E6EC] bg-white p-4">
              <p className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#52606D]">Engine hours</p>
              <p className="mt-1 text-[26px] font-black tabular-nums leading-none">
                {item.hours.current != null ? item.hours.current.toLocaleString() : 'Not recorded'}
                <span className="ml-2 align-middle text-[13px] font-bold text-[#52606D]">{item.hours.meterLabel}</span>
              </p>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-[13px]">
                <div>
                  <dt className="font-bold text-[#52606D]">Hours at last service</dt>
                  <dd className="mt-0.5 font-extrabold">{item.hours.atService != null ? item.hours.atService.toLocaleString() : 'Not recorded'}</dd>
                </div>
                <div>
                  <dt className="font-bold text-[#52606D]">Next service at</dt>
                  <dd className="mt-0.5 font-extrabold">{item.hours.nextAt != null ? `${item.hours.nextAt.toLocaleString()} hrs` : 'Not calculated'}</dd>
                </div>
              </dl>
              {item.hours.note ? (
                <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#FFF7E6] px-3 py-2 text-[13px] font-semibold text-[#6A4A00]">
                  <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{item.hours.note}</span>
                </p>
              ) : null}
              {item.hours.currentDate ? (
                <p className="mt-2 text-[12px] font-semibold text-[#7B8794]">
                  Reading {item.hours.currentDate} from Captain&apos;s Log
                  {item.hours.currentSource ? (
                    <>
                      {' · '}
                      <a href={item.hours.currentSource} target="_blank" rel="noreferrer" className="underline">
                        open the log
                      </a>
                    </>
                  ) : null}
                </p>
              ) : null}
            </section>
          ) : null}

          <section className="mt-3 rounded-2xl border-2 border-[#E2E6EC] bg-white p-4">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#52606D]">Service details</p>
            <dl className="mt-2 space-y-2 text-[14px]">
              <Row label="Scheduled date" value={item.nextDateLabel || 'Not scheduled'} />
              <Row label="Last completed" value={item.lastServiceLabel} />
              {item.lastServiceHours ? <Row label="Hours at that service" value={item.lastServiceHours} /> : null}
              <Row label="Service interval" value={item.intervalText} />
              {item.lastServiceWork ? <Row label="Last work done" value={item.lastServiceWork} /> : null}
              <Row label="Parts and specifications" value={item.parts || 'None recorded'} />
              <Row label="Assigned to" value={item.person || 'Not assigned'} />
            </dl>
          </section>
        </div>
      </main>

      <footer className="shrink-0 border-t-2 border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[680px]">
          {alreadyDone ? (
            <p className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#EAF4EE] px-4 text-[15px] font-extrabold text-[#1B5E3A]">
              <Check size={19} aria-hidden /> This service is complete
            </p>
          ) : (
            <button
              type="button"
              onClick={() => setFormOpen(true)}
              className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[17px] font-extrabold text-white shadow-lg active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30 motion-reduce:transform-none"
            >
              <Check size={21} aria-hidden /> Complete Maintenance
            </button>
          )}
        </div>
      </footer>

      {formOpen ? (
        <CompleteScheduledForm
          item={item}
          vessel={vessel}
          onClose={() => setFormOpen(false)}
          onCompleted={onCompleted}
        />
      ) : null}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#EEF1F5] pb-2 last:border-0 last:pb-0">
      <dt className="shrink-0 font-bold text-[#52606D]">{label}</dt>
      <dd className="min-w-0 text-right font-semibold">{value}</dd>
    </div>
  );
}

/** The completion form. Only what the crew member actually knows is asked for. */
function CompleteScheduledForm({
  item,
  vessel,
  onClose,
  onCompleted,
}: {
  item: ScheduledItem;
  vessel: string;
  onClose: () => void;
  onCompleted: (notice: string) => void;
}) {
  const stamp = useMemo(() => hawaiiStamp(), []);
  const [work, setWork] = useState(item.lastServiceWork || item.service);
  const [hours, setHours] = useState(item.hours?.current != null ? String(item.hours.current) : '');
  const [parts, setParts] = useState('');
  const [notes, setNotes] = useState('');
  const [person, setPerson] = useState(item.person || '');
  const [date, setDate] = useState(stamp.date);
  const { photos, setPhotos, capture, stage, commit } = useMaintenancePhotoDrafts(vessel, person, 'after');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);

  const addPhotos = async (files: File[]) => {
    setUploadError('');
    setUploading(true);
    for (const file of files) {
      try {
        const stored = await capture(file);
        setPhotos((current) => [...current, stored]);
      } catch (cause) {
        setUploadError(cause instanceof Error ? cause.message : 'That photo did not upload. Try again, or save without it.');
      }
    }
    setUploading(false);
  };

  const save = async () => {
    if (!work.trim()) {
      setError('Write down what was done.');
      return;
    }
    if (!person.trim()) {
      setError('Add who completed the service.');
      return;
    }
    if (!date) {
      setError('Choose the date the service was done.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await stage(item.rowId);
      const photosText = photos.map((photo) => photo.url).join('\n');
      const result: CompletionResult = await completeScheduledService(item.rowId, {
        workPerformed: work,
        hours,
        parts,
        notes,
        person,
        date,
        photos: photosText,
      });
      // The photo index is one row per photo, so a later screen shows the same shots.
      // A failure here never undoes the completion, it is only reported.
      const photoWarnings: string[] = [];
      try { await commit(item.rowId); } catch { photoWarnings.push('Work saved. Photo recovery storage failed; keep this screen open and contact maintenance management.'); }
      if (photos.length > 0 && !result.alreadyComplete) {
        try {
          await linkPhotosToWorkOrder(item.rowId, vessel, person.trim(), photos);
        } catch {
          photoWarnings.push('The photos saved on the record but did not reach the photo list.');
        }
      }
      const nextLine = item.intervalText ? ` Next: ${item.intervalText}.` : '';
      const calendarLine = result.calendar.attempted ? (result.calendar.updated ? ' The calendar event was closed.' : ' The calendar event needs closing by hand.') : '';
      const allWarnings = [...result.warnings, ...photoWarnings];
      const warningLine = allWarnings.length ? ` ${allWarnings.join(' ')}` : '';
      const notice = result.alreadyComplete
        ? 'This service was already saved. Nothing was duplicated.'
        : `Saved for ${item.equipment}. History updated.${nextLine}${calendarLine}${warningLine}`;
      onCompleted(notice);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The completion was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[10000] flex flex-col overflow-hidden bg-[#F7F8FA] text-[#17212B] [color-scheme:light]">
      <header className="shrink-0 border-b-2 border-[#E2E6EC] bg-white px-4 pb-3" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex w-full max-w-[680px] items-start gap-2">
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#52606D]">{labelOf(vessel)} · {item.equipment}</p>
            <h2 className="truncate text-[20px] font-extrabold leading-tight">Complete Maintenance</h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close the completion form"
            className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-[#E2E6EC] px-2.5 text-[13px] font-bold text-[#52606D] hover:bg-[#F1F4F8] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
          >
            <X size={18} aria-hidden />
            <span>Close</span>
          </button>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[680px] space-y-4 px-4 pb-8 pt-4">
          <div className="rounded-2xl border-2 border-[#E2E6EC] bg-white p-3">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[#52606D]">Filled in for you</p>
            <p className="mt-1 text-[14px] font-semibold leading-6">
              {labelOf(vessel)} · {item.equipment}
              <br />
              {new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${stamp.date}T12:00:00`))} · {stamp.stamp.split(' ').slice(1).join(' ')}
            </p>
            <p className="mt-1 text-[12px] text-[#7B8794]">Change the date below if the work was done earlier.</p>
          </div>

          <label className="block">
            <span className="text-[15px] font-extrabold">What was done?</span>
            <textarea
              value={work}
              onChange={(event) => setWork(event.target.value)}
              rows={3}
              autoComplete="off"
              className="mt-1 min-h-[88px] w-full rounded-xl border-2 border-[#DDE3EA] bg-white p-3 text-[16px] leading-6 outline-none focus:border-[#12294A]"
            />
            <span className="mt-1 block text-[12px] text-[#7B8794]">Tap the microphone on your keyboard to dictate.</span>
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="text-[15px] font-extrabold">{item.hours ? 'Engine hours at this service' : 'Engine hours, if this service uses them'}</span>
              <input
                value={hours}
                onChange={(event) => setHours(event.target.value)}
                inputMode="decimal"
                autoComplete="off"
                placeholder={item.hours ? 'Leave as is' : 'Not used for this service'}
                className="mt-1 min-h-12 w-full rounded-xl border-2 border-[#DDE3EA] bg-white px-3 text-[16px] outline-none focus:border-[#12294A]"
              />
            </label>
            <label className="block">
              <span className="text-[15px] font-extrabold">Date done</span>
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1 min-h-12 w-full rounded-xl border-2 border-[#DDE3EA] bg-white px-3 text-[16px] outline-none focus:border-[#12294A]"
              />
            </label>
          </div>

          <label className="block">
            <span className="text-[15px] font-extrabold">Who did it?</span>
            <input
              value={person}
              onChange={(event) => setPerson(event.target.value)}
              autoComplete="name"
              className="mt-1 min-h-12 w-full rounded-xl border-2 border-[#DDE3EA] bg-white px-3 text-[16px] outline-none focus:border-[#12294A]"
            />
          </label>

          <label className="block">
            <span className="text-[15px] font-extrabold">Parts used <span className="font-semibold text-[#7B8794]">(optional)</span></span>
            <input
              value={parts}
              onChange={(event) => setParts(event.target.value)}
              autoComplete="off"
              placeholder="Filter, oil, zincs, part numbers"
              className="mt-1 min-h-12 w-full rounded-xl border-2 border-[#DDE3EA] bg-white px-3 text-[16px] outline-none focus:border-[#12294A]"
            />
          </label>

          <label className="block">
            <span className="text-[15px] font-extrabold">Notes <span className="font-semibold text-[#7B8794]">(optional)</span></span>
            <textarea
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              autoComplete="off"
              placeholder="Anything the next crew should know"
              className="mt-1 min-h-[72px] w-full rounded-xl border-2 border-[#DDE3EA] bg-white p-3 text-[16px] leading-6 outline-none focus:border-[#12294A]"
            />
          </label>

          <div>
            <span className="text-[15px] font-extrabold">Photos <span className="font-semibold text-[#7B8794]">(optional)</span></span>
            <div className="mt-1 flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => photoInput.current?.click()}
                disabled={uploading}
                className="flex min-h-12 items-center gap-2 rounded-xl border-2 border-[#DDE3EA] bg-white px-4 text-[15px] font-extrabold text-[#12294A] disabled:opacity-60"
              >
                <Camera size={19} aria-hidden /> {uploading ? 'Uploading...' : 'Add a photo'}
              </button>
              {photos.map((photo) => (
                <img key={photo.url} src={photo.url} alt={photo.fileName || 'Photo added to this service'} className="h-12 w-12 rounded-lg object-cover" />
              ))}
            </div>
            <input
              ref={photoInput}
              type="file"
              accept="image/*"
              multiple
              className="photofield"
              onChange={(event) => {
                const files = Array.from(event.target.files ?? []);
                event.target.value = '';
                if (files.length) void addPhotos(files);
              }}
            />
            {uploadError ? (
              <p role="alert" className="mt-2 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] font-semibold text-red-900">
                <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
                <span>{uploadError} You can still save without it.</span>
              </p>
            ) : null}
          </div>

          {item.hours && item.hours.note ? (
            <p className="flex items-start gap-2 rounded-xl bg-[#FFF7E6] px-3 py-2 text-[13px] font-semibold text-[#6A4A00]">
              <Clock3 size={15} className="mt-0.5 shrink-0" aria-hidden />
              <span>{item.hours.note || 'The engine hours could not be confirmed. Enter the hours you read on the gauge.'}</span>
            </p>
          ) : null}

          {error ? (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-[14px] font-semibold text-red-900">
              {error}
            </p>
          ) : null}
        </div>
      </main>

      <footer className="shrink-0 border-t-2 border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[680px]">
          <button
            type="button"
            disabled={saving || uploading}
            onClick={() => void save()}
            className="flex min-h-[60px] w-full items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[17px] font-extrabold text-white shadow-lg active:scale-[0.99] disabled:opacity-70 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30 motion-reduce:transform-none"
          >
            <Check size={21} aria-hidden /> {saving ? 'Saving...' : 'Save and Complete'}
          </button>
          <p className="mt-1.5 flex items-center justify-center gap-1.5 text-center text-[12px] font-semibold text-[#7B8794]">
            <Clock size={12} aria-hidden /> Saves once to this record. It cannot be saved twice.
          </p>
        </div>
      </footer>
    </div>
  );
}
