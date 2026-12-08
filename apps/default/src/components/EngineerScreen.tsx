import * as React from 'react';
import { useState, useEffect, useCallback } from 'react';
import Dashboard from '@/components/Dashboard';

// ─── Types ───────────────────────────────────────────────────────────────────

interface KbNode {
  id: string;
  parentId: string | null;
  fieldValues: Record<string, string | undefined>;
}

interface MaintenanceItem {
  id: string;
  title: string;
  vessel: string;
  system: string;
  interval: string;
  priority: string;
  notes: string;
}

// ─── Constants ───────────────────────────────────────────────────────────────

const KB_PROJECT_ID = 'sGHjQGg8mTJmswkS';
const API_BASE = '/api/taskade';

const VESSEL_COLORS: Record<string, string> = {
  Calypso: '#0ea5e9',
  Quicksilver: '#8b5cf6',
  Malolo: '#f59e0b',
  'All Vessels': '#6b7280',
};

const PRIORITY_COLORS: Record<string, string> = {
  Critical: '#ef4444',
  High: '#f97316',
  Medium: '#f59e0b',
  Low: '#22c55e',
};

const SYSTEM_ICONS: Record<string, React.ReactNode> = {
  Engine: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="2" y="7" width="20" height="14" rx="2"/><path d="M16 3h-2M10 3H8M6 7V3M18 7V3"/></svg>,
  Electrical: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>,
  Fuel: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 22V8l7-6 7 6v14"/><rect x="8" y="12" width="6" height="10"/></svg>,
  Cooling: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 2v20M2 12h20M5 5l14 14M19 5 5 19"/></svg>,
  'Bilge / Pumps': <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 14h16M4 10h16M4 6h16"/></svg>,
  'Safety Equipment': <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>,
  'Hull & Deck': <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 17l4-8 4 4 4-8 4 12H3z"/></svg>,
  'Navigation / Electronics': <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76"/></svg>,
  'Steering & Hydraulics': <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="3"/><line x1="12" y1="2" x2="12" y2="9"/><line x1="12" y1="15" x2="12" y2="22"/><line x1="2" y1="12" x2="9" y2="12"/><line x1="15" y1="12" x2="22" y2="12"/></svg>,
  Plumbing: <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M5 8h14M5 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4M19 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4M5 8v10a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8"/></svg>,
};

const INTERVAL_ORDER: Record<string, number> = {
  Daily: 0, Weekly: 1, Monthly: 2, 'Quarterly (90 days)': 3,
  'Bi-Annual (180 days)': 4, Annual: 5, 'As Needed': 6,
};

// ─── Field value resolver ─────────────────────────────────────────────────────

function resolveSelect(raw: string | undefined, map: Record<string, string>): string {
  if (!raw) return '';
  return map[raw] ?? raw;
}

const VESSEL_MAP: Record<string, string> = {
  calypso: 'Calypso', quicksilver: 'Quicksilver', malolo: 'Malolo', all: 'All Vessels',
};
const SYSTEM_MAP: Record<string, string> = {
  engine: 'Engine', electrical: 'Electrical', fuel: 'Fuel', cooling: 'Cooling',
  bilge: 'Bilge / Pumps', safety: 'Safety Equipment', hull: 'Hull & Deck',
  nav: 'Navigation / Electronics', steering: 'Steering & Hydraulics', plumbing: 'Plumbing',
};
const INTERVAL_MAP: Record<string, string> = {
  daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', quarterly: 'Quarterly (90 days)',
  biannual: 'Bi-Annual (180 days)', annual: 'Annual', asneeded: 'As Needed',
};
const PRIORITY_MAP: Record<string, string> = {
  critical: 'Critical', high: 'High', medium: 'Medium', low: 'Low',
};

