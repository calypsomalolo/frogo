import * as React from 'react';
import { useState, useEffect, useCallback, useRef } from 'react';
import {
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, Legend
} from 'recharts';

// ─── Constants ────────────────────────────────────────────────────────────────

const PROJECT_ID    = 'CvJXtcUde6ERh6Et';
const API_BASE      = '/api/taskade';
const POLL_INTERVAL = 15_000;
const SHEETS_URL    = 'https://docs.google.com/spreadsheets/d/1cvvupUNyQYfXNojNeH_EpUXqdxkGU3UVHvPLPAqDBQA/edit';

// ─── Types ────────────────────────────────────────────────────────────────────

interface ProjectNode {
  id: string;
  fieldValues: Record<string, string | undefined>;
  parentId: string | null;
}

interface Row {
  id: string;
  title: string;
  note: string;
}

interface MaintRecord {
  id: string;
  item: string;
  date: string;
  interval: string;
  done: string;
  vessel: string;
  notes: string;
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function parseRow(n: ProjectNode): Row {
  return {
    id:    n.id,
    title: n.fieldValues['/text'] ?? '',
    note:  n.fieldValues['/attributes/note'] ?? '',
  };
}

function parseMaintRecord(row: Row): MaintRecord {
  const parts = row.title.split(',').map((s: string) => s.trim());
  return {
    id:       row.id,
    item:     parts[0] || row.title,
    date:     parts[1] || '',
    interval: parts[2] || '',
    done:     parts[3] || '',
    vessel:   parts[5] || parts[4] || '',
    notes:    parts[4] || row.note || '',
  };
}

const VESSEL_COLORS: Record<string, string> = {
  Calypso:     '#0ea5e9',
  Quicksilver: '#8b5cf6',
  Malolo:      '#f59e0b',
};

const DONE_COLORS: Record<string, string> = {
  yes:       '#22c55e',
  no:        '#ef4444',
  pending:   '#f59e0b',
  scheduled: '#3b82f6',
  '':        '#6b7280',
};

function doneColor(done: string): string {
  return DONE_COLORS[done.toLowerCase()] ?? '#6b7280';
}

function fmtNum(n: number) {
  return new Intl.NumberFormat('en-US').format(n);
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function KpiCard({ label, value, sub, accent, icon }: {
  label: string; value: string; sub?: string; accent: string; icon: React.ReactNode;
}) {
  return (
    <div
      className="relative overflow-hidden rounded-2xl border p-5"
      style={{ borderColor: accent + '33', background: accent + '0d' }}
    >
      <div className="mb-3 flex items-center justify-between">
        <span className="text-[11px] font-semibold uppercase tracking-widest" style={{ color: accent + 'aa' }}>{label}</span>
        <div style={{ color: accent, opacity: 0.7 }}>{icon}</div>
      </div>
      <div className="text-3xl font-bold tracking-tight text-white">{value}</div>
      {sub && <div className="mt-1 text-xs" style={{ color: accent + '88' }}>{sub}</div>}
    </div>
  );
}

function StatusPill({ done }: { done: string }) {
  const c = doneColor(done);
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium"
      style={{ background: c + '22', color: c }}
    >
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: c }} />
      {done || 'Unknown'}
    </span>
  );
}

function VesselDot({ vessel }: { vessel: string }) {
  const c = VESSEL_COLORS[vessel] ?? '#6b7280';
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold" style={{ color: c }}>
      <span className="h-2 w-2 rounded-full flex-shrink-0" style={{ background: c }} />
      {vessel || '—'}
    </span>
  );
}

const SheetsIcon = () => (
  <svg width="12" height="12" viewBox="0 0 87.3 78" fill="none">
    <path d="M6.6 66.85l3.85 6.65c.8 1.4 1.95 2.5 3.3 3.3l13.75-23.8H0c0 1.55.4 3.1 1.2 4.5z" fill="#0066da"/>
    <path d="M43.65 25L29.9 1.2C28.55 2 27.4 3.1 26.6 4.5L1.2 48.5C.4 49.9 0 51.45 0 53h27.5z" fill="#00ac47"/>
    <path d="M73.55 76.8c1.35-.8 2.5-1.9 3.3-3.3l1.6-2.75 7.65-13.25c.8-1.4 1.2-2.95 1.2-4.5H60l5.85 11.75z" fill="#ea4335"/>
    <path d="M43.65 25L57.4 1.2C56.05.4 54.5 0 52.95 0H34.35c-1.55 0-3.1.4-4.45 1.2z" fill="#00832d"/>
    <path d="M60.1 53H27.5L13.75 76.8c1.35.8 2.9 1.2 4.45 1.2h50.9c1.55 0 3.1-.4 4.45-1.2z" fill="#2684fc"/>
    <path d="M73.4 26.5l-12.8-22.2C59.8 2.9 58.65 1.8 57.3 1L43.55 25 60.05 53h27.45c0-1.55-.4-3.1-1.2-4.5z" fill="#ffba00"/>
  </svg>
);

