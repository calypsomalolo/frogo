import { useCallback, useEffect, useRef, useState } from 'react';
import {
  saveReport,
  loadReport,
  saveDraft,
  loadDraft,
  clearDraft,
  buildWitnessStatementRecord,
  buildWitnessStatementLabel,
  type IncidentReport,
} from '@/lib/incidentReportDB';

/**
 * Witness statement for an incident that already exists.
 *
 * The statement is its own permanent record with its own statement ID, filed in
 * the same incident folder as the primary report. It never creates a folder and
 * never touches the incident report it belongs to.
 */

const SAVE_FAILED = 'This witness statement could not be saved. Your information has been preserved. Please try again.';

interface WitnessStatementFormProps {
  /** The primary incident report this statement belongs to. */
  parent: IncidentReport;
  /** Set when reopening a statement that was already saved. */
  statementId?: string;
  onSaved: (saved: IncidentReport) => void;
  onClose: () => void;
}

function Field({ label, htmlFor, children, required }: {
  label: string; htmlFor: string; children: React.ReactNode; required?: boolean;
}) {
  return (
    <div>
      <label htmlFor={htmlFor} className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-600">
        {label}
        {required ? <span className="ml-1 text-red-700">required</span> : null}
      </label>
      {children}
    </div>
  );
}

const inputClass =
  'w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100';