function parseKbNode(node: KbNode): MaintenanceItem | null {
  const title = node.fieldValues['/text'];
  if (!title || title.trim() === '') return null;
  const vessel = resolveSelect(node.fieldValues['/attributes/@vssl1'], VESSEL_MAP);
  if (!vessel) return null;
  return {
    id: node.id,
    title,
    vessel,
    system: resolveSelect(node.fieldValues['/attributes/@sys01'], SYSTEM_MAP),
    interval: resolveSelect(node.fieldValues['/attributes/@int01'], INTERVAL_MAP),
    priority: resolveSelect(node.fieldValues['/attributes/@pri01'], PRIORITY_MAP),
    notes: node.fieldValues['/attributes/@notes'] ?? '',
  };
}

// ─── Sub-components ───────────────────────────────────────────────────────────

function PriorityDot({ priority }: { priority: string }) {
  const color = PRIORITY_COLORS[priority] ?? '#6b7280';
  return (
    <span
      className="inline-block h-2 w-2 rounded-full shrink-0"
      style={{ background: color }}
    />
  );
}

function VesselBadge({ vessel }: { vessel: string }) {
  const color = VESSEL_COLORS[vessel] ?? '#6b7280';
  return (
    <span
      className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide"
      style={{ background: color + '22', color, border: `1px solid ${color}44` }}
    >
      {vessel}
    </span>
  );
}

function KbItemCard({ item, onClick }: { item: MaintenanceItem; onClick: () => void }) {
  const sysIcon = SYSTEM_ICONS[item.system];
  const priorityColor = PRIORITY_COLORS[item.priority] ?? '#6b7280';
  return (
    <button
      onClick={onClick}
      className="w-full text-left rounded-xl border border-white/[0.07] bg-white/[0.03] p-3.5 transition-all duration-150 hover:border-white/[0.13] hover:bg-white/[0.06] active:scale-[0.99]"
    >
      <div className="flex items-start gap-2.5">
        <PriorityDot priority={item.priority} />
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-white/90 leading-snug">{item.title}</p>
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <VesselBadge vessel={item.vessel} />
            {item.system && (
              <span className="flex items-center gap-1 rounded-full bg-white/[0.06] px-2 py-0.5 text-[10px] text-white/50">
                <span style={{ color: '#94a3b8' }}>{sysIcon}</span>
                {item.system}
              </span>
            )}
            {item.interval && (
              <span className="rounded-full bg-white/[0.04] px-2 py-0.5 text-[10px] text-white/35 border border-white/[0.05]">
                {item.interval}
              </span>
            )}
          </div>
        </div>
        <span
          className="shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold uppercase"
          style={{ background: priorityColor + '20', color: priorityColor }}
        >
          {item.priority}
        </span>
      </div>
    </button>
  );
}


// ─── Detail Modal ─────────────────────────────────────────────────────────────

