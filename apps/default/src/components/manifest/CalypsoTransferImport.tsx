import { useEffect, useRef, useState } from 'react';
import {
  CALYPSO_MAX_PASSENGERS,
  addMaloloTransfersToCalypso,
  getCalypsoTransferAvailability,
  type CalypsoTransferAvailability,
  type LoadedManifestCheckIn,
} from '@/lib/manifestCheckins';

const EMPTY: CalypsoTransferAvailability = {
  sources: [],
  selectedSource: null,
  parties: [],
  skippedExistingBookings: 0,
  skippedMissingBookingIds: 0,
  currentPassengers: 0,
  transferPassengers: 0,
  projectedPassengers: 0,
  availableSpaces: CALYPSO_MAX_PASSENGERS,
};

export function CalypsoTransferImport({ checkInKey, onImported }: { checkInKey: string; onImported: (loaded: LoadedManifestCheckIn) => void }) {
  const [availability, setAvailability] = useState<CalypsoTransferAvailability>(EMPTY);
  const [selectedSourceKey, setSelectedSourceKey] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [loading, setLoading] = useState(true);
  const [adding, setAdding] = useState(false);
  const [error, setError] = useState('');
  const previousCheckInKey = useRef(checkInKey);
  const requestGeneration = useRef(0);

  useEffect(() => {
    let cancelled = false;
    const generation = ++requestGeneration.current;
    const switchedManifest = previousCheckInKey.current !== checkInKey;
    previousCheckInKey.current = checkInKey;
    if (switchedManifest) {
      setAvailability(EMPTY);
      setSelectedSourceKey('');
      setExpanded(false);
      setAdding(false);
      setError('');
    }
    setLoading(true);
    const refresh = async () => {
      try {
        const next = await getCalypsoTransferAvailability(checkInKey, selectedSourceKey);
        if (cancelled || generation !== requestGeneration.current) return;
        setAvailability(next);
        if (next.sources.length === 1 && next.selectedSource && selectedSourceKey !== next.selectedSource.checkInKey) setSelectedSourceKey(next.selectedSource.checkInKey);
        setError('');
      } catch (caught) {
        if (!cancelled && generation === requestGeneration.current) setError(caught instanceof Error ? caught.message : 'Could not check Malolo transfers.');
      } finally {
        if (!cancelled && generation === requestGeneration.current) setLoading(false);
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [checkInKey, selectedSourceKey]);

  const hasSources = availability.sources.length !== 0;
  const hasAmbiguousSources = availability.sources.length > 1;
  const hasParties = availability.parties.length !== 0;
  const overCapacity = availability.projectedPassengers > CALYPSO_MAX_PASSENGERS;
  const canAdd = hasParties && !overCapacity && !adding && Boolean(availability.selectedSource);

  const addTransfers = async () => {
    if (!availability.selectedSource || !canAdd) return;
    const generation = requestGeneration.current;
    const sourceKey = availability.selectedSource.checkInKey;
    setAdding(true);
    setError('');
    try {
      const loaded = await addMaloloTransfersToCalypso(checkInKey, sourceKey);
      if (generation !== requestGeneration.current) return;
      onImported(loaded);
      setExpanded(false);
      const refreshed = await getCalypsoTransferAvailability(checkInKey, sourceKey);
      if (generation === requestGeneration.current) setAvailability(refreshed);
    } catch (caught) {
      if (generation === requestGeneration.current) setError(caught instanceof Error ? caught.message : 'Could not add the transferred parties.');
    } finally {
      if (generation === requestGeneration.current) setAdding(false);
    }
  };

  if (loading || !hasSources) return null;

  return (
    <section className="mt-3 rounded-xl border-2 border-sky-800 bg-sky-50 p-3" aria-label="Malolo transfers">
      <p className="text-xs font-black text-sky-950">Malolo transfers</p>
      {hasAmbiguousSources ? (
        <label className="mt-2 block text-xs font-bold text-sky-950">
          Select the matching Malolo manifest
          <select value={selectedSourceKey} onChange={(event) => setSelectedSourceKey(event.target.value)} className="mt-1 min-h-11 w-full rounded-lg border border-sky-800 bg-white px-3 text-sm font-semibold text-slate-950">
            <option value="">Choose a Malolo manifest</option>
            {availability.sources.map((source) => <option key={source.checkInKey} value={source.checkInKey}>{source.label}</option>)}
          </select>
        </label>
      ) : null}
      {availability.selectedSource ? (
        <>
          <p className="mt-2 text-sm font-black text-sky-950">{availability.parties.length} {availability.parties.length === 1 ? 'party' : 'parties'} / {availability.transferPassengers} {availability.transferPassengers === 1 ? 'passenger' : 'passengers'} available to transfer from Malolo</p>
          <p className="mt-1 text-xs font-semibold text-sky-900">Current Calypso total: {availability.currentPassengers}. Available spaces: {availability.availableSpaces}.</p>
          {hasParties ? <button type="button" onClick={() => setExpanded((value) => !value)} className="mt-2 min-h-11 rounded-lg border-2 border-sky-900 bg-white px-3 text-xs font-black text-sky-950">{expanded ? 'Hide transferred parties' : 'View transferred parties'}</button> : null}
          {expanded ? <div className="mt-2 rounded-lg border border-sky-200 bg-white p-3"><div className="space-y-2">{availability.parties.map((party) => <div key={party.nodeId ?? party.fareHarborBookingNumber} className="flex items-center justify-between gap-3 border-b border-sky-100 pb-2 text-xs font-bold text-slate-950 last:border-0 last:pb-0"><span className="min-w-0 truncate">{party.partyName}</span><span className="shrink-0">{party.passengerCount} {party.passengerCount === 1 ? 'passenger' : 'passengers'}</span></div>)}</div></div> : null}
          {overCapacity ? <p role="alert" className="mt-3 rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-xs font-black text-red-800">Cannot add transfers: {availability.currentPassengers} current + {availability.transferPassengers} new = {availability.projectedPassengers} passengers. Calypso has {availability.availableSpaces} spaces available and a limit of {CALYPSO_MAX_PASSENGERS}.</p> : null}
          {availability.skippedExistingBookings !== 0 ? <p className="mt-2 text-xs font-semibold text-sky-900">{availability.skippedExistingBookings} booking{availability.skippedExistingBookings === 1 ? '' : 's'} already present in Calypso were skipped.</p> : null}
          {availability.skippedMissingBookingIds !== 0 ? <p className="mt-2 text-xs font-semibold text-amber-900">{availability.skippedMissingBookingIds} Malolo booking{availability.skippedMissingBookingIds === 1 ? '' : 's'} need an original booking ID before they can be safely transferred.</p> : null}
          <button type="button" onClick={() => void addTransfers()} disabled={!canAdd} className="mt-3 min-h-12 w-full rounded-xl bg-sky-900 px-4 text-sm font-black text-white disabled:cursor-not-allowed disabled:opacity-40">{adding ? 'Adding transferred parties…' : 'Add transferred parties'}</button>
        </>
      ) : <p className="mt-2 text-xs font-bold text-sky-900">Choose the Malolo manifest before reviewing available transfers.</p>}
      {error ? <p role="alert" className="mt-3 text-xs font-bold text-red-700">{error}</p> : null}
    </section>
  );
}
