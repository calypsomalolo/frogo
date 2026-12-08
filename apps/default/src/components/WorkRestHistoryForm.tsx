import { useCallback, useEffect, useMemo, useState } from 'react';
import { fetchShiftsFromProject } from '@/lib/homebaseService';
import { loadAllCaptainLogs } from '@/lib/logLibraryCloud';
import type { Shift } from '@/stores/calendarStore';
import {
  loadWorkRestDraft,
  saveWorkRestDraft,
  saveWorkRestHistory,
  type IncidentReport,
} from '@/lib/incidentReportDB';
import {
  buildWorkRestHistoryHtml,
  formatHawaiiDateTime,
  isWorkRestHistoryComplete,
  localHawaiiToInstant,
  toHawaiiLocalInput,
  clipWorkRestHistoryActivities,
  fillUnverifiedRestGaps,
  workRestReviewIssues,
  workRestTotals,
  workRestPeriod,
  type WorkRestActivity,
  type WorkRestCategory,
  type WorkRestHistory,
} from '@/lib/workRestHistory';
import { verifyManagerPasscode } from '@/lib/managerPasscode';
import { cn } from '@/lib/utils';

interface WorkRestHistoryFormProps {
  folderId: string;
  reports: IncidentReport[];
  histories: WorkRestHistory[];
  initialHistoryId?: string;
  onClose: () => void;
  onSaved: () => void;
}

interface CrewOption {
  name: string;
  role: string;
  reportId: string;
}

interface CaptainLogReference {
  recordId: string;
  vessel: string;
  logDate: string;
  matchedNames: string[];
}

function normalizedName(value: string): string {
  return value.trim().toLocaleLowerCase().replace(/\s+/g, ' ');
}

function durationLabel(minutes: number): string {
  const wholeMinutes = Math.round(minutes);
  return `${Math.floor(wholeMinutes / 60)}h ${wholeMinutes % 60}m`;
}

const CATEGORIES: WorkRestCategory[] = ['Work', 'Rest', 'Rest (Unverified)', 'Other Duty', 'Unknown', 'Work / duty', 'Off duty', 'Actual sleep', 'Other activity'];

function normalizeTime(value: string): string {
  const match = (value || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  const marker = (match[3] || '').toUpperCase();
  if (minute > 59 || hour > 23) return '';
  if (marker === 'PM' && hour < 12) hour += 12;
  if (marker === 'AM' && hour === 12) hour = 0;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
}

function shiftToLocalRange(shift: Shift): { start: string; end: string } | null {
  const startTime = normalizeTime(shift.startTime);
  let endTime = normalizeTime(shift.endTime);
  if (!shift.date || !startTime || !endTime) return null;
  let endDate = shift.date;
  if (endTime <= startTime) {
    const next = new Date(`${shift.date}T12:00:00-10:00`);
    next.setUTCDate(next.getUTCDate() + 1);
    endDate = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(next);
  }
  const startInstant = new Date(`${shift.date}T${startTime}:00-10:00`).toISOString();
  const endInstant = new Date(`${endDate}T${endTime}:00-10:00`).toISOString();
  return { start: toHawaiiLocalInput(startInstant), end: toHawaiiLocalInput(endInstant) };
}

function makeActivity(category: WorkRestCategory = 'Unknown'): WorkRestActivity {
  return { id: crypto.randomUUID(), start: '', end: '', category, activity: '', notes: '' };
}

function newHistory(report: IncidentReport, folderId: string, personName: string, personRole: string): WorkRestHistory | null {
  const period = workRestPeriod(report.incidentDate, report.incidentTime, report.amPm);
  if (!period) return null;
  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    folderId,
    reportId: report.id,
    vessel: report.vessel || report.boatName,
    incidentDate: report.incidentDate,
    incidentTime: report.incidentTime,
    amPm: report.amPm,
    personName,
    personRole,
    periodStart: period.start,
    periodEnd: period.end,
    activities: [],
    additionalComments: '',
    personConfirmed: false,
    signature: '',
    signatureDate: '',
    status: 'Draft',
    reviewNeeded: false,
    reviewReason: '',
    createdAt: now,
    savedAt: '',
    savedBy: 'Manager',
  };
}

