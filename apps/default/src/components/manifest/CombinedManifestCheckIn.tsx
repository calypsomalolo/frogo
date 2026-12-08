import { useEffect, useMemo, useRef, useState } from 'react';
import { ManifestPartySearch, manifestPartyKey } from './ManifestPartySearch';
import { ManifestPartyCorrection } from './ManifestPartyCorrection';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { NoShowControl } from './NoShowControl';
import { PartyTabControl, usePartyTabRows } from './PartyTab';
import { CaptainsTabsScreen } from './CaptainsTabsScreen';
import { groupTabItems, tabFromRows } from '@/lib/manifestTabs';

import {
  createCombinedManifestSession,
  DEFAULT_CHECKIN_STAGES,
  formatHawaiiTime,
  loadCombinedManifestSources,
  markDestinationComplete,
  updatePartyDestinationCheckIn,
  recordPartyNoShow,
  undoPartyNoShow,
  updatePartyName,
  type CombinedManifestSession,
  type LoadedManifestCheckIn,
  type ManifestCheckIn,
  type ManifestParty,
  type NoShowContactOutcome,
  type TripKey,
  TRIP_LABELS,
} from '@/lib/manifestCheckins';

const INK = '#22201D';
const INK_SOFT = '#5F594F';
const PAPER = '#FBF7EF';
const SURFACE = '#FFFDF9';
const HAIRLINE = 'rgba(34,32,29,0.12)';
const GOLD = '#B58A3C';
const GREEN = '#16A34A';
const RED = '#DC2626';

interface CombinedParty {
  manifest: LoadedManifestCheckIn;
  party: ManifestParty;
  boatName: string;
}

function groupKey(checkIn: ManifestCheckIn): string {
  return `${checkIn.tripDate}|${checkIn.tripKey}`;
}

function stageLabel(index: number): string {
  return index === 0 ? 'Boarding' : `Snorkel Stop ${index}`;
}

function stageFor(checkIn: ManifestCheckIn, index: number): string {
  return checkIn.destinations[index] || DEFAULT_CHECKIN_STAGES[index] || stageLabel(index);
}

function isCheckedIn(party: ManifestParty, stage: string): boolean {
  const record = party.destinationCheckIns[stage];
  return Boolean(record && party.passengerCount > 0 && record.returned >= party.passengerCount);
}

function boatNameFor(boatId: string): string {
  return BOATS.find((boat) => boat.id === boatId)?.name ?? boatId.toUpperCase();
}

