import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { buildSafetyDrillsRecordId, finalizeSafetyDrills, loadAllSafetyDrills, loadSafetyDrills, saveSafetyDrills, type SafetyDrillsRecord } from '@/lib/safetyDrillsDB';
import { buildDocumentId, buildOfficialSafetyHtml, buildOfficialSafetyPdf, hstNowIso, type ComplianceLock } from '@/lib/complianceFinalization';
import { SafetyOfficialViewer } from '@/components/SafetyOfficialViewer';
import { Check, X } from 'lucide-react';
import { verdictCell } from '@/components/safety/safetyVerdictHtml';

const INSPECTIONS = [
  ['EPIRB', [['Registration Expiration', 'expiry'], ['Hydro Release Expiration', 'expiry'], ['Battery Expiration', 'expiry'], ['Test Transmission', 'passfail']]],
  ['Fire Protection', [['Fire Extinguishers – Expired or Needs Charge', 'passfail'], ['Fire Pump', 'passfail'], ['Starboard Engine Room Fire Extinguisher', 'passfail'], ['Port Engine Room Fire Extinguisher', 'passfail'], ['Alcohol Saliva Test Expiration', 'passfail'], ['Red Flares – Required 12, six of which must be red', 'expiry']]],
  ['Life Rafts', [['Hydro Release Expiration', 'expiry'], ['Properly Marked', 'passfail'], ['Reflective Tape', 'passfail'], ['Weak Link', 'passfail'], ['Two Paddles On Board Each Raft', 'passfail'], ['Float Light Functional', 'passfail']]],
  ['Life Jackets', [['Properly Marked', 'passfail'], ['Reflective Tape', 'passfail'], ['Squeeze Test', 'passfail'], ['Clip Functional', 'passfail'], ['Replace', 'yesno']]],
  ['Oxygen', [['Oxygen Test / Corrosion', 'passfail'], ['Spare Oxygen Tank On Board', 'yesno']]],
  ['AED', [['AED Test including spare pads and infant pads', 'passfail']]],
  ['Ring Buoys', [['Properly Marked', 'passfail'], ['Reflective Tape', 'passfail'], ['Condition', 'passfail'], ['Float Light Functional', 'passfail']]],
  ['Alarms', [['Bilge Pumps', 'passfail'], ['High Water Alarms', 'passfail'], ['Navigation Lights', 'passfail']]],
] as const;

type Signature = { crewMember: string; signature: string };
type FormData = { id: string; vessel: string; inspectionDate: string; inspector: string; inspection: Record<string, string>; inspectionNotes: string; signatures: Signature[] };

const key = (section: string, label: string) => `${section}:${label}`;
const today = () => new Date().toISOString().slice(0, 10);
const newForm = (vessel: string): FormData => ({ id: crypto.randomUUID(), vessel, inspectionDate: today(), inspector: '', inspection: {}, inspectionNotes: '', signatures: Array.from({ length: 5 }, () => ({ crewMember: '', signature: '' })) });
const options = (type: string) => type === 'expiry' ? ['Expired', 'Not Expired'] : type === 'yesno' ? ['Yes', 'No'] : ['Pass', 'Fail'];
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));
function renderSafetyDrillsHtml(data: FormData) {
  const inspection = INSPECTIONS.map(([section, rows]) => `<section><h2>${section}</h2>${rows.map(([label, type]) => { const value = data.inspection[key(section, label)] || 'Not recorded'; const cell = type === 'passfail' ? verdictCell(value) : `<strong>${escapeHtml(value)}</strong>`; return `<div class="row"><span>${label}</span>${cell}</div>`; }).join('')}</section>`).join('');
  const signatures = data.signatures.map((entry) => `<div class="signature"><span><b>Date:</b> ${escapeHtml(data.inspectionDate)}</span><span><b>Crew member:</b> ${escapeHtml(entry.crewMember || 'Not recorded')}</span><span><b>Signature:</b> ${escapeHtml(entry.signature || '____________________________')}</span></div>`).join('');
  return `<!doctype html><html><head><style>body{font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;color:#172033;padding:32px;max-width:900px;margin:auto}h1{font-size:28px;margin:0}h2{font-size:18px;border-bottom:2px solid #0f766e;padding-bottom:6px;margin-top:28px}.meta,.row{display:flex;justify-content:space-between;gap:20px;padding:9px 0;border-bottom:1px solid #e2e8f0}.meta{margin-top:18px;background:#f1f5f9;padding:12px}.row strong{color:#0f766e}.notes{min-height:58px;line-height:1.5}.signature{display:grid;grid-template-columns:1fr 1.5fr 2fr;gap:16px;padding:12px 0;border-bottom:1px solid #e2e8f0}@media print{body{padding:0}}</style></head><body><h1>Safety Inspection Log</h1><p>Due monthly.</p><div class="meta"><span><b>Vessel:</b> ${escapeHtml(data.vessel)}</span><span><b>Inspection date:</b> ${escapeHtml(data.inspectionDate)}</span><span><b>Inspector:</b> ${escapeHtml(data.inspector || 'Not recorded')}</span></div><h2>Safety Inspection Notes</h2><p class="notes">${escapeHtml(data.inspectionNotes || 'No notes recorded').replace(/\n/g, '<br>')}</p>${inspection}<h2>Crew Signatures</h2>${signatures}</body></html>`;
}

