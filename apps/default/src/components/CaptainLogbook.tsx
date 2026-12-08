import { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  useLogbookStore,
  BOATS,
  todayStr,
  formatDateDisplay,
  monthKey,
  parseMonthKey,
  monthLabel,
  buildArchives,
  type BoatId,
  type DailyLog,
  type LogStatus,
  type LogbookView,
  type MonthlyArchive,
} from '@/stores/logbookStore';
import { CaptainDailyLog } from '@/components/CaptainDailyLog';

const LOG_PROJECT_ID = 'THbbBmrPZ1bufEFu';

/* ── Helpers ── */

function statusBadge(status: LogStatus): { label: string; bg: string; text: string } {
  switch (status) {
    case 'complete': return { label: 'Complete', bg: 'bg-emerald-500/15', text: 'text-emerald-400' };
    case 'in_progress': return { label: 'In Progress', bg: 'bg-amber-500/15', text: 'text-amber-400' };
    case 'missing': return { label: 'Missing Info', bg: 'bg-red-500/15', text: 'text-red-400' };
    case 'no_trips': return { label: 'No Trips Today', bg: 'bg-slate-500/15', text: 'text-slate-400' };
  }
}

const SECTION_LABELS: { key: keyof DailyLog['sections']; label: string; icon: string }[] = [
  { key: 'crewTrips', label: '1. Crew & Trips', icon: '👥' },
  { key: 'engineRoom', label: '2. Engine Room', icon: '⚙️' },
  { key: 'safetyChecks', label: '3. Safety Checks', icon: '🦺' },
  { key: 'snorkelTripLog', label: '4. Snorkel / Trip Log', icon: '🤿' },
  { key: 'cleaningEndOfDay', label: '5. Cleaning & End of Day', icon: '🧹' },
  { key: 'notesProjects', label: '6. Notes & Projects', icon: '📝' },
  { key: 'captainReview', label: '7. Captain Review & Signature', icon: '✍️' },
];

/* ── Icons ── */
function ShipIcon({ color = '#00A8C6' }: { color?: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 21c.6.5 1.2 1 2.5 1 2 0 2-1 4-1 2 0 2 1 4 1 2 0 2-1 4-1 2 0 2 1 4 1 1.3 0 1.9-.5 2.5-1" />
      <path d="M18.38 8 22 12l-3.62 4H2l2-8h14.38z" />
      <path d="M6 12h3" /><path d="M11 12h3" />
    </svg>
  );
}

function AnchorIcon() {
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="5" r="3" /><line x1="12" y1="22" x2="12" y2="8" />
      <path d="M5 12H2a10 10 0 0 0 20 0h-3" />
    </svg>
  );
}

/* ── Boat Logo Banner Images ── */
const BOAT_LOGOS: Record<string, string> = {
  calypso: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg',
  malolo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg',
  quicksilver: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg',
};

