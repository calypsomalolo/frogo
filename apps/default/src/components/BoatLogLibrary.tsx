import { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useLogbookStore, type BoatId, type DailyLog, BOATS } from '@/stores/logbookStore';
import { loadLog, syncOfflineLogs } from '@/lib/captainLogDB';
import { loadAllIncidentReports, syncCaptainLogsIndependent } from '@/lib/logLibraryCloud';
import { cloudToDailyLog, mergeCloudLogIntoStore } from '@/lib/captainLogRecord';
import { generatePrintHtml, BOAT_INFO as CAPTAIN_BOAT_INFO } from '@/components/CaptainDailyLog';
import { saveReport, loadAllReports, loadReport, deleteReport, buildIncidentHtml, emptyReport, loadFolderReports, loadFolderWorkRestHistories, buildIncidentFolderTitle, isWitnessStatement, type IncidentReport } from '@/lib/incidentReportDB';
import { renderStoredFinalVersion } from '@/lib/incidentFinalHtml';
import type { WorkRestHistory } from '@/lib/workRestHistory';
import { IncidentReportForm } from '@/components/IncidentReportForm';
import { IncidentFolderSummary } from '@/components/IncidentFolderSummary';
import { IncidentFolderLockedViewer } from '@/components/IncidentFolderLockedViewer';
import { NewIncidentStart } from '@/components/NewIncidentStart';
import type { IncidentFolderHandle } from '@/lib/incidentReportDB';
import { SafetyDrillsLibrary } from '@/components/SafetyDrillsLog';
import { QuarterlyDrillsLibrary } from '@/components/QuarterlyDrillsLog';
import { SafetyComplianceLibrary } from '@/components/SafetyComplianceLibrary';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const MONTH_NAMES = ['January','February','March','April','May','June','July','August','September','October','November','December'];

/* Mobile library palette — warm paper white, charcoal ink, gold only as an accent */
const PAPER = '#FBF7EF';
const SURFACE = '#FFFDF9';
const INK = '#22201D';
const INK_SOFT = '#5F594F';
const INK_FAINT = 'rgba(95,89,79,0.85)';
const HAIRLINE = 'rgba(34,32,29,0.10)';
const GOLD = '#B58A3C';
const GREEN = '#1B4D3E';
const PURPLE = '#5B4B8A';
const RUST = '#8F4526';

interface BoatConfig {
  name: string;
  label: string;
  logo: string;
  color: string;
  folderId: string;
  glowColor: string;
  boatId: BoatId;
}

