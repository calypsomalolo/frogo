import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  buildIncidentFolderTitle,
  buildIncidentHtml,
  isWitnessStatement,
  buildWitnessStatementLabel,
  isReportContentComplete,
  loadFolderCg2692Records,
  loadFolderCg2692bRecords,
  loadFolderWorkRestHistories,
  saveReport,
  markIncidentFolderComplete,
  type IncidentReport,
} from '@/lib/incidentReportDB';
import { buildWitnessStatementHtml } from '@/lib/incidentFinalHtml';
import { WorkRestHistoryForm } from '@/components/WorkRestHistoryForm';
import { buildWorkRestHistorySection, type WorkRestHistory } from '@/lib/workRestHistory';
import { readCg2692Payload } from '@/lib/cg2692Data';
import { Cg2692Form } from '@/components/Cg2692Form';
import { Cg2692bForm } from '@/components/Cg2692bForm';
import { readCg2692bPayload } from '@/lib/cg2692bData';
import { buildCg2692bHtml, buildCg2692bSummaryHtml } from '@/lib/cg2692bHtml';
import { cn } from '@/lib/utils';

/**
 * Summary of one permanent incident folder: every individual report stored inside it,
 * with the person's name, role, completion status and time saved.
 */

function formatSavedAt(iso: string | undefined): string {
  if (!iso) return 'Not recorded';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Not recorded';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

interface IncidentFolderSummaryProps {
  reports: IncidentReport[];
  /** The permanent incident folder these reports belong to. */
  folderId: string;
  /** Shown when the package was just finished. */
  showSuccessBanner?: boolean;
  onClose: () => void;
  onOpenReport: (reportId: string) => void;
  /** Called once every report and witness statement has been finalized and the
   * folder is marked Resolved, so the caller can open the read-only package. */
  onFinalized: () => void;
}

export function IncidentFolderSummary({ reports, folderId, showSuccessBanner = true, onClose, onOpenReport, onFinalized }: IncidentFolderSummaryProps) {
  /* Witness statements are their own records and are listed separately. */
  const incidentReports = useMemo(() => reports.filter((r) => !isWitnessStatement(r)), [reports]);
  const witnessStatements = useMemo(() => reports.filter(isWitnessStatement), [reports]);
  const first = incidentReports[0] ?? reports[0];
  const folderTitle = useMemo(() => {
    if (!first) return 'Incident Folder';
    return first.folderTitle
      || buildIncidentFolderTitle(first.injuredName, first.incidentDate, first.incidentNumber ?? 1);
  }, [first]);

  const completeCount = incidentReports.filter(isReportContentComplete).length;

  const [confirmFinalizeAll, setConfirmFinalizeAll] = useState(false);
  const [finalizingAll, setFinalizingAll] = useState(false);
  const [finalizeAllError, setFinalizeAllError] = useState('');

  /* Coast Guard CG-2692 filed inside this same folder, if one was started. */
  const [showCg2692, setShowCg2692] = useState(false);
  const [cg2692State, setCg2692State] = useState<{ exists: boolean; locked: boolean; version: number; updatedAt: string }>(
    { exists: false, locked: false, version: 0, updatedAt: '' },
  );
  const [showCg2692b, setShowCg2692b] = useState(false);
  const [cg2692bState, setCg2692bState] = useState<{ exists: boolean; locked: boolean; version: number; updatedAt: string }>({ exists: false, locked: false, version: 0, updatedAt: '' });
  const [seriousIncidentReminder, setSeriousIncidentReminder] = useState(false);
  const [workRestHistories, setWorkRestHistories] = useState<WorkRestHistory[]>([]);
  const [showWorkRestForm, setShowWorkRestForm] = useState(false);
  const [openWorkRestHistoryId, setOpenWorkRestHistoryId] = useState<string | undefined>();

  const refreshWorkRestHistories = useCallback(async () => {
    try { setWorkRestHistories(await loadFolderWorkRestHistories(folderId)); } catch { /* the folder remains available for retry */ }
  }, [folderId]);

  const refreshCg2692State = useCallback(async () => {
    try {
      const records = await loadFolderCg2692Records(folderId);
      const latest = records.length > 0 ? records[records.length - 1] : null;
      const payload = latest ? readCg2692Payload(latest) : null;
      if (!payload) {
        setCg2692State({ exists: false, locked: false, version: 0, updatedAt: '' });
        return;
      }
      setCg2692State({
        exists: true,
        locked: payload.locked,
        version: payload.finalVersions.length,
        updatedAt: payload.updatedAt,
      });
    } catch {
      /* the button still opens the form; it simply cannot preview its state */
    }
  }, [folderId]);

  const refreshCg2692bState = useCallback(async () => {
    try {
      const [cgRecords, cg2692bRecords] = await Promise.all([loadFolderCg2692Records(folderId), loadFolderCg2692bRecords(folderId)]);
      const cgLatest = cgRecords.at(-1);
      const cgPayload = cgLatest ? readCg2692Payload(cgLatest) : null;
      const serious = cgPayload?.values?.seriousMarineIncident;
      setSeriousIncidentReminder(serious === 'Yes' || serious === 'Likely to become');
      const latest = cg2692bRecords.at(-1);
      const payload = latest ? readCg2692bPayload(latest) : null;
      setCg2692bState(payload ? { exists: true, locked: payload.locked, version: payload.finalVersions.length, updatedAt: payload.updatedAt } : { exists: false, locked: false, version: 0, updatedAt: '' });
    } catch { /* the button remains available even when the saved state cannot be previewed */ }
  }, [folderId]);

  useEffect(() => { void refreshCg2692State(); void refreshCg2692bState(); void refreshWorkRestHistories(); }, [refreshCg2692State, refreshCg2692bState, refreshWorkRestHistories]);

  /**
   * FINALIZE ALL REPORTS & CREATE PACKAGE - uses everything already saved in
   * this folder: every incident report and witness statement is marked
   * Final/Resolved, and the folder itself is marked Resolved. Nothing is
   * deleted, overwritten, or re-typed - only status and finalized metadata
   * are added to each existing record. The caller then opens the single
   * combined read-only package built from this same saved data.
   */
  const runFinalizeAll = async () => {
    if (finalizingAll || reports.length === 0) return;
    setFinalizingAll(true);
    setFinalizeAllError('');
    try {
      const now = new Date().toISOString();
      const namedReporter = incidentReports.find((r) => (r.reporterName || r.personName || '').trim());
      const finalizedBy = (namedReporter?.reporterName || namedReporter?.personName || 'Crew').trim() || 'Crew';

      await Promise.all(
        reports.map((r) =>
          saveReport({
            ...r,
            status: 'resolved',
            finalStatus: 'Final',
            finalizedAt: r.finalizedAt || now,
            finalizedBy: r.finalizedBy || finalizedBy,
          }),
        ),
      );
      await markIncidentFolderComplete(folderId, finalizedBy).catch(() => {});
      setConfirmFinalizeAll(false);
      onFinalized();
    } catch (e) {
      setFinalizeAllError(
        e instanceof Error
          ? `This could not be finished: ${e.message}. Nothing was lost - try again.`
          : 'This could not be finished. Nothing was lost - try again.',
      );
    } finally {
      setFinalizingAll(false);
    }
  };

  const openWitnessDocument = (statement: IncidentReport) => {
    const html = statement.htmlContent || buildWitnessStatementHtml(statement);
    const win = window.open('', '_blank');
    if (win) {
      win.document.write(html);
      win.document.close();
    }
  };

  /**
   * Opens the joined incident-package HTML in a new tab with a fixed on-screen
   * toolbar (Close / Send / Print). The toolbar is injected around the report
   * HTML only for on-screen display - it is hidden in print via @media print
   * and the file attached to the Send action is the original report HTML with
   * no toolbar markup, so printed and emailed copies are unaffected.
   */
  const openIncidentPackage = async () => {
    const completedHistories = (await loadFolderWorkRestHistories(folderId)).filter((item) => item.status === 'Complete');
    const baseHtml = [
      ...[...incidentReports, ...witnessStatements].map((r) => r.htmlContent || (isWitnessStatement(r) ? buildWitnessStatementHtml(r) : buildIncidentHtml(r))),
      ...completedHistories.map(buildWorkRestHistorySection),
    ].join('<div style="page-break-after:always"></div>');
    const testingRecords = await loadFolderCg2692bRecords(folderId);
    const testingPayload = testingRecords.at(-1) ? readCg2692bPayload(testingRecords.at(-1) as IncidentReport) : null;
    const html = testingPayload
      ? `${baseHtml}<div style="page-break-after:always"></div>${buildCg2692bSummaryHtml(testingPayload, { folderTitle, version: Math.max(1, testingPayload.finalVersions.length) })}<div style="page-break-after:always"></div>${buildCg2692bHtml(testingPayload, { folderTitle, version: Math.max(1, testingPayload.finalVersions.length), finalizedBy: testingPayload.values.reporterName })}`
      : baseHtml;

    const win = window.open('', '_blank');
    if (!win) return;

    const packageTitle = `Incident Package - ${folderTitle}`;
    const safeName =
      (first?.injuredName || folderTitle || 'Incident').replace(/[^a-z0-9]+/gi, '-').replace(/^-+|-+$/g, '') ||
      'Incident';
    const packageFilename = `Incident-Package-${safeName}.html`;

    const escapeForInlineScript = (value: string) => JSON.stringify(value).replace(/<\/script/gi, '<\\/script');
    const embeddedHtml = escapeForInlineScript(html);
    const embeddedFilename = escapeForInlineScript(packageFilename);
    const embeddedTitle = escapeForInlineScript(packageTitle);

    const toolbarMarkup = `
<style id="__incidentToolbarStyle">
  html, body { padding-top: 54px !important; }
  #__incidentToolbar {
    position: fixed; top: 0; left: 0; right: 0; z-index: 999999;
    display: flex; align-items: center; justify-content: space-between; gap: 8px;
    height: 54px; padding: 0 10px; box-sizing: border-box;
    background: #0f172a; border-bottom: 1px solid #1e293b;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  }
  #__incidentToolbar button {
    display: inline-flex; align-items: center; gap: 6px; min-height: 40px; min-width: 44px; padding: 0 12px;
    border-radius: 8px; border: 1px solid rgba(255,255,255,0.2); background: rgba(255,255,255,0.08);
    color: #fff; font-size: 13px; font-weight: 700; cursor: pointer;
  }
  #__incidentToolbar button:active { background: rgba(255,255,255,0.2); }
  #__incidentToolbarGroup { display: flex; gap: 8px; }
  @media print {
    #__incidentToolbar, #__incidentToolbarStyle { display: none !important; }
    html, body { padding-top: 0 !important; }
  }
</style>
<div id="__incidentToolbar">
  <button type="button" id="__incidentCloseBtn" aria-label="Close and return to incident folder">&#10005; Close</button>
  <div id="__incidentToolbarGroup">
    <button type="button" id="__incidentSendBtn" aria-label="Email or send this incident package">Email / Send</button>
    <button type="button" id="__incidentPrintBtn" aria-label="Print this incident package">Print</button>
  </div>
</div>
<script>
(function () {
  var reportHtml = ${embeddedHtml};
  var fileName = ${embeddedFilename};
  var docTitle = ${embeddedTitle};
  document.getElementById('__incidentCloseBtn').addEventListener('click', function () {
    window.close();
  });
  document.getElementById('__incidentPrintBtn').addEventListener('click', function () {
    window.print();
  });
  document.getElementById('__incidentSendBtn').addEventListener('click', function () {
    try {
      var file = new File([new Blob([reportHtml], { type: 'text/html' })], fileName, { type: 'text/html' });
      if (navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: docTitle }).catch(function () {});
        return;
      }
    } catch (e) {}
    try {
      var a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([reportHtml], { type: 'text/html' }));
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (e2) {}
  });
})();
</script>
`;

    const bodyOpenMatch = html.match(/<body[^>]*>/i);
    const finalHtml = bodyOpenMatch
      ? html.replace(bodyOpenMatch[0], bodyOpenMatch[0] + toolbarMarkup)
      : toolbarMarkup + html;

    win.document.write(finalHtml);
    win.document.close();
  };

  return (
    <div className="fixed inset-0 z-[10700] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      {/* Header */}
      <div className="shrink-0 border-b border-sky-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={onClose}
            className="flex min-h-11 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            Incident Reports
          </button>
          <span className="text-[12px] font-bold uppercase tracking-[0.15em] text-slate-700" style={{ fontFamily: 'Georgia, serif' }}>
            Incident Folder
          </span>
          <span className="w-[92px]" aria-hidden="true" />
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4" style={{ overscrollBehavior: 'contain' }}>
        <div className="mx-auto flex max-w-lg flex-col gap-4">
          {showSuccessBanner && (
            <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-center">
              <p className="text-sm font-bold text-emerald-900">All incident reports have been saved successfully.</p>
            </div>
          )}

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Injured Party</p>
            <h1 className="mt-0.5 text-lg font-bold text-slate-900">{folderTitle}</h1>
            <p className="mt-1 text-[11px] text-slate-600">
              {first?.vessel || ''}
              {first?.vesselLocation ? ` · ${first.vesselLocation}` : ''}
            </p>
            <p className="mt-2 text-[11px] font-semibold text-slate-700">
              {incidentReports.length} report{incidentReports.length === 1 ? '' : 's'} stored · {completeCount} complete
              {witnessStatements.length > 0 ? ` · ${witnessStatements.length} witness statement${witnessStatements.length === 1 ? '' : 's'}` : ''}
              {workRestHistories.length > 0 ? ` · ${workRestHistories.filter((history) => history.status === 'Complete').length} of ${workRestHistories.length} work/rest histories complete` : ''}
            </p>
          </div>

          {/* Coast Guard CG-2692 for this incident, filed inside this same folder */}
          <div className="rounded-xl border-2 border-emerald-200 bg-white p-4">
            <p className="text-[9px] font-bold uppercase tracking-wider text-emerald-700">U.S. Coast Guard</p>
            <h2 className="mt-0.5 text-[15px] font-bold text-slate-900">CG-2692 Report of Marine Casualty</h2>
            <p className="mt-1 text-[11px] text-slate-600">
              Filled in from this incident report, Homebase, the vessel's COI and COD, and the captain's daily log. Every
              imported answer shows its source and stays editable.
            </p>
            <button
              onClick={() => setShowCg2692(true)}
              disabled={incidentReports.length === 0}
              className="mt-3 min-h-12 w-full rounded-lg bg-emerald-700 px-3 py-3 text-[13px] font-bold text-white shadow-sm hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-50"
            >
              Create CG-2692
            </button>
            {cg2692State.exists && (
              <p className="mt-2 text-[11px] font-semibold text-slate-600">
                {cg2692State.locked
                  ? `Version ${cg2692State.version} finalized · opens read-only`
                  : `Draft saved ${formatSavedAt(cg2692State.updatedAt)} · opens where you left off`}
              </p>
            )}
            {incidentReports.length === 0 && (
              <p className="mt-2 text-[11px] text-slate-500">Add the incident report first, then the CG-2692 can be filled in.</p>
            )}
          </div>

          <div className="rounded-xl border-2 border-black bg-white p-4" style={{ color: '#000' }}>
            <p className="text-[9px] font-bold uppercase tracking-wider">U.S. Coast Guard</p>
            <h2 className="mt-0.5 text-[15px] font-bold">CG-2692B — Drug &amp; Alcohol Testing Report</h2>
            {seriousIncidentReminder && <p className="mt-2 rounded-lg border border-amber-500 bg-amber-50 px-3 py-2 text-[11px] font-bold text-amber-950">Reminder: the CG-2692 serious marine incident answer is Yes or Likely to become. Complete CG-2692B for the involved individuals.</p>}
            <button onClick={() => setShowCg2692b(true)} disabled={incidentReports.length === 0} className="mt-3 min-h-12 w-full rounded-lg border-2 border-black bg-white px-3 py-3 text-[13px] font-bold text-black hover:bg-slate-50 disabled:opacity-50">{cg2692bState.exists ? 'Open / Edit CG-2692B' : 'Create CG-2692B'}</button>
            {cg2692bState.exists && <p className="mt-2 text-[11px] font-semibold text-slate-700">{cg2692bState.locked ? `Version ${cg2692bState.version} finalized · revisions remain available` : `Draft saved ${formatSavedAt(cg2692bState.updatedAt)} · opens where you left off`}</p>}
          </div>

          <section className="rounded-xl border-2 border-sky-200 bg-white p-4">
            <p className="text-[9px] font-bold uppercase tracking-wider text-sky-800">Company worksheet · Hawaii time</p>
            <h2 className="mt-0.5 text-[15px] font-bold text-slate-900">96-Hour Work/Rest History</h2>
            <p className="mt-1 text-[11px] text-slate-600">Create a separate history only after a manager selects a captain or crew member. Blank time is never treated as rest. This is not CG-2692B or a testing deadline.</p>
            <button type="button" onClick={() => { setOpenWorkRestHistoryId(undefined); setShowWorkRestForm(true); }} disabled={incidentReports.length === 0} className="mt-3 min-h-12 w-full rounded-lg bg-sky-800 px-3 py-3 text-[13px] font-bold text-white hover:bg-sky-700 disabled:opacity-50">Start / manage work-rest histories</button>
            {workRestHistories.length > 0 && <ul className="mt-3 space-y-2">{workRestHistories.map((item) => <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2"><span className="min-w-0 flex-1"><strong className="block truncate text-xs">{item.personName} · {item.personRole}</strong><span className="text-[10px] text-slate-600">{item.status} · saved {formatSavedAt(item.savedAt)}{item.reviewNeeded ? ' · review needed' : ''}</span></span><button type="button" onClick={() => { setOpenWorkRestHistoryId(item.id); setShowWorkRestForm(true); }} className="min-h-11 rounded-lg px-3 text-xs font-bold text-sky-800 hover:bg-sky-100">Open / Edit</button></li>)}</ul>}
            {workRestHistories.length === 0 && <p className="mt-2 text-[10px] text-slate-500">No histories saved.</p>}
          </section>

          <div>
            <h2 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">Reports in this folder</h2>
            {incidentReports.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center">
                <p className="text-sm text-slate-600">No reports are stored in this folder yet.</p>
              </div>
            ) : (
              <ul className="flex flex-col gap-2">
                {incidentReports.map((r, idx) => {
                  const person = (r.personName || r.reporterName || '').trim() || 'Unnamed';
                  const complete = isReportContentComplete(r);
                  return (
                    <li key={r.id}>
                      <button
                        onClick={() => onOpenReport(r.id)}
                        className="w-full rounded-xl border border-slate-200 bg-white px-3 py-3 text-left transition-colors hover:border-sky-300 hover:bg-sky-50 active:bg-sky-100"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-bold text-slate-900">
                              {idx + 1}. {person}
                            </p>
                            <p className="mt-0.5 truncate text-[11px] text-slate-600">
                              {r.personRole || 'Role not recorded'}
                            </p>
                            <p className="mt-1 text-[10px] text-slate-500">
                              Report ID {r.id.slice(0, 8).toUpperCase()} · saved {formatSavedAt(r.savedAt)}
                            </p>
                          </div>
                          <span className="flex shrink-0 flex-col items-end gap-1.5">
                            <span
                              className={cn(
                                'rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                                complete ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
                              )}
                            >
                              {complete ? 'Complete' : 'Incomplete'}
                            </span>
                            <span className="text-[10px] font-semibold text-sky-700">Open / Edit</span>
                          </span>
                        </div>
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          {witnessStatements.length > 0 && (
            <div>
              <h2 className="mb-2 text-[10px] font-bold uppercase tracking-wider text-slate-500">
                Witness statements ({witnessStatements.length})
              </h2>
              <ul className="flex flex-col gap-2">
                {witnessStatements.map((s) => (
                  <li key={s.id}>
                    <button
                      onClick={() => openWitnessDocument(s)}
                      className="flex w-full items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white px-3 py-3 text-left transition-colors hover:border-sky-300 hover:bg-sky-50 active:bg-sky-100"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-bold text-slate-900">
                          {buildWitnessStatementLabel(s)}
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-slate-600">
                          {s.personRole || 'Witness'}
                        </span>
                        <span className="mt-1 block text-[10px] text-slate-500">
                          Statement ID {s.id.slice(0, 8).toUpperCase()} · saved {formatSavedAt(s.savedAt)}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] font-semibold text-sky-700">View</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {reports.length > 0 && (
            <button
              onClick={openIncidentPackage}
              className="min-h-11 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[11px] font-bold text-slate-700 hover:bg-slate-50"
            >
              View / Print Complete Incident Package
            </button>
          )}

          {finalizeAllError && (
            <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-50 p-3">
              <p className="text-[12px] font-bold text-red-900">{finalizeAllError}</p>
            </div>
          )}

          {confirmFinalizeAll ? (
            <div role="alertdialog" className="rounded-xl border-2 border-emerald-300 bg-emerald-50 p-3">
              <p className="text-[12px] font-bold text-emerald-900">
                Finalize all reports in this incident folder? The completed package will become read-only.
              </p>
              <div className="mt-3 flex gap-2">
                <button
                  onClick={() => setConfirmFinalizeAll(false)}
                  disabled={finalizingAll}
                  className="min-h-11 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 text-[12px] font-bold text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                >
                  Cancel
                </button>
                <button
                  onClick={runFinalizeAll}
                  disabled={finalizingAll}
                  className="min-h-11 flex-1 rounded-lg bg-emerald-700 px-3 py-2 text-[12px] font-bold text-white hover:bg-emerald-800 disabled:opacity-60"
                >
                  {finalizingAll ? 'Finalizing…' : 'Yes, Finalize All'}
                </button>
              </div>
            </div>
          ) : (
            <button
              onClick={() => setConfirmFinalizeAll(true)}
              disabled={reports.length === 0}
              className="min-h-11 rounded-lg bg-emerald-700 px-3 py-2.5 text-[12px] font-bold text-white shadow-sm hover:bg-emerald-800 active:bg-emerald-900 disabled:opacity-50"
            >
              Finalize All Reports &amp; Create Package
            </button>
          )}
        </div>
      </div>

      {showCg2692 && (
        <Cg2692Form
          folderId={folderId}
          folderTitle={folderTitle}
          onClose={() => { setShowCg2692(false); void refreshCg2692State(); }}
          onSaved={() => { void refreshCg2692State(); }}
        />
      )}
      {showCg2692b && <Cg2692bForm folderId={folderId} folderTitle={folderTitle} onClose={() => { setShowCg2692b(false); void refreshCg2692bState(); }} onSaved={() => { void refreshCg2692bState(); }} />}
      {showWorkRestForm && <WorkRestHistoryForm folderId={folderId} reports={reports} histories={workRestHistories} initialHistoryId={openWorkRestHistoryId} onClose={() => { setShowWorkRestForm(false); setOpenWorkRestHistoryId(undefined); }} onSaved={() => { void refreshWorkRestHistories(); }} />}
    </div>
  );
}