/* ── Boat Cards View (Home Screen) ── */
function BoatCardsView({ onRequireCaptainConfirmation }: { onRequireCaptainConfirmation: () => void }) {
  const today = todayStr();

  return (
    <div className="flex flex-col px-4 py-4">
      <h2
        className="text-sm font-bold uppercase tracking-[0.25em] text-white/60 mb-0.5"
        style={{ fontFamily: 'Fredoka One, sans-serif' }}
      >
        Captain Logbook
      </h2>
      <p className="text-xs text-white/35 mb-4">{formatDateDisplay(today)}</p>

      <div className="flex flex-col gap-3.5">
        {BOATS.map((boat) => {
          const logoSrc = BOAT_LOGOS[boat.id];
          return (
            <button
              key={boat.id}
              onClick={onRequireCaptainConfirmation}
              className="group w-full text-left rounded-2xl border border-border card-wood overflow-hidden transition-all duration-200 active:scale-[0.985]"
            >
              {logoSrc ? (
                <img
                  src={logoSrc}
                  alt={boat.name}
                  className="w-full h-auto object-cover"
                />
              ) : (
                <div
                  className="w-full h-16 flex items-center justify-center gap-2.5"
                  style={{ background: `linear-gradient(135deg, ${boat.hexColor}18, ${boat.hexColor}08)` }}
                >
                  <svg width="28" height="28" viewBox="0 0 24 24" fill="none" stroke={boat.hexColor} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M2 21c.6.5 1.2 1 2.5 1 2 0 2-1 4-1 2 0 2 1 4 1 2 0 2-1 4-1 2 0 2 1 4 1 1.3 0 1.9-.5 2.5-1" />
                    <path d="M18.38 8 22 12l-3.62 4H2l2-8h14.38z" />
                    <path d="M6 12h3" /><path d="M11 12h3" />
                  </svg>
                  <span
                    className="text-base font-bold uppercase tracking-[0.15em]"
                    style={{ color: boat.hexColor, fontFamily: 'Fredoka One, sans-serif' }}
                  >
                    {boat.name}
                  </span>
                </div>
              )}
              <div className="flex items-center justify-between px-4 py-3">
                <span className="text-[12px] font-bold uppercase tracking-[0.12em] wood-crew">
                  Today's Log
                </span>
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="text-muted-foreground/40 group-hover:text-muted-foreground/70 group-hover:translate-x-0.5 transition-all shrink-0">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Boat Selector ── */
function BoatSelector({ selectedBoat, onSelect }: { selectedBoat: BoatId; onSelect: (id: BoatId) => void }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = BOATS.find((b) => b.id === selectedBoat)!;

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, []);

  return (
    <div ref={ref} className="relative">
      <button
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-bold uppercase tracking-wider transition-colors"
        style={{ background: `${current.hexColor}15`, border: `1px solid ${current.hexColor}30`, color: current.hexColor }}
      >
        <ShipIcon color={current.hexColor} />
        {current.name}
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" className={`transition-transform ${open ? 'rotate-180' : ''}`}>
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {open && (
        <div
          className="absolute left-0 top-full z-50 mt-1 w-48 overflow-hidden rounded-xl shadow-xl"
          style={{ background: '#0a1628', border: '1px solid rgba(255,255,255,0.1)' }}
        >
          <button
            onClick={() => { onSelect('calypso' as BoatId); setOpen(false); }}
            className="flex w-full items-center gap-3 px-4 py-3 text-xs font-semibold text-cyan-400 hover:bg-cyan-500/10 transition-colors"
          >
            <ShipIcon color="#00A8C6" /> Calypso
          </button>
          <button
            onClick={() => { onSelect('malolo' as BoatId); setOpen(false); }}
            className="flex w-full items-center gap-3 px-4 py-3 text-xs font-semibold text-emerald-400 hover:bg-emerald-500/10 transition-colors"
            style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}
          >
            <ShipIcon color="#34d399" /> Malolo
          </button>
          <button
            onClick={() => { onSelect('quicksilver' as BoatId); setOpen(false); }}
            className="flex w-full items-center gap-3 px-4 py-3 text-xs font-semibold text-violet-400 hover:bg-violet-500/10 transition-colors"
            style={{ borderTop: '1px solid rgba(255,255,255,0.05)' }}
          >
            <ShipIcon color="#a78bfa" /> Quicksilver
          </button>
        </div>
      )}
    </div>
  );
}

/* ── Daily Log Form ── */
function DailyLogForm({ boatId }: { boatId: BoatId }) {
  const today = todayStr();
  const boat = BOATS.find((b) => b.id === boatId)!;
  const { logs, upsertLog, updateLogSection } = useLogbookStore();
  const log = logs.find((l) => l.boatId === boatId && l.date === today);
  const [activeSection, setActiveSection] = useState(0);

  // Auto-create empty log on mount if none exists
  useEffect(() => {
    if (!log) {
      const newLog: DailyLog = {
        id: `${boatId}-${today}`,
        boatId,
        date: today,
        status: 'no_trips',
        captain: '',
        crew: '',
        trips: 0,
        pax: 0,
        openIssues: 0,
        lastUpdated: new Date().toISOString(),
        syncStatus: 'live',
        sections: {
          crewTrips: '',
          engineRoom: '',
          safetyChecks: '',
          snorkelTripLog: '',
          cleaningEndOfDay: '',
          notesProjects: '',
          captainReview: '',
        },
      };
      upsertLog(newLog);
    }
  }, [boatId, today, log, upsertLog]);

  const active = SECTION_LABELS[activeSection];

  const handleSectionChange = (value: string) => {
    if (log) {
      updateLogSection(log.id, active.key, value);
    }
  };

  const currentValue = log?.sections[active.key] ?? '';

  return (
    <div className="flex flex-col" style={{ minHeight: 'calc(100vh - 200px)' }}>
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-3">
        <div>
          <span className="text-xs text-white/40">{formatDateDisplay(today)}</span>
          <h3 className="text-sm font-bold uppercase tracking-wide mt-0.5" style={{ color: boat.hexColor, fontFamily: 'Fredoka One, sans-serif' }}>
            {boat.name} Daily Log
          </h3>
        </div>
        {log && (
          <span className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold ${statusBadge(log.status).bg} ${statusBadge(log.status).text}`}>
            {statusBadge(log.status).label}
          </span>
        )}
      </div>

      {/* Section tabs */}
      <div className="flex gap-1 overflow-x-auto px-4 pb-3" style={{ scrollbarWidth: 'none' }}>
        {SECTION_LABELS.map((s, i) => {
          const isActive = i === activeSection;
          const isComplete = log && log.sections[s.key] && log.sections[s.key].trim().length > 0;
          return (
            <button
              key={s.key}
              onClick={() => setActiveSection(i)}
              className={`flex shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition-all ${
                isActive
                  ? 'text-white'
                  : isComplete
                  ? 'text-white/60'
                  : 'text-white/30'
              }`}
              style={{
                background: isActive ? `${boat.hexColor}25` : 'transparent',
                border: `1px solid ${isActive ? boat.hexColor + '40' : 'transparent'}`,
              }}
            >
              <span className="text-xs">{s.icon}</span>
              <span className="hidden sm:inline">{i + 1}</span>
              {isComplete && !isActive && (
                <span className="ml-0.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
              )}
            </button>
          );
        })}
      </div>

      {/* Section content */}
      <div className="flex-1 px-4">
        <div className="mb-3 flex items-center gap-2">
          <span className="text-lg">{active.icon}</span>
          <span className="text-sm font-bold text-white/90">{active.label}</span>
        </div>
        <textarea
          value={currentValue}
          onChange={(e) => handleSectionChange(e.target.value)}
          placeholder={`Enter ${active.label.toLowerCase()} details for ${boat.name}...`}
          className="w-full rounded-xl border bg-transparent px-4 py-3 text-sm text-white/80 placeholder:text-white/20 focus:outline-none focus:ring-1 resize-none"
          style={{
            minHeight: '40vh',
            borderColor: `${boat.hexColor}25`,
            background: `${boat.hexColor}05`,
          }}
          rows={12}
        />
      </div>

      {/* Navigator */}
      <div className="flex items-center justify-between px-4 py-3" style={{ borderTop: `1px solid ${boat.hexColor}15` }}>
        <button
          onClick={() => setActiveSection((s) => Math.max(0, s - 1))}
          disabled={activeSection === 0}
          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white/40 transition-colors hover:text-white disabled:opacity-30"
        >
          ← Prev
        </button>
        <span className="text-[10px] text-white/25">
          {activeSection + 1} / {SECTION_LABELS.length}
        </span>
        <button
          onClick={() => setActiveSection((s) => Math.min(SECTION_LABELS.length - 1, s + 1))}
          disabled={activeSection === SECTION_LABELS.length - 1}
          className="rounded-lg px-3 py-1.5 text-xs font-semibold text-white/40 transition-colors hover:text-white disabled:opacity-30"
        >
          Next →
        </button>
      </div>
    </div>
  );
}

/* ── Archive View ── */

function ArchiveView({ onBack }: { onBack: () => void }) {
  const { logs, archivedMonths, archiveMonth, unarchiveMonth, isMonthArchived } = useLogbookStore();
  const [selectedYear, setSelectedYear] = useState(new Date().getFullYear());
  const [confirmingKey, setConfirmingKey] = useState<string | null>(null);

  const rawArchives = useMemo(() => {
    const list = buildArchives(logs);
    const map: Record<string, MonthlyArchive> = {};
    for (const a of list) map[a.key] = a;
    for (const k of archivedMonths) {
      const { year, month } = parseMonthKey(k);
      if (!map[k]) map[k] = { key: k, boatId: 'calypso', month, year, logCount: 0, archivedAt: new Date().toISOString() };
    }
    return Object.values(map).sort((a, b) => {
      if (a.year !== b.year) return b.year - a.year;
      return b.month - a.month;
    });
  }, [logs, archivedMonths]);

  const years = useMemo(() => {
    const set = new Set(rawArchives.map((a) => a.year).concat(new Date().getFullYear()));
    return Array.from(set).sort((a, b) => b - a);
  }, [rawArchives]);

  const filtered = useMemo(
    () => rawArchives.filter((a) => a.year === selectedYear),
    [rawArchives, selectedYear],
  );

  const active = filtered.filter((a) => !isMonthArchived(a.key));
  const archived = filtered.filter((a) => isMonthArchived(a.key));

  const handleArchive = (key: string) => {
    setConfirmingKey(key);
    setTimeout(() => setConfirmingKey(null), 3000);
  };

  const confirmArchive = (key: string) => {
    archiveMonth(key);
    setConfirmingKey(null);
  };

  const MonthCard = ({ archive, isArchived }: { archive: MonthlyArchive; isArchived: boolean }) => {
    const boat = BOATS.find((b) => b.id === archive.boatId) ?? BOATS[0];
    const label = monthLabel(archive.year, archive.month);
    return (
      <div
        className="flex items-center justify-between rounded-xl px-4 py-3.5 transition-all"
        style={{
          background: isArchived ? 'rgba(255,255,255,0.03)' : `${boat.hexColor}08`,
          border: `1px solid ${isArchived ? 'rgba(255,255,255,0.06)' : boat.hexColor + '25'}`,
        }}
      >
        <div className="flex items-center gap-3">
          <div
            className="flex h-9 w-9 items-center justify-center rounded-lg text-[10px] font-bold uppercase"
            style={{ background: `${boat.hexColor}15`, color: boat.hexColor }}
          >
            {String(archive.month).padStart(2, '0')}
          </div>
          <div>
            <p className="text-sm font-semibold text-white/90">{label}</p>
            <p className="text-[10px] text-white/35">
              {boat.name} · {archive.logCount} log{archive.logCount !== 1 ? 's' : ''}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {isArchived ? (
            <button
              onClick={() => unarchiveMonth(archive.key)}
              className="rounded-lg px-3 py-1.5 text-[10px] font-semibold text-slate-400 hover:text-white transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.1)' }}
            >
              Restore
            </button>
          ) : confirmingKey === archive.key ? (
            <div className="flex items-center gap-1">
              <button
                onClick={() => confirmArchive(archive.key)}
                className="rounded-lg bg-red-500/20 px-3 py-1.5 text-[10px] font-bold text-red-400 transition-colors hover:bg-red-500/30"
                style={{ border: '1px solid rgba(248,113,113,0.3)' }}
              >
                Confirm
              </button>
              <button
                onClick={() => setConfirmingKey(null)}
                className="rounded-lg px-2 py-1.5 text-[10px] font-semibold text-slate-400"
              >
                ✕
              </button>
            </div>
          ) : (
            <button
              onClick={() => handleArchive(archive.key)}
              className="rounded-lg px-3 py-1.5 text-[10px] font-semibold text-slate-400 hover:text-amber-400 transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.08)' }}
            >
              Archive
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <button
          onClick={onBack}
          aria-label="Back to the logbook"
          className="frogos-nav-hit flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-sm font-bold text-white/80 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span className="whitespace-nowrap">Back</span>
        </button>
        <h3 className="min-w-0 truncate text-xs font-bold uppercase tracking-[0.25em] text-white/50">Archive</h3>
        <div className="w-16 shrink-0" />
      </div>

      {/* Year picker */}
      <div className="flex gap-1 overflow-x-auto px-4 py-3" style={{ scrollbarWidth: 'none' }}>
        {years.map((y) => (
          <button
            key={y}
            onClick={() => setSelectedYear(y)}
            className={`shrink-0 rounded-lg px-3 py-1.5 text-xs font-semibold transition-all ${
              y === selectedYear ? 'bg-white/10 text-white' : 'text-white/30 hover:text-white/60'
            }`}
          >
            {y}
          </button>
        ))}
      </div>

      <div className="flex-1 overflow-y-auto px-4 pb-8 space-y-5">
        {/* Active months */}
        {active.length > 0 && (
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/25">Active</p>
            <div className="space-y-2">
              {active.map((a) => (
                <MonthCard key={a.key} archive={a} isArchived={false} />
              ))}
            </div>
          </div>
        )}

        {/* Archived months */}
        {archived.length > 0 && (
          <div>
            <p className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-white/25">Archived</p>
            <div className="space-y-2">
              {archived.map((a) => (
                <MonthCard key={a.key} archive={a} isArchived={true} />
              ))}
            </div>
          </div>
        )}

        {filtered.length === 0 && (
          <div className="flex flex-col items-center justify-center py-16 text-center">
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1" className="mb-3 text-white/10">
              <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
              <polyline points="14 2 14 8 20 8" />
              <line x1="16" y1="13" x2="8" y2="13" />
              <line x1="16" y1="17" x2="8" y2="17" />
              <polyline points="10 9 9 9 8 9" />
            </svg>
            <p className="text-sm font-medium text-white/20">No records for {selectedYear}</p>
            <p className="mt-1 text-[11px] text-white/10">Complete daily logs to build your archive</p>
          </div>
        )}
      </div>
    </div>
  );
}

/* ── Main Captain Logbook ── */
export function CaptainLogbook({ onBack, onRequireCaptainConfirmation, initialBoatId, initialDate, initialCaptainName }: {
  onBack: () => void;
  onRequireCaptainConfirmation: () => void;
  initialBoatId?: BoatId;
  initialDate?: string;
  initialCaptainName?: string;
}) {
  const { view, selectedBoat, setView, selectBoat } = useLogbookStore();

  /* Navigate to a specific boat's daily log when opened from library */
  useEffect(() => {
    if (initialBoatId) {
      selectBoat(initialBoatId);
    }
  }, [initialBoatId, selectBoat]);

  const handleBack = () => {
    if (view === 'daily_log') {
      onRequireCaptainConfirmation();
      return;
    }
    if (view === 'archive') {
      setView('boats');
      return;
    }
    onBack();
  };

  const handleBoatSelect = (boatId: BoatId) => {
    selectBoat(boatId);
  };

  if (view === 'archive') {
    return (
      <div style={{ minHeight: '100%', background: '#000000', colorScheme: 'dark' }}>
        <ArchiveView onBack={() => setView('boats')} />
      </div>
    );
  }

  return (
    <div className="flex h-full flex-col" style={{ background: '#000000', colorScheme: 'dark' }}>
      {/* Top bar */}
      <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid rgba(255,255,255,0.06)' }}>
        <button
          onClick={handleBack}
          aria-label={view === 'daily_log' ? 'Back to all boats' : 'Exit to the Frog OS dashboard'}
          className="frogos-nav-hit flex shrink-0 items-center gap-1.5 rounded-xl border border-white/15 px-3 text-sm font-bold text-white/75 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <polyline points="15 18 9 12 15 6" />
          </svg>
          <span className="whitespace-nowrap">{view === 'daily_log' ? 'Back' : 'Exit'}</span>
        </button>

        {view === 'daily_log' && selectedBoat && (
          <BoatSelector selectedBoat={selectedBoat} onSelect={handleBoatSelect} />
        )}

        <div className="flex items-center gap-2">
          {/* Archive button */}
          {view === 'boats' && (
            <button
              onClick={() => setView('archive')}
              className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-white/35 hover:text-white/70 transition-colors"
              style={{ border: '1px solid rgba(255,255,255,0.08)' }}
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="21 8 21 21 3 21 3 8" />
                <rect x="1" y="3" width="22" height="5" />
                <line x1="10" y1="12" x2="14" y2="12" />
              </svg>
              Archive
            </button>
          )}
          <AnchorIcon />
          <span className="text-[10px] font-bold uppercase tracking-[0.3em] text-white/20">Logbook</span>
        </div>
      </div>

      {/* Content */}
      {view === 'boats' && <BoatCardsView onRequireCaptainConfirmation={onRequireCaptainConfirmation} />}
      {view === 'daily_log' && selectedBoat && <CaptainDailyLog boatId={selectedBoat} onBack={onRequireCaptainConfirmation} initialDate={initialDate} initialCaptainName={initialCaptainName} />}
    </div>
  );
}
