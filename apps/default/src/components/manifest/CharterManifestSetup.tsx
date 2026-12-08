import { useEffect, useRef, useState } from 'react';
import { acquireCharterJob, draftKey, extendCharterJob, fileFingerprint, readDraft, releaseCharterJob, saveDraft, type CharterDraft } from '@/lib/charterDraft';
import { charterMessage } from '@/lib/charterRecovery';
import { formatDateDisplay, BOATS } from '@/stores/logbookStore';
import { validateManifestFile, uploadManifestFile, type ManifestUploadState } from '@/lib/manifestUpload';
import { readCharterDocument } from '@/lib/manifestCharterRead';
import { readDatedCharterRows } from '@/lib/charterRows';
import { createCharterManifest, suggestCharterGroups, DEFAULT_CHECKIN_STAGES } from '@/lib/manifestCheckins';
import type { TripContext } from './ManifestTripPicker';
import { ManifestFilePreview } from './ManifestFilePreview';

const INK = '#111111';
const BORDER = '#E5E5E5';
const PAPER = '#FBF7EF';
type Phase = 'upload' | 'reading' | 'saving' | 'recovery';

function extractionProblem(draft: CharterDraft): string | null {
  if (draft.unreadable) return draft.unreadable;
  if (!draft.passengers.length) return 'No passenger names were extracted from this document.';
  if (!draft.sourceRows) return 'The reader could not count the passenger rows in this document, so completeness could not be checked. No charter was saved.';
  if (draft.sourceRows !== draft.passengers.length) return `The reader found ${draft.sourceRows} PDF rows but listed ${draft.passengers.length} passengers. No charter was saved.`;
  const issue = draft.passengers.find((person) => person.issue || !person.fullName.trim());
  if (issue) return `${issue.issue || 'A passenger name is blank.'} ${issue.sourceRow ? `Source row ${issue.sourceRow}.` : issue.readerRow ? `Reader entry ${issue.readerRow}.` : ''} No charter was saved.`;
  if (draft.unmatchedRows) return `${draft.unmatchedRows} source rows need another read. No charter was saved.`;
  if (!draft.charterName.trim()) return 'The charter name is missing. No charter was saved.';
  return null;
}