export function CombineManifestDialog({
  checkIns,
  onClose,
  onCreated,
}: {
  checkIns: ManifestCheckIn[];
  onClose: () => void;
  onCreated: (session: CombinedManifestSession) => void;
}) {
  const groups = useMemo(() => {
    const map = new Map<string, { tripDate: string; tripKey: TripKey; manifests: ManifestCheckIn[] }>();
    for (const checkIn of checkIns) {
      const key = groupKey(checkIn);
      const entry = map.get(key);
      if (entry) entry.manifests.push(checkIn);
      else map.set(key, { tripDate: checkIn.tripDate, tripKey: checkIn.tripKey, manifests: [checkIn] });
    }
    return Array.from(map.values())
      .filter((entry) => entry.manifests.length >= 2)
      .sort((a, b) => b.tripDate.localeCompare(a.tripDate));
  }, [checkIns]);
  const [selectedGroupKey, setSelectedGroupKey] = useState('');
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [crewName, setCrewName] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!selectedGroupKey && groups[0]) setSelectedGroupKey(`${groups[0].tripDate}|${groups[0].tripKey}`);
  }, [groups, selectedGroupKey]);

  const activeGroup = groups.find((group) => `${group.tripDate}|${group.tripKey}` === selectedGroupKey) ?? null;
  const enoughSelected = selectedKeys.length >= 2;
  const canCreate = enoughSelected && selectedKeys.length <= 3 && crewName.trim().length > 0 && !saving;

  const toggleManifest = (checkIn: ManifestCheckIn) => {
    setSelectedKeys((current) => {
      const isSelected = current.includes(checkIn.checkInKey);
      if (isSelected) return current.filter((key) => key !== checkIn.checkInKey);
      const withoutSameBoat = current.filter((key) => activeGroup?.manifests.find((manifest) => manifest.checkInKey === key)?.boatId !== checkIn.boatId);
      return [...withoutSameBoat, checkIn.checkInKey].slice(0, 3);
    });
  };

  const createSession = async () => {
    if (!activeGroup || !canCreate) return;
    setSaving(true);
    setError('');
    try {
      const session = await createCombinedManifestSession({
        tripDate: activeGroup.tripDate,
        tripKey: activeGroup.tripKey,
        sourceCheckInKeys: selectedKeys,
        createdBy: crewName,
      });
      onCreated(session);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create this combined view. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const hasGroups = groups.length > 0;
  return (
    <div className="fixed inset-0 z-[10800] flex items-end bg-black/40 sm:items-center sm:justify-center sm:p-6">
      <div className="max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl" style={{ background: PAPER }}>
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-black" style={{ color: INK }}>Combine Manifests</h2>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Choose two or three boats on the same date and trip. Original manifests stay untouched.</p>
          </div>
          <button onClick={onClose} aria-label="Close combined manifest selection" className="min-h-11 min-w-11 rounded-xl text-lg font-bold" style={{ color: INK_SOFT }}>×</button>
        </div>

        {hasGroups ? (
          <>
            <label className="mt-5 block text-xs font-bold" style={{ color: INK_SOFT }}>
              Date and trip
              <select
                value={selectedGroupKey}
                onChange={(event) => { setSelectedGroupKey(event.target.value); setSelectedKeys([]); }}
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm font-bold"
                style={{ borderColor: HAIRLINE, color: INK }}
              >
                {groups.map((group) => (
                  <option key={`${group.tripDate}|${group.tripKey}`} value={`${group.tripDate}|${group.tripKey}`}>
                    {formatDateDisplay(group.tripDate)} · {TRIP_LABELS[group.tripKey]}
                  </option>
                ))}
              </select>
            </label>

            <div className="mt-4 space-y-2">
              {activeGroup?.manifests.map((checkIn) => {
                const selected = selectedKeys.includes(checkIn.checkInKey);
                const boatName = boatNameFor(checkIn.boatId);
                return (
                  <button
                    key={checkIn.checkInKey}
                    type="button"
                    onClick={() => toggleManifest(checkIn)}
                    aria-pressed={selected}
                    className="flex min-h-[72px] w-full items-center justify-between rounded-2xl border px-4 text-left"
                    style={{ borderColor: selected ? GOLD : HAIRLINE, background: selected ? `${GOLD}12` : SURFACE }}
                  >
                    <span className="min-w-0">
                      <span className="block text-sm font-black" style={{ color: INK }}>{boatName}</span>
                      <span className="mt-1 block text-xs" style={{ color: INK_SOFT }}>{checkIn.totalParties} parties · {checkIn.totalPassengers} passengers</span>
                    </span>
                    <span className="rounded-full px-3 py-1 text-xs font-black" style={{ background: selected ? GOLD : '#EEE8DE', color: selected ? '#fff' : INK_SOFT }}>
                      {selected ? 'Selected' : 'Select'}
                    </span>
                  </button>
                );
              })}
            </div>

            <label className="mt-4 block text-xs font-bold" style={{ color: INK_SOFT }}>
              Crew member name
              <input
                value={crewName}
                onChange={(event) => setCrewName(event.target.value)}
                autoComplete="name"
                placeholder="Name recorded on every check-in"
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: HAIRLINE, color: INK }}
              />
            </label>
            {error ? <p className="mt-3 text-xs font-bold" style={{ color: RED }}>{error}</p> : null}
            <button
              type="button"
              disabled={!canCreate}
              onClick={() => void createSession()}
              className="mt-5 min-h-12 w-full rounded-xl text-sm font-black text-white disabled:opacity-40"
              style={{ background: GREEN }}
            >
              {saving ? 'Creating combined view…' : enoughSelected ? `Open ${selectedKeys.length}-boat check-in` : 'Select at least two boats'}
            </button>
          </>
        ) : (
          <div className="mt-6 rounded-2xl border p-5 text-center" style={{ background: SURFACE, borderColor: HAIRLINE }}>
            <p className="text-sm font-black" style={{ color: INK }}>No matching manifests yet</p>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Two or more boat manifests must exist for the same date and trip before they can be combined.</p>
          </div>
        )}
      </div>
    </div>
  );
}

