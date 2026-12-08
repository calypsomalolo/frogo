import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Calendar, CheckCircle2, RefreshCw, ShipWheel } from 'lucide-react';
import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { ReportItemCard } from '@/components/MaintenanceBriefingReportItemCard';
import {
  loadMaintenanceBriefingReport,
  NO_MAINTENANCE_30_DAYS_MESSAGE,
  NO_MAINTENANCE_TOMORROW_MESSAGE,
  type MaintenanceBriefingReport,
  type MissingInfoItem,
  type ReportItem,
} from '@/lib/maintenanceBriefingReport';
import { BRIEFING_BOATS, type BriefingBoat } from '@/lib/maintenanceBriefingRules';
import type { CalendarItem } from '@/lib/maintenanceCalendar';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';

type BoatFilter = 'all' | BriefingBoat;
type PriorityFilter = 'all' | 'Critical' | 'High' | 'Medium' | 'Low';

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3"><p className={`text-2xl font-black tabular-nums ${tone ?? 'text-black'}`}>{value}</p><p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-gray-500">{label}</p></div>;
}

function Section({ title, subtitle, children }: { title: string; subtitle?: string; children: React.ReactNode }) {
  return <section className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
    <div className="border-b border-gray-200 px-5 py-4">
      <h2 className="font-black tracking-wide text-black">{title.toUpperCase()}</h2>
      {subtitle && <p className="mt-1 text-sm text-gray-500">{subtitle}</p>}
    </div>
    <div className="p-4">{children}</div>
  </section>;
}

function EmptyNote({ text }: { text: string }) {
  return <p className="rounded-xl border border-dashed border-gray-300 bg-[#F7F8FA] px-3 py-4 text-sm font-semibold text-gray-700">{text}</p>;
}

