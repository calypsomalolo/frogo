import { useEffect, useRef, useState } from 'react';
import { formatDateDisplay, BOATS } from '@/stores/logbookStore';
import { validateManifestFile, uploadRegularManifestFile, type ManifestUploadState } from '@/lib/manifestUpload';
import { readManifest, type ManifestParty } from '@/lib/manifestRead';
import { createManifestCheckIn, DUPLICATE_FILENAME_MESSAGE, DuplicateManifestFilenameError, releaseManifestFilename, reserveManifestFilename, TRIP_LABELS, defaultCheckInStages, type ManifestFilenameMatch } from '@/lib/manifestCheckins';
import type { TripContext } from './ManifestTripPicker';
import { ManifestFilePreview } from './ManifestFilePreview';
import { ManifestDuplicateFilenameDialog } from './ManifestDuplicateFilenameDialog';
import type { CombinedInitialManifest } from './CombinedManifestUploadReview';

const INK = '#111111';
const INK_SOFT = '#4B5563';
const BORDER = '#E5E5E5';
const ACCENT = '#111111';
const MAX_UPLOAD_LABEL = '25 MB';

type Phase = 'upload' | 'reading' | 'review' | 'saving';

let nextRowId = 1;
interface EditableParty extends ManifestParty {
  rowId: number;
  bookingBoat: string;
}

function fingerprintFor(file: File): string {
  return `${file.name.trim().toLowerCase()}:${file.size}:${file.lastModified}`;
}

