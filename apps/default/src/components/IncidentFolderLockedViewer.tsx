import { useEffect, useMemo, useRef, useState } from 'react';
import { isWitnessStatement, buildIncidentFolderTitle, loadFolderWorkRestHistories, type IncidentReport, type WitnessStatementRecord } from '@/lib/incidentReportDB';
import { buildIncidentFolderPackageHtml } from '@/lib/incidentFinalHtml';
import type { WorkRestHistory } from '@/lib/workRestHistory';
import { Cg2692Form } from '@/components/Cg2692Form';
import { Cg2692bForm } from '@/components/Cg2692bForm';
import { WorkRestHistoryForm } from '@/components/WorkRestHistoryForm';

interface IncidentFolderLockedViewerProps {
  reports: IncidentReport[];
  workRestHistories: WorkRestHistory[];
  onClose: () => void;
}

const slug = (value: string, fallback: string) => {
  const cleaned = (value || '').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '');
  return cleaned || fallback;
};

/**
 * Read-only viewer for a resolved incident folder. Once a report is marked
 * Resolved it is locked - incident reports stay read-only here. Work/rest
 * histories remain separately editable because their records have their own
 * manager-authorized workflow and saved versions.
 */
export function IncidentFolderLockedViewer({ reports, workRestHistories, onClose }: IncidentFolderLockedViewerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [showCg2692, setShowCg2692] = useState(false);
  const [showCg2692b, setShowCg2692b] = useState(false);
  const [showWorkRestForm, setShowWorkRestForm] = useState(false);
  const [historyReloadError, setHistoryReloadError] = useState('');
  const [currentWorkRestHistories, setCurrentWorkRestHistories] = useState(workRestHistories);
  useEffect(() => setCurrentWorkRestHistories(workRestHistories), [workRestHistories]);
  const incidentReports = useMemo(() => reports.filter((r) => !isWitnessStatement(r)), [reports]);
  const witnessRecords = useMemo<WitnessStatementRecord[]>(() => reports.filter(isWitnessStatement), [reports]);
  const primary = incidentReports[0] ?? reports[0];

  const folderTitle = useMemo(() => {
    if (!primary) return 'Incident Folder';
    return (
      primary.folderTitle || buildIncidentFolderTitle(primary.injuredName, primary.incidentDate, primary.incidentNumber ?? 1)
    );
  }, [primary]);

  const { html, fileName } = useMemo(() => {
    if (incidentReports.length === 0) {
      return {
        html: '<p style="font-family:-apple-system,sans-serif;padding:40px;">No finalized document is stored in this folder.</p>',
        fileName: 'Incident-Report.html',
      };
    }
    /*
     * One combined document, one Kahikolu LTD letterhead, every incident
     * report and witness statement in its own clearly labeled section. A
     * report finalized before this combined package existed still carries
     * its own stored snapshot - merge that in so its printed content matches
     * what was finalized, while live data (like the attached photo) still
     * comes from the current report.
     */
    const effectiveReports = incidentReports.map((r) => {
      const latestFinal = r.finalVersions && r.finalVersions.length > 0 ? r.finalVersions[r.finalVersions.length - 1] : undefined;
      if (!latestFinal) return r;
      return {
        ...r,
        ...latestFinal.snapshot,
        id: r.id,
        alcoholTestStripPhoto: r.alcoholTestStripPhoto,
        alcoholTestStripPhotoName: r.alcoholTestStripPhotoName,
      } as IncidentReport;
    });
    const now = new Date().toISOString();
    const finalizedAt = primary?.finalizedAt || primary?.savedAt || primary?.createdAt || now;
    const finalizedBy = (primary?.finalizedBy || primary?.personName || primary?.reporterName || 'Crew').trim() || 'Crew';
    return {
      html: buildIncidentFolderPackageHtml(folderTitle, effectiveReports, witnessRecords, { version: 1, finalizedAt, finalizedBy }, currentWorkRestHistories.filter((history) => history.status === 'Complete')),
      fileName: `Incident-Package-${slug(folderTitle, 'Incident')}.html`,
    };
  }, [incidentReports, witnessRecords, folderTitle, primary, currentWorkRestHistories]);

  const handlePrint = () => {
    iframeRef.current?.contentWindow?.print();
  };

  const handleDownload = () => {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  const handleShare = () => {
    try {
      const file = new File([new Blob([html], { type: 'text/html' })], fileName, { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: `Incident Report - ${folderTitle}` }).catch(() => {});
        return;
      }
    } catch {
      /* fall through to a direct download */
    }
    handleDownload();
  };

  return (
    <div className="fixed inset-0 z-[10800] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <div className="shrink-0 border-b border-sky-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={onClose}
            aria-label="Close and return to the incident folder"
            className="flex min-h-11 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
            Close
          </button>
          <span
            className="min-w-0 flex-1 truncate text-center text-[11px] font-bold uppercase tracking-[0.12em] text-slate-700"
            style={{ fontFamily: 'Georgia, serif' }}
          >
            Resolved &middot; {folderTitle}
          </span>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={handleShare}
              aria-label="Email or send this incident report"
              className="flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Email / Send
            </button>
            <button
              onClick={handlePrint}
              aria-label="Print this incident report"
              className="flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Print
            </button>
            <button
              onClick={handleDownload}
              aria-label="Export or download this incident report"
              className="flex min-h-11 items-center gap-1 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              Export
            </button>
          </div>
        </div>
        <p className="mt-1.5 text-center text-[10px] text-slate-500">
          This report has been resolved and is locked. It cannot be edited.
        </p>
        {/* The Coast Guard CG-2692 is a separate filing and stays available on a resolved folder. */}
        <button
          onClick={() => setShowCg2692(true)}
          className="mt-2 min-h-12 w-full rounded-lg bg-emerald-700 px-3 py-3 text-[13px] font-bold text-white shadow-sm hover:bg-emerald-800 active:bg-emerald-900"
        >
          Create CG-2692
        </button>
        <button onClick={() => setShowCg2692b(true)} className="mt-2 min-h-12 w-full rounded-lg border-2 border-black bg-white px-3 py-3 text-[13px] font-bold text-black hover:bg-slate-50">
          CG-2692B — Drug &amp; Alcohol Testing Report
        </button>
        <button onClick={() => setShowWorkRestForm(true)} disabled={incidentReports.length === 0} className="mt-2 min-h-12 w-full rounded-lg border border-sky-300 bg-sky-50 px-3 py-3 text-[13px] font-bold text-sky-900 hover:bg-sky-100 disabled:opacity-50">
          Open / Edit 96-Hour Work/Rest Histories
        </button>
        <p className="mt-1 text-center text-[10px] text-slate-500">Incident reports stay locked; histories can be revised separately.</p>
        {historyReloadError && <p role="alert" className="mt-2 text-center text-xs font-semibold text-red-700">The history was saved, but this package could not refresh it. Close and reopen the incident package to load the latest copy.</p>}
      </div>
      <div className="flex-1 overflow-hidden">
        <iframe
          ref={iframeRef}
          srcDoc={html}
          className="h-full w-full border-0"
          title={`Resolved Incident Report - ${folderTitle}`}
          sandbox="allow-same-origin"
        />
      </div>

      {showCg2692 && primary && (
        <Cg2692Form
          folderId={primary.parentIncidentId || primary.id}
          folderTitle={folderTitle}
          onClose={() => setShowCg2692(false)}
        />
      )}
      {showCg2692b && primary && <Cg2692bForm folderId={primary.parentIncidentId || primary.id} folderTitle={folderTitle} onClose={() => setShowCg2692b(false)} />}
      {showWorkRestForm && primary && <WorkRestHistoryForm folderId={primary.parentIncidentId || primary.id} reports={reports} histories={currentWorkRestHistories} onClose={() => setShowWorkRestForm(false)} onSaved={async () => { try { setCurrentWorkRestHistories(await loadFolderWorkRestHistories(primary.parentIncidentId || primary.id)); setHistoryReloadError(''); } catch { setHistoryReloadError('History saved, but the package could not reload it.'); } }} />}
    </div>
  );
}
