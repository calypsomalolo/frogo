import { useEffect, useMemo, useRef, useState } from 'react';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { ManifestFilePreview } from './ManifestFilePreview';
import { NoShowControl } from './NoShowControl';
import { PartyTabControl, usePartyTabRows } from './PartyTab';
import { CaptainsTabsScreen } from './CaptainsTabsScreen';
import { ManifestPartySearch, manifestPartyKey } from './ManifestPartySearch';
import { ManifestPartyCorrection } from './ManifestPartyCorrection';
import { AdjustPartySizeModal } from './AdjustPartySizeModal';
import { CalypsoTransferImport } from './CalypsoTransferImport';
import { tabFromRows } from '@/lib/manifestTabs';

import {
  loadManifestCheckIn,
  subscribeManifestCheckIn,
  addPartyToManifest,
  updatePartyDestinationCheckIn,
  setMaloloPartyCheckIn,
  setMaloloShopNoShow,
  recordPartyNoShow,
  undoPartyNoShow,
  markDestinationComplete,
  setManifestDestinationPlan,
  formatHawaiiTime,
  TRIP_LABELS,
  MALOLO_CHECKIN_STAGES,
  STAY_ONBOARD_STAGES,
  isStayOnboardTrip,
  isTransferredToCalypsoParty,
  passengerTotalForManifest,
  MALOLO_MAX_PASSENGERS,
  type ManifestCheckIn,
  type ManifestParty,
  type NoShowContactOutcome,
} from '@/lib/manifestCheckins';

const INK = '#111111';
const INK_SOFT = '#4B5563';
const BORDER = '#E5E5E5';
const ACCENT = '#111111';
const GOOD = '#16A34A';
const MISSING = '#DC2626';

function returnedFor(party: ManifestParty, destination: string): number {
  return party.destinationCheckIns[destination]?.returned ?? 0;
}

/** A party is checked in at a stage only once the whole party is confirmed aboard - never a partial count. */
function isPartyCheckedIn(party: ManifestParty, destination: string): boolean {
  return party.passengerCount > 0 && returnedFor(party, destination) >= party.passengerCount;
}

function checkedInAtFor(party: ManifestParty, destination: string): string {
  return party.destinationCheckIns[destination]?.checkedInAt ?? '';
}

function isSnorkelDestinationTrip(checkIn: ManifestCheckIn): boolean {
  return !isStayOnboardTrip(checkIn.boatId, checkIn.tripKey) && (checkIn.tripKey === 'am_snorkel' || checkIn.tripKey === 'pm_snorkel');
}

function navigationDestinations(checkIn: ManifestCheckIn): string[] {
  if (checkIn.boatId === 'malolo' && checkIn.tripKey === 'sunset_cocktail') return [...STAY_ONBOARD_STAGES.maloloSunset];
  if (checkIn.boatId === 'calypso' && checkIn.tripKey === 'dinner_cruise') return [...STAY_ONBOARD_STAGES.calypsoDinner];
  if (isSnorkelDestinationTrip(checkIn) && checkIn.destinationPlan === 'one_destination') {
    const firstSnorkelIndex = checkIn.boatId === 'malolo' && checkIn.destinations[0] === MALOLO_CHECKIN_STAGES[0] ? 2 : 1;
    return checkIn.destinations.slice(0, firstSnorkelIndex + 1);
  }
  return checkIn.destinations;
}

