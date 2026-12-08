import { useEffect, useRef, useState } from 'react';
import { downloadManifestArchive, finalizeManifestArchive, type SavedManifestArchive } from '@/lib/manifestArchive';
import { ManifestRosterReview } from './ManifestRosterReview';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { isManifestPartyOnBoard, isTransferredToCalypsoParty, loadManifestCheckIn, TRIP_LABELS, type LoadedManifestCheckIn, type ManifestCheckIn, type ManifestParty } from '@/lib/manifestCheckins';
import { setTabClosed, tabFromRows } from '@/lib/manifestTabs';
import { PartyTabControl, usePartyTabRows } from './PartyTab';

const INK = '#111111';
const SOFT = '#4B5563';
const YELLOW = '#92400E';
const GREEN = '#166534';

export function CaptainsTabsScreen({ checkIn, parties, onBack, onFinishTrip }: {
  checkIn: ManifestCheckIn;
  parties: ManifestParty[];
  onBack: () => void;
  onFinishTrip?: (onProgress: (progress: number, status: string) => void) => Promise<void>;
}) {
  const { rows, error: tabError, refresh: refreshTabs } = usePartyTabRows(checkIn.checkInKey);
  const [showOpenList, setShowOpenList] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [latest, setLatest] = useState<LoadedManifestCheckIn | null>(null);
  const [activeSessionKey, setActiveSessionKey] = useState(checkIn.checkInKey);
  const [rosterError, setRosterError] = useState('');
  const [retryNonce, setRetryNonce] = useState(0);
  const [finishingTrip, setFinishingTrip] = useState(false);
  const [finishError, setFinishError] = useState('');
  const finishBusy = useRef(false);
  const [savedArchive, setSavedArchive] = useState<SavedManifestArchive | null>(null);
  const [showReview, setShowReview] = useState(false);
  const [finishProgress, setFinishProgress] = useState({ value: 0, status: '' });
  const [closingPartyId, setClosingPartyId] = useState<string | null>(null);
  const [tabActionError, setTabActionError] = useState('');
  const sessionLoading = latest === null || activeSessionKey !== checkIn.checkInKey;

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    const reload = async () => {
      if (inFlight || cancelled) return;
      inFlight = true;
      try {
        const result = await loadManifestCheckIn(checkIn.checkInKey);
        if (!result) throw new Error('This manifest is no longer available.');
        if (!cancelled) {
          setLatest(result);
          setRosterError('');
        }
      } catch (err) {
        if (!cancelled) setRosterError(err instanceof Error ? err.message : 'Could not load this manifest.');
      } finally {
        inFlight = false;
      }
    };
    const switchedSession = activeSessionKey !== checkIn.checkInKey;
    if (switchedSession) {
      setLatest(null);
      setActiveSessionKey(checkIn.checkInKey);
      setSelectedPartyId(null);
      setShowOpenList(false);
    }
    setRosterError('');
    void reload();
    const interval = window.setInterval(() => {
      if (document.visibilityState === 'visible') void reload();
    }, 5000);
    const onVisible = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [activeSessionKey, checkIn.checkInKey, retryNonce]);

  const trip = latest?.checkIn ?? checkIn;
  const eligibleParties = (latest?.parties ?? parties).filter((party) => {
    if (trip.boatId === 'malolo' && isTransferredToCalypsoParty(party)) return false;
    if (trip.hasFinalReport || isManifestPartyOnBoard(trip, party)) return true;
    const tab = rows && party.nodeId ? tabFromRows(rows, party.nodeId, trip.checkInKey) : null;
    return Boolean(tab && (tab.opened || tab.closed || tab.items.length));
  });
  const selectedParty = eligibleParties.find((party) => party.nodeId === selectedPartyId);
  const openParties = rows ? eligibleParties.filter((party) => {
    if (!party.nodeId) return false;
    const tab = tabFromRows(rows, party.nodeId, trip.checkInKey);
    return tab.opened && !tab.closed;
  }) : [];
  const boat = BOATS.find((entry) => entry.id === trip.boatId);
  const hasEligibleParties = eligibleParties.length > 0;
  const hasOpenParties = openParties.length > 0;
  const canFinishTrip = Boolean(onFinishTrip) && !finishingTrip;

  const closeUnusedTab = async (party: ManifestParty) => {
    if (!party.nodeId || !rows || closingPartyId) return;
    const snapshot = tabFromRows(rows, party.nodeId, trip.checkInKey);
    if (snapshot.opened || snapshot.closed) return;
    setClosingPartyId(party.nodeId);
    setTabActionError('');
    setFinishError('');
    try {
      await setTabClosed(trip, party, true, []);
      await refreshTabs();
    } catch (err) {
      setTabActionError(err instanceof Error ? err.message : 'Could not close this unused tab. Refresh and try again.');
    } finally {
      setClosingPartyId(null);
    }
  };

  const finishTrip = async () => {
    if (!onFinishTrip || finishBusy.current) return;
    finishBusy.current = true;
    setFinishingTrip(true);
    setFinishError('');
    setShowReview(false);
    try {
      const archive = savedArchive ?? await finalizeManifestArchive(trip.checkInKey, trip.startedBy, true, (value, status) => setFinishProgress({ value, status }));
      setSavedArchive(archive);
      setFinishProgress({ value: 88, status: 'Report saved. Initiating HTML download, browser download progress is not measurable.' });
      downloadManifestArchive(archive);
      setFinishProgress({ value: 100, status: 'Report saved; HTML download initiated' });
      await onFinishTrip(() => undefined);
    } catch (err) {
      setFinishError(err instanceof Error ? err.message : 'Could not save this Manifest. Your screen remains open; retry when ready.');
    } finally {
      finishBusy.current = false;
      setFinishingTrip(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[11100] flex flex-col bg-white" role="dialog" aria-modal="true" aria-label="Captain's Tabs">
      <header className="shrink-0 border-b border-stone-200 bg-white px-4 py-3">
        <div className="mx-auto flex max-w-4xl items-center gap-3">
          <button type="button" onClick={onBack} disabled={finishingTrip} className="min-h-12 min-w-12 rounded-xl border-2 border-black bg-white px-3 text-base font-black focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 disabled:opacity-50" style={{ color: INK }}>← Back</button>
          <div className="min-w-0">
            <h2 className="text-2xl font-black leading-tight" style={{ color: INK }}>Captain's Tabs</h2>
            <p className="truncate text-sm font-semibold" style={{ color: SOFT }}>{boat?.name ?? trip.boatId} · {TRIP_LABELS[trip.tripKey]} · {formatDateDisplay(trip.tripDate)}</p>
          </div>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4" style={{ background: '#FBF7EF' }}>
        <div className="mx-auto max-w-4xl space-y-5">
          {rosterError && <div role="alert" className="rounded-xl border-2 border-red-600 bg-white p-4 text-sm font-bold text-red-700"><p>{rosterError} {sessionLoading ? 'Retry to load the saved parties.' : 'Showing the last saved party list.'}</p><button type="button" onClick={() => setRetryNonce((value) => value + 1)} className="mt-2 min-h-11 rounded-lg border border-black bg-white px-3 text-sm font-black text-black">Retry</button></div>}
          {tabError && <div role="alert" className="rounded-xl border-2 border-red-600 bg-white p-4 text-sm font-bold text-red-700"><p>{tabError}</p><button type="button" onClick={() => void refreshTabs()} className="mt-2 min-h-11 rounded-lg border border-black bg-white px-3 text-sm font-black text-black">Retry tabs</button></div>}
          {onFinishTrip && <section className="rounded-2xl border-2 border-black bg-white p-4">
            <h3 className="text-xl font-black" style={{ color: INK }}>Finish this Manifest</h3>
            <p className="mt-1 text-sm font-semibold" style={{ color: SOFT }}>This saves the complete check-in and guest-tab record, creates the final report in the Manifest Library, and downloads its HTML copy. Open tabs are preserved as recorded and are never marked paid by this action.</p>
            <button type="button" onClick={() => void finishTrip()} disabled={!canFinishTrip} className="manifest-finish-button manifest-finish-save-button mt-5 min-h-[68px] w-full rounded-xl border-4 px-5 py-3 text-xl font-black leading-tight transition-transform active:scale-[0.99] disabled:opacity-55" style={{ borderColor: '#000000', background: '#CCFF00', color: '#000000', boxShadow: '0 3px 0 #000000' }}>{finishingTrip ? 'Saving…' : 'FINISH AND SAVE'}</button>
            {(finishingTrip || finishError || savedArchive) && <div className="mt-4 text-black" role="status" aria-live="polite"><div className="flex items-center justify-between gap-3 text-sm font-black"><span>{finishProgress.status}</span><span className="tabular-nums">{finishProgress.value}%</span></div><div className="mt-2 h-4 overflow-hidden rounded-full border-2 border-black bg-stone-100" role="progressbar" aria-label="Completed final save steps" aria-valuenow={finishProgress.value} aria-valuemin={0} aria-valuemax={100}><div className="h-full bg-lime-400 transition-[width] duration-200" style={{ width: `${finishProgress.value}%` }} /></div></div>}
            <p className="mt-3 text-xs font-semibold text-stone-600">Progress counts completed save steps, not browser download bytes.</p>
            {savedArchive && <p role="status" className="mt-3 font-black text-green-800">Report saved in the Manifest Library.</p>}
            {finishError && <div role="alert" className="mt-4 rounded-xl border-2 border-red-700 bg-red-50 p-3 text-sm font-bold text-red-700"><p>{finishError}</p><button type="button" onClick={() => void finishTrip()} disabled={finishingTrip} className="mt-3 min-h-11 rounded-lg border-2 border-black bg-white px-4 font-black text-black">{savedArchive ? 'Download Again' : 'Retry Finish and Save'}</button></div>}
            <button type="button" onClick={() => setShowReview((value) => !value)} disabled={finishingTrip} className="mt-3 min-h-11 rounded-lg border-2 border-black bg-white px-4 font-black text-black">Review complete roster</button>
          </section>}
          {showReview && <ManifestRosterReview loaded={latest ?? { checkIn: trip, parties }} problem={null} onReload={(next) => { setLatest(next); setRetryNonce((value) => value + 1); }} onClose={() => setShowReview(false)} />}
          <fieldset disabled={finishingTrip} className="min-w-0 space-y-5 border-0 p-0">
          <button type="button" onClick={() => setShowOpenList((value) => !value)} aria-expanded={showOpenList} className="flex min-h-28 w-full items-center justify-between gap-4 rounded-2xl border-2 p-5 text-left shadow-sm active:scale-[0.99] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-black" style={{ borderColor: '#B45309', background: '#FFFBEB', color: INK }}>
            <span className="min-w-0"><span className="block text-xl font-black">Open Tabs</span><span className="mt-1 block text-sm font-semibold" style={{ color: YELLOW }}>{showOpenList ? 'Hide party list' : 'Tap to see parties with open tabs'}</span></span>
            <span className="shrink-0 text-5xl font-black tabular-nums" style={{ color: YELLOW }}>{rows && !sessionLoading ? openParties.length : '…'}</span>
          </button>
          {showOpenList && <section aria-label="Parties with open tabs" className="space-y-2 rounded-2xl border-2 bg-white p-4" style={{ borderColor: '#D6C49A' }}>
            <h3 className="text-lg font-black" style={{ color: INK }}>Parties with open tabs</h3>
            {sessionLoading || !rows ? <div className="h-16 animate-pulse rounded-xl bg-stone-100" /> : !hasOpenParties ? <p className="py-3 text-sm font-semibold" style={{ color: SOFT }}>No open tabs for onboard parties on this manifest.</p> : openParties.map((party) => <button key={party.nodeId} type="button" onClick={() => setSelectedPartyId(party.nodeId)} className="flex min-h-16 w-full items-center justify-between gap-3 rounded-xl border-2 bg-amber-50 px-4 text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-black" style={{ borderColor: '#D97706', color: INK }}><span className="min-w-0 truncate text-base font-bold">{party.partyName} · {party.passengerCount} onboard</span><span className="shrink-0 text-base font-black tabular-nums">Party {party.partyNumber} →</span></button>)}
          </section>}
          <section aria-label="Party tabs">
            <h3 className="mb-3 text-lg font-black" style={{ color: INK }}>Tap a party number to view its tab</h3>
            {tabActionError && <p role="alert" className="mb-3 rounded-xl border-2 border-red-600 bg-white p-3 text-sm font-bold text-red-700">{tabActionError}</p>}
            {sessionLoading || !rows ? <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{[0, 1, 2, 3].map((index) => <div key={index} className="h-32 animate-pulse rounded-2xl bg-stone-200" />)}</div> : !hasEligibleParties ? <p className="rounded-xl border bg-white p-5 text-sm font-semibold" style={{ color: SOFT }}>No onboard parties are available on this manifest yet.</p> : <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">{eligibleParties.map((party) => {
              const snapshot = party.nodeId ? tabFromRows(rows, party.nodeId, trip.checkInKey) : null;
              const status = snapshot?.closed ? 'closed' : snapshot?.opened ? 'open' : 'none';
              const color = status === 'closed' ? GREEN : status === 'open' ? YELLOW : INK;
              const background = status === 'closed' ? '#F0FDF4' : status === 'open' ? '#FFFBEB' : '#FFFFFF';
              const border = status === 'closed' ? '#16A34A' : status === 'open' ? '#D97706' : '#A8A29E';
              const noPurchases = Boolean(snapshot?.closed && !snapshot.paid && snapshot.items.length === 0);
              const label = noPurchases ? 'CLOSED — NO PURCHASES' : status === 'closed' ? snapshot?.paid ? 'CLOSED · PAID' : 'CLOSED' : status === 'open' ? 'OPEN TAB' : 'NO TAB';
              const unused = Boolean(snapshot && !snapshot.opened && !snapshot.closed);
              return <div key={party.nodeId ?? party.partyNumber} className="manifest-party-status-tile flex min-h-32 min-w-0 flex-col items-center justify-center rounded-2xl border-2 px-2 py-3 text-center" style={{ borderColor: border, background }}>
                <button type="button" disabled={!party.nodeId} onClick={() => setSelectedPartyId(party.nodeId)} aria-label={`Party ${party.partyNumber}, ${party.partyName}, ${party.passengerCount} onboard, ${label}`} className="flex min-h-20 w-full min-w-0 flex-col items-center justify-center rounded-xl px-1 transition-transform active:scale-95 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-black disabled:opacity-50"><span className="text-4xl font-black tabular-nums" style={{ color }}>{party.partyNumber > 0 ? party.partyNumber : 'Group'}</span><span className="mt-1 w-full truncate text-sm font-bold" style={{ color: INK }}>{party.partyName}</span><span className="mt-1 text-xs font-bold" style={{ color: INK }}>{party.passengerCount} onboard</span><span className="mt-1 text-xs font-black tracking-wide" style={{ color }}>{label}</span></button>
                {unused && <button type="button" onClick={() => void closeUnusedTab(party)} disabled={closingPartyId === party.nodeId || Boolean(tabError)} className="mt-1 min-h-11 w-full rounded-lg border-2 bg-white px-2 text-xs font-black text-black disabled:opacity-40" style={{ borderColor: INK }}>{closingPartyId === party.nodeId ? 'Closing…' : 'Close Tab'}</button>}
              </div>;
            })}</div>}
          </section>
          </fieldset>
        </div>
      </main>
      {selectedParty && <PartyTabControl key={selectedParty.nodeId} checkIn={trip} party={selectedParty} rows={rows} syncError={tabError} refresh={refreshTabs} openOnMount hideTrigger onDismiss={() => setSelectedPartyId(null)} />}
    </div>
  );
}