function makeHtmlDownload(history: WorkRestHistory) {
  const html = buildWorkRestHistoryHtml(history);
  const url = URL.createObjectURL(new Blob([html], { type: 'text/html' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Work-Rest-History-${history.personName.replace(/[^a-z0-9]+/gi, '-')}-${history.incidentDate}.html`;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function printHistory(history: WorkRestHistory) {
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.open();
  win.document.write(buildWorkRestHistoryHtml(history));
  win.document.close();
  win.focus();
  window.setTimeout(() => win.print(), 250);
}

export function WorkRestHistoryForm({ folderId, reports, histories, initialHistoryId, onClose, onSaved }: WorkRestHistoryFormProps) {
  const incidentReports = useMemo(() => reports.filter((report) => !['witness_statement', 'cg2692', 'cg2692b', 'work_rest_96h'].includes(report.recordKind || '')), [reports]);
  const crewOptions = useMemo(() => {
    const options: CrewOption[] = [];
    const seen = new Set<string>();
    const add = (name: string, role: string, reportId: string) => {
      const clean = name.trim();
      if (!clean || !/captain|crew/i.test(role)) return;
      const key = clean.toLowerCase();
      if (seen.has(key)) return;
      seen.add(key);
      options.push({ name: clean, role: /captain|master/i.test(role) ? 'Captain' : 'Crew', reportId });
    };
    for (const report of incidentReports) {
      add(report.reporterName || report.personName, report.personRole, report.id);
      for (const person of report.assistingPersons || []) {
        if (person.type === 'Crew') add(`${person.firstName} ${person.lastName}`, 'Crew', report.id);
      }
    }
    return options;
  }, [incidentReports]);

  const [selectedPersonKey, setSelectedPersonKey] = useState('');
  const [manualName, setManualName] = useState('');
  const [manualRole, setManualRole] = useState<'Captain' | 'Crew'>('Crew');
  const [sourceReportId, setSourceReportId] = useState(incidentReports[0]?.id || '');
  const [history, setHistory] = useState<WorkRestHistory | null>(null);
  const [homebaseSuggestions, setHomebaseSuggestions] = useState<Shift[]>([]);
  const [homebaseState, setHomebaseState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [captainLogMatches, setCaptainLogMatches] = useState<CaptainLogReference[]>([]);
  const [captainLogState, setCaptainLogState] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [saveState, setSaveState] = useState<'idle' | 'saving' | 'error'>('idle');
  const [message, setMessage] = useState('');
  const [managerPin, setManagerPin] = useState('');
  const [managerAuthorized, setManagerAuthorized] = useState(false);
  const [managerError, setManagerError] = useState('');
  const [autoOpenedHistoryId, setAutoOpenedHistoryId] = useState('');

  const sourceReport = incidentReports.find((report) => report.id === sourceReportId) || incidentReports[0];
  const selectedCrew = crewOptions.find((person) => `${person.name}|${person.reportId}` === selectedPersonKey);

  useEffect(() => {
    if (!history) return;
    const timer = window.setTimeout(() => saveWorkRestDraft(history), 500);
    return () => window.clearTimeout(timer);
  }, [history]);

  const refreshSourceEvidence = useCallback(async () => {
    if (!history) return;
    const start = new Date(history.periodStart).getTime();
    const end = new Date(history.periodEnd).getTime();
    setHomebaseState('loading');
    setCaptainLogState('loading');
    const [shiftResult, logResult] = await Promise.allSettled([fetchShiftsFromProject(), loadAllCaptainLogs()]);
    if (shiftResult.status === 'fulfilled') {
      const personId = (history.homebaseEmployeeId || '').trim();
      const name = normalizedName(history.personName);
      const relevant = shiftResult.value.filter((shift) => {
        const idMatch = Boolean(personId && shift.employeeId && shift.employeeId === personId);
        const nameMatch = !personId && normalizedName(shift.employeeName) === name;
        if (!(idMatch || nameMatch) || shift.shiftStatus !== 'Published') return false;
        const range = shiftToLocalRange(shift);
        if (!range) return false;
        const shiftStart = localHawaiiToInstant(range.start);
        const shiftEnd = localHawaiiToInstant(range.end);
        return shiftStart != null && shiftEnd != null && shiftEnd > start && shiftStart < end;
      });
      setHomebaseSuggestions(relevant);
      setHomebaseState('ready');
    } else {
      setHomebaseSuggestions([]);
      setHomebaseState('unavailable');
    }
    if (logResult.status === 'fulfilled') {
      const firstDate = toHawaiiLocalInput(history.periodStart).slice(0, 10);
      const lastDate = toHawaiiLocalInput(history.periodEnd).slice(0, 10);
      const name = normalizedName(history.personName);
      const matches = logResult.value.flatMap((record) => {
        if (record.logDate < firstDate || record.logDate > lastDate || !record.completeFormData) return [];
        try {
          const data = JSON.parse(record.completeFormData) as Record<string, unknown>;
          const fields = ['captain', 'firstMate', 'secondMate', 'crew', 'dcCaptain', 'dcCrew', 'pmCaptain', 'pmFirstMate', 'pmSecondMate', 'pmCrew', 'ssCaptain', 'ssCrew'];
          const matchedNames = fields.flatMap((field) => String(data[field] || '').split(/[;,]/).map((entry) => entry.trim()).filter((entry) => entry && normalizedName(entry) === name));
          return matchedNames.length ? [{ recordId: record.recordId, vessel: record.vessel, logDate: record.logDate, matchedNames: [...new Set(matchedNames)] }] : [];
        } catch {
          return [];
        }
      });
      setCaptainLogMatches(matches);
      setCaptainLogState('ready');
    } else {
      setCaptainLogMatches([]);
      setCaptainLogState('unavailable');
    }
  }, [history?.id, history?.personName, history?.homebaseEmployeeId, history?.periodStart, history?.periodEnd]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshSourceEvidence(); }, 350);
    return () => window.clearTimeout(timer);
  }, [refreshSourceEvidence]);

  const authorizeManager = useCallback(async () => {
    const authorized = await verifyManagerPasscode(managerPin.trim());
    if (authorized) {
      setManagerAuthorized(true);
      setManagerError('');
      setManagerPin('');
      return;
    }
    setManagerError('That manager passcode was not recognized.');
  }, [managerPin]);

  const updateHistory = useCallback((patch: Partial<WorkRestHistory>) => {
    setHistory((current) => current ? { ...current, ...patch } : current);
    setSaveState('idle');
    setMessage('');
  }, []);

  const startNewHistory = useCallback(() => {
    const chosen = selectedCrew;
    const name = chosen?.name || manualName.trim();
    const role = chosen?.role || manualRole;
    if (!sourceReport || !name) {
      setMessage('Select a captain or crew member and an incident report first.');
      return;
    }
    const existingForPerson = histories.find((item) => item.personName.trim().toLowerCase() === name.trim().toLowerCase());
    if (existingForPerson) {
      setMessage(`A separate history for ${existingForPerson.personName} already exists in this incident folder. Open or edit that saved history instead.`);
      return;
    }
    const created = newHistory(sourceReport, folderId, name, role);
    if (!created) {
      setMessage('Enter a valid incident date and time in the incident report before starting this 96-hour history.');
      return;
    }
    setSelectedPersonKey('');
    setManualName('');
    setHistory(created);
    setMessage('A separate draft is open for the selected person.');
  }, [selectedCrew, manualName, manualRole, sourceReport, folderId, histories]);

  const openHistory = useCallback((saved: WorkRestHistory) => {
    const local = loadWorkRestDraft(saved.id);
    setHistory(local && (local.savedAt || '') >= (saved.savedAt || '') ? local : saved);
    setMessage('');
    setSaveState('idle');
  }, []);

  useEffect(() => {
    if (!managerAuthorized || !initialHistoryId || history || autoOpenedHistoryId === initialHistoryId) return;
    const saved = histories.find((item) => item.id === initialHistoryId);
    if (!saved) return;
    setAutoOpenedHistoryId(initialHistoryId);
    openHistory(saved);
  }, [managerAuthorized, initialHistoryId, history, autoOpenedHistoryId, histories, openHistory]);

  const handleSave = useCallback(async (complete: boolean) => {
    if (!history || saveState === 'saving') return;
    const next: WorkRestHistory = { ...clipWorkRestHistoryActivities(history), status: complete ? 'Complete' : 'Draft' };
    if (complete && !isWorkRestHistoryComplete(next)) {
      setSaveState('error');
      setMessage('To complete this history, resolve every gap, overlap, unverified-rest or unknown interval, then record the person’s confirmation, typed signature, and signature date.');
      return;
    }
    setSaveState('saving');
    setMessage('Saving and confirming this worksheet…');
    try {
      const confirmed = await saveWorkRestHistory(next);
      setHistory(confirmed);
      setSaveState('idle');
      setMessage(complete ? 'History saved as complete.' : 'Draft saved to the incident folder.');
      onSaved();
    } catch (error) {
      setSaveState('error');
      setMessage(error instanceof Error ? error.message : 'The history could not be saved. Your local draft is preserved.');
    }
  }, [history, saveState, onSaved]);

  const addActivity = useCallback(() => {
    if (!history) return;
    updateHistory({ activities: [...history.activities, makeActivity()] });
  }, [history, updateHistory]);

  const updateActivity = useCallback((activityId: string, patch: Partial<WorkRestActivity>) => {
    if (!history) return;
    const now = new Date().toISOString();
    updateHistory({ activities: history.activities.map((activity) => {
      if (activity.id !== activityId) return activity;
      const current = activity as unknown as Record<string, unknown>;
      const auditTrail = Object.entries(patch).filter(([key, value]) => current[key] !== value).map(([key, value]) => ({ at: now, by: 'Manager', change: key, from: String(current[key] ?? ''), to: String(value ?? '') }));
      return { ...activity, ...patch, updatedAt: now, updatedBy: 'Manager', auditTrail: [...(activity.auditTrail || []), ...auditTrail] };
    }) });
  }, [history, updateHistory]);

  const removeActivity = useCallback((activityId: string) => {
    if (!history) return;
    updateHistory({ activities: history.activities.filter((activity) => activity.id !== activityId) });
  }, [history, updateHistory]);

  const addScheduledShift = useCallback((shift: Shift) => {
    if (!history || history.activities.some((activity) => activity.scheduledSuggestion && activity.sourceReference === `Homebase schedule ${shift.id}`)) return;
    const range = shiftToLocalRange(shift);
    const startInstant = range ? localHawaiiToInstant(range.start) : null;
    const endInstant = range ? localHawaiiToInstant(range.end) : null;
    if (startInstant == null || endInstant == null || !Number.isFinite(startInstant) || !Number.isFinite(endInstant)) return;
    const clippedStart = Math.max(startInstant, new Date(history.periodStart).getTime());
    const clippedEnd = Math.min(endInstant, new Date(history.periodEnd).getTime());
    if (clippedEnd <= clippedStart) return;
    const activity: WorkRestActivity = {
      id: crypto.randomUUID(),
      start: toHawaiiLocalInput(new Date(clippedStart).toISOString()),
      end: toHawaiiLocalInput(new Date(clippedEnd).toISOString()),
      category: 'Unknown',
      activity: shift.department || shift.role || 'Scheduled shift',
      notes: 'Scheduled — confirm against actual clock records. This is not verified work time.',
      scheduledSuggestion: true,
      evidenceSource: 'Homebase schedule',
      sourceReference: `Homebase schedule ${shift.id}`,
      sourceVerified: false,
    };
    updateHistory({ activities: [...history.activities, activity] });
  }, [history, updateHistory]);

  const downloadOrPrint = (print: boolean) => {
    if (!history) return;
    const exportHistory = clipWorkRestHistoryActivities(history);
    print ? printHistory(exportHistory) : makeHtmlDownload(exportHistory);
  };

  const issues = history ? workRestReviewIssues(history) : [];
  const totals = history ? workRestTotals(history) : null;

  return (
    <div className="fixed inset-0 z-[10900] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <header className="shrink-0 border-b border-slate-200 bg-white px-3 py-2.5 shadow-sm">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-2">
          <button type="button" onClick={history ? () => setHistory(null) : onClose} className="min-h-11 rounded-lg px-3 text-sm font-semibold text-sky-800 hover:bg-sky-50">{history ? 'Back to histories' : 'Close'}</button>
          <div className="min-w-0 flex-1 text-center">
            <p className="truncate text-sm font-bold">96-Hour Work/Rest History</p>
            <p className="text-[10px] text-slate-500">Company worksheet · Hawaii time · separate from CG-2692B</p>
          </div>
          <span className="w-[84px]" aria-hidden="true" />
        </div>
      </header>

      {!managerAuthorized ? (
        <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          <form className="mx-auto mt-8 max-w-sm rounded-xl border border-slate-200 bg-white p-5 shadow-sm" onSubmit={(event) => { event.preventDefault(); void authorizeManager(); }}>
            <h1 className="text-lg font-bold">Manager authorization</h1>
            <p className="mt-1 text-sm text-slate-600">A manager must authorize access before selecting a crew member or editing work/rest histories.</p>
            <label htmlFor="work-rest-manager-pin" className="mt-4 block text-xs font-semibold text-slate-700">4-digit manager passcode</label>
            <input id="work-rest-manager-pin" type="password" inputMode="numeric" autoComplete="off" maxLength={4} value={managerPin} onChange={(event) => { setManagerPin(event.target.value.replace(/\D/g, '')); setManagerError(''); }} className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 px-3 text-center text-lg tracking-[0.35em]" />
            {managerError && <p role="alert" className="mt-2 text-xs font-semibold text-red-700">{managerError}</p>}
            <button type="submit" disabled={managerPin.length !== 4} className="mt-4 min-h-12 w-full rounded-lg bg-sky-800 px-4 text-sm font-bold text-white disabled:opacity-50">Continue</button>
          </form>
        </main>
      ) : !history ? (
        <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
          <div className="mx-auto flex max-w-2xl flex-col gap-4">
            <section className="rounded-xl border border-sky-200 bg-sky-50 p-3 text-sm leading-relaxed text-sky-950">
              The Alaska-sector PDF is not used as an approved Hawaii template. This company worksheet records the 96 hours immediately before the incident. It is not CG-2692B and is not a testing or reporting deadline.
            </section>
            <section className="rounded-xl border border-slate-200 bg-white p-4">
              <h2 className="text-base font-bold">Saved histories</h2>
              {histories.length ? <ul className="mt-3 space-y-2">{histories.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 p-3">
                  <span className="min-w-0 flex-1"><strong className="block truncate">{item.personName}</strong><span className="text-xs text-slate-600">{item.personRole} · {item.status}{item.reviewNeeded ? ' · Review needed' : ''}</span></span>
                  <button type="button" onClick={() => openHistory(item)} className="min-h-11 rounded-lg border border-sky-200 px-4 text-sm font-bold text-sky-800 hover:bg-sky-50">Open / Edit</button>
                </li>
              ))}</ul> : <p className="mt-2 text-sm text-slate-600">No work/rest histories are stored in this folder.</p>}
            </section>
            <section className="rounded-xl border border-amber-200 bg-white p-4">
              <h2 className="text-base font-bold">Start a separate history</h2>
              <p className="mt-1 text-xs text-slate-600">A manager must explicitly select one captain or crew member. No history is created for an injured passenger or for anyone selected automatically.</p>
              <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="work-rest-person" className="mb-1 block text-xs font-semibold text-slate-700">Select captain or crew member</label>
                  <select id="work-rest-person" value={selectedPersonKey} onChange={(event) => { setSelectedPersonKey(event.target.value); setSourceReportId(crewOptions.find((item) => `${item.name}|${item.reportId}` === event.target.value)?.reportId || sourceReportId); }} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    <option value="">Choose a person…</option>
                    {crewOptions.map((item) => <option key={`${item.name}|${item.reportId}`} value={`${item.name}|${item.reportId}`}>{item.name} · {item.role}</option>)}
                    <option value="__manual__">Enter a captain or crew member</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="work-rest-source-report" className="mb-1 block text-xs font-semibold text-slate-700">Incident report to link</label>
                  <select id="work-rest-source-report" value={sourceReportId} onChange={(event) => setSourceReportId(event.target.value)} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm">
                    {incidentReports.map((report) => <option key={report.id} value={report.id}>{report.personName || report.reporterName || 'Incident report'} · {report.id.slice(0, 8).toUpperCase()}</option>)}
                  </select>
                </div>
              </div>
              {selectedPersonKey === '__manual__' && <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="manual-crew-name" className="mb-1 block text-xs font-semibold text-slate-700">Selected person's full name</label><input id="manual-crew-name" value={manualName} onChange={(event) => setManualName(event.target.value)} autoComplete="name" className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="manual-crew-role" className="mb-1 block text-xs font-semibold text-slate-700">Role</label><select id="manual-crew-role" value={manualRole} onChange={(event) => setManualRole(event.target.value as 'Captain' | 'Crew')} className="min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"><option>Captain</option><option>Crew</option></select></div></div>}
              {!incidentReports.length && <p className="mt-3 text-xs font-semibold text-amber-800">Save an incident report in this folder first so the history can inherit its vessel and incident time.</p>}
              <button type="button" onClick={startNewHistory} disabled={!incidentReports.length} className="mt-4 min-h-12 w-full rounded-lg bg-sky-800 px-4 text-sm font-bold text-white hover:bg-sky-700 disabled:opacity-50">Create history for selected person</button>
              {message && <p role="status" className="mt-2 text-xs text-amber-800">{message}</p>}
            </section>
          </div>
        </main>
      ) : (
        <>
          <main className="min-h-0 flex-1 overflow-y-auto px-3 py-4">
            <div className="mx-auto flex max-w-3xl flex-col gap-4">
              <section className="rounded-xl border border-sky-200 bg-sky-50 p-4">
                <p className="text-[10px] font-bold uppercase tracking-wider text-sky-800">Company worksheet · not an official Coast Guard form</p>
                <h1 className="mt-1 text-lg font-bold">{history.personName} · {history.personRole}</h1>
                <p className="mt-1 text-xs text-slate-700">{history.vessel} · Incident report {history.reportId.slice(0, 8).toUpperCase()} · {history.incidentDate} {history.incidentTime} {history.amPm} Hawaii time</p><label htmlFor="work-rest-homebase-id" className="mt-3 block text-xs font-semibold text-slate-700">Homebase employee ID, if known</label><input id="work-rest-homebase-id" value={history.homebaseEmployeeId || ''} onChange={(event) => updateHistory({ homebaseEmployeeId: event.target.value.trim() })} autoComplete="off" className="mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 text-sm" />
                <p className="mt-3 text-sm font-semibold">96-hour interval</p>
                <p className="text-xs text-slate-700">Starts {formatHawaiiDateTime(history.periodStart)}<br />Ends {formatHawaiiDateTime(history.periodEnd)}</p>
                <p className="mt-2 text-[11px] text-slate-600">Record the activity that actually occurred. Off duty and actual sleep are different categories. Empty periods remain unknown and are flagged for review.</p>
                {history.reviewNeeded && <p role="alert" className="mt-3 rounded-lg border border-amber-400 bg-amber-100 px-3 py-2 text-xs font-bold text-amber-950">Review needed: {history.reviewReason || 'The medical-treatment answer changed after this history was saved.'} The history is preserved.</p>}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-base font-bold">Uploaded worksheet details</h2><p className="mt-1 text-xs text-slate-600">Optional personal and work-history fields from the regional PDF. The HTML copy includes what you enter here.</p><div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="work-rest-address" className="mb-1 block text-xs font-semibold">Address</label><input id="work-rest-address" autoComplete="street-address" value={history.personAddress || ''} onChange={(event) => updateHistory({ personAddress: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-phone" className="mb-1 block text-xs font-semibold">Phone</label><div className="flex gap-2"><input id="work-rest-phone" type="tel" autoComplete="tel" value={history.personPhone || ''} onChange={(event) => updateHistory({ personPhone: event.target.value })} className="min-h-11 min-w-0 flex-1 rounded-lg border border-slate-300 px-3 text-sm" /><input aria-label="Phone type" value={history.phoneType || ''} onChange={(event) => updateHistory({ phoneType: event.target.value })} placeholder="Type" className="min-h-11 w-24 rounded-lg border border-slate-300 px-3 text-sm" /></div></div><div><label htmlFor="work-rest-email" className="mb-1 block text-xs font-semibold">Email</label><input id="work-rest-email" type="email" autoComplete="email" value={history.personEmail || ''} onChange={(event) => updateHistory({ personEmail: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-dob" className="mb-1 block text-xs font-semibold">Date of birth</label><input id="work-rest-dob" type="date" value={history.dateOfBirth || ''} onChange={(event) => updateHistory({ dateOfBirth: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-vessel-duration" className="mb-1 block text-xs font-semibold">Time working on this vessel, this contract/season/trip</label><input id="work-rest-vessel-duration" value={history.vesselWorkDuration || ''} onChange={(event) => updateHistory({ vesselWorkDuration: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-overall-duration" className="mb-1 block text-xs font-semibold">Time working on this vessel overall</label><input id="work-rest-overall-duration" value={history.overallWorkDuration || ''} onChange={(event) => updateHistory({ overallWorkDuration: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-industry-duration" className="mb-1 block text-xs font-semibold">Time working in this industry</label><input id="work-rest-industry-duration" value={history.industryExperience || ''} onChange={(event) => updateHistory({ industryExperience: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div></div>
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-bold">Activity timeline</h2><p className="text-xs text-slate-600">Source refresh adds suggestions only. It never overwrites your edits.</p></div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => { if (history) updateHistory({ activities: fillUnverifiedRestGaps(history).activities }); }} disabled={!issues.some((issue) => issue.kind === 'gap')} className="min-h-11 rounded-lg border border-amber-300 bg-amber-50 px-3 text-xs font-bold text-amber-950 disabled:opacity-50">Fill gaps as REST (UNVERIFIED)</button><button type="button" onClick={addActivity} className="min-h-11 rounded-lg bg-slate-900 px-4 text-sm font-bold text-white">Add activity</button></div></div>{totals && <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3"><div className="rounded-lg bg-slate-50 p-2"><span className="block text-[10px] text-slate-500">96-hour window</span><strong className="tabular-nums text-sm">{durationLabel(totals.periodMinutes)}</strong></div><div className="rounded-lg bg-sky-50 p-2"><span className="block text-[10px] text-sky-700">Recorded coverage</span><strong className="tabular-nums text-sm text-sky-950">{durationLabel(totals.coveredMinutes)}</strong></div><div className="rounded-lg bg-emerald-50 p-2"><span className="block text-[10px] text-emerald-700">Work, unique time</span><strong className="tabular-nums text-sm text-emerald-900">{durationLabel(totals.workMinutes)}</strong></div><div className="rounded-lg bg-amber-50 p-2"><span className="block text-[10px] text-amber-700">Rest, confirmed</span><strong className="tabular-nums text-sm text-amber-950">{durationLabel(totals.restMinutes)}</strong></div><div className="rounded-lg bg-indigo-50 p-2"><span className="block text-[10px] text-indigo-700">Other duty</span><strong className="tabular-nums text-sm text-indigo-950">{durationLabel(totals.otherDutyMinutes)}</strong></div><div className="rounded-lg bg-slate-100 p-2"><span className="block text-[10px] text-slate-600">Unknown / unverified</span><strong className="tabular-nums text-sm text-slate-900">{durationLabel(totals.unknownMinutes)}</strong></div><div className="rounded-lg bg-rose-50 p-2"><span className="block text-[10px] text-rose-700">Conflicting overlap</span><strong className="tabular-nums text-sm text-rose-950">{durationLabel(totals.conflictMinutes)}</strong></div></div>}
                {history.activities.length === 0 ? <p className="mt-4 rounded-lg border border-dashed border-slate-300 bg-slate-50 p-4 text-sm text-slate-600">No activity recorded yet. Add entries or review the scheduled suggestions below.</p> : <div className="mt-4 space-y-3">{history.activities.map((activity) => <article key={activity.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="mb-2 flex items-center justify-between gap-2"><span className="text-xs font-bold text-slate-700">{activity.scheduledSuggestion ? 'Scheduled — confirm actual' : 'Activity entry'}</span><button type="button" onClick={() => removeActivity(activity.id)} className="min-h-11 rounded-lg px-3 text-xs font-bold text-red-700 hover:bg-red-50">Remove</button></div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2"><div><label className="mb-1 block text-[11px] font-semibold">Start · Hawaii time</label><input aria-label="Activity start time, Hawaii time" type="datetime-local" value={activity.start} onChange={(event) => updateActivity(activity.id, { start: event.target.value })} className="min-h-11 w-full rounded-md border border-slate-300 px-2 text-sm" /></div><div><label className="mb-1 block text-[11px] font-semibold">End · Hawaii time</label><input aria-label="Activity end time, Hawaii time" type="datetime-local" value={activity.end} onChange={(event) => updateActivity(activity.id, { end: event.target.value })} className="min-h-11 w-full rounded-md border border-slate-300 px-2 text-sm" /></div><div><label className="mb-1 block text-[11px] font-semibold">Category</label><select value={activity.category} onChange={(event) => updateActivity(activity.id, { category: event.target.value as WorkRestCategory })} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-2 text-sm">{CATEGORIES.map((category) => <option key={category}>{category}</option>)}</select></div><div><label className="mb-1 block text-[11px] font-semibold">Regional worksheet code</label><select aria-label="Regional worksheet activity code" value={activity.worksheetCode || ''} onChange={(event) => updateActivity(activity.id, { worksheetCode: (event.target.value || undefined) as WorkRestActivity['worksheetCode'] })} className="min-h-11 w-full rounded-md border border-slate-300 bg-white px-2 text-sm"><option value="">Unspecified, prints ?</option><option value="W">W, On watch</option><option value="O">O, Other vessel work</option><option value="F">F, Meal</option><option value="D">D, Alcoholic drink</option><option value="S">S, Sleep</option><option value="R">R, Recreation on board</option><option value="A">A, Free time ashore</option></select><p className="mt-1 text-[10px] text-slate-500">Choose a code only when the record supports it. Codes are never inferred from the category.</p></div><div><label className="mb-1 block text-[11px] font-semibold">Work / activity</label><input value={activity.activity} onChange={(event) => updateActivity(activity.id, { activity: event.target.value })} placeholder="Watch, meal, recreation, etc." className="min-h-11 w-full rounded-md border border-slate-300 px-2 text-sm" /></div><div className="sm:col-span-2"><label className="mb-1 block text-[11px] font-semibold">Notes</label><input value={activity.notes} onChange={(event) => updateActivity(activity.id, { notes: event.target.value })} className="min-h-11 w-full rounded-md border border-slate-300 px-2 text-sm" /></div></div><div className="mt-3 rounded-lg bg-slate-50 p-3"><label className="flex min-h-11 items-center gap-2 text-xs font-semibold"><input type="checkbox" checked={activity.sourceVerified === true} disabled={activity.scheduledSuggestion} onChange={(event) => updateActivity(activity.id, { sourceVerified: event.target.checked })} className="h-4 w-4" />I checked this interval against its cited evidence</label><label className="mt-2 block text-[10px] font-semibold text-slate-600">Source record or reference<input value={activity.sourceReference || ''} onChange={(event) => updateActivity(activity.id, { sourceReference: event.target.value })} className="mt-1 min-h-11 w-full rounded-md border border-slate-300 bg-white px-2 text-xs" placeholder="Record ID, timecard, or manual recollection" /></label><p className="text-[10px] text-slate-600">Source: {activity.evidenceSource || 'Manual entry'} · {activity.sourceVerified ? 'Verified by manager' : 'Not verified'}{activity.scheduledSuggestion ? ' · Schedules cannot be verified as actual clock evidence here' : ''}</p>{activity.scheduledSuggestion && <p className="mt-2 text-[10px] text-amber-800">Do not convert this schedule into verified work. Remove it and enter a separate interval from the actual clock record.</p>}{activity.updatedAt && <p className="mt-1 text-[10px] text-slate-500">Last edited {formatHawaiiDateTime(activity.updatedAt)} by {activity.updatedBy || 'Manager'}</p>}{activity.auditTrail?.length ? <details className="mt-2 text-[10px] text-slate-600"><summary className="min-h-11 cursor-pointer font-semibold">Show interval edit history ({activity.auditTrail.length})</summary><ul>{activity.auditTrail.slice(-10).reverse().map((entry, index) => <li key={`${entry.at}-${index}`}>{formatHawaiiDateTime(entry.at)} · {entry.by} · {entry.change}: {entry.from || 'blank'} → {entry.to || 'blank'}</li>)}</ul></details> : null}</div>
                </article>)}</div>}
              </section>

              <section className="rounded-xl border border-indigo-200 bg-white p-4">
                <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-base font-bold">Homebase schedule suggestions</h2><button type="button" onClick={() => void refreshSourceEvidence()} className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 text-xs font-bold text-indigo-900">Refresh read-only sources</button></div>
                <p className="mt-1 text-xs text-slate-600">Suggestions are searched across Calypso, Malolo, and Quicksilver by employee ID when entered, otherwise exact name. Scheduled hours are not actual clock punches and are never verified work or rest by themselves. Refresh only updates these suggestions, never your interval edits.</p>
                {homebaseState === 'loading' && <p className="mt-3 text-xs text-slate-500">Checking available shifts…</p>}
                {homebaseState === 'unavailable' && <p className="mt-3 text-xs text-slate-600">Homebase suggestions are unavailable. Continue with manual entries.</p>}
                {homebaseState === 'ready' && homebaseSuggestions.length === 0 && <p className="mt-3 text-xs text-slate-600">No exact-match published schedules were found for this person across the three vessels.</p>}
                {homebaseSuggestions.map((shift) => <div key={shift.id} className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-100 bg-indigo-50 p-3"><span className="min-w-0 flex-1 text-xs text-indigo-950"><strong>Scheduled — confirm actual</strong><br />{shift.vessel} · {shift.date} · {shift.startTime}–{shift.endTime} · {shift.role}</span><button type="button" onClick={() => addScheduledShift(shift)} className="min-h-11 rounded-lg border border-indigo-300 bg-white px-3 text-xs font-bold text-indigo-900">Add editable suggestion</button></div>)}
              </section>

              <section className="rounded-xl border border-slate-200 bg-white p-4"><h2 className="text-base font-bold">Captain’s Log roster references</h2><p className="mt-1 text-xs text-slate-600">Matching names across all three vessels provide context only. Crew assignment and vessel trip times do not establish this person’s duty interval, so no work times are created from these logs.</p>{captainLogState === 'loading' && <p className="mt-3 text-xs text-slate-500">Checking Captain’s Logs…</p>}{captainLogState === 'unavailable' && <p className="mt-3 text-xs text-slate-600">Captain’s Log references are unavailable. Continue with manual evidence.</p>}{captainLogState === 'ready' && captainLogMatches.length === 0 && <p className="mt-3 text-xs text-slate-600">No exact-name crew references were found in the 96-hour date range.</p>}{captainLogMatches.length > 0 && <ul className="mt-3 space-y-2">{captainLogMatches.map((record) => <li key={record.recordId} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs"><strong>{record.vessel} · {record.logDate}</strong><br />Crew fields matching {history.personName}: {record.matchedNames.join(', ')}<br /><span className="text-[10px] text-slate-500">Captain’s Log reference {record.recordId}</span></li>)}</ul>}</section>

              {issues.length > 0 && <section className="rounded-xl border-2 border-amber-300 bg-amber-50 p-4"><h2 className="font-bold text-amber-950">Review gaps, conflicts, and unverified intervals</h2><p className="mt-1 text-xs text-amber-900">REST (UNVERIFIED) is a visible placeholder, not evidence of rest. Overlaps are reported and never double-counted in category totals.</p><ul className="mt-2 space-y-2">{issues.map((issue, index) => <li key={`${issue.kind}-${issue.start}-${index}`} className="rounded-lg bg-white/70 px-3 py-2 text-xs text-amber-950"><strong>{issue.kind === 'gap' ? 'Gap' : issue.kind === 'overlap' ? 'Conflict' : issue.kind === 'unverified' ? 'REST (UNVERIFIED)' : 'Unknown activity'}:</strong> {formatHawaiiDateTime(issue.start)} to {formatHawaiiDateTime(issue.end)}. {issue.detail}</li>)}</ul></section>}

              <section className="rounded-xl border border-slate-200 bg-white p-4">
                <h2 className="text-base font-bold">Additional comments</h2>
                <textarea value={history.additionalComments} onChange={(event) => updateHistory({ additionalComments: event.target.value })} rows={3} className="mt-2 w-full rounded-lg border border-slate-300 p-3 text-sm" />
                <h2 className="mt-4 text-base font-bold">Selected person's confirmation</h2>
                <label className="mt-2 flex min-h-11 items-center gap-2 text-sm"><input type="checkbox" checked={history.personConfirmed} onChange={(event) => updateHistory({ personConfirmed: event.target.checked })} className="h-5 w-5" />I confirm this history is accurate to the best of my knowledge; unverified intervals remain clearly marked.</label>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2"><div><label htmlFor="work-rest-signature" className="mb-1 block text-xs font-semibold">Typed signature</label><input id="work-rest-signature" autoComplete="name" value={history.signature} onChange={(event) => updateHistory({ signature: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div><div><label htmlFor="work-rest-signature-date" className="mb-1 block text-xs font-semibold">Signature date</label><input id="work-rest-signature-date" type="date" value={history.signatureDate} onChange={(event) => updateHistory({ signatureDate: event.target.value })} className="min-h-11 w-full rounded-lg border border-slate-300 px-3 text-sm" /></div></div>
              </section>
              {message && <p role={saveState === 'error' ? 'alert' : 'status'} className={cn('rounded-lg px-3 py-2 text-sm', saveState === 'error' ? 'border border-red-300 bg-red-50 text-red-900' : 'border border-slate-200 bg-white text-slate-700')}>{message}</p>}
            </div>
          </main>
          <footer className="shrink-0 border-t border-slate-200 bg-white px-3 py-3" style={{ paddingBottom: 'calc(0.75rem + env(safe-area-inset-bottom))' }}>
            <div className="mx-auto flex max-w-3xl flex-wrap gap-2"><button type="button" onClick={() => handleSave(false)} disabled={saveState === 'saving'} className="min-h-12 flex-1 rounded-lg border border-slate-300 px-3 text-sm font-bold disabled:opacity-50">{saveState === 'saving' ? 'Saving…' : 'Save draft'}</button><button type="button" onClick={() => handleSave(true)} disabled={saveState === 'saving'} className="min-h-12 flex-1 rounded-lg bg-emerald-700 px-3 text-sm font-bold text-white disabled:opacity-50">Save complete history</button><button type="button" onClick={() => downloadOrPrint(false)} className="min-h-12 rounded-lg border border-sky-300 px-3 text-sm font-bold text-sky-900">Download copy</button><button type="button" onClick={() => downloadOrPrint(true)} className="min-h-12 rounded-lg border border-sky-300 px-3 text-sm font-bold text-sky-900">Print</button></div>
          </footer>
        </>
      )}
    </div>
  );
}
