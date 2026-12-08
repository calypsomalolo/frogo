import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import {
  CG2692_FIELDS,
  CG2692_SECTIONS,
  CG2692_SOURCE_LABEL,
  buildCg2692Carrier,
  cg2692FieldsForSection,
  cg2692ReporterOptions,
  collectCg2692Autofill,
  emptyCg2692Payload,
  findCg2692Records,
  findMissingCg2692Fields,
  findBlankFields,
  multiHas,
  multiToggle,
  readCg2692Payload,
  saveCg2692,
  type Cg2692Field,
  type Cg2692Autofill,
  type Cg2692FinalVersion,
  type Cg2692Payload,
  type Cg2692SourceDoc,
  type Cg2692Values,
} from '@/lib/cg2692Data';
import { buildCg2692FileName, buildCg2692Html } from '@/lib/cg2692Html';
import { tripDescription, type LogTrip } from '@/lib/logTripMatch';
import {
  buildIncidentFolderTitle,
  isCg2692,
  isWitnessStatement,
  loadFolderCg2692Records,
  loadFolderReports,
  type IncidentReport,
} from '@/lib/incidentReportDB';
import { Cg2692FinalViewer } from '@/components/Cg2692FinalViewer';
import { Cg2692OfficialPage1 } from '@/components/Cg2692OfficialPage1';
import { Cg2692OfficialPage2, verifiedTestingAnswers } from '@/components/Cg2692OfficialPage2';

/**
 * The interactive CG-2692 (05/25) for one incident folder.
 *
 * Ten plain-language sections carrying the official blocks, filled in from the
 * incident report, Homebase, the vessel's COI and COD, and the captain's daily
 * log. Every imported answer shows where it came from and stays editable.
 * Nothing is invented: a value that could not be read is left blank and reads
 * "Needs review". Work is saved automatically, and finalizing produces a
 * read-only document stored inside this same incident folder.
 */

const INK = '#1C1C1A';
const INK_MUTED = '#6E6C62';
const INK_FAINT = '#9B988C';
const PAPER = '#F7F6F1';
const CARD = '#FFFFFF';
const BORDER = '#E4E1D6';
const GREEN = '#1B8A57';
const GOLD = '#B08D3E';
const RUST = '#B15C0A';

interface Cg2692FormProps {
  folderId: string;
  /** Shown while the folder loads, so the crew sees which incident they opened. */
  folderTitle?: string;
  onClose: () => void;
  /** Called after a save or a finalize so the library can refresh its list. */
  onSaved?: () => void;
}

