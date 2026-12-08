import { useState, useCallback, useMemo, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { loadProfiles, type EmployeeProfile } from './CreateProfileForm';
import { useCalendarStore } from '@/stores/calendarStore';

const A = '#00A8C6';
const FROGO_LOGO = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';
const SYNC_KEY = 'calypso_last_sync_v1';

interface Alert { id: string; type: 'info' | 'warning' | 'error' | 'success'; title: string; sub: string; time: string; }

function StatusBadge({ status }: { status: string }) {
  const colors: Record<string, { bg: string; text: string; border: string }> = {
    Active: { bg: '#22c55e15', text: '#22c55e', border: '#22c55e30' },
    Pending: { bg: '#3b82f615', text: '#3b82f6', border: '#3b82f630' },
    'Needs Homebase Review': { bg: '#f59e0b15', text: '#f59e0b', border: '#f59e0b30' },
    'Incomplete Profile': { bg: '#a855f715', text: '#a855f7', border: '#a855f730' },
    Inactive: { bg: '#6b728015', text: '#6b7280', border: '#6b728030' },
    Archived: { bg: '#33415515', text: '#334155', border: '#33415530' },
  };
  const c = colors[status] || colors.Pending;
  return (
    <span className="rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider" style={{ background: c.bg, color: c.text, border: `1px solid ${c.border}` }}>
      {status}
    </span>
  );
}

function alertIcon(type: string) {
  const colors: Record<string, string> = { info: '#38bdf8', warning: '#f59e0b', error: '#ef4444', success: '#22c55e' };
  const c = colors[type] || '#38bdf8';
  if (type === 'error') return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>;
  if (type === 'warning') return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>;
  return <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2.5" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>;
}

export function RosterSync({ onBack }: { onBack: () => void }) {
  const [profiles, setProfiles] = useState<EmployeeProfile[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [lastSync, setLastSync] = useState(() => localStorage.getItem(SYNC_KEY) || '');
  const [viewPending, setViewPending] = useState(false);

  useEffect(() => { setProfiles(loadProfiles()); }, []);

  const stats = useMemo(() => {
    const active = profiles.filter(p => p.status === 'Active').length;
    const pending = profiles.filter(p => p.status === 'Pending' || p.status === 'Needs Homebase Review').length;
    const incomplete = profiles.filter(p => p.status === 'Incomplete Profile').length;
    const inactive = profiles.filter(p => p.status === 'Inactive' || p.status === 'Archived').length;
    return { total: profiles.length, active, pending, incomplete, inactive };
  }, [profiles]);

  const alerts = useMemo<Alert[]>(() => {
    const a: Alert[] = [];
    const now = new Date().toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
    const needsReview = profiles.filter(p => p.status === 'Needs Homebase Review');
    if (needsReview.length) a.push({ id: 'nr', type: 'warning', title: `${needsReview.length} employee(s) need Homebase review`, sub: needsReview.map(p => p.fullName).join(', '), time: now });
    const incompleteProfiles = profiles.filter(p => p.completion < 60);
    if (incompleteProfiles.length) a.push({ id: 'ic', type: 'info', title: `${incompleteProfiles.length} incomplete profile(s)`, sub: 'Profile completion below 60%', time: now });
    if (!lastSync) a.push({ id: 'ns', type: 'error', title: 'No Homebase sync recorded', sub: 'Run initial sync to connect employee data', time: now });
    return a;
  }, [profiles, lastSync]);

  const pendingProfiles = useMemo(() => profiles.filter(p => p.status === 'Pending' || p.status === 'Needs Homebase Review'), [profiles]);

  const handleSync = useCallback(async () => {
    setSyncing(true);
    const calStore = useCalendarStore.getState();
    await calStore.runSync({ force: true });
    const synced = useCalendarStore.getState();
    if (!synced.syncError && synced.lastSyncTime) {
      localStorage.setItem(SYNC_KEY, synced.lastSyncTime);
      setLastSync(synced.lastSyncTime);
      if (synced.shifts.length > 0) {
        window.dispatchEvent(new CustomEvent('homebase-synced', { detail: { shifts: synced.shifts, timestamp: synced.lastSyncTime } }));
      }
    }
    setSyncing(false);
    setProfiles(loadProfiles());
  }, []);

  return (
    <div className="fixed inset-0 z-[90] flex flex-col overflow-auto" style={{ background: '#F4FBFF' }}>
      <div className="sticky top-0 z-20 px-5 pb-4 backdrop-blur-xl" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)', background: 'rgba(5,5,5,0.9)', borderBottom: `1px solid ${A}12` }}>
        <div className="flex items-center justify-between">
          <button onClick={onBack} className="flex items-center gap-1.5 text-xs transition-colors" style={{ color: `${A}70` }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6"/></svg>
            Back
          </button>
          <div className="flex items-center gap-2">
            <img src={FROGO_LOGO} alt="Frogo" className="h-6 w-6 rounded-full" />
            <span className="text-sm font-black uppercase tracking-widest" style={{ color: A }}>Roster Sync</span>
          </div>
          <div className="w-10" />
        </div>
      </div>

      <div className="flex-1 px-5 pt-5 pb-12 space-y-5">
        {/* Sync Status */}
        <div className="rounded-2xl p-4" style={{ background: `${A}06`, border: `1px solid ${A}15` }}>
          <div className="flex items-center justify-between mb-3">
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-lg" style={{ background: `${A}15` }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={A} strokeWidth="2" strokeLinecap="round">
                  <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
                  <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
                </svg>
              </div>
              <div>
                <p className="text-xs font-bold" style={{ color: A }}>Homebase Sync Status</p>
                <p className="text-[10px] text-white/30">{lastSync ? `Last: ${new Date(lastSync).toLocaleString('en-US', { dateStyle: 'short', timeStyle: 'short' })}` : 'Never synced'}</p>
              </div>
            </div>
            <div className="flex h-3 w-3 rounded-full" style={{ background: lastSync ? '#22c55e' : '#f59e0b', boxShadow: `0 0 8px ${lastSync ? '#22c55e60' : '#f59e0b60'}` }} />
          </div>
          <button onClick={handleSync} disabled={syncing}
            className="flex h-[44px] w-full items-center justify-center gap-2 rounded-xl text-xs font-bold uppercase tracking-[0.18em] transition-all active:scale-[0.97] disabled:opacity-50"
            style={{ background: `linear-gradient(180deg, #00A8C6, #0098B8)`, color: '#ffffff', border: `1px solid ${A}50` }}>
            {syncing ? (
              <><svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg><span>Syncing Homebase...</span></>
            ) : (
              <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><polyline points="23 4 23 10 17 10"/><path d="M20.49 15A9 9 0 1 1 5.64 5.64L1 10"/></svg><span>Sync Homebase Now</span></>
            )}
          </button>
        </div>

        {/* Stats Grid */}
        <div className="grid grid-cols-2 gap-2.5">
          {[
            { label: 'Total Employees', val: stats.total, color: '#38bdf8' },
            { label: 'Active', val: stats.active, color: '#22c55e' },
            { label: 'Pending Review', val: stats.pending, color: '#f59e0b' },
            { label: 'Inactive', val: stats.inactive, color: '#6b7280' },
          ].map(s => (
            <div key={s.label} className="rounded-2xl p-3.5" style={{ background: `${s.color}08`, border: `1px solid ${s.color}20` }}>
              <p className="text-2xl font-black" style={{ color: s.color }}>{s.val}</p>
              <p className="text-[10px] font-semibold uppercase tracking-wider text-white/35 mt-0.5">{s.label}</p>
            </div>
          ))}
        </div>

        {/* Alerts */}
        {alerts.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: `${A}60` }}>Manager Alerts</p>
            {alerts.map(a => (
              <div key={a.id} className="flex items-start gap-3 rounded-xl p-3" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <span className="mt-0.5 shrink-0">{alertIcon(a.type)}</span>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white/80">{a.title}</p>
                  <p className="text-[10px] text-white/35 mt-0.5">{a.sub}</p>
                </div>
                <span className="text-[9px] text-white/20 shrink-0">{a.time}</span>
              </div>
            ))}
          </div>
        )}

        {/* Pending Profiles */}
        {pendingProfiles.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: `${A}60` }}>Pending Profiles ({pendingProfiles.length})</p>
              <button onClick={() => setViewPending(!viewPending)} className="text-[10px] font-semibold" style={{ color: A }}>
                {viewPending ? 'Hide' : 'Review'}
              </button>
            </div>
            <AnimatePresence>
              {viewPending && pendingProfiles.map(p => (
                <motion.div key={p.id} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }}
                  className="rounded-xl p-3 flex items-center gap-3" style={{ background: '#f59e0b08', border: '1px solid #f59e0b20' }}>
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ background: '#f59e0b15', color: '#f59e0b' }}>
                    {p.fullName.charAt(0)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-semibold text-white/80">{p.fullName}</p>
                    <p className="text-[10px] text-white/35">{p.email}</p>
                  </div>
                  <StatusBadge status={p.status} />
                </motion.div>
              ))}
            </AnimatePresence>
          </div>
        )}

        {/* All Profiles */}
        {profiles.length > 0 && (
          <div className="space-y-2">
            <p className="text-[11px] font-bold uppercase tracking-widest" style={{ color: `${A}60` }}>All Profiles ({profiles.length})</p>
            {profiles.map(p => (
              <div key={p.id} className="rounded-xl p-3 flex items-center gap-3" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-sm font-bold" style={{ background: `${A}12`, color: A }}>
                  {p.fullName.charAt(0)}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-white/80">{p.fullName}</p>
                  <p className="text-[10px] text-white/35">{p.role} {p.vessel ? `· ${p.vessel}` : ''}</p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <StatusBadge status={p.status} />
                  <span className="text-[9px] text-white/20">{p.completion}% complete</span>
                </div>
              </div>
            ))}
          </div>
        )}

        {profiles.length === 0 && (
          <div className="flex flex-col items-center py-8 text-center">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="1.5" strokeLinecap="round" className="opacity-15 mb-3">
              <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/>
            </svg>
            <p className="text-xs text-white/25">No employee profiles yet.</p>
            <p className="text-[10px] text-white/15 mt-1">Profiles will appear after employees create them.</p>
          </div>
        )}
      </div>
    </div>
  );
}
