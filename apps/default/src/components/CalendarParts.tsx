import { useState } from 'react';
import {
  useCalendarStore, getUniqueValues, formatDate,
  type Shift, type AlertKind,
} from '@/stores/calendarStore';

const A = '#00A8C6';

export const STATUS_CLR: Record<string, { bg: string; text: string; border: string; dot: string }> = {
  Published:   { bg: 'rgba(34,197,94,0.12)', text: '#4ade80', border: 'rgba(34,197,94,0.3)', dot: '#22c55e' },
  Unpublished: { bg: 'rgba(245,158,11,0.12)', text: '#fbbf24', border: 'rgba(245,158,11,0.3)', dot: '#f59e0b' },
  'Time Off':  { bg: 'rgba(139,92,246,0.12)', text: '#a78bfa', border: 'rgba(139,92,246,0.3)', dot: '#8b5cf6' },
  'Open Shift':{ bg: 'rgba(239,68,68,0.12)',  text: '#f87171', border: 'rgba(239,68,68,0.3)',  dot: '#ef4444' },
  Cancelled:   { bg: 'rgba(107,114,128,0.12)',text: '#9ca3af', border: 'rgba(107,114,128,0.3)',dot: '#6b7280' },
};

const ALERT_ICONS: Record<AlertKind, string> = {
  new_shift: '➕', shift_changed: '🔄', crew_removed: '❌',
  open_shift: '🔴', conflict: '⚠️', sync_failed: '🚫',
};

export const VESSEL_CLR: Record<string, string> = { Calypso: '#38bdf8', Malolo: '#fb923c', Quicksilver: '#a78bfa' };

