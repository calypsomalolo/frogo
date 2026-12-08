import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, ChevronRight, Clock3, Gauge, RefreshCw, Wrench } from 'lucide-react';
import {
  loadRecurringMaintenance,
  type RecurringGroup,
  type RecurringItem,
  type RecurringSection,
  type RecurringStatus,
} from '@/lib/recurringMaintenance';
import type { MaintenanceHistoryEntry } from '@/lib/maintenanceHistory';

const vesselLabel = (value: string) => (value || '').replace(/\bquicksilver\b/gi, 'QuickSilver');

const sideLabel = (side: RecurringItem['side']) =>
  side === 'Generator' ? 'Generator' : side === 'Other' ? 'Equipment' : `${side} main engine`;

const statusChip: Record<RecurringStatus, string> = {
  Current: 'bg-gray-100 text-gray-800',
  'Coming Due': 'bg-amber-100 text-amber-900',
  Overdue: 'bg-red-100 text-red-800',
};

const displayDate = (value: string) => {
  const iso = (value || '').slice(0, 10);
  if (!iso) return '';
  const parts = iso.split('-').map(Number);
  if (parts.length !== 3 || !parts[0] || !parts[1] || !parts[2]) return iso;
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(parts[0], parts[1] - 1, parts[2], 12)));
};

const hoursSourceLabel = (source: MaintenanceHistoryEntry['hoursSource']) =>
  source === 'captains-log' ? 'Hours from the Captain\u2019s Log'
    : source === 'recorded' ? 'Hours from the maintenance record'
      : '';