export function CharterManifestSetup({ tripContext, startedBy, onCreated, onOpenExisting: _onOpenExisting, onCancel }: {
  tripContext: TripContext;
  startedBy: string;
  onCreated: (checkInKey: string) => void;
  onOpenExisting: (checkInKey: string) => void;
  onCancel: () => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const busy = useRef(false);
  const restoredKey = useRef('');
  const jobKey = draftKey(tripContext.boatId, tripContext.tripDate);
  const [phase, setPhase] = useState<Phase>('upload');
  const [charterName, setCharterName] = useState('');
  const [draft, setDraft] = useState<CharterDraft | null>(() => readDraft(jobKey));
  const [error, setError] = useState('');
  const [stage, setStage] = useState('');
  const [progress, setProgress] = useState(0);
  const boat = BOATS.find((item) => item.id === tripContext.boatId)!;

  const remember = (next: CharterDraft) => {
    saveDraft(jobKey, next);
    setDraft(next);
  };

  const saveAndOpen = async (ready: CharterDraft) => {
    const problem = extractionProblem(ready);
    if (problem) throw new Error(problem);
    setPhase('saving');
    setStage(`Saving ${ready.passengers.length} passengers and suggested parties`);
    remember({ ...ready, state: 'saving' });
    const checkInKey = await createCharterManifest({
      boatId: tripContext.boatId,
      tripDate: tripContext.tripDate,
      charterName: ready.charterName,
      sourceFileUrl: ready.fileUrl,
      sourceFileName: ready.fileName,
      rawText: ready.rawText,
      startedBy,
      passengers: ready.passengers,
      groups: suggestCharterGroups(ready.passengers),
    });
    remember({ ...ready, state: 'finished', checkInKey });
    onCreated(checkInKey);
  };

  const readAndSave = async (saved: CharterDraft) => {
    setPhase('reading');
    setStage('Reading passenger names');
    const result = await readCharterDocument({ fileUrl: saved.fileUrl, fileName: saved.fileName });
    const next: CharterDraft = { ...saved, rawText: result.rawText, passengers: result.passengers,
      sourceRows: result.sourceRows ?? 0, unmatchedRows: result.unmatchedRows ?? 0,
      unreadable: result.unreadable, state: 'extracted' };
    remember(next);
    await saveAndOpen(next);
  };

  const runLocked = async (operation: () => Promise<void>) => {
    if (busy.current) return;
    if (!acquireCharterJob(jobKey)) {
      setPhase('recovery');
      setError('This charter is still processing in another window. Wait a moment, then retry the saved upload.');
      return;
    }
    busy.current = true;
    const heartbeat = window.setInterval(() => extendCharterJob(jobKey), 10000);
    setError('');
    try {
      await operation();
    } catch (err) {
      setPhase('recovery');
      setError(charterMessage(err, 'Private charter processing'));
    } finally {
      window.clearInterval(heartbeat);
      releaseCharterJob(jobKey);
      busy.current = false;
    }
  };

  useEffect(() => {
    if (restoredKey.current === jobKey) return;
    restoredKey.current = jobKey;
    let saved = readDraft(jobKey);
    if (!saved) { setDraft(null); setCharterName(''); setPhase('upload'); return; }
    if (saved.rawText && saved.state !== 'finished' && saved.passengers.length) {
      const reread = readDatedCharterRows(saved.rawText);
      if (reread.sourceRows === saved.passengers.length) {
        const passengers = saved.passengers.map((person, index) => !person.fullName.trim() ? {
          ...person, ...reread.passengers[index], passengerId: person.passengerId,
        } : person);
        saved = { ...saved, passengers, unmatchedRows: passengers.filter((person) => person.issue || !person.fullName.trim()).length };
        saveDraft(jobKey, saved);
      }
    }
    setDraft(saved);
    setCharterName(saved.charterName);
    if (saved.state === 'finished' && saved.checkInKey) { onCreated(saved.checkInKey); return; }
    if (saved.state === 'extracted' || saved.state === 'saving') {
      const ready = saved;
      void runLocked(async () => saveAndOpen(ready));
    } else {
      setPhase('recovery');
      setError('Your PDF is saved. Retry reading it without uploading it again.');
    }
  }, [jobKey]);

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    if (!charterName.trim()) { setError('Enter the charter name before choosing the passenger document.'); return; }
    await runLocked(async () => {
      await validateManifestFile(file);
      const fingerprint = await fileFingerprint(file);
      const previous = readDraft(jobKey);
      if (previous && previous.fingerprint !== fingerprint) throw new Error('A different charter document is saved for this trip. Retry that saved upload instead; no passenger records were removed.');
      if (previous?.state === 'finished' && previous.checkInKey) { onCreated(previous.checkInKey); return; }
      if (previous?.state === 'extracted' || previous?.state === 'saving') { await saveAndOpen(previous); return; }
      setPhase('reading');
      setStage(previous?.fileUrl ? 'Resuming saved upload' : 'Uploading charter document');
      setProgress(5);
      const uploaded = previous?.fileUrl ? { fileUrl: previous.fileUrl, fileName: previous.fileName } : await uploadManifestFile(
        file,
        (loaded, total) => setProgress(total > 0 ? Math.min(55, 5 + Math.round((loaded / total) * 50)) : 20),
        (state: ManifestUploadState) => setStage(state === 'receiving' ? 'Confirming upload' : 'Uploading charter document'),
      );
      const saved: CharterDraft = previous ?? { fingerprint, charterName, fileUrl: uploaded.fileUrl, fileName: uploaded.fileName,
        rawText: '', passengers: [], sourceRows: 0, unmatchedRows: 0, unreadable: '', state: 'uploaded' };
      remember(saved);
      setProgress(60);
      await readAndSave(saved);
    });
  };

  const replaceUnreadable = () => {
    const saved = readDraft(jobKey);
    if (busy.current || !saved || saved.state === 'saving' || saved.state === 'finished' || (saved.state === 'extracted' && !extractionProblem(saved))) return;
    localStorage.removeItem(jobKey);
    setDraft(null);
    setError('');
    setProgress(0);
    setPhase('upload');
  };

  const retrySaved = () => {
    const saved = readDraft(jobKey);
    if (!saved) { setPhase('upload'); setError('No saved upload was found. Choose the PDF again.'); return; }
    if (saved.state === 'finished' && saved.checkInKey) { onCreated(saved.checkInKey); return; }
    void runLocked(async () => {
      if (saved.state === 'saving' && !extractionProblem(saved)) await saveAndOpen(saved);
      else await readAndSave(saved);
    });
  };

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mb-4 rounded-xl border bg-white p-3" style={{ borderColor: BORDER }}>
        <p className="text-sm font-black" style={{ color: INK }}>{boat.name} · Private Charter</p>
        <p className="mt-1 text-xs text-gray-600">{formatDateDisplay(tripContext.tripDate)}</p>
        <p className="mt-1 text-[11px] font-bold text-gray-600">Check-in stages: {DEFAULT_CHECKIN_STAGES.join(' → ')}</p>
      </div>
      <input ref={fileInputRef} type="file" accept="application/pdf,image/*" onChange={(event) => void handleFile(event)} className="hidden" aria-label="Choose charter passenger PDF" />
      <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={(event) => void handleFile(event)} className="hidden" aria-label="Photograph charter passenger list" />
      {phase === 'upload' && (
        <div className="rounded-2xl border border-dashed p-6 text-center" style={{ borderColor: INK }}>
          <label className="mb-4 block text-left">
            <span className="mb-1 block text-xs font-bold text-gray-600">Charter name</span>
            <input type="text" value={charterName} onChange={(event) => setCharterName(event.target.value)} placeholder="e.g. Smith Family Charter" className="min-h-11 w-full rounded-xl border bg-white px-3 text-sm" style={{ borderColor: BORDER, color: INK }} />
          </label>
          <p className="text-sm font-bold">Upload the charter passenger document</p>
          <p className="mt-1 text-xs text-gray-600">Once the names are read, boarding opens automatically. No confirmation step.</p>
          <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
            <button type="button" onClick={() => fileInputRef.current?.click()} className="min-h-12 rounded-xl bg-black px-6 text-sm font-black text-white">Choose PDF or Photo</button>
            <button type="button" onClick={() => cameraInputRef.current?.click()} className="min-h-12 rounded-xl border border-black px-6 text-sm font-black">Take Photo</button>
          </div>
        </div>
      )}
      {(phase === 'reading' || phase === 'saving') && (
        <div role="status" className="rounded-2xl border p-6 text-center" style={{ borderColor: BORDER, background: PAPER }}>
          <p className="text-sm font-bold">{stage}</p>
          <p className="mt-2 text-xs text-gray-600">{phase === 'saving' ? 'Boarding will open as soon as every passenger and party is saved.' : 'Keep this page open while the document is processed.'}</p>
          {phase === 'reading' && <div className="mx-auto mt-3 h-2 w-48 overflow-hidden rounded-full bg-gray-200"><div className="h-full bg-black transition-all" style={{ width: `${progress}%` }} /></div>}
        </div>
      )}
      {phase === 'recovery' && (
        <div className="rounded-2xl border border-amber-300 bg-amber-50 p-4">
          <p className="text-sm font-black text-amber-950">Charter boarding has not opened</p>
          <p role="alert" className="mt-2 text-sm text-amber-900">{error || 'Processing did not finish. Your saved upload is still available.'}</p>
          {draft?.fileUrl && <div className="mt-3"><ManifestFilePreview fileUrl={draft.fileUrl} fileName={draft.fileName} /></div>}
          <button type="button" onClick={retrySaved} className="mt-4 min-h-11 w-full rounded-xl bg-black px-4 text-sm font-black text-white">{draft?.state === 'saving' ? 'Retry saving saved passengers' : draft?.fileUrl ? 'Retry reading saved PDF' : 'Choose a PDF'}</button>
          {draft && draft.state !== 'saving' && draft.state !== 'finished' && (draft.state === 'uploaded' || Boolean(extractionProblem(draft))) && <button type="button" onClick={replaceUnreadable} className="mt-2 min-h-11 w-full rounded-xl border border-amber-400 bg-white px-4 text-sm font-bold text-amber-950">Use a different document</button>}
          <button type="button" onClick={onCancel} className="mt-2 min-h-11 w-full rounded-xl border border-amber-400 px-4 text-sm font-bold text-amber-950">Back to trips</button>
        </div>
      )}
      {phase === 'upload' && error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
    </div>
  );
}
