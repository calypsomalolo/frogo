import { useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, CalendarClock, CheckCircle2, Library as LibraryIcon, Plus, ShipWheel, UserRound } from 'lucide-react';
import { statusLabel } from '@/lib/workOrderStatusUpdates';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { latestServiceForItem } from '@/lib/serviceHistory';
import { ServiceHistorySearch } from '@/components/ServiceHistorySearch';
import type { ServiceForecast } from '@/lib/serviceForecast';
import type { ServiceSetting } from '@/lib/serviceSettings';
import { ServiceSettingsPanel } from '@/components/ServiceSettingsPanel';
import { CalypsoVesselMapTiles, type CalypsoMapLayer } from '@/components/CalypsoVesselMapTiles';
import { RecurringMaintenance, useRecurringMaintenance } from '@/components/RecurringMaintenanceSection';

type Boat = 'All Boats' | 'Calypso' | 'Malolo' | 'Quicksilver';
type Focus = 'overdue' | 'today' | 'next7' | 'open' | 'noDue' | null;

const dateOnly = (value: string) => value.slice(0, 10);
const todayKey = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const dueDate = (value: string) => value ? new Date(`${dateOnly(value)}T12:00:00`) : null;
const isComplete = (row: MaintenanceRow) => ['complete', 'completed'].includes(row.status.trim().toLowerCase());
const isOpen = (row: MaintenanceRow) => !isComplete(row);
const isOverdue = (row: MaintenanceRow) => Boolean(row.due) && dateOnly(row.due) < todayKey() && isOpen(row);
const isDueToday = (row: MaintenanceRow) => Boolean(row.due) && dateOnly(row.due) === todayKey() && isOpen(row);
const isDueNext7 = (row: MaintenanceRow) => {
  if (!row.due || !isOpen(row)) return false;
  const today = new Date(`${todayKey()}T12:00:00`);
  const nextWeek = new Date(today);
  nextWeek.setDate(nextWeek.getDate() + 7);
  const due = dueDate(row.due);
  return Boolean(due) && due!.getTime() > today.getTime() && due!.getTime() <= nextWeek.getTime();
};

const sortByDue = (left: MaintenanceRow, right: MaintenanceRow) => {
  const leftDue = left.due ? dateOnly(left.due) : '9999-12-31';
  const rightDue = right.due ? dateOnly(right.due) : '9999-12-31';
  return leftDue.localeCompare(rightDue) || titleFor(left).localeCompare(titleFor(right));
};

 type DashboardRow = MaintenanceRow & { forecast?: ServiceForecast };

type Props = {
  rows: MaintenanceRow[];
  serviceForecasts: Map<string, ServiceForecast>;
  serviceSettings: ServiceSetting[];
  onSettingsSaved: () => void;
  selectedBoat: Boat;
  onSelectBoat: (boat: Boat) => void;
  onNewWorkOrder: () => void;
  onReviewDue: () => void;
  onOpenRow: (row: MaintenanceRow) => void;
  onViewAllCompleted: () => void;
  onOpenVesselMap: (layer?: CalypsoMapLayer) => void;
  onOpenEquipment: (equipment: { boat: string; key: string }) => void;
  onOpenLibrary: () => void;
};


