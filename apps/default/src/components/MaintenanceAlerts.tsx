import { useCallback, useEffect, useState } from 'react';
import { Bell, ChevronRight, FileText, RefreshCw } from 'lucide-react';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { BOAT_COLORS, type CalendarItem } from '@/lib/maintenanceCalendar';
import { alertTimeLabel, formatAlertDate, loadMaintenanceAlerts, type MaintenanceAlertBuckets } from '@/lib/maintenanceAlerts';
import { buildBriefingPreview, loadMaintenanceBriefingReport, type MaintenanceBriefingReport } from '@/lib/maintenanceBriefingReport';
import { statusLabel } from '@/lib/workOrderStatusUpdates';
import { MobileCollapsibleSection } from '@/components/MobileCollapsibleSection';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

const emptyBuckets = (): MaintenanceAlertBuckets => ({
  todayISO: '',
  tomorrowISO: '',
  overdue: [],
  dueTomorrow: [],
  comingUp: [],
  comingUpTotal: 0,
  hasOverflow: false,
});

function toneFor(item: CalendarItem, bucket: 'tomorrow' | 'upcoming') {
  if (item.computedStatus === 'overdue') return 'overdue' as const;
  if (bucket === 'tomorrow') return 'tomorrow' as const;
  return 'upcoming' as const;
}

const TONE = {
  overdue: { bar: '#ef4444', wrap: 'border-red-200 bg-white', label: 'text-red-700' },
  tomorrow: { bar: '#ea580c', wrap: 'border-orange-200 bg-white', label: 'text-orange-700' },
  upcoming: { bar: '#0284c7', wrap: 'border-sky-200 bg-white', label: 'text-sky-800' },
};

function displayStatus(item: CalendarItem) {
  if (item.source === 'workorder') return statusLabel(item.workOrder?.status || item.computedStatus);
  if (item.source === 'renewal') {
    if (item.computedStatus === 'overdue') return 'Overdue';
    return 'Renewal due';
  }
  if (item.computedStatus === 'overdue') return 'Overdue';
  if (item.computedStatus === 'due-soon') return 'Due soon';
  return 'Scheduled';
}

function AlertCard({ item, bucket, onOpen }: { item: CalendarItem; bucket: 'tomorrow' | 'upcoming'; onOpen: () => void }) {
  const tone = toneFor(item, bucket);
  const skin = TONE[tone];
  const boatColor = BOAT_COLORS[item.boat] || '#64748b';
  const time = alertTimeLabel(item);
  const category = item.category || 'Not recorded';
  return (
    <button type="button" onClick={onOpen} className={`flex min-h-11 w-full items-stretch overflow-hidden rounded-xl border text-left shadow-sm active:bg-gray-50 ${skin.wrap}`}>
      <span className="w-1.5 shrink-0" style={{ background: skin.bar }} aria-hidden="true" />
      <span className="flex min-w-0 flex-1 items-start gap-2 px-3 py-2.5">
        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: boatColor }} aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="flex items-start gap-2">
            <span className="min-w-0 flex-1 truncate text-sm font-black text-black">{item.title || 'Maintenance'}</span>
            <ChevronRight size={16} className="mt-0.5 shrink-0 text-gray-400" />
          </span>
          <span className="mt-0.5 block truncate text-xs font-semibold text-gray-800">{item.boat || 'Fleet'} · {formatAlertDate(item.dateISO)}{time ? ` · ${time}` : ''}</span>
          <span className="mt-1 flex flex-wrap gap-1.5">
            <span className={`rounded-md border border-gray-200 bg-[#F7F8FA] px-1.5 py-0.5 text-[10px] font-bold ${skin.label}`}>{item.priority || 'Medium'}</span>
            <span className="rounded-md border border-gray-200 bg-[#F7F8FA] px-1.5 py-0.5 text-[10px] font-bold text-gray-800">{displayStatus(item)}</span>
            <span className="rounded-md border border-gray-200 bg-[#F7F8FA] px-1.5 py-0.5 text-[10px] font-bold text-gray-800">{category}</span>
          </span>
          <span className="mt-1 block truncate text-[11px] text-gray-600">{item.employee ? item.employee : 'Unassigned'}</span>
        </span>
      </span>
    </button>
  );
}