export function ManifestDestinationCheckIn({
  checkInKey,
  onDone,
  onBack,
}: {
  checkInKey: string;
  onDone: () => void;
  onBack: () => void;
}) {
  const { rows: tabRows, error: tabSyncError, refresh: refreshTabs } = usePartyTabRows();
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [checkIn, setCheckIn] = useState<ManifestCheckIn | null>(null);
  const [parties, setParties] = useState<ManifestParty[]>([]);
  const [activeDestination, setActiveDestination] = useState('');
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [syncWarning, setSyncWarning] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<number | null>(null);
  const [confirmError, setConfirmError] = useState('');
  const [showManifestFile, setShowManifestFile] = useState(false);
  const [showTransferredParties, setShowTransferredParties] = useState(false);
  const [showCaptainsTabs, setShowCaptainsTabs] = useState(false);
  const [showMissingOnly, setShowMissingOnly] = useState(false);
  const [showAddParty, setShowAddParty] = useState(false);
  const [newPartyName, setNewPartyName] = useState('');
  const [newPassengerCount, setNewPassengerCount] = useState('1');
  const [newBookingNumber, setNewBookingNumber] = useState('');
  const [addingParty, setAddingParty] = useState(false);
  const [addPartyError, setAddPartyError] = useState('');
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [searchSelection, setSearchSelection] = useState<{ key: string; token: number } | null>(null);
  const [highlightedParty, setHighlightedParty] = useState<string | null>(null);
  const partyCards = useRef(new Map<string, HTMLDivElement>());
 const [adjustingPartyId, setAdjustingPartyId] = useState<string | null>(null);

  useEffect(() => {
    if (!searchSelection) return;
    const frame = window.requestAnimationFrame(() => {
      partyCards.current.get(searchSelection.key)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    });
    setHighlightedParty(searchSelection.key);
    const timer = window.setTimeout(() => setHighlightedParty(null), 2400);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [searchSelection]);

  const selectSearchParty = (party: ManifestParty) => {
    setShowMissingOnly(false);
    setSearchSelection((previous) => ({ key: manifestPartyKey(party), token: (previous?.token ?? 0) + 1 }));
  };

  useEffect(() => {
    let cancelled = false;
    loadManifestCheckIn(checkInKey)
      .then((loaded) => {
        if (cancelled) return;
        if (!loaded) {
          setLoadError('This check-in could not be found. It may have been removed.');
          return;
        }
        setCheckIn(loaded.checkIn);
        setParties(loaded.parties);
        setLastSyncedAt(Date.now());
        setSyncWarning(false);
        const stages = navigationDestinations(loaded.checkIn);
        const firstOpen = stages.find((d) => !loaded.checkIn.destinationCompletion[d]);
        const firstSnorkel = loaded.checkIn.boatId === 'malolo' && stages[0] === MALOLO_CHECKIN_STAGES[0] ? 2 : 1;
        const choicePending = loaded.checkIn.destinationPlan === 'pending' && loaded.checkIn.destinations.length > firstSnorkel + 1 && Boolean(loaded.checkIn.destinationCompletion[loaded.checkIn.destinations[firstSnorkel]]);
        setActiveDestination(choicePending ? stages[firstSnorkel] : firstOpen ?? stages[0] ?? '');
      })
      .catch(() => {
        if (!cancelled) setLoadError('This check-in could not be loaded. Check your connection and try again.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [checkInKey]);

  useEffect(() => {
    return subscribeManifestCheckIn(checkInKey, (loaded) => {
      if (!loaded || savingRef.current) return;
      setCheckIn(loaded.checkIn);
      setParties(loaded.parties);
      setLastSyncedAt(Date.now());
      setSyncWarning(false);
    });
  }, [checkInKey]);

  useEffect(() => {
    let cancelled = false;
    let inFlight = false;
    let lastGood = Date.now();
    const malolo = checkIn?.boatId === 'malolo' && checkIn.destinations[0] === MALOLO_CHECKIN_STAGES[0];
    const refreshManifest = async () => {
      if (cancelled || inFlight || savingRef.current) return;
      inFlight = true;
      try {
        const loaded = await loadManifestCheckIn(checkInKey);
        if (!loaded) throw new Error('Manifest unavailable');
        if (cancelled || savingRef.current) return;
        // Patch only what changed instead of replacing both arrays, so a
        // background sync never re-renders unchanged parties (the freeze).
        setCheckIn((current) => {
          if (!current) return loaded.checkIn;
          if (
            current.status === loaded.checkIn.status &&
            current.destinationPlan === loaded.checkIn.destinationPlan &&
            current.totalPassengers === loaded.checkIn.totalPassengers &&
            current.totalParties === loaded.checkIn.totalParties &&
            JSON.stringify(current.destinations) === JSON.stringify(loaded.checkIn.destinations) &&
            JSON.stringify(current.destinationCompletion) === JSON.stringify(loaded.checkIn.destinationCompletion)
          ) {
            return current;
          }
          if (JSON.stringify(current.destinations) !== JSON.stringify(loaded.checkIn.destinations)) {
            const firstOpen = loaded.checkIn.destinations.find((stage) => !loaded.checkIn.destinationCompletion[stage]);
            setActiveDestination((active) => loaded.checkIn.destinations.includes(active) ? active : firstOpen ?? loaded.checkIn.destinations[0] ?? '');
          }
          return loaded.checkIn;
        });
        setParties((current) => {
          if (current.length !== loaded.parties.length) return loaded.parties;
          let changed = false;
          const patched = current.map((entry) => {
            const match = loaded.parties.find((fresh) => fresh.nodeId === entry.nodeId);
            if (!match) { changed = true; return entry; }
            if (
              entry.partyNumber !== match.partyNumber ||
              entry.partyName !== match.partyName ||
              entry.passengerCount !== match.passengerCount ||
              entry.transferredToCalypso !== match.transferredToCalypso ||
              JSON.stringify(entry.destinationCheckIns) !== JSON.stringify(match.destinationCheckIns) ||
              entry.maloloShopStatus !== match.maloloShopStatus ||
              JSON.stringify(entry.noShow) !== JSON.stringify(match.noShow)
            ) {
              changed = true;
              return match;
            }
            return entry;
          });
          return changed ? patched : current;
        });
        lastGood = Date.now();
        if (malolo) { setLastSyncedAt(lastGood); setSyncWarning(false); }
      } catch {
        if (!cancelled && malolo) setSyncWarning(true);
      } finally {
        inFlight = false;
      }
    };
    const interval = window.setInterval(() => {
      if (malolo && Date.now() - lastGood > 10000) setSyncWarning(true);
      void refreshManifest();
    }, malolo ? 2500 : 5000);
    const onVisible = () => { if (document.visibilityState === 'visible') void refreshManifest(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      cancelled = true;
      window.clearInterval(interval);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkInKey, checkIn?.boatId]);

  const boat = checkIn ? BOATS.find((b) => b.id === checkIn.boatId) : undefined;
  const isMaloloSequence = Boolean(checkIn && checkIn.boatId === 'malolo' && checkIn.destinations[0] === MALOLO_CHECKIN_STAGES[0]);
  const isShopStage = Boolean(isMaloloSequence && checkIn && activeDestination === checkIn.destinations[0]);
  const isBoardingStage = Boolean(checkIn && (activeDestination === checkIn.destinations[0] || (isMaloloSequence && activeDestination === checkIn.destinations[1])));
  const navigationStages = checkIn ? navigationDestinations(checkIn) : [];
  const firstOpenStage = navigationStages.find((stage) => !checkIn?.destinationCompletion[stage]);
  const firstSnorkelIndex = isMaloloSequence ? 2 : 1;
  const awaitingDestinationChoice = Boolean(checkIn && checkIn.status !== 'completed' && checkIn.destinationPlan === 'pending' && checkIn.destinations.length > firstSnorkelIndex + 1 && checkIn.destinationCompletion[checkIn.destinations[firstSnorkelIndex]]);
  const transferredParties = useMemo(
    () => isMaloloSequence ? parties.filter(isTransferredToCalypsoParty) : [],
    [parties, isMaloloSequence],
  );
  const transferredPassengers = transferredParties.reduce((sum, party) => sum + party.passengerCount, 0);
  const nonTransferredParties = useMemo(
    () => isMaloloSequence ? parties.filter((party) => !isTransferredToCalypsoParty(party)) : parties,
    [parties, isMaloloSequence],
  );
  const maloloPassengerCount = isMaloloSequence && checkIn ? passengerTotalForManifest(checkIn, parties) : 0;
  const maloloOverCapacity = isMaloloSequence && maloloPassengerCount > MALOLO_MAX_PASSENGERS;
  const activeParties = useMemo(
    () => nonTransferredParties.filter((party) => isBoardingStage || !party.noShow),
    [nonTransferredParties, isBoardingStage],
  );
  const selectedParty = selectedPartyId ? parties.find((party) => party.nodeId === selectedPartyId) ?? null : null;
  const selectedPartyCheckedIn = Boolean(selectedParty && isPartyCheckedIn(selectedParty, activeDestination));

  const totals = useMemo(() => {
    const partiesTotal = activeParties.length;
    const totalPassengers = activeParties.reduce((sum, party) => sum + party.passengerCount, 0);
    const accountedFor = activeParties.filter((party) => isPartyCheckedIn(party, activeDestination) || (isBoardingStage && Boolean(party.noShow)));
    const partiesCheckedIn = accountedFor.length;
    const passengersCheckedIn = accountedFor.reduce((sum, party) => sum + party.passengerCount, 0);
    return {
      partiesTotal,
      totalPassengers,
      partiesCheckedIn,
      passengersCheckedIn,
      partiesMissing: partiesTotal - partiesCheckedIn,
      passengersMissing: totalPassengers - passengersCheckedIn,
    };
  }, [activeParties, activeDestination, isBoardingStage]);

  const allAccounted = totals.partiesMissing === 0 && totals.partiesTotal > 0;
  const canCompleteStage = allAccounted || (isShopStage && totals.partiesTotal > 0);
  const activeStageComplete = Boolean(checkIn?.destinationCompletion[activeDestination]);
  const isOneDestinationFinal = Boolean(checkIn && isSnorkelDestinationTrip(checkIn) && checkIn.destinationPlan === 'one_destination' && activeDestination === checkIn.destinations[firstSnorkelIndex]);
  const isTwoDestinationFinal = Boolean(checkIn && isSnorkelDestinationTrip(checkIn) && checkIn.destinationPlan === 'two_destinations' && activeDestination === checkIn.destinations[firstSnorkelIndex + 1]);
  const isFinalSnorkelPage = isOneDestinationFinal || isTwoDestinationFinal;
  const canFinishSnorkel = isFinalSnorkelPage && (activeStageComplete || canCompleteStage) && !awaitingDestinationChoice;
  const isMaloloBoatStage = Boolean(isMaloloSequence && checkIn && activeDestination === checkIn.destinations[1]);
  const maloloStageLocked = isMaloloSequence && (activeStageComplete || (!isShopStage && !isMaloloBoatStage && (activeDestination !== firstOpenStage || awaitingDestinationChoice)));
  const maloloSyncBlocked = isMaloloSequence && (syncWarning || lastSyncedAt === null || Date.now() - lastSyncedAt > 10000);
 const isFirstCheckIn = Boolean(checkIn && activeDestination === checkIn.destinations[0]);

  const reloadLatest = async () => {
    const loaded = await loadManifestCheckIn(checkInKey);
    if (!loaded) return;
    setCheckIn(loaded.checkIn);
    setParties(loaded.parties);
  };

  /** Confirms the whole party aboard at the active stage - never a partial count - and stamps the moment. */
  const confirmParty = async (party: ManifestParty) => {
    if (!activeDestination || maloloStageLocked || maloloSyncBlocked || (isMaloloBoatStage && maloloOverCapacity) || savingRef.current || isPartyCheckedIn(party, activeDestination)) return;
    savingRef.current = true;
    setSaving(true);
    setConfirmError('');
    try {
      if (isShopStage || isMaloloBoatStage) {
        const saved = await setMaloloPartyCheckIn(checkInKey, party, isShopStage ? 'shop' : 'boat', true, checkIn?.startedBy ?? '');
        setParties((prev) => prev.map((entry) => entry.nodeId === party.nodeId ? saved : entry));
      } else {
        const checkedInAt = new Date().toISOString();
        await updatePartyDestinationCheckIn(party, activeDestination, party.passengerCount, checkIn?.startedBy ?? '');
        setParties((prev) => prev.map((entry) => entry.nodeId === party.nodeId ? {
          ...entry, destinationCheckIns: { ...entry.destinationCheckIns, [activeDestination]: { returned: entry.passengerCount, checkedInAt, checkedInBy: checkIn?.startedBy ?? '' } },
        } : entry));
      }
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not save this check-in. The latest shared manifest has been reloaded.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  /** Undoes a mistaken confirmation at the active stage only - every other stage for this party is untouched. */
  const undoParty = async (party: ManifestParty) => {
    if (!activeDestination || maloloStageLocked || maloloSyncBlocked || savingRef.current || !isPartyCheckedIn(party, activeDestination)) return;
    savingRef.current = true;
    setSaving(true);
    setConfirmError('');
    try {
      if (isShopStage || isMaloloBoatStage) {
        const saved = await setMaloloPartyCheckIn(checkInKey, party, isShopStage ? 'shop' : 'boat', false, checkIn?.startedBy ?? '');
        setParties((prev) => prev.map((entry) => entry.nodeId === party.nodeId ? saved : entry));
      } else {
        await updatePartyDestinationCheckIn(party, activeDestination, 0, checkIn?.startedBy ?? '');
        setParties((prev) => prev.map((entry) => entry.nodeId === party.nodeId ? {
          ...entry, destinationCheckIns: { ...entry.destinationCheckIns, [activeDestination]: { returned: 0, checkedInAt: '' } },
        } : entry));
      }
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not undo this check-in. The latest shared manifest has been reloaded.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const setShopNoShow = async (party: ManifestParty, noShowAtShop: boolean) => {
    if (!isShopStage || maloloStageLocked || maloloSyncBlocked || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setConfirmError('');
    try {
      const saved = await setMaloloShopNoShow(checkInKey, party, noShowAtShop, checkIn?.startedBy ?? '');
      setParties((current) => current.map((entry) => entry.nodeId === party.nodeId ? saved : entry));
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not save the Shop No-Show. The latest shared manifest has been reloaded.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const confirmNoShow = async (party: ManifestParty, outcome: NoShowContactOutcome, otherReason?: string) => {
    try {
      const noShow = await recordPartyNoShow(party, outcome, checkIn?.startedBy ?? '', otherReason);
      setParties((current) => current.map((entry) => entry.nodeId === party.nodeId ? { ...entry, noShow } : entry));
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not save the no-show record. The latest shared manifest has been reloaded.');
    }
  };

  const undoNoShow = async (party: ManifestParty) => {
    try {
      await undoPartyNoShow(party);
      setParties((current) => current.map((entry) => entry.nodeId === party.nodeId ? { ...entry, noShow: null } : entry));
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not restore this party. The latest shared manifest has been reloaded.');
    }
  };

  const saveNewParty = async () => {
    const passengerCount = Number(newPassengerCount);
    setAddingParty(true);
    setAddPartyError('');
    try {
      const updated = await addPartyToManifest(checkInKey, {
        partyName: newPartyName,
        passengerCount,
        fareHarborBookingNumber: newBookingNumber,
      });
      setCheckIn(updated.checkIn);
      setParties(updated.parties);
      setNewPartyName('');
      setNewPassengerCount('1');
      setNewBookingNumber('');
      setShowAddParty(false);
      setShowMissingOnly(false);
    } catch (err) {
      setAddPartyError(err instanceof Error ? err.message : 'Could not add this party. Try again.');
    } finally {
      setAddingParty(false);
    }
  };

  const confirmDestination = async () => {
    if (!checkIn || !canCompleteStage || awaitingDestinationChoice || maloloSyncBlocked || (isMaloloBoatStage && maloloOverCapacity) || saving || (isMaloloSequence && (activeDestination !== firstOpenStage || activeStageComplete))) return;
    setSaving(true);
    setConfirmError('');
    try {
      await markDestinationComplete(checkIn, activeDestination);
      const updatedCompletion = { ...checkIn.destinationCompletion, [activeDestination]: { completedAt: new Date().toISOString() } };
      const isFirstSnorkelDestination = activeDestination === checkIn.destinations[firstSnorkelIndex] && checkIn.destinations.length > firstSnorkelIndex + 1 && checkIn.destinationPlan === 'pending';
      if (isFirstSnorkelDestination) {
        setCheckIn({ ...checkIn, destinationCompletion: updatedCompletion });
        return;
      }
      const remaining = navigationDestinations(checkIn).filter((d) => d !== activeDestination && !updatedCompletion[d]);
      if (remaining.length === 0) {
        setCheckIn({ ...checkIn, destinationCompletion: updatedCompletion });
        setShowCaptainsTabs(true);
        return;
      }
      setCheckIn({ ...checkIn, destinationCompletion: updatedCompletion });
      setActiveDestination(remaining[0]);
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Could not confirm this destination. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const finishSnorkelManifest = async () => {
    if (!checkIn || !isFinalSnorkelPage || (!activeStageComplete && !canCompleteStage) || awaitingDestinationChoice || maloloSyncBlocked || saving || savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    setConfirmError('');
    try {
      let destinationCompletion = checkIn.destinationCompletion;
      if (!destinationCompletion[activeDestination]) {
        const completion = { completedAt: new Date().toISOString() };
        await markDestinationComplete(checkIn, activeDestination);
        destinationCompletion = { ...destinationCompletion, [activeDestination]: completion };
      }
      setCheckIn({ ...checkIn, destinationCompletion });
      setShowCaptainsTabs(true);
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Could not finish this Manifest. Try again.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const chooseDestinationPlan = async (destinationPlan: 'one_destination' | 'two_destinations') => {
    if (!checkIn || !awaitingDestinationChoice || saving || maloloSyncBlocked) return;
    setSaving(true);
    setConfirmError('');
    try {
      let currentCheckIn = checkIn;
      if (isMaloloSequence) {
        const latest = await loadManifestCheckIn(checkInKey);
        if (!latest) throw new Error('This trip could not be found. Refresh and try again.');
        currentCheckIn = latest.checkIn;
        setCheckIn(latest.checkIn);
        setParties(latest.parties);
        const stages = currentCheckIn.destinations;
        if (currentCheckIn.status === 'completed' || currentCheckIn.destinationPlan !== 'pending' || stages.length < 4 || !stages.slice(0, 3).every((stage) => currentCheckIn.destinationCompletion[stage])) {
          throw new Error('The Malolo trip changed on another device. Review the latest check-ins before choosing.');
        }
      }
      if (destinationPlan === 'one_destination') {
        await setManifestDestinationPlan(currentCheckIn, destinationPlan);
        setCheckIn({ ...currentCheckIn, destinationPlan });
        setActiveDestination(currentCheckIn.destinations[firstSnorkelIndex]);
        return;
      }
      await setManifestDestinationPlan(currentCheckIn, destinationPlan);
      const nextDestination = currentCheckIn.destinations.find((destination) => !currentCheckIn.destinationCompletion[destination]);
      setCheckIn({ ...currentCheckIn, destinationPlan });
      if (nextDestination) setActiveDestination(nextDestination);
    } catch (err) {
      setConfirmError(err instanceof Error ? err.message : 'Could not save the destination choice. Try again.');
    } finally {
      setSaving(false);
    }
  };

  /** Saves this party's snorkel check-in, then shows the pixel checkmark before returning to the numbered list. */
  const confirmPartyFromDetail = async () => {
    if (!selectedParty || !activeDestination || maloloStageLocked || maloloSyncBlocked || savingRef.current || selectedPartyCheckedIn) return;
    savingRef.current = true;
    setSaving(true);
    setConfirmError('');
    try {
      const confirmedAt = new Date().toISOString();
      await updatePartyDestinationCheckIn(selectedParty, activeDestination, selectedParty.passengerCount, checkIn?.startedBy ?? '');
      setParties((prev) =>
        prev.map((party) =>
          party.nodeId === selectedParty.nodeId
            ? {
                ...party,
                destinationCheckIns: {
                  ...party.destinationCheckIns,
                  [activeDestination]: { returned: party.passengerCount, checkedInAt: confirmedAt, checkedInBy: checkIn?.startedBy ?? '' },
                },
              }
            : party,
        ),
      );
      setSelectedPartyId(null);
    } catch (err) {
      void reloadLatest();
      setConfirmError(err instanceof Error ? err.message : 'Could not save this check-in. The latest shared manifest has been reloaded.');
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const renderStageAction = () => (
    awaitingDestinationChoice ? (
      <section className="mb-4 rounded-2xl border p-4" style={{ borderColor: GOOD, background: `${GOOD}0D` }}>
        <p className="text-sm font-black" style={{ color: GOOD }}>Destination 1 complete</p>
        <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Choose the destination plan for this trip.</p>
        <button type="button" onClick={() => void chooseDestinationPlan('two_destinations')} disabled={saving || maloloSyncBlocked} className="mt-4 min-h-12 w-full rounded-xl px-4 text-sm font-black text-white disabled:opacity-40" style={{ background: ACCENT }}>
          {isMaloloSequence ? 'Continue to Destination 2' : 'Continue to check in second destination'}
        </button>
        <button type="button" onClick={() => void chooseDestinationPlan('one_destination')} disabled={saving || maloloSyncBlocked} className="mt-2 min-h-12 w-full rounded-xl border px-4 text-sm font-black disabled:opacity-40" style={{ borderColor: GOOD, background: '#FFFFFF', color: GOOD }}>
          {isMaloloSequence ? 'Only One Destination Today' : 'Only one destination today'}
        </button>
      </section>
    ) : activeStageComplete ? (
      <button type="button" onClick={onDone} className="manifest-checkin-complete mb-4 w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-green-800">Check-In Complete ✓<span className="mt-1 block text-sm font-bold">Open party-number Guest Tabs</span></button>
    ) : isFinalSnorkelPage ? (
      <div className="mb-4 grid w-full grid-cols-1 gap-3 sm:grid-cols-2">
        <button type="button" onClick={() => { const previousStage = navigationStages[navigationStages.indexOf(activeDestination) - 1]; if (previousStage) { setConfirmError(''); setActiveDestination(previousStage); } }} disabled={navigationStages.indexOf(activeDestination) <= 0 || saving} className="min-h-14 w-full rounded-xl border-2 px-5 text-base font-black active:scale-[0.99] disabled:opacity-40" style={{ borderColor: INK, background: '#FBF7EF', color: INK }}>BACK</button>
        <button type="button" onClick={() => void finishSnorkelManifest()} disabled={!canFinishSnorkel || saving || maloloSyncBlocked} className="manifest-finish-button min-h-[60px] w-full rounded-xl border-4 px-5 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg" style={{ borderColor: '#000000', background: '#CCFF00', color: '#000000', boxShadow: '0 3px 0 #000000' }}>{saving ? 'SAVING…' : 'Finish Check-In'}</button>
        <p className="sm:col-span-2 text-center text-sm font-semibold" style={{ color: INK_SOFT }}>Guest tabs open next. End the trip separately when the crew is ready to archive the Manifest.</p>
      </div>
    ) : (
      <button type="button" onClick={() => void confirmDestination()} disabled={!canCompleteStage || saving || maloloSyncBlocked || (isMaloloBoatStage && maloloOverCapacity) || (isMaloloSequence && (activeStageComplete || activeDestination !== firstOpenStage))} className={isShopStage || isMaloloBoatStage ? 'manifest-finish-button mb-4 min-h-[60px] w-full rounded-xl border-4 px-5 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg' : 'manifest-finish-button mb-4 min-h-[64px] w-full rounded-xl border-3 border-black px-5 py-3 text-xl font-black leading-tight disabled:opacity-40'} style={isShopStage || isMaloloBoatStage ? { borderColor: '#000000', background: '#CCFF00', color: '#000000', boxShadow: '0 3px 0 #000000' } : { background: canCompleteStage ? GOOD : MISSING }}>
        {saving ? 'Saving…' : 'Finish Check-In'}
      </button>
    )
  );

  if (loading) {
    return (
      <div className="flex-1 p-4">
        <div className="h-24 animate-pulse rounded-xl" style={{ background: '#F0F0F0' }} />
      </div>
    );
  }

  if (loadError || !checkIn) {
    return (
      <div className="flex-1 p-4">
        <div className="rounded-xl border border-red-200 bg-red-50 p-4">
          <p className="text-sm font-bold text-red-700">{loadError || 'This check-in could not be found.'}</p>
          <button onClick={onBack} className="mt-3 min-h-10 rounded-xl border border-red-300 px-4 text-xs font-bold text-red-700">
            Back
          </button>
        </div>
      </div>
    );
  }

  const isCompleted = checkIn.status === 'completed';
  const completedDestinations = navigationStages.filter((d) => checkIn.destinationCompletion[d]);
  const visibleDestinations = isCompleted ? completedDestinations : navigationStages;

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mb-4 rounded-xl border p-3" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-black" style={{ color: INK }}>
              {boat?.name ?? checkIn.boatId} · {TRIP_LABELS[checkIn.tripKey]}
            </p>
            <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>
              {formatDateDisplay(checkIn.tripDate)} · {isMaloloSequence ? nonTransferredParties.length : parties.length} parties · {isMaloloSequence ? maloloPassengerCount : checkIn.totalPassengers} passengers
            </p>
            {isMaloloSequence && transferredParties.length > 0 && (
              <div className="mt-2">
                <p className="text-xs font-black" style={{ color: INK }}>Transferred to Calypso: {transferredParties.length} {transferredParties.length === 1 ? 'party' : 'parties'} / {transferredPassengers} {transferredPassengers === 1 ? 'passenger' : 'passengers'}</p>
                <button type="button" onClick={() => setShowTransferredParties((visible) => !visible)} className="mt-1 min-h-11 rounded-lg border-2 px-3 text-xs font-black" style={{ borderColor: '#111111', background: '#FFFFFF', color: '#111111' }}>
                  {showTransferredParties ? 'Hide transferred parties' : 'View transferred parties'}
                </button>
                {showTransferredParties && <div className="mt-2 rounded-xl border-2 border-black bg-white p-3 text-black"><div className="space-y-2">{transferredParties.map((party) => <div key={party.nodeId ?? party.partyNumber} className="flex items-center justify-between gap-3 border-b border-black/10 pb-2 text-xs font-bold last:border-0 last:pb-0"><span className="min-w-0 truncate">Party {party.partyNumber} · {party.partyName}</span><span className="shrink-0">{party.passengerCount} {party.passengerCount === 1 ? 'passenger' : 'passengers'}</span></div>)}</div></div>}
              </div>
            )}
          </div>
          {checkIn.sourceFileUrl && (
            <button
              onClick={() => setShowManifestFile((v) => !v)}
              className="shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-bold"
              style={{ borderColor: ACCENT, color: ACCENT }}
            >
              {showManifestFile ? 'Hide manifest' : 'View manifest'}
            </button>
          )}
        </div>
        <button type="button" onClick={() => setShowCaptainsTabs(true)} className="mt-3 min-h-16 w-full rounded-xl border-2 px-4 text-left text-lg font-black active:scale-[0.99] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2" style={{ borderColor: '#B45309', background: '#FFFBEB', color: INK }}>Captain's Tabs →</button>
        {checkIn.boatId === 'calypso' && checkIn.sourceFiles.length >= 2 && checkIn.totalPassengers >= 149 && (
          <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-bold text-red-700">Manager review required: combined passenger total is {checkIn.totalPassengers}. Check the vessel’s approved capacity before boarding.</p>
        )}
        {maloloOverCapacity && (
          <p role="alert" className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-black text-red-700">Over capacity—resolve passenger assignments. Current count: {maloloPassengerCount} passengers. Limit: {MALOLO_MAX_PASSENGERS}.</p>
        )}
        {isMaloloSequence && (
          <p role="status" className="mt-3 rounded-lg border px-3 py-2 text-xs font-bold" style={{ borderColor: maloloSyncBlocked ? MISSING : GOOD, color: maloloSyncBlocked ? MISSING : GOOD }}>
            {maloloSyncBlocked ? 'Live sync stopped. Check your connection. Check-ins are paused until the shared manifest reconnects.' : 'Live sync on · Shop and boat are updating from the same manifest.'}
          </p>
        )}
        {showManifestFile && checkIn.sourceFileUrl && (
          <div className="mt-3">
            <ManifestFilePreview fileUrl={checkIn.sourceFileUrl} fileName={checkIn.sourceFileName} />
          </div>
        )}
        {checkIn.boatId === 'calypso' && (
          <CalypsoTransferImport
            checkInKey={checkInKey}
            onImported={(loaded) => {
              setCheckIn(loaded.checkIn);
              setParties(loaded.parties);
              setShowMissingOnly(false);
            }}
          />
        )}
      </div>

      {visibleDestinations.length > 1 && (
        <nav aria-label="Check-in stages" className="mb-4 flex gap-3 overflow-x-auto pb-2">
          {visibleDestinations.map((d) => {
            const done = Boolean(checkIn.destinationCompletion[d]);
            const earlyStage = isMaloloSequence && checkIn.destinations.indexOf(d) < 2;
            const active = !isCompleted && d === activeDestination;
            const stageLabel = isMaloloSequence && earlyStage ? d.toUpperCase() : d;
            return (
              <button
                key={d}
                type="button"
                aria-current={active ? 'page' : undefined}
                onClick={() => !isCompleted && (!awaitingDestinationChoice || earlyStage) && (!isMaloloSequence || done || d === firstOpenStage || earlyStage) && setActiveDestination(d)}
                disabled={isCompleted || (awaitingDestinationChoice && !earlyStage) || (isMaloloSequence && !done && d !== firstOpenStage && !earlyStage)}
                className="flex min-h-[76px] min-w-[156px] max-w-[280px] shrink-0 flex-col items-start justify-center rounded-xl border-2 px-4 py-3 text-left transition-colors focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-black disabled:cursor-not-allowed sm:min-w-[188px]"
                style={{
                  borderColor: active ? '#111111' : done ? GOOD : '#6B6258',
                  background: active ? '#111111' : '#FFFFFF',
                  color: active ? '#FFFFFF' : INK,
                  boxShadow: active ? '0 0 0 3px #F5C84C' : undefined,
                }}
              >
                <span className="text-[11px] font-black tracking-widest" style={{ color: active ? '#F5C84C' : done ? '#166534' : INK_SOFT }}>
                  {active ? 'CURRENT PAGE' : done ? '✓ COMPLETED' : 'CHECK-IN STAGE'}
                </span>
                <span className={active ? 'mt-1 text-[18px] font-black leading-tight sm:text-[20px]' : 'mt-1 text-[16px] font-bold leading-tight sm:text-[18px]'}>
                  {stageLabel}
                </span>
              </button>
            );
          })}
        </nav>
      )}

      {!isCompleted && <div className="sticky top-0 z-30">{renderStageAction()}</div>}

      {!isCompleted && (
        <div className="sticky top-0 z-20 mb-4">
          <ManifestPartySearch key={activeDestination} parties={activeParties} onSelect={selectSearchParty} />
        </div>
      )}

      {!isCompleted && (
        <h2 className="mb-4 text-[26px] font-black leading-tight sm:text-[32px]" style={{ color: INK }}>
          {isMaloloSequence && (isShopStage || isMaloloBoatStage) ? activeDestination.toUpperCase() : activeDestination}
        </h2>
      )}

      {isCompleted ? (
        <div className="rounded-2xl border p-5 text-center" style={{ borderColor: GOOD, background: `${GOOD}0D` }}>
          <p className="text-lg font-black" style={{ color: GOOD }}>
            Every passenger accounted for
          </p>
          <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>
            {completedDestinations.length} check-in stage{completedDestinations.length === 1 ? '' : 's'} confirmed. Check-in
            complete at {checkIn.completedAt ? formatHawaiiTime(checkIn.completedAt) : ''}.
          </p>
          <button type="button" onClick={onDone} className="mt-4 min-h-14 w-full rounded-xl border-2 px-5 text-base font-black focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2" style={{ borderColor: INK, background: '#FBF7EF', color: INK }}>Continue to final CLOSE / FINISH</button>
        </div>
      ) : (
        <>
          {isBoardingStage ? (
            <>
              <div
                className="mb-3 flex items-center justify-between gap-2 rounded-xl border p-3"
                style={{ borderColor: allAccounted ? GOOD : MISSING, background: allAccounted ? `${GOOD}0D` : `${MISSING}0D` }}
              >
                <div className="min-w-0">
                  <p className="truncate text-sm font-black" style={{ color: allAccounted ? GOOD : MISSING }}>
                    {activeDestination}
                  </p>
                  <p className="text-xs" style={{ color: INK_SOFT }}>
                    {totals.partiesCheckedIn} of {totals.partiesTotal} parties {isBoardingStage ? 'accounted for' : 'checked in'} · {totals.passengersCheckedIn} of{' '}
                    {totals.totalPassengers} active passengers
                  </p>
                </div>
                {!allAccounted && (
                  <span className="shrink-0 rounded-full px-3 py-1 text-xs font-black text-white" style={{ background: MISSING }}>
                    {totals.partiesMissing} missing
                  </span>
                )}
              </div>

              {isShopStage && (
                <p className="mb-3 text-xs font-semibold" style={{ color: INK_SOFT }}>
                  Parties not checked in at the shop remain unchecked at the boat. Confirm them separately when they board.
                </p>
              )}
              {isMaloloBoatStage && (
                <p className="mb-3 rounded-xl border px-3 py-2 text-sm font-bold" style={{ borderColor: BORDER, color: INK }}>
                  {nonTransferredParties.filter((party) => !party.noShow && isPartyCheckedIn(party, checkIn.destinations[0]) && !isPartyCheckedIn(party, checkIn.destinations[1])).length} checked in at shop · waiting to board
                </p>
              )}

              <button
                type="button"
                onClick={() => { setAddPartyError(''); setShowAddParty(true); }}
                className="mb-3 min-h-11 w-full rounded-xl border px-4 text-sm font-black"
                style={{ borderColor: '#111111', background: '#FBF7EF', color: '#111111' }}
              >
                + Add Party
              </button>

              {totals.partiesMissing > 0 && (
                <button
                  onClick={() => setShowMissingOnly((v) => !v)}
                  className="mb-3 min-h-9 rounded-full border px-3 text-xs font-bold"
                  style={{
                    borderColor: showMissingOnly ? MISSING : BORDER,
                    background: showMissingOnly ? `${MISSING}14` : '#fff',
                    color: showMissingOnly ? MISSING : INK_SOFT,
                  }}
                >
                  {showMissingOnly ? '✓ Showing missing parties only' : 'Show missing parties only'}
                </button>
              )}

              <div className="space-y-2">
                {activeParties
                  .filter((party) => !showMissingOnly || !(isPartyCheckedIn(party, activeDestination) || (isBoardingStage && Boolean(party.noShow))))
                  .map((party) => {
                    const checkedIn = isPartyCheckedIn(party, activeDestination);
                    const boatNoShow = isMaloloBoatStage && Boolean(party.noShow);
                    const shopNoShow = isMaloloBoatStage && party.maloloShopStatus === 'no_show';
                    const waitingFromShop = isMaloloBoatStage && !boatNoShow && !checkedIn && isPartyCheckedIn(party, checkIn.destinations[0]);
                    const cardBorder = boatNoShow ? MISSING : shopNoShow ? '#B45309' : waitingFromShop ? '#B45309' : checkedIn ? GOOD : BORDER;
                    const cardBackground = boatNoShow ? '#FEF2F2' : shopNoShow || waitingFromShop ? '#FEF3C7' : checkedIn ? `${GOOD}08` : '#fff';
                    const checkedInAt = checkedInAtFor(party, activeDestination);
                    const checkedInBy = party.destinationCheckIns[activeDestination]?.checkedInBy?.trim();
                    const tabPaid = Boolean(tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid);
                    return (
                      <div
                        key={party.nodeId ?? party.partyNumber}
                        ref={(element) => { if (element) partyCards.current.set(manifestPartyKey(party), element); else partyCards.current.delete(manifestPartyKey(party)); }}
                        className={isShopStage && !checkedIn ? 'manifest-party-status-tile flex flex-wrap items-center gap-3 rounded-xl border p-3 sm:flex-nowrap' : 'manifest-party-status-tile flex items-center gap-3 rounded-xl border p-3'}
                        style={{ borderColor: highlightedParty === manifestPartyKey(party) ? '#B45309' : cardBorder, background: cardBackground, boxShadow: highlightedParty === manifestPartyKey(party) ? '0 0 0 4px #F5C84C' : tabPaid ? '0 0 0 3px #0F766E' : undefined, scrollMarginTop: 128, transition: 'box-shadow 200ms ease-out, border-color 200ms ease-out' }}
                      >
                        <div className={isShopStage && !checkedIn ? 'min-w-0 flex-1 basis-full sm:basis-0' : 'min-w-0 flex-1'}>
                          <p className="truncate text-sm font-bold" style={{ color: INK }}>
                            Party {party.partyNumber} · {party.partyName} · {party.passengerCount}{' '}
                            {party.passengerCount === 1 ? 'passenger' : 'passengers'}
                          </p>
                          {tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid && <span className="inline-block rounded px-2 py-0.5 text-xs font-black" style={{ color: '#064E3B', background: '#C6F4E5' }}>PAID</span>}
                          <ManifestPartyCorrection checkInKey={checkInKey} party={party} onSaved={() => void reloadLatest()} />
                         {isFirstCheckIn && !isCompleted && (
                            <button
                              type="button"
                              onClick={() => setAdjustingPartyId(party.nodeId)}
                              className="mt-1.5 min-h-10 rounded-lg border px-3 text-xs font-black"
                              style={{ borderColor: '#111111', background: '#FBF7EF', color: '#111111' }}
                            >
                              Adjust Party Size
                            </button>
                          )}
                          {party.bookedCount > 0 && party.bookedCount !== party.passengerCount && (
                            <p className="mt-1 text-[11px] font-bold" style={{ color: '#B45309' }}>
                              Booked: {party.bookedCount} · Attending: {party.passengerCount}
                            </p>
                          )}
                          <p className="text-xs font-semibold" style={{ color: boatNoShow ? MISSING : checkedIn ? GOOD : shopNoShow || waitingFromShop ? '#92400E' : MISSING }}>
                            {boatNoShow
                              ? 'Boat no-show · not boarded'
                              : checkedIn
                                ? `✓ Checked in ${formatHawaiiTime(checkedInAt)}${checkedInBy ? ` by ${checkedInBy}` : ''}`
                                : shopNoShow ? 'No-show at Shop · still eligible to board'
                                : waitingFromShop ? 'Checked in at shop · waiting to board' : 'Not yet checked in'}
                          </p>
                          {isShopStage && (
                            <p className="text-xs" style={{ color: INK_SOFT }}>
                              Shop: {party.maloloShopStatus === 'no_show' ? 'No-Show at Shop' : checkedIn ? `checked in ${formatHawaiiTime(checkedInAt)}` : 'pending'} · Boat: {isPartyCheckedIn(party, checkIn.destinations[1]) ? `checked in ${formatHawaiiTime(checkedInAtFor(party, checkIn.destinations[1]))}` : 'pending'}
                            </p>
                          )}
                          {isMaloloBoatStage && (
                            <p className="text-xs" style={{ color: INK_SOFT }}>
                              {party.maloloShopStatus === 'no_show'
                                ? 'Shop: No-Show at Shop'
                                : isPartyCheckedIn(party, checkIn.destinations[0])
                                  ? `Shop: checked in ${formatHawaiiTime(checkedInAtFor(party, checkIn.destinations[0]))}`
                                  : 'Shop: pending'} · Boat: {boatNoShow ? 'No-Show' : checkedIn ? `confirmed on board ${formatHawaiiTime(checkedInAt)}` : 'pending'}
                            </p>
                          )}
                        </div>
                        <div className={isShopStage && !checkedIn ? 'w-full shrink-0 sm:w-48' : 'w-36 shrink-0'}>
                          {maloloStageLocked ? (
                            <span className="block rounded-lg border px-2 py-3 text-center text-xs font-bold" style={{ borderColor: BORDER, color: INK_SOFT }}>Stage closed</span>
                          ) : party.noShow && !isShopStage ? (
                            <NoShowControl
                              noShow={party.noShow}
                              partyNumber={party.partyNumber}
                              onConfirm={(outcome, otherReason) => confirmNoShow(party, outcome, otherReason)}
                              onUndo={() => undoNoShow(party)}
                            />
                          ) : checkedIn ? (
                            <button
                              onClick={() => void undoParty(party)}
                              aria-label={`Undo check-in for party ${party.partyNumber}`}
                              disabled={saving || maloloSyncBlocked}
                              className="min-h-11 w-full rounded-lg border px-3 text-xs font-bold disabled:opacity-40"
                              style={{ borderColor: BORDER, color: INK_SOFT }}
                            >
                              Undo
                            </button>
                          ) : (
                            <>
                              <button
                                onClick={() => void confirmParty(party)}
                                aria-label={`Confirm party ${party.partyNumber} ${isShopStage ? 'at shop' : 'aboard'}`}
                                disabled={saving || maloloSyncBlocked || (isMaloloBoatStage && maloloOverCapacity)}
                                className={isShopStage
                                  ? 'min-h-14 w-full whitespace-normal rounded-lg border-2 px-4 py-3 text-sm font-black leading-tight disabled:opacity-40'
                                  : 'min-h-11 w-full rounded-lg px-3 text-xs font-black text-white disabled:opacity-40'}
                                style={isShopStage ? { background: '#FBF7EF', borderColor: '#111111', color: '#111111' } : { background: ACCENT }}
                              >
                                {saving ? 'Saving…' : isShopStage ? 'Check In at Shop' : 'Confirm Aboard'}
                              </button>
                              {isShopStage && (party.maloloShopStatus === 'no_show' ? (
                                <button type="button" onClick={() => void setShopNoShow(party, false)} disabled={saving || maloloSyncBlocked} className="mt-2 min-h-11 w-full rounded-lg border-2 px-3 text-xs font-black disabled:opacity-40" style={{ borderColor: '#B45309', background: '#FFFBEB', color: '#92400E' }}>Undo Shop No-Show</button>
                              ) : (
                                <button type="button" onClick={() => void setShopNoShow(party, true)} disabled={saving || maloloSyncBlocked} className="mt-2 min-h-11 w-full rounded-lg border-2 px-3 text-xs font-black disabled:opacity-40" style={{ borderColor: '#B91C1C', background: '#FEE2E2', color: '#991B1B' }}>NO-SHOW AT SHOP</button>
                              ))}
                              {!isShopStage && (
                                <NoShowControl
                                  noShow={null}
                                  partyNumber={party.partyNumber}
                                  onConfirm={(outcome, otherReason) => confirmNoShow(party, outcome, otherReason)}
                                  onUndo={() => undoNoShow(party)}
                                />
                              )}
                            </>
                          )}
                          <PartyTabControl checkIn={checkIn} party={party} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
                        </div>
                      </div>
                    );
                  })}
                {showMissingOnly && totals.partiesMissing === 0 && (
                  <p className="py-4 text-center text-xs font-bold" style={{ color: GOOD }}>
                    Every party is checked in for {activeDestination}.
                  </p>
                )}
              </div>
            </>
          ) : (
            <>
              <div
                className="mb-3 rounded-2xl border p-4 text-center"
                style={{ borderColor: totals.partiesMissing > 0 ? MISSING : GOOD, background: '#FFFFFF' }}
              >
                <p className="truncate text-sm font-black" style={{ color: INK }}>{activeDestination}</p>
                <p className="mt-2 text-3xl font-black" style={{ color: totals.partiesMissing > 0 ? MISSING : GOOD }}>
                  {totals.partiesMissing} {totals.partiesMissing === 1 ? 'party' : 'parties'} waiting
                </p>
                <p className="mt-1 text-sm font-bold" style={{ color: INK_SOFT }}>
                  {totals.passengersMissing} {totals.passengersMissing === 1 ? 'passenger' : 'passengers'} still to check in
                </p>
                <p className="mt-2 text-xs font-black" style={{ color: GOOD }}>
                  {totals.partiesCheckedIn} of {totals.partiesTotal} parties on board
                </p>
              </div>

              <p className="mb-2 text-center text-xs font-bold" style={{ color: INK_SOFT }}>Tap your party number to check in</p>

              <div className="grid grid-cols-3 gap-3 sm:grid-cols-4">
                {activeParties.map((party) => {
                  const checkedIn = isPartyCheckedIn(party, activeDestination);
                  const tabPaid = Boolean(tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid);
                  return (
                    <div key={party.nodeId ?? party.partyNumber} ref={(element) => { if (element) partyCards.current.set(manifestPartyKey(party), element); else partyCards.current.delete(manifestPartyKey(party)); }} className="manifest-party-status-tile min-w-0" style={{ boxShadow: highlightedParty === manifestPartyKey(party) ? '0 0 0 4px #F5C84C' : undefined, scrollMarginTop: 128, borderRadius: 16 }}>
                      <button
                        type="button"
                        onClick={() => setSelectedPartyId(party.nodeId)}
                        disabled={maloloStageLocked}
                        aria-label={`Party ${party.partyNumber}, ${party.partyName}, ${checkedIn ? 'on board' : 'waiting to check in'}${tabPaid ? ', paid' : ''}`}
                        className="manifest-party-status-tile flex min-h-[104px] w-full flex-col items-center justify-center rounded-2xl border-2 px-2 py-3 transition-transform active:scale-95"
                        style={{ borderColor: checkedIn ? GOOD : INK, background: checkedIn ? `${GOOD}10` : '#FFFFFF', boxShadow: tabPaid ? '0 0 0 3px #0F766E' : undefined }}
                      >
                        <span className="text-3xl font-black" style={{ color: checkedIn ? GOOD : INK }}>{party.partyNumber}</span>
                        <span className="mt-1 w-full truncate text-center text-[11px] font-bold" style={{ color: INK_SOFT }}>{party.partyName}</span>
                        <span className="mt-0.5 text-[11px] font-black" style={{ color: checkedIn ? GOOD : INK }}>
                          {checkedIn ? 'ON BOARD ✓' : `${party.passengerCount} ${party.passengerCount === 1 ? 'person' : 'people'}`}
                        </span>
                        {tabPaid && <span className="mt-1 rounded px-2 py-0.5 text-[11px] font-black text-white" style={{ background: '#0F766E' }}>PAID</span>}
                      </button>
                      <PartyTabControl checkIn={checkIn} party={party} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
                    </div>
                  );
                })}
              </div>

              {activeParties.some((party) => party.noShow) && (
                <section className="mt-4 rounded-2xl border p-3" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
                  <p className="text-xs font-black" style={{ color: INK }}>Not on this stop (no-show)</p>
                  <div className="mt-2 flex flex-col gap-2">
                    {activeParties.filter((party) => party.noShow).map((party) => (
                      <div key={`no-show-${party.nodeId ?? party.partyNumber}`} className="flex items-center justify-between gap-2 rounded-xl border px-3 py-2" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
                        <p className="min-w-0 truncate text-xs font-bold" style={{ color: INK_SOFT }}>Party {party.partyNumber} · {party.partyName}</p>
                        <button
                          type="button"
                          onClick={() => void undoNoShow(party)}
                          className="min-h-10 shrink-0 rounded-lg border px-2.5 text-xs font-bold"
                          style={{ borderColor: BORDER, color: INK }}
                        >
                          Undo no-show
                        </button>
                      </div>
                    ))}
                  </div>
                </section>
              )}
            </>
          )}

          {confirmError && <p className="mt-2 text-xs font-semibold text-red-600">{confirmError}</p>}

        </>
      )}

      {showCaptainsTabs && <CaptainsTabsScreen checkIn={checkIn} parties={isMaloloSequence ? activeParties : parties} onFinishTrip={async () => { setShowCaptainsTabs(false); onBack(); }} onBack={() => setShowCaptainsTabs(false)} />}

      {selectedParty ? (
        <div
          className="fixed inset-0 z-[10150] flex flex-col"
          style={{ background: '#FFFFFF' }}
          role="dialog"
          aria-modal="true"
          aria-label={`Party ${selectedParty.partyNumber} check-in`}
        >
          {selectedPartyCheckedIn ? (
            <div className="flex flex-1 flex-col items-center justify-center px-6 text-center">
              <p className="mt-6 text-2xl font-black" style={{ color: INK }}>Party {selectedParty.partyNumber} is on board</p>
              <p className="mt-2 text-sm font-bold" style={{ color: INK_SOFT }}>
                Checked in at {formatHawaiiTime(checkedInAtFor(selectedParty, activeDestination))}
              </p>
              <div className="mt-10 w-full max-w-md">
                <button
                  type="button"
                  onClick={() => { setConfirmError(''); setSelectedPartyId(null); }}
                  className="min-h-14 w-full rounded-2xl bg-black text-lg font-black text-white active:scale-[0.98]"
                >
                  Go Back
                </button>
                <button
                  type="button"
                  onClick={() => void undoParty(selectedParty)}
                  disabled={saving}
                  className="mt-3 min-h-12 w-full rounded-2xl border-2 border-black text-base font-black disabled:opacity-40"
                  style={{ color: INK, background: '#FFFFFF' }}
                >
                  Undo check-in
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col justify-center overflow-y-auto px-6 py-8">
              <div className="mx-auto w-full max-w-md text-center">
                <p className="text-xs font-black uppercase" style={{ color: INK_SOFT }}>{activeDestination}</p>
                <p className="mt-3 text-6xl font-black" style={{ color: INK }}>{selectedParty.partyNumber}</p>
                <p className="mt-2 truncate text-xl font-black" style={{ color: INK }}>{selectedParty.partyName}</p>
                <p className="mt-1 text-sm font-bold" style={{ color: INK_SOFT }}>
                  {selectedParty.passengerCount} {selectedParty.passengerCount === 1 ? 'person' : 'people'} expected
                </p>
                <p className="mt-10 text-2xl font-black" style={{ color: INK }}>Is everyone in this party back on board?</p>
                {confirmError ? <p className="mt-3 text-xs font-bold" style={{ color: MISSING }}>{confirmError}</p> : null}
                <button
                  type="button"
                  onClick={() => void confirmPartyFromDetail()}
                  disabled={saving}
                  className="mt-10 min-h-16 w-full rounded-2xl bg-black text-xl font-black text-white active:scale-[0.98] disabled:opacity-40"
                >
                  {saving ? 'Saving…' : 'Confirm All On Board'}
                </button>
                <button
                  type="button"
                  onClick={() => { setConfirmError(''); setSelectedPartyId(null); }}
                  className="mt-3 min-h-12 w-full rounded-2xl border-2 border-black text-base font-black active:scale-[0.98]"
                  style={{ color: INK, background: '#FFFFFF' }}
                >
                  Go Back
                </button>
              </div>
            </div>
          )}
        </div>
      ) : null}

      {showAddParty ? (
        <div className="fixed inset-0 z-[10100] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <form
            onSubmit={(event) => { event.preventDefault(); void saveNewParty(); }}
            className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl"
            style={{ borderColor: '#111111', background: '#FBF7EF', color: '#111111' }}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-lg font-black">Add Party</h2>
                <p className="mt-1 text-xs" style={{ color: '#3F3A34' }}>{isMaloloSequence ? 'This party starts unchecked at the shop, boat, and both snorkel destinations.' : 'This party starts unchecked at Boarding and both snorkel destinations.'}</p>
              </div>
              <button
                type="button"
                onClick={() => setShowAddParty(false)}
                aria-label="Close Add Party form"
                className="min-h-11 min-w-11 rounded-xl border text-lg font-black"
                style={{ borderColor: '#111111', color: '#111111' }}
              >
                ×
              </button>
            </div>

            <label className="mt-5 block text-xs font-black">
              Party name
              <input
                value={newPartyName}
                onChange={(event) => setNewPartyName(event.target.value)}
                autoComplete="name"
                required
                placeholder="Guest or group name"
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: '#111111', color: '#111111' }}
              />
            </label>

            <label className="mt-4 block text-xs font-black">
              Number of passengers
              <input
                type="number"
                min="1"
                step="1"
                inputMode="numeric"
                value={newPassengerCount}
                onChange={(event) => setNewPassengerCount(event.target.value)}
                required
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: '#111111', color: '#111111' }}
              />
            </label>

            <label className="mt-4 block text-xs font-black">
              FareHarbor booking number <span className="font-semibold" style={{ color: '#5F594F' }}>(if available)</span>
              <input
                value={newBookingNumber}
                onChange={(event) => setNewBookingNumber(event.target.value)}
                autoComplete="off"
                placeholder="Optional"
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: '#111111', color: '#111111' }}
              />
            </label>

            {addPartyError ? <p className="mt-3 text-xs font-bold text-red-700">{addPartyError}</p> : null}
            <button
              type="submit"
              disabled={addingParty}
              className="mt-5 min-h-12 w-full rounded-xl bg-black text-sm font-black text-white disabled:opacity-40"
            >
              {addingParty ? 'Saving party…' : 'Save Party'}
            </button>
          </form>
        </div>
      ) : null}

      {adjustingPartyId && checkIn && (() => {
        const target = parties.find((p) => p.nodeId === adjustingPartyId);
        if (!target) return null;
        return (
          <AdjustPartySizeModal
            checkInKey={checkInKey}
            party={target}
            adjustedBy={checkIn.startedBy}
            onSaved={(updated) => {
              setParties((prev) => prev.map((entry) => entry.nodeId === updated.nodeId ? updated : entry));
              if (checkIn.nodeId && updated.nodeId) {
                const newTotal = passengerTotalForManifest(checkIn, parties, { nodeId: updated.nodeId, passengerCount: updated.passengerCount });
                setCheckIn({ ...checkIn, totalPassengers: newTotal });
              }
              setAdjustingPartyId(null);
            }}
            onClose={() => setAdjustingPartyId(null)}
          />
        );
      })()}
    </div>
  );
}