const formatDate = (value: string) => value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(dueDate(value) as Date) : '';
// Documented service date first (same source the maintenance reader uses), so the newest
// completed service leads rather than the newest row. Creation date is never consulted.
// Only a real calendar date counts; schedule columns can hold recurrence wording instead.
const validDate = (value: string) => { const iso = (value || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : ''; };
// The due column is the NEXT scheduled date, never a completion date, so it is not consulted here.
const completionDate = (row: MaintenanceRow) =>
  validDate(row.lastServiced || '')
  || validDate(row.history.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || '');
const completedDateLabel = (row: MaintenanceRow) => completionDate(row) ? `Completed ${formatDate(completionDate(row))}` : 'Completed date not recorded';
const titleFor = (row: MaintenanceRow) => row.item || row.title || 'Maintenance task';
const boatMatches = (row: MaintenanceRow, boat: Boat) => boat === 'All Boats' || row.boat.toLowerCase() === boat.toLowerCase() || row.title.toLowerCase().includes(boat.toLowerCase());

function countLabel(value: number, singular: string, plural = `${singular}s`) {
  return `${value} ${value === 1 ? singular : plural}`;
}

export function FleetMaintenanceDashboard({ rows, serviceForecasts, serviceSettings, onSettingsSaved, selectedBoat, onSelectBoat, onNewWorkOrder, onReviewDue, onOpenRow, onViewAllCompleted, onOpenVesselMap, onOpenEquipment, onOpenLibrary }: Props) {
  const [focus, setFocus] = useState<Focus>(null);
  const attentionRef = useRef<HTMLElement | null>(null);
  const filteredRows = useMemo(() => rows.filter((row) => boatMatches(row, selectedBoat)), [rows, selectedBoat]);
  const forecastRows = useMemo(() => filteredRows.map((row) => ({ ...row, due: serviceForecasts.get(row.id)?.effectiveDueDate || row.due, forecast: serviceForecasts.get(row.id) })), [filteredRows, serviceForecasts]);
  const openOriginalRow = (row: MaintenanceRow) => onOpenRow(rows.find((candidate) => candidate.id === row.id) ?? row);
  const openRows = useMemo(() => forecastRows.filter(isOpen), [forecastRows]);
  const overdue = useMemo(() => openRows.filter(isOverdue).sort(sortByDue), [openRows]);
  const today = useMemo(() => openRows.filter(isDueToday).sort(sortByDue), [openRows]);
  const next7 = useMemo(() => openRows.filter(isDueNext7).sort(sortByDue), [openRows]);
  const noDue = useMemo(() => openRows.filter((row) => !row.due).sort((left, right) => titleFor(left).localeCompare(titleFor(right))), [openRows]);
  const completed = useMemo(() => filteredRows.filter(isComplete).sort((a, b) => completionDate(b).localeCompare(completionDate(a))).slice(0, 5), [filteredRows]);
  const visibleAttention = useMemo(() => {
    if (focus === 'overdue') return overdue;
    if (focus === 'today') return today;
    if (focus === 'next7') return next7;
    if (focus === 'noDue') return noDue;
    if (focus === 'open') return [...overdue, ...today, ...next7, ...noDue];
    return [...overdue, ...today, ...next7, ...noDue];
  }, [focus, noDue, next7, overdue, today]);
  const focusLabel = focus === 'overdue' ? 'Overdue work' : focus === 'today' ? 'Due today' : focus === 'next7' ? 'Due in the next 7 days' : focus === 'noDue' ? 'Open Work Orders - No Due Date' : 'All open work';
  const chooseFocus = (next: Focus) => {
    setFocus(next);
    window.requestAnimationFrame(() => attentionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
  };
  const boats: Boat[] = ['All Boats', 'Calypso', 'Malolo', 'Quicksilver'];
  // Recurring maintenance is grouped per vessel, so the fleet view needs its own vessel pick.
  const vesselBoats = ['Calypso', 'Malolo', 'Quicksilver'] as const;
  type VesselBoat = (typeof vesselBoats)[number];
  const [recurringBoat, setRecurringBoat] = useState<VesselBoat>(
    () => (vesselBoats.find((boat) => boat === selectedBoat) ?? 'Calypso') as VesselBoat,
  );
  const recurring = useRecurringMaintenance(recurringBoat);

  return (
    <div className="space-y-6">
      <section className="rounded-3xl bg-white p-5 shadow-sm ring-1 ring-black/5 md:p-7">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl">
            <p className="text-xs font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / MAINTENANCE CONTROL</p>
            <h2 className="mt-2 text-3xl font-black tracking-tight text-black md:text-4xl">What needs action?</h2>
            <p className="mt-2 max-w-xl text-base leading-7 text-gray-600">A compact view of open work, due dates, and the records that need a captain or manager next.</p><p className="mt-2 text-xs font-bold text-gray-500">{serviceSettings.length} saved service setting{serviceSettings.length === 1 ? '' : 's'} loaded. Forecasts use only configured intervals.</p>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <button type="button" onClick={onNewWorkOrder} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] px-5 text-sm font-black text-[#17212B] shadow-sm transition hover:bg-[#FBF1DC] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#C6A86A]/40"><Plus size={19} />New Work Order</button>
            <button type="button" onClick={onReviewDue} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-orange-500 px-5 text-sm font-black text-white shadow-sm transition hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-orange-200"><AlertTriangle size={19} />Review Due Work</button>
            <button type="button" onClick={() => document.getElementById('vessel-map-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' })} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-gray-300 bg-white px-5 text-sm font-black text-gray-900 shadow-sm transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200"><ShipWheel size={19} />Vessel Map</button>
            <button type="button" onClick={onOpenLibrary} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border border-gray-300 bg-white px-5 text-sm font-black text-gray-900 shadow-sm transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200"><LibraryIcon size={19} />Equipment Library</button>
          </div>
        </div>
      </section>

      <section aria-label="Fleet selector" className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {boats.map((boat) => {
            const active = selectedBoat === boat;
            return <button type="button" key={boat} onClick={() => { onSelectBoat(boat); setFocus(null); }} aria-pressed={active} className={`min-h-14 rounded-xl px-3 text-sm font-black transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 ${active ? 'border border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border border-transparent bg-gray-50 text-[#52606D] hover:bg-gray-100'}`}><span className="flex items-center justify-center gap-2"><ShipWheel size={17} />{boat}</span></button>;
          })}
        </div>
      </section>

      {selectedBoat === 'Calypso' ? <CalypsoVesselMapTiles onOpenLayer={onOpenVesselMap} onViewComponentList={() => onOpenVesselMap()} /> : selectedBoat === 'All Boats' ? <section id="vessel-map-section" className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"><p className="text-xs font-black uppercase tracking-[0.2em] text-gray-500">Fleet space finder</p><h2 className="mt-1 text-xl font-black text-gray-950">Choose a vessel to browse spaces</h2><div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">{(['Calypso', 'Malolo', 'Quicksilver'] as const).map((boat) => <button key={boat} type="button" onClick={() => onSelectBoat(boat)} className="flex min-h-12 items-center justify-between rounded-xl border border-gray-200 px-4 text-sm font-black text-gray-900 hover:bg-gray-50">{boat}<ArrowRight size={17} /></button>)}</div></section> : <section id="vessel-map-section" className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm"><p className="text-xs font-black uppercase tracking-[0.2em] text-gray-500">{selectedBoat} · spaces & equipment</p><h2 className="mt-1 text-xl font-black text-gray-950">Browse by space</h2><p className="mt-1 text-sm leading-6 text-gray-600">This vessel has its own saved space and equipment list. No Calypso drawing is shown here.</p><button type="button" onClick={() => onOpenVesselMap()} className="mt-4 flex min-h-12 items-center gap-2 rounded-xl bg-emerald-700 px-4 text-sm font-black text-white hover:bg-emerald-800">Open {selectedBoat} equipment list <ArrowRight size={17} /></button></section>}

      <ServiceHistorySearch rows={rows} selectedBoat={selectedBoat} onOpenRow={onOpenRow} />

      <ServiceSettingsPanel settings={serviceSettings} onSaved={onSettingsSaved} />

      <section aria-label="Priority summary" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <SummaryButton label="Overdue" value={overdue.length} tone="red" onClick={() => chooseFocus('overdue')} />
        <SummaryButton label="Due Today" value={today.length} tone="orange" onClick={() => chooseFocus('today')} />
        <SummaryButton label="Due in Next 7 Days" value={next7.length} tone="orange" onClick={() => chooseFocus('next7')} />
        <SummaryButton label="Open Work Orders" value={openRows.length} tone="black" onClick={() => chooseFocus('open')} />
      </section>

      <div id="recurring-maintenance-section" className="space-y-3">
        <section aria-label="Recurring maintenance vessel" className="rounded-2xl bg-white p-3 shadow-sm ring-1 ring-black/5">
          <p className="px-1 pb-2 text-xs font-black uppercase tracking-[0.2em] text-gray-500">Recurring maintenance vessel</p>
          <div className="grid grid-cols-3 gap-2">
            {vesselBoats.map((boat) => {
              const active = recurringBoat === boat;
              return <button type="button" key={boat} onClick={() => setRecurringBoat(boat)} aria-pressed={active} className={`min-h-14 rounded-xl px-2 text-sm font-black transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 ${active ? 'border border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border border-transparent bg-gray-50 text-[#52606D] hover:bg-gray-100'}`}><span className="flex items-center justify-center gap-1.5"><ShipWheel size={16} />{boat}</span></button>;
            })}
          </div>
        </section>
        <RecurringMaintenance sections={recurring.sections} loading={recurring.loading} error={recurring.error} boat={recurringBoat} onOpenEquipment={onOpenEquipment} />
      </div>

      <section ref={attentionRef} aria-labelledby="needs-attention" className="scroll-mt-4 rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
        <div className="flex flex-col gap-3 border-b border-gray-100 px-5 py-5 md:flex-row md:items-end md:justify-between md:px-7">
          <div><p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">Priority queue</p><h2 id="needs-attention" className="mt-1 text-2xl font-black text-black">Needs Attention</h2><p className="mt-1 text-sm text-gray-600">Overdue first, then today, then the next seven days.</p></div>
          {focus && <button type="button" onClick={() => setFocus(null)} className="min-h-11 self-start rounded-xl bg-gray-100 px-3 text-sm font-black text-gray-800 hover:bg-gray-200">Show all open work</button>}
        </div>
        <div className="space-y-5 p-4 md:p-6">
          {visibleAttention.length === 0 ? <EmptyAttention /> : focus === null || focus === 'open' ? <>
            <AttentionGroup label="Overdue" tone="red" rows={overdue} allRows={filteredRows} onOpenRow={openOriginalRow} />
            <AttentionGroup label="Due Today" tone="orange" rows={today} allRows={filteredRows} onOpenRow={openOriginalRow} />
            <AttentionGroup label="Due in the Next 7 Days" tone="orange" rows={next7} allRows={filteredRows} onOpenRow={openOriginalRow} />
            <AttentionGroup label="Open Work Orders - No Due Date" tone="gray" rows={noDue} allRows={filteredRows} onOpenRow={openOriginalRow} />
          </> : <AttentionGroup label={focusLabel} tone={focus === 'overdue' ? 'red' : focus === 'noDue' ? 'gray' : 'orange'} rows={visibleAttention} allRows={filteredRows} onOpenRow={openOriginalRow} />}
        </div>
      </section>

      <section aria-labelledby="boat-overview">
        <div className="mb-3 flex items-end justify-between"><div><p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">Fleet view</p><h2 id="boat-overview" className="mt-1 text-2xl font-black text-black">Boat Overview</h2></div><span className="text-sm text-gray-500">Maintenance records only</span></div>
        <div className="grid gap-3 md:grid-cols-3">{(['Calypso', 'Malolo', 'Quicksilver'] as const).map((boat) => { const boatRows = rows.filter((row) => boatMatches(row, boat)).map((row) => ({ ...row, due: serviceForecasts.get(row.id)?.effectiveDueDate || row.due, forecast: serviceForecasts.get(row.id) })); const boatOpen = boatRows.filter(isOpen); return <button type="button" key={boat} onClick={() => onSelectBoat(boat)} className="rounded-2xl bg-white p-5 text-left shadow-sm ring-1 ring-black/5 transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200"><div className="flex items-center justify-between"><h3 className="text-lg font-black text-black">{boat}</h3><ArrowRight size={18} className="text-gray-400" /></div><div className="mt-4 grid grid-cols-3 gap-2 text-center"><Metric label="Overdue" value={boatOpen.filter(isOverdue).length} tone="red" /><Metric label="Upcoming" value={boatOpen.filter((row) => isDueToday(row) || isDueNext7(row)).length} tone="orange" /><Metric label="Open" value={boatOpen.length} tone="black" /></div></button>; })}</div>
      </section>

      <section aria-labelledby="recently-completed" className="rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
        <details>
          <summary className="flex min-h-16 cursor-pointer list-none items-center justify-between gap-3 px-5 py-4 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 md:px-7"><span><span className="block text-xs font-black uppercase tracking-[0.22em] text-gray-500">History</span><span id="recently-completed" className="mt-1 block text-xl font-black text-black">Recently Completed</span></span><span className="flex items-center gap-2 text-sm font-bold text-gray-500"><CheckCircle2 size={18} className="text-green-600" />{countLabel(completed.length, 'record')}<ArrowRight size={17} /></span></summary>
          <div className="border-t border-gray-100 px-5 pb-5 pt-2 md:px-7">{completed.length === 0 ? <p className="py-5 text-sm text-gray-500">No completed records for this boat selection.</p> : <div className="divide-y divide-gray-100">{completed.map((row) => <button type="button" key={row.id} onClick={() => onOpenRow(row)} className="grid w-full gap-2 py-4 text-left transition hover:bg-gray-50 md:grid-cols-[1fr_auto_auto] md:items-center md:gap-4"><span className="min-w-0"><span className="block truncate font-black text-black">{titleFor(row)}</span><span className="mt-1 block text-sm text-gray-600">{row.boat}{row.system ? ` · ${row.system}` : ''}</span></span><span className="text-sm font-bold text-green-700">{statusLabel(row.status)}</span><span className="text-sm text-gray-500">{completedDateLabel(row)}</span></button>)}</div>}<button type="button" onClick={onViewAllCompleted} className="mt-3 flex min-h-12 items-center gap-2 rounded-xl bg-gray-100 px-4 text-sm font-black text-gray-900 hover:bg-gray-200">View All Completed <ArrowRight size={17} /></button></div>
        </details>
      </section>
    </div>
  );
}

function SummaryButton({ label, value, tone, onClick }: { label: string; value: number; tone: 'red' | 'orange' | 'black'; onClick: () => void }) {
  const colors = { red: 'bg-red-50 text-red-800 hover:bg-red-100', orange: 'bg-orange-50 text-orange-800 hover:bg-orange-100', black: 'bg-gray-100 text-black hover:bg-gray-200' };
  return <button type="button" onClick={onClick} className={`min-h-32 rounded-2xl p-4 text-left transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 ${colors[tone]}`}><span className="flex items-center justify-between gap-2"><span className="text-sm font-black uppercase tracking-wide">{label}</span><ArrowRight size={17} /></span><span className="mt-3 block text-4xl font-black tabular-nums">{value}</span><span className="mt-1 block text-xs font-bold opacity-70">Tap to review</span></button>;
}

function AttentionGroup({ label, tone, rows, allRows, onOpenRow }: { label: string; tone: 'red' | 'orange' | 'gray'; rows: DashboardRow[]; allRows: MaintenanceRow[]; onOpenRow: (row: MaintenanceRow) => void }) {
  if (!rows.length) return null;
  const heading = tone === 'red' ? 'text-red-700' : tone === 'orange' ? 'text-orange-700' : 'text-gray-700';
  return <section aria-label={label}><div className="mb-2 flex items-center justify-between"><h3 className={`text-sm font-black uppercase tracking-wide ${heading}`}>{label}</h3><span className="text-xs font-bold tabular-nums text-gray-500">{rows.length}</span></div><div className="space-y-2">{rows.map((row) => <AttentionCard key={row.id} row={row} allRows={allRows} tone={tone} onOpen={() => onOpenRow(row)} />)}</div></section>;
}

function AttentionCard({ row, allRows, tone, onOpen }: { row: DashboardRow; allRows: MaintenanceRow[]; tone: 'red' | 'orange' | 'gray'; onOpen: () => void }) {
  const dateText = row.due ? formatDate(row.due) : row.interval || (row.hours ? `${row.hours} hrs` : '');
  const lastService = latestServiceForItem(row, allRows);
  const toneClass = tone === 'red' ? 'border-l-red-500' : tone === 'orange' ? 'border-l-orange-400' : 'border-l-gray-300';
  const statusTone = statusLabel(row.status) === 'Completed' ? 'bg-green-100 text-green-800' : 'bg-gray-100 text-gray-800';
  return <button type="button" onClick={onOpen} className={`grid w-full gap-3 rounded-2xl border border-gray-200 border-l-4 ${toneClass} bg-white p-4 text-left shadow-sm transition hover:-translate-y-0.5 hover:shadow-md focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200 md:grid-cols-[1fr_auto] md:items-center`}><span className="min-w-0"><span className="flex flex-wrap items-center gap-x-2 gap-y-1"><span className="font-black text-black">{row.boat || 'Fleet'}</span>{row.system && <span className="text-sm text-gray-500">{row.system}</span>}</span><span className="mt-1 block truncate text-lg font-black text-black">{titleFor(row)}</span><span className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">{dateText && <span className="flex items-center gap-1"><CalendarClock size={15} />{dateText}</span>}{row.person && <span className="flex items-center gap-1"><UserRound size={15} />{row.person}</span>}</span><span className="mt-2 block text-xs font-bold text-gray-500">Last serviced: {lastService ? `${formatDate(lastService.date)}${lastService.hours ? ` · ${lastService.hours} hrs` : ''}` : 'No service recorded'}{lastService?.workPerformed ? ` · ${lastService.workPerformed}` : ''}</span>{row.nextService && <span className="mt-1 block text-xs font-bold text-gray-500">Next service: {row.nextService}</span>}{row.forecast && <ForecastSummary forecast={row.forecast} />}</span><span className="flex flex-wrap items-center gap-2 md:justify-end"><span className={`rounded-full px-2.5 py-1 text-xs font-black ${statusTone}`}>{statusLabel(row.status)}</span>{row.priority && <span className="rounded-full bg-gray-100 px-2.5 py-1 text-xs font-black capitalize text-gray-800">{row.priority}</span>}<ArrowRight size={17} className="text-gray-400" /></span></button>;
}

function ForecastSummary({ forecast }: { forecast: ServiceForecast }) {
  if (!forecast.intervalText) return <span className="mt-2 block text-xs font-bold text-gray-500">Service interval: Set service interval.</span>;
  const hours = forecast.latestRange ? `${forecast.latestRange[0]}-${forecast.latestRange[1]} hrs${forecast.latestReadingDate ? ` on ${formatDate(forecast.latestReadingDate)}` : ''}` : forecast.latestHours != null ? `${forecast.latestHours} hrs${forecast.latestReadingDate ? ` on ${formatDate(forecast.latestReadingDate)}` : ''}` : 'Hours unavailable';
  const threshold = forecast.nextServiceHours != null ? `Next service at: ${forecast.nextServiceHours} hrs` : 'Next service at: calendar interval only';
  const remaining = forecast.hoursRemaining != null ? forecast.hoursRemaining <= 0 ? `Due now${forecast.hoursRemaining < 0 ? ` · ${Math.abs(forecast.hoursRemaining)} hrs overdue` : ''}` : `${forecast.hoursRemaining} hrs remaining` : forecast.message;
  const usage = forecast.averageDailyUsage != null ? `Average usage: ${forecast.averageDailyUsage.toFixed(1)} hrs/day` : forecast.message;
  const dueLines = [
    forecast.estimatedDueDate ? `Estimated due: ${formatDate(forecast.estimatedDueDate)}` : '',
    forecast.calendarDueDate ? `Calendar deadline: ${formatDate(forecast.calendarDueDate)}` : '',
    forecast.manualDueDate ? `Scheduled date: ${formatDate(forecast.manualDueDate)}` : '',
  ].filter(Boolean);
  const firstDeadline = forecast.effectiveDueDate ? `First deadline: ${formatDate(forecast.effectiveDueDate)}` : '';
  const daysAway = forecast.effectiveDueDate ? Math.ceil((dueDate(forecast.effectiveDueDate)!.getTime() - dueDate(todayKey())!.getTime()) / 86400000) : null;

  return <span className="mt-2 block space-y-0.5 text-xs font-bold text-gray-500"><span className="block">Last serviced: {forecast.lastService ? `${formatDate(forecast.lastService.date)}${forecast.baselineHours != null ? ` · ${forecast.baselineHours} hrs` : ''}` : 'No service recorded'}{forecast.baselineLabel ? ` · ${forecast.baselineLabel}` : ''}</span><span className="block">Latest hours: {hours}{forecast.stale ? ' · Stale data' : ''}</span><span className="block">Service interval: {forecast.intervalText}</span><span className="block">{threshold} · {remaining}</span><span className="block">{usage}</span>{dueLines.map((line) => <span className="block" key={line}>{line}</span>)}{daysAway != null && <span className="block">{daysAway < 0 ? `${Math.abs(daysAway)} days overdue` : daysAway === 0 ? 'Due today' : `About ${daysAway} days away`}</span>}{firstDeadline && <span className="block font-black text-orange-700">{firstDeadline}</span>}</span>;
}

function EmptyAttention() {
  return <div className="rounded-2xl bg-green-50 p-8 text-center"><CheckCircle2 className="mx-auto text-green-600" size={28} /><p className="mt-3 font-black text-green-900">No open work in this view</p><p className="mt-1 text-sm text-green-800">New records with real maintenance details will appear here.</p></div>;
}

function Metric({ label, value, tone }: { label: string; value: number; tone: 'red' | 'orange' | 'black' }) {
  const colors = { red: 'text-red-700', orange: 'text-orange-700', black: 'text-black' };
  return <div><p className={`text-2xl font-black tabular-nums ${colors[tone]}`}>{value}</p><p className="mt-1 text-[11px] font-bold uppercase tracking-wide text-gray-500">{label}</p></div>;
}