// ─── Dashboard ────────────────────────────────────────────────────────────────

export default function Dashboard({ onClose, embedded }: { onClose?: () => void; embedded?: boolean }) {
  const [rows, setRows]                 = useState<Row[]>([]);
  const [loading, setLoading]           = useState(true);
  const [error, setError]               = useState<string | null>(null);
  const [lastUpdated, setLastUpdated]   = useState<Date | null>(null);
  const [syncing, setSyncing]           = useState(false);
  const [activeTab, setActiveTab]       = useState<'overview' | 'table' | 'charts'>('overview');
  const [vesselFilter, setVesselFilter] = useState('All');
  const intervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchData = useCallback(async (showSyncing = false) => {
    if (showSyncing) setSyncing(true);
    try {
      const res = await fetch(`${API_BASE}/projects/${PROJECT_ID}/nodes`);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const nodes: ProjectNode[] = json?.payload?.nodes ?? [];
      const taskNodes = nodes.filter((n: ProjectNode) => n.parentId !== null || n.fieldValues['/text']);
      setRows(taskNodes.map(parseRow).filter((r: Row) => r.title));
      setLastUpdated(new Date());
      setError(null);
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Failed to load data';
      setError(msg);
    } finally {
      setLoading(false);
      setSyncing(false);
    }
  }, []);

  useEffect(() => {
    fetchData();
    intervalRef.current = setInterval(() => fetchData(false), POLL_INTERVAL);
    return () => { if (intervalRef.current) clearInterval(intervalRef.current); };
  }, [fetchData]);

  const records = rows.map(parseMaintRecord);
  const allVessels = ['All', ...Array.from(new Set(records.map(r => r.vessel).filter(Boolean)))];
  const filtered   = vesselFilter === 'All' ? records : records.filter(r => r.vessel === vesselFilter);

  // ─ KPIs
  const total          = filtered.length;
  const doneCount      = filtered.filter(r => r.done.toLowerCase() === 'yes').length;
  const pendingCount   = filtered.filter(r => ['no', 'pending', ''].includes(r.done.toLowerCase())).length;
  const scheduledCount = filtered.filter(r => r.done.toLowerCase() === 'scheduled').length;
  const pctDone        = total > 0 ? Math.round((doneCount / total) * 100) : 0;

  // ─ Charts data
  const vesselDist = Object.entries(
    records.reduce((acc: Record<string, number>, r) => {
      const v = r.vessel || 'Unknown';
      acc[v] = (acc[v] ?? 0) + 1;
      return acc;
    }, {})
  ).map(([name, value]) => ({ name, value }));

  const vesselStatus = vesselDist.map(({ name }) => ({
    name,
    Done:    records.filter(r => r.vessel === name && r.done.toLowerCase() === 'yes').length,
    Pending: records.filter(r => r.vessel === name && r.done.toLowerCase() !== 'yes').length,
  }));

  const statusDist = Object.entries(
    filtered.reduce((acc: Record<string, number>, r) => {
      const s = r.done || 'Unknown';
      acc[s] = (acc[s] ?? 0) + 1;
      return acc;
    }, {})
  ).map(([status, count]) => ({ status, count }));

  const timelineData = filtered.slice(0, 12).map((r, i) => ({
    name:  r.item.length > 14 ? r.item.slice(0, 14) + '…' : r.item,
    Done:  r.done.toLowerCase() === 'yes' ? 1 : 0,
    index: i,
  }));

  return (
    <div className={embedded ? "flex flex-col bg-transparent text-white" : "fixed inset-0 z-50 flex flex-col bg-gray-950 text-white"}>

      {/* ── Header ── */}
      <div className="flex flex-shrink-0 items-center justify-between border-b border-white/10 bg-gray-900/80 px-5 py-4 backdrop-blur-md">
        <div className="flex items-center gap-3">
          <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-emerald-500/20">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>
            </svg>
          </div>
          <div>
            <h2 className="text-base font-bold text-white">Vessel Maintenance Dashboard</h2>
            <div className="flex items-center gap-2 text-[11px] text-gray-400">
              <span className="flex items-center gap-1"><SheetsIcon /> General Maint · Live sync</span>
              <span>·</span>
              <span>{lastUpdated ? `Updated ${lastUpdated.toLocaleTimeString()}` : 'Loading…'}</span>
              {syncing && <span className="animate-pulse text-emerald-400">↻ Syncing</span>}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <a
            href={SHEETS_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-900/20 px-3 py-2 text-xs font-medium text-emerald-300 transition hover:bg-emerald-900/40"
          >
            <SheetsIcon /> Open Sheet
          </a>
          <button
            onClick={() => fetchData(true)}
            disabled={syncing}
            className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-medium text-gray-300 transition hover:bg-white/10 disabled:opacity-50"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={syncing ? 'animate-spin' : ''}>
              <polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/>
              <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/>
            </svg>
            Refresh
          </button>
          {!embedded && onClose && (
            <button
              onClick={onClose}
              className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-gray-400 transition hover:bg-white/10 hover:text-white"
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
              </svg>
            </button>
          )}
        </div>
      </div>

      {/* ── Filter + Tabs ── */}
      <div className="flex flex-shrink-0 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-gray-900/60 px-5 py-3">
        <div className="flex flex-wrap gap-2">
          {allVessels.map(v => {
            const isActive = vesselFilter === v;
            const c = v === 'All' ? '#6b7280' : (VESSEL_COLORS[v] ?? '#6b7280');
            return (
              <button
                key={v}
                onClick={() => setVesselFilter(v)}
                className="rounded-full border px-3 py-1 text-xs font-semibold transition"
                style={{
                  borderColor: isActive ? c : c + '33',
                  background:  isActive ? c + '22' : 'transparent',
                  color:       isActive ? c : c + 'aa',
                }}
              >
                {v}
              </button>
            );
          })}
        </div>
        <div className="flex rounded-lg border border-white/10 bg-gray-800/60 p-0.5">
          {(['overview', 'table', 'charts'] as const).map(t => (
            <button
              key={t}
              onClick={() => setActiveTab(t)}
              className={['rounded-md px-3 py-1.5 text-xs font-semibold capitalize transition',
                activeTab === t ? 'bg-emerald-600 text-white shadow' : 'text-gray-400 hover:text-white'
              ].join(' ')}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {/* ── Body ── */}
      <div className="flex-1 overflow-y-auto p-5">
        {loading ? (
          <div className="grid grid-cols-2 gap-4 md:grid-cols-4">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-28 animate-pulse rounded-2xl bg-white/5" />
            ))}
          </div>
        ) : error ? (
          <div className="flex flex-col items-center justify-center gap-3 py-20 text-center">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.5" strokeLinecap="round">
              <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
            </svg>
            <p className="text-sm text-red-400">{error}</p>
            <button onClick={() => fetchData()} className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white hover:bg-emerald-500">Retry</button>
          </div>
        ) : (
          <>
            {/* KPIs */}
            <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
              <KpiCard label="Total Items"    value={fmtNum(total)}          sub="in General Maint"   accent="#38bdf8"
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M9 11l3 3L22 4"/><path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11"/></svg>}
              />
              <KpiCard label="Completed"      value={fmtNum(doneCount)}      sub={`${pctDone}% of total`} accent="#22c55e"
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>}
              />
              <KpiCard label="Pending"        value={fmtNum(pendingCount)}   sub="not yet done"      accent="#ef4444"
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>}
              />
              <KpiCard label="Scheduled"      value={fmtNum(scheduledCount)} sub="upcoming tasks"    accent="#f59e0b"
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="3" y="4" width="18" height="18" rx="2" ry="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/></svg>}
              />
              <KpiCard label="Completion Rate" value={`${pctDone}%`}         sub={`${doneCount} of ${total}`} accent="#8b5cf6"
                icon={<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><line x1="18" y1="20" x2="18" y2="10"/><line x1="12" y1="20" x2="12" y2="4"/><line x1="6" y1="20" x2="6" y2="14"/></svg>}
              />
            </div>

            {/* Progress bar */}
            <div className="mb-6 rounded-2xl border border-white/10 bg-white/5 p-5">
              <div className="mb-2 flex items-center justify-between text-xs text-gray-400">
                <span className="font-semibold text-white">Overall Completion Progress</span>
                <span>{pctDone}% complete</span>
              </div>
              <div className="h-3 w-full rounded-full bg-white/10">
                <div
                  className="h-3 rounded-full transition-all duration-700"
                  style={{ width: `${pctDone}%`, background: 'linear-gradient(to right, #22c55e, #34d399)' }}
                />
              </div>
              <div className="mt-2 flex gap-4 text-xs text-gray-500">
                <span><span className="font-semibold text-emerald-400">{doneCount}</span> Done</span>
                <span><span className="font-semibold text-red-400">{pendingCount}</span> Pending</span>
                <span><span className="font-semibold text-amber-400">{scheduledCount}</span> Scheduled</span>
              </div>
            </div>

            {/* ─ OVERVIEW ─ */}
            {activeTab === 'overview' && (
              <div className="grid gap-6 lg:grid-cols-3">
                <div className="col-span-2 rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Maintenance Items by Vessel</h3>
                  {vesselStatus.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-500">Waiting for sheet rows…</p>
                  ) : (
                    <ResponsiveContainer width="100%" height={220}>
                      <BarChart data={vesselStatus}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10"/>
                        <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false}/>
                        <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false}/>
                        <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }} labelStyle={{ color: '#f9fafb' }}/>
                        <Legend wrapperStyle={{ fontSize: 12, color: '#9ca3af' }}/>
                        <Bar dataKey="Done"    fill="#22c55e" radius={[4,4,0,0]}/>
                        <Bar dataKey="Pending" fill="#ef4444" radius={[4,4,0,0]}/>
                      </BarChart>
                    </ResponsiveContainer>
                  )}
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Status Distribution</h3>
                  {statusDist.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-500">No data</p>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={160}>
                        <PieChart>
                          <Pie data={statusDist} dataKey="count" nameKey="status" cx="50%" cy="50%" innerRadius={42} outerRadius={68} paddingAngle={3}>
                            {statusDist.map(d => <Cell key={d.status} fill={doneColor(d.status)}/>)}
                          </Pie>
                          <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}/>
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="mt-3 space-y-2">
                        {statusDist.map(({ status, count }) => (
                          <div key={status} className="flex items-center justify-between text-xs">
                            <div className="flex items-center gap-1.5">
                              <span className="h-2 w-2 rounded-full" style={{ background: doneColor(status) }}/>
                              <span className="text-gray-300">{status || 'Unknown'}</span>
                            </div>
                            <span className="font-semibold text-white">{count}</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>

                <div className="col-span-2 rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Recent Maintenance Items</h3>
                  <div className="space-y-2">
                    {filtered.slice(0, 6).map(r => (
                      <div key={r.id} className="flex items-center gap-3 rounded-xl border border-white/5 bg-white/5 px-4 py-3">
                        <div className="h-2 w-2 flex-shrink-0 rounded-full" style={{ background: doneColor(r.done) }}/>
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-sm font-medium text-white">{r.item}</div>
                          <div className="flex gap-3 text-xs text-gray-500">
                            {r.date && <span>{r.date}</span>}
                            {r.interval && <span>· {r.interval}</span>}
                            {r.notes && <span className="truncate">· {r.notes}</span>}
                          </div>
                        </div>
                        <div className="flex flex-shrink-0 flex-col items-end gap-1">
                          <StatusPill done={r.done}/>
                          {r.vessel && <VesselDot vessel={r.vessel}/>}
                        </div>
                      </div>
                    ))}
                    {filtered.length === 0 && (
                      <p className="py-8 text-center text-xs text-gray-500">New rows added to your Google Sheet will appear here automatically.</p>
                    )}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Items by Vessel</h3>
                  {vesselDist.length === 0 ? (
                    <p className="py-10 text-center text-xs text-gray-500">No vessel data yet</p>
                  ) : (
                    <>
                      <ResponsiveContainer width="100%" height={160}>
                        <PieChart>
                          <Pie data={vesselDist} dataKey="value" nameKey="name" cx="50%" cy="50%" innerRadius={42} outerRadius={68} paddingAngle={3}>
                            {vesselDist.map(d => <Cell key={d.name} fill={VESSEL_COLORS[d.name] ?? '#6b7280'}/>)}
                          </Pie>
                          <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}/>
                        </PieChart>
                      </ResponsiveContainer>
                      <div className="mt-3 space-y-2">
                        {vesselDist.map(d => (
                          <div key={d.name} className="flex items-center justify-between text-xs">
                            <VesselDot vessel={d.name}/>
                            <span className="font-semibold text-white">{d.value} items</span>
                          </div>
                        ))}
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* ─ TABLE ─ */}
            {activeTab === 'table' && (
              <div className="overflow-hidden rounded-2xl border border-white/10">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-white/10 bg-white/5 text-left text-xs font-semibold uppercase tracking-wider text-gray-400">
                        <th className="px-4 py-3">Item</th>
                        <th className="px-4 py-3">Vessel</th>
                        <th className="px-4 py-3">Date</th>
                        <th className="px-4 py-3">Interval</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Notes</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5">
                      {filtered.map((r, i) => {
                        const isEven = i % 2 === 0;
                        return (
                        <tr key={r.id} className={`transition hover:bg-white/5 ${isEven ? '' : 'bg-white/[0.02]'}`}>
                          <td className="max-w-[200px] truncate px-4 py-3 font-medium text-white">{r.item}</td>
                          <td className="px-4 py-3"><VesselDot vessel={r.vessel}/></td>
                          <td className="px-4 py-3 text-gray-400">{r.date || '—'}</td>
                          <td className="px-4 py-3 text-gray-400">{r.interval || '—'}</td>
                          <td className="px-4 py-3"><StatusPill done={r.done}/></td>
                          <td className="max-w-[220px] truncate px-4 py-3 text-xs text-gray-500">{r.notes || '—'}</td>
                        </tr>
                        );
                      })}
                      {filtered.length === 0 && (
                        <tr><td colSpan={6} className="py-14 text-center text-xs text-gray-500">No records found</td></tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {/* ─ CHARTS ─ */}
            {activeTab === 'charts' && (
              <div className="grid gap-6 lg:grid-cols-2">
                <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Completion by Item</h3>
                  <ResponsiveContainer width="100%" height={220}>
                    <LineChart data={timelineData}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10"/>
                      <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 10 }} axisLine={false} tickLine={false}/>
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 10 }} axisLine={false} tickLine={false} domain={[0, 1]} ticks={[0, 1]}/>
                      <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}/>
                      <Line type="step" dataKey="Done" stroke="#22c55e" strokeWidth={2} dot={{ fill: '#22c55e', r: 3 }}/>
                    </LineChart>
                  </ResponsiveContainer>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Status Breakdown</h3>
                  <ResponsiveContainer width="100%" height={220}>
                    <BarChart data={statusDist} layout="vertical">
                      <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10"/>
                      <XAxis type="number" tick={{ fill: '#9ca3af', fontSize: 10 }} axisLine={false} tickLine={false}/>
                      <YAxis dataKey="status" type="category" tick={{ fill: '#9ca3af', fontSize: 10 }} axisLine={false} tickLine={false} width={80}/>
                      <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}/>
                      <Bar dataKey="count" radius={[0, 4, 4, 0]}>
                        {statusDist.map(d => <Cell key={d.status} fill={doneColor(d.status)}/>)}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>

                <div className="col-span-full rounded-2xl border border-white/10 bg-white/5 p-5">
                  <h3 className="mb-4 text-sm font-semibold text-gray-300">Done vs Pending per Vessel</h3>
                  <ResponsiveContainer width="100%" height={200}>
                    <BarChart data={vesselStatus}>
                      <CartesianGrid strokeDasharray="3 3" stroke="#ffffff10"/>
                      <XAxis dataKey="name" tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false}/>
                      <YAxis tick={{ fill: '#9ca3af', fontSize: 11 }} axisLine={false} tickLine={false}/>
                      <Tooltip contentStyle={{ background: '#1f2937', border: '1px solid #374151', borderRadius: 8, fontSize: 12 }}/>
                      <Legend wrapperStyle={{ fontSize: 12, color: '#9ca3af' }}/>
                      <Bar dataKey="Done"    stackId="a" fill="#22c55e" radius={[0,0,0,0]}/>
                      <Bar dataKey="Pending" stackId="a" fill="#ef4444" radius={[4,4,0,0]}/>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* ── Footer ── */}
      <div className="flex flex-shrink-0 items-center justify-between border-t border-white/10 bg-gray-900/60 px-5 py-2.5 text-xs text-gray-500">
        <span>Live sync every {POLL_INTERVAL / 1000}s · New rows from Google Sheets appear automatically</span>
        <div className="flex items-center gap-4">
          <a href={SHEETS_URL} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 text-emerald-400 hover:underline">
            <SheetsIcon /> Open Source Sheet →
          </a>
          <a href={`https://www.taskade.com/d/${PROJECT_ID}`} target="_blank" rel="noopener noreferrer" className="text-sky-400 hover:underline">
            View Project →
          </a>
        </div>
      </div>
    </div>
  );
}