export function MaintenanceBriefingReportPage({ onBack }: { onBack: () => void }) {
  const [report, setReport] = useState<MaintenanceBriefingReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [filterBoat, setFilterBoat] = useState<BoatFilter>('all');
  const [filterPriority, setFilterPriority] = useState<PriorityFilter>('all');
  const [openWorkOrder, setOpenWorkOrder] = useState<MaintenanceRow | null>(null);
  const [openEventItem, setOpenEventItem] = useState<CalendarItem | null>(null);
  const [showCalendar, setShowCalendar] = useState(false);

  const generate = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      setReport(await loadMaintenanceBriefingReport(new Date()));
    } catch {
      setError('The maintenance briefing could not be generated. Check the connection and try again.');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => { void generate(); }, [generate]);
  useEffect(() => {
    const refresh = () => void generate();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
  }, [generate]);

  const matchesFilters = useCallback((item: ReportItem) => (filterBoat === 'all' || item.matchedBoat === filterBoat) && (filterPriority === 'all' || item.priority === filterPriority), [filterBoat, filterPriority]);
  const matchesBoatFilter = useCallback((boat: string) => filterBoat === 'all' || boat === filterBoat, [filterBoat]);

  const overdue = useMemo(() => report ? report.overdue.filter(matchesFilters) : [], [report, matchesFilters]);
  const dueTomorrow = useMemo(() => report ? report.dueTomorrow.filter(matchesFilters) : [], [report, matchesFilters]);
  const next7 = useMemo(() => report ? report.next7.filter(matchesFilters) : [], [report, matchesFilters]);
  const rest30 = useMemo(() => report ? report.rest30.filter(matchesFilters) : [], [report, matchesFilters]);
  const missingInfo = useMemo(() => report ? report.missingInfo.filter((entry) => matchesBoatFilter(entry.boat)) : [], [report, matchesBoatFilter]);
  const boatOutlooks = useMemo(() => report ? report.byBoat.filter((outlook) => filterBoat === 'all' || outlook.boat === filterBoat) : [], [report, filterBoat]);

  const openReportItem = (item: ReportItem) => {
    if (item.raw.source === 'workorder' && item.raw.workOrder) { setOpenWorkOrder(item.raw.workOrder); return; }
    setOpenEventItem(item.raw);
  };
  const openMissingInfo = (entry: MissingInfoItem) => {
    if (entry.workOrderRow) { setOpenWorkOrder(entry.workOrderRow); return; }
    if (entry.eventItem) { setOpenEventItem(entry.eventItem); return; }
  };

  if (openWorkOrder) return <MaintenanceRecordDetail row={openWorkOrder} onBack={() => { setOpenWorkOrder(null); void generate(); }} onSaved={() => void generate()} />;
  if (openEventItem) return <MaintenanceCalendar initialView="agenda" initialItem={openEventItem} onBack={() => { setOpenEventItem(null); void generate(); }} />;
  if (showCalendar) return <MaintenanceCalendar onBack={() => { setShowCalendar(false); void generate(); }} />;

  const isFiltered = filterBoat !== 'all' || filterPriority !== 'all';

  return <div className="fleet-paper fixed inset-0 z-[9993] overflow-hidden bg-[#F7F8FA] text-gray-900"><div className="mx-auto flex h-full max-w-[1100px] flex-col">
    <header className="border-b border-gray-200 bg-white px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
      <div className="flex min-h-12 items-center gap-3">
        <button onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><ArrowLeft size={20} aria-hidden="true" />Back</button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p>
          <h1 className="truncate text-xl font-black text-black">Maintenance Briefing</h1>
          <p className="mt-1 text-sm text-gray-500">{report ? `Reporting period: ${report.periodLabel}` : 'Reading the schedule for the next 30 days'}{report ? ` · Generated ${report.generatedAt} Hawaii time` : ''}</p>
        </div>
        <button onClick={() => void generate(true)} aria-label="Refresh briefing" disabled={loading || refreshing} className="flex min-h-11 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-extrabold text-emerald-800 disabled:opacity-70"><RefreshCw size={16} className={refreshing ? 'animate-spin' : ''} />{refreshing ? 'Refreshing' : 'Refresh Briefing'}</button>
      </div>
      {!loading && !error && <div className="mt-4 grid gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Filter by Boat
          <select value={filterBoat} onChange={(event) => setFilterBoat(event.target.value as BoatFilter)} className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900">
            <option value="all">All boats</option>
            {BRIEFING_BOATS.map((boat) => <option key={boat} value={boat}>{boat}</option>)}
          </select>
        </label>
        <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Filter by Priority
          <select value={filterPriority} onChange={(event) => setFilterPriority(event.target.value as PriorityFilter)} className="mt-1 min-h-11 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900">
            <option value="all">All priorities</option>
            <option value="Critical">Critical</option>
            <option value="High">High</option>
            <option value="Medium">Medium</option>
            <option value="Low">Low</option>
          </select>
        </label>
        <button onClick={() => setShowCalendar(true)} aria-label="Open Maintenance Calendar" className="flex min-h-11 items-center justify-center gap-2 self-end rounded-xl border border-gray-300 bg-white px-4 text-sm font-extrabold text-black hover:border-gray-400"><Calendar size={17} />Open Maintenance Calendar</button>
      </div>}
      {isFiltered && <p className="mt-2 text-xs text-gray-500">The lists below are filtered. The Management Summary always reflects the whole fleet.</p>}
    </header>

    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-12">
      {loading ? <div className="space-y-3"><div className="h-40 animate-pulse rounded-2xl bg-gray-200" /><div className="h-64 animate-pulse rounded-2xl bg-gray-200" /></div>
        : error ? <div className="rounded-2xl border border-red-300 bg-red-50 p-8 text-center"><AlertTriangle className="mx-auto text-red-600" /><p className="mt-3 font-extrabold text-black">Briefing unavailable</p><p className="mt-2 text-sm text-gray-700">{error}</p><button onClick={() => void generate()} className="mt-5 min-h-12 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 font-bold text-[#17212B]">Try again</button></div>
        : report == null ? null
        : <>
          <Section title="Management Summary">
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Upcoming (30 days)" value={report.totals.upcoming} />
              <Stat label="Overdue" value={report.totals.overdue} tone={report.totals.overdue > 0 ? 'text-red-600' : undefined} />
              <Stat label="Due tomorrow" value={report.totals.dueTomorrow} tone={report.totals.dueTomorrow > 0 ? 'text-orange-600' : undefined} />
              <Stat label="Safety critical" value={report.totals.safetyCritical} tone={report.totals.safetyCritical > 0 ? 'text-red-600' : undefined} />
              <Stat label="Major repairs" value={report.totals.majorRepairs} />
              <Stat label="Routine" value={report.totals.routine} tone="text-emerald-700" />
              <Stat label="Inspections" value={report.totals.inspections} tone="text-violet-700" />
              <Stat label="Operational impact" value={report.totals.operationalImpact} tone={report.totals.operationalImpact > 0 ? 'text-amber-700' : undefined} />
            </div>
            <div className="mt-4 space-y-2">{report.managementSummary.map((line) => <p key={line} className="text-sm leading-6 text-gray-800">{line}</p>)}</div>
          </Section>

          <Section title="Overdue and Immediate Attention" subtitle={overdue.length > 0 ? `${overdue.length} item${overdue.length === 1 ? '' : 's'} need attention now.` : undefined}>
            {overdue.length > 0 ? <div className="space-y-2">{overdue.map((item) => <ReportItemCard key={item.key} item={item} onOpen={() => openReportItem(item)} />)}</div> : <EmptyNote text="Nothing is currently overdue or flagged for immediate attention." />}
          </Section>

          <Section title="Due Tomorrow" subtitle={dueTomorrow.length > 0 ? `${dueTomorrow.length} item${dueTomorrow.length === 1 ? '' : 's'} due tomorrow.` : undefined}>
            {dueTomorrow.length > 0 ? <div className="space-y-2">{dueTomorrow.map((item) => <ReportItemCard key={item.key} item={item} onOpen={() => openReportItem(item)} />)}</div> : <EmptyNote text={NO_MAINTENANCE_TOMORROW_MESSAGE} />}
          </Section>

          <Section title="Coming Up in the Next Seven Days" subtitle={next7.length > 0 ? `${next7.length} item${next7.length === 1 ? '' : 's'} scheduled.` : undefined}>
            {next7.length > 0 ? <div className="space-y-2">{next7.map((item) => <ReportItemCard key={item.key} item={item} onOpen={() => openReportItem(item)} />)}</div> : <EmptyNote text={NO_MAINTENANCE_30_DAYS_MESSAGE} />}
          </Section>

          <Section title="Rest of the Next 30 Days" subtitle={rest30.length > 0 ? `${rest30.length} item${rest30.length === 1 ? '' : 's'} scheduled.` : undefined}>
            {rest30.length > 0 ? <div className="space-y-2">{rest30.map((item) => <ReportItemCard key={item.key} item={item} onOpen={() => openReportItem(item)} />)}</div> : <EmptyNote text={NO_MAINTENANCE_30_DAYS_MESSAGE} />}
            {(report.byWeek.length > 0 || report.byCategory.length > 0 || report.byPriority.length > 0) && <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {report.byWeek.length > 0 && <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3"><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">By week</p><ul className="mt-2 space-y-1">{report.byWeek.map((week) => <li key={week.label} className="text-xs text-gray-700">{week.label}: <span className="font-bold text-black">{week.count}</span></li>)}</ul></div>}
              {report.byCategory.length > 0 && <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3"><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">By category</p><ul className="mt-2 space-y-1">{report.byCategory.map((category) => <li key={category.label} className="text-xs text-gray-700">{category.label}: <span className="font-bold text-black">{category.count}</span></li>)}</ul></div>}
              {report.byPriority.length > 0 && <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3"><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">By priority</p><ul className="mt-2 space-y-1">{report.byPriority.map((priority) => <li key={priority.label} className="text-xs text-gray-700">{priority.label}: <span className="font-bold text-black">{priority.count}</span></li>)}</ul></div>}
            </div>}
          </Section>

          <section className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="border-b border-gray-200 px-5 py-4"><h2 className="font-black tracking-wide text-black">BOAT-BY-BOAT OUTLOOK</h2></div>
            {boatOutlooks.map((outlook) => <div key={outlook.boat} className="border-b border-gray-200 p-4 last:border-b-0">
              <div className="flex items-center gap-2"><ShipWheel size={18} className="text-gray-700" /><h3 className="font-black tracking-wide text-black">{outlook.boat.toUpperCase()}</h3><span className="ml-auto text-sm font-bold text-gray-600">{outlook.total} upcoming</span></div>
              {outlook.total === 0 ? <p className="mt-3 text-sm text-gray-500">Nothing is scheduled for {outlook.boat} in the next 30 days.</p> : <>
                {outlook.mostImportant && <div className="mt-3"><p className="mb-1.5 text-[10px] font-black uppercase tracking-wide text-gray-500">Most important</p><ReportItemCard item={outlook.mostImportant} onOpen={() => openReportItem(outlook.mostImportant as ReportItem)} /></div>}
                {outlook.operationalNotes.length > 0 && <div className="mt-3 space-y-2">{outlook.operationalNotes.map((note) => <p key={note} className="rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs leading-5 text-amber-900">{note}</p>)}</div>}
                {outlook.overdue.length + outlook.dueTomorrow.length + outlook.next7.length + outlook.rest30.length > 1 && <p className="mt-3 text-xs font-semibold text-gray-500">{outlook.overdue.length > 0 ? `${outlook.overdue.length} overdue · ` : ''}{outlook.dueTomorrow.length > 0 ? `${outlook.dueTomorrow.length} due tomorrow · ` : ''}{outlook.next7.length} in the next 7 days · {outlook.rest30.length} later in the window</p>}
              </>}
            </div>)}
          </section>

          <Section title="Items Missing Information" subtitle={missingInfo.length > 0 ? `${missingInfo.length} active record${missingInfo.length === 1 ? '' : 's'} could use more detail.` : undefined}>
            {missingInfo.length > 0 ? <div className="space-y-2">{missingInfo.map((entry) => <button key={entry.key} type="button" onClick={() => openMissingInfo(entry)} disabled={!entry.workOrderRow && !entry.eventItem} className="w-full rounded-xl border border-amber-200 bg-amber-50 p-4 text-left disabled:opacity-70"><p className="text-sm font-black text-black">{entry.boat} - {entry.title}</p><p className="mt-1 text-xs font-semibold text-amber-900">{entry.missing.join(', ')}</p></button>)}</div>
              : <div className="rounded-xl border border-dashed border-gray-300 bg-[#F7F8FA] px-3 py-6 text-center"><CheckCircle2 className="mx-auto text-emerald-600" size={22} /><p className="mt-2 text-sm font-semibold text-gray-700">Every active record has the boat, priority and employee it needs.</p></div>}
          </Section>
        </>}
    </main>
  </div></div>;
}