/** Reads the recurring maintenance grouping for one vessel. Read-only. */
export function useRecurringMaintenance(boat: string) {
  const [sections, setSections] = useState<RecurringSection[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError('');
    loadRecurringMaintenance(boat)
      .then((next) => { if (!cancelled) setSections(next); })
      .catch(() => { if (!cancelled) setError('Recurring maintenance could not be loaded. Check the connection and try again.'); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [boat]);
  return { sections, loading, error };
}

function HistoryRows({ entries }: { entries: MaintenanceHistoryEntry[] }) {
  if (!entries.length) return <p className="px-1 py-3 text-sm text-gray-600">No completed service is recorded for this item yet.</p>;
  return (
    <ol className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
      {entries.map((entry, index) => (
        <li key={`${entry.sourceRowId}-${entry.date}-${index}`} className="px-4 py-3">
          <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
            <span className="text-sm font-black text-black">{displayDate(entry.date) || 'Date not recorded'}</span>
            <span className="text-xs font-bold text-gray-600">{entry.hours || 'Hours not recorded'}</span>
          </div>
          <p className="mt-1 text-sm leading-6 text-gray-800">{entry.workPerformed}</p>
          <p className="mt-1 text-xs font-semibold text-gray-500">
            {[entry.person || 'Completed by not recorded', hoursSourceLabel(entry.hoursSource)].filter(Boolean).join(' \u00b7 ')}
          </p>
          {entry.notes && <p className="mt-1 whitespace-pre-wrap break-words text-xs leading-5 text-gray-600">{entry.notes}</p>}
          {entry.attachments && <p className="mt-1 text-xs font-bold uppercase tracking-wide text-gray-500">Attachment on record</p>}
        </li>
      ))}
    </ol>
  );
}

function ServiceCard({ item, defaultOpen, onOpenEquipment }: { item: RecurringItem; defaultOpen: boolean; onOpenEquipment?: (item: RecurringItem) => void }) {
  const [open, setOpen] = useState(defaultOpen);
  const nextLabel = item.nextDueDate
    ? displayDate(item.nextDueDate)
    : item.nextDueHours != null
      ? `At ${item.nextDueHours} engine hrs`
      : 'Not scheduled';
  return (
    <article className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
      <div className="p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-xs font-black uppercase tracking-[0.18em] text-gray-500">{sideLabel(item.side)}</p>
            <h4 className="mt-1 break-words text-lg font-black leading-6 text-black">{item.equipment}</h4>
            <p className="mt-1 text-sm font-semibold text-gray-700">{item.serviceType}</p>
          </div>
          <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-black ${statusChip[item.status]}`}>{item.status}</span>
        </div>
        {onOpenEquipment && (
          <button
            type="button"
            onClick={() => onOpenEquipment(item)}
            className="mt-3 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-900 bg-white text-sm font-black text-black active:bg-gray-50"
          >
            Open equipment card<ChevronRight size={17} />
          </button>
        )}
        <dl className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="rounded-xl bg-gray-50 p-3">
            <dt className="text-[10px] font-black uppercase tracking-wide text-gray-500">Last completed</dt>
            <dd className="mt-1 text-sm font-extrabold text-black">{item.lastService ? displayDate(item.lastService.date) || 'Date not recorded' : 'Not recorded'}</dd>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <dt className="text-[10px] font-black uppercase tracking-wide text-gray-500">Hours at service</dt>
            <dd className="mt-1 flex items-start gap-1.5 text-sm font-extrabold text-black"><Gauge size={16} className="mt-0.5 shrink-0 text-gray-500" /><span className="min-w-0 break-words">{item.hoursAtService}</span></dd>
          </div>
          <div className="rounded-xl bg-gray-50 p-3">
            <dt className="text-[10px] font-black uppercase tracking-wide text-gray-500">Next scheduled</dt>
            <dd className="mt-1 text-sm font-extrabold text-black">{nextLabel}</dd>
            {item.nextThresholdText && <dd className="mt-1 text-xs font-semibold text-gray-600">{item.nextThresholdText}</dd>}
          </div>
        </dl>
      </div>
      <button
        type="button"
        onClick={() => setOpen((current) => !current)}
        aria-expanded={open}
        className="flex min-h-12 w-full items-center justify-between gap-3 border-t border-gray-200 px-4 text-sm font-black text-gray-900 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 active:bg-gray-50"
      >
        <span>{open ? 'Hide full service history' : `Full service history (${item.history.length})`}</span>
        <ChevronDown size={18} className={`shrink-0 transition-transform motion-reduce:transition-none ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && <div className="border-t border-gray-100 bg-gray-50 p-3"><HistoryRows entries={item.history} /></div>}
    </article>
  );
}

function Group({ group, onOpenEquipment }: { group: RecurringGroup; onOpenEquipment?: (item: RecurringItem) => void }) {
  return (
    <div className="mt-4 first:mt-0">
      <h4 className="mb-2 flex items-center gap-2 text-sm font-black uppercase tracking-wide text-gray-700"><Wrench size={16} className="text-gray-500" />{group.label}</h4>
      <div className="grid gap-3 xl:grid-cols-2">{group.items.map((item) => <ServiceCard key={item.key} item={item} defaultOpen={false} onOpenEquipment={onOpenEquipment} />)}</div>
    </div>
  );
}

const UPCOMING_BUCKETS: { label: string; match: (item: RecurringItem) => boolean }[] = [
  { label: 'Overdue', match: (item) => item.status === 'Overdue' },
  { label: 'Due soon', match: (item) => item.status === 'Coming Due' },
  { label: 'Upcoming', match: (item) => item.status === 'Current' && Boolean(item.nextDueDate) },
];

function UpcomingMaintenance({ items }: { items: RecurringItem[] }) {
  const buckets = UPCOMING_BUCKETS.map((bucket) => ({
    label: bucket.label,
    rows: items
      .filter((item) => Boolean(item.nextDueDate) && bucket.match(item))
      .sort((left, right) => left.nextDueDate.localeCompare(right.nextDueDate) || left.equipment.localeCompare(right.equipment)),
  })).filter((bucket) => bucket.rows.length > 0);
  if (!buckets.length) return null;
  return (
    <section aria-labelledby="upcoming-maintenance" className="rounded-3xl border border-gray-200 bg-white shadow-sm">
      <div className="border-b border-gray-200 px-5 py-4">
        <p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">Separate from completed history</p>
        <h2 id="upcoming-maintenance" className="mt-1 text-2xl font-black text-black">Upcoming Maintenance</h2>
        <p className="mt-1 text-sm text-gray-600">Overdue first, then due soon, then upcoming. Earliest due date first in each group.</p>
      </div>
      <div className="space-y-5 p-4 md:p-5">
        {buckets.map((bucket) => {
          const late = bucket.label === 'Overdue';
          const heading = late ? 'text-red-700' : bucket.label === 'Due soon' ? 'text-amber-800' : 'text-gray-700';
          return (
            <div key={bucket.label}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className={`flex items-center gap-2 text-sm font-black uppercase tracking-wide ${heading}`}>
                  {late ? <AlertTriangle size={15} /> : <Clock3 size={15} />}{bucket.label}
                </h3>
                <span className="text-xs font-bold tabular-nums text-gray-500">{bucket.rows.length}</span>
              </div>
              <ul className="space-y-2">
                {bucket.rows.map((item) => (
                  <li key={`upcoming-${item.key}`} className="rounded-2xl border border-gray-200 bg-white p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="text-xs font-black uppercase tracking-[0.16em] text-gray-500">{sideLabel(item.side)} | {item.category}</p>
                        <p className="mt-1 break-words text-base font-black text-black">{item.equipment}</p>
                        <p className="mt-1 text-sm font-semibold text-gray-700">{item.serviceType}</p>
                      </div>
                      <span className={`shrink-0 rounded-full px-3 py-1 text-xs font-black ${statusChip[item.status]}`}>{item.status}</span>
                    </div>
                    <p className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-bold text-gray-700">
                      <span className="flex items-center gap-1"><Clock3 size={15} className="text-gray-500" />Due {displayDate(item.nextDueDate)}</span>
                      {item.nextDueHours != null && <span className="flex items-center gap-1"><Gauge size={15} className="text-gray-500" />Threshold {item.nextDueHours} engine hrs</span>}
                      {item.lastService && <span className="font-semibold text-gray-500">Last completed {displayDate(item.lastService.date)}</span>}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </div>
    </section>
  );
}

export function RecurringMaintenance({ sections, loading, error, boat, onOpenEquipment }: { sections: RecurringSection[]; loading: boolean; error: string; boat: string; onOpenEquipment?: (item: RecurringItem) => void }) {
  const total = useMemo(() => sections.reduce((sum, section) => sum + section.items.length, 0), [sections]);
  const overdue = useMemo(() => sections.reduce((sum, section) => sum + section.items.filter((item) => item.status === 'Overdue').length, 0), [sections]);
  const allItems = useMemo(() => sections.flatMap((section) => section.items), [sections]);
  const newest = useMemo(() => [...allItems]
    .filter((item) => Boolean(item.lastService))
    .sort((left, right) => (right.lastService?.date ?? '').localeCompare(left.lastService?.date ?? ''))[0] ?? null, [allItems]);
  const visibleSections = sections.filter((section) => section.items.length > 0);
  return (
    <div className="space-y-6">
      <section aria-labelledby="recurring-maintenance" className="rounded-3xl border border-gray-200 bg-white shadow-sm">
        <div className="flex flex-col gap-2 border-b border-gray-200 px-5 py-4 md:flex-row md:items-center md:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">By equipment and service</p>
            <h2 id="recurring-maintenance" className="mt-1 text-2xl font-black text-black">Recurring Maintenance</h2>
            <p className="mt-1 text-sm text-gray-600">{vesselLabel(boat)} | newest completed service first. Open a card for the full history.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {overdue > 0 && <span className="flex items-center gap-1.5 rounded-full bg-red-100 px-3 py-1.5 text-xs font-black text-red-800"><AlertTriangle size={14} />{overdue} overdue</span>}
            <span className="flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1.5 text-xs font-black text-gray-800"><RefreshCw size={14} />{total} recurring item{total === 1 ? '' : 's'}</span>
          </div>
        </div>
        <div className="p-4 md:p-5">
          {loading ? (
            <div className="space-y-3"><div className="h-32 animate-pulse rounded-2xl bg-gray-100 motion-reduce:animate-none" /><div className="h-32 animate-pulse rounded-2xl bg-gray-100 motion-reduce:animate-none" /></div>
          ) : error ? (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-5 text-sm font-semibold text-red-800">{error}</div>
          ) : total === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-gray-50 p-8 text-center">
              <Clock3 className="mx-auto text-gray-400" />
              <p className="mt-3 font-extrabold text-black">No recurring service recorded for {vesselLabel(boat)} yet</p>
              <p className="mt-1 text-sm text-gray-600">Completed service records and scheduled maintenance will be grouped here.</p>
            </div>
          ) : (
            <>
              {newest?.lastService && (
                <div className="mb-5 rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
                  <p className="text-[10px] font-black uppercase tracking-[0.2em] text-emerald-800">Most recent service</p>
                  <p className="mt-1 text-lg font-black text-black">{newest.equipment} | {newest.serviceType}</p>
                  <p className="mt-1 text-sm font-bold text-emerald-900">Completed {displayDate(newest.lastService.date)} | {newest.hoursAtService}</p>
                </div>
              )}
              <div className="space-y-6">
                {visibleSections.map((section) => (
                  <div key={section.category}>
                    <h3 className="border-b border-gray-200 pb-2 text-base font-black text-black">{section.category}</h3>
                    <div className="mt-3">{section.groups.map((group) => <Group key={`${section.category}-${group.side}`} group={group} onOpenEquipment={onOpenEquipment} />)}</div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>
      </section>
      {!loading && !error && <UpcomingMaintenance items={allItems} />}
    </div>
  );
}