/**
 * The read-only Pass / Fail results of a finalized inspection. The verdicts come
 * from the record's own saved answers, so the locked report shows the same solid
 * green and red buttons the inspector saw, with no way to change them.
 */
function LockedInspectionResults({ results }: { results: Record<string, string> }): React.ReactElement {
  const answered = Object.keys(results).length > 0;
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <h2 className="mb-3 text-xl font-black">Safety Inspection Results</h2>
      {answered ? (
        <div className="grid gap-4 md:grid-cols-2">
          {INSPECTIONS.map(([section, rows]) => {
            const verdictRows = rows.filter(([label, type]) => type === 'passfail');
            if (verdictRows.length === 0) return null;
            return (
              <div key={section} className="rounded-2xl border border-slate-200 p-4">
                <h3 className="border-b border-slate-100 pb-2 text-lg font-black text-slate-800">{section}</h3>
                {verdictRows.map(([label]) => {
                  const itemKey = key(section, label);
                  const current = results[itemKey] || '';
                  const passSelected = current === 'Pass';
                  const failSelected = current === 'Fail';
                  return (
                    <div key={label} className="border-b border-slate-100 py-3 last:border-0">
                      <p className="text-sm font-semibold text-slate-700">{label}</p>
                      <div className="mt-2" role="radiogroup" aria-label={label} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={passSelected}
                          aria-label={`${label}: Pass`}
                          disabled
                          style={{
                            minHeight: '56px',
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            borderRadius: '12px',
                            border: `2px solid ${passSelected ? '#16A34A' : '#9CA3AF'}`,
                            padding: '0 12px',
                            fontSize: '16px',
                            fontWeight: 800,
                            cursor: 'default',
                            backgroundColor: passSelected ? '#16A34A' : '#D1D5DB',
                            color: passSelected ? '#ffffff' : '#1f2937',
                            WebkitTextFillColor: passSelected ? '#ffffff' : '#1f2937',
                            backgroundImage: 'none',
                            opacity: 1,
                          }}
                        >
                          <Check size={20} strokeWidth={3} aria-hidden="true" style={{ color: passSelected ? '#ffffff' : '#4b5563', opacity: passSelected ? 1 : 0.7 }} />
                          <span>Pass</span>
                        </button>
                        <button
                          type="button"
                          role="radio"
                          aria-checked={failSelected}
                          aria-label={`${label}: Fail`}
                          disabled
                          style={{
                            minHeight: '56px',
                            width: '100%',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            gap: '8px',
                            borderRadius: '12px',
                            border: `2px solid ${failSelected ? '#DC2626' : '#9CA3AF'}`,
                            padding: '0 12px',
                            fontSize: '16px',
                            fontWeight: 800,
                            cursor: 'default',
                            backgroundColor: failSelected ? '#DC2626' : '#D1D5DB',
                            color: failSelected ? '#ffffff' : '#1f2937',
                            WebkitTextFillColor: failSelected ? '#ffffff' : '#1f2937',
                            backgroundImage: 'none',
                            opacity: 1,
                          }}
                        >
                          <X size={20} strokeWidth={3} aria-hidden="true" style={{ color: failSelected ? '#ffffff' : '#4b5563', opacity: failSelected ? 1 : 0.7 }} />
                          <span>Fail</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}
        </div>
      ) : (
        <p className="text-sm text-slate-500">This inspection was finalized before Pass and Fail answers were recorded separately. Its official document holds the results signed at finalization.</p>
      )}
    </section>
  );
}

/** Pass / Fail rows use two native HTML buttons with explicit inline colors. */
function Toggle({ value, choices, onChange, label }: { value: string; choices: string[]; onChange: (value: string) => void; label: string }) {
  if (choices.length === 2 && choices[0] === 'Pass' && choices[1] === 'Fail') {
    const passSelected = value === 'Pass';
    const failSelected = value === 'Fail';
    return (
      <div className="pt-2" role="radiogroup" aria-label={label} style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: '8px' }}>
        <button
          type="button"
          role="radio"
          aria-checked={passSelected}
          aria-label={`${label}: Pass`}
          onClick={() => onChange('Pass')}
          style={{
            minHeight: '56px',
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            borderRadius: '12px',
            border: `2px solid ${passSelected ? '#16A34A' : '#9CA3AF'}`,
            padding: '0 12px',
            fontSize: '16px',
            fontWeight: 800,
            cursor: 'pointer',
            backgroundColor: passSelected ? '#16A34A' : '#D1D5DB',
            color: passSelected ? '#ffffff' : '#1f2937',
            WebkitTextFillColor: passSelected ? '#ffffff' : '#1f2937',
            backgroundImage: 'none',
            opacity: 1,
          }}
        >
          <Check size={20} strokeWidth={3} aria-hidden="true" style={{ color: passSelected ? '#ffffff' : '#4b5563', opacity: passSelected ? 1 : 0.7 }} />
          <span>Pass</span>
        </button>
        <button
          type="button"
          role="radio"
          aria-checked={failSelected}
          aria-label={`${label}: Fail`}
          onClick={() => onChange('Fail')}
          style={{
            minHeight: '56px',
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '8px',
            borderRadius: '12px',
            border: `2px solid ${failSelected ? '#DC2626' : '#9CA3AF'}`,
            padding: '0 12px',
            fontSize: '16px',
            fontWeight: 800,
            cursor: 'pointer',
            backgroundColor: failSelected ? '#DC2626' : '#D1D5DB',
            color: failSelected ? '#ffffff' : '#1f2937',
            WebkitTextFillColor: failSelected ? '#ffffff' : '#1f2937',
            backgroundImage: 'none',
            opacity: 1,
          }}
        >
          <X size={20} strokeWidth={3} aria-hidden="true" style={{ color: failSelected ? '#ffffff' : '#4b5563', opacity: failSelected ? 1 : 0.7 }} />
          <span>Fail</span>
        </button>
      </div>
    );
  }
  return <div className="grid grid-cols-2 gap-2 pt-2">{choices.map((choice) => { const active = value === choice; const bad = choice === 'Expired' || choice === 'No'; return <button key={choice} type="button" onClick={() => onChange(choice)} aria-pressed={active} className="min-h-14 rounded-xl border-2 px-3 text-base font-black transition-all active:scale-[0.98]" style={{ background: active ? (bad ? '#b91c1c' : '#15803d') : '#f1f5f9', color: active ? '#ffffff' : '#475569', borderColor: active ? 'transparent' : '#cbd5e1' }}>{choice}</button>; })}</div>;
}

export function SafetyDrillsLog({ vessel, recordId, onClose, onSaved }: { vessel: string; recordId?: string; onClose: () => void; onSaved?: () => void }) {
  const [form, setForm] = useState<FormData>(() => newForm(vessel));
  const [status, setStatus] = useState('Ready to save');
  const [savedAt, setSavedAt] = useState('');
  const [, setVersion] = useState(0);
  const [finalStatus, setFinalStatus] = useState<'InProgress' | 'Final'>('InProgress');
  const [confirming, setConfirming] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [committing, setCommitting] = useState(false);
  const [finalDoc, setFinalDoc] = useState<{ html: string; pdfBase64: string; pdfMediaUrl?: string; documentId: string; fileNameBase: string; finalizedBy: string; finalizedAt: string } | null>(null);
  // Pass / Fail answers persisted in their own column, shown in the locked report.
  const [savedResults, setSavedResults] = useState<Record<string, string>>({});
  const pending = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latest = useRef(form);
  const busyRef = useRef(false);
  const committingRef = useRef(false);
  const versionRef = useRef(0);
  const writeTail = useRef<Promise<void>>(Promise.resolve());
  const prepared = useRef<FormData | null>(null);
  const attempt = useRef<{ data: string; lock: ComplianceLock } | null>(null);
  // Durable archive reference for this record. `loadedPending` is fetched off
  // the cloud draft when the component mounts (survives reloads/navigation);
  // `pendingMediaUrl` is the in-memory carry within this mount. Both are keyed
  // by document id, which is stable for a given record, so a retry reuses the
  // already-uploaded Media file instead of creating a duplicate.
  const loadedPending = useRef<{ url: string; fingerprint?: string } | null>(null);
  const pendingMediaUrl = useRef<{ key: string; url: string; fingerprint?: string } | null>(null);
  latest.current = form;

  const auth = useAuth();
  const responsibleUser = useMemo(() => {
    let crew = '';
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : '';
    } catch {
      crew = '';
    }
    return (auth.user?.profile?.name || crew || auth.user?.profile?.preferred_username || form.inspector || 'Crew member').trim();
  }, [auth.user, form.inspector]);

  useEffect(() => {
    if (!recordId) return;
    let cancelled = false;
    // One retry: a transient read failure must not leave the screen on a blank
    // form, which reads as "my Pass answers were lost".
    const read = async () => {
      let record = await loadSafetyDrills(recordId);
      if (!record) {
        await new Promise((resolve) => setTimeout(resolve, 500));
        record = await loadSafetyDrills(recordId);
      }
      return record;
    };
    read().then((record) => {
      if (cancelled || !record) return;
      if (record.results && Object.keys(record.results).length > 0) setSavedResults(record.results);
      setSavedAt(record.savedAt);
      versionRef.current = record.version;
      setVersion(record.version);
      setFinalStatus(record.finalStatus);
      if (record.pendingPdfMediaUrl) {
        loadedPending.current = { url: record.pendingPdfMediaUrl, fingerprint: record.pendingSnapshotFingerprint };
      }
      if (record.finalStatus === 'Final' && record.formData) {
        const parsed = JSON.parse(record.formData) as FormData & { lock?: ComplianceLock; addenda?: Array<{ authoredBy: string; note: string; dated: string }> };
        const lock = parsed.lock;
        if (lock) {
          setForm({ ...parsed, signatures: parsed.signatures || Array.from({ length: 5 }, () => ({ crewMember: '', signature: '' })) });
          // The official HTML snapshot is the immutable archived document. When it
          // is present, render it directly rather than rebuilding from form JSON,
          // so the archived document always matches what was finalized. The PDF is
          // the archived file at lock.pdfMediaUrl; it is only regenerated from the
          // HTML snapshot when the record predates PDF archival.
          if (record.officialHtml) {
            setFinalDoc({ html: record.officialHtml, pdfBase64: '', pdfMediaUrl: lock.pdfMediaUrl, documentId: lock.documentId, fileNameBase: `${record.vessel}-Safety-Inspection-${lock.documentId}`, finalizedBy: lock.finalizedBy, finalizedAt: lock.finalizedAt });
          } else {
            void buildOfficalSnapshot(parsed, lock).then((snap) => { if (snap) setFinalDoc(snap); else setStatus('Finalized document could not be rebuilt.'); });
          }
          return;
        }
      }
      if (record.formData) {
        try {
          const saved = JSON.parse(record.formData) as FormData;
          setSavedResults((current) => (Object.keys(current).length > 0 ? current : saved.inspection ?? {}));
          setForm({ ...saved, signatures: saved.signatures || Array.from({ length: 5 }, () => ({ crewMember: '', signature: '' })) });
        } catch { setStatus('Saved record could not be read'); }
      }
    });
    return () => { cancelled = true; };
  }, [recordId]);

  const persistSnapshot = useCallback(async (data: FormData) => {
    setStatus('Saving…');
    const id = recordId || buildSafetyDrillsRecordId(data.vessel, data.inspectionDate, data.id);
    const html = renderSafetyDrillsHtml(data);
    // Preserve a prior pending archive so an autosave never wipes the durable
    // PDF URL that a previous Finish & Save uploaded before it could lock.
    const pendingEntry = pendingMediaUrl.current?.url
      ? pendingMediaUrl.current
      : loadedPending.current?.url
        ? loadedPending.current
        : null;
    const formData = pendingEntry
      ? JSON.stringify({ ...data, lock: { finalStatus: 'InProgress', pdfMediaUrl: pendingEntry.url, snapshotFingerprint: pendingEntry.fingerprint } })
      : JSON.stringify(data);
    const saved = await saveSafetyDrills({ recordId: id, vessel: data.vessel, date: data.inspectionDate, person: data.inspector, formData, html, version: versionRef.current });
    versionRef.current = saved.version;
    setSavedAt(saved.savedAt);
    setVersion(saved.version);
    setStatus('Saved to cloud');
    return saved;
  }, [recordId]);

  const save = useCallback((data: FormData) => {
    if (finalStatus === 'Final' || busyRef.current) return Promise.resolve();
    const queued = writeTail.current.then(async () => {
      if (busyRef.current) return;
      await persistSnapshot(data);
      onSaved?.();
    });
    writeTail.current = queued.catch((error) => {
      setStatus(error instanceof Error ? `Save failed: ${error.message}` : 'Save failed. Try again.');
    });
    return writeTail.current;
  }, [finalStatus, onSaved, persistSnapshot]);

  /**
   * A save that throws never moves `save`'s serialized write queue, so its
   * rejection is not remembered. Releasing the queue and saving the newest
   * answers keeps every later autosave writing, which is what stops a dropped
   * write from leaving a saved Pass looking unselected after reopening.
   */
  const saveWithRetry = useCallback(async (data: FormData) => {
    try {
      await save(data);
    } catch {
      writeTail.current = Promise.resolve();
      await save(latest.current).catch(() => undefined);
    }
  }, [save]);

  /** Build the official snapshot (HTML + PDF) for a form and its lock. */
  const buildOfficalSnapshot = useCallback(async (data: FormData, lock: ComplianceLock) => {
    const content = {
      vessel: data.vessel,
      conductedDate: data.inspectionDate,
      responsiblePerson: data.inspector || lock.finalizedBy || 'Crew member',
      crew: data.signatures.map((s) => s.crewMember).filter(Boolean),
      sections: INSPECTIONS.map(([section, rows]) => ({ heading: section, rows: rows.map(([label]) => ({ label, value: data.inspection[key(section, label)] || 'Not recorded' })) })),
      findings: Object.entries(data.inspection).filter(([, v]) => v === 'Fail' || v === 'Expired' || v === 'No').map(([k]) => k),
      correctiveActions: [],
      notes: data.inspectionNotes,
      signatures: data.signatures.filter((s) => s.crewMember || s.signature),
      supportingDocs: undefined,
    };
    const html = buildOfficialSafetyHtml(content, { documentTitle: 'Safety Inspection', documentType: 'Safety Inspection', documentId: lock.documentId, finalizedAt: lock.finalizedAt, finalizedBy: lock.finalizedBy, migrationDate: lock.migrationDate });
    const pdfBase64 = await buildOfficialSafetyPdf(content, { documentTitle: 'Safety Inspection', documentType: 'Safety Inspection', documentId: lock.documentId, finalizedAt: lock.finalizedAt, finalizedBy: lock.finalizedBy, migrationDate: lock.migrationDate });
    const fileNameBase = `${data.vessel}-Safety-Inspection-${lock.documentId}`;
    return { html, pdfBase64, documentId: lock.documentId, fileNameBase, finalizedBy: lock.finalizedBy, finalizedAt: lock.finalizedAt };
  }, []);

  /** FINALIZE: validate, confirm, generate the official document, lock, then verify. */
  const finishAndSave = useCallback(async () => {
    if (busyRef.current || finalStatus === 'Final') return;
    // Serialize against autosave: cancel any queued debounce, then flush the
    // current form state to cloud synchronously so no later autosave (or manual
    // Save) can bump the version and race the lock write. The flush captures
    // the authoritative snapshot this finalization will sign.
    if (pending.current) {
      clearTimeout(pending.current);
      pending.current = null;
    }
    const data = latest.current;
    const missing: string[] = [];
    if (!data.vessel.trim()) missing.push('Vessel Name');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(data.inspectionDate)) missing.push('Inspection Date');
    if (!data.inspector.trim()) missing.push('Person Conducting Inspection');
    for (const [section, rows] of INSPECTIONS) {
      for (const [label] of rows) {
        if (!data.inspection[key(section, label)]) { missing.push(`${section}: ${label}`); break; }
      }
    }
    if (missing.length > 0) {
      setStatus(missing.length === 1 ? `1 item still needs to be completed before finalizing: ${missing[0]}` : `${missing.length} items still need to be completed before finalizing.`);
      return;
    }
    // Mark finalizing now so save() refuses any further ordinary write, then
    // flush the exact snapshot that will be signed so the persisted draft and
    // version match what finalization locks.
    busyRef.current = true;
    setFinalizing(true);
    setStatus('Preparing to finalize…');
    try {
      await writeTail.current;
      await persistSnapshot(data);
      prepared.current = data;
      setStatus('Ready to finalize');
    } catch (error) {
      setStatus(error instanceof Error ? `Could not prepare to finalize: ${error.message}` : 'Could not prepare to finalize. Try again.');
      busyRef.current = false;
      prepared.current = null;
      setFinalizing(false);
      return;
    }
    setConfirming(true);
  }, [finalStatus, persistSnapshot]);

  const cancelFinalize = useCallback(() => {
    if (committingRef.current) return;
    prepared.current = null;
    busyRef.current = false;
    setConfirming(false);
    setFinalizing(false);
    setStatus('Draft saved. You can edit it or finalize again.');
  }, []);

  const confirmFinalize = useCallback(async () => {
    if (committingRef.current) return;
    if (!prepared.current) {
      setStatus('The draft is not ready to lock. Cancel and press Finish & Finalize again. Your entries are still here.');
      return;
    }
    busyRef.current = true;
    committingRef.current = true;
    setCommitting(true);
    setFinalizing(true);
    setStatus('Finalizing · preparing official document…');
    let completed = false;
    const data = prepared.current;
    const id = recordId || buildSafetyDrillsRecordId(data.vessel, data.inspectionDate, data.id);
    let currentVersion = versionRef.current;
    const documentId = buildDocumentId('inspection', data.vessel, data.inspectionDate, data.id);
    const dataKey = JSON.stringify(data);
    if (!attempt.current || attempt.current.data !== dataKey) {
      attempt.current = { data: dataKey, lock: { finalStatus: 'Final', documentId, finalizedAt: hstNowIso(), finalizedBy: responsibleUser } };
    }
    const lock = attempt.current.lock;
    const { finalizedAt, finalizedBy } = lock;
    try {
      // Incident-style: persist the official HTML snapshot, then lock Final.
      // PDF export is a separate document function and never a gate to Final.
      const snapshotHtml = buildOfficialSafetyHtml(
        {
          vessel: data.vessel,
          conductedDate: data.inspectionDate,
          responsiblePerson: data.inspector || lock.finalizedBy || 'Crew member',
          crew: data.signatures.map((s) => s.crewMember).filter(Boolean),
          sections: INSPECTIONS.map(([section, rows]) => ({ heading: section, rows: rows.map(([label]) => ({ label, value: data.inspection[key(section, label)] || 'Not recorded' })) })),
          findings: Object.entries(data.inspection).filter(([, v]) => v === 'Fail' || v === 'Expired' || v === 'No').map(([k]) => k),
          correctiveActions: [],
          notes: data.inspectionNotes,
          signatures: data.signatures.filter((s) => s.crewMember || s.signature),
          supportingDocs: undefined,
        },
        { documentTitle: 'Safety Inspection', documentType: 'Safety Inspection', documentId: lock.documentId, finalizedAt: lock.finalizedAt, finalizedBy: lock.finalizedBy, migrationDate: lock.migrationDate },
      );
      const finalized = await finalizeSafetyDrills({ recordId: id, vessel: data.vessel, date: data.inspectionDate, person: data.inspector, version: currentVersion }, lock, JSON.stringify(data), snapshotHtml);
      versionRef.current = finalized.version;
      setSavedAt(finalized.savedAt);
      setVersion(finalized.version);
      completed = true;
      setConfirming(false);
      setFinalStatus('Final');
      setFinalDoc({ html: snapshotHtml, pdfBase64: '', documentId: lock.documentId, fileNameBase: `${data.vessel}-Safety-Inspection-${lock.documentId}`, finalizedBy, finalizedAt });
      setStatus('Finalized · official document stored and locked');
      onSaved?.();
    } catch (error) {
      setStatus(error instanceof Error ? `Finalization failed: ${error.message}` : 'Finalization failed. Try again.');
    } finally {
      committingRef.current = false;
      busyRef.current = !completed;
      if (completed) prepared.current = null;
      setCommitting(false);
      setFinalizing(!completed);
    }
  }, [onSaved, recordId, responsibleUser]);
  const exportHtml = () => {
    const blob = new Blob([renderSafetyDrillsHtml(latest.current)], { type: 'text/html;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `${latest.current.vessel}-Safety-Inspection-${latest.current.inspectionDate}.html`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  const update = (fn: (current: FormData) => FormData) => {
    if (busyRef.current || finalStatus === 'Final') return;
    const next = fn(latest.current);
    latest.current = next;
    setForm(next);
    if (pending.current) clearTimeout(pending.current);
    // A save that is still in flight when the debounce fires re-runs with the
    // newest answers, so a quick Pass then Fail never leaves the first answer saved.
    pending.current = setTimeout(() => { pending.current = null; void saveWithRetry(next); }, 800);
  };

  useEffect(() => () => {
    if (pending.current) clearTimeout(pending.current);
  }, []);
  const selectInspection = (section: string, label: string, value: string) => update((current) => ({ ...current, inspection: { ...current.inspection, [key(section, label)]: value } }));
  const hasSaved = Boolean(savedAt);

  const addenda = useMemo<Array<{ authoredBy: string; note: string; dated: string }>>(() => {
    const parsed = form as FormData & { addenda?: Array<{ authoredBy: string; note: string; dated: string }> };
    return parsed.addenda ?? [];
  }, [form]);

  if (finalStatus === 'Final' && finalDoc) {
    const lockedResults = Object.keys(savedResults).length > 0 ? savedResults : form.inspection;
    return (
      <SafetyOfficialViewer
        title="Safety Inspection"
        documentId={finalDoc.documentId}
        html={finalDoc.html}
        pdfBase64={finalDoc.pdfBase64}
        pdfMediaUrl={finalDoc.pdfMediaUrl}
        fileNameBase={finalDoc.fileNameBase}
        addenda={addenda}
        results={<LockedInspectionResults results={lockedResults} />}
        onBack={onClose}
        onExit={onClose}
      />
    );
  }

  if (finalStatus === 'Final' && !finalDoc) {
    return <div className="safety-drills-form fixed inset-0 z-[11000] flex flex-col items-center justify-center bg-slate-100 text-slate-900"><p className="font-black">This record is locked.</p><p className="mt-2 text-sm text-slate-500">Rebuilding the official document…</p><button onClick={onClose} className="mt-4 min-h-11 rounded-xl border border-slate-300 bg-white px-4 font-bold">Back</button></div>;
  }

  return <div className="safety-drills-form fixed inset-0 z-[11000] overflow-y-auto bg-slate-100 text-slate-900">
    <style>{`.safety-drills-form .input { background-color: #ffffff !important; color: #000000 !important; } .safety-drills-form .input::placeholder { color: #64748b !important; opacity: 1; }`}</style>
    <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur"><div className="mx-auto flex max-w-5xl items-center justify-between gap-3"><button onClick={onClose} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600">Back</button><div className="min-w-0 text-center"><h1 className="truncate text-base font-black tracking-wide">Safety Inspection Log</h1><p className="text-xs text-slate-500">Due monthly · {status}{savedAt ? ` · ${new Date(savedAt).toLocaleString()}` : ''}</p></div><div className="flex items-center gap-2"><button onClick={exportHtml} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-black text-slate-700">Export HTML</button><button onClick={() => save(latest.current)} disabled={finalizing} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-black text-slate-700 disabled:opacity-50">Save</button><button onClick={finishAndSave} disabled={finalizing} className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-black text-white disabled:opacity-60">{finalizing ? 'Finalizing…' : 'Finish & Finalize'}</button></div></div></header>
    <main className="mx-auto max-w-5xl space-y-6 p-4 pb-16 md:p-7">
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><div className="grid gap-4 md:grid-cols-3"><Field label="Vessel Name">{recordId ? <div className="input flex items-center bg-slate-50 font-bold text-slate-600">{form.vessel}</div> : <select value={form.vessel} onChange={(event) => update((current) => ({ ...current, vessel: event.target.value }))} className="input"><option>Calypso</option><option>Malolo</option><option>Quicksilver</option></select>}</Field><Field label="Person Conducting Inspection"><input list="crew-list" value={form.inspector} onChange={(event) => update((current) => ({ ...current, inspector: event.target.value }))} className="input" /></Field><Field label="Date"><input type="date" value={form.inspectionDate} onChange={(event) => update((current) => ({ ...current, inspectionDate: event.target.value }))} className="input" /></Field></div></section>
      <section><h2 className="mb-3 text-xl font-black">Safety Inspection</h2><div className="grid gap-4 md:grid-cols-2">{INSPECTIONS.map(([section, rows]) => <div key={section} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h3 className="border-b border-slate-100 pb-2 text-lg font-black text-slate-800">{section}</h3>{rows.map(([label, type]) => <div key={label} className="border-b border-slate-100 py-3 last:border-0"><p className="text-sm font-semibold text-slate-700">{label}</p><Toggle label={label} value={form.inspection[key(section, label)] || ''} choices={options(type)} onChange={(value) => selectInspection(section, label, value)} /></div>)}</div>)}</div></section>
      <Notes label="Safety Inspection Notes" value={form.inspectionNotes} onChange={(value) => update((current) => ({ ...current, inspectionNotes: value }))} />
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm"><h2 className="mb-1 text-xl font-black">Crew Signatures</h2><p className="mb-4 text-sm text-slate-500">Each crew member signs their name to acknowledge this safety inspection.</p><div className="space-y-3">{form.signatures.map((entry, index) => <div key={index} className="grid gap-3 rounded-xl border border-slate-100 bg-slate-50 p-3 md:grid-cols-[160px_1fr_1fr]"><div><p className="text-xs font-bold uppercase tracking-wide text-slate-500">Date</p><p className="mt-1 font-semibold text-slate-800">{form.inspectionDate}</p></div><Field label="Crew member"><input list="crew-list" value={entry.crewMember} onChange={(event) => update((current) => ({ ...current, signatures: current.signatures.map((item, currentIndex) => currentIndex === index ? { ...item, crewMember: event.target.value } : item) }))} className="input" /></Field><Field label="Signature"><input value={entry.signature} onChange={(event) => update((current) => ({ ...current, signatures: current.signatures.map((item, currentIndex) => currentIndex === index ? { ...item, signature: event.target.value } : item) }))} placeholder="Sign your name" className="input font-serif italic" /></Field></div>)}</div></section>
      <p className="text-center text-xs text-slate-500">{hasSaved ? 'Cloud record remains editable and synced across authorized devices.' : 'Your changes autosave to the shared cloud library.'}</p>
    </main>
    {confirming && (
      <div className="fixed inset-0 z-[11020] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
        <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
          <h2 className="text-lg font-black text-slate-900">Finish &amp; finalize this inspection?</h2>
          <p className="mt-3 text-sm text-slate-600">This will generate the official Kahikolu LTD document, assign a permanent document ID, and permanently lock this record as a completed company compliance document. It cannot be edited afterward. Corrections would require a dated, attributed addendum.</p>
          <p role="status" aria-live="polite" className="mt-3 break-words text-sm text-slate-900">{status}</p>
          <div className="mt-6 flex items-center justify-end gap-2">
            <button type="button" onClick={cancelFinalize} disabled={committing} className="min-h-11 rounded-xl border border-slate-300 bg-white px-4 text-sm font-bold text-slate-700 disabled:opacity-60">Cancel</button>
            <button type="button" onClick={(event) => { event.preventDefault(); event.stopPropagation(); void confirmFinalize(); }} disabled={committing} aria-busy={committing} className="min-h-11 rounded-xl bg-slate-900 px-4 text-sm font-black text-white disabled:opacity-60">{committing ? 'Finalizing…' : status.startsWith('Finalization failed:') ? 'Retry Finalize & Lock' : 'Finalize & Lock'}</button>
          </div>
        </div>
      </div>
    )}
  </div>;
}
export function SafetyDrillsLibrary({ vessel, onClose }: { vessel: string; onClose: () => void }) {
  const [records, setRecords] = useState<SafetyDrillsRecord[]>([]);
  const [activeId, setActiveId] = useState<string | undefined>();
  const refresh = useCallback(() => { loadAllSafetyDrills(vessel).then(setRecords).catch(() => setRecords([])); }, [vessel]);
  useEffect(() => { refresh(); }, [refresh]);
  if (activeId !== undefined) return <SafetyDrillsLog vessel={vessel} recordId={activeId || undefined} onClose={() => setActiveId(undefined)} onSaved={refresh} />;
  return <div className="fixed inset-0 z-[10800] flex flex-col bg-slate-100 text-slate-900"><header className="flex items-center justify-between border-b border-slate-200 bg-white px-4 py-3"><button onClick={onClose} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600">Back to Library</button><div className="text-center"><h1 className="text-base font-black">Safety Inspection</h1><p className="text-xs text-slate-500">{vessel} · due monthly</p></div><button onClick={() => setActiveId('')} className="min-h-11 rounded-xl bg-emerald-600 px-4 text-sm font-black text-white">New Log</button></header><main className="flex-1 overflow-y-auto p-4"><div className="mx-auto max-w-3xl space-y-3">{records.length === 0 ? <div className="rounded-2xl border border-dashed border-slate-300 bg-white p-10 text-center"><p className="font-bold text-slate-700">No Safety Inspection records for {vessel}</p><p className="mt-1 text-sm text-slate-500">Create the first scheduled safety inspection for this vessel.</p></div> : records.map((record) => <button key={record.recordId} onClick={() => setActiveId(record.recordId)} className="w-full rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm"><div className="flex items-start justify-between gap-3"><div><p className="font-black text-slate-800">Safety Inspection · {new Date(`${record.date}T12:00:00`).toLocaleDateString()}</p><p className="mt-1 text-sm text-slate-500">{record.vessel} · {record.person || 'Crew member'}</p></div><span className={record.finalStatus === 'Final' ? 'rounded-full bg-slate-900 px-2 py-1 text-xs font-bold text-white' : 'rounded-full bg-emerald-50 px-2 py-1 text-xs font-bold text-emerald-700'}>{record.finalStatus === 'Final' ? '🔒 Locked' : 'Open'}</span></div><p className="mt-3 text-xs text-slate-400">Saved {record.savedAt ? new Date(record.savedAt).toLocaleString() : 'just now'}</p></button>)}</div></main></div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-sm font-bold text-slate-700"><span className="mb-1.5 block">{label}</span>{children}</label>; }
function Notes({ label, value, onChange, compact = false }: { label: string; value: string; onChange: (value: string) => void; compact?: boolean }) { return <label className="block"><span className="mb-1.5 block text-sm font-bold text-slate-700">{label}</span><textarea value={value} onChange={(event) => onChange(event.target.value)} className="input resize-y" style={{ minHeight: compact ? 112 : 160 }} /></label>; }