function comparableDate(value: string): string {
  const text = value.trim();
  const iso = text.match(/(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const us = text.match(/(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/);
  return us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : '';
}

export function ManifestUploadReview({
  tripContext,
  startedBy,
  onCreated,
  onOpenExisting,
  onCancel,
  onAddAnother,
}: {
  tripContext: TripContext;
  startedBy: string;
  onCreated: (checkInKey: string) => void;
  onOpenExisting: (checkInKey: string) => void;
  onCancel: () => void;
  onAddAnother: (initialManifest: CombinedInitialManifest) => void;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const processingRef = useRef(false);
  const handoffRef = useRef(false);
  const [phase, setPhase] = useState<Phase>('upload');
  const [progress, setProgress] = useState(0);
  const [stage, setStage] = useState('');
  const [error, setError] = useState('');
  const [unreadable, setUnreadable] = useState('');
  const [sourceFileUrl, setSourceFileUrl] = useState('');
  const [sourceFileName, setSourceFileName] = useState('');
  const [sourceFingerprint, setSourceFingerprint] = useState('');
  const [charterDate, setCharterDate] = useState('');
  const [dateOverrideConfirmed, setDateOverrideConfirmed] = useState(false);
  const [rawText, setRawText] = useState('');
  const [parties, setParties] = useState<EditableParty[]>([]);
  const [duplicate, setDuplicate] = useState<ManifestFilenameMatch | null>(null);
  const reservationRef = useRef<string | null>(null);

  useEffect(() => () => {
    if (reservationRef.current && !handoffRef.current) void releaseManifestFilename(reservationRef.current);
  }, []);

  const boat = BOATS.find((b) => b.id === tripContext.boatId)!;
  const chooseFile = () => fileInputRef.current?.click();
  const takePhoto = () => cameraInputRef.current?.click();

  const resetForNewFile = () => {
    if (reservationRef.current) {
      void releaseManifestFilename(reservationRef.current);
      reservationRef.current = null;
    }
    setDuplicate(null);
    setError('');
    setUnreadable('');
    setSourceFileUrl('');
    setSourceFileName('');
    setSourceFingerprint('');
    setCharterDate('');
    setDateOverrideConfirmed(false);
    setRawText('');
    setParties([]);
    setProgress(0);
    setPhase('upload');
  };

  const applyReadResult = async (fileUrl: string, fileName: string) => {
    setStage('Reading passenger manifest');
    const result = await readManifest({ fileUrl, fileName });
    setProgress(100);
    setRawText(result.rawText);
    setCharterDate(result.charterDate);
    setDateOverrideConfirmed(false);
    const extractionIssue = result.unreadable || (result.parties.length === 0 ? 'No booking parties were found in this file. Retry extraction or choose a clearer FareHarbor PDF.' : '');
    setUnreadable(extractionIssue);
    const extracted = result.parties.map((party, index) => ({ ...party, bookingBoat: result.vesselOnManifest || boat.name, partyNumber: index + 1, noShow: null, passengerNames: [], rowId: nextRowId++ }));
    setParties(extracted);
    setPhase('review');
  };

  const handleFile = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file || processingRef.current) return;
    processingRef.current = true;
    setError('');
    setUnreadable('');
    try {
      await validateManifestFile(file);
      const fingerprint = fingerprintFor(file);
      const reservation = await reserveManifestFilename(file.name, {
        boatId: tripContext.boatId,
        tripKey: tripContext.tripOption.tripKey,
        tripDate: tripContext.tripDate,
        startedBy,
        uploadFingerprint: fingerprint,
      });
      reservationRef.current = reservation.reservationId;
      setPhase('reading');
      setStage('Uploading manifest');
      setProgress(5);
      const uploaded = await uploadRegularManifestFile(
        file,
        (loaded: number, total: number) => setProgress(total > 0 ? Math.min(55, 5 + Math.round((loaded / total) * 50)) : 20),
        (state: ManifestUploadState) => setStage(state === 'receiving' ? 'Saving original PDF' : 'Uploading manifest'),
      );
      setSourceFileUrl(uploaded.fileUrl);
      setSourceFileName(uploaded.fileName);
      setSourceFingerprint(fingerprint);
      setProgress(60);
      await applyReadResult(uploaded.fileUrl, uploaded.fileName);
    } catch (caught) {
      if (caught instanceof DuplicateManifestFilenameError) {
        setDuplicate({ checkInKey: caught.existingCheckInKey, fileName: caught.existingFileName, fileUrl: caught.existingFileUrl, status: caught.existingStatus, processing: !caught.existingFileUrl.trim() });
        setPhase('upload');
        setProgress(0);
      } else {
        if (reservationRef.current) {
          await releaseManifestFilename(reservationRef.current);
          reservationRef.current = null;
        }
        setPhase('upload');
        setProgress(0);
        setError(caught instanceof Error ? caught.message : `The manifest could not be uploaded. Files must be ${MAX_UPLOAD_LABEL} or smaller.`);
      }
    } finally {
      processingRef.current = false;
    }
  };

  const retryExtraction = async () => {
    if (!sourceFileUrl || processingRef.current) return;
    processingRef.current = true;
    setError('');
    setUnreadable('');
    setPhase('reading');
    setProgress(60);
    try {
      await applyReadResult(sourceFileUrl, sourceFileName);
    } catch (caught) {
      setPhase('review');
      setUnreadable(caught instanceof Error ? caught.message : 'Passenger extraction could not be completed. The original PDF is safely saved.');
    } finally {
      processingRef.current = false;
    }
  };

  const updateParty = (rowId: number, patch: Partial<ManifestParty>) => setParties((prev) => prev.map((party) => party.rowId === rowId ? { ...party, ...patch } : party));
  const removeParty = (rowId: number) => setParties((prev) => prev.filter((party) => party.rowId !== rowId));
  const addParty = () => setParties((prev) => [...prev, { rowId: nextRowId++, partyNumber: prev.length + 1, partyName: '', passengerCount: 1, bookingBoat: boat.name, destinationCheckIns: {}, noShow: null, passengerNames: [], transferredToCalypso: false }]);

  const totalPassengers = parties.reduce((sum, party) => sum + (tripContext.boatId === 'malolo' && party.transferredToCalypso ? 0 : Number(party.passengerCount) || 0), 0);
  const hasUnnamedParty = parties.some((party) => !party.partyName.trim());
  const dateMismatch = Boolean(charterDate && comparableDate(charterDate) && comparableDate(tripContext.tripDate) && comparableDate(charterDate) !== comparableDate(tripContext.tripDate));
  const canConfirm = parties.length > 0 && !hasUnnamedParty && !unreadable && phase === 'review' && !processingRef.current && (!dateMismatch || dateOverrideConfirmed);

  const saveCheckIn = async (readyParties: EditableParty[], readyUrl: string, readyName: string, readyText: string, fingerprint: string) => {
    setPhase('saving');
    setError('');
    try {
      const checkInKey = await createManifestCheckIn({
        boatId: tripContext.boatId,
        tripKey: tripContext.tripOption.tripKey,
        tripDate: tripContext.tripDate,
        captainsLogId: tripContext.captainsLogId,
        destinations: defaultCheckInStages(tripContext.boatId, tripContext.tripOption.tripKey),
        sourceFileUrl: readyUrl,
        sourceFileName: readyName,
        rawText: readyText,
        startedBy,
        reservationId: reservationRef.current ?? undefined,
        uploadFingerprint: fingerprint,
        parties: readyParties.map((party, index) => ({ partyNumber: party.partyNumber || index + 1, partyName: party.partyName.trim(), passengerCount: Math.max(1, Number(party.passengerCount) || 1), bookingBoat: party.bookingBoat, transferredToCalypso: party.transferredToCalypso })),
      });
      if (reservationRef.current) {
        await releaseManifestFilename(reservationRef.current);
        reservationRef.current = null;
      }
      onCreated(checkInKey);
    } catch (caught) {
      setPhase('review');
      setError(caught instanceof Error ? caught.message : 'The check-in could not be saved. Try again.');
    } finally {
      processingRef.current = false;
    }
  };

  const addAnother = () => {
    if (!sourceFileUrl || !parties.length || unreadable || dateMismatch && !dateOverrideConfirmed) return;
    handoffRef.current = true;
    onAddAnother({
      source: { fileUrl: sourceFileUrl, fileName: sourceFileName, bookingBoat: parties[0]?.bookingBoat || boat.name, rawText, charterDate, signature: sourceFingerprint },
      parties: parties.map((party) => ({ id: `${sourceFileUrl}:${party.rowId}`, partyName: party.partyName, passengerCount: Number(party.passengerCount) || 1, bookingBoat: party.bookingBoat, transferredToCalypso: party.transferredToCalypso })),
      reservationId: reservationRef.current ?? undefined,
      charterDate,
    });
  };

  const confirm = async () => {
    if (!canConfirm || processingRef.current) return;
    processingRef.current = true;
    await saveCheckIn(parties, sourceFileUrl, sourceFileName, rawText, sourceFingerprint);
  };

  return (
    <div className="flex-1 overflow-y-auto p-4">
      {duplicate ? <ManifestDuplicateFilenameDialog match={duplicate} onOpen={() => { const key = duplicate.checkInKey; setDuplicate(null); onOpenExisting(key); }} onCancel={() => setDuplicate(null)} /> : null}
      <div className="mb-4 rounded-xl border p-3" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
        <p className="text-sm font-black" style={{ color: INK }}>{boat.name} · {TRIP_LABELS[tripContext.tripOption.tripKey]}</p>
        <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>{formatDateDisplay(tripContext.tripDate)}</p>
        <p className="mt-1 text-[11px] font-bold" style={{ color: INK_SOFT }}>Check-in stages: {defaultCheckInStages(tripContext.boatId, tripContext.tripOption.tripKey).join(' → ')}</p>
      </div>

      {(phase === 'upload' || phase === 'reading') && (
        <div className="rounded-2xl border border-dashed p-6 text-center" style={{ borderColor: ACCENT }}>
          <input ref={fileInputRef} type="file" accept="application/pdf,image/*" onChange={(event) => void handleFile(event)} className="hidden" />
          <input ref={cameraInputRef} type="file" accept="image/*" capture="environment" onChange={(event) => void handleFile(event)} className="hidden" />
          {phase === 'upload' ? (
            <>
              <p className="text-sm font-bold" style={{ color: INK }}>Upload the FareHarbor manifest</p>
              <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Choose one PDF from Files, a scanner app, or a photo. Files up to {MAX_UPLOAD_LABEL} are supported.</p>
              <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
                <button onClick={chooseFile} className="min-h-12 rounded-xl px-6 text-sm font-black active:scale-95" style={{ background: ACCENT, color: '#FFFFFF' }}>Choose PDF or Photo</button>
                <button onClick={takePhoto} className="min-h-12 rounded-xl border px-6 text-sm font-black active:scale-95" style={{ borderColor: ACCENT, color: ACCENT }}>Take Photo</button>
              </div>
            </>
          ) : (
            <>
              <p className="text-sm font-bold" style={{ color: INK }}>{stage}…</p>
              <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Keep this screen open until the saved PDF and passenger review appear.</p>
              <div className="mx-auto mt-3 h-2 w-48 overflow-hidden rounded-full" style={{ background: '#E5E5E5' }}><div className="h-full rounded-full transition-all" style={{ width: `${progress}%`, background: ACCENT }} /></div>
            </>
          )}
        </div>
      )}

      {error ? <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3"><p role="alert" className="text-xs font-semibold text-red-700">{error}</p><button onClick={() => fileInputRef.current?.click()} className="mt-2 min-h-10 rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-black">Retry</button><button onClick={resetForNewFile} className="ml-2 mt-2 min-h-10 rounded-lg border border-red-300 bg-white px-3 text-xs font-bold text-black">Choose a different file</button></div> : null}

      {(phase === 'review' || phase === 'saving') && (
        <div className="mt-1">
          {unreadable ? <div className="mb-3 rounded-xl border border-amber-200 bg-amber-50 p-3"><p className="text-xs font-bold text-amber-800">Passenger extraction needs review</p><p className="mt-0.5 text-xs text-amber-700">{unreadable} The original PDF is saved. Retry extraction or choose a different file before starting check-in.</p><div className="mt-2 flex gap-2"><button onClick={() => void retryExtraction()} disabled={phase === 'saving'} className="min-h-10 rounded-lg bg-amber-800 px-3 text-xs font-bold text-white disabled:opacity-40">Retry Extraction</button><button onClick={resetForNewFile} disabled={phase === 'saving'} className="min-h-10 rounded-lg border border-amber-300 px-3 text-xs font-bold text-amber-800 disabled:opacity-40">Choose a different file</button></div></div> : null}
          {sourceFileUrl ? <div className="mb-3"><p className="mb-1 text-xs font-bold" style={{ color: INK_SOFT }}>Saved original manifest</p><ManifestFilePreview fileUrl={sourceFileUrl} fileName={sourceFileName} /></div> : null}
          {charterDate ? <p className="mb-3 rounded-xl border p-3 text-xs font-bold" style={{ borderColor: BORDER, color: INK_SOFT }}>Charter date read from PDF: {charterDate}</p> : null}
          {dateMismatch ? <label className="mb-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900"><input type="checkbox" checked={dateOverrideConfirmed} onChange={(event) => setDateOverrideConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4" />The PDF charter date does not match {tripContext.tripDate}. I confirm this is intentional and want to continue.</label> : null}
          <div className="mb-2 flex items-center justify-between"><p className="text-xs font-bold" style={{ color: INK_SOFT }}>Review parties before check-in starts</p><p className="text-xs font-black" style={{ color: INK }}>{parties.length} parties · {totalPassengers} passengers</p></div>
          <div className="space-y-2">{parties.map((party, index) => <div key={party.rowId} className="flex items-center gap-2 rounded-xl border bg-white p-2" style={{ borderColor: BORDER }}><input type="number" min={1} value={party.partyNumber || index + 1} onChange={(event) => updateParty(party.rowId, { partyNumber: Number(event.target.value) || index + 1 })} aria-label="Party number" className="min-h-10 w-14 rounded-lg border bg-white px-2 text-center text-sm font-bold" style={{ borderColor: BORDER, color: INK, colorScheme: 'light' }} /><input type="text" value={party.partyName} onChange={(event) => updateParty(party.rowId, { partyName: event.target.value })} placeholder="Party name" aria-label="Party name" className="min-h-10 min-w-0 flex-1 rounded-lg border bg-white px-2 text-sm" style={{ borderColor: BORDER, color: INK, colorScheme: 'light' }} /><input type="number" min={1} value={party.passengerCount} onChange={(event) => updateParty(party.rowId, { passengerCount: Math.max(1, Number(event.target.value) || 1) })} aria-label="Passenger count" className="min-h-10 w-14 rounded-lg border bg-white px-2 text-center text-sm font-bold" style={{ borderColor: BORDER, color: INK, colorScheme: 'light' }} /><button onClick={() => removeParty(party.rowId)} aria-label={`Remove ${party.partyName || 'party'}`} className="flex min-h-10 min-w-10 items-center justify-center rounded-lg text-red-500">✕</button></div>)}</div>
          <button onClick={addParty} className="mt-2 min-h-10 w-full rounded-xl border border-dashed text-xs font-bold" style={{ borderColor: ACCENT, color: ACCENT }}>+ Add party</button>
          {hasUnnamedParty ? <p className="mt-2 text-xs font-semibold text-red-600">Every party needs a name before check-in can start.</p> : null}
          <div className="mt-5 grid gap-2 sm:grid-cols-3"><button onClick={onCancel} disabled={phase === 'saving'} className="min-h-11 rounded-xl border text-sm font-bold disabled:opacity-40" style={{ borderColor: BORDER, color: INK }}>Cancel</button><button onClick={addAnother} disabled={phase === 'saving' || !sourceFileUrl || Boolean(unreadable) || (dateMismatch && !dateOverrideConfirmed)} className="min-h-11 rounded-xl border text-sm font-black disabled:opacity-40" style={{ borderColor: ACCENT, color: ACCENT }}>Add another manifest</button><button onClick={() => void confirm()} disabled={!canConfirm} className="min-h-11 rounded-xl text-sm font-black text-white disabled:opacity-40" style={{ background: ACCENT }}>{phase === 'saving' ? 'Saving shared manifest…' : 'Start Passenger Check-In'}</button></div>
        </div>
      )}
    </div>
  );
}
