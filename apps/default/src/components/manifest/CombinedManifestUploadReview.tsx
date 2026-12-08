import { useEffect, useRef, useState } from 'react';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { validateManifestFile, uploadRegularManifestFile, type ManifestUploadState } from '@/lib/manifestUpload';
import { ManifestReadError, readManifest } from '@/lib/manifestRead';
import { createManifestCheckIn, defaultCheckInStages, findManifestFilenameMatches, releaseManifestFilename, reserveManifestFilename, TRIP_LABELS, type ManifestFilenameMatch } from '@/lib/manifestCheckins';
import type { TripContext } from './ManifestTripPicker';
import { ManifestDuplicateFilenameDialog } from './ManifestDuplicateFilenameDialog';

const INK = '#111111';
const SOFT = '#4B5563';
const BORDER = '#E5E5E5';
const RED = '#B42318';

export interface CombinedInitialManifest {
  source: SourceFile;
  parties: ReviewParty[];
  reservationId?: string;
  charterDate?: string;
}

export interface SourceFile {
  fileUrl: string;
  fileName: string;
  bookingBoat: string;
  rawText: string;
  signature: string;
  charterDate: string;
  needsReadRetry?: boolean;
  retryAt?: number;
  retryAttempt?: number;
}

export interface ReviewParty {
  id: string;
  partyName: string;
  passengerCount: number;
  bookingBoat: string;
  transferredToCalypso?: boolean;
}

function keyFor(name: string, count: number, boat: string): string {
  return `${name.trim().toLowerCase()}|${count}|${boat.trim().toLowerCase()}`;
}