const BOATS: BoatConfig[] = [
  { name: 'CALYPSO', label: 'Calypso', logo: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg', color: '#00A8C6', folderId: '1sV6X3BOxspviPSpqFgHaoz1F5tJOWG1M', glowColor: 'rgba(0,168,198,0.12)', boatId: 'calypso' },
  { name: 'MALOLO', label: 'Malolo', logo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg', color: '#34d399', folderId: '1qAXh3dP922aOWKqKSnrVaEYAwxUte9er', glowColor: 'rgba(52,211,153,0.12)', boatId: 'malolo' },
  { name: 'QUICKSILVER', label: 'Quicksilver', logo: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg', color: '#a78bfa', folderId: '1RxUnl20h-nr1-Z2K9O7WUJVGXEqoFGK5', glowColor: 'rgba(167,139,250,0.12)', boatId: 'quicksilver' },
];

function formatLogDate(date: string) {
  return new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

/* Hawaii Standard Time, regardless of the operator's device timezone. Captain's Log
   dates stay date-only strings; only this "last synced" timestamp is rendered in HST. */
function formatHst(date: Date): string {
  return date.toLocaleString('en-US', {
    timeZone: 'Pacific/Honolulu',
    month: 'short',
    day: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}

/* ── Shared card shell — month cards and record cards share one shape ── */

function CardTile({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span
      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl"
      style={{ background: `${color}14`, border: `1px solid ${color}33`, color }}
    >
      {children}
    </span>
  );
}

function SectionLabel({ text }: { text: string }) {
  return (
    <p className="mb-2.5 px-1 text-[12px] font-bold uppercase" style={{ color: INK_SOFT, letterSpacing: '0.04em' }}>
      {text}
    </p>
  );
}

function LibraryCard({ tile, title, line1, line2, logo, ariaLabel, onOpen }: {
  tile: React.ReactNode;
  title: string;
  line1: string;
  line2?: string;
  logo: string;
  ariaLabel: string;
  onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={ariaLabel}
      className="flex min-h-[84px] w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition-transform active:scale-[0.99]"
      style={{ background: SURFACE, border: `1px solid ${HAIRLINE}`, boxShadow: '0 1px 2px rgba(34,32,29,0.06)' }}
    >
      {tile}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-bold leading-tight" style={{ color: INK }}>{title}</span>
        <span className="mt-1 block truncate text-[13px] font-semibold" style={{ color: INK_SOFT }}>{line1}</span>
        {line2 ? (
          <span className="mt-0.5 block truncate text-[12px]" style={{ color: INK_FAINT }}>{line2}</span>
        ) : null}
      </span>
      <img
        src={logo}
        alt=""
        className="h-8 w-8 shrink-0 rounded-full object-cover"
        style={{ border: `1px solid ${GOLD}59` }}
      />
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

/* ── Safety Inspection card ── */

function SafetyDrillsSection({ boat, onOpen }: { boat: BoatConfig; onOpen: () => void }) {
  return (
    <LibraryCard
      onOpen={onOpen}
      logo={boat.logo}
      ariaLabel={`Open Safety Inspections for ${boat.label}`}
      tile={
        <CardTile color={GREEN}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M20 6 9 17l-5-5" />
          </svg>
        </CardTile>
      }
      title="Safety Inspections"
      line1={`${boat.label} · monthly`}
      line2="Due each month"
    />
  );
}

/* ── Quarterly Drills card ── */

function QuarterlyDrillsSection({ boat, onOpen }: { boat: BoatConfig; onOpen: () => void }) {
  return (
    <LibraryCard
      onOpen={onOpen}
      logo={boat.logo}
      ariaLabel={`Open Quarterly Drills for ${boat.label}`}
      tile={
        <CardTile color={PURPLE}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
            <circle cx="12" cy="12" r="9" />
            <polyline points="12 7 12 12 16 14" />
          </svg>
        </CardTile>
      }
      title="Quarterly Drills"
      line1={`${boat.label} · four times a year`}
      line2="Jan · Apr · Jul · Oct"
    />
  );
}

/* ── Incident Reports card ── */

function IncidentReportsSection({ boat, onOpen }: { boat: BoatConfig; onOpen: () => void }) {
  const [count, setCount] = useState(0);

  useEffect(() => {
    let cancelled = false;
    loadAllReports(boat.name).then((r) => {
      if (!cancelled) setCount(r.length);
    });
    return () => { cancelled = true; };
  }, [boat.name]);

  return (
    <LibraryCard
      onOpen={onOpen}
      logo={boat.logo}
      ariaLabel={`Open Incident Reports for ${boat.label}`}
      tile={
        <CardTile color={RUST}>
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <polyline points="14 2 14 8 20 8" />
            <line x1="12" y1="18" x2="12" y2="12" />
            <line x1="9" y1="15" x2="15" y2="15" />
          </svg>
        </CardTile>
      }
      title="Incident Reports"
      line1={`${count} report${count !== 1 ? 's' : ''} on file`}
      line2={`${boat.label} · injury and incident records`}
    />
  );
}

/* ── Incident Report Viewer (full-screen HTML read-only) ── */

const STATUS_COLORS: Record<string, string> = {
  open: '#f59e0b', investigating: '#3b82f6', resolved: '#34d399', closed: '#9ca3af',
};

function IncidentReportViewer({ report, boat, onClose, onDelete, onEdit }: {
  report: IncidentReport; boat: BoatConfig; onClose: () => void; onDelete: () => void; onEdit: () => void;
}) {
  const html = useMemo(() => buildIncidentHtml(report), [report]);
  const [confirmingDelete, setConfirmingDelete] = useState(false);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const handleExport = useCallback(() => {
    const blob = new Blob([html], { type: 'text/html' });
    const fileName = `IncidentReport_${report.boatName}_${report.incidentDate}_${report.id.slice(0, 8)}.html`;
    const file = new File([blob], fileName, { type: 'text/html' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: `Incident Report - ${report.vessel}` }).catch(() => {});
    } else {
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = fileName; a.click();
      URL.revokeObjectURL(url);
    }
  }, [html, report]);

  /* The official document already stored with this report, if it has been finalized. */
  const storedFinalVersions = report.finalVersions ?? [];
  const finalVersion = storedFinalVersions.length > 0
    ? storedFinalVersions[storedFinalVersions.length - 1]
    : undefined;

  const handleOfficialExport = useCallback(() => {
    if (!finalVersion) return;
    const officialHtml = renderStoredFinalVersion(finalVersion, report);
    const blob = new Blob([officialHtml], { type: 'text/html' });
    const file = new File([blob], finalVersion.fileName, { type: 'text/html' });
    if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({
        files: [file],
        title: `Kahikolu LTD Official Incident Report - ${report.vessel} - ${report.incidentDate} - ${report.injuredName}`,
      }).catch(() => {});
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalVersion.fileName;
    a.click();
    URL.revokeObjectURL(url);
  }, [finalVersion, report]);

  const handleDelete = useCallback(async () => {
    if (!confirmingDelete) { setConfirmingDelete(true); return; }
    await deleteReport(report.boatName, report.id);
    onDelete();
  }, [confirmingDelete, report, onDelete]);

  const statusColor = STATUS_COLORS[report.status] || '#9ca3af';
  const displayTime = report.incidentTime ? `${report.incidentTime} ${report.amPm || ''}` : '';

  return (
    <div className="fixed inset-0 z-[10700] flex flex-col" style={{ background: 'rgba(8,4,2,0.98)' }}>
      <div className="shrink-0 flex items-center justify-between px-4 py-3" style={{ borderBottom: '1px solid rgba(180,150,100,0.12)', background: 'linear-gradient(180deg, rgba(20,10,5,0.98) 0%, rgba(15,8,3,0.94) 100%)' }}>
        <button onClick={onClose} className="flex min-h-12 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-amber-300/80 transition-all hover:bg-amber-900/20 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
          All Reports
        </button>
        <div className="flex items-center gap-2 truncate mx-2">
          <span className="text-sm font-bold tracking-[0.12em] uppercase truncate" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
            {report.vessel} — {new Date(report.incidentDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
          </span>
          {displayTime && <span className="text-[10px] text-[#8B7355]">{displayTime}</span>}
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full shrink-0" style={{ background: `${statusColor}18`, color: statusColor }}>{report.status}</span>
          {report.finalStatus === 'Final' && (
            <span className="shrink-0 rounded-full bg-white px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-slate-900">Final</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {finalVersion && (
            <button
              onClick={handleOfficialExport}
              className="flex min-h-11 items-center gap-1 rounded-lg bg-white/90 px-2.5 py-1.5 text-[10px] font-bold text-slate-900 hover:bg-white active:bg-slate-200 transition-all"
            >
              Official HTML
            </button>
          )}
          <button onClick={onEdit} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-amber-400/60 hover:text-amber-300 active:bg-amber-900/20 transition-all">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
            Edit
          </button>
          <button onClick={handleExport} className="flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold text-emerald-400/60 hover:text-emerald-300 active:bg-emerald-900/20 transition-all">
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
            Export
          </button>
          <button onClick={handleDelete} className={`flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[10px] font-semibold transition-all ${confirmingDelete ? 'bg-red-800/80 text-red-100' : 'text-red-400/50 hover:text-red-400 active:bg-red-900/20'}`}>
            <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="3 6 5 6 21 6" /><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" /></svg>
            {confirmingDelete ? 'Confirm?' : 'Delete'}
          </button>
          {confirmingDelete && (
            <button onClick={() => setConfirmingDelete(false)} className="rounded-lg px-2 py-1.5 text-[10px] font-semibold text-amber-400/50 hover:text-amber-300 active:bg-amber-900/20 transition-all">No</button>
          )}
          <button
            onClick={onClose}
            aria-label="Close this incident report and return to Incident Reports"
            className="ml-1 flex min-h-12 min-w-[76px] items-center justify-center rounded-xl bg-slate-100 px-4 py-2 text-sm font-bold text-slate-900 shadow hover:bg-white active:bg-slate-300 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-500"
          >
            Close
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-hidden">
        <iframe srcDoc={html} className="w-full h-full border-0" title={`Incident Report — ${report.vessel}`} sandbox="allow-same-origin" />
      </div>
    </div>
  );
}



/* ── Incident Reports List Screen ── */

function IncidentReportsScreen({ boat, onClose }: { boat: BoatConfig; onClose: () => void }) {
  const [reports, setReports] = useState<IncidentReport[]>([]);
  const [loading, setLoading] = useState(true);
  const [viewerReport, setViewerReport] = useState<IncidentReport | null>(null);
  const [showNewForm, setShowNewForm] = useState(false);
  const [editReportId, setEditReportId] = useState<string | undefined>(undefined);
  const [refreshKey, setRefreshKey] = useState(0);
  const [summaryReports, setSummaryReports] = useState<IncidentReport[] | null>(null);
  const [summaryIsNew, setSummaryIsNew] = useState(false);
  const [summaryFolderId, setSummaryFolderId] = useState<string | null>(null);
  /* Resolved folders are locked: pressing them opens only the read-only final document. */
  const [lockedFolderReports, setLockedFolderReports] = useState<IncidentReport[] | null>(null);
  const [lockedFolderHistories, setLockedFolderHistories] = useState<WorkRestHistory[]>([]);
  /* Where the crew was before a report opened, so Close puts them back there. */
  const listScrollRef = useRef<HTMLDivElement>(null);
  const listScrollTopRef = useRef(0);
  const returnFolderRef = useRef<string | null>(null);
  /* NEW REPORT collects the injured name + date, then creates a brand-new folder. */
  const [showNewStart, setShowNewStart] = useState(false);
  const [activeFolder, setActiveFolder] = useState<IncidentFolderHandle | null>(null);
  const [folderSeed, setFolderSeed] = useState<
    { injuredName: string; incidentDate: string; folderTitle: string; incidentNumber: number } | undefined
  >(undefined);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadAllReports(boat.name).then((r) => {
      if (!cancelled) { setReports(r); setLoading(false); }
    }).catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => { cancelled = true; };
  }, [boat.name, refreshKey]);

  /**
   * Group every report by its permanent incident folder (same injured party's
   * name + same incident date is always the same folder - see reconcileIncidentFolders,
   * which merges any leftover duplicates before reports are ever loaded here).
   *
   * The folder's own status is the whole point together: it reads Open while any
   * report or witness statement inside it is still open, and only reads Resolved
   * once every one of them has been completed.
   */
  const folders = useMemo(() => {
    const map = new Map<string, IncidentReport[]>();
    for (const r of reports) {
      const key = r.parentIncidentId || r.id;
      const list = map.get(key);
      if (list) list.push(r);
      else map.set(key, [r]);
    }
    return Array.from(map.entries())
      .map(([folderId, list]) => {
        const sorted = [...list].sort((a, b) => (a.savedAt || a.createdAt).localeCompare(b.savedAt || b.createdAt));
        const status: IncidentReport['status'] = sorted.every((r) => r.status === 'resolved') ? 'resolved' : 'open';
        return { folderId, reports: sorted, primary: sorted[0], status };
      })
      .sort((a, b) => (b.primary.createdAt || '').localeCompare(a.primary.createdAt || ''));
  }, [reports]);

  const handleRefresh = () => setRefreshKey((k) => k + 1);
  /* A save keeps the form open so more reports can be added to the same folder. */
  const handleSaved = () => { handleRefresh(); };
  const handleDeleted = () => { setViewerReport(null); handleRefresh(); };

  /**
   * Closing a report returns the crew to the same vessel screen and the same
   * incident folder they opened it from, at the scroll position they left.
   */
  const closeForm = () => {
    setShowNewForm(false);
    setEditReportId(undefined);
    setActiveFolder(null);
    setFolderSeed(undefined);
    const folderToReopen = returnFolderRef.current;
    returnFolderRef.current = null;
    if (folderToReopen) void openFolderSummary(folderToReopen, false);
  };

  /**
   * Opening an existing report for review or edit: its folder comes from the report.
   * A resolved report is locked permanently, so it never opens the editable form -
   * it opens the same read-only final document the folder itself opens into.
   */
  const handleEdit = (reportId: string, returnFolderId?: string) => {
    const target = reports.find((r) => r.id === reportId);
    if (target && target.status === 'resolved' && !isWitnessStatement(target)) {
      /* This one report is permanently locked either way. Only open it inside the
       * whole-folder merged document once every report and witness statement in
       * the folder is resolved - otherwise show just this report's own locked
       * document, so a still-open folder is never presented as fully resolved. */
      const folderId = target.parentIncidentId || target.id;
      const siblings = reports.filter((r) => (r.parentIncidentId || r.id) === folderId);
      const wholeFolderResolved = siblings.every((r) => r.status === 'resolved');
      if (wholeFolderResolved) void openLockedFolder(folderId);
      else setLockedFolderReports([target]);
      return;
    }
    returnFolderRef.current = returnFolderId ?? null;
    setViewerReport(null);
    setSummaryReports(null);
    setActiveFolder(null);
    setFolderSeed(undefined);
    setEditReportId(reportId);
    setShowNewForm(true);
  };

  /* Put the folder list back exactly where it was once every overlay is closed. */
  useEffect(() => {
    if (showNewForm || summaryReports || viewerReport || showNewStart || loading) return;
    const target = listScrollTopRef.current;
    if (target <= 0) return;
    const restore = () => {
      if (listScrollRef.current) listScrollRef.current.scrollTop = target;
    };
    restore();
    const t1 = window.setTimeout(restore, 80);
    const t2 = window.setTimeout(restore, 260);
    return () => { window.clearTimeout(t1); window.clearTimeout(t2); };
  }, [showNewForm, summaryReports, viewerReport, showNewStart, loading, reports.length]);

  /* NEW REPORT always starts a new incident, never joins an existing folder. */
  const handleNewReport = () => {
    setEditReportId(undefined);
    setActiveFolder(null);
    setFolderSeed(undefined);
    setShowNewStart(true);
  };

  const handleFolderCreated = (folder: IncidentFolderHandle, injuredName: string, incidentDate: string) => {
    setShowNewStart(false);
    setActiveFolder(folder);
    setFolderSeed({
      injuredName,
      incidentDate,
      folderTitle: folder.title,
      incidentNumber: folder.incidentNumber,
    });
    setEditReportId(undefined);
    setShowNewForm(true);
    handleRefresh();
  };

  /* Opens the folder summary with every report currently stored inside it. */
  const openFolderSummary = useCallback(async (folderId: string, justFinished: boolean) => {
    try {
      const stored = await loadFolderReports(folderId);
      setSummaryIsNew(justFinished);
      setSummaryFolderId(folderId);
      setSummaryReports(stored);
    } catch {
      setRefreshKey((k) => k + 1);
    }
  }, []);

  /**
   * A resolved folder is locked: pressing it opens only the read-only final
   * document (Close / Email-Send / Print / Export). It never opens the folder
   * summary's Open/Edit list, so the editable form is unreachable from here.
   */
  const openLockedFolder = useCallback(async (folderId: string) => {
    try {
      const [stored, histories] = await Promise.all([loadFolderReports(folderId), loadFolderWorkRestHistories(folderId)]);
      setLockedFolderReports(stored);
      setLockedFolderHistories(histories);
    } catch {
      setRefreshKey((k) => k + 1);
    }
  }, []);

  /* A folder is "resolved" the same way its badge decides: every report and witness
   * statement inside it - not just one - has to be resolved first. */
  const openFolder = (folderId: string, status: IncidentReport['status']) => {
    if (status === 'resolved') void openLockedFolder(folderId);
    else void openFolderSummary(folderId, false);
  };

  /* ── Frogo library palette: paper-white surface, charcoal text, Frogo green accent, muted gold for small nautical details. ── */
  const INK = '#1C1C1A';
  const INK_MUTED = '#6E6C62';
  const INK_FAINT = '#9B988C';
  const FROGO_GREEN = '#1B8A57';
  const NAUTICAL_GOLD = '#B08D3E';
  const CARD_BORDER = '#E4E1D6';
  const FOLDER_STATUS_STYLES: Record<string, { bg: string; text: string; label: string }> = {
    open: { bg: '#FCE9D2', text: '#B15C0A', label: 'Open' },
    investigating: { bg: '#E1EBFA', text: '#2563A6', label: 'Investigating' },
    resolved: { bg: '#DFF3E7', text: '#157A47', label: 'Resolved' },
    closed: { bg: '#ECEAE3', text: '#6E6C62', label: 'Closed' },
  };

  return (
    <>
      <div className="fixed inset-0 z-[10500] flex flex-col" style={{ background: '#F7F6F1' }}>
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 sm:px-5 py-3.5" style={{ borderBottom: `1px solid ${CARD_BORDER}`, background: '#FFFFFF' }}>
          <button onClick={onClose} className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl px-2.5 py-2 text-xs font-bold transition-colors active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current" style={{ color: INK_MUTED }}>
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            <span>Back</span>
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.18em]" style={{ color: FROGO_GREEN }}>{boat.name}</p>
            <h1 className="truncate text-base font-bold" style={{ color: INK }}>Incident Reports</h1>
            <p className="mt-0.5 text-[11px]" style={{ color: INK_MUTED }}>
              {loading
                ? 'Loading…'
                : `${folders.length} incident folder${folders.length !== 1 ? 's' : ''} · ${reports.length} report${reports.length !== 1 ? 's' : ''}`}
            </p>
          </div>
          <button
            onClick={() => handleNewReport()}
            className="flex min-h-11 items-center gap-1.5 rounded-xl px-3 sm:px-4 py-2.5 text-xs font-bold text-white shadow-sm transition-transform active:scale-[0.97]"
            style={{ background: FROGO_GREEN }}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
            <span className="hidden sm:inline">New Report</span>
            <span className="sm:hidden">New</span>
          </button>
        </div>

        {/* Content */}
        <div
          ref={listScrollRef}
          onScroll={(event) => { listScrollTopRef.current = event.currentTarget.scrollTop; }}
          className="flex-1 overflow-y-auto px-4 py-6"
          style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(27,138,87,0.25) transparent' }}
        >
          {loading ? (
            <div className="flex items-center justify-center h-full">
              <div className="flex flex-col items-center gap-3">
                <div className="w-8 h-8 border-2 rounded-full animate-spin" style={{ borderColor: 'rgba(27,138,87,0.15)', borderTopColor: FROGO_GREEN }} />
                <span className="text-xs" style={{ color: INK_MUTED }}>Loading reports…</span>
              </div>
            </div>
          ) : reports.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={NAUTICAL_GOLD} strokeWidth="1" strokeLinecap="round" className="opacity-50 mb-4">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" /><polyline points="14 2 14 8 20 8" />
              </svg>
              <p className="text-sm font-semibold" style={{ color: INK }}>No incident reports for {boat.name}</p>
              <p className="text-xs mt-1" style={{ color: INK_FAINT }}>Create a new report to document incidents aboard.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 max-w-2xl mx-auto">
              {folders.map(({ folderId, reports: folderReports, primary, status }) => {
                const statusStyle = FOLDER_STATUS_STYLES[status] || { bg: '#ECEAE3', text: INK_MUTED, label: status };
                const displayTime = primary.incidentTime ? `${primary.incidentTime} ${primary.amPm || ''}` : '';
                const dateLabel = new Date(primary.incidentDate + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
                const folderTitle = primary.folderTitle
                  || (primary.injuredName?.trim()
                    ? buildIncidentFolderTitle(primary.injuredName, primary.incidentDate, primary.incidentNumber ?? 1)
                    : `${primary.vessel || primary.boatName} — ${dateLabel}`);
                const creatorName = (primary.reporterName || '').trim();
                return (
                  <button
                    key={folderId}
                    onClick={() => openFolder(folderId, status)}
                    className="w-full rounded-2xl overflow-hidden text-left transition-transform active:scale-[0.98]"
                    style={{
                      background: '#FFFFFF',
                      border: `1px solid ${CARD_BORDER}`,
                      boxShadow: '0 1px 3px rgba(28,28,26,0.07), 0 1px 2px rgba(28,28,26,0.04)',
                    }}
                  >
                    <div className="flex items-center gap-3 px-4 sm:px-5 py-4">
                      <div className="min-w-0 flex-1">
                        <div className="text-[15px] font-bold truncate" style={{ color: INK }}>
                          {folderTitle}
                        </div>
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 mt-1.5">
                          <span className="text-[12px]" style={{ color: INK_MUTED }}>{primary.vessel || primary.boatName}</span>
                          {displayTime && <span className="text-[12px]" style={{ color: INK_MUTED }}>· {displayTime}</span>}
                          {creatorName && <span className="min-w-0 truncate text-[12px]" style={{ color: INK_MUTED }}>· By {creatorName}</span>}
                          <span className="text-[12px]" style={{ color: INK_MUTED }}>· {folderReports.length} report{folderReports.length !== 1 ? 's' : ''}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2.5 shrink-0">
                        <span className="text-[11px] font-bold px-2.5 py-1 rounded-full uppercase tracking-wide" style={{ background: statusStyle.bg, color: statusStyle.text }}>
                          {statusStyle.label}
                        </span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={NAUTICAL_GOLD} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="9 18 15 12 9 6" /></svg>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Incident Folder Summary — every report stored inside one folder */}
      {summaryReports && summaryFolderId && (
        <IncidentFolderSummary
          reports={summaryReports}
          folderId={summaryFolderId}
          showSuccessBanner={summaryIsNew}
          onClose={() => { setSummaryReports(null); setSummaryFolderId(null); handleRefresh(); }}
          onOpenReport={(id) => handleEdit(id, summaryFolderId ?? undefined)}
          onFinalized={() => {
            const finishedFolderId = summaryFolderId;
            setSummaryReports(null);
            setSummaryFolderId(null);
            handleRefresh();
            if (finishedFolderId) void openLockedFolder(finishedFolderId);
          }}
        />
      )}

      {/* Resolved Folder — locked, read-only final document only */}
      {lockedFolderReports && (
        <IncidentFolderLockedViewer
          reports={lockedFolderReports}
          workRestHistories={lockedFolderHistories}
          onClose={() => { setLockedFolderReports(null); setLockedFolderHistories([]); }}
        />
      )}

      {/* Report Viewer Overlay */}
      {viewerReport && (
        <IncidentReportViewer
          report={viewerReport}
          boat={boat}
          onClose={() => setViewerReport(null)}
          onDelete={handleDeleted}
          onEdit={() => handleEdit(viewerReport.id, viewerReport.parentIncidentId || viewerReport.id)}
        />
      )}

      {/* NEW REPORT start step — collects injured name + date, creates a new folder */}
      {showNewStart && (
        <NewIncidentStart
          boatName={boat.name.charAt(0) + boat.name.slice(1).toLowerCase()}
          onCancel={() => setShowNewStart(false)}
          onFolderCreated={handleFolderCreated}
        />
      )}

      {/* New / Edit Report Form */}
      {showNewForm && (
        <IncidentReportForm
          boatKey={boat.boatId}
          reportId={editReportId}
          parentIncidentId={activeFolder?.folderId}
          folderSeed={folderSeed}
          onClose={closeForm}
          onSaved={handleSaved}
          onStartWorkRestHistory={(savedReport) => {
            const folderId = savedReport.parentIncidentId || savedReport.id;
            returnFolderRef.current = null;
            setShowNewForm(false);
            setEditReportId(undefined);
            setActiveFolder(null);
            setFolderSeed(undefined);
            handleRefresh();
            void openFolderSummary(folderId, false);
          }}
        />
      )}
    </>
  );
}

/* ── Month cards + vessel records for one boat ── */

function Bookshelf({ boat, onBookTap }: { boat: BoatConfig; onBookTap: (year: number, month: number) => void }) {
  const logs = useLogbookStore((s) => s.logs);
  const [showIncidents, setShowIncidents] = useState(false);
  const [showSafetyDrills, setShowSafetyDrills] = useState(false);
  const [showQuarterlyDrills, setShowQuarterlyDrills] = useState(false);

  /* One card per month that actually holds saved logs — most recent month first */
  const months = useMemo(() => {
    const map = new Map<string, { year: number; month: number; count: number; latest: string }>();
    for (const log of logs) {
      if (log.boatId !== boat.boatId) continue;
      const d = new Date(log.date + 'T12:00:00');
      const year = d.getFullYear();
      const month = d.getMonth();
      const key = `${year}-${month}`;
      const entry = map.get(key);
      if (entry) {
        entry.count += 1;
        if (log.date > entry.latest) entry.latest = log.date;
      } else {
        map.set(key, { year, month, count: 1, latest: log.date });
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.year - a.year) || (b.month - a.month));
  }, [logs, boat.boatId]);

  const hasMonths = months.length > 0;

  return (
    <div>
      <SectionLabel text="Captain's Logs by month" />

      {hasMonths ? (
        <div className="flex flex-col gap-2.5">
          {months.map((m) => (
            <LibraryCard
              key={`${m.year}-${m.month}`}
              onOpen={() => onBookTap(m.year, m.month)}
              logo={boat.logo}
              ariaLabel={`Open ${MONTH_NAMES[m.month]} ${m.year} Captain's Logs for ${boat.label}`}
              tile={
                <CardTile color={GOLD}>
                  <span className="text-[13px] font-bold">{MONTHS[m.month]}</span>
                </CardTile>
              }
              title={`${MONTH_NAMES[m.month]} ${m.year}`}
              line1={`${m.count} Captain's Log${m.count !== 1 ? 's' : ''}`}
              line2={`Latest ${formatLogDate(m.latest)}`}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl px-4 py-7 text-center" style={{ background: SURFACE, border: `1px dashed ${HAIRLINE}` }}>
          <p className="text-[15px] font-bold" style={{ color: INK }}>No saved logs yet for {boat.label}</p>
          <p className="mt-1.5 text-[13px]" style={{ color: INK_SOFT }}>
            Finish a Captain's Log and its month appears here.
          </p>
        </div>
      )}

      <div className="mt-7">
        <SectionLabel text="Vessel records" />
        <div className="flex flex-col gap-2.5">
          <SafetyDrillsSection boat={boat} onOpen={() => setShowSafetyDrills(true)} />
          <QuarterlyDrillsSection boat={boat} onOpen={() => setShowQuarterlyDrills(true)} />
          <IncidentReportsSection boat={boat} onOpen={() => setShowIncidents(true)} />
        </div>
      </div>

      {/* Incident Reports Screen */}
      {showIncidents && (
        <IncidentReportsScreen boat={boat} onClose={() => setShowIncidents(false)} />
      )}
      {showSafetyDrills && (
        <SafetyDrillsLibrary vessel={boat.name.charAt(0) + boat.name.slice(1).toLowerCase()} onClose={() => setShowSafetyDrills(false)} />
      )}
      {showQuarterlyDrills && (
        <QuarterlyDrillsLibrary vessel={boat.name.charAt(0) + boat.name.slice(1).toLowerCase()} onClose={() => setShowQuarterlyDrills(false)} />
      )}
    </div>
  );
}

/* ── Daily Log Viewer (full-screen HTML read-only) ── */

function DailyLogViewer({
  log,
  boat,
  onClose,
  onEditLog,
}: {
  log: DailyLog;
  boat: BoatConfig;
  onClose: () => void;
  onEditLog: (boatId: BoatId, date: string) => void;
}) {
  const [htmlContent, setHtmlContent] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;

    async function resolveHtml() {
      setLoading(true);
      setError(false);

      if (log.htmlContent && log.htmlContent.trim().length > 0) {
        if (!cancelled) {
          setHtmlContent(log.htmlContent);
          setLoading(false);
        }
        return;
      }

      try {
        const boatInfo = CAPTAIN_BOAT_INFO[log.boatId];
        const result = await loadLog(boatInfo?.name || boat.name, log.date);
        if ((!result || !result.data) && !cancelled) {
          setError(true);
          setLoading(false);
          return;
        }
        const html = generatePrintHtml(result!.data as any, boatInfo || CAPTAIN_BOAT_INFO.calypso);
        if (!cancelled) {
          setHtmlContent(html);
          setLoading(false);
        }
      } catch {
        if (!cancelled) {
          setError(true);
          setLoading(false);
        }
      }
    }

    resolveHtml();
    return () => { cancelled = true; };
  }, [log, boat]);

  const [shareState, setShareState] = useState<'idle' | 'preparing'>('idle');

  /* Lock body scroll while open */
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const handleShareLog = useCallback(async () => {
    if (!htmlContent) return;
    setShareState('preparing');

    const boatName = boat.name;
    const fileName = `${boatName}_${log.date}_CaptainsLog.html`;

    try {
      const blob = new Blob([htmlContent], { type: 'text/html' });
      const file = new File([blob], fileName, { type: 'text/html' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `${boatName} Captain's Log — ${log.date}` });
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        const blob = new Blob([htmlContent], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        a.click();
        URL.revokeObjectURL(url);
      }
    } finally {
      setShareState('idle');
    }
  }, [htmlContent, boat.name, log.date]);

  return (
    <div
      className="fixed inset-0 z-[10600] flex flex-col"
      style={{ background: 'rgba(8,4,2,0.98)' }}
    >
      {/* Header bar */}
      <div
        className="shrink-0 flex items-center justify-between px-4 py-3"
        style={{
          borderBottom: '1px solid rgba(180,150,100,0.12)',
          background: 'linear-gradient(180deg, rgba(20,10,5,0.98) 0%, rgba(15,8,3,0.94) 100%)',
        }}
      >
        <button
          onClick={onClose}
          className="flex min-h-12 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-amber-300/80 transition-all hover:bg-amber-900/20 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60"
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
          Close
        </button>

        <span
          className="text-sm font-bold tracking-[0.15em] uppercase truncate mx-2"
          style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}
        >
          {new Date(log.date + 'T12:00:00').toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}
        </span>

        <div className="flex items-center gap-2">
          <button
            onClick={handleShareLog}
            disabled={shareState === 'preparing' || !htmlContent}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-400/70 hover:text-emerald-300 active:bg-emerald-900/20 transition-all disabled:opacity-40"
          >
            {shareState === 'preparing' ? (
              <>
                <div className="w-3 h-3 border-2 rounded-full animate-spin" style={{ borderColor: 'rgba(52,211,153,0.2)', borderTopColor: '#34d399' }} />
                Preparing...
              </>
            ) : (
              <>
                <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M4 12v8a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-8" /><polyline points="16 6 12 2 8 6" /><line x1="12" y1="2" x2="12" y2="15" /></svg>
                Share This Log
              </>
            )}
          </button>
          <button
            onClick={() => onEditLog(log.boatId, log.date)}
            className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-bold bg-amber-700/80 text-amber-100 hover:bg-amber-600/80 active:bg-amber-800/80 transition-all"
          >
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7" /><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z" /></svg>
            Edit Log
          </button>
        </div>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-hidden relative">
        {loading && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3">
              <div
                className="w-8 h-8 border-2 rounded-full animate-spin"
                style={{ borderColor: 'rgba(180,150,100,0.2)', borderTopColor: '#D4C5A0' }}
              />
              <span className="text-xs text-[#8B7355]">Loading log...</span>
            </div>
          </div>
        )}

        {error && (
          <div className="absolute inset-0 flex items-center justify-center">
            <div className="flex flex-col items-center gap-3 text-center px-6">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8B7355" strokeWidth="1" strokeLinecap="round" className="opacity-40">
                <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
              </svg>
              <p className="text-sm font-semibold text-[#8B7355]">Captain's Log could not be opened.</p>
            </div>
          </div>
        )}

        {htmlContent && !loading && !error && (
          <iframe
            srcDoc={htmlContent}
            className="w-full h-full border-0"
            title={`Captain's Log — ${log.date}`}
            sandbox="allow-same-origin"
          />
        )}
      </div>
    </div>
  );
}

/* ── Monthly Book View ── */

const SECTION_LABELS: { key: keyof DailyLog['sections']; label: string }[] = [
  { key: 'crewTrips', label: '1. Crew & Trips' },
  { key: 'engineRoom', label: '2. Engine Room' },
  { key: 'safetyChecks', label: '3. Safety Checks' },
  { key: 'snorkelTripLog', label: '4. Snorkel / Trip Log' },
  { key: 'cleaningEndOfDay', label: '5. Cleaning & End of Day' },
  { key: 'notesProjects', label: '6. Notes & Projects' },
  { key: 'captainReview', label: '7. Captain Review & Signature' },
];

function MonthlyBookView({ boat, year, month, onClose, onEditLog }: {
  boat: BoatConfig;
  year: number;
  month: number;
  onClose: () => void;
  onEditLog: (boatId: BoatId, date: string) => void;
}) {
  const logs = useLogbookStore((s) => s.logs);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [viewerLog, setViewerLog] = useState<DailyLog | null>(null);
  const [exportState, setExportState] = useState<'idle' | 'creating' | 'ready'>('idle');
  const [exportBlobUrl, setExportBlobUrl] = useState<string | null>(null);
  const combinedHtmlRef = useRef<string | null>(null);

  const monthLogs = useMemo(() => {
    return logs
      .filter((l) => {
        if (l.boatId !== boat.boatId) return false;
        const d = new Date(l.date + 'T12:00:00');
        return d.getFullYear() === year && d.getMonth() === month;
      })
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [logs, boat.boatId, year, month]);

  const handleOpenLog = (log: DailyLog) => {
    setViewerLog(log);
  };

  const handleCloseViewer = () => {
    setViewerLog(null);
  };

  const handleExport = useCallback(async () => {
    if (monthLogs.length === 0) return;
    setExportState('creating');

    try {
      const parser = new DOMParser();
      const bodyParts: string[] = [];
      let sharedStyle = '';

      for (let i = 0; i < monthLogs.length; i++) {
        const log = monthLogs[i];
        let html: string;

        if (log.htmlContent && log.htmlContent.trim().length > 0) {
          html = log.htmlContent;
        } else {
          const boatInfo = CAPTAIN_BOAT_INFO[log.boatId];
          const result = await loadLog(boatInfo?.name || boat.name, log.date);
          if (!result || !result.data) continue;
          html = generatePrintHtml(result.data as any, boatInfo || CAPTAIN_BOAT_INFO.calypso);
        }

        const doc = parser.parseFromString(html, 'text/html');

        if (i === 0) {
          const styleEl = doc.querySelector('style');
          if (styleEl) sharedStyle = styleEl.textContent || '';
        }

        bodyParts.push(doc.body.innerHTML);
      }

      const fileName = `${boat.name}_${year}_${MONTH_NAMES[month]}_CaptainsLogBook`;

      const combinedHtml = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${fileName}</title>
<style>
  ${sharedStyle}
  .log-break { page-break-after: always; }
  @media print {
    @page { size: letter; margin: 0.4in; }
    body { -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  }
</style>
</head>
<body>
${bodyParts.map((body, i) => `<div class="${i < bodyParts.length - 1 ? 'log-break' : ''}">${body}</div>`).join('\n')}
</body>
</html>`;

      combinedHtmlRef.current = combinedHtml;

      const blob = new Blob([combinedHtml], { type: 'text/html' });
      const file = new File([blob], `${fileName}.html`, { type: 'text/html' });

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        await navigator.share({ files: [file], title: `${fileName}.pdf` });
        setExportState('idle');
        combinedHtmlRef.current = null;
      } else {
        const url = URL.createObjectURL(blob);
        setExportBlobUrl(url);
        setExportState('ready');
      }
    } catch (err: any) {
      if (err?.name === 'AbortError') {
        setExportState('idle');
        combinedHtmlRef.current = null;
      } else {
        if (combinedHtmlRef.current) {
          const blob = new Blob([combinedHtmlRef.current], { type: 'text/html' });
          const url = URL.createObjectURL(blob);
          setExportBlobUrl(url);
          setExportState('ready');
        } else {
          setExportState('idle');
        }
      }
    }
  }, [monthLogs, boat, year, month]);

  const handleExportPrint = useCallback(() => {
    const html = combinedHtmlRef.current;
    if (!html) {
      if (!exportBlobUrl) return;
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;border:none;z-index:99999;';
      iframe.src = exportBlobUrl;
      document.body.appendChild(iframe);

      const cleanup = () => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        window.removeEventListener('afterprint', cleanup);
      };
      iframe.onload = () => {
        setTimeout(() => iframe.contentWindow?.print(), 400);
      };
      window.addEventListener('afterprint', cleanup);
      setTimeout(() => {
        if (!iframe.contentWindow) cleanup();
      }, 60000);
    } else {
      const iframe = document.createElement('iframe');
      iframe.style.cssText = 'position:fixed;top:0;left:0;width:100%;height:100%;border:none;z-index:99999;';
      document.body.appendChild(iframe);

      const doc = iframe.contentDocument || iframe.contentWindow?.document;
      const cleanup = () => {
        if (document.body.contains(iframe)) document.body.removeChild(iframe);
        window.removeEventListener('afterprint', cleanup);
      };
      if (doc) {
        doc.open();
        doc.write(html);
        doc.close();
        iframe.onload = () => {
          setTimeout(() => iframe.contentWindow?.print(), 400);
        };
        window.addEventListener('afterprint', cleanup);
        setTimeout(() => {
          if (!iframe.contentWindow) cleanup();
        }, 60000);
      } else {
        cleanup();
      }
    }

    if (exportBlobUrl) URL.revokeObjectURL(exportBlobUrl);
    setExportState('idle');
    setExportBlobUrl(null);
    combinedHtmlRef.current = null;
  }, [exportBlobUrl]);

  const handleExportCancel = useCallback(() => {
    if (exportBlobUrl) URL.revokeObjectURL(exportBlobUrl);
    combinedHtmlRef.current = null;
    setExportState('idle');
    setExportBlobUrl(null);
  }, [exportBlobUrl]);

  return (
    <>
      <div className="fixed inset-0 z-[10500] flex flex-col" style={{ background: 'rgba(8,4,2,0.95)' }}>
        {/* Header */}
        <div
          className="shrink-0 flex items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid rgba(180,150,100,0.12)', background: 'linear-gradient(180deg, rgba(20,10,5,0.98) 0%, rgba(15,8,3,0.94) 100%)' }}
        >
          <button onClick={onClose} className="flex min-h-12 items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-amber-300/80 transition-all hover:bg-amber-900/20 hover:text-amber-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400/60">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            Back to Library
          </button>
          <div className="text-center">
            <span className="text-sm font-bold tracking-[0.2em] uppercase" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
              {boat.name} — {MONTH_NAMES[month]} {year}
            </span>
            <p className="text-[10px] text-[#8B7355] mt-0.5">
              {monthLogs.length} daily log{monthLogs.length !== 1 ? 's' : ''} · {monthLogs.filter((l) => l.status === 'complete').length} complete
            </p>
          </div>
          {monthLogs.length > 0 && (
            <button
              onClick={handleExport}
              className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-emerald-400/70 hover:text-emerald-300 active:bg-emerald-900/20 transition-all"
            >
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
              Export Monthly Book
            </button>
          )}
        </div>

        {/* Log list */}
        <div ref={scrollRef} className="flex-1 overflow-y-auto px-4 py-6" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3d2b18 transparent' }}>
          {monthLogs.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-center">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8B7355" strokeWidth="1" strokeLinecap="round" className="opacity-30 mb-4">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>
              </svg>
              <p className="text-sm text-[#8B7355]">No logs found for {MONTH_NAMES[month]} {year}</p>
              <p className="text-xs text-[#6B5340] mt-1">Complete daily logs from the Captain's Logbook to see them here.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3 max-w-2xl mx-auto">
              {monthLogs.map((log) => (
                <LogRow key={log.id} log={log} onOpen={() => handleOpenLog(log)} />
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Export Overlay */}
      {exportState !== 'idle' && (
        <div className="fixed inset-0 z-[10650] flex items-center justify-center" style={{ background: 'rgba(8,4,2,0.92)' }}>
          <div
            className="mx-4 w-full max-w-sm rounded-2xl p-6 text-center"
            style={{
              background: 'linear-gradient(180deg, #1a0f08 0%, #120a04 100%)',
              border: '1px solid rgba(180,150,100,0.15)',
              boxShadow: '0 12px 40px rgba(0,0,0,0.7)',
            }}
          >
            {exportState === 'creating' ? (
              <div className="flex flex-col items-center gap-4">
                <div
                  className="w-10 h-10 border-2 rounded-full animate-spin"
                  style={{ borderColor: 'rgba(180,150,100,0.2)', borderTopColor: '#D4C5A0' }}
                />
                <p className="text-sm font-semibold" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
                  Creating monthly Captain's Log book
                </p>
                <p className="text-xs text-[#8B7355]">
                  Combining {monthLogs.length} daily log{monthLogs.length !== 1 ? 's' : ''}...
                </p>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-4">
                <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#34d399" strokeWidth="1.5" strokeLinecap="round">
                  <path d="M22 11.08V12a10 10 0 1 1-5.93-9.14" /><polyline points="22 4 12 14.01 9 11.01" />
                </svg>
                <p className="text-sm font-semibold" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
                  Monthly book ready to export
                </p>
                <p className="text-xs text-[#8B7355]">
                  {boat.name} — {MONTH_NAMES[month]} {year} · {monthLogs.length} logs
                </p>
                <div className="flex gap-3 mt-2">
                  <button
                    onClick={handleExportCancel}
                    className="flex-1 rounded-lg px-4 py-2.5 text-xs font-semibold text-amber-400/50 hover:text-amber-300 active:bg-amber-900/20 transition-all"
                    style={{ border: '1px solid rgba(180,150,100,0.15)' }}
                  >
                    Cancel
                  </button>
                  <button
                    onClick={handleExportPrint}
                    className="flex-1 rounded-lg px-4 py-2.5 text-xs font-bold bg-emerald-700/80 text-emerald-100 hover:bg-emerald-600/80 active:bg-emerald-800/80 transition-all flex items-center justify-center gap-1.5"
                  >
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><polyline points="7 10 12 15 17 10" /><line x1="12" y1="15" x2="12" y2="3" /></svg>
                    Export
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Daily Log Viewer Overlay */}
      {viewerLog && (
        <DailyLogViewer
          log={viewerLog}
          boat={boat}
          onClose={handleCloseViewer}
          onEditLog={onEditLog}
        />
      )}
    </>
  );
}

function LogRow({ log, onOpen }: { log: DailyLog; onOpen: () => void }) {
  const isComplete = log.status === 'complete';
  const dateLabel = new Date(log.date + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

  return (
    <button
      onClick={onOpen}
      className="w-full rounded-xl overflow-hidden text-left transition-all active:scale-[0.98]"
      style={{
        background: 'linear-gradient(180deg, #1a0f08 0%, #120a04 100%)',
        border: `1px solid ${isComplete ? '#3d2b18' : '#5a3420'}`,
        boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
      }}
    >
      <div className="flex items-center justify-between px-4 py-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-2 h-2 rounded-full shrink-0"
            style={{ background: isComplete ? '#34d399' : '#f59e0b', boxShadow: `0 0 6px ${isComplete ? 'rgba(52,211,153,0.5)' : 'rgba(245,158,11,0.5)'}` }}
          />
          <span className="text-sm font-bold truncate" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>{dateLabel}</span>
        </div>
        <div className="flex items-center gap-3 shrink-0">
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full" style={{
            background: isComplete ? 'rgba(52,211,153,0.12)' : 'rgba(245,158,11,0.12)',
            color: isComplete ? '#34d399' : '#f59e0b',
          }}>
            {isComplete ? 'Complete' : 'In Progress'}
          </span>
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B7355" strokeWidth="2" strokeLinecap="round">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </div>
      </div>
    </button>
  );
}

/* ── Main Component ── */

export function BoatLogLibrary({ onBack, onEditLog }: { onBack: () => void; onEditLog?: (boatId: BoatId, date: string) => void }) {
  const [monthlyView, setMonthlyView] = useState<{ boat: BoatConfig; year: number; month: number } | null>(null);
  const [selectedBoatId, setSelectedBoatId] = useState<BoatId>('calypso');
  const [syncDetailsOpen, setSyncDetailsOpen] = useState(false);
  const [showSafetyCompliance, setShowSafetyCompliance] = useState(false);

  const handleBookTap = (boat: BoatConfig, year: number, month: number) => {
    setMonthlyView({ boat, year, month });
  };

  const handleEditLog = useCallback((boatId: BoatId, date: string) => {
    if (onEditLog) {
      onEditLog(boatId, date);
    }
  }, [onEditLog]);

  /* ── Sync status tracking ── */

  interface SyncStatus {
    connection: 'connected' | 'disconnected';
    lastSync: Date | null;
    logsUploaded: number;
    reportsUploaded: number;
    logsDownloaded: number;
    reportsDownloaded: number;
    errors: string[];
    result: 'success' | 'failed' | null;
    /* Independent cloud-sync report from `syncCaptainLogsIndependent`. */
    cloudSync: {
      status: 'success' | 'failed';
      totalCloudRecords: number;
      logsIdentified: number;
      byVessel: Record<string, number>;
      lastSync: Date | null;
      error: string;
    } | null;
  }

  /* Refresh from cloud on open — wait for Zustand hydration first so localStorage
     never overwrites cloud data. On a brand-new device, localStorage is empty and
     hydration completes before this loads cloud data. */
  const [libraryReady, setLibraryReady] = useState(false);
  const [syncing, setSyncing] = useState(false);
  // `syncing` reflects the broad auto-sync on library open; read it so a slow open sync can
  // disable other work without an unused-symbol build error.
  void syncing;
  const [captainSyncing, setCaptainSyncing] = useState(false);
  const [captainProgress, setCaptainProgress] = useState<{ filed: number; total: number; byVessel: Record<string, number> } | null>(null);
  const [syncStatus, setSyncStatus] = useState<SyncStatus>({
    connection: 'disconnected',
    lastSync: null,
    logsUploaded: 0,
    reportsUploaded: 0,
    logsDownloaded: 0,
    reportsDownloaded: 0,
    errors: [],
    result: null,
    cloudSync: null,
  });
  useEffect(() => {
    const store = useLogbookStore.getState();
    if (store._hydrated) {
      setLibraryReady(true);
      return;
    }
    const unsub = useLogbookStore.subscribe((s) => {
      if (s._hydrated) { setLibraryReady(true); unsub(); }
    });
    return () => unsub();
  }, []);

  const syncLibrary = useCallback(async () => {
    flushSync(() => setSyncing(true));
    // Yield to the browser so it paints the spinner before we block on the fetch
    await new Promise(r => requestAnimationFrame(r));

    const status: SyncStatus = {
      connection: 'disconnected',
      lastSync: null,
      logsUploaded: 0,
      reportsUploaded: 0,
      logsDownloaded: 0,
      reportsDownloaded: 0,
      errors: [],
      result: null,
      cloudSync: null,
    };

    // 30-second timeout
    const TIMEOUT_MS = 30000;
    const startedAt = Date.now();
    let timedOut = false;
    const timeoutId = setTimeout(() => { timedOut = true; }, TIMEOUT_MS);

    try {
      // ── Phase 1: Upload offline Captain's Logs ──
      if (!timedOut) {
        try {
          const uploadResult = await syncOfflineLogs();
          status.logsUploaded = uploadResult.synced;
          if (uploadResult.conflicts > 0) {
            status.errors.push(`${uploadResult.conflicts} log conflict(s) — newer cloud version kept`);
          }
        } catch {
          status.errors.push('Captain\'s Log upload failed');
        }
      }

      // ── Phase 2: Upload offline Incident Reports ──
      if (!timedOut) {
        try {
          // Incident reports save cloud-first; iterate IndexedDB to push any stragglers
          for (const boat of BOATS) {
            try {
              const localReports = await loadAllReports(boat.name);
              for (const report of localReports) {
                if (timedOut) break;
                try {
                  await saveReport(report);
                  status.reportsUploaded++;
                } catch { /* individual report save failure */ }
              }
            } catch { /* IndexedDB unavailable for this boat */ }
          }
        } catch {
          status.errors.push('Incident Report upload failed');
        }
      }

      // ── Phase 3: Captain's Log retrieval is no longer part of this broad handler. It is
      // handled exclusively by the independent "Sync Captain's Logs" button wired to
      // `syncCaptainLogsIndependent`, so the auto-sync on open can never stall or fail on
      // Captain's Logs, and never labels a failed Captain's Log retrieval as "Synced".

      // ── Phase 4: Download Incident Reports ──
      if (!timedOut) {
        try {
          for (const boat of BOATS) {
            if (timedOut) break;
            try {
              const reports = await loadAllIncidentReports(boat.name);
              status.reportsDownloaded += reports.length;
            } catch { /* cloud unavailable for this boat */ }
          }
        } catch {
          status.errors.push('Incident Report download failed');
        }
      }

      // The auto-sync reports success when its upload and incident-report phases
      // completed; Captain's Log retrieval has its own independent button and status.
      status.connection = 'connected';
      status.lastSync = new Date();
      status.result = timedOut ? 'failed' : 'success';
      if (timedOut) {
        status.errors.push('Sync timed out after 30 seconds');
      }
    } catch {
      status.connection = 'disconnected';
      status.result = 'failed';
      status.errors.push('Boat Log Library cloud sync failed. No cloud confirmation received.');
    } finally {
      clearTimeout(timeoutId);
      // Keep spinner visible at least 400ms so it's not a jarring flash
      const elapsed = Date.now() - startedAt;
      if (elapsed < 400) await new Promise(r => setTimeout(r, 400 - elapsed));
      flushSync(() => {
        setSyncStatus(status);
        setSyncing(false);
      });
    }
  }, []);

  /**
   * The independent Captain's Log sync, wired to the "Sync Captain's Logs" button. It runs
   * ONLY the new retrieval engine - no offline-log upload, no incident-report sync, no
   * safety/drill work - and files each batch by permanent record id as it arrives, so the
   * library and its vessel/month folders populate progressively and a failure never reads
   * as "Synced".
   */
  const syncCaptainLogs = useCallback(async () => {
    flushSync(() => setCaptainSyncing(true));
    setCaptainProgress(null);
    await new Promise(r => requestAnimationFrame(r));

    const byVessel: Record<string, number> = { calypso: 0, malolo: 0, quicksilver: 0 };
    const status: SyncStatus = {
      connection: 'disconnected',
      lastSync: null,
      logsUploaded: 0,
      reportsUploaded: 0,
      logsDownloaded: 0,
      reportsDownloaded: 0,
      errors: [],
      result: null,
      cloudSync: null,
    };

    try {
      const outcome = await syncCaptainLogsIndependent((rows, progress) => {
        // Tally only rows that actually map AND merge, so the per-vessel "loaded" count and
        // the "filed" count never include a record that failed to map. The engine's
        // `progress` only tells us how many rows were identified/reviewed in total.
        for (const log of rows) {
          const mapped = cloudToDailyLog(log);
          if (!mapped.ok) {
            status.errors.push(mapped.error);
            continue;
          }
          mergeCloudLogIntoStore(mapped.dailyLog);
          status.logsDownloaded += 1;
          const vessel = mapped.dailyLog.boatId || '';
          if (vessel && vessel in byVessel) byVessel[vessel] += 1;
        }
        setCaptainProgress({ filed: status.logsDownloaded, total: progress.total, byVessel: { ...byVessel } });
      });

      if (outcome.status === 'failed') {
        status.connection = 'disconnected';
        status.result = 'failed';
        status.cloudSync = {
          status: 'failed',
          totalCloudRecords: 0,
          logsIdentified: 0,
          byVessel: {},
          lastSync: null,
          error: outcome.error,
        };
        status.errors.push(outcome.error || "Captain's Log download failed — showing previously synced records.");
      } else {
        status.connection = 'connected';
        status.lastSync = new Date();
        status.result = 'success';
        status.cloudSync = {
          status: 'success',
          totalCloudRecords: outcome.totalCloudRecords,
          logsIdentified: outcome.logsIdentified,
          byVessel,
          lastSync: outcome.lastSync,
          error: '',
        };
      }
    } catch (error) {
      const message = error instanceof Error && error.message ? error.message : String(error);
      status.connection = 'disconnected';
      status.result = 'failed';
      status.cloudSync = {
        status: 'failed',
        totalCloudRecords: 0,
        logsIdentified: 0,
        byVessel: {},
        lastSync: null,
        error: message,
      };
      status.errors.push(message || "Captain's Log download failed — showing previously synced records.");
    } finally {
      setCaptainProgress(null);
      flushSync(() => {
        setSyncStatus(status);
        setCaptainSyncing(false);
      });
    }
  }, []);

  useEffect(() => {
    if (!libraryReady) return;
    syncLibrary();
  }, [libraryReady, syncLibrary]);

  const selectedBoat = BOATS.find((b) => b.boatId === selectedBoatId) || BOATS[0];
  const cloudConnected = syncStatus.connection === 'connected';
  const lastSyncLabel = syncStatus.lastSync ? `HST ${formatHst(syncStatus.lastSync)}` : null;

  return (
    <div className="fixed inset-0 z-[9900] flex flex-col overflow-hidden" style={{ background: PAPER }}>
      {/* Header — back, centered title, sync badge */}
      <div className="relative shrink-0" style={{ background: SURFACE, borderBottom: `1px solid ${HAIRLINE}` }}>
        <div className="flex items-center gap-2 px-2 pt-2 pb-1.5">
          <button
            onClick={onBack}
            aria-label="Back to dashboard"
            className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl px-2 text-[14px] font-bold active:scale-95 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
            style={{ color: INK_SOFT }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>

          <h1 className="min-w-0 flex-1 truncate text-center text-[17px] font-bold" style={{ color: INK }}>
            Boat Log Library
          </h1>

          <button
            onClick={syncCaptainLogs}
            disabled={captainSyncing}
            aria-label={captainSyncing ? 'Syncing Captain\u2019s Logs' : 'Sync Captain\u2019s Logs now'}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold active:scale-95 disabled:opacity-80"
            style={
              captainSyncing || !cloudConnected
                ? { background: 'rgba(95,89,79,0.07)', border: `1px solid ${HAIRLINE}`, color: INK_SOFT }
                : { background: `${GREEN}12`, border: `1px solid ${GREEN}3D`, color: GREEN }
            }
          >
            {captainSyncing ? (
              <>
                <span className="h-3 w-3 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(95,89,79,0.25)', borderTopColor: INK_SOFT }} />
                {captainProgress ? `Syncing ${captainProgress.filed}/${captainProgress.total}` : 'Syncing'}
              </>
            ) : (
              <>
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M21 12a9 9 0 1 1-9-9" />
                  <path d="M21 3v6h-6" />
                </svg>
                Sync Captain's Logs
              </>
            )}
          </button>
        </div>

        {/* Small distressed wood accent — the only wood left on the screen */}
        <div
          className="h-[3px] w-full"
          style={{
            background: 'linear-gradient(90deg, #7A5433, #A9793F 45%, #7A5433)',
            backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.10) 0 6px, rgba(0,0,0,0.10) 6px 11px), linear-gradient(90deg, #7A5433, #A9793F 45%, #7A5433)',
          }}
        />
      </div>

      {/* Compact cloud line — tap for full sync detail */}
      <button
        onClick={() => setSyncDetailsOpen((open) => !open)}
        aria-expanded={syncDetailsOpen}
        className="flex min-h-11 w-full shrink-0 items-center gap-2 px-4 text-left"
        style={{ background: 'rgba(27,77,62,0.045)', borderBottom: `1px solid ${HAIRLINE}` }}
      >
        <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: cloudConnected ? GREEN : RUST }} />
        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold" style={{ color: INK_SOFT }}>
          {cloudConnected ? 'Cloud connected' : captainSyncing ? 'Syncing Captain\u2019s Logs…' : 'Cloud not connected'}
          {lastSyncLabel ? ` • Last synced ${lastSyncLabel}` : ''}
        </span>
        <svg
          width="16" height="16" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round"
          className="shrink-0 transition-transform"
          style={{ transform: syncDetailsOpen ? 'rotate(180deg)' : 'none' }}
        >
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </button>

      {/* Sync status — always visible underneath the Sync button */}
      {syncStatus.cloudSync && (
        <div className="shrink-0 px-4 py-3" style={{ background: SURFACE, borderBottom: `1px solid ${HAIRLINE}` }}>
          <div className="space-y-1.5">
            <p className="flex items-center gap-2 text-[13px] font-bold" style={{ color: syncStatus.cloudSync.status === 'success' ? GREEN : RUST }}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: syncStatus.cloudSync.status === 'success' ? GREEN : RUST }} />
              {syncStatus.cloudSync.status === 'success' ? 'Cloud connected' : 'Cloud connection failed'}
            </p>
            <p className="text-[13px] font-semibold" style={{ color: INK }}>
              Cloud records received: {syncStatus.cloudSync.totalCloudRecords}
            </p>
            <p className="text-[13px] font-semibold" style={{ color: INK }}>
              Captain's Logs identified: {syncStatus.cloudSync.logsIdentified}
            </p>
            <p className="text-[13px] font-semibold" style={{ color: INK }}>
              Calypso loaded: {syncStatus.cloudSync.byVessel.calypso ?? 0}
            </p>
            <p className="text-[13px] font-semibold" style={{ color: INK }}>
              Malolo loaded: {syncStatus.cloudSync.byVessel.malolo ?? 0}
            </p>
            <p className="text-[13px] font-semibold" style={{ color: INK }}>
              QuickSilver loaded: {syncStatus.cloudSync.byVessel.quicksilver ?? 0}
            </p>
            <p className="text-[12px]" style={{ color: INK_FAINT }}>
              {syncStatus.cloudSync.lastSync ? `Last successful sync ${formatHst(syncStatus.cloudSync.lastSync)}` : 'No successful sync has finished yet on this device.'}
            </p>
            {syncStatus.cloudSync.error ? (
              <p className="text-[12px] font-semibold" style={{ color: RUST }}>{syncStatus.cloudSync.error}</p>
            ) : null}
          </div>
        </div>
      )}

      {syncDetailsOpen && (
        <div className="shrink-0 px-4 py-3" style={{ background: SURFACE, borderBottom: `1px solid ${HAIRLINE}` }}>
          <p className="text-[13px] font-semibold" style={{ color: INK }}>
            Uploaded: {syncStatus.logsUploaded} log{syncStatus.logsUploaded !== 1 ? 's' : ''}, {syncStatus.reportsUploaded} report{syncStatus.reportsUploaded !== 1 ? 's' : ''}
          </p>
          <p className="mt-1 text-[13px] font-semibold" style={{ color: INK }}>
            Downloaded: {syncStatus.logsDownloaded} log{syncStatus.logsDownloaded !== 1 ? 's' : ''}, {syncStatus.reportsDownloaded} report{syncStatus.reportsDownloaded !== 1 ? 's' : ''}
          </p>
          <p className="mt-1 text-[12px]" style={{ color: INK_FAINT }}>
            {lastSyncLabel ? `Last synced ${lastSyncLabel}` : 'No sync has finished yet on this device.'}
          </p>
          {syncStatus.errors.length > 0 && (
            <ul className="mt-2 space-y-1">
              {syncStatus.errors.map((err, i) => (
                <li key={i} className="text-[12px] font-semibold" style={{ color: RUST }}>{err}</li>
              ))}
            </ul>
          )}
          <button
            onClick={syncCaptainLogs}
            disabled={captainSyncing}
            className="mt-3 flex min-h-11 items-center justify-center rounded-xl px-4 text-[13px] font-bold active:scale-[0.98] disabled:opacity-60"
            style={{ background: `${GREEN}0F`, border: `1px solid ${GREEN}3D`, color: GREEN }}
          >
            {captainSyncing ? 'Syncing Captain\u2019s Logs…' : 'Sync Captain\u2019s Logs'}
          </button>
        </div>
      )}

      {/* Consolidated Safety Compliance Library */}
      <div className="shrink-0 px-3 pt-3">
        <button
          onClick={() => setShowSafetyCompliance(true)}
          aria-label="Open Safety Compliance Library"
          className="flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left active:scale-[0.99] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
          style={{ background: SURFACE, border: `1px solid ${HAIRLINE}`, boxShadow: '0 1px 2px rgba(34,32,29,0.06)' }}
        >
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${GREEN}12`, border: `1px solid ${GREEN}33`, color: GREEN }}>
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <rect x="3" y="11" width="18" height="11" rx="2" />
              <path d="M7 11V6a5 5 0 0 1 10 0v5" />
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="block text-[15px] font-bold" style={{ color: INK }}>Safety Compliance Library</span>
            <span className="block text-[13px]" style={{ color: INK_FAINT }}>All finalized inspections and drills across every vessel</span>
          </span>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
            <polyline points="9 18 15 12 9 6" />
          </svg>
        </button>
      </div>

      {/* Boat selector */}
      <div className="shrink-0 px-3 pt-3">
        <div className="grid grid-cols-3 gap-2.5">
          {BOATS.map((b) => {
            const isActive = b.boatId === selectedBoatId;
            return (
              <button
                key={b.boatId}
                onClick={() => setSelectedBoatId(b.boatId)}
                aria-pressed={isActive}
                aria-label={`Show ${b.label} records`}
                className="flex h-[88px] items-center justify-center overflow-hidden rounded-2xl p-1.5 active:scale-[0.98]"
                style={{
                  background: SURFACE,
                  border: isActive ? `2px solid ${GOLD}` : `1px solid ${HAIRLINE}`,
                  boxShadow: isActive ? `0 0 0 3px ${GOLD}1F` : '0 1px 2px rgba(34,32,29,0.06)',
                }}
              >
                <img src={b.logo} alt="" className="h-full w-full object-contain" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-3 pt-5 pb-16" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(95,89,79,0.3) transparent' }}>
        <Bookshelf
          key={selectedBoat.boatId}
          boat={selectedBoat}
          onBookTap={(year, month) => handleBookTap(selectedBoat, year, month)}
        />

        <p className="mt-8 mb-2 text-center text-[12px] font-semibold" style={{ color: INK_FAINT }}>
          Captain's Library
        </p>
      </div>

      {/* Monthly Book View */}
      {monthlyView && (
        <MonthlyBookView
          boat={monthlyView.boat}
          year={monthlyView.year}
          month={monthlyView.month}
          onClose={() => setMonthlyView(null)}
          onEditLog={handleEditLog}
        />
      )}

      {/* Consolidated Safety Compliance Library */}
      {showSafetyCompliance && (
        <SafetyComplianceLibrary onClose={() => setShowSafetyCompliance(false)} />
      )}
    </div>
  );
}

