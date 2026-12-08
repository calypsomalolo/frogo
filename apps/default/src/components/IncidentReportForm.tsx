import { useState, useEffect, useCallback, useRef } from 'react';
import {
  saveReport,
  loadReport,
  loadFolderReports,
  loadFolderWorkRestHistories,
  saveWorkRestHistory,
  emptyReport,
  buildIncidentFolderTitle,
  markIncidentFolderComplete,
  saveDraft,
  loadDraft,
  clearDraft,
  buildFinalSnapshot,
  isWitnessStatement,
  buildWitnessStatementLabel,
  isReportContentComplete,
  type IncidentReport,
  type IncidentFinalVersion,
  type WitnessStatementRecord,
  type AssistingPerson,
  type Witness,
} from '@/lib/incidentReportDB';
import {
  buildOfficialIncidentHtml,
  buildFinalFileName,
  findMissingRequiredFields,
  type MissingRequiredField,
} from '@/lib/incidentFinalHtml';
import { IncidentFinalizeComplete } from '@/components/IncidentFinalizeComplete';
import { WitnessStatementForm } from '@/components/WitnessStatementForm';
import { verifyManagerPasscode } from '@/lib/managerPasscode';
import { cn } from '@/lib/utils';
import { useFrogoUpdateProtection } from '@/lib/frogo-updates';
import type { WorkRestHistory } from '@/lib/workRestHistory';
import { IncidentChemicalTestingEvidenceEditor } from '@/components/IncidentChemicalTestingEvidence';

/** Shown when a save fails on the way out. The report stays open, nothing cleared. */
const CLOSE_SAVE_FAILED = 'This report could not be saved. Your information has been preserved. Please try again.';

/* ── Helpers ── */

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const CHECKLIST_ITEMS: { key: string; label: string }[] = [
  { key: 'safetyAddressed', label: 'Immediate safety concerns addressed' },
  { key: 'uscgContacted', label: 'United States Coast Guard contacted' },
  { key: 'separateReports', label: 'Separate report for every captain, crew, passenger, witness involved' },
  { key: 'paxWitnessList', label: 'Passenger and witness list completed' },
  { key: 'liabilityWaiver', label: 'Liability waiver located and stored' },
  { key: 'manifestLocated', label: 'Manifest located and stored' },
  { key: 'enteredInVesselLog', label: 'Incident entered into vessel log' },
  { key: 'breathalyzerRequired', label: 'Breathalyzer test required' },
  { key: 'breathalyzerCompleted', label: 'Breathalyzer test completed' },
  { key: 'drugTestRequired', label: 'Drug test required' },
  { key: 'drugTestScheduled', label: 'Management notified to schedule drug test' },
  { key: 'workRestRequired', label: '96-hour work/rest history required' },
  { key: 'workRestCompleted', label: '96-hour work/rest history completed' },
  { key: 'managementNotified', label: 'Management notified' },
  { key: 'marineCasualtyReviewed', label: "Captain's Manual marine-casualty procedure reviewed" },
];

const BOAT_NAMES: Record<string, string> = {
  calypso: 'Calypso', malolo: 'Malolo', quicksilver: 'Quicksilver',
};

function bringFieldIntoView(element: HTMLElement) {
  window.setTimeout(() => element.scrollIntoView({ block: 'center', behavior: 'smooth' }), 200);
}

/* ── Inline Input ── */

function Inp({ value, onChange, placeholder, type = 'text', className, id }: {
  value: string; onChange: (v: string) => void; placeholder?: string; type?: string; className?: string; id?: string;
}) {
  return (
    <input
      id={id}
      type={type}
      value={value}
      onFocus={(event) => bringFieldIntoView(event.currentTarget)}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      className={cn(
        'w-full bg-white border-b border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition-colors rounded-md',
        className,
      )}
    />
  );
}

function Sel({ value, onChange, options, id }: {
  value: string; onChange: (v: string) => void; options: { id: string; label: string }[]; id?: string;
}) {
  return (
    <select
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      className="w-full rounded-md border border-slate-300 bg-white px-2 py-1.5 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
    >
      <option value="">—</option>
      {options.map((o) => (
        <option key={o.id} value={o.id}>{o.label}</option>
      ))}
    </select>
  );
}

function Txa({ value, onChange, placeholder, rows = 3, id }: {
  value: string; onChange: (v: string) => void; placeholder?: string; rows?: number; id?: string;
}) {
  return (
    <textarea
      id={id}
      value={value}
      onFocus={(event) => bringFieldIntoView(event.currentTarget)}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={rows}
      className="w-full resize-vertical rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
    />
  );
}

function Chk({ checked, onChange, label }: {
  checked: boolean; onChange: (v: boolean) => void; label: string;
}) {
  return (
    <label className="flex items-center gap-2 cursor-pointer select-none">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="w-4 h-4 accent-amber-600 rounded"
      />
      <span className="text-xs text-white/70">{label}</span>
    </label>
  );
}

function YesNoBtn({ value, onChange, label }: {
  value: boolean | null; onChange: (v: boolean) => void; label: string;
}) {
  return (
    <div className="flex items-center gap-3">
      <span className="text-xs font-semibold text-white/70">{label}</span>
      <button
        type="button"
        onClick={() => onChange(true)}
        className={cn(
          'px-4 py-1.5 text-xs font-bold rounded-lg transition-all',
          value === true
            ? 'bg-emerald-700 text-emerald-100'
            : 'bg-white/5 text-white/30 hover:text-white/60',
        )}
      >
        Yes
      </button>
      <button
        type="button"
        onClick={() => onChange(false)}
        className={cn(
          'px-4 py-1.5 text-xs font-bold rounded-lg transition-all',
          value === false
            ? 'bg-red-800 text-red-100'
            : 'bg-white/5 text-white/30 hover:text-white/60',
        )}
      >
        No
      </button>
    </div>
  );
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="text-sm font-bold uppercase tracking-[0.12em] text-amber-400/90 mb-3 flex items-center gap-2"
      style={{ fontFamily: 'Georgia, serif' }}>
      <span className="w-1 h-4 rounded-full bg-amber-600/40 shrink-0" />
      {children}
    </h3>
  );
}

/* ── Person Row (for Assisting Persons / Witnesses) ── */

function PersonRow({ person, onChange, onRemove, showContact, index }: {
  person: AssistingPerson | Witness;
  onChange: (p: AssistingPerson | Witness) => void;
  onRemove: () => void;
  showContact: boolean;
  index: number;
}) {
  return (
    <div className="flex flex-wrap items-end gap-2 p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}>
      <div className="flex-1 min-w-[100px]">
        <label className="text-[9px] font-bold tracking-wide uppercase text-white/25 block mb-0.5">First Name</label>
        <Inp value={person.firstName} onChange={(v) => onChange({ ...person, firstName: v })} placeholder="First" />
      </div>
      <div className="flex-1 min-w-[100px]">
        <label className="text-[9px] font-bold tracking-wide uppercase text-white/25 block mb-0.5">Last Name</label>
        <Inp value={person.lastName} onChange={(v) => onChange({ ...person, lastName: v })} placeholder="Last" />
      </div>
      <div className="min-w-[110px]">
        <label className="text-[9px] font-bold tracking-wide uppercase text-white/25 block mb-0.5">Type</label>
        <Sel
          value={person.type}
          onChange={(v) => onChange({ ...person, type: v as 'Passenger' | 'Crew' })}
          options={[{ id: 'Passenger', label: 'Passenger' }, { id: 'Crew', label: 'Crew' }]}
        />
      </div>
      {showContact && (
        <>
          <div className="flex-[2] min-w-[130px]">
            <label className="text-[9px] font-bold tracking-wide uppercase text-white/25 block mb-0.5">Contact Info</label>
            <Inp
              value={(person as Witness).contactInfo || ''}
              onChange={(v) => onChange({ ...person, contactInfo: v } as Witness)}
              placeholder="Phone / Email"
            />
          </div>
          <div className="w-full">
            <label className="text-[9px] font-bold tracking-wide uppercase text-white/25 block mb-0.5">Witness Statement</label>
            <Txa
              value={(person as Witness).statement || ''}
              onChange={(v) => onChange({ ...person, statement: v } as Witness)}
              placeholder="Record this witness's statement in their own words..."
              rows={3}
            />
          </div>
        </>
      )}
      <button
        type="button"
        onClick={onRemove}
        className="shrink-0 px-2 py-1 text-[10px] font-bold text-red-400/60 hover:text-red-400 active:bg-red-900/20 rounded transition-all"
      >
        ✕ Remove
      </button>
    </div>
  );
}

