import { useMemo } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, ChevronRight } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';

export interface DueItem {
  id: string;
  title: string;
  boat: string;
  system: string;
  item: string;
  person: string;
  due: string;
  overdue: boolean;
  days: number;
}

/**
 * "What's Due?": the selected boat's overdue and upcoming maintenance in one
 * plain-English list, split into the two things a crew member actually asks
 * about. It reads the same maintenance rows the rest of the module loads, so
 * there is no second source of truth.
 */
export function DueMaintenance({
  vessel,
  items,
  loading,
  error,
  onBack,
  onRetry,
  onOpenItem,
}: {
  vessel: string;
  items: DueItem[];
  loading: boolean;
  error: string;
  onBack: () => void;
  onRetry: () => void;
  onOpenItem: (item: DueItem) => void;
}) {
  const overdue = useMemo(() => items.filter((item) => item.overdue), [items]);
  const upcoming = useMemo(() => items.filter((item) => !item.overdue), [items]);
  return (
    <div className="fixed inset-0 z-[9995] overflow-y-auto overscroll-contain bg-white text-[#17212B] [color-scheme:light]">
      <header className="sticky top-0 z-30" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[760px]">
          <button type="button" onClick={onBack} aria-label="Back to maintenance home" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/75">{vessel}</p>
            <h1 className="truncate text-[19px] font-extrabold text-white">What&apos;s Due?</h1>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[430px] px-4 pb-12 pt-4 md:max-w-[760px]">
        {loading ? (
          <p className="rounded-2xl border-2 border-[#E2E6EC] px-4 py-6 text-center text-[15px] font-semibold text-[#52606D]">Checking the maintenance records...</p>
        ) : error ? (
          <div className="rounded-2xl border-2 border-red-200 bg-red-50 px-4 py-6 text-center">
            <AlertTriangle className="mx-auto text-red-600" size={26} />
            <p className="mt-2 text-[15px] font-bold text-[#17212B]">{error}</p>
            <button type="button" onClick={onRetry} className="mt-4 min-h-12 rounded-xl border-2 border-[#C9D2DC] bg-white px-5 text-[15px] font-extrabold text-[#17212B]">
              Try again
            </button>
          </div>
        ) : items.length === 0 ? (
          <div className="rounded-2xl border-2 border-[#E2E6EC] px-4 py-8 text-center">
            <CalendarDays className="mx-auto text-[#2E7D4F]" size={30} />
            <p className="mt-2 text-[16px] font-extrabold">Nothing due on {vessel}.</p>
            <p className="mt-1 text-[14px] text-[#52606D]">Overdue and upcoming service will show up here.</p>
          </div>
        ) : (
          <>
            <DueGroup title="Overdue" tone="overdue" items={overdue} onOpenItem={onOpenItem} />
            <DueGroup title="Coming up" tone="upcoming" items={upcoming} onOpenItem={onOpenItem} />
          </>
        )}
      </main>
    </div>
  );
}

function DueGroup({
  title,
  tone,
  items,
  onOpenItem,
}: {
  title: string;
  tone: 'overdue' | 'upcoming';
  items: DueItem[];
  onOpenItem: (item: DueItem) => void;
}) {
  if (items.length === 0) return null;
  const accent = tone === 'overdue' ? '#C0392B' : '#D97A0F';
  return (
    <section className="mt-5 first:mt-0" aria-labelledby={`due-${tone}`}>
      <h2 id={`due-${tone}`} className="flex items-center gap-2 text-[13px] font-extrabold uppercase tracking-[0.08em]" style={{ color: accent }}>
        <span aria-hidden className="inline-block h-2.5 w-2.5 rounded-full" style={{ background: accent }} />
        {title} ({items.length})
      </h2>
      <ul className="mt-2 space-y-2.5">
        {items.map((item) => (
          <li key={item.id}>
            <button
              type="button"
              onClick={() => onOpenItem(item)}
              className="flex w-full items-center gap-3 rounded-2xl border-2 border-[#E2E6EC] bg-white px-3 py-3 text-left active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/20"
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[16px] font-extrabold leading-tight">{item.item || item.title}</span>
                <span className="mt-0.5 block truncate text-[13px] text-[#52606D]">
                  {[item.system, item.boat, item.due ? `Due ${item.due}` : ''].filter(Boolean).join(' · ')}
                </span>
              </span>
              <span className="shrink-0 rounded-full px-2.5 py-1 text-[12px] font-black" style={{ background: tone === 'overdue' ? 'rgba(192,57,43,0.10)' : 'rgba(217,122,15,0.10)', color: accent }}>
                {item.due ? (item.overdue ? `${Math.abs(item.days)} d late` : `${item.days} d`) : 'Soon'}
              </span>
              <ChevronRight aria-hidden size={18} className="shrink-0 text-[#9AA6B4]" />
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