function formatStamp(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function formatDate(value: string): string {
  const dateOnly = (value || '').slice(0, 10);
  const [y, m, d] = dateOnly.split('-');
  return y && m && d ? `${m}/${d}/${y}` : dateOnly;
}

function clearAutofilledSignature(payload: Cg2692Payload): Cg2692Payload {
  if (!(payload.values.reporterSignature || '').trim() || payload.sources.reporterSignature === 'user') return payload;
  const sources = { ...payload.sources };
  delete sources.reporterSignature;
  return { ...payload, values: { ...payload.values, reporterSignature: '' }, sources };
}

export function Cg2692Form({ folderId, folderTitle, onClose, onSaved }: Cg2692FormProps) {
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [records, setRecords] = useState<IncidentReport[]>([]);
  const [carrier, setCarrier] = useState<IncidentReport | null>(null);
  const [payload, setPayload] = useState<Cg2692Payload | null>(null);
  const [section, setSection] = useState(1);
  const [saving, setSaving] = useState(false);
  const [savedAt, setSavedAt] = useState('');
  const [saveError, setSaveError] = useState('');
  const [showMissing, setShowMissing] = useState(false);
  const [finalizing, setFinalizing] = useState(false);
  const [finalView, setFinalView] = useState<Cg2692FinalVersion | null>(null);
  const [rechecking, setRechecking] = useState(false);
  const [notes, setNotes] = useState<string[]>([]);
  const [tripChoices, setTripChoices] = useState<LogTrip[]>([]);
  const [tripAmbiguous, setTripAmbiguous] = useState(false);
  const [tripReason, setTripReason] = useState('');
  const [certificateStatus, setCertificateStatus] = useState<Cg2692Autofill['certificateStatus']>('unread');
  const [certificateReadAt, setCertificateReadAt] = useState('');

  const scrollRef = useRef<HTMLDivElement>(null);
  const dirtyRef = useRef(false);
  const bootstrappedRef = useRef(false);
  const carrierRef = useRef<IncidentReport | null>(null);
  const payloadRef = useRef<Cg2692Payload | null>(null);

  carrierRef.current = carrier;
  payloadRef.current = payload;

  const reports = useMemo(() => records.filter((r) => !isWitnessStatement(r) && !isCg2692(r)), [records]);
  const primary = reports[0];
  const title = useMemo(() => {
    if (primary) {
      return primary.folderTitle || buildIncidentFolderTitle(primary.injuredName, primary.incidentDate, primary.incidentNumber ?? 1);
    }
    return folderTitle || 'Incident Folder';
  }, [primary, folderTitle]);

  /* ── Open the existing CG-2692 for this folder, or build a new one from the sources ── */
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    (async () => {
      try {
        const [folderRecords, cg2692Records] = await Promise.all([
          loadFolderReports(folderId),
          loadFolderCg2692Records(folderId),
        ]);
        if (cancelled) return;
        setRecords(folderRecords);
        const existing = findCg2692Records(cg2692Records);
        const latest = existing.length > 0 ? existing[existing.length - 1] : null;
        const existingPayload = latest ? readCg2692Payload(latest) : null;

        if (latest && existingPayload) {
          const safePayload = clearAutofilledSignature(existingPayload);
          setCarrier(latest);
          setPayload(safePayload);
          if (safePayload !== existingPayload) dirtyRef.current = true;
          if (safePayload.locked && safePayload.finalVersions.length > 0) {
            setFinalView(safePayload.finalVersions[safePayload.finalVersions.length - 1]);
          }
          setSavedAt(safePayload.updatedAt);
          setLoading(false);
          return;
        }

        const base = folderRecords.filter((r) => !isWitnessStatement(r) && !isCg2692(r))[0];
        if (!base) {
          setLoadError('This folder has no incident report yet, so a CG-2692 cannot be started. Add the incident report first.');
          setLoading(false);
          return;
        }
        /* The first pass uses certificate text already read on this device, so the
           form opens immediately. The full read of the COI and COD follows on its
           own and fills in whatever is still blank. */
        const autofill = await collectCg2692Autofill(folderRecords, { certificates: 'cache' });
        if (cancelled) return;
        const fresh = clearAutofilledSignature({
          ...emptyCg2692Payload(folderId, base.id),
          values: autofill.values,
          sources: autofill.sources,
          conflicts: autofill.conflicts,
          documents: autofill.documents,
          tripKey: autofill.tripKey,
          lastAutofillAt: '',
        });
        setNotes(autofill.notes);
        setTripChoices(autofill.tripChoices);
        setTripAmbiguous(autofill.tripAmbiguous);
        setTripReason(autofill.tripReason);
        setCertificateStatus(autofill.certificateStatus);
        setCertificateReadAt(autofill.certificateReadAt);
        setCarrier(buildCg2692Carrier({ folderId, primary: base }));
        setPayload(fresh);
        dirtyRef.current = true;
        setLoading(false);
      } catch (e) {
        if (cancelled) return;
        setLoadError(e instanceof Error ? `This CG-2692 could not be opened: ${e.message}` : 'This CG-2692 could not be opened.');
        setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [folderId]);

  const locked = payload?.locked === true;
  const values = payload?.values ?? {};
  const sources = payload?.sources ?? {};
  const conflicts = payload?.conflicts ?? {};
  const documents: Cg2692SourceDoc[] = payload?.documents ?? [];

  const missing = useMemo(() => findMissingCg2692Fields(values), [values]);
  const blanks = useMemo(() => findBlankFields(values), [values]);
  const conflictKeys = useMemo(() => Object.keys(conflicts).filter((k) => (conflicts[k] || []).length > 1), [conflicts]);

  const captainName = useMemo(() => {
    const fromHomebase = sources.masterName === 'homebase' ? values.masterName : '';
    return fromHomebase || '';
  }, [sources.masterName, values.masterName]);

  const reporterOptions = useMemo(() => cg2692ReporterOptions(records, captainName), [records, captainName]);

  /* ── Saving ── */
  const persist = useCallback(async (): Promise<boolean> => {
    const currentCarrier = carrierRef.current;
    const currentPayload = payloadRef.current;
    if (!currentCarrier || !currentPayload) return false;
    setSaving(true);
    setSaveError('');
    try {
      const saved = await saveCg2692(currentCarrier, currentPayload, currentPayload.values.reporterName || 'Crew', currentCarrier.htmlContent);
      setCarrier(saved);
      dirtyRef.current = false;
      setSavedAt(new Date().toISOString());
      onSaved?.();
      return true;
    } catch (e) {
      setSaveError(
        e instanceof Error
          ? `This draft could not be saved: ${e.message}. Nothing you typed was lost - try Save Draft again.`
          : 'This draft could not be saved. Nothing you typed was lost - try Save Draft again.',
      );
      return false;
    } finally {
      setSaving(false);
    }
  }, [onSaved]);

  /* Autosave while the crew works: two seconds after the last edit. */
  useEffect(() => {
    if (locked || loading) return;
    if (!dirtyRef.current) return;
    const timer = window.setTimeout(() => { void persist(); }, 2000);
    return () => window.clearTimeout(timer);
  }, [payload, locked, loading, persist]);

  const setValue = useCallback((key: string, value: string) => {
    setPayload((prev) => {
      if (!prev || prev.locked) return prev;
      const nextSources = { ...prev.sources };
      const nextConflicts = { ...prev.conflicts };
      delete nextConflicts[key];
      /* An answer the crew edits is theirs from then on, so the source badge tells the truth. */
      nextSources[key] = 'user';
      return { ...prev, values: { ...prev.values, [key]: value }, updatedAt: new Date().toISOString(), sources: nextSources, conflicts: nextConflicts };
    });
    dirtyRef.current = true;
  }, []);

  const resolveConflict = useCallback((key: string, chosen: string, sourceLabel: string) => {
    setPayload((prev) => {
      if (!prev || prev.locked) return prev;
      const nextConflicts = { ...prev.conflicts };
      delete nextConflicts[key];
      const nextSources = { ...prev.sources };
      const sourceByLabel: Record<string, Cg2692Payload['sources'][string]> = Object.fromEntries(Object.entries(CG2692_SOURCE_LABEL).map(([source, label]) => [label, source])) as Record<string, Cg2692Payload['sources'][string]>;
      nextSources[key] = sourceByLabel[sourceLabel] || 'user';
      return { ...prev, values: { ...prev.values, [key]: chosen }, conflicts: nextConflicts, sources: nextSources };
    });
    dirtyRef.current = true;
  }, []);

  /* ── Reading the source documents ──
     Anything the crew typed or corrected is never overwritten. A blank field is
     filled from whatever the documents say; picking a trip also replaces the
     answers that came from the previously assumed trip. */
  const applyAutofill = useCallback((autofill: Cg2692Autofill, opts: { replaceLogAnswers?: boolean }) => {
    setNotes(autofill.notes);
    setTripChoices(autofill.tripChoices);
    setTripAmbiguous(autofill.tripAmbiguous);
    setTripReason(autofill.tripReason);
    setCertificateStatus(autofill.certificateStatus);
    setCertificateReadAt(autofill.certificateReadAt);
    setPayload((prev) => {
      if (!prev || prev.locked) return prev;
      const nextValues: Cg2692Values = { ...prev.values };
      const nextSources = { ...prev.sources };
      const nextConflicts = Object.fromEntries(Object.entries(prev.conflicts || {}).map(([key, entries]) => [key, [...entries]]));
      for (const [key, value] of Object.entries(autofill.values)) {
        if (key === 'reporterSignature') continue;
        const clean = (value || '').trim();
        if (!clean) continue;
        const current = (nextValues[key] || '').trim();
        const currentSource = prev.sources[key];
        const fromTrip = currentSource === 'log' || currentSource === 'computed';
        const replaceable = !current || (opts.replaceLogAnswers === true && fromTrip);
        if (replaceable) {
          nextValues[key] = clean;
          nextSources[key] = autofill.sources[key] || 'user';
          delete nextConflicts[key];
          continue;
        }
        if (current !== clean) {
          const currentLabel = currentSource ? CG2692_SOURCE_LABEL[currentSource] : 'Saved answer';
          const incomingSource = autofill.sources[key] || 'user';
          const incomingLabel = CG2692_SOURCE_LABEL[incomingSource];
          nextConflicts[key] = [...new Set([...(nextConflicts[key] || []), `${currentLabel}: ${current}`, `${incomingLabel}: ${clean}`])];
        }
      }
      const mergedDocs = [...prev.documents];
      for (const doc of autofill.documents) {
        const index = mergedDocs.findIndex((d) => d.kind === doc.kind && d.name === doc.name);
        if (index >= 0) mergedDocs[index] = doc;
        else mergedDocs.push(doc);
      }
      for (const [key, entries] of Object.entries(autofill.conflicts)) {
        nextConflicts[key] = [...new Set([...(nextConflicts[key] || []), ...entries])];
      }
      return {
        ...prev,
        values: nextValues,
        sources: nextSources,
        documents: mergedDocs,
        conflicts: nextConflicts,
        tripKey: autofill.tripKey || prev.tripKey,
        lastAutofillAt: new Date().toISOString(),
      };
    });
    dirtyRef.current = true;
  }, []);

  const runAutofill = useCallback(async (
    mode: 'cache' | 'read' | 'refresh',
    tripKeyOverride?: string,
  ) => {
    const current = payloadRef.current;
    if (!current || current.locked) return;
    if (mode !== 'cache') setRechecking(true);
    try {
      const folderRecords = await loadFolderReports(folderId);
      setRecords(folderRecords);
      const autofill = await collectCg2692Autofill(folderRecords, {
        certificates: mode,
        tripKey: tripKeyOverride ?? payloadRef.current?.tripKey ?? '',
      });
      applyAutofill(autofill, { replaceLogAnswers: tripKeyOverride != null });
    } catch {
      setSaveError('The source documents could not be read just now. Everything already filled in is untouched.');
    } finally {
      if (mode !== 'cache') setRechecking(false);
    }
  }, [applyAutofill, folderId]);

  const refreshFromSources = useCallback(() => {
    if (rechecking || locked) return;
    void runAutofill('refresh');
  }, [locked, rechecking, runAutofill]);

  const chooseTrip = useCallback((key: string) => {
    if (locked) return;
    void runAutofill('cache', key);
  }, [locked, runAutofill]);

  /* The full read of the COI and COD runs once the form is on screen, so the
     crew never waits on it. A form that has been filled in before starts from
     the certificate text already read on this device. */
  useEffect(() => {
    if (loading || locked || !payload || bootstrappedRef.current) return;
    bootstrappedRef.current = true;
    void runAutofill(payload.lastAutofillAt ? 'cache' : 'read');
  }, [loading, locked, payload, runAutofill]);

  /* ── Navigation ── */
  const goToSection = useCallback((next: number) => {
    const clamped = Math.min(Math.max(next, 1), CG2692_SECTIONS.length);
    setSection(clamped);
    if (dirtyRef.current) void persist();
    window.setTimeout(() => scrollRef.current?.scrollTo({ top: 0, behavior: 'smooth' }), 30);
  }, [persist]);

  const jumpToField = useCallback((key: string) => {
    const field = CG2692_FIELDS.find((f) => f.key === key);
    if (!field) return;
    setSection(field.section);
    setShowMissing(false);
    window.setTimeout(() => {
      const el = document.getElementById(`cg2692-${key}`);
      el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      (el as HTMLInputElement | null)?.focus?.();
    }, 220);
  }, []);

  /* ── Finalize ── */
  const runFinalize = useCallback(async () => {
    const currentCarrier = carrierRef.current;
    const currentPayload = payloadRef.current;
    if (!currentCarrier || !currentPayload || finalizing) return;
    const stillMissing = findMissingCg2692Fields(currentPayload.values);
    if (stillMissing.length > 0) {
      setShowMissing(true);
      setSection(10);
      return;
    }
    setFinalizing(true);
    setSaveError('');
    try {
      const version = currentPayload.finalVersions.length + 1;
      const finalizedBy = (currentPayload.values.reporterName || 'Crew').trim() || 'Crew';
      const finalizedAt = new Date().toISOString();
      const fileName = buildCg2692FileName({
        vessel: currentPayload.values.vesselName || currentCarrier.vessel,
        injuredName: primary?.injuredName || currentPayload.values.personsInvolvedDetail?.split('\n')[0] || 'Incident',
        casualtyDate: currentPayload.values.casualtyDate || currentCarrier.incidentDate,
        version,
      });
      const finalizedValues = { ...currentPayload.values };
      const finalizedSources = { ...currentPayload.sources };
      const verifiedTesting = verifiedTestingAnswers(primary?.chemicalTestingEvidence);
      const verifiedValues = {
        page2TestingNarrative: verifiedTesting.narrative,
        page2EvidenceUse: verifiedTesting.useEvidence,
        page2TestingRefusal: verifiedTesting.refusal,
      };
      Object.entries(verifiedValues).forEach(([key, value]) => {
        if (!Object.prototype.hasOwnProperty.call(finalizedValues, key) && value) {
          finalizedValues[key] = value;
          finalizedSources[key] = 'incident';
        }
      });
      const html = buildCg2692Html(finalizedValues, finalizedSources, currentPayload.documents, {
        version,
        finalizedAt,
        finalizedBy,
        folderTitle: title,
      });
      const finalVersion: Cg2692FinalVersion = {
        version,
        finalizedAt,
        finalizedBy,
        fileName,
        values: finalizedValues,
        sources: finalizedSources,
        documents: [...currentPayload.documents],
      };
      const nextPayload: Cg2692Payload = {
        ...currentPayload,
        values: finalizedValues,
        sources: finalizedSources,
        locked: true,
        finalVersions: [...currentPayload.finalVersions, finalVersion],
      };
      const saved = await saveCg2692({ ...currentCarrier, htmlContent: html }, nextPayload, finalizedBy, html);
      setCarrier(saved);
      setPayload(nextPayload);
      dirtyRef.current = false;
      setSavedAt(finalizedAt);
      setFinalView(finalVersion);
      onSaved?.();
    } catch (e) {
      setSaveError(
        e instanceof Error
          ? `The final CG-2692 could not be saved: ${e.message}. Your draft is intact - try again.`
          : 'The final CG-2692 could not be saved. Your draft is intact - try again.',
      );
    } finally {
      setFinalizing(false);
    }
  }, [finalizing, onSaved, primary, title]);

  /** A revision reopens the form for editing and preserves every earlier final version. */
  const startRevision = useCallback(async () => {
    const currentPayload = payloadRef.current;
    if (!currentPayload) return;
    const next: Cg2692Payload = { ...currentPayload, locked: false };
    setPayload(next);
    setFinalView(null);
    setSection(1);
    dirtyRef.current = true;
    payloadRef.current = next;
    await persist();
  }, [persist]);

  const handleClose = useCallback(async () => {
    if (dirtyRef.current && !locked) await persist();
    onClose();
  }, [locked, onClose, persist]);

  /* ── Screens ── */

  if (loading) {
    return (
      <div className="fixed inset-0 z-[10850] flex flex-col items-center justify-center gap-3" style={{ background: PAPER }}>
        <div className="h-9 w-9 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(27,138,87,0.18)', borderTopColor: GREEN }} />
        <p className="text-sm font-semibold" style={{ color: INK }}>Reading the incident, Homebase, COI, COD and captain's log…</p>
        <p className="text-xs" style={{ color: INK_FAINT }}>{folderTitle || 'Incident folder'}</p>
      </div>
    );
  }

  if (loadError || !payload || !carrier) {
    return (
      <div className="fixed inset-0 z-[10850] flex flex-col items-center justify-center gap-4 px-6 text-center" style={{ background: PAPER }}>
        <p className="text-sm font-semibold" style={{ color: RUST }}>{loadError || 'This CG-2692 could not be opened.'}</p>
        <button onClick={onClose} className="min-h-11 rounded-xl px-5 py-2.5 text-sm font-bold text-white" style={{ background: GREEN }}>
          Close
        </button>
      </div>
    );
  }

  if (finalView) {
    return (
      <Cg2692FinalViewer
        finalVersion={finalView}
        folderTitle={title}
        allVersions={payload.finalVersions}
        onOpenVersion={setFinalView}
        onCreateRevision={() => { void startRevision(); }}
        onClose={onClose}
      />
    );
  }

  const currentSection = CG2692_SECTIONS[section - 1];
  const sectionFields = cg2692FieldsForSection(section);
  const isFirstSection = section === 1;
  const isLastSection = section === CG2692_SECTIONS.length;
  const hasMissing = missing.length > 0;
  const hasConflicts = conflictKeys.length > 0;
  const hasNotes = notes.length > 0;

  return (
    <div className="fixed inset-0 z-[10850] flex flex-col" style={{ background: PAPER, colorScheme: 'light' }}>
      {/* Header */}
      <div className="shrink-0 px-3 pt-3 pb-2.5 sm:px-5" style={{ background: CARD, borderBottom: `1px solid ${BORDER}` }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: GREEN }}>CG-2692 (05/25)</p>
            <h1 className="truncate text-[15px] font-bold" style={{ color: INK }}>{title}</h1>
            <p className="mt-0.5 text-[11px]" style={{ color: INK_MUTED }}>
              Section {section} of {CG2692_SECTIONS.length} · {currentSection.title}
            </p>
          </div>
          <button
            onClick={() => { void handleClose(); }}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold"
            style={{ color: INK_MUTED }}
            aria-label="Save and close this CG-2692"
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            Close
          </button>
        </div>

        {/* Section rail */}
        <div className="-mx-1 mt-2.5 flex gap-1.5 overflow-x-auto px-1 pb-1" style={{ scrollbarWidth: 'thin' }}>
          {CG2692_SECTIONS.map((s) => {
            const active = s.index === section;
            return (
              <button
                key={s.index}
                onClick={() => goToSection(s.index)}
                className="shrink-0 rounded-full px-3 py-1.5 text-[11px] font-bold transition-colors"
                style={{
                  background: active ? GREEN : '#F1F0EA',
                  color: active ? '#FFFFFF' : INK_MUTED,
                  border: `1px solid ${active ? GREEN : BORDER}`,
                }}
              >
                {s.index}. {s.title}
              </button>
            );
          })}
        </div>

        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px]" style={{ color: INK_FAINT }}>
          <span>{saving ? 'Saving…' : savedAt ? `Saved ${formatStamp(savedAt)}` : 'Not saved yet'}</span>
          {hasMissing && <span style={{ color: RUST }}>{missing.length} required field{missing.length !== 1 ? 's' : ''} still needed</span>}
          {hasConflicts && <span style={{ color: RUST }}>{conflictKeys.length} conflict{conflictKeys.length !== 1 ? 's' : ''} to resolve</span>}
        </div>
        {saveError && (
          <p className="mt-2 rounded-lg px-3 py-2 text-[11px] font-semibold" style={{ background: '#FCE9D2', color: '#8A4508' }}>{saveError}</p>
        )}
      </div>

      {/* Body */}
      <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 py-4 sm:px-5">
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-3">
          <div className="rounded-2xl px-4 py-3" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
            <p className="text-[10px] font-bold uppercase tracking-[0.14em]" style={{ color: GOLD }}>{currentSection.blocks}</p>
            <h2 className="mt-0.5 text-[17px] font-bold" style={{ color: INK }}>{currentSection.title}</h2>
            <p className="mt-1 text-[12px]" style={{ color: INK_MUTED }}>{currentSection.intro}</p>
          </div>

          {section === 1 && (
            <>
              <SourceDocumentPanel
                documents={documents}
                notes={notes}
                showNotes={hasNotes}
                certificateStatus={certificateStatus}
                certificateReadAt={certificateReadAt}
                lastAutofillAt={payload.lastAutofillAt}
                reading={rechecking}
                locked={locked}
                onRefresh={refreshFromSources}
              />
              <Cg2692OfficialPage1
                values={values}
                sources={sources}
                conflicts={conflicts}
                locked={locked}
                onChange={setValue}
              />
            </>
          )}

          {section === 3 && tripChoices.length > 0 && (
            <TripPickerPanel
              trips={tripChoices}
              selectedKey={payload.tripKey}
              ambiguous={tripAmbiguous}
              reason={tripReason}
              locked={locked}
              onChoose={chooseTrip}
            />
          )}

          {section === 9 && reporterOptions.length > 0 && (
            <div className="rounded-2xl px-4 py-3.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
              <p className="text-[12px] font-bold" style={{ color: INK }}>Who is filing this report?</p>
              <p className="mt-0.5 text-[11px]" style={{ color: INK_MUTED }}>
                Block 26 starts with the captain Homebase had on this vessel at the time. Pick someone else if they are filing it.
              </p>
              <div className="mt-2.5 flex flex-wrap gap-2">
                {reporterOptions.map((option) => {
                  const selected = (values.reporterName || '').trim().toLowerCase() === option.name.toLowerCase();
                  return (
                    <button
                      key={`${option.name}-${option.role}`}
                      disabled={locked}
                      onClick={() => {
                        setValue('reporterName', option.name);
                        if (option.role) setValue('reporterTitle', option.role);
                        if (sources.reporterSignature !== 'user') setValue('reporterSignature', '');
                      }}
                      className="min-h-11 rounded-xl px-3 py-2 text-left text-[12px] font-semibold"
                      style={{
                        background: selected ? 'rgba(27,138,87,0.10)' : '#F7F6F1',
                        border: `1.5px solid ${selected ? GREEN : BORDER}`,
                        color: INK,
                      }}
                    >
                      {option.name}
                      <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wide" style={{ color: INK_FAINT }}>
                        {CG2692_SOURCE_LABEL[option.source]}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {section === 6 && (
            <Cg2692OfficialPage2
              values={values}
              sources={sources}
              evidence={primary?.chemicalTestingEvidence}
              locked={locked}
              onChange={setValue}
            />
          )}

          {section !== 1 && sectionFields.map((field) => (
            <Cg2692FieldRow
              key={field.key}
              field={field}
              value={values[field.key] || ''}
              source={sources[field.key]}
              conflict={conflicts[field.key]}
              locked={locked}
              onChange={(next) => setValue(field.key, next)}
              onResolveConflict={(chosen, label) => resolveConflict(field.key, chosen, label)}
            />
          ))}

          {isLastSection && (
            <ReviewPanel
              documents={documents}
              missing={missing}
              blanks={blanks}
              conflicts={conflicts}
              values={values}
              notes={notes}
              showMissing={showMissing}
              onJump={jumpToField}
              onRecheck={refreshFromSources}
              rechecking={rechecking}
              lastAutofillAt={payload.lastAutofillAt}
              tripPending={tripAmbiguous}
              tripReason={tripReason}
            />
          )}

          {section !== 1 && section !== 10 && hasNotes && (
            <div className="rounded-2xl px-4 py-3" style={{ background: '#FFF8EC', border: `1px solid #F0DDB6` }}>
              <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#8A6410' }}>What could not be read automatically</p>
              <ul className="mt-1.5 flex flex-col gap-1">
                {notes.map((note) => (
                  <li key={note} className="text-[11.5px]" style={{ color: '#6B5210' }}>{note}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="h-4" />
        </div>
      </div>

      {/* Bottom bar */}
      <div className="shrink-0 px-3 py-3 sm:px-5" style={{ background: CARD, borderTop: `1px solid ${BORDER}` }}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
          <div className="flex items-center gap-2">
            <button
              onClick={() => goToSection(section - 1)}
              disabled={isFirstSection}
              className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold disabled:opacity-40"
              style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
            >
              Previous
            </button>
            <button
              onClick={() => { void persist(); }}
              disabled={saving || locked}
              className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold disabled:opacity-50"
              style={{ background: '#FFFFFF', color: GREEN, border: `1.5px solid ${GREEN}` }}
            >
              {saving ? 'Saving…' : 'Save Draft'}
            </button>
            <button
              onClick={() => goToSection(section + 1)}
              disabled={isLastSection}
              className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold text-white disabled:opacity-40"
              style={{ background: GREEN }}
            >
              Next
            </button>
          </div>

          {isLastSection && (
            <div className="flex flex-col gap-2 sm:flex-row">
              <button
                onClick={() => { setShowMissing(true); scrollRef.current?.scrollTo({ top: 400, behavior: 'smooth' }); }}
                className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold"
                style={{ background: '#FFF3E3', color: '#8A4508', border: '1.5px solid #E9C79A' }}
              >
                Review Missing Information
              </button>
              <button
                onClick={() => { void runFinalize(); }}
                disabled={finalizing || locked}
                className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold text-white disabled:opacity-60"
                style={{ background: hasMissing ? INK_FAINT : GREEN }}
              >
                {finalizing ? 'Generating…' : 'Generate Final CG-2692'}
              </button>
              <button
                onClick={() => { void handleClose(); }}
                className="min-h-12 rounded-xl px-4 py-3 text-[13px] font-bold sm:w-32"
                style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
              >
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ── One field, with its source, its conflict and its "Needs review" state ── */

interface Cg2692FieldRowProps {
  field: Cg2692Field;
  value: string;
  source?: string;
  conflict?: string[];
  locked: boolean;
  onChange: (value: string) => void;
  onResolveConflict: (chosen: string, sourceLabel: string) => void;
}

function Cg2692FieldRow({ field, value, source, conflict, locked, onChange, onResolveConflict }: Cg2692FieldRowProps) {
  const filled = (value || '').trim().length > 0;
  const needsReview = !filled;
  const hasConflict = (conflict || []).length > 1;
  const inputId = `cg2692-${field.key}`;
  const sourceLabel = source && source !== 'user' ? CG2692_SOURCE_LABEL[source as keyof typeof CG2692_SOURCE_LABEL] : '';

  const baseInputStyle: CSSProperties = {
    background: locked ? '#F4F3EE' : '#FFFFFF',
    border: `1.5px solid ${hasConflict ? '#E0A34A' : needsReview && field.required ? '#E3B08A' : BORDER}`,
    color: INK,
  };

  return (
    <div className="rounded-2xl px-4 py-3.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
        {field.block > 0 && (
          <span className="rounded-md px-1.5 py-0.5 text-[10px] font-bold" style={{ background: '#F1F0EA', color: INK_MUTED }}>
            Block {field.block}
          </span>
        )}
        <label htmlFor={inputId} className="text-[13px] font-bold" style={{ color: INK }}>
          {field.label}
        </label>
        {field.required && <span className="text-[10px] font-bold uppercase" style={{ color: RUST }}>Required</span>}
        {sourceLabel && (
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ background: 'rgba(176,141,62,0.12)', color: '#7D6222', border: `1px solid rgba(176,141,62,0.35)` }}>
            {sourceLabel}
          </span>
        )}
        {needsReview && (
          <span className="rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide" style={{ background: '#FCE9D2', color: '#8A4508' }}>
            Needs review
          </span>
        )}
      </div>

      {field.help && <p className="mt-1 text-[11.5px]" style={{ color: INK_MUTED }}>{field.help}</p>}

      {hasConflict && (
        <div className="mt-2 rounded-xl px-3 py-2.5" style={{ background: '#FFF8EC', border: '1px solid #F0DDB6' }}>
          <p className="text-[11px] font-bold" style={{ color: '#8A6410' }}>Sources disagree. Pick the correct one.</p>
          <div className="mt-1.5 flex flex-col gap-1.5">
            {(conflict || []).map((line) => {
              const separator = line.indexOf(':');
              const label = separator > 0 ? line.slice(0, separator).trim() : '';
              const candidate = separator > 0 ? line.slice(separator + 1).trim() : line.trim();
              return (
                <button
                  key={line}
                  disabled={locked}
                  onClick={() => onResolveConflict(candidate, label)}
                  className="min-h-11 rounded-lg px-3 py-2 text-left text-[12px] font-semibold"
                  style={{ background: '#FFFFFF', border: `1px solid #E9D5AC`, color: INK }}
                >
                  {line}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="mt-2">
        {field.type === 'textarea' && (
          <textarea
            id={inputId}
            value={value}
            readOnly={locked}
            onChange={(e) => onChange(e.target.value)}
            rows={5}
            className="w-full rounded-xl px-3 py-3 text-[15px] leading-relaxed outline-none focus:ring-2 focus:ring-emerald-500/40"
            style={baseInputStyle}
          />
        )}

        {field.type === 'multiselect' && (
          <div className="flex flex-col gap-1.5">
            {(field.options || []).map((option) => {
              const checked = multiHas(value, option);
              return (
                <button
                  key={option}
                  disabled={locked}
                  onClick={() => onChange(multiToggle(value, option))}
                  className="flex min-h-12 items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-[14px]"
                  style={{
                    background: checked ? 'rgba(27,138,87,0.08)' : '#FFFFFF',
                    border: `1.5px solid ${checked ? GREEN : BORDER}`,
                    color: INK,
                  }}
                >
                  <span
                    className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[13px] font-bold text-white"
                    style={{ background: checked ? GREEN : '#FFFFFF', border: `1.5px solid ${checked ? GREEN : '#C9C6BB'}` }}
                  >
                    {checked ? '✓' : ''}
                  </span>
                  <span className="min-w-0">{option}</span>
                </button>
              );
            })}
          </div>
        )}

        {field.type === 'select' && (
          <select
            id={inputId}
            value={value}
            disabled={locked}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-xl px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-emerald-500/40"
            style={baseInputStyle}
          >
            <option value="">Select an answer…</option>
            {(field.options || []).map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        )}

        {(field.type === 'text' || field.type === 'date' || field.type === 'time' || field.type === 'number') && (
          <input
            id={inputId}
            type={field.type === 'number' ? 'number' : field.type === 'date' ? 'date' : field.type === 'time' ? 'time' : 'text'}
            inputMode={field.type === 'number' ? 'numeric' : undefined}
            value={value}
            readOnly={locked}
            placeholder={field.placeholder || ''}
            onChange={(e) => onChange(e.target.value)}
            className="w-full rounded-xl px-3 py-3 text-[15px] outline-none focus:ring-2 focus:ring-emerald-500/40"
            style={baseInputStyle}
          />
        )}
      </div>
    </div>
  );
}

/* ── Source documents panel, shown at the top of Section 1 ── */

interface SourceDocumentPanelProps {
  documents: Cg2692SourceDoc[];
  notes: string[];
  showNotes: boolean;
  certificateStatus: Cg2692Autofill['certificateStatus'];
  certificateReadAt: string;
  lastAutofillAt: string;
  reading: boolean;
  locked: boolean;
  onRefresh: () => void;
}

function SourceDocumentPanel({
  documents, notes, showNotes, certificateStatus, certificateReadAt, lastAutofillAt, reading, locked, onRefresh,
}: SourceDocumentPanelProps) {
  const coiOrCod = documents.filter((d) => d.kind === 'COI' || d.kind === 'COD');
  const logDoc = documents.find((d) => d.kind === "Captain's Log");
  const readingLabel = reading
    ? 'Reading the COI and COD now…'
    : certificateStatus === 'read' || certificateStatus === 'cached'
      ? `Read from the documents${certificateReadAt ? ` ${formatStamp(certificateReadAt)}` : ''}`
      : certificateStatus === 'unavailable'
        ? 'These documents could not be read - the fields they fill are marked Needs review'
        : 'Not read yet';
  return (
    <div className="rounded-2xl px-4 py-3.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-[12px] font-bold" style={{ color: INK }}>Vessel documents in the USCG Compliance library</p>
        <button
          onClick={onRefresh}
          disabled={reading || locked}
          className="min-h-11 shrink-0 rounded-lg px-3 py-2 text-[11px] font-bold disabled:opacity-50"
          style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
        >
          {reading ? 'Reading…' : 'Refresh From Source Documents'}
        </button>
      </div>
      <p className="mt-0.5 text-[11px]" style={{ color: INK_MUTED }}>
        Frogo automatically reads the vessel's current COI and COD and fills the applicable CG-2692 fields.
      </p>
      <p className="mt-1 text-[11px] font-semibold" style={{ color: certificateStatus === 'unavailable' ? RUST : INK_FAINT }}>
        {readingLabel}
        {lastAutofillAt ? ` · sources last checked ${formatStamp(lastAutofillAt)}` : ''}
      </p>
      {logDoc && (
        <div className="mt-2.5 flex items-start gap-2.5 rounded-xl px-3 py-2.5" style={{ background: '#F7F6F1', border: `1px solid ${BORDER}` }}>
          <span className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold" style={{ background: 'rgba(27,138,87,0.12)', color: '#10603A' }}>LOG</span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[12.5px] font-semibold" style={{ color: INK }}>{logDoc.name}</p>
            <p className="text-[11px]" style={{ color: INK_FAINT }}>
              {[logDoc.date ? formatDate(logDoc.date) : '', logDoc.detail || ''].filter(Boolean).join(' · ')}
            </p>
          </div>
        </div>
      )}
      {coiOrCod.length === 0 ? (
        <p className="mt-2 text-[11.5px] font-semibold" style={{ color: RUST }}>No COI or COD is stored for this vessel yet.</p>
      ) : (
        <div className="mt-2.5 flex flex-col gap-2">
          {coiOrCod.map((doc) => (
            <div key={`${doc.kind}-${doc.name}`} className="flex items-center gap-2.5 rounded-xl px-3 py-2.5" style={{ background: '#F7F6F1', border: `1px solid ${BORDER}` }}>
              <span className="rounded-md px-1.5 py-0.5 text-[10px] font-bold" style={{ background: 'rgba(176,141,62,0.14)', color: '#7D6222' }}>{doc.kind}</span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[12.5px] font-semibold" style={{ color: INK }}>{doc.name}</p>
                <p className="text-[11px]" style={{ color: INK_FAINT }}>
                  {[doc.date ? `Issued ${formatDate(doc.date)}` : '', doc.detail || ''].filter(Boolean).join(' · ')}
                </p>
              </div>
              {doc.url && (
                <a
                  href={doc.url}
                  target="_blank"
                  rel="noreferrer"
                  className="flex min-h-11 items-center rounded-lg px-3 py-2 text-[11px] font-bold text-white"
                  style={{ background: GREEN }}
                >
                  Open
                </a>
              )}
            </div>
          ))}
        </div>
      )}
      {showNotes && (
        <ul className="mt-2.5 flex flex-col gap-1">
          {notes.map((note) => (
            <li key={note} className="text-[11.5px]" style={{ color: '#8A4508' }}>{note}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/* ── Which trip on the captain's log this casualty happened on ── */

interface TripPickerPanelProps {
  trips: LogTrip[];
  selectedKey: string;
  ambiguous: boolean;
  reason: string;
  locked: boolean;
  onChoose: (key: string) => void;
}

function TripPickerPanel({ trips, selectedKey, ambiguous, reason, locked, onChoose }: TripPickerPanelProps) {
  const single = trips.length === 1;
  return (
    <div
      className="rounded-2xl px-4 py-3.5"
      style={{
        background: ambiguous ? '#FFF3E3' : CARD,
        border: `1px solid ${ambiguous ? '#E9C79A' : BORDER}`,
      }}
    >
      <p className="text-[12.5px] font-bold" style={{ color: ambiguous ? '#8A4508' : INK }}>
        {ambiguous ? 'Which trip did this happen on?' : "Trip read from the captain's log"}
      </p>
      <p className="mt-0.5 text-[11px]" style={{ color: ambiguous ? '#8A6410' : INK_MUTED }}>
        {reason || (single ? 'This log has one trip.' : 'Block 15 uses the captain on this trip.')}
      </p>
      {ambiguous && (
        <p className="mt-1 text-[11px] font-semibold" style={{ color: '#8A4508' }}>
          No captain is filled in until you pick the trip, so the wrong one is never entered for you.
        </p>
      )}
      <div className="mt-2.5 flex flex-col gap-2">
        {trips.map((trip) => {
          const selected = trip.key === selectedKey;
          return (
            <button
              key={trip.key}
              disabled={locked}
              onClick={() => onChoose(trip.key)}
              className="min-h-12 rounded-xl px-3 py-2.5 text-left"
              style={{
                background: selected ? 'rgba(27,138,87,0.10)' : '#FFFFFF',
                border: `1.5px solid ${selected ? GREEN : BORDER}`,
                color: INK,
              }}
            >
              <p className="text-[12.5px] font-bold">
                {trip.label}
                {selected && <span className="ml-1.5 text-[10px] font-bold uppercase tracking-wide" style={{ color: GREEN }}>Used</span>}
              </p>
              <p className="text-[11px]" style={{ color: INK_MUTED }}>{tripDescription(trip)}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/* ── Section 10: review before finalizing ── */

interface ReviewPanelProps {
  documents: Cg2692SourceDoc[];
  missing: Array<{ key: string; label: string; block: number; section: number }>;
  blanks: Array<{ key: string; label: string; block: number; section: number }>;
  conflicts: Record<string, string[]>;
  values: Cg2692Values;
  notes: string[];
  showMissing: boolean;
  onJump: (key: string) => void;
  onRecheck: () => void;
  rechecking: boolean;
  lastAutofillAt: string;
  /** True while the crew still has to say which trip the casualty happened on. */
  tripPending: boolean;
  tripReason: string;
}

function ReviewPanel({
  documents, missing, blanks, conflicts, values, notes, showMissing, onJump, onRecheck, rechecking, lastAutofillAt, tripPending, tripReason,
}: ReviewPanelProps) {
  const conflictEntries = Object.entries(conflicts).filter(([, lines]) => (lines || []).length > 1);
  const hasMissing = missing.length > 0;
  const hasBlanks = blanks.length > 0;
  const hasConflicts = conflictEntries.length > 0;
  const injuryReported = (values.personsInjured || '').trim() !== '' && (values.personsInjured || '0') !== '0';
  const smi = (values.seriousMarineIncident || '') === 'Yes';
  const hasNotes = notes.length > 0;

  return (
    <div className="flex flex-col gap-3">
      <div className="rounded-2xl px-4 py-3.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
        <div className="flex items-center justify-between gap-2">
          <p className="text-[13px] font-bold" style={{ color: INK }}>Source documents and dates</p>
          <button
            onClick={onRecheck}
            disabled={rechecking}
            className="min-h-11 rounded-lg px-3 py-2 text-[11px] font-bold disabled:opacity-50"
            style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
          >
            {rechecking ? 'Reading…' : 'Refresh From Source Documents'}
          </button>
        </div>
        <p className="mt-1 text-[11px]" style={{ color: INK_FAINT }}>
          {lastAutofillAt ? `Sources last read ${formatStamp(lastAutofillAt)}` : 'Sources have not been read yet'}
        </p>
        {tripPending && (
          <p className="mt-2 rounded-lg px-3 py-2 text-[11.5px] font-semibold" style={{ background: '#FFF3E3', color: '#8A4508' }}>
            {tripReason || "The trip on the captain's log has not been identified yet, so no captain was filled into Block 15."}
          </p>
        )}
        {documents.length === 0 ? (
          <p className="mt-2 text-[11.5px]" style={{ color: INK_MUTED }}>No source documents were recorded.</p>
        ) : (
          <div className="mt-2 flex flex-col gap-1.5">
            {documents.map((doc) => (
              <div key={`${doc.kind}-${doc.name}-${doc.date}`} className="flex items-start gap-2 text-[12px]" style={{ color: INK }}>
                <span className="mt-0.5 shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-bold" style={{ background: '#F1F0EA', color: INK_MUTED }}>{doc.kind}</span>
                <span className="min-w-0">
                  {doc.name}
                  {doc.date ? <span style={{ color: INK_FAINT }}> · {formatDate(doc.date)}</span> : null}
                  {doc.detail ? <span style={{ color: INK_FAINT }}> · {doc.detail}</span> : null}
                </span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl px-4 py-3.5" style={{ background: hasMissing ? '#FFF3E3' : '#EEF8F2', border: `1px solid ${hasMissing ? '#E9C79A' : '#BEE3CE'}` }}>
        <p className="text-[13px] font-bold" style={{ color: hasMissing ? '#8A4508' : '#10603A' }}>
          {hasMissing ? `${missing.length} required field${missing.length !== 1 ? 's' : ''} still needed` : 'Every required field is answered'}
        </p>
        {hasMissing && (
          <div className="mt-2 flex flex-col gap-1.5">
            {missing.map((f) => (
              <button
                key={f.key}
                onClick={() => onJump(f.key)}
                className="min-h-11 rounded-lg px-3 py-2 text-left text-[12px] font-semibold"
                style={{ background: '#FFFFFF', border: '1px solid #E9C79A', color: INK }}
              >
                {f.block > 0 ? `Block ${f.block} · ` : ''}{f.label}
              </button>
            ))}
          </div>
        )}
        {showMissing && hasBlanks && (
          <div className="mt-3">
            <p className="text-[11px] font-bold uppercase tracking-wide" style={{ color: '#8A6410' }}>Also left blank ({blanks.length})</p>
            <div className="mt-1.5 flex flex-col gap-1">
              {blanks.map((f) => (
                <button
                  key={f.key}
                  onClick={() => onJump(f.key)}
                  className="min-h-11 rounded-lg px-3 py-2 text-left text-[11.5px]"
                  style={{ background: '#FFFFFF', border: `1px solid ${BORDER}`, color: INK_MUTED }}
                >
                  {f.block > 0 ? `Block ${f.block} · ` : ''}{f.label}
                </button>
              ))}
            </div>
            <p className="mt-2 text-[11px]" style={{ color: '#6B5210' }}>
              A blank block prints blank on the finished report. Nothing is filled in with NA, UNK or NONE for you.
            </p>
          </div>
        )}
      </div>

      {hasConflicts && (
        <div className="rounded-2xl px-4 py-3.5" style={{ background: '#FFF8EC', border: '1px solid #F0DDB6' }}>
          <p className="text-[13px] font-bold" style={{ color: '#8A6410' }}>Conflicting information</p>
          <div className="mt-2 flex flex-col gap-2">
            {conflictEntries.map(([key, lines]) => {
              const field = CG2692_FIELDS.find((f) => f.key === key);
              return (
                <button
                  key={key}
                  onClick={() => onJump(key)}
                  className="rounded-lg px-3 py-2 text-left"
                  style={{ background: '#FFFFFF', border: '1px solid #E9D5AC' }}
                >
                  <p className="text-[12px] font-bold" style={{ color: INK }}>{field ? field.label : key}</p>
                  {(lines || []).map((line) => (
                    <p key={line} className="text-[11.5px]" style={{ color: INK_MUTED }}>{line}</p>
                  ))}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <div className="rounded-2xl px-4 py-3.5" style={{ background: CARD, border: `1px solid ${BORDER}` }}>
        <p className="text-[13px] font-bold" style={{ color: INK }}>Supplemental forms</p>
        <p className="mt-0.5 text-[11px]" style={{ color: INK_MUTED }}>
          Answer these from what this casualty actually involved. Frogo does not decide for you.
        </p>
        <ul className="mt-2 flex flex-col gap-1 text-[11.5px]" style={{ color: INK_MUTED }}>
          {injuryReported && <li>An injury is recorded on this report, so a personnel casualty addendum is commonly required.</li>}
          {smi && <li>This casualty is marked a serious marine incident, so chemical testing paperwork usually applies.</li>}
          <li>Your local OCMI confirms which supplement is required for this casualty type.</li>
        </ul>
      </div>

      {hasNotes && (
        <div className="rounded-2xl px-4 py-3.5" style={{ background: '#FFF8EC', border: '1px solid #F0DDB6' }}>
          <p className="text-[13px] font-bold" style={{ color: '#8A6410' }}>What could not be read automatically</p>
          <ul className="mt-1.5 flex flex-col gap-1">
            {notes.map((note) => (
              <li key={note} className="text-[11.5px]" style={{ color: '#6B5210' }}>{note}</li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
