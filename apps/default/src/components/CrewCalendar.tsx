import { useState, useMemo } from 'react';
import {
  useCalendarStore, filterShifts, formatDate, isToday, getWeekDates, getMonthDates,
  type Shift, type CalendarView,
} from '@/stores/calendarStore';
import {
  ShiftCard, ShiftDetail, FilterDrawer, AlertsPanel, ManagerActions, EmptyState, sortShifts, VESSEL_CLR,
} from './CalendarParts';

const A = '#00A8C6';

export function CrewCalendar({ onBack }: { onBack: () => void }) {
  const store = useCalendarStore();
  const { shifts, view, selectedDate, filters, isSyncing, lastSyncTime, alerts } = store;

  const [detailShift, setDetailShift] = useState<Shift | null>(null);
  const [showFilters, setShowFilters] = useState(false);
  const [showAlerts, setShowAlerts] = useState(false);
  const [showMgr, setShowMgr] = useState(false);

  const unreadCount = alerts.filter(a => !a.read).length;
  const filtered = useMemo(() => filterShifts(shifts, filters), [shifts, filters]);
  const hasActiveFilters = Object.values(filters).some(Boolean);

  const dayShifts = useMemo(() => filtered.filter(s => s.date === selectedDate), [filtered, selectedDate]);
  const weekDates = useMemo(() => getWeekDates(selectedDate), [selectedDate]);
  const monthDates = useMemo(() => getMonthDates(selectedDate), [selectedDate]);

  const navDate = (dir: number) => {
    const d = new Date(selectedDate + 'T12:00:00');
    if (view === 'day') d.setDate(d.getDate() + dir);
    else if (view === 'week') d.setDate(d.getDate() + dir * 7);
    else d.setMonth(d.getMonth() + dir);
    store.setSelectedDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`);
  };
  const goToday = () => { const d = new Date(); store.setSelectedDate(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`); };

  const viewTabs: { id: CalendarView; label: string }[] = [
    { id: 'day', label: 'Day' }, { id: 'week', label: 'Week' },
    { id: 'month', label: 'Month' }, { id: 'crew', label: 'Crew' }, { id: 'vessel', label: 'Vessel' },
  ];

  const crewGroups = useMemo(() => {
    const m = new Map<string, Shift[]>();
    filtered.forEach(s => { const k = s.employeeName || 'Open Shifts'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(s); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const vesselGroups = useMemo(() => {
    const m = new Map<string, Shift[]>();
    filtered.forEach(s => { const k = s.vessel || 'Unassigned'; if (!m.has(k)) m.set(k, []); m.get(k)!.push(s); });
    return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  const dateLabel = useMemo(() => {
    const d = new Date(selectedDate + 'T12:00:00');
    if (view === 'day') return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' });
    if (view === 'week') {
      const s = new Date(weekDates[0] + 'T12:00:00');
      const e = new Date(weekDates[6] + 'T12:00:00');
      return `${s.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} – ${e.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}`;
    }
    return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
  }, [selectedDate, view, weekDates]);

  return (
    <div className="fixed inset-0 z-[9950] flex flex-col bg-[#091527]" style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}>
      {/* HEADER */}
      <header className="shrink-0 border-b border-slate-700/30" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="flex items-center justify-between px-4 py-2">
          <div className="flex items-center gap-2">
            <button onClick={onBack} aria-label="Back" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl bg-white/5 px-3 text-white/70 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M19 12H5M12 5l-7 7 7 7"/></svg>
              <span className="text-[13px] font-bold">Back</span>
            </button>
            <div>
              <h1 className="text-[15px] font-bold text-white leading-tight">Crew Calendar</h1>
              <p className="text-[9px] uppercase tracking-widest" style={{ color: A + '80' }}>Homebase Sync</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button onClick={() => store.runSync({ force: true })} disabled={isSyncing} className="flex h-9 items-center gap-1.5 rounded-xl border px-3 text-[10px] font-bold uppercase tracking-wider transition-all active:scale-95" style={{ borderColor: isSyncing ? '#f59e0b40' : A + '40', color: isSyncing ? '#f59e0b' : A, background: isSyncing ? '#f59e0b10' : A + '10' }}>
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className={isSyncing ? 'animate-spin' : ''}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16"/><path d="M16 16h5v5"/></svg>
              {isSyncing ? 'Syncing…' : 'Sync'}
            </button>
            <button onClick={() => setShowAlerts(true)} className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-white/60 hover:bg-white/10 hover:text-white transition-colors">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>
              {unreadCount > 0 && <span className="absolute -right-0.5 -top-0.5 flex h-4 w-4 items-center justify-center rounded-full bg-red-500 text-[8px] font-bold text-white">{unreadCount}</span>}
            </button>
            <button onClick={() => setShowMgr(true)} className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/5 text-white/60 hover:bg-white/10 hover:text-white transition-colors">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><line x1="3" y1="6" x2="21" y2="6"/><line x1="3" y1="12" x2="21" y2="12"/><line x1="3" y1="18" x2="21" y2="18"/></svg>
            </button>
          </div>
        </div>
        {/* Sync status */}
        <div className="flex items-center justify-between px-4 py-1.5 bg-slate-800/30">
          <div className="flex items-center gap-1.5">
            <div className="h-1.5 w-1.5 rounded-full" style={{ background: isSyncing ? '#f59e0b' : '#22c55e', boxShadow: `0 0 4px ${isSyncing ? '#f59e0b' : '#22c55e'}` }} />
            <span className="text-[9px] text-slate-500">{isSyncing ? 'Syncing with Homebase…' : `Last sync: ${lastSyncTime ? new Date(lastSyncTime).toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', hour: 'numeric', minute: '2-digit' }) : 'Never'}`}</span>
          </div>
          <span className="text-[9px] text-slate-600">{filtered.length} shifts</span>
        </div>
        {/* View tabs + filter */}
        <div className="flex gap-1 px-3 py-2 overflow-x-auto scrollbar-none">
          {viewTabs.map(t => (
            <button key={t.id} onClick={() => store.setView(t.id)} className="shrink-0 rounded-lg px-3 py-1.5 text-[11px] font-bold transition-all" style={view === t.id ? { background: A + '20', color: A, border: `1px solid ${A}40` } : { color: '#64748b', border: '1px solid transparent' }}>{t.label}</button>
          ))}
          <button onClick={() => setShowFilters(true)} className="shrink-0 ml-auto rounded-lg px-3 py-1.5 text-[11px] font-bold transition-all flex items-center gap-1" style={hasActiveFilters ? { background: '#f59e0b20', color: '#fbbf24', border: '1px solid #f59e0b40' } : { color: '#64748b', border: '1px solid #334155' }}>
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>
            {hasActiveFilters ? 'Filtered' : 'Filter'}
          </button>
        </div>
        {/* Date nav */}
        {(view === 'day' || view === 'week' || view === 'month') && (
          <div className="flex items-center justify-between px-4 py-2 border-t border-slate-800/50">
            <button onClick={() => navDate(-1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/50 hover:bg-white/10 hover:text-white transition-colors">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M15 18l-6-6 6-6"/></svg>
            </button>
            <div className="text-center">
              <p className="text-[13px] font-bold text-white">{dateLabel}</p>
              {isToday(selectedDate) && <span className="text-[9px] font-bold uppercase tracking-widest" style={{ color: A }}>Today</span>}
            </div>
            <div className="flex items-center gap-1.5">
              {!isToday(selectedDate) && <button onClick={goToday} className="rounded-lg px-2.5 py-1 text-[10px] font-bold" style={{ color: A, border: `1px solid ${A}40` }}>Today</button>}
              <button onClick={() => navDate(1)} className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/50 hover:bg-white/10 hover:text-white transition-colors">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18l6-6-6-6"/></svg>
              </button>
            </div>
          </div>
        )}
      </header>

      {/* CONTENT */}
      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-3 pb-28">
        {view === 'day' && (<>{sortShifts(dayShifts).length === 0 && <EmptyState message="No shifts scheduled for this date" />}{sortShifts(dayShifts).map(s => <ShiftCard key={s.id} shift={s} onTap={setDetailShift} />)}</>)}

        {view === 'week' && weekDates.map(d => {
          const ds = sortShifts(filtered.filter(s => s.date === d));
          if (ds.length === 0) return null;
          return (<div key={d}><div className="flex items-center gap-2 mb-2"><span className={`text-[12px] font-bold ${isToday(d) ? '' : 'text-slate-400'}`} style={isToday(d) ? { color: A } : {}}>{formatDate(d)}</span>{isToday(d) && <span className="rounded-full px-2 py-0.5 text-[8px] font-bold uppercase tracking-wider text-black" style={{ background: A }}>Today</span>}<span className="text-[10px] text-slate-600">{ds.length} shift{ds.length > 1 ? 's' : ''}</span></div><div className="space-y-2 mb-4">{ds.map(s => <ShiftCard key={s.id} shift={s} onTap={setDetailShift} />)}</div></div>);
        })}

        {view === 'month' && (
          <div className="grid grid-cols-7 gap-1">
            {['S','M','T','W','T','F','S'].map((d, i) => <div key={i} className="text-center text-[9px] font-bold uppercase text-slate-600 py-1">{d}</div>)}
            {Array.from({ length: new Date(monthDates[0] + 'T12:00:00').getDay() }).map((_, i) => <div key={`p-${i}`} />)}
            {monthDates.map(d => {
              const count = filtered.filter(s => s.date === d).length;
              const hasOpen = filtered.some(s => s.date === d && s.shiftStatus === 'Open Shift');
              const isSel = d === selectedDate; const isTd = isToday(d);
              return (<button key={d} onClick={() => { store.setSelectedDate(d); store.setView('day'); }} className="relative flex flex-col items-center justify-center rounded-lg py-2 transition-all" style={isSel ? { background: A + '20', border: `1px solid ${A}40` } : isTd ? { border: `1px solid ${A}30` } : { border: '1px solid transparent' }}><span className={`text-[12px] font-bold ${isTd ? '' : count > 0 ? 'text-white' : 'text-slate-600'}`} style={isTd ? { color: A } : {}}>{parseInt(d.split('-')[2])}</span>{count > 0 && <div className="flex items-center gap-0.5 mt-0.5"><div className="h-1 w-1 rounded-full" style={{ background: hasOpen ? '#ef4444' : '#22c55e' }} /><span className="text-[7px] text-slate-500">{count}</span></div>}</button>);
            })}
          </div>
        )}

        {view === 'crew' && crewGroups.map(([name, ss]) => (<div key={name}><div className="flex items-center gap-2 mb-2"><div className="h-6 w-6 rounded-full flex items-center justify-center text-[10px] font-bold text-white" style={{ background: '#334155' }}>{name.charAt(0)}</div><span className="text-[13px] font-bold text-white">{name}</span><span className="text-[10px] text-slate-600">{ss.length} shift{ss.length > 1 ? 's' : ''}</span></div><div className="space-y-2 mb-4 ml-8">{sortShifts(ss).map(s => <ShiftCard key={s.id} shift={s} onTap={setDetailShift} />)}</div></div>))}

        {view === 'vessel' && vesselGroups.map(([vessel, ss]) => { const vc = VESSEL_CLR[vessel] ?? '#64748b'; return (<div key={vessel}><div className="flex items-center gap-2 mb-2"><div className="h-6 w-6 rounded-full flex items-center justify-center" style={{ background: vc + '20' }}><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={vc} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 17H6"/><path d="M2 20h20"/><path d="M5 14l2-6h10l2 6"/></svg></div><span className="text-[13px] font-bold" style={{ color: vc }}>{vessel}</span><span className="text-[10px] text-slate-600">{ss.length} shift{ss.length > 1 ? 's' : ''}</span></div><div className="space-y-2 mb-4 ml-8">{sortShifts(ss).map(s => <ShiftCard key={s.id} shift={s} onTap={setDetailShift} />)}</div></div>); })}
      </div>


      {/* Modals */}
      {detailShift && <ShiftDetail shift={detailShift} onClose={() => setDetailShift(null)} />}
      {showFilters && <FilterDrawer onClose={() => setShowFilters(false)} shifts={shifts} />}
      {showAlerts && <AlertsPanel onClose={() => setShowAlerts(false)} />}
      {showMgr && <ManagerActions onClose={() => setShowMgr(false)} onSync={() => store.runSync({ force: true })} />}
    </div>
  );
}

export default CrewCalendar;