/* ── Main Incident Report Form ── */

interface IncidentReportFormProps {
  boatKey: string; // 'calypso' | 'malolo' | 'quicksilver'
  reportId?: string; // if provided, load existing report
  /** The incident folder this report belongs to. Set by NEW REPORT after the folder is created. */
  parentIncidentId?: string;
  /** Folder details from the NEW REPORT start step, prefilled into a first blank report. */
  folderSeed?: {
    injuredName: string;
    incidentDate: string;
    folderTitle: string;
    incidentNumber: number;
  };
  onClose: () => void;
  onSaved: () => void;
  onStartWorkRestHistory?: (savedReport: IncidentReport) => void;
}

/** One saved record inside the current incident folder. */
interface FolderEntry {
  id: string;
  personName: string;
  personRole: string;
  complete: boolean;
  savedAt: string;
  /** A witness statement is listed and reopened separately from the report itself. */
  kind: 'report' | 'witness';
  label: string;
}

function formatSavedAt(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function downloadRecoveryDraft(report: IncidentReport) {
  const blob = new Blob([JSON.stringify({ ...report, htmlContent: '' }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Incident_Report_${report.boatName}_${report.id}_Recovery.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function pendingAttachmentNames(report: IncidentReport): string[] {
  const names: string[] = [];
  if (report.alcoholTestStripPhoto.startsWith('data:image/')) {
    names.push(report.alcoholTestStripPhotoName || 'Alcohol test strip photo');
  }
  if (report.signature.startsWith('data:image/') || report.signatureImageUrl?.startsWith('data:image/')) {
    names.push(report.signatureImageName || 'Incident report signature');
  }
  for (const version of report.finalVersions ?? []) {
    const snapshot = version.snapshot;
    if (snapshot.signatureImageUrl?.startsWith('data:image/') || snapshot.signature?.startsWith('data:image/')) {
      names.push(snapshot.signatureImageName || 'Final report signature');
    }
  }
  return [...new Set(names)];
}

function toFolderEntry(r: IncidentReport): FolderEntry {
  const witness = isWitnessStatement(r);
  const name = (r.personName || r.reporterName || '').trim() || 'Unnamed';
  return {
    id: r.id,
    personName: name,
    personRole: r.personRole || '',
    complete: isReportContentComplete(r),
    savedAt: r.savedAt || '',
    kind: witness ? 'witness' : 'report',
    label: witness ? buildWitnessStatementLabel(r) : name,
  };
}

export function IncidentReportForm({ boatKey, reportId, parentIncidentId, folderSeed, onClose, onSaved, onStartWorkRestHistory }: IncidentReportFormProps) {
  const boatName = BOAT_NAMES[boatKey] || boatKey;
  const [report, setReport] = useState<IncidentReport>(() => {
    const base = emptyReport(boatName);
    // A brand-new report opens inside the folder that NEW REPORT just created.
    if (parentIncidentId) base.parentIncidentId = parentIncidentId;
    if (folderSeed) {
      base.injuredName = folderSeed.injuredName;
      base.incidentDate = folderSeed.incidentDate;
      base.folderTitle = folderSeed.folderTitle;
      base.incidentNumber = folderSeed.incidentNumber;
    }
    return base;
  });
  const [loaded, setLoaded] = useState(false);
  const [saving, setSaving] = useState(false);
  const [savePhase, setSavePhase] = useState<'idle' | 'uploading' | 'saving'>('idle');
  const [saveMsg, setSaveMsg] = useState('');
  const [saveFailureDetail, setSaveFailureDetail] = useState('');
  const [saveFailed, setSaveFailed] = useState(false);
  const [workRestReviewWarning, setWorkRestReviewWarning] = useState('');
  const [folderEntries, setFolderEntries] = useState<FolderEntry[]>([]);
  /* Close / Finalize state. None of this changes a stored report until a save succeeds. */
  const [closing, setClosing] = useState(false);
  const [closeError, setCloseError] = useState('');
  const [missingFields, setMissingFields] = useState<MissingRequiredField[]>([]);
  const [confirmingFinalize, setConfirmingFinalize] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [revisionPin, setRevisionPin] = useState('');
  const [revisionError, setRevisionError] = useState('');
  const [finalDoc, setFinalDoc] = useState<{ html: string; fileName: string; version: number } | null>(null);
  /* Set while a witness statement for this same incident is open. */
  const [witnessTarget, setWitnessTarget] = useState<{ statementId?: string } | null>(null);
  const msgTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDirtyRef = useRef(false);
  /* Guards a second tap while a save or transition is already running. */
  const busyRef = useRef(false);

  /* Load existing report, preferring a newer unsaved draft if one exists */
  useEffect(() => {
    if (!reportId) { setLoaded(true); return; }
    let cancelled = false;
    loadReport(boatName, reportId).then((r) => {
      if (cancelled) return;
      const draft = loadDraft(reportId);
      if (r) {
        const draftIsNewer = draft != null && (!r.savedAt || (draft.savedAt ?? '') >= (r.savedAt ?? ''));
        setReport(draftIsNewer && draft != null ? { ...draft, cloudVersion: r.cloudVersion } : r);
      } else if (draft) {
        setReport(draft);
      }
      setLoaded(true);
    }).catch(() => {
      if (cancelled) return;
      const draft = loadDraft(reportId);
      if (draft) setReport(draft);
      setLoaded(true);
    });
    return () => { cancelled = true; };
  }, [boatName, reportId]);

  /* Set parent ID for linked reports */
  useEffect(() => {
    if (parentIncidentId && loaded) {
      setReport((prev) => ({ ...prev, parentIncidentId }));
    }
  }, [parentIncidentId, loaded]);

  /* The folder this report belongs to. Falls back to its own id for a legacy report. */
  const folderId = report.parentIncidentId || report.id;

  /* The folder's own name, which never changes once the folder is created. */
  const folderLabel = report.folderTitle
    || (report.injuredName.trim()
      ? buildIncidentFolderTitle(report.injuredName, report.incidentDate, report.incidentNumber ?? 1)
      : '');

  /* Reports and witness statements are listed separately inside the folder. */
  const reportEntries = folderEntries.filter((entry) => entry.kind === 'report');
  const witnessEntries = folderEntries.filter((entry) => entry.kind === 'witness');
  const pendingAttachments = pendingAttachmentNames(report);

  const refreshFolderList = useCallback(async (activeFolderId: string) => {
    try {
      const saved = await loadFolderReports(activeFolderId);
      setFolderEntries(saved.map(toFolderEntry));
    } catch { /* list is a convenience; the reports themselves are already stored */ }
  }, []);

  /* Show the reports already stored in this folder as soon as the form opens */
  useEffect(() => {
    if (!loaded) return;
    void refreshFolderList(folderId);
  }, [loaded, folderId, refreshFolderList]);

  /* Autosave a local draft while the crew types, so nothing is lost before a cloud save */
  useEffect(() => {
    if (!loaded) return;
    const timer = setTimeout(() => {
      if (isDirtyRef.current) saveDraft(report);
    }, 1500);
    return () => clearTimeout(timer);
  }, [report, loaded]);

  /* Warn on close if dirty */
  useEffect(() => {
    const handler = (e: BeforeUnloadEvent) => {
      if (isDirtyRef.current) e.preventDefault();
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);

  useEffect(() => {
    document.body.dataset.incidentReportOpen = 'true';
    return () => { delete document.body.dataset.incidentReportOpen; };
  }, []);

  const flagWorkRestHistoriesForReview = useCallback(async (previous: string, next: string) => {
    try {
      const histories = await loadFolderWorkRestHistories(folderId);
      await Promise.all(histories.map((history) => saveWorkRestHistory({
        ...history,
        reviewNeeded: true,
        reviewReason: `Professional medical treatment answer changed from ${previous || 'unanswered'} to ${next || 'unanswered'}. Review this history; it has been preserved.`,
      })));
      if (histories.length > 0) setWorkRestReviewWarning('Saved work/rest histories in this folder were preserved and flagged for review because the medical-treatment answer changed.');
    } catch {
      setWorkRestReviewWarning('The medical-treatment answer changed, but the existing work/rest histories could not be flagged right now. They were not deleted. Reopen the folder and review them.');
    }
  }, [folderId]);

  const update = useCallback(<K extends keyof IncidentReport>(key: K, value: IncidentReport[K]) => {
    if (key === 'medicalTreatmentBeyondFirstAid' && report.medicalTreatmentBeyondFirstAid !== value) {
      void flagWorkRestHistoriesForReview(report.medicalTreatmentBeyondFirstAid || '', String(value || ''));
    }
    setReport((prev) => ({ ...prev, [key]: value }));
    isDirtyRef.current = true;
  }, [report.medicalTreatmentBeyondFirstAid, flagWorkRestHistoriesForReview]);

  const showMsg = useCallback((msg: string, duration = 3000) => {
    if (msgTimer.current) clearTimeout(msgTimer.current);
    setSaveMsg(msg);
    msgTimer.current = setTimeout(() => setSaveMsg(''), duration);
  }, []);

  /**
   * Saves one report under its OWN existing report id and confirms it is stored
   * before returning it. Never creates a second record for the same report.
   * Takes the report to save explicitly so a caller can persist a snapshot it
   * has just built without waiting on a state update.
   */
  const persistReport = useCallback(async (source: IncidentReport): Promise<IncidentReport | null> => {
    if (!source.injuredName.trim()) {
      setSaveFailed(true);
      setSaveFailureDetail("Enter the injured party's full name before saving.");
      showMsg("Enter the injured party's full name before saving.", 5000);
      return null;
    }
    if (!source.incidentDate) {
      setSaveFailed(true);
      setSaveFailureDetail('Enter the incident date before saving.');
      showMsg('Enter the incident date before saving.', 5000);
      return null;
    }
    if (!source.vessel.trim()) {
      setSaveFailed(true);
      setSaveFailureDetail('Choose the boat before saving.');
      showMsg('Choose the boat before saving.', 5000);
      return null;
    }

    setSaving(true);
    setSavePhase('uploading');
    setSaveFailed(false);
    setSaveFailureDetail('');
    showMsg('Preparing attachments...', 120000);
    let recovery: IncidentReport = source;
    try {
      const now = new Date().toISOString();
      const personName = (source.personName || source.reporterName || '').trim();
      const toSave: IncidentReport = {
        ...source,
        personName,
        parentIncidentId: source.parentIncidentId || source.id,
        createdAt: source.createdAt || now,
        title: source.title || folderLabel,
        vessel: source.vessel || boatName,
        htmlContent: '',
      };
      recovery = toSave;

      const confirmed = await saveReport(toSave, (progress) => {
        recovery = progress.report;
        setReport(progress.report);
        setSavePhase(progress.stage);
        if (progress.stage === 'uploading') {
          showMsg(progress.attachmentName ? `Uploading ${progress.attachmentName}...` : 'Attachments ready. Preparing report fields...', 120000);
        } else {
          showMsg('Saving report fields and attachment references...', 120000);
        }
      });
      setReport(confirmed);
      isDirtyRef.current = false;
      setCloseError('');
      clearDraft(confirmed.id);
      showMsg('✓ Fully saved.', 2500);
      onSaved();
      void refreshFolderList(confirmed.parentIncidentId || confirmed.id);
      return confirmed;
    } catch (e) {
      // Keep the report open and on screen. Nothing is cleared on failure.
      setReport(recovery);
      saveDraft(recovery);
      setSaveFailed(true);
      const detail = e instanceof Error ? e.message : '';
      const userDetail = detail || 'Save did not complete. Your report is still open - tap Save Report to retry.';
      setSaveFailureDetail(userDetail);
      showMsg(userDetail, 8000);
      return null;
    } finally {
      setSaving(false);
      setSavePhase('idle');
    }
  }, [boatName, folderLabel, showMsg, onSaved, refreshFolderList]);

  /**
   * Saves the report currently open and confirms it is stored before returning it.
   */
  const saveCurrent = useCallback(
    (): Promise<IncidentReport | null> => persistReport(report),
    [persistReport, report],
  );

  const handleStartWorkRestHistory = useCallback(async () => {
    if (!onStartWorkRestHistory || busyRef.current) return;
    busyRef.current = true;
    try {
      const saved = await saveCurrent();
      if (!saved) {
        setCloseError(CLOSE_SAVE_FAILED);
        return;
      }
      onStartWorkRestHistory(saved);
    } finally {
      busyRef.current = false;
    }
  }, [onStartWorkRestHistory, saveCurrent]);

  /**
   * Save Report / Save and Close, guarded against double taps. Closes only after
   * the save has been confirmed stored, so a failure leaves the report on screen.
   */
  const doSave = useCallback(async (closeAfter = false) => {
    if (busyRef.current) return false;
    busyRef.current = true;
    try {
      const confirmed = await saveCurrent();
      if (!confirmed) return false;
      if (closeAfter) setTimeout(() => onClose(), 800);
      return true;
    } finally {
      busyRef.current = false;
    }
  }, [saveCurrent, onClose]);

  /**
   * CLOSE - saves anything unsaved to the SAME report id, confirms the save
   * landed in the shared library, then leaves. A failed save keeps the report
   * open with everything the crew entered still on screen.
   */
  const handleClose = useCallback(async () => {
    if (busyRef.current) return;
    setCloseError('');
    if (!isDirtyRef.current) {
      onClose();
      return;
    }
    busyRef.current = true;
    setClosing(true);
    try {
      const confirmed = await persistReport(report);
      if (!confirmed) {
        setCloseError(CLOSE_SAVE_FAILED);
        return;
      }
      onClose();
    } finally {
      setClosing(false);
      busyRef.current = false;
    }
  }, [persistReport, report, onClose]);

  /** Takes the crew straight to a required field that is still blank. */
  const focusMissingField = useCallback((field: MissingRequiredField) => {
    const el = document.getElementById(field.elementId);
    if (!el) return;
    el.scrollIntoView({ block: 'center', behavior: 'smooth' });
    window.setTimeout(() => {
      if (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement) {
        el.focus({ preventScroll: true });
      }
    }, 350);
  }, []);

  /** FINALIZE step 1 - check every required field, then ask for confirmation. */
  const beginFinalize = useCallback(() => {
    setCloseError('');
    const missing = findMissingRequiredFields(report);
    setMissingFields(missing);
    if (missing.length > 0) {
      showMsg(
        missing.length === 1
          ? '1 required field still needs to be completed before this report can be finalized.'
          : `${missing.length} required fields still need to be completed before this report can be finalized.`,
        9000,
      );
      focusMissingField(missing[0]);
      return;
    }
    setRevisionPin('');
    setRevisionError('');
    setConfirmingFinalize(true);
  }, [report, showMsg, focusMissingField]);

  /**
   * FINALIZE step 2 - saves and verifies the complete report, sets its status to
   * Final, then builds the standalone official HTML document from that snapshot.
   * The editable source report is kept; a revision is appended as a new version.
   */
  const runFinalize = useCallback(async () => {
    if (busyRef.current) return;
    const isRevision = report.finalStatus === 'Final';
    if (isRevision) {
      const authorized = await verifyManagerPasscode(revisionPin.trim());
      if (!authorized) {
        setRevisionError('That manager passcode was not recognized. A revised final version needs an authorized user.');
        return;
      }
    }
    busyRef.current = true;
    setFinalizing(true);
    setRevisionError('');
    try {
      const missing = findMissingRequiredFields(report);
      if (missing.length > 0) {
        setMissingFields(missing);
        setConfirmingFinalize(false);
        focusMissingField(missing[0]);
        return;
      }

      /* Every witness statement filed against this incident goes into the document. */
      const activeFolderId = report.parentIncidentId || report.id;
      let witnessRecords: WitnessStatementRecord[] = [];
      let completedWorkRestHistories: WorkRestHistory[] = [];
      try {
        const folderRecords = await loadFolderReports(activeFolderId);
        setFolderEntries(folderRecords.map(toFolderEntry));
        witnessRecords = folderRecords.filter(isWitnessStatement);
        completedWorkRestHistories = (await loadFolderWorkRestHistories(activeFolderId)).filter((history) => history.status === 'Complete' && history.reportId === report.id);
      } catch {
        setConfirmingFinalize(false);
        setSaveFailed(true);
        showMsg('The witness statements or completed work/rest histories in this folder could not be read, so nothing was exported. Check the connection and try again.', 9000);
        return;
      }

      const now = new Date().toISOString();
      const version = (report.finalVersions?.length ?? 0) + 1;
      const finalizedBy = (report.personName || report.reporterName || 'Crew').trim();
      const finalized: IncidentReport = {
        ...report,
        finalStatus: 'Final',
        finalizedAt: now,
        finalizedBy,
        status: report.status === 'open' || report.status === 'investigating' ? 'resolved' : report.status,
      };
      const fileName = buildFinalFileName(finalized, version);
      const newVersion: IncidentFinalVersion = {
        version,
        finalizedAt: now,
        finalizedBy,
        fileName,
        snapshot: buildFinalSnapshot(finalized),
        witnessStatements: witnessRecords.map((w) => ({
          id: w.id,
          personName: w.personName,
          reporterName: w.reporterName,
          personRole: w.personRole,
          reporterTelephone: w.reporterTelephone,
          reporterAddress: w.reporterAddress,
          statementsText: w.statementsText,
          statementDate: w.statementDate,
          statementTime: w.statementTime,
          signature: w.signature,
          signatureImageUrl: w.signatureImageUrl,
          signatureDate: w.signatureDate,
          savedAt: w.savedAt,
          createdAt: w.createdAt,
        })),
        workRestHistories: completedWorkRestHistories,
      };
      const toSave: IncidentReport = {
        ...finalized,
        finalVersions: [...(report.finalVersions ?? []), newVersion],
      };

      const confirmed = await persistReport(toSave);
      if (!confirmed) {
        // Nothing was exported and nothing was cleared: the report stays open.
        setCloseError(CLOSE_SAVE_FAILED);
        return;
      }
      /* The folder reads Completed in the library once its report is official. */
      try {
        await markIncidentFolderComplete(activeFolderId, finalizedBy || 'Crew');
      } catch { /* the report and its document are already stored */ }
      setConfirmingFinalize(false);
      const html = buildOfficialIncidentHtml(confirmed, { version, finalizedAt: now, finalizedBy }, witnessRecords, completedWorkRestHistories);
      setFinalDoc({ html, fileName, version });
      const witnessNote = witnessRecords.length > 0
        ? ` ${witnessRecords.length} witness statement${witnessRecords.length === 1 ? '' : 's'} included.`
        : '';
      const workRestNote = completedWorkRestHistories.length > 0
        ? ` ${completedWorkRestHistories.length} completed work/rest worksheet${completedWorkRestHistories.length === 1 ? '' : 's'} included.`
        : '';
      showMsg(`✓ Finalized. Official document stored with this report.${witnessNote}${workRestNote}`, 7000);
    } finally {
      setFinalizing(false);
      busyRef.current = false;
    }
  }, [report, revisionPin, persistReport, focusMissingField, showMsg]);

  useFrogoUpdateProtection({
    id: `incident-report:${report.id}`,
    isDirty: () => isDirtyRef.current,
    isBusy: () => saving,
    save: () => doSave(false),
    snapshot: () => ({ reportId: report.id }),
  });

  /**
   * START ANOTHER WITNESS STATEMENT - saves and verifies the incident report
   * first, then opens a blank witness statement joined to the same incident.
   * No folder is created and no injured-party report is added.
   */
  const handleStartWitnessStatement = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const saved = await saveCurrent();
      if (!saved) {
        // Save failed: the incident report stays open exactly as it is.
        setCloseError(CLOSE_SAVE_FAILED);
        return;
      }
      setWitnessTarget({});
    } finally {
      busyRef.current = false;
    }
  }, [saveCurrent]);

  /** Reopens one saved witness statement on its own. */
  const openWitnessStatement = useCallback((statementId: string) => {
    setWitnessTarget({ statementId });
  }, []);

  /** A witness statement was stored: refresh the folder list and return to the report. */
  const handleWitnessSaved = useCallback(() => {
    onSaved();
    void refreshFolderList(report.parentIncidentId || report.id);
  }, [onSaved, refreshFolderList, report.parentIncidentId, report.id]);

  /* ── Assisting Persons ── */
  const addAssistingPerson = () => {
    const persons = [...(report.assistingPersons || [])];
    persons.push({ firstName: '', lastName: '', type: 'Crew' });
    update('assistingPersons', persons);
  };

  const updateAssistingPerson = (idx: number, p: AssistingPerson | Witness) => {
    const persons = [...(report.assistingPersons || [])];
    persons[idx] = p as AssistingPerson;
    update('assistingPersons', persons);
  };

  const removeAssistingPerson = (idx: number) => {
    const persons = (report.assistingPersons || []).filter((_, i) => i !== idx);
    update('assistingPersons', persons);
  };

  /* ── Witnesses ── */
  const addWitness = () => {
    const witnesses = [...(report.witnesses || [])];
    witnesses.push({ firstName: '', lastName: '', type: 'Passenger', contactInfo: '', statement: '' });
    update('witnesses', witnesses);
  };

  const updateWitness = (idx: number, w: AssistingPerson | Witness) => {
    const witnesses = [...(report.witnesses || [])];
    witnesses[idx] = w as Witness;
    update('witnesses', witnesses);
  };

  const removeWitness = (idx: number) => {
    const witnesses = (report.witnesses || []).filter((_, i) => i !== idx);
    update('witnesses', witnesses);
  };

  const handleAlcoholStripPhoto = useCallback((file?: File) => {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      showMsg('Choose a photo of the alcohol test strip.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      update('alcoholTestStripPhoto', String(reader.result || ''));
      update('alcoholTestStripPhotoName', file.name || 'Alcohol test strip photo');
    };
    reader.readAsDataURL(file);
  }, [showMsg, update]);

  /* ── Checklist ── */
  const toggleChecklist = (key: string) => {
    const chk = { ...(report.checklist || {}) };
    chk[key] = !chk[key];
    update('checklist', chk);
  };

  if (!loaded) {
    return (
      <div className="fixed inset-0 z-[10650] flex items-center justify-center" style={{ background: 'rgba(8,4,2,0.96)' }}>
        <div className="w-8 h-8 border-2 rounded-full animate-spin" style={{ borderColor: 'rgba(180,150,100,0.2)', borderTopColor: '#D4C5A0' }} />
      </div>
    );
  }

  return (
    <div className="incident-report-light fixed inset-0 z-[10650] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <style>{`
        .incident-report-light input,
        .incident-report-light select,
        .incident-report-light textarea {
          background: #ffffff !important;
          color: #0f172a !important;
          border-color: #cbd5e1 !important;
        }
        .incident-report-light input::placeholder,
        .incident-report-light textarea::placeholder { color: #94a3b8 !important; }
        .incident-report-light label { color: #475569 !important; }
        .incident-report-light .text-white\\/70,
        .incident-report-light .text-white\\/30,
        .incident-report-light .text-white\\/25,
        .incident-report-light .text-white\\/20 { color: #475569 !important; }
      `}</style>
      {/* ── Header (stays on screen while the form scrolls) ── */}
      <div
        className="relative z-40 shrink-0 flex items-center justify-between gap-2 border-b border-sky-200 bg-white px-3 py-2.5 shadow-sm"
        style={{ paddingTop: 'calc(0.625rem + env(safe-area-inset-top, 0px))' }}
      >
        <button
          onClick={handleClose}
          disabled={saving || closing}
          aria-label="Back out of this incident report, saving anything not yet saved"
          className="frogos-nav-hit flex shrink-0 items-center gap-1.5 rounded-xl bg-slate-900 px-3 text-sm font-bold text-white shadow transition-all hover:bg-slate-800 active:bg-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 disabled:opacity-50"
        >
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" aria-hidden="true"><polyline points="15 18 9 12 15 6" /></svg>
          <span className="whitespace-nowrap">{closing ? 'Saving...' : 'Back'}</span>
        </button>

        <div className="min-w-0 flex-1 text-center">
          <span className="block truncate text-[12px] font-bold uppercase tracking-[0.15em] text-slate-800" style={{ fontFamily: 'Georgia, serif' }}>
            Incident Report — {boatName}
          </span>
          <span className="mt-0.5 flex items-center justify-center gap-1.5">
            <span
              className={cn(
                'rounded-full px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide',
                report.finalStatus === 'Final' ? 'bg-slate-900 text-white' : 'bg-amber-100 text-amber-800',
              )}
            >
              {report.finalStatus === 'Final' ? 'Final' : 'Draft'}
            </span>
            {saving && (
              <span role="status" className="shrink-0 text-[10px] font-semibold text-sky-800">
                {savePhase === 'uploading' ? 'Uploading attachments' : 'Saving report fields'}
              </span>
            )}
            {saveMsg && (
              <span className={cn('truncate text-[10px] font-semibold', saveMsg.startsWith('✓') ? 'text-emerald-700' : 'text-amber-700')}>
                {saveMsg}
              </span>
            )}
          </span>
        </div>

        <span className="w-[84px] shrink-0" aria-hidden="true" />
      </div>

      {/* ── Scrollable Form ── */}
      <div
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
        style={{
          scrollbarWidth: 'thin',
          scrollbarColor: '#3d2b18 transparent',
          overscrollBehavior: 'contain',
          WebkitOverflowScrolling: 'touch',
        }}
      >
        <div className="max-w-lg mx-auto flex flex-col gap-5">

          {/* WARNING */}
          <div className="bg-red-900/20 border border-red-700/30 rounded-xl p-3 text-center">
            <p className="text-[11px] font-bold text-red-300 leading-relaxed">
              ⚠ Do not provide internal incident reports to the United States Coast Guard without management approval.
            </p>
          </div>

          {/* INCIDENT FOLDER */}
          <div className="rounded-xl border border-sky-200 bg-white p-3">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Incident Folder</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">
              {folderLabel || "Enter the injured party's name and incident date"}
            </p>
            <p className="mt-1 text-[10px] text-slate-500">
              Report ID {report.id.slice(0, 8).toUpperCase()}
              {report.savedAt ? ` · saved ${formatSavedAt(report.savedAt)}` : ' · not saved yet'}
            </p>
            {reportEntries.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-2">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                  Reports saved in this folder ({reportEntries.length})
                </p>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {reportEntries.map((entry) => {
                    const isCurrent = entry.id === report.id;
                    return (
                      <li
                        key={entry.id}
                        className={cn(
                          'flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-lg px-2.5 py-2 text-[11px]',
                          isCurrent ? 'bg-sky-50 ring-1 ring-sky-200' : 'bg-slate-50',
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">
                          {entry.personName}
                          {entry.personRole ? <span className="font-normal text-slate-500"> · {entry.personRole}</span> : null}
                        </span>
                        <span className="flex shrink-0 items-center gap-2">
                          <span
                            className={cn(
                              'rounded-full px-2 py-0.5 text-[9px] font-bold uppercase',
                              entry.complete ? 'bg-emerald-100 text-emerald-800' : 'bg-amber-100 text-amber-800',
                            )}
                          >
                            {entry.complete ? 'Complete' : 'Incomplete'}
                          </span>
                          <span className="text-[10px] text-slate-500">{formatSavedAt(entry.savedAt)}</span>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}

            {witnessEntries.length > 0 && (
              <div className="mt-3 border-t border-slate-200 pt-2">
                <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">
                  Witness statements ({witnessEntries.length})
                </p>
                <ul className="mt-1.5 flex flex-col gap-1.5">
                  {witnessEntries.map((entry) => (
                    <li key={entry.id}>
                      <button
                        onClick={() => openWitnessStatement(entry.id)}
                        className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg bg-slate-50 px-2.5 py-2 text-left text-[11px] hover:bg-sky-50 active:bg-sky-100"
                      >
                        <span className="min-w-0 flex-1 truncate font-semibold text-slate-900">{entry.label}</span>
                        <span className="shrink-0 text-[10px] font-bold uppercase text-sky-800">Open</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>

          {closeError && (
            <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-50 p-3">
              <p className="text-[12px] font-bold text-red-900">{closeError}</p>
              {saveFailureDetail && (
                <p className="mt-1 text-[11px] text-red-800">{saveFailureDetail}</p>
              )}
              {pendingAttachments.length > 0 && (
                <p className="mt-1 text-[11px] text-red-800">Attachments pending: {pendingAttachments.join(', ')}</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <button
                  onClick={() => doSave(false)}
                  disabled={saving || closing}
                  className="min-h-11 rounded-lg bg-red-800 px-4 py-2 text-[11px] font-bold text-white hover:bg-red-700 disabled:opacity-40"
                >
                  Try saving again
                </button>
                <button
                  type="button"
                  onClick={() => downloadRecoveryDraft(report)}
                  className="min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 text-[11px] font-bold text-red-900 hover:bg-red-50"
                >
                  Download recovery draft
                </button>
              </div>
            </div>
          )}

          {missingFields.length > 0 && (
            <div role="alert" className="rounded-xl border-2 border-amber-400 bg-amber-50 p-3">
              <p className="text-[12px] font-bold text-amber-900">
                Finish these required fields before finalizing this report:
              </p>
              <ul className="mt-2 flex flex-col gap-1">
                {missingFields.map((field) => (
                  <li key={field.elementId}>
                    <button
                      onClick={() => focusMissingField(field)}
                      className="flex min-h-11 w-full items-center justify-between gap-2 rounded-lg border border-amber-300 bg-white px-3 py-2 text-left text-[11px] font-semibold text-amber-900 hover:bg-amber-100"
                    >
                      <span className="min-w-0 truncate">{field.label}</span>
                      <span className="shrink-0 text-[10px] font-bold uppercase text-amber-700">Go to field</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {saveFailed && !closeError && (
            <div role="alert" className="rounded-xl border border-red-300 bg-red-50 p-3">
              <p className="text-[11px] font-bold text-red-800">This report is still open and nothing was cleared.</p>
              <p className="mt-0.5 text-[10px] text-red-700">{saveFailureDetail || 'Fix the highlighted details, then tap Save Report to retry.'}</p>
              {pendingAttachments.length > 0 && (
                <p className="mt-1 text-[10px] text-red-800">Attachments pending: {pendingAttachments.join(', ')}</p>
              )}
              <button
                type="button"
                onClick={() => downloadRecoveryDraft(report)}
                className="mt-2 min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 text-[11px] font-bold text-red-900 hover:bg-red-50"
              >
                Download recovery draft
              </button>
            </div>
          )}

          {report.finalStatus === 'Final' && (
            <div className="rounded-xl border border-slate-300 bg-white p-3">
              <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Official status</p>
              <p className="mt-0.5 text-sm font-bold text-slate-900">
                FINAL{(report.finalVersions?.length ?? 0) > 1 ? ` · revised version ${report.finalVersions?.length}` : ''}
              </p>
              <p className="mt-1 text-[10px] text-slate-600">
                Finalized {formatSavedAt(report.finalizedAt || '')}
                {report.finalizedBy ? ` by ${report.finalizedBy}` : ''}. This report stays editable. Saving an edit does
                not change the official document already exported; a manager can create a revised final version below.
              </p>
              {(report.finalVersions?.length ?? 0) > 0 && (
                <ul className="mt-2 flex flex-col gap-1">
                  {(report.finalVersions ?? []).map((v) => (
                    <li key={v.version} className="break-all rounded-lg bg-slate-50 px-2.5 py-1.5 text-[10px] text-slate-700">
                      <span className="font-bold">v{v.version}</span> · {v.fileName} · {formatSavedAt(v.finalizedAt)}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}

          {/* ── INCIDENT INFORMATION ── */}
          <div>
            <SectionTitle>Incident Information</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="incident-vessel" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Vessel</label>
                <Sel id="incident-vessel" value={report.vessel} onChange={(v) => update('vessel', v)} options={Object.entries(BOAT_NAMES).map(([k, v]) => ({ id: v, label: v }))} />
              </div>
              <div>
                <label htmlFor="incident-date" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Date of Incident</label>
                <input id="incident-date" type="date" value={report.incidentDate} onChange={(e) => update('incidentDate', e.target.value)}
                  className="w-full bg-[#0f0804] text-sm text-white/90 border-b border-white/15 px-1 py-0.5 outline-none focus:border-amber-500/60" />
              </div>
              <div>
                <label htmlFor="incident-time" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Approximate Time</label>
                <Inp id="incident-time" value={report.incidentTime} onChange={(v) => update('incidentTime', v)} placeholder="e.g. 2:30" type="time" />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">AM / PM</label>
                <Sel value={report.amPm} onChange={(v) => update('amPm', v as 'AM' | 'PM')} options={[{ id: 'AM', label: 'AM' }, { id: 'PM', label: 'PM' }]} />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="incident-location" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Vessel Location</label>
                <Inp id="incident-location" value={report.vesselLocation} onChange={(v) => update('vesselLocation', v)} placeholder="e.g. Mala Wharf, Honolua Bay" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Weather Conditions</label>
                <Inp value={report.weatherConditions} onChange={(v) => update('weatherConditions', v)} placeholder="e.g. Clear, 10kt wind, 2ft swell" />
              </div>
            </div>
          </div>

          {/* ── PERSON PROVIDING REPORT ── */}
          <div>
            <SectionTitle>Person Providing Report</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="incident-person-name" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Full Name</label>
                <input
                  id="incident-person-name"
                  type="text"
                  value={report.reporterName}
                  onFocus={(event) => bringFieldIntoView(event.currentTarget)}
                  onChange={(e) => {
                    update('reporterName', e.target.value);
                    update('personName', e.target.value);
                  }}
                  placeholder="First and last name"
                  autoComplete="name"
                  className="w-full bg-white border-b border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition-colors rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="incident-person-role" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Role in this incident</label>
                <input
                  id="incident-person-role"
                  type="text"
                  value={report.personRole}
                  onFocus={(event) => bringFieldIntoView(event.currentTarget)}
                  onChange={(e) => update('personRole', e.target.value)}
                  placeholder="e.g. Captain, Crew, Passenger, Witness"
                  className="w-full bg-white border-b border-slate-300 px-2 py-1.5 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100 transition-colors rounded-md"
                />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Address</label>
                <Inp value={report.reporterAddress} onChange={(v) => update('reporterAddress', v)} placeholder="Street, city, state, zip" />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Telephone</label>
                <Inp value={report.reporterTelephone} onChange={(v) => update('reporterTelephone', v)} placeholder="(808) 555-0123" type="tel" />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Status</label>
                <Sel value={report.reporterStatus} onChange={(v) => update('reporterStatus', v as any)}
                  options={[{ id: 'Passenger', label: 'Passenger' }, { id: 'Employee', label: 'Employee' }, { id: 'Other', label: 'Other' }]} />
              </div>
              {report.reporterStatus === 'Other' && (
                <div className="sm:col-span-2">
                  <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">If Other, describe</label>
                  <Inp value={report.reporterStatusOther} onChange={(v) => update('reporterStatusOther', v)} placeholder="Specify..." />
                </div>
              )}
            </div>
          </div>

          {/* ── INJURED PARTY ── */}
          <div>
            <SectionTitle>Injured Party</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="sm:col-span-2">
                <label htmlFor="incident-injured-name" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Full Name</label>
                <Inp id="incident-injured-name" value={report.injuredName} onChange={(v) => update('injuredName', v)} placeholder="First and last name" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Address</label>
                <Inp value={report.injuredAddress} onChange={(v) => update('injuredAddress', v)} placeholder="Street, city, state, zip" />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Status</label>
                <Sel value={report.injuredStatus} onChange={(v) => update('injuredStatus', v as any)}
                  options={[{ id: 'Passenger', label: 'Passenger' }, { id: 'Employee', label: 'Employee' }, { id: 'Other', label: 'Other' }]} />
              </div>
              {report.injuredStatus === 'Other' && (
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">If Other, describe</label>
                  <Inp value={report.injuredStatusOther} onChange={(v) => update('injuredStatusOther', v)} placeholder="Specify..." />
                </div>
              )}
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Height</label>
                <Inp value={report.injuredHeight} onChange={(v) => update('injuredHeight', v)} placeholder='e.g. 5&apos;10&quot;' />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Weight</label>
                <Inp value={report.injuredWeight} onChange={(v) => update('injuredWeight', v)} placeholder="e.g. 180 lbs" />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Build</label>
                <Inp value={report.injuredBuild} onChange={(v) => update('injuredBuild', v)} placeholder="e.g. Medium, Athletic" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Overall Health</label>
                <Inp value={report.injuredHealth} onChange={(v) => update('injuredHealth', v)} placeholder="e.g. Good, Fair, Poor" />
              </div>
              <div className="sm:col-span-2">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Known Medical Conditions</label>
                <Inp value={report.injuredConditions} onChange={(v) => update('injuredConditions', v)} placeholder="List any known conditions..." />
              </div>
            </div>
          </div>

          {/* ── MEDICAL TREATMENT AND DUTY STATUS ── */}
          <div className="rounded-xl border-2 border-sky-200 bg-white p-3">
            <SectionTitle>Medical Treatment &amp; Work/Rest Collection</SectionTitle>
            <p className="mb-2 text-[11px] leading-relaxed text-slate-700">This answer prompts collection of a work/rest history only. It is not a final regulatory-reportability determination.</p>
            <label htmlFor="incident-medical-treatment" className="mb-1 block text-xs font-bold text-slate-800">Was professional medical treatment beyond first aid administered?</label>
            <Sel id="incident-medical-treatment" value={report.medicalTreatmentBeyondFirstAid || ''} onChange={(v) => update('medicalTreatmentBeyondFirstAid', v as IncidentReport['medicalTreatmentBeyondFirstAid'])} options={[{ id: 'Yes', label: 'Yes' }, { id: 'No', label: 'No' }, { id: 'Unknown', label: 'Unknown' }]} />
            {report.medicalTreatmentBeyondFirstAid === 'Yes' && <div className="mt-3 rounded-lg border-2 border-amber-400 bg-amber-50 p-3"><p className="text-sm font-bold text-amber-950">Collect a 96-hour work/rest history</p><p className="mt-1 text-[11px] text-amber-900">A manager must choose the captain or crew member. No history is created automatically.</p><button type="button" onClick={handleStartWorkRestHistory} disabled={!onStartWorkRestHistory || saving || closing} className="mt-3 min-h-12 w-full rounded-lg bg-amber-700 px-4 text-sm font-bold text-white hover:bg-amber-800 disabled:opacity-50">Complete 96-Hour Work/Rest History</button></div>}
            {report.injuredStatus === 'Employee' && <div className="mt-4"><label htmlFor="incident-routine-duty" className="mb-1 block text-xs font-bold text-slate-800">Did this injury render the employee unfit to perform routine vessel duties?</label><Sel id="incident-routine-duty" value={report.routineDutiesUnfit || ''} onChange={(v) => update('routineDutiesUnfit', v as IncidentReport['routineDutiesUnfit'])} options={[{ id: 'Yes', label: 'Yes' }, { id: 'No', label: 'No' }, { id: 'Unknown', label: 'Unknown' }]} /></div>}
            {workRestReviewWarning && <p role="alert" className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-[11px] font-semibold text-amber-950">{workRestReviewWarning}</p>}
          </div>

          {/* ── INCIDENT PROCEDURES CHECKLIST ── */}
          <div>
            <SectionTitle>Incident Procedures Checklist</SectionTitle>
            <div className="flex flex-col gap-1.5 p-3 rounded-lg" style={{ background: 'rgba(255,255,255,0.02)', border: '1px solid rgba(255,255,255,0.06)' }}>
              {CHECKLIST_ITEMS.map((item) => (
                <Chk
                  key={item.key}
                  checked={report.checklist?.[item.key] || false}
                  onChange={() => toggleChecklist(item.key)}
                  label={item.label}
                />
              ))}
            </div>
          </div>

          {/* ── INCIDENT DESCRIPTION ── */}
          <div>
            <SectionTitle>Incident Description</SectionTitle>
            <p className="text-[10px] text-white/25 mb-2">
              Include all statements made by the injured party. Do not limit the amount of text.
            </p>
            <Txa
              id="incident-description"
              value={report.incidentDescription}
              onChange={(v) => update('incidentDescription', v)}
              placeholder="Describe the incident in exact detail. Include what happened, how it happened, where on the vessel it occurred, what was said, and all relevant circumstances..."
              rows={6}
            />
          </div>

          {/* ── RESPONSE ACTIONS ── */}
          <div>
            <SectionTitle>Response Actions</SectionTitle>
            <p className="text-[10px] text-white/25 mb-2">Actions taken by the person completing the report:</p>
            <div className="flex flex-wrap gap-x-5 gap-y-2 mb-3">
              <Chk checked={report.cprPerformed} onChange={(v) => update('cprPerformed', v)} label="CPR Performed" />
              <Chk checked={report.aedUsed} onChange={(v) => update('aedUsed', v)} label="AED Used" />
              <Chk checked={report.oxygenAdministered} onChange={(v) => update('oxygenAdministered', v)} label="Oxygen Administered" />
              <Chk checked={report.bandageFirstAid} onChange={(v) => update('bandageFirstAid', v)} label="Bandage / First Aid" />
            </div>
            <div className="mb-3">
              <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Other Action Taken</label>
              <Inp value={report.otherAction} onChange={(v) => update('otherAction', v)} placeholder="Describe any other action taken..." />
            </div>
            <div>
              <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Actions Observed Being Taken by USCG</label>
              <Txa value={report.uscgActions} onChange={(v) => update('uscgActions', v)} placeholder="Describe any USCG actions observed..." rows={2} />
            </div>
          </div>

          {/* ── FLOTATION DEVICE ── */}
          <div>
            <SectionTitle>Flotation Device</SectionTitle>
            <YesNoBtn
              value={report.usedFlotationDevice}
              onChange={(v) => update('usedFlotationDevice', v)}
              label="Was the injured person using a flotation device?"
            />
            {report.usedFlotationDevice && (
              <div className="mt-3 grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Device Type</label>
                  <Sel
                    value={report.flotationDeviceType}
                    onChange={(v) => update('flotationDeviceType', v as any)}
                    options={[
                      { id: 'Noodle', label: 'Noodle' },
                      { id: 'Boogie Board', label: 'Boogie Board' },
                      { id: 'Life Jacket', label: 'Life Jacket' },
                      { id: 'Other', label: 'Other' },
                    ]}
                  />
                </div>
                {report.flotationDeviceType === 'Other' && (
                  <div>
                    <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Describe Device</label>
                    <Inp value={report.flotationDeviceOther} onChange={(v) => update('flotationDeviceOther', v)} placeholder="Specify device..." />
                  </div>
                )}
              </div>
            )}
          </div>

          {/* ── STATEMENTS ── */}
          <div>
            <SectionTitle>Statements</SectionTitle>
            <YesNoBtn
              value={report.statementsMade}
              onChange={(v) => update('statementsMade', v)}
              label="Were verbal statements made by the injured person or witnesses?"
            />
            {report.statementsMade && (
              <div className="mt-3">
                <label className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">
                  Record exactly what was said
                </label>
                <Txa
                  value={report.statementsText}
                  onChange={(v) => update('statementsText', v)}
                  placeholder="Record the exact words spoken by each person..."
                  rows={4}
                />
              </div>
            )}
          </div>

          {/* ── ASSISTING PERSONS ── */}
          <div>
            <SectionTitle>Assisting Persons</SectionTitle>
            <div className="flex flex-col gap-2 mb-3">
              {(report.assistingPersons || []).map((p, i) => (
                <PersonRow
                  key={i}
                  index={i}
                  person={p}
                  onChange={(v) => updateAssistingPerson(i, v)}
                  onRemove={() => removeAssistingPerson(i)}
                  showContact={false}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={addAssistingPerson}
              className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-[10px] font-bold text-amber-400/70 hover:text-amber-300 active:bg-amber-900/20 transition-all"
              style={{ border: '1px dashed rgba(245,158,11,0.25)' }}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
              Add Person
            </button>
          </div>

          {/* ── WITNESSES ── */}
          <div>
            <SectionTitle>Witnesses</SectionTitle>
            <div className="flex flex-col gap-2 mb-3">
              {(report.witnesses || []).map((w, i) => (
                <PersonRow
                  key={i}
                  index={i}
                  person={w}
                  onChange={(v) => updateWitness(i, v)}
                  onRemove={() => removeWitness(i)}
                  showContact={true}
                />
              ))}
            </div>
            <button
              type="button"
              onClick={addWitness}
              className="flex items-center gap-1 rounded-lg px-3 py-1.5 text-[10px] font-bold text-amber-400/70 hover:text-amber-300 active:bg-amber-900/20 transition-all"
              style={{ border: '1px dashed rgba(245,158,11,0.25)' }}
            >
              <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" /></svg>
              Add Witness
            </button>
          </div>

          <IncidentChemicalTestingEvidenceEditor value={report.chemicalTestingEvidence} onChange={(value) => update('chemicalTestingEvidence', value)} />

          {/* ── ALCOHOL TEST STRIP ── */}
          <div>
            <SectionTitle>Alcohol Test Strip Evidence</SectionTitle>
            <p className="mb-2 text-[10px] text-slate-600">Take a photo or choose an image of the test strip. It is stored with this incident report.</p>
            <label className="flex min-h-11 w-full cursor-pointer items-center justify-center gap-2 rounded-lg border-2 border-dashed border-sky-300 bg-sky-50 px-3 py-3 text-xs font-bold text-sky-800 hover:bg-sky-100">
              <input
                type="file"
                accept="image/*"
                capture="environment"
                className="sr-only"
                onChange={(event) => handleAlcoholStripPhoto(event.target.files?.[0])}
              />
              <span>{report.alcoholTestStripPhoto ? 'Replace alcohol test strip photo' : 'Take or add test strip photo'}</span>
            </label>
            {report.alcoholTestStripPhoto && (
              <div className="mt-3 rounded-lg border border-slate-200 bg-white p-2">
                <img src={report.alcoholTestStripPhoto} alt="Alcohol test strip evidence" className="max-h-64 w-full rounded object-contain" />
                <p className="mt-1 truncate text-[10px] text-slate-500">{report.alcoholTestStripPhotoName || 'Alcohol test strip photo'}</p>
              </div>
            )}
          </div>

          {/* ── SIGNATURE ── */}
          <div>
            <SectionTitle>Signature</SectionTitle>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor="incident-signature" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">
                  Signature of Person Providing Report
                </label>
                <Inp
                  id="incident-signature"
                  value={report.signature}
                  onChange={(v) => update('signature', v)}
                  placeholder="Type full name to sign"
                  className="font-[cursive] text-lg italic"
                />
                {report.signatureImageUrl && (
                  <img src={report.signatureImageUrl} alt="Saved report signature" className="mt-2 max-h-24 max-w-full rounded border border-slate-200 bg-white p-1" />
                )}
              </div>
              <div>
                <label htmlFor="incident-signature-date" className="text-[10px] font-bold uppercase tracking-wider text-white/30 block mb-1">Date</label>
                <input
                  id="incident-signature-date"
                  type="date"
                  value={report.signatureDate}
                  onChange={(e) => update('signatureDate', e.target.value)}
                  className="w-full bg-[#0f0804] text-sm text-white/90 border-b border-white/15 px-1 py-0.5 outline-none focus:border-amber-500/60"
                />
              </div>
            </div>
            <p className="text-[9px] text-white/20 mt-2">Type your full name as a digital signature. Touchscreen signature supported on compatible devices.</p>
          </div>

          <p className="pb-1 text-[11px] leading-relaxed text-slate-600">
            Finish &amp; Export saves and verifies this report, marks it Final, and creates the standalone Kahikolu LTD
            official HTML document inside this same incident folder. Every witness statement filed against this incident
            is included. The report stays in Frogo and stays editable.
          </p>

        </div>
      </div>

      {/* ── One bottom action bar: Save, Finish & Export, Start Another Witness Statement ── */}
      <div
        className="relative z-40 shrink-0 border-t border-slate-300 bg-white px-3 py-3 shadow-[0_-2px_10px_rgba(15,23,42,0.08)]"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto flex max-w-lg flex-col gap-2">
          <div className="flex items-stretch gap-2">
            <button
              onClick={() => doSave(false)}
              disabled={saving || closing || finalizing}
              className="min-h-12 shrink-0 rounded-xl border border-slate-300 bg-white px-5 py-3 text-sm font-bold text-slate-800 hover:bg-slate-100 active:bg-slate-200 disabled:opacity-40 transition-all"
            >
              {saving && !closing ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={beginFinalize}
              disabled={saving || closing || finalizing}
              className="min-h-12 flex-1 rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow hover:bg-emerald-600 active:bg-emerald-800 disabled:opacity-40 transition-all"
            >
              {finalizing
                ? 'Finalizing...'
                : report.finalStatus === 'Final'
                  ? 'Create Revised Final Version'
                  : 'Finish & Export'}
            </button>
          </div>
          <button
            onClick={handleStartWitnessStatement}
            disabled={saving || closing || finalizing}
            className="min-h-12 w-full rounded-xl border border-sky-300 bg-sky-50 px-4 py-3 text-sm font-bold text-sky-900 hover:bg-sky-100 active:bg-sky-200 disabled:opacity-40 transition-all"
          >
            Start Another Witness Statement
          </button>
        </div>
      </div>

      {/* ── Finalize confirmation ── */}
      {confirmingFinalize && (
        <div className="fixed inset-0 z-[10760] flex items-end justify-center bg-slate-900/70 p-3 sm:items-center">
          <div role="dialog" aria-modal="true" aria-labelledby="finalize-title" className="w-full max-w-md rounded-2xl border border-slate-300 bg-white p-4 shadow-2xl">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Kahikolu LTD</p>
            <h2 id="finalize-title" className="mt-1 text-base font-bold text-slate-900" style={{ fontFamily: 'Georgia, serif' }}>
              Finalize this incident report for official use? The saved report will remain available in Frogo.
            </h2>
            <p className="mt-2 text-[11px] leading-relaxed text-slate-600">
              {report.finalStatus === 'Final'
                ? 'This report is already Final. A revised final version will be created and saved beside the earlier official document, which is not replaced.'
                : 'The report is saved and verified first, its status becomes Final, and the official HTML document is stored in this incident folder.'}
            </p>

            {report.finalStatus === 'Final' && (
              <div className="mt-3">
                <label htmlFor="revision-pin" className="block text-[10px] font-bold uppercase tracking-wider text-slate-600">
                  Manager passcode required for a revised final version
                </label>
                <input
                  id="revision-pin"
                  type="password"
                  inputMode="numeric"
                  autoComplete="off"
                  maxLength={4}
                  value={revisionPin}
                  onChange={(e) => { setRevisionPin(e.target.value.replace(/\D/g, '')); setRevisionError(''); }}
                  placeholder="4-digit passcode"
                  className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-center text-lg tracking-[0.4em] text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
                />
                {revisionError && <p role="alert" className="mt-1.5 text-[11px] font-semibold text-red-700">{revisionError}</p>}
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2 sm:flex-row-reverse">
              <button
                onClick={runFinalize}
                disabled={finalizing || (report.finalStatus === 'Final' && revisionPin.length !== 4)}
                className="min-h-12 flex-1 rounded-xl bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800 active:bg-black disabled:opacity-40"
              >
                {finalizing
                  ? 'Finalizing...'
                  : report.finalStatus === 'Final'
                    ? 'Create Revised Final Version'
                    : 'Finalize and export'}
              </button>
              <button
                onClick={() => { setConfirmingFinalize(false); setRevisionError(''); }}
                disabled={finalizing}
                className="min-h-12 flex-1 rounded-xl border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
              >
                Keep editing
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Witness statement for this same incident ── */}
      {witnessTarget && (
        <WitnessStatementForm
          parent={report}
          statementId={witnessTarget.statementId}
          onSaved={handleWitnessSaved}
          onClose={() => setWitnessTarget(null)}
        />
      )}

      {/* ── Completion screen for the official document ── */}
      {finalDoc && (
        <IncidentFinalizeComplete
          report={report}
          html={finalDoc.html}
          fileName={finalDoc.fileName}
          version={finalDoc.version}
          onClose={() => setFinalDoc(null)}
        />
      )}
    </div>
  );
}