function MaintenanceBriefingCard({ report, loading, onOpen }: { report: MaintenanceBriefingReport | null; loading: boolean; onOpen: () => void }) {
  const sentences = report ? buildBriefingPreview(report) : [];
  return (
    <div
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen();
        }
      }}
      aria-label="View the full Maintenance Briefing"
      className="flex w-full cursor-pointer items-start gap-3 bg-[#F7F8FA] px-5 py-3.5 text-left hover:bg-[#f5f3ee] active:bg-[#f0eee8]"
    >
      <FileText size={16} className="mt-0.5 shrink-0 text-gray-600" aria-hidden="true" />
      <span className="min-w-0 flex-1">
        {loading || !report ? (
          <span className="mt-1 block h-4 w-4/5 animate-pulse rounded bg-gray-200" />
        ) : (
          <p className="text-sm font-medium leading-6 text-black">{sentences.join(' ')}</p>
        )}
        <button
          type="button"
          onClick={(event) => {
            event.stopPropagation();
            onOpen();
          }}
          className="relative z-10 mt-1.5 flex min-h-8 items-center gap-1 text-xs font-black text-emerald-800"
        >
          View Full Briefing<ChevronRight size={14} />
        </button>
      </span>
    </div>
  );
}

export function MaintenanceAlerts({
  mobile = false,
  onOpenEvent,
  onOpenWorkOrder,
  onViewAll,
  onOpenBriefing,
}: {
  mobile?: boolean;
  onOpenEvent: (item: CalendarItem) => void;
  onOpenWorkOrder: (row: MaintenanceRow) => void;
  onViewAll: () => void;
  onOpenBriefing: () => void;
}) {
  const [buckets, setBuckets] = useState<MaintenanceAlertBuckets>(emptyBuckets);
  const [report, setReport] = useState<MaintenanceBriefingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');

  // Mobile-only collapse state. Every section starts minimized when the Maintenance
  // screen opens; each toggles independently and stays as the user left it for the
  // rest of the session.
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [briefingOpen, setBriefingOpen] = useState(false);
  const [dueTomorrowOpen, setDueTomorrowOpen] = useState(false);
  const [comingUpOpen, setComingUpOpen] = useState(false);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const [next, nextReport] = await Promise.all([loadMaintenanceAlerts(), loadMaintenanceBriefingReport()]);
      setBuckets(next);
      setReport(nextReport);
    } catch {
      setError('Maintenance alerts could not be loaded. Check your connection, then try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void load();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [load]);

  const openItem = (item: CalendarItem) => {
    if (item.source === 'workorder' && item.workOrder) {
      onOpenWorkOrder(item.workOrder);
      return;
    }
    onOpenEvent(item);
  };

  const dueTomorrowCount = buckets.dueTomorrow.length;
  const comingUpCount = buckets.comingUp.length;
  const hasDueTomorrow = dueTomorrowCount > 0;
  const hasComingUp = comingUpCount > 0;
  const dueScroll = dueTomorrowCount > 6;

  const refreshButton = (
    <button type="button" onClick={(event) => { event.stopPropagation(); void load(true); }} aria-label="Refresh maintenance alerts" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-gray-300 bg-white text-gray-900">
      <RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} />
    </button>
  );

  const dueTomorrowList = hasDueTomorrow ? (
    <div className={dueScroll ? 'max-h-52 space-y-2 overflow-y-auto overscroll-contain pr-1' : 'space-y-2'}>
      {buckets.dueTomorrow.map((item) => <AlertCard key={item.key} item={item} bucket="tomorrow" onOpen={() => openItem(item)} />)}
    </div>
  ) : (
    <p className="rounded-xl border border-dashed border-gray-300 bg-[#F7F8FA] px-3 py-4 text-sm font-semibold text-gray-700">No maintenance is due tomorrow.</p>
  );

  const comingUpList = hasComingUp ? (
    <div className="space-y-2">
      {buckets.comingUp.map((item) => <AlertCard key={item.key} item={item} bucket="upcoming" onOpen={() => openItem(item)} />)}
    </div>
  ) : (
    <p className="rounded-xl border border-dashed border-gray-300 bg-[#F7F8FA] px-3 py-4 text-sm font-semibold text-gray-700">No upcoming maintenance is currently scheduled.</p>
  );

  const viewAllButton = buckets.hasOverflow ? (
    <div className="border-t border-gray-200 px-4 py-3">
      <button type="button" onClick={onViewAll} className="flex min-h-11 w-full items-center justify-center gap-1 rounded-xl border border-gray-900 bg-white text-sm font-black text-black">
        View All <ChevronRight size={16} />
      </button>
    </div>
  ) : null;

  if (!mobile) {
    return (
      <section className="mb-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.05)]">
        <div className="flex items-start gap-3 border-b border-gray-200 px-5 py-4">
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-gray-500">Live schedule</p>
            <h2 className="mt-1 flex items-center gap-2 text-xl font-black text-black"><Bell size={18} className="text-gray-800" />Maintenance Alerts</h2>
            <p className="mt-1 text-sm text-gray-600">Hawaii time. Due tomorrow and the next five after that.</p>
          </div>
          {refreshButton}
        </div>

        {error ? null : <div className="border-b border-gray-200"><MaintenanceBriefingCard report={report} loading={loading} onOpen={onOpenBriefing} /></div>}

        {loading ? (
          <div className="space-y-3 p-4">
            <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
            <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
          </div>
        ) : error ? (
          <div className="p-4">
            <p className="text-sm font-semibold text-red-700">{error}</p>
            <button type="button" onClick={() => void load()} className="mt-3 min-h-11 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-bold text-[#17212B]">Try again</button>
          </div>
        ) : (
          <div className="grid gap-0 md:grid-cols-2 md:divide-x md:divide-gray-200">
            <div className="border-b border-gray-200 p-4 md:border-b-0">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wide text-orange-700">Due Tomorrow</h3>
                {hasDueTomorrow ? <span className="text-[11px] font-bold tabular-nums text-gray-500">{dueTomorrowCount}</span> : null}
              </div>
              {dueTomorrowList}
            </div>
            <div className="p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3 className="text-xs font-black uppercase tracking-wide text-sky-800">Coming Up Next</h3>
                {hasComingUp ? <span className="text-[11px] font-bold tabular-nums text-gray-500">{comingUpCount}{buckets.hasOverflow ? '+' : ''}</span> : null}
              </div>
              {comingUpList}
            </div>
          </div>
        )}

        {viewAllButton}
      </section>
    );
  }

  const alertsBadge = hasDueTomorrow ? (
    <span className="shrink-0 rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-black text-orange-800">{dueTomorrowCount} due tomorrow</span>
  ) : hasComingUp ? (
    <span className="shrink-0 rounded-full bg-sky-100 px-2 py-0.5 text-[11px] font-black text-sky-800">{comingUpCount} upcoming</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">All clear</span>
  );

  return (
    <MobileCollapsibleSection
      open={alertsOpen}
      onToggle={() => setAlertsOpen((current) => !current)}
      title={<span className="flex items-center gap-2"><Bell size={17} className="shrink-0 text-gray-800" />Maintenance Alerts</span>}
      badge={alertsBadge}
      ariaLabel="Maintenance Alerts"
      className="mb-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-[0_8px_24px_rgba(0,0,0,0.05)]"
    >
      <div className="flex items-center justify-between gap-3 border-b border-t border-gray-200 px-5 py-3">
        <p className="text-sm text-gray-600">Hawaii time. Due tomorrow and the next five after that.</p>
        {refreshButton}
      </div>

      {error ? (
        <div className="p-4">
          <p className="text-sm font-semibold text-red-700">{error}</p>
          <button type="button" onClick={() => void load()} className="mt-3 min-h-11 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-bold text-[#17212B]">Try again</button>
        </div>
      ) : loading ? (
        <div className="space-y-3 p-4">
          <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
          <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
        </div>
      ) : (
        <div className="space-y-3 p-3">
          <MobileCollapsibleSection
            open={briefingOpen}
            onToggle={() => setBriefingOpen((current) => !current)}
            title="Maintenance Briefing"
            ariaLabel="Maintenance Briefing"
            className="overflow-hidden rounded-xl border border-gray-200 bg-[#F7F8FA]"
          >
            <MaintenanceBriefingCard report={report} loading={loading} onOpen={onOpenBriefing} />
          </MobileCollapsibleSection>

          <MobileCollapsibleSection
            open={dueTomorrowOpen}
            onToggle={() => setDueTomorrowOpen((current) => !current)}
            title={<span className="text-orange-700">Due Tomorrow</span>}
            badge={hasDueTomorrow ? <span className="shrink-0 text-[11px] font-bold tabular-nums text-gray-500">{dueTomorrowCount}</span> : null}
            ariaLabel="Due Tomorrow"
            className="overflow-hidden rounded-xl border border-orange-200 bg-white"
            bodyClassName="p-3"
          >
            {dueTomorrowList}
          </MobileCollapsibleSection>

          <MobileCollapsibleSection
            open={comingUpOpen}
            onToggle={() => setComingUpOpen((current) => !current)}
            title={<span className="text-sky-800">Coming Up Next</span>}
            badge={hasComingUp ? <span className="shrink-0 text-[11px] font-bold tabular-nums text-gray-500">{comingUpCount}{buckets.hasOverflow ? '+' : ''}</span> : null}
            ariaLabel="Coming Up Next"
            className="overflow-hidden rounded-xl border border-sky-200 bg-white"
            bodyClassName="p-3"
          >
            {comingUpList}
          </MobileCollapsibleSection>

          {viewAllButton}
        </div>
      )}
    </MobileCollapsibleSection>
  );
}