function downloadRecoveryDraft(report: IncidentReport) {
  const blob = new Blob([JSON.stringify({ ...report, htmlContent: '' }, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Witness_Statement_${report.id}_Recovery.json`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function WitnessStatementForm({ parent, statementId, onSaved, onClose }: WitnessStatementFormProps) {
  const [statement, setStatement] = useState<IncidentReport>(() => buildWitnessStatementRecord(parent, statementId));
  const [loaded, setLoaded] = useState(!statementId);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState('');
  const [error, setError] = useState('');
  const dirtyRef = useRef(false);
  const busyRef = useRef(false);

  /* Reopen a saved statement without pulling in any other witness's answers. */
  useEffect(() => {
    if (!statementId) return;
    let cancelled = false;
    loadReport(parent.boatName, statementId)
      .then((stored) => {
        if (cancelled) return;
        const draft = loadDraft(statementId);
        if (stored) {
          const draftIsNewer = draft != null && (!stored.savedAt || (draft.savedAt ?? '') >= (stored.savedAt ?? ''));
          setStatement(draftIsNewer && draft != null ? { ...draft, cloudVersion: stored.cloudVersion } : stored);
        } else if (draft) {
          setStatement(draft);
        }
        setLoaded(true);
      })
      .catch(() => {
        if (cancelled) return;
        const draft = loadDraft(statementId);
        if (draft) setStatement(draft);
        setLoaded(true);
      });
    return () => { cancelled = true; };
  }, [parent.boatName, statementId]);

  /* Keep a local draft while the witness types, so nothing is lost before a save. */
  useEffect(() => {
    if (!loaded) return;
    const timer = window.setTimeout(() => {
      if (dirtyRef.current) saveDraft(statement);
    }, 1500);
    return () => window.clearTimeout(timer);
  }, [statement, loaded]);

  const update = useCallback(<K extends keyof IncidentReport>(key: K, value: IncidentReport[K]) => {
    setStatement((prev) => ({ ...prev, [key]: value }));
    dirtyRef.current = true;
    setError('');
  }, []);

  const witnessName = (statement.personName || statement.reporterName || '').trim();

  /** Saves the statement under its own statement id and confirms the cloud write. */
  const persist = useCallback(async (): Promise<IncidentReport | null> => {
    if (!witnessName) {
      setError("Enter the witness's full name before saving.");
      document.getElementById('witness-name')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return null;
    }
    if (!(statement.statementsText || '').trim()) {
      setError('Enter the witness statement before saving.');
      document.getElementById('witness-statement')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return null;
    }
    if (!(statement.signature || statement.signatureImageUrl || '').trim()) {
      setError('The witness must sign the statement before it can be saved.');
      document.getElementById('witness-signature')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return null;
    }

    setSaving(true);
    setMsg('Preparing attachments...');
    let recovery: IncidentReport = statement;
    try {
      const now = new Date().toISOString();
      const toSave: IncidentReport = {
        ...statement,
        recordKind: 'witness_statement',
        statementsMade: true,
        personName: witnessName,
        reporterName: witnessName,
        parentIncidentId: statement.parentIncidentId || parent.parentIncidentId || parent.id,
        witnessOfReportId: statement.witnessOfReportId || parent.id,
        createdAt: statement.createdAt || now,
        htmlContent: '',
      };
      toSave.title = buildWitnessStatementLabel(toSave);
      recovery = toSave;

      const confirmed = await saveReport(toSave, (progress) => {
        recovery = progress.report;
        setStatement(progress.report);
        setMsg(progress.attachmentName
          ? `Uploading ${progress.attachmentName}...`
          : progress.stage === 'saving' ? 'Saving statement fields and attachment references...' : 'Attachments ready...');
      });
      dirtyRef.current = false;
      clearDraft(confirmed.id);
      setStatement(confirmed);
      setMsg('Witness statement saved.');
      onSaved(confirmed);
      return confirmed;
    } catch (e) {
      setStatement(recovery);
      saveDraft(recovery);
      setError(e instanceof Error && e.message ? `${SAVE_FAILED} (${e.message})` : SAVE_FAILED);
      setMsg('');
      return null;
    } finally {
      setSaving(false);
    }
  }, [statement, witnessName, parent, onSaved]);

  const handleSave = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    try {
      const confirmed = await persist();
      if (confirmed) window.setTimeout(() => onClose(), 700);
    } finally {
      busyRef.current = false;
    }
  }, [persist, onClose]);

  const handleClose = useCallback(async () => {
    if (busyRef.current) return;
    if (!dirtyRef.current) {
      onClose();
      return;
    }
    busyRef.current = true;
    try {
      const confirmed = await persist();
      if (confirmed) onClose();
    } finally {
      busyRef.current = false;
    }
  }, [persist, onClose]);

  if (!loaded) {
    return (
      <div className="fixed inset-0 z-[10720] flex items-center justify-center bg-slate-50">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-slate-300 border-t-slate-700" />
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[10720] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <div
        className="relative z-40 shrink-0 border-b border-sky-200 bg-white px-3 py-2.5 shadow-sm"
        style={{ paddingTop: 'calc(0.625rem + env(safe-area-inset-top, 0px))' }}
      >
        <div className="mx-auto flex max-w-lg items-center justify-between gap-2">
          <button
            onClick={handleClose}
            disabled={saving}
            className="flex min-h-11 shrink-0 items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-semibold text-sky-800 hover:bg-sky-50 active:bg-sky-100 disabled:opacity-40"
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            {saving ? 'Saving...' : 'Close'}
          </button>
          <div className="min-w-0 flex-1 text-center">
            <span className="block truncate text-[12px] font-bold uppercase tracking-[0.14em] text-slate-800" style={{ fontFamily: 'Georgia, serif' }}>
              Witness Statement
            </span>
            <span className="block truncate text-[10px] text-slate-500">
              {statement.vessel} · {statement.incidentDate}
              {statement.injuredName ? ` · ${statement.injuredName}` : ''}
            </span>
          </div>
          <span className="w-[64px] shrink-0" aria-hidden="true" />
        </div>
      </div>

      <div
        className="min-h-0 flex-1 overflow-y-auto px-3 py-4"
        style={{ overscrollBehavior: 'contain', WebkitOverflowScrolling: 'touch' }}
      >
        <div className="mx-auto flex max-w-lg flex-col gap-4">
          <div className="rounded-xl border border-sky-200 bg-white p-3">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">Attached to incident</p>
            <p className="mt-0.5 text-sm font-bold text-slate-900">{statement.folderTitle || statement.injuredName || 'Incident'}</p>
            <p className="mt-1 text-[10px] text-slate-500">
              Statement ID {statement.id.slice(0, 8).toUpperCase()}
              {statement.savedAt ? ' · saved' : ' · not saved yet'}
              {' · '}Incident ID {(statement.parentIncidentId || '').slice(0, 8).toUpperCase()}
            </p>
          </div>

          {error && (
            <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-50 p-3">
              <p className="text-[12px] font-bold text-red-900">{error}</p>
              <button
                type="button"
                onClick={() => downloadRecoveryDraft(statement)}
                className="mt-2 min-h-11 rounded-lg border border-red-300 bg-white px-4 py-2 text-[11px] font-bold text-red-900 hover:bg-red-50"
              >
                Download recovery draft
              </button>
            </div>
          )}
          {msg && !error && (
            <p role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-semibold text-emerald-900">
              {msg}
            </p>
          )}

          <Field label="Witness full name" htmlFor="witness-name" required>
            <input
              id="witness-name"
              type="text"
              autoComplete="name"
              value={statement.personName}
              onChange={(e) => { update('personName', e.target.value); update('reporterName', e.target.value); }}
              placeholder="First and last name"
              className={inputClass}
            />
          </Field>

          <Field label="Role or relationship to the incident" htmlFor="witness-role">
            <input
              id="witness-role"
              type="text"
              value={statement.personRole}
              onChange={(e) => update('personRole', e.target.value)}
              placeholder="e.g. Passenger, Crew, Bystander, Parent of injured party"
              className={inputClass}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Telephone" htmlFor="witness-phone">
              <input
                id="witness-phone"
                type="tel"
                inputMode="tel"
                autoComplete="tel"
                value={statement.reporterTelephone}
                onChange={(e) => update('reporterTelephone', e.target.value)}
                placeholder="(808) 555-0123"
                className={inputClass}
              />
            </Field>
            <Field label="Email or address" htmlFor="witness-contact">
              <input
                id="witness-contact"
                type="text"
                value={statement.reporterAddress}
                onChange={(e) => update('reporterAddress', e.target.value)}
                placeholder="Email or mailing address"
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Witness statement" htmlFor="witness-statement" required>
            <textarea
              id="witness-statement"
              rows={8}
              value={statement.statementsText}
              onChange={(e) => update('statementsText', e.target.value)}
              placeholder="Record what this witness saw and heard, in their own words..."
              className={`${inputClass} resize-y`}
            />
          </Field>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Field label="Statement date" htmlFor="witness-date" required>
              <input
                id="witness-date"
                type="date"
                value={statement.statementDate || ''}
                onChange={(e) => update('statementDate', e.target.value)}
                className={inputClass}
              />
            </Field>
            <Field label="Statement time" htmlFor="witness-time">
              <input
                id="witness-time"
                type="time"
                value={statement.statementTime || ''}
                onChange={(e) => update('statementTime', e.target.value)}
                className={inputClass}
              />
            </Field>
          </div>

          <Field label="Witness signature" htmlFor="witness-signature" required>
            <input
              id="witness-signature"
              type="text"
              value={statement.signature}
              onChange={(e) => update('signature', e.target.value)}
              placeholder="Witness types their full name to sign"
              className={`${inputClass} font-[cursive] text-lg italic`}
            />
            {statement.signatureImageUrl && (
              <img src={statement.signatureImageUrl} alt="Saved witness signature" className="mt-2 max-h-24 max-w-full rounded border border-slate-200 bg-white p-1" />
            )}
          </Field>

          <Field label="Date signed" htmlFor="witness-signature-date">
            <input
              id="witness-signature-date"
              type="date"
              value={statement.signatureDate}
              onChange={(e) => update('signatureDate', e.target.value)}
              className={inputClass}
            />
          </Field>

          <p className="text-[11px] leading-relaxed text-slate-600">
            This statement is stored with the incident report under its own permanent statement ID. Saving it returns you
            to the incident report, and it is included in the official export under Witness Statements.
          </p>
        </div>
      </div>

      <div
        className="relative z-40 shrink-0 border-t border-slate-300 bg-white px-3 py-3"
        style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}
      >
        <div className="mx-auto max-w-lg">
          <button
            onClick={handleSave}
            disabled={saving}
            className="min-h-14 w-full rounded-xl bg-emerald-700 px-4 py-3 text-sm font-bold text-white shadow hover:bg-emerald-600 active:bg-emerald-800 disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Save Witness Statement'}
          </button>
        </div>
      </div>
    </div>
  );
}