function comparableDate(value: string): string {
  const text = value.trim();
  const iso = text.match(/(20\d{2})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  const us = text.match(/(\d{1,2})[/-](\d{1,2})[/-](20\d{2})/);
  return us ? `${us[3]}-${us[1].padStart(2, '0')}-${us[2].padStart(2, '0')}` : '';
}

function retryDelayMs(attempt: number): number {
  const exponential = Math.min(500 * 2 ** (attempt - 1), 4000);
  return exponential + Math.random() * 300;
}

export function CombinedManifestUploadReview({
  tripContext,
  startedBy,
  onCreated,
  onOpenExisting,
  onCancel,
  initialManifest,
}: {
  tripContext: TripContext;
  startedBy: string;
  onCreated: (checkInKey: string) => void;
  onOpenExisting: (checkInKey: string) => void;
  onCancel: () => void;
  initialManifest?: CombinedInitialManifest;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [sources, setSources] = useState<SourceFile[]>(() => initialManifest ? [initialManifest.source] : []);
  const [parties, setParties] = useState<ReviewParty[]>(() => initialManifest?.parties ?? []);
  const [crewCount, setCrewCount] = useState(0);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [processingFailed, setProcessingFailed] = useState(false);
  const [duplicateNames, setDuplicateNames] = useState<string[]>([]);
  const [duplicateMatch, setDuplicateMatch] = useState<ManifestFilenameMatch | null>(null);
  const [dateOverrideConfirmed, setDateOverrideConfirmed] = useState(false);
  const reservationIdsRef = useRef<string[]>(initialManifest?.reservationId ? [initialManifest.reservationId] : []);
  const processingRef = useRef(false);
  const savingRef = useRef(false);
  const otherProcessingFailed = useRef(false);

  useEffect(() => () => {
    for (const reservationId of reservationIdsRef.current) void releaseManifestFilename(reservationId);
  }, []);

  const operatingBoat = BOATS.find((boat) => boat.id === tripContext.boatId);
  const passengerTotal = parties.reduce((sum, party) => sum + party.passengerCount, 0);
  const totalAboard = passengerTotal + crewCount;
  const requiresReview = tripContext.boatId === 'calypso' && passengerTotal >= 149;
  const hasUnnamed = parties.some((party) => !party.partyName.trim());
  const expectedDate = comparableDate(tripContext.tripDate);
  const extractedDates = sources.map((source) => comparableDate(source.charterDate)).filter(Boolean);
  const dateMismatch = extractedDates.some((date) => expectedDate && date !== expectedDate) || new Set(extractedDates).size > 1;
  const canConfirm = sources.length >= 2 && parties.length > 0 && !hasUnnamed && !processingFailed && !sources.some((source) => source.needsReadRetry) && !busy && (!dateMismatch || dateOverrideConfirmed);

  const addFiles = async (files: File[]) => {
    if (busy || processingRef.current) return;
    processingRef.current = true;
    const knownSignatures = new Set(sources.map((source) => source.signature));
    const batchNames = new Set<string>();
    const duplicateLabels: string[] = [];
    const candidateFiles = files.filter((file) => {
      const signature = `${file.name.trim().toLowerCase()}:${file.size}:${file.lastModified}`;
      const normalized = file.name.trim().toLocaleLowerCase();
      if (knownSignatures.has(signature) || batchNames.has(normalized)) {
        duplicateLabels.push(`${file.name} (duplicate in this batch)`);
        return false;
      }
      knownSignatures.add(signature);
      batchNames.add(normalized);
      return true;
    });
    let existingMatches: ManifestFilenameMatch[];
    try {
      existingMatches = await findManifestFilenameMatches(candidateFiles.map((file) => file.name));
    } catch {
      processingRef.current = false;
      setError('Could not check saved manifest names. Check your connection and retry.');
      return;
    }
    setDuplicateMatch(existingMatches[0] ?? null);
    const existingByName = new Map(existingMatches.map((match) => [match.fileName.trim().toLocaleLowerCase(), match]));
    const uniqueFiles = candidateFiles.filter((file) => {
      const match = existingByName.get(file.name.trim().toLocaleLowerCase());
      if (!match) return true;
      duplicateLabels.push(`${file.name} (already uploaded)`);
      return false;
    });
    setDuplicateNames(duplicateLabels);
    if (uniqueFiles.length === 0) {
      processingRef.current = false;
      setError('Every selected PDF is already attached to an existing manifest or this combined batch.');
      return;
    }
    setBusy(true);
    setError('');
    setProcessingFailed(false);
    otherProcessingFailed.current = false;
    const failures: string[] = [];
    const readySources = [...sources];
    const readyParties = [...parties];
    try {
      for (let index = 0; index < uniqueFiles.length; index += 1) {
        const file = uniqueFiles[index];
        let reservationId = '';
        let uploadedFile: Awaited<ReturnType<typeof uploadRegularManifestFile>> | null = null;
        try {
          setProgress(`Checking ${index + 1} of ${uniqueFiles.length}: ${file.name}`);
          await validateManifestFile(file);
          const signature = `${file.name.trim().toLowerCase()}:${file.size}:${file.lastModified}`;
          const reservation = await reserveManifestFilename(file.name, {
            boatId: tripContext.boatId,
            tripKey: tripContext.tripOption.tripKey,
            tripDate: tripContext.tripDate,
            startedBy,
            uploadFingerprint: signature,
          });
          reservationId = reservation.reservationId;
          reservationIdsRef.current.push(reservationId);
          setProgress(`Uploading ${index + 1} of ${uniqueFiles.length}: ${file.name}`);
          const uploaded = await uploadRegularManifestFile(file, () => undefined, (state: ManifestUploadState) => setProgress(`${state === 'receiving' ? 'Reading' : 'Uploading'} ${index + 1} of ${uniqueFiles.length}: ${file.name}`));
          uploadedFile = uploaded;
          const result = await readManifest({ fileUrl: uploaded.fileUrl, fileName: uploaded.fileName });
          if (result.unreadable || result.parties.length === 0) throw new Error(result.unreadable || 'No booking parties could be read.');
          const bookingBoat = result.vesselOnManifest || 'Booking boat not identified';
          const source = { fileUrl: uploaded.fileUrl, fileName: uploaded.fileName, bookingBoat, rawText: result.rawText, charterDate: result.charterDate, signature: `${file.name.trim().toLowerCase()}:${file.size}:${file.lastModified}` };
          readySources.push(source);
          setSources([...readySources]);
          const freshParties: ReviewParty[] = [];
          const sourceKeys = new Set<string>();
          result.parties.forEach((party, partyIndex) => {
            const key = keyFor(party.partyName, party.passengerCount, bookingBoat);
            if (sourceKeys.has(key)) return;
            sourceKeys.add(key);
            freshParties.push({ id: `${uploaded.fileUrl}:${partyIndex}`, partyName: party.partyName, passengerCount: party.passengerCount, bookingBoat, transferredToCalypso: party.transferredToCalypso });
          });
          if (freshParties.length > 0) { readyParties.push(...freshParties); setParties([...readyParties]); }
        } catch (caught) {
          if (!uploadedFile) otherProcessingFailed.current = true;
          if (uploadedFile) {
            const retryAttempt = 1;
            const retryAfterMs = caught instanceof ManifestReadError ? caught.retryAfterMs : null;
            const source: SourceFile = {
              fileUrl: uploadedFile.fileUrl,
              fileName: uploadedFile.fileName,
              bookingBoat: 'Booking boat not identified',
              rawText: '',
              signature: `${file.name.trim().toLowerCase()}:${file.size}:${file.lastModified}`,
              charterDate: '',
              needsReadRetry: true,
              retryAttempt,
              retryAt: Date.now() + (retryAfterMs ?? retryDelayMs(retryAttempt)),
            };
            readySources.push(source);
            setSources([...readySources]);
          } else if (reservationId) {
            await releaseManifestFilename(reservationId);
            reservationIdsRef.current = reservationIdsRef.current.filter((id) => id !== reservationId);
          }
          failures.push(`${file.name}: ${caught instanceof Error ? caught.message : 'could not be saved'}`);
        }
      }
      if (failures.length > 0) { setProcessingFailed(true); setError(`${failures.join(' ')} Check-in has not started. Retry the failed PDF.`); }
      else if (readyParties.length === 0) { setProcessingFailed(true); setError('No booking parties were found. Check the source PDFs and retry.'); }
      else if (readySources.length >= 2 && readyParties.length > 0 && readyParties.every((party) => party.partyName.trim())) {
        const readyDates = readySources.map((source) => comparableDate(source.charterDate)).filter(Boolean);
        const readyDateMismatch = readyDates.some((date) => expectedDate && date !== expectedDate) || new Set(readyDates).size > 1;
        if (!readyDateMismatch || dateOverrideConfirmed) await saveCombined(readySources, readyParties);
        else setError('The PDFs have different charter dates. Confirm the date override below before saving the combined manifest.');
      }
    } finally {
      setBusy(false);
      setProgress('');
      processingRef.current = false;
    }
  };

  const retryReadSource = async (source: SourceFile) => {
    if (busy || processingRef.current) return;
    processingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const waitMs = Math.max(0, (source.retryAt ?? 0) - Date.now());
      if (waitMs > 0) {
        setProgress(`Waiting ${Math.ceil(waitMs / 1000)}s before retrying ${source.fileName}`);
        await new Promise((resolve) => window.setTimeout(resolve, waitMs));
      }
      const result = await readManifest({ fileUrl: source.fileUrl, fileName: source.fileName });
      if (result.unreadable || result.parties.length === 0) throw new Error(result.unreadable || 'No booking parties could be read.');
      const bookingBoat = result.vesselOnManifest || source.bookingBoat;
      setSources((current) => current.map((entry) => entry.fileUrl === source.fileUrl ? { ...entry, bookingBoat, rawText: result.rawText, charterDate: result.charterDate, needsReadRetry: false, retryAt: undefined, retryAttempt: undefined } : entry));
      const freshParties = result.parties.map((party, index) => ({ id: `${source.fileUrl}:${index}`, partyName: party.partyName, passengerCount: party.passengerCount, bookingBoat, transferredToCalypso: party.transferredToCalypso }));
      setParties((current) => [...current.filter((party) => !party.id.startsWith(`${source.fileUrl}:`)), ...freshParties]);
      setProcessingFailed(otherProcessingFailed.current);
      setError('Manifest read complete. Review the parties before saving.');
    } catch (caught) {
      setProcessingFailed(true);
      const retryAttempt = (source.retryAttempt ?? 0) + 1;
      const retryAfterMs = caught instanceof ManifestReadError ? caught.retryAfterMs : null;
      const retryAt = Date.now() + (retryAfterMs ?? retryDelayMs(retryAttempt));
      setSources((current) => current.map((entry) => entry.fileUrl === source.fileUrl ? { ...entry, needsReadRetry: true, retryAttempt, retryAt } : entry));
      setError(caught instanceof Error ? caught.message : 'The saved PDF could not be read. You can retry.');
    } finally {
      processingRef.current = false;
      setBusy(false);
    }
  };

  const updateParty = (id: string, patch: Partial<ReviewParty>) => setParties((current) => current.map((party) => party.id === id ? { ...party, ...patch } : party));
  const removeParty = (id: string) => setParties((current) => current.filter((party) => party.id !== id));
  const addParty = () => setParties((current) => [...current, { id: crypto.randomUUID(), partyName: '', passengerCount: 1, bookingBoat: 'Manual addition' }]);

  const saveCombined = async (readySources: SourceFile[], readyParties: ReviewParty[]) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setBusy(true);
    setError('');
    try {
      const checkInKey = await createManifestCheckIn({
        boatId: tripContext.boatId,
        tripKey: tripContext.tripOption.tripKey,
        tripDate: tripContext.tripDate,
        captainsLogId: tripContext.captainsLogId,
        destinations: defaultCheckInStages(tripContext.boatId, tripContext.tripOption.tripKey),
        crewCount,
        sourceFiles: readySources.map(({ fileUrl, fileName, bookingBoat }) => ({ fileUrl, fileName, bookingBoat })),
        sourceFileUrl: readySources[0].fileUrl,
        sourceFileName: `${readySources.length} FareHarbor PDFs`,
        rawText: readySources.map((source) => source.rawText).join('\n\n'),
        startedBy,
        uploadFingerprint: `combined:${JSON.stringify(readySources.map((source) => source.signature).sort())}`,
        parties: readyParties.map((party, index) => ({ partyNumber: index + 1, partyName: party.partyName.trim(), passengerCount: Math.max(1, party.passengerCount), bookingBoat: party.bookingBoat, transferredToCalypso: party.transferredToCalypso })),
      });
      for (const reservationId of reservationIdsRef.current) await releaseManifestFilename(reservationId);
      reservationIdsRef.current = [];
      onCreated(checkInKey);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The combined manifest could not be saved. Try again.');
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  };

  const confirm = async () => {
    if (!canConfirm) return;
    await saveCombined(sources, parties);
  };

  return <div className="flex-1 overflow-y-auto p-4">
    {duplicateMatch ? <ManifestDuplicateFilenameDialog match={duplicateMatch} onOpen={() => { const key = duplicateMatch.checkInKey; setDuplicateMatch(null); onOpenExisting(key); }} onCancel={() => setDuplicateMatch(null)} /> : null}
    <section className="rounded-xl border p-3" style={{ borderColor: BORDER }}>
      <p className="text-sm font-black" style={{ color: INK }}>Operating boat: {operatingBoat?.name ?? tripContext.boatId}</p>
      <p className="mt-1 text-xs" style={{ color: SOFT }}>{formatDateDisplay(tripContext.tripDate)} · {TRIP_LABELS[tripContext.tripOption.tripKey]}</p>
      <p className="mt-1 text-[11px] font-bold" style={{ color: SOFT }}>Check-in stages use this operating boat’s Captain’s Log only. Stops remain pending until that log is selected.</p>
    </section>

    <input ref={inputRef} className="hidden" type="file" accept="application/pdf,image/*" multiple onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ''; void addFiles(files); }} />
    <button type="button" onClick={() => inputRef.current?.click()} disabled={busy} className="mt-4 min-h-12 w-full rounded-xl text-sm font-black text-white disabled:opacity-50" style={{ background: INK }}>
      {busy ? progress || 'Working…' : sources.length === 0 ? 'Choose 2 or more FareHarbor PDFs' : 'Add another FareHarbor PDF'}
    </button>
    {error ? <p className="mt-3 rounded-xl border p-3 text-xs font-bold" style={{ color: RED, borderColor: '#FECACA', background: '#FEF2F2' }}>{error}</p> : null}

    {sources.length > 0 ? <section className="mt-4"><p className="text-xs font-bold" style={{ color: SOFT }}>Saved source PDFs ({sources.length})</p><div className="mt-2 space-y-2">{sources.map((source) => <div key={source.fileUrl} className="rounded-xl border p-3" style={{ borderColor: BORDER }}><p className="truncate text-sm font-bold" style={{ color: INK }}>{source.fileName}</p><p className="mt-0.5 text-xs" style={{ color: SOFT }}>Booking boat: {source.bookingBoat}{source.charterDate ? ` · Charter date: ${source.charterDate}` : ''}</p>{source.needsReadRetry ? <button type="button" onClick={() => void retryReadSource(source)} disabled={busy} className="mt-2 min-h-11 rounded-lg border px-3 text-xs font-black disabled:opacity-50" style={{ borderColor: BORDER, color: INK }}>{busy ? 'Retrying read…' : 'Retry reading saved PDF'}</button> : null}</div>)}</div></section> : null}
    {dateMismatch ? <label className="mt-3 flex items-start gap-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-xs font-bold text-amber-900"><input type="checkbox" checked={dateOverrideConfirmed} onChange={(event) => setDateOverrideConfirmed(event.target.checked)} className="mt-0.5 h-4 w-4" />The PDF charter dates do not all match {tripContext.tripDate}. I confirm this is intentional and want to continue.</label> : null}

    {sources.length > 0 ? <section className="mt-5"><div className="flex items-end justify-between gap-3"><div><p className="text-sm font-black" style={{ color: INK }}>Review combined parties</p><p className="text-xs" style={{ color: SOFT }}>Every confirmed party checks in under {operatingBoat?.name ?? tripContext.boatId}.</p></div><p className="shrink-0 text-xs font-black" style={{ color: INK }}>{parties.length} parties · {passengerTotal} passengers</p></div>
      <div className="mt-3 space-y-2">{parties.map((party, index) => <div key={party.id} className="rounded-xl border bg-white p-2" style={{ borderColor: BORDER }}><div className="flex items-center gap-2"><span className="flex h-10 w-8 items-center justify-center text-sm font-black" style={{ color: SOFT }}>{index + 1}</span><input type="text" value={party.partyName} onChange={(event) => updateParty(party.id, { partyName: event.target.value })} aria-label="Party name" placeholder="Passenger name" autoComplete="off" spellCheck={false} className="manifest-name-input min-h-11 min-w-0 flex-1 rounded-lg border-2 px-2 text-sm font-bold" style={{ borderColor: '#6B6B6B', color: '#000000', backgroundColor: '#FFFDF9', colorScheme: 'light', caretColor: '#000000' }} /><input type="number" min={1} value={party.passengerCount} onChange={(event) => updateParty(party.id, { passengerCount: Math.max(1, Number(event.target.value) || 1) })} aria-label="Passenger count" className="manifest-field min-h-10 w-14 rounded-lg border px-2 text-center text-sm font-bold" style={{ borderColor: '#6B6B6B', color: '#000000', backgroundColor: '#FFFDF9', colorScheme: 'light' }} /><button type="button" aria-label="Remove party" onClick={() => removeParty(party.id)} className="min-h-10 min-w-10 rounded-lg" style={{ color: RED }}>×</button></div><select value={party.bookingBoat} onChange={(event) => updateParty(party.id, { bookingBoat: event.target.value })} aria-label="Original booking boat" className="manifest-field mt-2 min-h-11 w-full rounded-lg border px-2 text-xs" style={{ borderColor: '#6B6B6B', color: '#000000', backgroundColor: '#FFFDF9', colorScheme: 'light' }}><option>Booking boat not identified</option><option>Calypso</option><option>Malolo</option><option>Quicksilver</option><option>Manual addition</option></select></div>)}</div>
      <button type="button" onClick={addParty} className="mt-2 min-h-10 w-full rounded-xl border border-dashed text-xs font-bold" style={{ borderColor: INK, color: INK }}>+ Add party</button>
      <div className="mt-4 grid grid-cols-2 gap-2"><label className="rounded-xl border p-3 text-xs font-bold" style={{ borderColor: BORDER, color: SOFT }}>Crew count<input type="number" min={0} value={crewCount} onChange={(event) => setCrewCount(Math.max(0, Number(event.target.value) || 0))} className="manifest-field mt-1 min-h-11 w-full rounded-lg border px-2 text-sm" style={{ borderColor: '#6B6B6B', color: '#000000', backgroundColor: '#FFFDF9', colorScheme: 'light' }} /></label><div className="rounded-xl border p-3" style={{ borderColor: BORDER }}><p className="text-xs font-bold" style={{ color: SOFT }}>Total persons aboard</p><p className="mt-2 text-2xl font-black" style={{ color: INK }}>{totalAboard}</p><p className="text-[11px]" style={{ color: SOFT }}>{passengerTotal} passengers + {crewCount} crew</p></div></div>
      {requiresReview ? <p className="mt-3 rounded-xl border p-3 text-xs font-bold" style={{ color: RED, borderColor: '#FECACA', background: '#FEF2F2' }}>Manager review required: Calypso combined passenger total is {passengerTotal}. This 149-passenger workflow flag does not replace the vessel’s approved capacity check.</p> : null}
      {hasUnnamed ? <p className="mt-2 text-xs font-bold" style={{ color: RED }}>Every party needs a name before the manifest can be confirmed.</p> : null}
      <div className="mt-5 flex gap-2"><button type="button" onClick={onCancel} disabled={busy} className="min-h-11 flex-1 rounded-xl border text-sm font-bold" style={{ borderColor: BORDER, color: INK }}>Cancel</button><button type="button" onClick={() => void confirm()} disabled={!canConfirm} className="min-h-11 flex-1 rounded-xl text-sm font-black text-white disabled:opacity-40" style={{ background: INK }}>{busy ? 'Saving…' : 'Confirm combined manifest'}</button></div>
    </section> : null}
  </div>;
}
