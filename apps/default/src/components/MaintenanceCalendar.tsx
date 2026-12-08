import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, CalendarDays, ChevronLeft, ChevronRight, Filter, Info, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useIsMobile } from '@/hooks/use-mobile';
import { ENGINE_BOATS, loadEngineReadings, snapshotFor } from '@/lib/engineData';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { MaintenanceCalendarEventDetail } from '@/components/MaintenanceCalendarEventDetail';
import { MaintenanceCalendarEventForm } from '@/components/MaintenanceCalendarEventForm';
import {
  BOATS,
  BOAT_COLORS,
  CATEGORIES,
  EMPTY_FILTERS,
  PRIORITIES,
  addDays,
  buildCalendarItems,
  endOfMonth,
  itemMatchesFilters,
  loadCalendarEvents,
  loadWorkOrderById,
  loadWorkOrders,
  startOfDay,
  startOfMonth,
  startOfWeek,
  toISODate,
  type CalendarEventRow,
  type CalendarFilters,
  type CalendarItem,
  type ComputedStatus,
} from '@/lib/maintenanceCalendar';

type ViewMode = 'today' | 'agenda' | 'week' | 'month' | 'upcoming';
const VIEWS: { id: ViewMode; label: string }[] = [
  { id: 'today', label: 'Today' },
  { id: 'agenda', label: 'Agenda' },
  { id: 'week', label: 'Week' },
  { id: 'month', label: 'Month' },
  { id: 'upcoming', label: 'Upcoming' },
];
const STATUS_ORDER: ComputedStatus[] = ['overdue', 'due-soon', 'scheduled', 'completed', 'cancelled'];
const STATUS_DOT: Record<ComputedStatus, string> = { overdue: '#ef4444', 'due-soon': '#f97316', scheduled: '#0ea5e9', completed: '#22c55e', cancelled: '#94a3b8' };
const STATUS_LABEL: Record<ComputedStatus, string> = { overdue: 'Overdue', 'due-soon': 'Due Soon', scheduled: 'Scheduled', completed: 'Completed', cancelled: 'Cancelled' };
const STATUS_CLASS: Record<ComputedStatus, string> = {
  overdue: 'border-red-300 bg-red-50 text-red-900',
  'due-soon': 'border-orange-300 bg-orange-50 text-orange-900',
  scheduled: 'border-sky-300 bg-sky-50 text-sky-900',
  completed: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  cancelled: 'border-gray-300 bg-gray-100 text-gray-700',
};
const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const displayDay = (iso: string) => new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric' }).format(new Date(`${iso}T12:00:00`));
const displayDayFull = (iso: string) => new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso}T12:00:00`));
const displayMonth = (date: Date) => new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' }).format(date);

export function MaintenanceCalendar({ onBack, initialView, initialItem }: { onBack: () => void; initialView?: ViewMode; initialItem?: CalendarItem }) {
  const isMobile = useIsMobile();
  const [viewInitialized, setViewInitialized] = useState(Boolean(initialView));
  const [view, setView] = useState<ViewMode>(initialView ?? 'agenda');
  const [events, setEvents] = useState<CalendarEventRow[]>([]);
  const [workOrders, setWorkOrders] = useState<MaintenanceRow[]>([]);
  const [engineHours, setEngineHours] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [anchorDate, setAnchorDate] = useState<Date>(() => startOfDay(new Date()));
  const [daySheetDate, setDaySheetDate] = useState<string | null>(null);
  const [filters, setFilters] = useState<CalendarFilters>(EMPTY_FILTERS);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [legendOpen, setLegendOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [editingEvent, setEditingEvent] = useState<CalendarEventRow | undefined>(undefined);
  const [formDate, setFormDate] = useState('');
  const [detailItem, setDetailItem] = useState<CalendarItem | null>(initialItem && initialItem.source === 'event' ? initialItem : null);
  const [workOrderRow, setWorkOrderRow] = useState<MaintenanceRow | null>(null);

  const load = useCallback(async () => {
    setError('');
    try {
      const [eventRows, workOrderRows] = await Promise.all([loadCalendarEvents(), loadWorkOrders()]);
      setEvents(eventRows);
      setWorkOrders(workOrderRows);
    } catch {
      setError('The maintenance calendar could not be loaded. Check your connection, then try again.');
    }
  }, []);

  useEffect(() => {
    void (async () => {
      setLoading(true);
      await load();
      setLoading(false);
    })();
  }, [load]);

  useEffect(() => {
    if (viewInitialized) return;
    setView(isMobile ? 'agenda' : 'month');
    setViewInitialized(true);
  }, [isMobile, viewInitialized]);

  useEffect(() => {
    const onUpdate = () => void load();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onUpdate);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onUpdate);
  }, [load]);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const readings = await loadEngineReadings();
        const map = new Map<string, number>();
        for (const boat of ENGINE_BOATS) {
          const port = snapshotFor(readings, boat, 'port').latestByMetric.hours;
          const starboard = snapshotFor(readings, boat, 'starboard').latestByMetric.hours;
          const values = [port?.hours, starboard?.hours].map((value) => Number(value)).filter((value) => Number.isFinite(value));
          if (values.length > 0) map.set(boat.toLowerCase(), Math.max(...values));
        }
        if (active) setEngineHours(map);
      } catch {
        /* Engine-hours recurrence falls back to date-based status when readings are unavailable. */
      }
    })();
    return () => { active = false; };
  }, []);

  const refresh = async () => { setRefreshing(true); await load(); setRefreshing(false); };
  const todayISO = toISODate(new Date());

  const range = useMemo(() => {
    if (view === 'today') return { start: anchorDate, end: anchorDate };
    if (view === 'week') { const start = startOfWeek(anchorDate); return { start, end: addDays(start, 6) }; }
    if (view === 'month') { const start = startOfWeek(startOfMonth(anchorDate)); return { start, end: addDays(start, 41) }; }
    if (view === 'agenda') return { start: anchorDate, end: addDays(anchorDate, 30) };
    return { start: startOfDay(new Date()), end: addDays(new Date(), 180) };
  }, [view, anchorDate]);

  const rangeItems = useMemo(() => buildCalendarItems(events, workOrders, range.start, range.end, todayISO, engineHours), [events, workOrders, range, todayISO, engineHours]);

  const backlogItems = useMemo(() => {
    const showsBacklog = view === 'agenda' || view === 'upcoming';
    if (!showsBacklog) return [];
    const start = addDays(new Date(), -730);
    const end = addDays(startOfDay(new Date()), -1);
    if (end < start) return [];
    return buildCalendarItems(events, workOrders, start, end, todayISO, engineHours).filter((item) => item.computedStatus === 'overdue');
  }, [view, events, workOrders, todayISO, engineHours]);

  const combinedItems = useMemo(() => {
    const seen = new Set<string>();
    const merged: CalendarItem[] = [];
    for (const item of [...backlogItems, ...rangeItems]) {
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      merged.push(item);
    }
    return merged.sort((a, b) => a.dateISO.localeCompare(b.dateISO) || (a.startTime || '').localeCompare(b.startTime || ''));
  }, [backlogItems, rangeItems]);

  const filteredItems = useMemo(() => combinedItems.filter((item) => itemMatchesFilters(item, filters)), [combinedItems, filters]);

  const itemsByDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of filteredItems) {
      const list = map.get(item.dateISO) ?? [];
      list.push(item);
      map.set(item.dateISO, list);
    }
    return map;
  }, [filteredItems]);

  const employees = useMemo(() => {
    const names = new Set<string>();
    for (const event of events) if (event.employee.trim()) names.add(event.employee.trim());
    for (const row of workOrders) if (row.person.trim()) names.add(row.person.trim());
    return Array.from(names).sort();
  }, [events, workOrders]);

  const activeFilterCount = [filters.category !== 'all', filters.priority !== 'all', filters.employee !== 'all', filters.status !== 'all', Boolean(filters.dateFrom), Boolean(filters.dateTo)].filter(Boolean).length;

  const goPrev = () => {
    if (view === 'month') { setAnchorDate((current) => new Date(current.getFullYear(), current.getMonth() - 1, 1)); return; }
    if (view === 'upcoming') return;
    const step = view === 'today' ? 1 : view === 'week' ? 7 : 14;
    setAnchorDate((current) => addDays(current, -step));
  };
  const goNext = () => {
    if (view === 'month') { setAnchorDate((current) => new Date(current.getFullYear(), current.getMonth() + 1, 1)); return; }
    if (view === 'upcoming') return;
    const step = view === 'today' ? 1 : view === 'week' ? 7 : 14;
    setAnchorDate((current) => addDays(current, step));
  };
  const goToday = () => setAnchorDate(startOfDay(new Date()));

  const rangeLabel = useMemo(() => {
    if (view === 'today') return displayDayFull(toISODate(anchorDate));
    if (view === 'week') return `${displayDay(toISODate(range.start))} - ${displayDay(toISODate(range.end))}`;
    if (view === 'month') return displayMonth(anchorDate);
    if (view === 'agenda') return `From ${displayDay(toISODate(anchorDate))}`;
    return 'All upcoming maintenance';
  }, [view, anchorDate, range]);

  const openItem = (item: CalendarItem) => {
    if (item.source === 'workorder' && item.workOrder) { setWorkOrderRow(item.workOrder); return; }
    setDetailItem(item);
  };
  const openDate = (dateISO: string) => setDaySheetDate((current) => (current === dateISO ? null : dateISO));
  const addEventOn = (dateISO: string) => { setEditingEvent(undefined); setFormDate(dateISO); setDaySheetDate(null); setShowForm(true); };
  const openNewEvent = () => { setEditingEvent(undefined); setFormDate(toISODate(view === 'today' ? anchorDate : new Date())); setShowForm(true); };
  const openEdit = (event: CalendarEventRow) => { setEditingEvent(event); setFormDate(event.date.slice(0, 10)); setDetailItem(null); setShowForm(true); };
  const viewWorkOrder = async (workOrderId: string) => {
    const known = workOrders.find((row) => row.id === workOrderId);
    const row = known ?? (await loadWorkOrderById(workOrderId).catch(() => null));
    if (row) { setWorkOrderRow(row); setDetailItem(null); }
  };
  const closeForm = () => setShowForm(false);
  const savedForm = () => { setShowForm(false); void load(); };

  const daySheetItems = daySheetDate ? (itemsByDate.get(daySheetDate) ?? []) : [];

  if (workOrderRow) return <MaintenanceRecordDetail row={workOrderRow} onBack={() => { setWorkOrderRow(null); void load(); }} onSaved={() => void load()} />;
  if (detailItem) return <MaintenanceCalendarEventDetail item={detailItem} onBack={() => setDetailItem(null)} onSaved={() => { void load(); setDetailItem(null); }} onEdit={() => detailItem.event && openEdit(detailItem.event)} onViewWorkOrder={(id) => void viewWorkOrder(id)} />;

  return (
    <div className="fleet-paper fixed inset-0 z-[9980] overflow-hidden bg-[#F7F8FA] text-gray-900">
      <div className="mx-auto flex h-full max-w-[1200px] flex-col">
        <header className="shrink-0 border-b border-gray-200 bg-white px-4 pb-3 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex min-h-12 items-center gap-3">
            <button onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><ArrowLeft size={20} aria-hidden="true" />Back</button>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p>
              <h1 className="truncate text-xl font-black text-black">Maintenance Calendar</h1>
            </div>
            <button onClick={() => void refresh()} aria-label="Refresh calendar" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-gray-300 bg-white text-gray-900"><RefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /></button>
            <button onClick={openNewEvent} aria-label="New calendar event" className="flex min-h-11 items-center gap-1.5 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-3 text-sm font-extrabold text-[#17212B]"><Plus size={18} />New</button>
          </div>

          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {VIEWS.map((item) => {
              const active = view === item.id;
              return (
                <button key={item.id} onClick={() => setView(item.id)} className={`min-h-10 shrink-0 rounded-lg px-3.5 text-sm font-extrabold ${active ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border border-gray-300 bg-white text-gray-700'}`}>
                  {item.label}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
            {(['all', ...BOATS] as const).map((boat) => {
              const active = filters.boat.toLowerCase() === boat.toLowerCase();
              const dot = boat === 'all' ? '#111827' : BOAT_COLORS[boat];
              return (
                <button key={boat} onClick={() => setFilters((current) => ({ ...current, boat }))} className={`flex min-h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-xs font-bold ${active ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-gray-700'}`}>
                  <span className="h-2 w-2 rounded-full" style={{ background: active ? '#fff' : dot }} />
                  {boat === 'all' ? 'All Boats' : boat}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <button onClick={goPrev} disabled={view === 'upcoming'} aria-label="Previous" className="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 disabled:opacity-40"><ChevronLeft size={18} /></button>
              <button onClick={goToday} className="min-h-10 rounded-lg border border-gray-300 bg-white px-3 text-xs font-extrabold text-gray-700">TODAY</button>
              <button onClick={goNext} disabled={view === 'upcoming'} aria-label="Next" className="flex min-h-10 min-w-10 items-center justify-center rounded-lg border border-gray-300 bg-white text-gray-700 disabled:opacity-40"><ChevronRight size={18} /></button>
            </div>
            <p className="min-w-0 flex-1 truncate text-right text-xs font-bold text-gray-600">{rangeLabel}</p>
            <div className="flex items-center gap-1.5">
              <button onClick={() => setSearchOpen((v) => !v)} aria-label="Search events" className={`flex min-h-10 min-w-10 items-center justify-center rounded-lg border text-gray-700 ${searchOpen ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white'}`}><Search size={16} /></button>
              <button onClick={() => setFiltersOpen((v) => !v)} aria-label="Filter events" className={`relative flex min-h-10 min-w-10 items-center justify-center rounded-lg border text-gray-700 ${filtersOpen ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white'}`}>
                <Filter size={16} />
                {activeFilterCount > 0 && <span className="absolute -right-1 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-red-600 text-[9px] font-bold text-white">{activeFilterCount}</span>}
              </button>
              <button onClick={() => setLegendOpen((v) => !v)} aria-label="Legend" className={`flex min-h-10 min-w-10 items-center justify-center rounded-lg border text-gray-700 ${legendOpen ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white'}`}><Info size={16} /></button>
            </div>
          </div>

          {searchOpen && (
            <label className="relative mt-3 block">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input autoFocus value={filters.query} onChange={(event) => setFilters((current) => ({ ...current, query: event.target.value }))} placeholder="Search maintenance, boat, employee, location..." className="min-h-11 w-full rounded-xl border border-gray-300 bg-white pl-9 pr-3 text-sm text-gray-900 outline-none focus:border-gray-900" />
            </label>
          )}

          {legendOpen && (
            <div className="mt-3 rounded-xl border border-gray-200 bg-[#F7F8FA] p-3">
              <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Boats</p>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {[...BOATS, 'Fleet'].map((boat) => <span key={boat} className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><span className="h-2.5 w-2.5 rounded-full" style={{ background: BOAT_COLORS[boat] }} />{boat}</span>)}
              </div>
              <p className="mt-3 text-[10px] font-bold uppercase tracking-wide text-gray-500">Status</p>
              <div className="mt-1.5 flex flex-wrap gap-x-4 gap-y-1">
                {STATUS_ORDER.map((status) => <span key={status} className="flex items-center gap-1.5 text-xs font-semibold text-gray-700"><span className="h-2.5 w-2.5 rounded-full" style={{ background: STATUS_DOT[status] }} />{STATUS_LABEL[status]}</span>)}
              </div>
            </div>
          )}

          {filtersOpen && (
            <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl border border-gray-200 bg-[#F7F8FA] p-3 sm:grid-cols-3">
              <FilterSelect label="Category" value={filters.category} options={['all', ...CATEGORIES]} labelFor={(v) => (v === 'all' ? 'All Categories' : v)} onChange={(value) => setFilters((current) => ({ ...current, category: value }))} />
              <FilterSelect label="Priority" value={filters.priority} options={['all', ...PRIORITIES]} labelFor={(v) => (v === 'all' ? 'All Priorities' : v)} onChange={(value) => setFilters((current) => ({ ...current, priority: value }))} />
              <FilterSelect label="Employee" value={filters.employee} options={['all', ...employees]} labelFor={(v) => (v === 'all' ? 'All Employees' : v)} onChange={(value) => setFilters((current) => ({ ...current, employee: value }))} />
              <FilterSelect label="Status" value={filters.status} options={['all', ...STATUS_ORDER]} labelFor={(v) => (v === 'all' ? 'All Statuses' : STATUS_LABEL[v as ComputedStatus])} onChange={(value) => setFilters((current) => ({ ...current, status: value }))} />
              <label className="block"><span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">From</span><input type="date" value={filters.dateFrom} onChange={(event) => setFilters((current) => ({ ...current, dateFrom: event.target.value }))} className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-900" /></label>
              <label className="block"><span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">To</span><input type="date" value={filters.dateTo} onChange={(event) => setFilters((current) => ({ ...current, dateTo: event.target.value }))} className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs text-gray-900" /></label>
              <button onClick={() => setFilters({ ...EMPTY_FILTERS, boat: filters.boat, query: filters.query })} className="col-span-2 min-h-9 rounded-lg border border-gray-300 bg-white text-xs font-bold text-gray-700 sm:col-span-3">Clear filters</button>
            </div>
          )}
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10">
          {loading ? (
            <div className="space-y-3"><div className="h-20 animate-pulse rounded-xl bg-gray-200" /><div className="h-20 animate-pulse rounded-xl bg-gray-200" /><div className="h-20 animate-pulse rounded-xl bg-gray-200" /></div>
          ) : error ? (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-8 text-center">
              <AlertTriangle className="mx-auto text-red-600" />
              <p className="mt-3 font-extrabold text-gray-900">Maintenance calendar is unavailable</p>
              <p className="mt-2 text-sm text-gray-700">{error}</p>
              <button onClick={() => void load()} className="mt-5 min-h-12 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 font-bold text-[#17212B]">Try again</button>
            </div>
          ) : view === 'month' ? (
            <MonthGrid anchor={anchorDate} range={range} itemsByDate={itemsByDate} todayISO={todayISO} selected={daySheetDate} onSelect={openDate} />
          ) : view === 'week' ? (
            <WeekList range={range} itemsByDate={itemsByDate} todayISO={todayISO} onOpen={openItem} />
          ) : (
            <AgendaList items={filteredItems} todayISO={todayISO} onOpen={openItem} emptyLabel={view === 'today' ? 'No maintenance scheduled today.' : view === 'upcoming' ? 'No upcoming maintenance.' : 'No maintenance in this window.'} />
          )}
        </main>
      </div>

      {daySheetDate && <DaySheet dateISO={daySheetDate} items={daySheetItems} onClose={() => setDaySheetDate(null)} onOpenItem={openItem} onAddEvent={addEventOn} />}
      {showForm && <MaintenanceCalendarEventForm defaultBoat={filters.boat !== 'all' ? filters.boat : 'Calypso'} defaultDate={formDate || todayISO} workOrders={workOrders} initial={editingEvent} onClose={closeForm} onSaved={savedForm} />}
    </div>
  );
}

function FilterSelect({ label, value, options, labelFor, onChange }: { label: string; value: string; options: string[]; labelFor: (value: string) => string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</span>
      <select value={value} onChange={(event) => onChange(event.target.value)} className="min-h-10 w-full rounded-lg border border-gray-300 bg-white px-2 text-xs font-bold text-gray-900">
        {options.map((option) => <option key={option} value={option}>{labelFor(option)}</option>)}
      </select>
    </label>
  );
}

function EventCard({ item, onOpen }: { item: CalendarItem; onOpen: () => void }) {
  const boatColor = BOAT_COLORS[item.boat] || '#64748b';
  const timeLabel = item.allDay ? 'All day' : item.startTime || '';
  const hasWorkOrder = Boolean(item.workOrderId);
  return (
    <button type="button" onClick={onOpen} className="flex min-h-16 w-full items-start gap-3 rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm active:bg-gray-50">
      <span className="mt-1.5 h-3 w-3 shrink-0 rounded-full" style={{ background: boatColor }} />
      <div className="min-w-0 flex-1">
        <div className="flex items-start justify-between gap-2">
          <p className="min-w-0 flex-1 truncate text-sm font-black text-black">{item.title || 'Maintenance'}</p>
          <span className={`shrink-0 rounded-md border px-2 py-0.5 text-[10px] font-bold ${STATUS_CLASS[item.computedStatus]}`}>{STATUS_LABEL[item.computedStatus]}</span>
        </div>
        <p className="mt-1 truncate text-xs text-gray-600">{item.boat || 'Fleet'}{item.category ? ` · ${item.category}` : ''}{timeLabel ? ` · ${timeLabel}` : ''}</p>
        {item.employee && <p className="mt-0.5 truncate text-xs text-gray-500">{item.employee}</p>}
        {hasWorkOrder && <p className="mt-1 text-[10px] font-bold uppercase tracking-wide text-sky-700">Linked work order</p>}
      </div>
    </button>
  );
}

function AgendaList({ items, todayISO, onOpen, emptyLabel }: { items: CalendarItem[]; todayISO: string; onOpen: (item: CalendarItem) => void; emptyLabel: string }) {
  const groups = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    for (const item of items) { const list = map.get(item.dateISO) ?? []; list.push(item); map.set(item.dateISO, list); }
    return Array.from(map.entries()).sort((a, b) => a[0].localeCompare(b[0]));
  }, [items]);
  const hasGroups = groups.length > 0;
  if (!hasGroups) return <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center"><CalendarDays className="mx-auto text-gray-400" /><p className="mt-3 font-extrabold text-black">{emptyLabel}</p></div>;
  return (
    <div className="space-y-5">
      {groups.map(([dateISO, dayItems]) => {
        const isToday = dateISO === todayISO;
        return (
          <div key={dateISO}>
            <p className={`mb-2 text-xs font-black uppercase tracking-wide ${isToday ? 'text-sky-700' : 'text-gray-500'}`}>{displayDayFull(dateISO)}{isToday ? ' · Today' : ''}</p>
            <div className="space-y-2">{dayItems.map((item) => <EventCard key={item.key} item={item} onOpen={() => onOpen(item)} />)}</div>
          </div>
        );
      })}
    </div>
  );
}

function WeekList({ range, itemsByDate, todayISO, onOpen }: { range: { start: Date; end: Date }; itemsByDate: Map<string, CalendarItem[]>; todayISO: string; onOpen: (item: CalendarItem) => void }) {
  const days = useMemo(() => Array.from({ length: 7 }, (_, index) => toISODate(addDays(range.start, index))), [range]);
  return (
    <div className="space-y-4">
      {days.map((dateISO) => {
        const dayItems = itemsByDate.get(dateISO) ?? [];
        const isToday = dateISO === todayISO;
        const hasItems = dayItems.length > 0;
        return (
          <div key={dateISO} className={`rounded-2xl border p-3 ${isToday ? 'border-sky-300 bg-sky-50/40' : 'border-gray-200 bg-white'}`}>
            <p className={`text-xs font-black uppercase tracking-wide ${isToday ? 'text-sky-700' : 'text-gray-600'}`}>{displayDayFull(dateISO)}{isToday ? ' · Today' : ''}</p>
            {hasItems ? <div className="mt-2 space-y-2">{dayItems.map((item) => <EventCard key={item.key} item={item} onOpen={() => onOpen(item)} />)}</div> : <p className="mt-2 text-xs text-gray-400">No maintenance scheduled.</p>}
          </div>
        );
      })}
    </div>
  );
}

function MonthGrid({ anchor, range, itemsByDate, todayISO, selected, onSelect }: { anchor: Date; range: { start: Date; end: Date }; itemsByDate: Map<string, CalendarItem[]>; todayISO: string; selected: string | null; onSelect: (dateISO: string, items: CalendarItem[]) => void }) {
  const cells = useMemo(() => Array.from({ length: 42 }, (_, index) => addDays(range.start, index)), [range]);
  const monthEnd = endOfMonth(anchor);
  return (
    <div className="rounded-2xl border border-gray-200 bg-white p-2 shadow-sm sm:p-3">
      <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black uppercase tracking-wide text-gray-500">
        {WEEKDAY_LABELS.map((label) => <div key={label} className="py-1.5">{label}</div>)}
      </div>
      <div className="grid grid-cols-7 gap-1">
        {cells.map((date) => {
          const dateISO = toISODate(date);
          const inMonth = date >= startOfMonth(anchor) && date <= monthEnd;
          const isToday = dateISO === todayISO;
          const isSelected = dateISO === selected;
          const dayItems = itemsByDate.get(dateISO) ?? [];
          const dots = Array.from(new Set(dayItems.map((item) => item.computedStatus))).slice(0, 3);
          const extra = dayItems.length > 3 ? dayItems.length - 3 : 0;
          return (
            <button
              key={dateISO}
              onClick={() => onSelect(dateISO, dayItems)}
              className={`flex min-h-16 flex-col items-center gap-1 rounded-lg border p-1.5 text-xs sm:min-h-20 ${isSelected ? 'border-gray-900 bg-gray-100' : isToday ? 'border-sky-300 bg-sky-50' : 'border-gray-100 bg-white'} ${inMonth ? '' : 'opacity-40'}`}
            >
              <span className={`font-bold ${isToday ? 'text-sky-700' : 'text-gray-800'}`}>{date.getDate()}</span>
              <span className="flex gap-0.5">
                {dots.map((status) => <span key={status} className="h-1.5 w-1.5 rounded-full" style={{ background: STATUS_DOT[status] }} />)}
                {extra > 0 && <span className="text-[9px] font-bold text-gray-500">+{extra}</span>}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function DaySheet({ dateISO, items, onClose, onOpenItem, onAddEvent }: { dateISO: string; items: CalendarItem[]; onClose: () => void; onOpenItem: (item: CalendarItem) => void; onAddEvent: (dateISO: string) => void }) {
  const hasItems = items.length > 0;
  return (
    <div className="fleet-paper fixed inset-0 z-[9996] flex items-end bg-black/40" onClick={onClose}>
      <div onClick={(event) => event.stopPropagation()} className="max-h-[75vh] w-full overflow-y-auto rounded-t-3xl bg-white p-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
        <div className="mx-auto mb-3 h-1.5 w-12 rounded-full bg-gray-300" />
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-black text-black">{displayDayFull(dateISO)}</h3>
          <button onClick={onClose} aria-label="Close day details" className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><X size={20} aria-hidden="true" /></button>
        </div>
        {hasItems ? <div className="mt-3 space-y-2">{items.map((item) => <EventCard key={item.key} item={item} onOpen={() => onOpenItem(item)} />)}</div> : <p className="mt-4 text-sm text-gray-500">No maintenance scheduled.</p>}
        <button onClick={() => onAddEvent(dateISO)} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-900 text-sm font-black text-gray-900"><Plus size={16} />Add event on this date</button>
      </div>
    </div>
  );
}