/* ── Shift Card ── */
export function ShiftCard({ shift, onTap }: { shift: Shift; onTap: (s: Shift) => void }) {
  const sc = STATUS_CLR[shift.shiftStatus] ?? STATUS_CLR.Published;
  const vc = VESSEL_CLR[shift.vessel] ?? '#64748b';
  const isOpen = shift.shiftStatus === 'Open Shift';
  const isOff = shift.shiftStatus === 'Time Off';
  const bannerColor = shift.vessel ? vc : sc.dot;
  return (
    <button
      onClick={() => onTap(shift)}
      className="group w-full text-left rounded-2xl border overflow-hidden transition-all duration-200 active:scale-[0.985]"
      style={{ borderColor: sc.border }}
    >
      {/* Banner */}
      <div
        className="w-full px-4 py-3 flex items-center gap-3"
        style={{ background: `linear-gradient(135deg, ${bannerColor}18, ${bannerColor}08)` }}
      >
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style={{ background: `${bannerColor}20` }}>
          {isOff ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={bannerColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M18 20V10M12 20V4M6 20v-6" />
            </svg>
          ) : isOpen ? (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={bannerColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
            </svg>
          ) : (
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={bannerColor} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" />
            </svg>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <div className="h-2 w-2 shrink-0 rounded-full" style={{ background: sc.dot, boxShadow: `0 0 6px ${sc.dot}` }} />
            <span className="text-[13px] font-bold text-white truncate">
              {isOpen ? `OPEN — ${shift.role}` : isOff ? `${shift.employeeName} — Time Off` : shift.employeeName}
            </span>
          </div>
          <p className="mt-0.5 text-[11px] font-medium" style={{ color: sc.text }}>{shift.role}</p>
        </div>
        {shift.vessel && (
          <span
            className="shrink-0 rounded-lg px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider"
            style={{ background: vc + '18', color: vc, border: `1px solid ${vc}35` }}
          >
            {shift.vessel}
          </span>
        )}
      </div>

      {/* Footer */}
      <div className="flex items-center justify-between px-4 py-2.5" style={{ background: 'rgba(255,255,255,0.02)' }}>
        <span className="text-[11px] font-semibold text-white/50">
          {isOff ? shift.startTime && shift.endTime ? `${shift.startTime} – ${shift.endTime}` : 'All Day' : `${shift.startTime} – ${shift.endTime}`}
        </span>
        <div className="flex items-center gap-2">
          {shift.notes && (
            <span className="text-[10px] text-white/25 truncate max-w-[120px]">{shift.notes}</span>
          )}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-white/20 group-hover:text-white/40 group-hover:translate-x-0.5 transition-all shrink-0">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </div>
      </div>
    </button>
  );
}

/* ── Shift Detail ── */
export function ShiftDetail({ shift, onClose }: { shift: Shift; onClose: () => void }) {
  const sc = STATUS_CLR[shift.shiftStatus] ?? STATUS_CLR.Published;
  const vc = VESSEL_CLR[shift.vessel] ?? '#64748b';
  const rows: [string, string][] = [
    ['Role', shift.role], ['Date', formatDate(shift.date)],
    ['Time', shift.startTime && shift.endTime ? `${shift.startTime} – ${shift.endTime}` : '—'],
    ['Location', shift.location || '—'], ['Vessel', shift.vessel || '—'],
    ['Breaks', shift.breaks || '—'], ['Notes', shift.notes || '—'],
    ['Homebase ID', shift.homebaseShiftId], ['Sync Status', shift.syncStatus],
    ['Last Synced', new Date(shift.lastSyncTime).toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })],
  ];
  return (
    <div className="fixed inset-0 z-[250] flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-2xl border overflow-hidden" style={{ background: 'linear-gradient(180deg, #0d1f35 0%, #091527 100%)', borderColor: sc.border }} onClick={e => e.stopPropagation()}>
        <div className="h-1 w-full" style={{ background: sc.dot }} />
        <div className="p-5">
          <div className="flex items-start justify-between">
            <div>
              <h3 className="text-lg font-bold text-white">{shift.shiftStatus === 'Open Shift' ? `Open ${shift.role} Shift` : shift.employeeName}</h3>
              <div className="mt-1 flex items-center gap-2">
                <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: sc.bg, color: sc.text, border: `1px solid ${sc.border}` }}>{shift.shiftStatus}</span>
                {shift.vessel && <span className="rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider" style={{ background: vc + '15', color: vc, border: `1px solid ${vc}30` }}>{shift.vessel}</span>}
              </div>
            </div>
            <button onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="mt-4 space-y-2.5">
            {rows.map(([label, val]) => (
              <div key={label} className="flex items-start gap-3">
                <span className="shrink-0 w-24 text-[11px] font-bold uppercase tracking-wider text-slate-500">{label}</span>
                <span className="text-[12px] text-slate-300 leading-relaxed">{val}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Filter Drawer ── */
export function FilterDrawer({ onClose, shifts }: { onClose: () => void; shifts: Shift[] }) {
  const { filters, setFilters, clearFilters } = useCalendarStore();
  const employees = getUniqueValues(shifts, 'employeeName');
  const roles = getUniqueValues(shifts, 'role');
  const vessels = getUniqueValues(shifts, 'vessel');
  const locations = getUniqueValues(shifts, 'location');
  const statuses = ['Published', 'Unpublished', 'Time Off', 'Open Shift', 'Cancelled'];
  const sel = (opts: string[], cur: string, fn: (v: string) => void, ph: string) => (
    <select value={cur} onChange={e => fn(e.target.value)} className="w-full rounded-xl border border-slate-700/50 bg-slate-800/50 px-3 py-2.5 text-[12px] text-white outline-none focus:border-green-500/50">
      <option value="">{ph}</option>{opts.map(o => <option key={o} value={o}>{o}</option>)}
    </select>
  );
  return (
    <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-700/50 overflow-hidden" style={{ background: 'linear-gradient(180deg, #0d1f35 0%, #091527 100%)' }} onClick={e => e.stopPropagation()}>
        <div className="h-1 w-full" style={{ background: A }} />
        <div className="p-5">
          <div className="flex items-center justify-between mb-4">
            <h3 className="text-base font-bold text-white">Filter Shifts</h3>
            <button onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
          <div className="space-y-3">
            <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">Employee</label>{sel(employees, filters.employee, v => setFilters({ employee: v }), 'All Employees')}</div>
            <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">Role</label>{sel(roles, filters.role, v => setFilters({ role: v }), 'All Roles')}</div>
            <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">Vessel</label>{sel(vessels, filters.vessel, v => setFilters({ vessel: v }), 'All Vessels')}</div>
            <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">Location</label>{sel(locations, filters.location, v => setFilters({ location: v }), 'All Locations')}</div>
            <div><label className="text-[10px] font-bold uppercase tracking-wider text-slate-500 mb-1 block">Shift Status</label>{sel(statuses, filters.shiftStatus, v => setFilters({ shiftStatus: v }), 'All Statuses')}</div>
          </div>
          <div className="mt-5 flex gap-3">
            <button onClick={() => { clearFilters(); onClose(); }} className="flex-1 rounded-xl border border-slate-700/50 bg-slate-800/40 py-2.5 text-[12px] font-bold text-slate-400 hover:text-white transition-colors">Clear All</button>
            <button onClick={onClose} className="flex-1 rounded-xl py-2.5 text-[12px] font-bold text-black" style={{ background: A }}>Apply</button>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ── Alerts Panel ── */
export function AlertsPanel({ onClose }: { onClose: () => void }) {
  const { alerts, markAlertRead, clearAlerts } = useCalendarStore();
  return (
    <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-md max-h-[70vh] rounded-t-3xl sm:rounded-2xl border border-amber-700/40 overflow-hidden flex flex-col" style={{ background: 'linear-gradient(180deg, #1a1000 0%, #0d0800 100%)' }} onClick={e => e.stopPropagation()}>
        <div className="h-1 w-full bg-gradient-to-r from-amber-500 via-orange-400 to-red-500" />
        <div className="flex items-center justify-between p-4 border-b border-amber-900/30">
          <h3 className="text-base font-bold text-amber-200">Schedule Alerts</h3>
          <div className="flex items-center gap-2">
            <button onClick={clearAlerts} className="text-[10px] font-bold uppercase tracking-wider text-amber-500/70 hover:text-amber-300 transition-colors">Mark All Read</button>
            <button onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
            </button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-3 space-y-2">
          {alerts.length === 0 && <p className="text-center text-[12px] text-slate-500 py-8">No alerts</p>}
          {alerts.map(a => (
            <button key={a.id} onClick={() => markAlertRead(a.id)} className={`w-full rounded-xl p-3 text-left transition-all ${a.read ? 'bg-slate-800/20' : 'bg-amber-900/20 border border-amber-700/30'}`}>
              <div className="flex items-start gap-2.5">
                <span className="text-base mt-0.5">{ALERT_ICONS[a.kind]}</span>
                <div className="min-w-0 flex-1">
                  <p className={`text-[12px] leading-relaxed ${a.read ? 'text-slate-500' : 'text-amber-200'}`}>{a.message}</p>
                  <p className="mt-1 text-[10px] text-slate-600">{new Date(a.timestamp).toLocaleString('en-US', { timeZone: 'Pacific/Honolulu', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</p>
                </div>
                {!a.read && <div className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-amber-400" />}
              </div>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Manager Actions ── */
export function ManagerActions({ onClose, onSync }: { onClose: () => void; onSync: () => void }) {
  const actions = [
    { icon: '🔄', label: 'Sync Homebase Calendar Now', sub: 'Pull latest schedule from Homebase', action: () => { onSync(); onClose(); } },
    { icon: '📊', label: 'Open Homebase', sub: 'Edit schedule in Homebase', action: () => { window.open('https://app.joinhomebase.com/accounts/sign-in', '_blank'); onClose(); } },
  ];
  return (
    <div className="fixed inset-0 z-[240] flex items-end sm:items-center justify-center" onClick={onClose}>
      <div className="absolute inset-0 bg-black/60 backdrop-blur-sm" />
      <div className="relative z-10 w-full max-w-md rounded-t-3xl sm:rounded-2xl border border-slate-700/50 overflow-hidden" style={{ background: 'linear-gradient(180deg, #0d1f35 0%, #091527 100%)' }} onClick={e => e.stopPropagation()}>
        <div className="h-1 w-full" style={{ background: A }} />
        <div className="flex items-center justify-between p-4 border-b border-slate-700/30">
          <h3 className="text-base font-bold text-white">Manager Actions</h3>
          <button onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 shrink-0 items-center justify-center rounded-full bg-white/5 text-white/50 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
        <div className="p-3 space-y-1">
          {actions.map(a => (
            <button key={a.label} onClick={a.action} className="w-full flex items-center gap-3 rounded-xl px-3 py-3 text-left hover:bg-white/5 transition-colors active:scale-[0.98]">
              <span className="text-xl">{a.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="text-[13px] font-semibold text-white">{a.label}</p>
                <p className="text-[10px] text-slate-500">{a.sub}</p>
              </div>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="text-slate-600 shrink-0"><path d="M9 18l6-6-6-6"/></svg>
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ── Empty State ── */
export function EmptyState({ message }: { message: string }) {
  return (
    <div className="flex flex-col items-center justify-center py-16 text-center">
      <div className="h-12 w-12 rounded-2xl bg-slate-800/50 flex items-center justify-center mb-3">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#475569" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>
      </div>
      <p className="text-[12px] text-slate-500">{message}</p>
    </div>
  );
}

/* ── Sort helper ── */
export function sortShifts(arr: Shift[]) {
  return [...arr].sort((a, b) => {
    const toMin = (t: string) => { if (!t) return 9999; const [h, m] = t.replace(/[^0-9:]/g, '').split(':').map(Number); const isPM = t.includes('PM') && h !== 12; const isAM12 = t.includes('AM') && h === 12; return (isPM ? h + 12 : isAM12 ? 0 : h) * 60 + (m || 0); };
    return toMin(a.startTime) - toMin(b.startTime);
  });
}