export function CombinedManifestCheckIn({ session, onClose }: { session: CombinedManifestSession; onClose: () => void }) {
  const { rows: tabRows, error: tabSyncError, refresh: refreshTabs } = usePartyTabRows();
  const [sources, setSources] = useState<LoadedManifestCheckIn[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [stageIndex, setStageIndex] = useState(0);
  const [showMissingOnly, setShowMissingOnly] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);
  const [searchSelection, setSearchSelection] = useState<{ key: string; token: number } | null>(null);
  const [highlightedParty, setHighlightedParty] = useState<string | null>(null);
  const [showFinishReview, setShowFinishReview] = useState(false);
  const [finishing, setFinishing] = useState(false);
  const [finishError, setFinishError] = useState('');
  const [guestTabsReady, setGuestTabsReady] = useState(false);
  const [activeGuestTabKey, setActiveGuestTabKey] = useState<string | null>(null);
  const partyCards = useRef(new Map<string, HTMLElement>());
  const sourceLoadInFlight = useRef(false);
  const nameSaveTimers = useRef(new Map<string, number>());
  const pendingNameSaves = useRef(new Map<string, { party: ManifestParty; name: string }>());
  const nameWriteQueue = useRef<Promise<void>>(Promise.resolve());
  const nameSaveFailed = useRef(false);

  const enqueueNameSave = (party: ManifestParty, name: string) => {
    nameWriteQueue.current = nameWriteQueue.current.then(() => updatePartyName(party, name)).catch(() => {
      nameSaveFailed.current = true;
      setReloadNonce((current) => current + 1);
      setError('The passenger name could not be saved. Your edit is still on screen; retry before leaving.');
    });
  };

  const flushNameSaves = async (): Promise<boolean> => {
    for (const timer of nameSaveTimers.current.values()) window.clearTimeout(timer);
    nameSaveTimers.current.clear();
    const pending = Array.from(pendingNameSaves.current.values());
    pendingNameSaves.current.clear();
    for (const item of pending) enqueueNameSave(item.party, item.name);
    await nameWriteQueue.current;
    return !nameSaveFailed.current;
  };

  const scheduleNameSave = (key: string, party: ManifestParty, name: string) => {
    nameSaveFailed.current = false;
    const previous = nameSaveTimers.current.get(key);
    if (previous != null) window.clearTimeout(previous);
    pendingNameSaves.current.set(key, { party, name });
    const timer = window.setTimeout(() => {
      nameSaveTimers.current.delete(key);
      const latest = pendingNameSaves.current.get(key);
      if (!latest) return;
      pendingNameSaves.current.delete(key);
      enqueueNameSave(latest.party, latest.name);
    }, 450);
    nameSaveTimers.current.set(key, timer);
  };

  const closeAfterNameSaves = async () => {
    if (await flushNameSaves()) onClose();
    else setError('A passenger name edit still needs saving. Keep this screen open, edit that name again, then retry.');
  };

  useEffect(() => {
    if (!searchSelection) return;
    const frame = window.requestAnimationFrame(() => partyCards.current.get(searchSelection.key)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    setHighlightedParty(searchSelection.key);
    const timer = window.setTimeout(() => setHighlightedParty(null), 2400);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [searchSelection]);

  useEffect(() => {
    let cancelled = false;
    const load = async (first: boolean) => {
      if (sourceLoadInFlight.current) return;
      sourceLoadInFlight.current = true;
      try {
        const loaded = await loadCombinedManifestSources(session);
        if (cancelled) return;
        setSources((current) => {
          if (first || current.length !== loaded.length) return loaded;
          const next = loaded.map((fresh) => {
            const existing = current.find((entry) => entry.checkIn.checkInKey === fresh.checkIn.checkInKey);
            if (!existing) return fresh;
            if (JSON.stringify(existing) === JSON.stringify(fresh)) return existing;
            return fresh;
          });
          return next.every((entry, index) => entry === current[index]) ? current : next;
        });
        setError(loaded.length >= 2 ? '' : 'This combined view is missing one or more source manifests.');
      } catch {
        if (!cancelled) setError('This combined view could not be loaded. Check your connection, then retry.');
      } finally {
        sourceLoadInFlight.current = false;
        if (!cancelled) setLoading(false);
      }
    };
    void load(true);
    const interval = window.setInterval(() => void load(false), 5000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [session, reloadNonce]);

  const combinedParties = useMemo<CombinedParty[]>(() => {
    return sources.flatMap((manifest) => manifest.parties.map((party) => ({ manifest, party, boatName: boatNameFor(manifest.checkIn.boatId) })));
  }, [sources]);

  const stageDestinations = useMemo(() => {
    return sources.map((source) => ({ boatName: boatNameFor(source.checkIn.boatId), destination: stageFor(source.checkIn, stageIndex) }));
  }, [sources, stageIndex]);

  const isBoardingStage = stageIndex === 0;
  const activeParties = useMemo(
    () => combinedParties.filter((entry) => isBoardingStage || !entry.party.noShow),
    [combinedParties, isBoardingStage],
  );
  const visibleParties = useMemo(() => {
    return activeParties.filter((entry) => {
      const stage = stageFor(entry.manifest.checkIn, stageIndex);
      const accountedFor = isCheckedIn(entry.party, stage) || (isBoardingStage && Boolean(entry.party.noShow));
      return !showMissingOnly || !accountedFor;
    });
  }, [activeParties, showMissingOnly, stageIndex, isBoardingStage]);

  const totals = useMemo(() => {
    const accountedFor = activeParties.filter((entry) => isCheckedIn(entry.party, stageFor(entry.manifest.checkIn, stageIndex)) || (isBoardingStage && Boolean(entry.party.noShow)));
    const partiesChecked = accountedFor.length;
    const passengers = activeParties.reduce((total, entry) => total + entry.party.passengerCount, 0);
    const checkedPassengers = accountedFor.reduce((total, entry) => total + entry.party.passengerCount, 0);
    return { partiesChecked, passengers, checkedPassengers };
  }, [activeParties, stageIndex, isBoardingStage]);

  const combinedCount = activeParties.length;
  const missingCount = combinedCount - totals.partiesChecked;
  const hasMissing = missingCount > 0;

  const changeParty = async (entry: CombinedParty, checkIn: boolean) => {
    const stage = stageFor(entry.manifest.checkIn, stageIndex);
    const checkedInAt = new Date().toISOString();
    const returned = checkIn ? entry.party.passengerCount : 0;
    const checkedInBy = session.createdBy || entry.manifest.checkIn.startedBy;
    setSources((current) => current.map((source) => {
      if (source.checkIn.checkInKey !== entry.manifest.checkIn.checkInKey) return source;
      return {
        ...source,
        parties: source.parties.map((party) => party.nodeId === entry.party.nodeId
          ? { ...party, destinationCheckIns: { ...party.destinationCheckIns, [stage]: { returned, checkedInAt: checkIn ? checkedInAt : '', checkedInBy } } }
          : party),
      };
    }));
    try {
      await updatePartyDestinationCheckIn(entry.party, stage, returned, checkedInBy);
    } catch {
      setReloadNonce((current) => current + 1);
      setError('The change could not be saved. The latest shared manifest is loading before you retry.');
    }
  };

  const confirmNoShow = async (entry: CombinedParty, outcome: NoShowContactOutcome) => {
    try {
      const noShow = await recordPartyNoShow(entry.party, outcome, session.createdBy || entry.manifest.checkIn.startedBy);
      setSources((current) => current.map((source) => source.checkIn.checkInKey !== entry.manifest.checkIn.checkInKey
        ? source
        : { ...source, parties: source.parties.map((party) => party.nodeId === entry.party.nodeId ? { ...party, noShow } : party) }));
    } catch (err) {
      setReloadNonce((current) => current + 1);
      setError(err instanceof Error ? err.message : 'Could not save the no-show record. The latest shared manifest is loading.');
    }
  };

  const undoNoShow = async (entry: CombinedParty) => {
    try {
      await undoPartyNoShow(entry.party);
      setSources((current) => current.map((source) => source.checkIn.checkInKey !== entry.manifest.checkIn.checkInKey
        ? source
        : { ...source, parties: source.parties.map((party) => party.nodeId === entry.party.nodeId ? { ...party, noShow: null } : party) }));
    } catch (err) {
      setReloadNonce((current) => current + 1);
      setError(err instanceof Error ? err.message : 'Could not restore this party. The latest shared manifest is loading.');
    }
  };

  const combinedOpenTabs = tabRows ? sources.flatMap((source) => source.parties.flatMap((party) => {
    if (!party.nodeId) return [];
    const snapshot = tabFromRows(tabRows, party.nodeId, source.checkIn.checkInKey);
    return snapshot.opened && !snapshot.closed ? [{ source, party, items: groupTabItems(snapshot.items) }] : [];
  })) : [];

  const completeCombinedCheckIn = async () => {
    if (finishing) return;
    setFinishing(true);
    setFinishError('');
    try {
      for (const source of sources) {
        const finalDestination = stageFor(source.checkIn, stageIndex);
        if (!source.checkIn.destinationCompletion[finalDestination]) await markDestinationComplete(source.checkIn, finalDestination);
      }
      setReloadNonce((current) => current + 1);
      setGuestTabsReady(true);
    } catch (err) {
      setFinishError(err instanceof Error ? err.message : 'Could not complete every combined check-in. Saved work remains available so you can retry.');
    } finally {
      setFinishing(false);
    }
  };

  const finishCombinedTrip = async () => {
    await completeCombinedCheckIn();
  };

  if (loading) return <div className="fixed inset-0 z-[10900] flex items-center justify-center" style={{ background: PAPER }}><div className="h-10 w-10 animate-spin rounded-full border-2" style={{ borderColor: `${GOLD}44`, borderTopColor: GOLD }} /></div>;

  const stageDone = !hasMissing && combinedCount > 0;
  const combinedStageComplete = sources.length > 0 && sources.every((source) => Boolean(source.checkIn.destinationCompletion[stageFor(source.checkIn, stageIndex)]));
  const combinedIsOneDestination = sources.length > 0 && sources.every((source) => source.checkIn.destinationPlan === 'one_destination');
  const isFinalCombinedStop = stageIndex === 2 || (stageIndex === 1 && combinedIsOneDestination);
  const combinedFinalLabel = combinedIsOneDestination ? 'Destination 1' : 'Destination 2';
  const activeGuestSource = sources.find((source) => source.checkIn.checkInKey === activeGuestTabKey) ?? null;
  return (
    <div className="fixed inset-0 z-[10900] flex flex-col overflow-hidden" style={{ background: PAPER }}>
      <header className="shrink-0 border-b px-3 py-3" style={{ background: SURFACE, borderColor: HAIRLINE }}>
        <div className="flex items-center justify-between gap-3">
          <button onClick={() => void closeAfterNameSaves()} className="min-h-11 rounded-xl px-3 text-xs font-bold" style={{ color: INK_SOFT }}>Back to Library</button>
          <div className="min-w-0 text-center">
            <h1 className="truncate text-sm font-black" style={{ color: INK }}>Combined Manifest Check-In</h1>
            <p className="text-[11px]" style={{ color: INK_SOFT }}>{formatDateDisplay(session.tripDate)} · {TRIP_LABELS[session.tripKey]}</p>
          </div>
          <span className="min-w-11" />
        </div>
        <div className="mt-3 flex gap-2 overflow-x-auto pb-1">
          {[0, 1, 2].map((index) => {
            const active = index === stageIndex;
            return <button key={index} type="button" onClick={() => setStageIndex(index)} className="min-h-10 shrink-0 rounded-full border px-3 text-xs font-black" style={{ borderColor: active ? GOLD : HAIRLINE, background: active ? `${GOLD}18` : '#fff', color: active ? '#6B4C15' : INK_SOFT }}>{stageLabel(index)}</button>;
          })}
        </div>
      </header>

      <main className="flex flex-1 flex-col overflow-y-auto px-3 py-4">
        <div className="sticky top-0 z-20 mb-3">
          <ManifestPartySearch key={stageIndex} parties={activeParties.map((entry) => entry.party)} partyNumberFor={(party) => combinedParties.findIndex((entry) => entry.party.nodeId === party.nodeId) + 1} onSelect={(party) => { setShowMissingOnly(false); setSearchSelection((previous) => ({ key: manifestPartyKey(party), token: (previous?.token ?? 0) + 1 })); }} />
        </div>
        {error ? <div role="status" className="mb-3 flex items-center justify-between gap-3 rounded-xl border px-3 py-2 text-xs font-bold" style={{ color: RED, borderColor: `${RED}44`, background: `${RED}08` }}><span>{error}</span><button type="button" onClick={() => setReloadNonce((current) => current + 1)} className="min-h-11 shrink-0 rounded-lg border px-3" style={{ borderColor: `${RED}66` }}>Retry</button></div> : null}
        <section className="rounded-2xl border p-3" style={{ background: SURFACE, borderColor: HAIRLINE }}>
          <p className="text-xs font-black uppercase tracking-wide" style={{ color: INK_SOFT }}>Destination by boat</p>
          <div className="mt-2 grid gap-2 sm:grid-cols-3">
            {stageDestinations.map((entry) => <div key={entry.boatName} className="rounded-xl px-3 py-2" style={{ background: `${GOLD}10` }}><p className="text-[11px] font-black" style={{ color: '#6B4C15' }}>{entry.boatName}</p><p className="mt-0.5 text-xs font-semibold" style={{ color: INK }}>{entry.destination}</p></div>)}
          </div>
        </section>

        <section className="mt-3 rounded-2xl border p-3" style={{ background: stageDone ? `${GREEN}0C` : `${RED}08`, borderColor: stageDone ? `${GREEN}66` : `${RED}44` }}>
          <p className="text-sm font-black" style={{ color: stageDone ? GREEN : RED }}>{stageLabel(stageIndex)} · {totals.partiesChecked} of {combinedCount} parties {isBoardingStage ? 'accounted for' : 'aboard'}</p>
          <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>{totals.checkedPassengers} of {totals.passengers} {isBoardingStage ? 'passengers accounted for' : 'active passengers confirmed'} across {sources.length} boats.</p>
        </section>

        {isFinalCombinedStop && stageDone && combinedStageComplete ? <button type="button" onClick={() => setGuestTabsReady(true)} className="manifest-checkin-complete order-first sticky top-0 z-30 mt-3 w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-green-800">Check-In Complete ✓<span className="mt-1 block text-sm font-bold">Open party-number Guest Tabs</span></button> : null}
        {isFinalCombinedStop && stageDone && !combinedStageComplete ? <section className="order-first sticky top-0 z-30 mt-3 rounded-2xl border-2 border-black bg-white p-4">
          <p className="text-sm font-black" style={{ color: INK }}>Final snorkel check-in: {combinedFinalLabel}</p>
          <p className="mt-1 text-xs font-semibold" style={{ color: INK_SOFT }}>Finished snorkeling? Keep tabs open for food and drink purchases on the ride back.</p>
          {!showFinishReview ? <><button type="button" onClick={() => void completeCombinedCheckIn()} disabled={finishing} className="manifest-finish-button mt-5 min-h-[60px] w-full rounded-xl border-4 px-4 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg" style={{ borderColor: '#000000', background: '#CCFF00', color: '#000000', boxShadow: '0 3px 0 #000000' }}>{finishing ? 'Saving check-ins…' : 'Finish Check-In'}</button><button type="button" onClick={() => setShowFinishReview(true)} className="mt-3 min-h-[60px] w-full rounded-xl border-4 px-4 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg" style={{ borderColor: '#A16207', background: '#FFD400', color: '#000000', boxShadow: '0 4px 0 #854D0E' }}>Finish Check-In</button></> : <div className="mt-5 space-y-4"><p className="text-sm font-black" style={{ color: INK }}>{combinedOpenTabs.length} open tab{combinedOpenTabs.length === 1 ? '' : 's'} will close without being marked paid.</p><div className="max-h-56 space-y-2 overflow-y-auto rounded-xl border p-3" style={{ borderColor: HAIRLINE }}>{combinedOpenTabs.map((entry) => <article key={`${entry.source.checkIn.checkInKey}:${entry.party.nodeId}`} className="rounded-lg bg-white p-2"><p className="text-xs font-black">{boatNameFor(entry.source.checkIn.boatId)} · Party {entry.party.partyNumber} · {entry.party.partyName}</p>{entry.items.map((item) => <p key={item.name} className="text-xs">{item.name} × {item.quantity}</p>)}</article>)}</div>{finishError ? <p role="alert" className="text-xs font-bold" style={{ color: RED }}>{finishError}</p> : null}<button type="button" onClick={() => void finishCombinedTrip()} disabled={finishing} className="min-h-[60px] w-full rounded-xl border-4 px-4 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg" style={{ borderColor: '#A16207', background: '#FFD400', color: '#000000', boxShadow: '0 4px 0 #854D0E' }}>{finishing ? 'Saving and closing tabs…' : 'Confirm Finish Check-In'}</button><button type="button" onClick={() => { setShowFinishReview(false); setFinishError(''); }} disabled={finishing} className="min-h-12 w-full rounded-xl border-2 border-black bg-white px-4 text-sm font-black text-black">Keep Tabs Open</button></div>}
        </section> : null}
        {hasMissing ? <button type="button" onClick={() => setShowMissingOnly((value) => !value)} className="mt-3 min-h-10 rounded-full border px-3 text-xs font-bold" style={{ borderColor: showMissingOnly ? RED : HAIRLINE, background: showMissingOnly ? `${RED}0D` : SURFACE, color: showMissingOnly ? RED : INK_SOFT }}>{showMissingOnly ? 'Showing missing parties only' : 'Show missing parties only'}</button> : null}

        {!isBoardingStage && combinedParties.some((entry) => entry.party.noShow) ? (
          <section className="mt-3 rounded-2xl border p-3" style={{ borderColor: '#FCD34D', background: '#FFFBEB' }}>
            <p className="text-xs font-black" style={{ color: '#92400E' }}>No-show parties, excluded from this stop</p>
            <div className="mt-2 space-y-2">
              {combinedParties.filter((entry) => entry.party.noShow).map((entry) => {
                const combinedNumber = combinedParties.findIndex((party) => party.manifest.checkIn.checkInKey === entry.manifest.checkIn.checkInKey && party.party.nodeId === entry.party.nodeId) + 1;
                return <div key={`no-show-${entry.manifest.checkIn.checkInKey}-${entry.party.nodeId ?? entry.party.partyNumber}`} className="manifest-party-status-tile rounded-xl border p-2" style={{ borderColor: '#FCD34D', background: '#FFFFFF', boxShadow: tabRows && entry.party.nodeId && tabFromRows(tabRows, entry.party.nodeId, entry.manifest.checkIn.checkInKey).paid ? '0 0 0 3px #0F766E' : undefined }}>
                  <p className="text-xs font-bold" style={{ color: INK }}>{entry.boatName} · Party {combinedNumber} · {entry.party.partyName}</p>
                  {tabRows && entry.party.nodeId && tabFromRows(tabRows, entry.party.nodeId, entry.manifest.checkIn.checkInKey).paid && <span className="rounded px-1 text-[11px] font-black text-white" style={{ background: '#0F766E' }}>PAID</span>}
                  <PartyTabControl checkIn={entry.manifest.checkIn} party={entry.party} label={String(combinedNumber)} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
                  <NoShowControl noShow={entry.party.noShow} partyNumber={combinedNumber} onConfirm={(outcome) => confirmNoShow(entry, outcome)} onUndo={() => undoNoShow(entry)} />
                </div>;
              })}
            </div>
          </section>
        ) : null}

        <div className="mt-3 space-y-2">
          {visibleParties.map((entry) => {
            const destination = stageFor(entry.manifest.checkIn, stageIndex);
            const checked = isCheckedIn(entry.party, destination);
            const record = entry.party.destinationCheckIns[destination];
            const combinedNumber = combinedParties.findIndex((party) => party.manifest.checkIn.checkInKey === entry.manifest.checkIn.checkInKey && party.party.nodeId === entry.party.nodeId) + 1;
            const tabPaid = Boolean(tabRows && entry.party.nodeId && tabFromRows(tabRows, entry.party.nodeId, entry.manifest.checkIn.checkInKey).paid);
            return <article key={`${entry.manifest.checkIn.checkInKey}:${entry.party.nodeId ?? entry.party.partyNumber}`} ref={(element) => { if (element) partyCards.current.set(manifestPartyKey(entry.party), element); else partyCards.current.delete(manifestPartyKey(entry.party)); }} className="manifest-party-status-tile flex items-center gap-3 rounded-2xl border p-3" style={{ background: checked ? `${GREEN}08` : SURFACE, borderColor: highlightedParty === manifestPartyKey(entry.party) ? '#B45309' : checked ? `${GREEN}77` : HAIRLINE, boxShadow: highlightedParty === manifestPartyKey(entry.party) ? '0 0 0 4px #F5C84C' : tabPaid ? '0 0 0 3px #0F766E' : undefined, scrollMarginTop: 128, transition: 'box-shadow 200ms ease-out, border-color 200ms ease-out' }}>
              <div className="w-24 shrink-0 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full text-sm font-black" style={{ background: checked ? GREEN : '#EEE8DE', color: checked ? '#fff' : INK }}>{combinedNumber}</span>
                {tabRows && entry.party.nodeId && tabFromRows(tabRows, entry.party.nodeId, entry.manifest.checkIn.checkInKey).paid && <span className="mt-1 inline-block rounded px-1 text-[11px] font-black text-white" style={{ background: '#0F766E' }}>PAID</span>}
                <PartyTabControl checkIn={entry.manifest.checkIn} party={entry.party} label={String(combinedNumber)} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
              </div>
              <div className="min-w-0 flex-1">
                <input
                  type="text"
                  value={entry.party.partyName}
                  onChange={(event) => {
                    const nextName = event.target.value;
                    setSources((current) => current.map((source) => {
                      if (source.checkIn.checkInKey !== entry.manifest.checkIn.checkInKey) return source;
                      return { ...source, parties: source.parties.map((party) => party.nodeId === entry.party.nodeId ? { ...party, partyName: nextName } : party) };
                    }));
                    scheduleNameSave(`${entry.manifest.checkIn.checkInKey}:${entry.party.nodeId ?? entry.party.partyNumber}`, entry.party, nextName);
                  }}
                  aria-label={`Passenger name ${combinedNumber}`}
                  placeholder="Passenger name"
                  autoComplete="off"
                  spellCheck={false}
                  className="manifest-name-input min-h-11 w-full rounded-lg border-2 px-2 text-sm font-black"
                  style={{ borderColor: '#6B6B6B', color: '#000000', backgroundColor: '#FFFDF9', colorScheme: 'light', caretColor: '#000000' }}
                />
                <p className="mt-0.5 text-xs font-bold" style={{ color: '#6B4C15' }}>{entry.boatName} · {entry.party.passengerCount} {entry.party.passengerCount === 1 ? 'passenger' : 'passengers'}</p>
                {isBoardingStage && <ManifestPartyCorrection checkInKey={entry.manifest.checkIn.checkInKey} party={entry.party} onSaved={() => setReloadNonce((current) => current + 1)} />}
                <p className="mt-0.5 text-[11px] font-semibold" style={{ color: checked ? GREEN : RED }}>{checked ? `✓ ${formatHawaiiTime(record?.checkedInAt ?? '')}${record?.checkedInBy ? ` by ${record.checkedInBy}` : ''}` : 'Not yet checked in'}</p>
              </div>
              <div className="w-36 shrink-0">
                {entry.party.noShow ? (
                  <NoShowControl
                    noShow={entry.party.noShow}
                    partyNumber={combinedNumber}
                    onConfirm={(outcome) => confirmNoShow(entry, outcome)}
                    onUndo={() => undoNoShow(entry)}
                  />
                ) : checked ? (
                  <button type="button" onClick={() => void changeParty(entry, false)} className="min-h-11 w-full rounded-xl border px-3 text-xs font-black" style={{ borderColor: HAIRLINE, background: SURFACE, color: INK_SOFT }}>Undo</button>
                ) : (
                  <>
                    <button type="button" onClick={() => void changeParty(entry, true)} className="min-h-11 w-full rounded-xl border px-3 text-xs font-black text-white" style={{ borderColor: INK, background: INK, color: '#fff' }}>Confirm Aboard</button>
                    {isBoardingStage ? (
                      <NoShowControl
                        noShow={null}
                        partyNumber={combinedNumber}
                        onConfirm={(outcome) => confirmNoShow(entry, outcome)}
                        onUndo={() => undoNoShow(entry)}
                      />
                    ) : null}
                  </>
                )}
              </div>
            </article>;
          })}
        </div>
      </main>
      {guestTabsReady && !activeGuestSource && <div className="fixed inset-0 z-[11000] flex flex-col overflow-y-auto p-4" style={{ background: PAPER }}><header className="flex items-center justify-between gap-3"><div><h2 className="text-xl font-black" style={{ color: INK }}>Guest Tabs Ready</h2><p className="mt-1 text-sm" style={{ color: INK_SOFT }}>Choose a boat to open its original numbered guest tabs. Each trip stays active until its crew explicitly ends and archives it.</p></div><button type="button" onClick={() => setGuestTabsReady(false)} className="min-h-12 rounded-xl border-2 border-black bg-white px-4 text-sm font-black">Back</button></header><div className="mx-auto mt-6 w-full max-w-2xl space-y-3">{sources.map((source) => <button key={source.checkIn.checkInKey} type="button" onClick={() => setActiveGuestTabKey(source.checkIn.checkInKey)} className="min-h-20 w-full rounded-2xl border-2 px-4 text-left" style={{ background: '#FFFBEB', borderColor: '#B45309', color: INK }}><span className="block text-lg font-black">{boatNameFor(source.checkIn.boatId)} Guest Tabs</span><span className="mt-1 block text-sm font-semibold">{source.parties.length} numbered parties · End Trip &amp; Archive Manifest is available inside this boat’s tabs.</span></button>)}</div></div>}
      {activeGuestSource && <CaptainsTabsScreen checkIn={activeGuestSource.checkIn} parties={activeGuestSource.parties} onFinishTrip={async () => { if (!(await flushNameSaves())) return; setActiveGuestTabKey(null); setReloadNonce((current) => current + 1); onClose(); }} onBack={() => setActiveGuestTabKey(null)} />}
    </div>
  );
}