function KbDetailModal({ item, onClose }: { item: MaintenanceItem; onClose: () => void }) {
  const priorityColor = PRIORITY_COLORS[item.priority] ?? '#6b7280';
  const vesselColor = VESSEL_COLORS[item.vessel] ?? '#6b7280';
  const sysIcon = SYSTEM_ICONS[item.system];

  return (
    <div
      className="fixed inset-0 z-[9999] flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center"
      onClick={onClose}
    >
      <div
        className="w-full max-w-sm rounded-t-3xl border border-white/10 bg-[#0b1a30] px-5 pb-8 pt-5 shadow-2xl sm:rounded-2xl"
        onClick={e => e.stopPropagation()}
      >
        {/* Handle */}
        <div className="mx-auto mb-4 h-1 w-10 rounded-full bg-white/10 sm:hidden" />

        {/* Priority + close */}
        <div className="mb-4 flex items-center justify-between">
          <span
            className="rounded-full px-3 py-1 text-[11px] font-bold uppercase tracking-wider"
            style={{ background: priorityColor + '25', color: priorityColor, border: `1px solid ${priorityColor}40` }}
          >
            {item.priority}
          </span>
          <button
            onClick={onClose}
            className="rounded-full p-1.5 text-white/30 hover:bg-white/10 hover:text-white/70 transition-colors"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>

        {/* Title */}
        <h2 className="mb-4 text-base font-bold text-white leading-snug">{item.title}</h2>

        {/* Meta grid */}
        <div className="mb-4 grid grid-cols-2 gap-2">
          {[
            { label: 'Vessel', value: item.vessel, color: vesselColor },
            { label: 'System', value: item.system, color: '#94a3b8', icon: sysIcon },
            { label: 'Interval', value: item.interval, color: '#94a3b8' },
          ].map(({ label, value, color, icon }) => value ? (
            <div key={label} className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-3">
              <p className="text-[10px] font-semibold uppercase tracking-widest text-white/30 mb-1">{label}</p>
              <div className="flex items-center gap-1.5">
                {icon && <span style={{ color }}>{icon}</span>}
                <p className="text-[13px] font-semibold" style={{ color }}>{value}</p>
              </div>
            </div>
          ) : null)}
        </div>

        {/* Notes */}
        {item.notes && (
          <div className="rounded-xl border border-sky-700/30 bg-sky-950/30 p-3">
            <p className="mb-1 text-[10px] font-semibold uppercase tracking-widest text-sky-500/60">Notes / Specs</p>
            <p className="text-[12px] text-sky-200/80 leading-relaxed">{item.notes}</p>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Engineer Screen ──────────────────────────────────────────────────────────

type EngTab = 'dashboard' | 'kb';

export function EngineerScreen() {
  const [activeTab, setActiveTab] = useState<EngTab>('dashboard');
  const [items, setItems] = useState<MaintenanceItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [filterVessel, setFilterVessel] = useState<string>('');
  const [filterSystem, setFilterSystem] = useState<string>('');
  const [filterInterval, setFilterInterval] = useState<string>('');
  const [selectedItem, setSelectedItem] = useState<MaintenanceItem | null>(null);

  const fetchKb = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${API_BASE}/projects/${KB_PROJECT_ID}/nodes`);
      const data = await res.json();
      const nodes: KbNode[] = data?.payload?.nodes ?? [];
      const parsed = nodes.map(parseKbNode).filter(Boolean) as MaintenanceItem[];
      setItems(parsed);
    } catch {
      setError('Could not load maintenance knowledge base.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeTab === 'kb') fetchKb();
  }, [activeTab, fetchKb]);

  const vessels = Array.from(new Set(items.map(i => i.vessel))).filter(Boolean).sort();
  const systems = Array.from(new Set(items.map(i => i.system))).filter(Boolean).sort();
  const intervals = Array.from(new Set(items.map(i => i.interval)))
    .filter(Boolean)
    .sort((a, b) => (INTERVAL_ORDER[a] ?? 99) - (INTERVAL_ORDER[b] ?? 99));

  const searchLc = search.toLowerCase();
  const filtered = items.filter(item => {
    if (filterVessel && item.vessel !== filterVessel) return false;
    if (filterSystem && item.system !== filterSystem) return false;
    if (filterInterval && item.interval !== filterInterval) return false;
    if (search && !item.title.toLowerCase().includes(searchLc) && !item.notes.toLowerCase().includes(searchLc)) return false;
    return true;
  });

  // Group by interval for display
  const grouped: Record<string, MaintenanceItem[]> = {};
  filtered.forEach(item => {
    const key = item.interval || 'Other';
    if (!grouped[key]) grouped[key] = [];
    grouped[key].push(item);
  });
  const groupOrder = Object.keys(grouped).sort(
    (a, b) => (INTERVAL_ORDER[a] ?? 99) - (INTERVAL_ORDER[b] ?? 99),
  );

  return (
    <div className="flex flex-col h-full">
      {/* ── Tab Bar ── */}
      <div className="flex shrink-0 gap-1 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-1 mb-4 mx-4 mt-4">
        {([
          { id: 'dashboard', label: 'Maintenance Log', icon: (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M9 21V9"/>
            </svg>
          )},
          { id: 'kb', label: 'Knowledge Base', icon: (
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>
            </svg>
          )},
        ] as { id: EngTab; label: string; icon: React.ReactNode }[]).map(tab => {
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex-1 flex items-center justify-center gap-1.5 rounded-xl py-2 text-[12px] font-semibold transition-all duration-200 ${
                isActive
                  ? 'bg-sky-600 text-white shadow-lg shadow-sky-900/40'
                  : 'text-white/40 hover:text-white/70'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          );
        })}
      </div>

      {/* ── Content ── */}
      <div className="flex-1 overflow-y-auto">
        {activeTab === 'dashboard' && (
          <div className="px-4 pb-8">
            <Dashboard onClose={undefined} embedded />
          </div>
        )}

        {activeTab === 'kb' && (
          <div className="px-4 pb-8 flex flex-col gap-3">
            {/* Search */}
            <div className="relative">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-white/30" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/>
              </svg>
              <input
                type="text"
                placeholder="Search procedures..."
                value={search}
                onChange={e => setSearch(e.target.value)}
                className="w-full rounded-xl border border-white/[0.07] bg-white/[0.03] pl-9 pr-4 py-2.5 text-[13px] text-white placeholder-white/25 outline-none focus:border-sky-600/60 focus:bg-white/[0.05] transition-all"
              />
            </div>

            {/* Filters */}
            <div className="flex gap-2 overflow-x-auto pb-1 scrollbar-none">
              {[
                { label: 'Vessel', value: filterVessel, options: vessels, setter: setFilterVessel },
                { label: 'System', value: filterSystem, options: systems, setter: setFilterSystem },
                { label: 'Interval', value: filterInterval, options: intervals, setter: setFilterInterval },
              ].map(({ label, value, options, setter }) => (
                <select
                  key={label}
                  value={value}
                  onChange={e => setter(e.target.value)}
                  className="shrink-0 rounded-xl border border-white/[0.07] bg-[#091527] px-3 py-2 text-[11px] text-white/60 outline-none focus:border-sky-600/60 transition-all"
                >
                  <option value="">All {label}s</option>
                  {options.map(o => <option key={o} value={o}>{o}</option>)}
                </select>
              ))}
            </div>

            {/* Loading / Error */}
            {loading && (
              <div className="flex flex-col gap-2">
                {[1,2,3,4].map(i => (
                  <div key={i} className="h-20 rounded-xl bg-white/[0.03] animate-pulse" />
                ))}
              </div>
            )}

            {error && (
              <div className="rounded-xl border border-red-700/40 bg-red-950/30 px-4 py-3 text-sm text-red-300">
                {error} <button onClick={fetchKb} className="underline ml-1 text-red-400">Retry</button>
              </div>
            )}

            {!loading && !error && filtered.length === 0 && (
              <div className="py-12 text-center">
                <p className="text-white/30 text-sm">No procedures match your filters.</p>
              </div>
            )}

            {/* Grouped items */}
            {!loading && !error && groupOrder.map(group => (
              <div key={group}>
                <div className="flex items-center gap-2 mb-2 mt-1">
                  <div className="h-px flex-1 bg-white/[0.05]" />
                  <span className="text-[10px] font-bold uppercase tracking-widest text-white/25">{group}</span>
                  <div className="h-px flex-1 bg-white/[0.05]" />
                </div>
                <div className="flex flex-col gap-2">
                  {grouped[group].map(item => (
                    <KbItemCard key={item.id} item={item} onClick={() => setSelectedItem(item)} />
                  ))}
                </div>
              </div>
            ))}

            {/* Summary */}
            {!loading && !error && filtered.length > 0 && (
              <p className="text-center text-[10px] text-white/20 mt-2">
                {filtered.length} procedure{filtered.length !== 1 ? 's' : ''} · tap any item for full details
              </p>
            )}
          </div>
        )}
      </div>

      {/* Detail Modal */}
      {selectedItem && (
        <KbDetailModal item={selectedItem} onClose={() => setSelectedItem(null)} />
      )}
    </div>
  );
}
