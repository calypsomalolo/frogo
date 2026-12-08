import { useEffect, useMemo, useRef, useState } from 'react';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { ManifestFilePreview } from './ManifestFilePreview';
import { ManifestPartySearch, manifestPartyKey } from './ManifestPartySearch';
import { ManifestDestinationCheckIn } from './ManifestDestinationCheckIn';
import { AdjustPartySizeModal } from './AdjustPartySizeModal';
import { PartyTabControl, usePartyTabRows } from './PartyTab';
import { tabFromRows } from '@/lib/manifestTabs';
import { charterMessage } from '@/lib/charterRecovery';
import {
  restoreMissingCharterPassengers,
  addCharterPassenger,
  confirmCharterPartyOnBoard,
  undoCharterPartyBoarding,
  moveCharterPassengers,
  createCharterGroupWithPassengers,
  createEmptyCharterGroup,
  removeCharterGroup,
  updateCharterPassengerName,
  markDestinationComplete,
  formatHawaiiTime,
  type ManifestCheckIn,
  type ManifestParty,
} from '@/lib/manifestCheckins';

const INK = '#111111';
const INK_SOFT = '#4B5563';
const BORDER = '#E5E5E5';
const ACCENT = '#111111';
const GOOD = '#16A34A';
const MISSING = '#DC2626';
const PAPER = '#FBF7EF';

export function CharterManifestCheckIn({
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
  const [phase, setPhase] = useState<'boarding' | 'destinations'>('boarding');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showManifestFile, setShowManifestFile] = useState(false);
  const [selectedPartyId, setSelectedPartyId] = useState<string | null>(null);
  const [movePassengerId, setMovePassengerId] = useState<string | null>(null);
  const [splitPassengerId, setSplitPassengerId] = useState<string | null>(null);
  const [splitGroupName, setSplitGroupName] = useState('');
  const [editPassengerId, setEditPassengerId] = useState<string | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editLastName, setEditLastName] = useState('');
  const [addPassengerOpen, setAddPassengerOpen] = useState(false);
  const [newPassengerName, setNewPassengerName] = useState('');
  const [newPassengerTargetId, setNewPassengerTargetId] = useState('');
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const [searchSelection, setSearchSelection] = useState<{ key: string; token: number } | null>(null);
  const [highlightedParty, setHighlightedParty] = useState<string | null>(null);
  const partyCards = useRef(new Map<string, HTMLDivElement>());
 const [adjustingPartyId, setAdjustingPartyId] = useState<string | null>(null);
  const reloadBusy = useRef(false);

  useEffect(() => {
    if (!searchSelection) return;
    const frame = window.requestAnimationFrame(() => partyCards.current.get(searchSelection.key)?.scrollIntoView({ behavior: 'smooth', block: 'center' }));
    setHighlightedParty(searchSelection.key);
    const timer = window.setTimeout(() => setHighlightedParty(null), 2400);
    return () => { window.cancelAnimationFrame(frame); window.clearTimeout(timer); };
  }, [searchSelection]);

  const reload = async () => {
    if (reloadBusy.current) return;
    reloadBusy.current = true;
    try {
      const loaded = await restoreMissingCharterPassengers(checkInKey);
      setCheckIn(loaded.checkIn);
      setParties(loaded.parties);
      setLoadError('');
    } catch (err) {
      setLoadError(charterMessage(err, 'Reconciling charter passengers'));
    } finally { reloadBusy.current = false; }
  };

  useEffect(() => {
    let cancelled = false;
    restoreMissingCharterPassengers(checkInKey)
      .then((loaded) => {
        if (cancelled) return;
        setCheckIn(loaded.checkIn);
        setParties(loaded.parties);
        setLoadError('');
      })
      .catch((err) => {
        if (!cancelled) setLoadError(charterMessage(err, 'Reconciling charter passengers'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [checkInKey]);

  useEffect(() => {
    const refreshWhenVisible = () => { if (document.visibilityState === 'visible') void reload(); };
    const interval = window.setInterval(refreshWhenVisible, 1000);
    document.addEventListener('visibilitychange', refreshWhenVisible);
    return () => { window.clearInterval(interval); document.removeEventListener('visibilitychange', refreshWhenVisible); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [checkInKey]);

  const boat = checkIn ? BOATS.find((b) => b.id === checkIn.boatId) : undefined;
  const boardingStage = checkIn?.destinations[0] ?? 'Boarding';
  const selectedParty = selectedPartyId ? parties.find((party) => party.nodeId === selectedPartyId) ?? null : null;
  const movePassenger = movePassengerId
    ? parties.find((party) => party.passengerNames.some((passenger) => passenger.passengerId === movePassengerId)) ?? null
    : null;

  const isGroupOnBoard = (party: ManifestParty): boolean =>
    party.passengerCount > 0 && (party.destinationCheckIns[boardingStage]?.returned ?? 0) >= party.passengerCount;

  const totals = useMemo(() => {
    const groupsTotal = parties.length;
    const groupsOnBoard = parties.filter((party) => isGroupOnBoard(party)).length;
    const passengersTotal = parties.reduce((sum, party) => sum + party.passengerNames.length, 0);
    return { groupsTotal, groupsOnBoard, passengersTotal };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parties, boardingStage]);

  const savedPassengerIds = parties.flatMap((party) => party.passengerNames.map((person) => person.passengerId));
  const reviewedPassengerIds = checkIn?.reviewedPassengers.map((person) => person.passengerId) ?? [];
  const hasMembershipMismatch = savedPassengerIds.length !== reviewedPassengerIds.length || new Set(savedPassengerIds).size !== savedPassengerIds.length || reviewedPassengerIds.some((id) => !savedPassengerIds.includes(id));
  const hasEmptyGroups = parties.some((party) => party.partyNumber === 0 && party.passengerNames.length === 0);
  const allGroupsOnBoard = parties.length > 0 && !hasMembershipMismatch && !hasEmptyGroups && parties.every((party) => isGroupOnBoard(party));

  const confirmGroup = async (party: ManifestParty) => {
    if (!checkIn || party.partyNumber > 0) return;
    setSaving(true);
    setError('');
    try {
      await confirmCharterPartyOnBoard(checkIn.checkInKey, party, checkIn.startedBy);
      await reload();
      setSelectedPartyId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not confirm this group. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const undoBoarding = async (party: ManifestParty) => {
    if (!checkIn) return;
    setSaving(true);
    setError('');
    try {
      await undoCharterPartyBoarding(checkIn.checkInKey, party);
      await reload();
      setSelectedPartyId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not undo this boarding. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const finishBoarding = async () => {
    if (!checkIn || !allGroupsOnBoard) return;
    setSaving(true);
    setError('');
    try {
      await markDestinationComplete(checkIn, boardingStage);
      await reload();
      setSelectedPartyId(null);
      setPhase('destinations');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not finish boarding. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveMove = async (targetNodeId: string) => {
    if (!checkIn || !movePassengerId) return;
    setSaving(true);
    setError('');
    try {
      await moveCharterPassengers(checkIn.checkInKey, [{ passengerId: movePassengerId, toGroupNodeId: targetNodeId }], checkIn.startedBy);
      await reload();
      setMovePassengerId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not move this passenger. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveSplit = async () => {
    if (!checkIn || !splitPassengerId) return;
    setSaving(true);
    setError('');
    try {
      await createCharterGroupWithPassengers(checkIn.checkInKey, splitGroupName, [splitPassengerId], checkIn.startedBy);
      await reload();
      setSplitPassengerId(null);
      setSplitGroupName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the new group. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveEditName = async () => {
    if (!checkIn || !editPassengerId) return;
    setSaving(true);
    setError('');
    try {
      await updateCharterPassengerName(checkIn.checkInKey, editPassengerId, editFullName, editLastName, checkIn.startedBy);
      await reload();
      setEditPassengerId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save this name. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveNewPassenger = async () => {
    if (!checkIn) return;
    setSaving(true);
    setError('');
    try {
      await addCharterPassenger(checkIn.checkInKey, newPassengerName, checkIn.startedBy, newPassengerTargetId);
      await reload();
      setAddPassengerOpen(false);
      setNewPassengerName('');
      setNewPassengerTargetId('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add this passenger. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const saveNewGroup = async () => {
    if (!checkIn) return;
    setSaving(true);
    setError('');
    try {
      await createEmptyCharterGroup(checkIn.checkInKey, newGroupName, checkIn.startedBy);
      await reload();
      setNewGroupOpen(false);
      setNewGroupName('');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create this group. Try again.');
    } finally {
      setSaving(false);
    }
  };

  const removeGroup = async (party: ManifestParty) => {
    if (!checkIn) return;
    setSaving(true);
    setError('');
    try {
      await removeCharterGroup(checkIn.checkInKey, party);
      await reload();
      setSelectedPartyId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not remove this group. Try again.');
    } finally {
      setSaving(false);
    }
  };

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
          <p className="text-sm font-bold text-red-700">{loadError || 'This charter could not be found.'}</p>
          <button onClick={() => { setLoading(true); setLoadError(''); void restoreMissingCharterPassengers(checkInKey).then((loaded) => { setCheckIn(loaded.checkIn); setParties(loaded.parties); }).catch((err) => setLoadError(charterMessage(err, 'Reconciling charter passengers'))).finally(() => setLoading(false)); }} className="mt-3 mr-2 min-h-11 rounded-xl border border-red-300 px-4 text-xs font-bold text-red-700">Retry reconciliation</button>
          <button onClick={onBack} className="mt-3 min-h-11 rounded-xl border border-red-300 px-4 text-xs font-bold text-red-700">
            Back
          </button>
        </div>
      </div>
    );
  }

  if (phase === 'destinations') {
    return (
      <ManifestDestinationCheckIn
        checkInKey={checkInKey}
        onDone={onDone}
        onBack={() => {
          void reload();
          setPhase('boarding');
        }}
      />
    );
  }

  const unnumberedGroups = parties.filter((party) => party.partyNumber === 0 && party.nodeId !== selectedPartyId);

  return (
    <div className="flex-1 overflow-y-auto p-4">
      <div className="mb-4 rounded-xl border p-3" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-black" style={{ color: INK }}>
              {boat?.name ?? checkIn.boatId} · Private Charter
            </p>
            <p className="mt-0.5 text-xs font-bold" style={{ color: INK_SOFT }}>
              {checkIn.charterName || 'Private Charter'}
            </p>
            <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>
              {formatDateDisplay(checkIn.tripDate)} · {totals.groupsTotal} groups · {totals.passengersTotal} passengers
            </p>
          </div>
          {checkIn.sourceFileUrl && (
            <button
              onClick={() => setShowManifestFile((v) => !v)}
              className="shrink-0 rounded-lg border px-2.5 py-1.5 text-xs font-bold"
              style={{ borderColor: ACCENT, color: ACCENT }}
            >
              {showManifestFile ? 'Hide document' : 'View document'}
            </button>
          )}
        </div>
        {showManifestFile && checkIn.sourceFileUrl && (
          <div className="mt-3">
            <ManifestFilePreview fileUrl={checkIn.sourceFileUrl} fileName={checkIn.sourceFileName} />
          </div>
        )}
      </div>

      {hasMembershipMismatch && <div role="alert" className="mb-3 rounded-xl border border-red-300 p-3 text-xs font-bold" style={{ background: PAPER, color: INK }}>
        Passenger reconciliation is incomplete. Boarding is paused; retry from this screen. Existing check-ins have not been changed.
        <button type="button" onClick={() => void reload()} className="mt-2 min-h-11 rounded-lg border px-3 text-xs font-black" style={{ background: '#FFFFFF', borderColor: INK, color: INK }}>Retry reconciliation</button>
      </div>}

      {checkIn.destinationCompletion[boardingStage] ? (
        <button type="button" onClick={onDone} className="manifest-checkin-complete sticky top-0 z-30 mb-4 w-full cursor-pointer text-left focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-green-800">Check-In Complete ✓<span className="mt-1 block text-sm font-bold">Open party-number Guest Tabs</span></button>
      ) : (
        <button
          type="button"
          onClick={() => void finishBoarding()}
          disabled={!allGroupsOnBoard || saving}
          className="manifest-finish-button sticky top-0 z-30 mb-4 min-h-[60px] w-full rounded-xl border-4 px-4 py-3 text-base font-black leading-tight shadow-md transition-transform active:scale-[0.99] disabled:opacity-40 sm:min-h-[68px] sm:text-lg"
          style={{ borderColor: allGroupsOnBoard ? '#000000' : '#991B1B', background: allGroupsOnBoard ? '#CCFF00' : '#FCA5A5', color: '#000000', boxShadow: allGroupsOnBoard ? '0 3px 0 #000000' : '0 4px 0 #7F1D1D' }}
        >
          {saving ? 'Finishing…' : 'Finish Check-In'}
        </button>
      )}

      <div className="sticky top-0 z-20 mb-3">
        <ManifestPartySearch parties={parties} onSelect={(party) => setSearchSelection((previous) => ({ key: manifestPartyKey(party), token: (previous?.token ?? 0) + 1 }))} />
      </div>

      <div
        className="mb-3 flex items-center justify-between gap-2 rounded-xl border p-3"
        style={{ borderColor: allGroupsOnBoard ? GOOD : MISSING, background: allGroupsOnBoard ? `${GOOD}0D` : `${MISSING}0D` }}
      >
        <div className="min-w-0">
          <p className="truncate text-sm font-black" style={{ color: allGroupsOnBoard ? GOOD : MISSING }}>
            Boarding
          </p>
          <p className="text-xs" style={{ color: INK_SOFT }}>
            {totals.groupsOnBoard} of {totals.groupsTotal} groups on board
          </p>
        </div>
        {!allGroupsOnBoard && (
          <span className="shrink-0 rounded-full px-3 py-1 text-xs font-black text-white" style={{ background: MISSING }}>
            {totals.groupsTotal - totals.groupsOnBoard} waiting
          </span>
        )}
      </div>

      <p className="mb-2 text-center text-xs font-bold" style={{ color: INK_SOFT }}>
        Confirm each group aboard to assign its party number, in boarding order
      </p>

      <div className="space-y-2">
        {parties.map((party) => {
          const numbered = party.partyNumber > 0;
          const onBoard = isGroupOnBoard(party);
          const boardingRecord = party.destinationCheckIns[boardingStage];
          const tabPaid = Boolean(tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid);
          return (
            <div
              key={party.nodeId ?? party.partyNumber}
              ref={(element) => { if (element) partyCards.current.set(manifestPartyKey(party), element); else partyCards.current.delete(manifestPartyKey(party)); }}
              className="manifest-party-status-tile rounded-2xl border-2 p-3"
              style={{ borderColor: highlightedParty === manifestPartyKey(party) ? '#B45309' : numbered ? GOOD : INK, background: numbered ? `${GOOD}10` : '#FFFFFF', boxShadow: highlightedParty === manifestPartyKey(party) ? '0 0 0 4px #F5C84C' : tabPaid ? '0 0 0 3px #0F766E' : undefined, scrollMarginTop: 128, transition: 'box-shadow 200ms ease-out, border-color 200ms ease-out' }}
            >
              <button type="button" onClick={() => setSelectedPartyId(party.nodeId)} className="manifest-party-status-tile w-full text-left">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-2xl font-black" style={{ color: numbered ? GOOD : INK }}>
                    {numbered ? party.partyNumber : '-'}
                  </span>
                  {tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid && <span className="rounded px-2 py-1 text-xs font-black text-white" style={{ background: '#0F766E' }}>PAID</span>}
                  <span className="rounded-full px-2.5 py-1 text-xs font-black" style={{ background: numbered ? `${GOOD}1F` : '#F0F0F0', color: numbered ? GOOD : INK_SOFT }}>
                    {party.passengerCount} {party.passengerCount === 1 ? 'person' : 'people'}
                  </span>
                </div>
                <p className="mt-1 truncate text-sm font-black" style={{ color: INK }}>{party.partyName}</p>
                <p className="mt-0.5 truncate text-xs font-semibold" style={{ color: INK_SOFT }}>
                  {party.passengerNames.length > 0 ? party.passengerNames.map((p) => p.fullName).join(' · ') : 'Empty group'}
                </p>
                {numbered && onBoard && (
                  <p className="mt-1 text-xs font-black" style={{ color: GOOD }}>
                    ✓ On board at {boardingRecord ? formatHawaiiTime(boardingRecord.checkedInAt) : ''}
                  </p>
                )}
              </button>
              <PartyTabControl checkIn={checkIn} party={party} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
             {phase === 'boarding' && (
                <button
                  type="button"
                  onClick={() => setAdjustingPartyId(party.nodeId)}
                  className="mt-2 min-h-10 w-full rounded-lg border px-3 text-xs font-black"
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
              {!numbered && (
                <div className="mt-2 flex gap-2">
                  <button
                    onClick={() => void confirmGroup(party)}
                    disabled={saving || party.passengerCount === 0}
                    className="min-h-11 flex-1 rounded-xl border px-3 text-sm font-black disabled:opacity-70"
                    style={{ background: '#FFFDF9', borderColor: INK, color: INK }}
                  >
                    Confirm On Board
                  </button>
                  {party.passengerCount === 0 && (
                    <button
                      onClick={() => void removeGroup(party)}
                      disabled={saving}
                      className="min-h-11 rounded-xl border px-3 text-xs font-bold disabled:opacity-40"
                      style={{ borderColor: BORDER, color: INK_SOFT }}
                    >
                      Remove
                    </button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-3 flex gap-2">
        <button
          onClick={() => { setNewPassengerTargetId(''); setAddPassengerOpen(true); }}
          className="min-h-11 flex-1 rounded-xl border px-3 text-sm font-black"
          style={{ borderColor: ACCENT, background: PAPER, color: ACCENT }}
        >
          + Add Passenger
        </button>
        <button
          onClick={() => { setNewGroupName(''); setNewGroupOpen(true); }}
          className="min-h-11 flex-1 rounded-xl border px-3 text-sm font-black"
          style={{ borderColor: ACCENT, background: PAPER, color: ACCENT }}
        >
          + New Group
        </button>
      </div>

      {error && <p className="mt-3 text-xs font-semibold text-red-600">{error}</p>}

      {selectedParty && (
        <div
          className="fixed inset-0 z-[10150] flex flex-col"
          style={{ background: '#FFFFFF' }}
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedParty.partyName} group`}
        >
          <div className="flex shrink-0 items-center justify-between border-b px-4 py-2.5" style={{ borderColor: BORDER }}>
            <p className="min-w-0 truncate text-sm font-black" style={{ color: INK }}>
              {selectedParty.partyNumber > 0 ? `Party ${selectedParty.partyNumber}` : 'Group'} · {selectedParty.partyName}
            </p>
            <button
              onClick={() => { setError(''); setSelectedPartyId(null); }}
              aria-label="Close group"
              className="min-h-11 min-w-11 rounded-xl border text-lg font-black"
              style={{ borderColor: BORDER, color: INK }}
            >
              ×
            </button>
          </div>

          <div className="flex-1 overflow-y-auto p-4">
            {selectedParty.partyNumber > 0 ? (
              <div className="rounded-2xl border p-4 text-center" style={{ borderColor: GOOD, background: `${GOOD}0D` }}>
                <p className="text-sm font-black" style={{ color: GOOD }}>
                  Party {selectedParty.partyNumber} on board
                </p>
                <p className="mt-1 text-xs font-bold" style={{ color: INK_SOFT }}>
                  Boarded at {selectedParty.destinationCheckIns[boardingStage] ? formatHawaiiTime(selectedParty.destinationCheckIns[boardingStage].checkedInAt) : ''}
                </p>
                <button
                  onClick={() => void undoBoarding(selectedParty)}
                  disabled={saving}
                  className="mt-3 min-h-11 rounded-xl border px-4 text-xs font-bold disabled:opacity-40"
                  style={{ borderColor: BORDER, color: INK }}
                >
                  Undo boarding
                </button>
              </div>
            ) : (
              <p className="mb-2 text-xs font-semibold" style={{ color: INK_SOFT }}>
                Tap a passenger to move them to another group, start a new group with them, or correct their name.
              </p>
            )}

            <div className="mt-3 space-y-2">
              {selectedParty.passengerNames.map((passenger) => (
                <div key={passenger.passengerId} className="flex flex-wrap items-center gap-2 rounded-xl border p-2.5" style={{ borderColor: BORDER, background: PAPER }}>
                  <span className="min-w-0 flex-1 truncate text-sm font-bold" style={{ color: INK }}>{passenger.fullName}</span>
                  {selectedParty.partyNumber === 0 && (
                    <>
                      <button
                        onClick={() => { setEditPassengerId(passenger.passengerId); setEditFullName(passenger.fullName); setEditLastName(passenger.lastName); }}
                        className="min-h-10 rounded-lg border px-2.5 text-xs font-bold"
                        style={{ borderColor: BORDER, color: INK }}
                      >
                        Correct name
                      </button>
                      <button
                        onClick={() => setMovePassengerId(passenger.passengerId)}
                        className="min-h-10 rounded-lg border px-2.5 text-xs font-bold"
                        style={{ borderColor: ACCENT, color: ACCENT }}
                      >
                        Move
                      </button>
                      <button
                        onClick={() => { setSplitPassengerId(passenger.passengerId); setSplitGroupName(''); }}
                        className="min-h-10 rounded-lg border px-2.5 text-xs font-bold"
                        style={{ borderColor: ACCENT, color: ACCENT }}
                      >
                        New group
                      </button>
                    </>
                  )}
                </div>
              ))}
              {selectedParty.passengerNames.length === 0 && (
                <p className="py-3 text-center text-xs font-bold" style={{ color: INK_SOFT }}>
                  This group has no passengers yet. Move a passenger here from another group.
                </p>
              )}
            </div>

            {selectedParty.partyNumber === 0 && (
              <>
                <button
                  onClick={() => { setNewPassengerName(''); setNewPassengerTargetId(selectedParty.nodeId ?? ''); setAddPassengerOpen(true); }}
                  className="mt-3 min-h-11 w-full rounded-xl border border-dashed text-xs font-bold"
                  style={{ borderColor: ACCENT, color: ACCENT }}
                >
                  + Add a passenger to this group
                </button>
                <button
                  onClick={() => void confirmGroup(selectedParty)}
                  disabled={saving || selectedParty.passengerCount === 0}
                  className="mt-3 min-h-12 w-full rounded-xl border text-sm font-black disabled:opacity-70"
                  style={{ background: '#FFFDF9', borderColor: INK, color: INK }}
                >
                  Confirm This Group On Board
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {movePassengerId && (
        <div className="fixed inset-0 z-[10160] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <div className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl" style={{ borderColor: ACCENT, background: PAPER }}>
            <p className="text-sm font-black" style={{ color: INK }}>
              Move {movePassenger ? movePassenger.passengerNames.find((p) => p.passengerId === movePassengerId)?.fullName ?? 'passenger' : 'passenger'} to…
            </p>
            <div className="mt-3 space-y-2">
              {unnumberedGroups.length === 0 && (
                <p className="text-xs font-semibold" style={{ color: INK_SOFT }}>
                  Every other group is already on board. Create a new group instead.
                </p>
              )}
              {unnumberedGroups.map((group) => (
                <button
                  key={group.nodeId}
                  onClick={() => void saveMove(group.nodeId ?? '')}
                  disabled={saving}
                  className="min-h-11 w-full rounded-xl border bg-white px-3 text-left text-sm font-bold disabled:opacity-40"
                  style={{ borderColor: BORDER, color: INK }}
                >
                  {group.partyName} · {group.passengerCount} {group.passengerCount === 1 ? 'person' : 'people'}
                </button>
              ))}
            </div>
            <button
              onClick={() => setMovePassengerId(null)}
              className="mt-3 min-h-11 w-full rounded-xl border text-sm font-bold"
              style={{ borderColor: BORDER, color: INK }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {splitPassengerId && (
        <div className="fixed inset-0 z-[10160] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <div className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl" style={{ borderColor: ACCENT, background: PAPER }}>
            <p className="text-sm font-black" style={{ color: INK }}>Start a new group with this passenger</p>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>The passenger leaves their current group, so they can only ever be checked in once.</p>
            <label className="mt-4 block text-xs font-black">
              New group name
              <input
                value={splitGroupName}
                onChange={(e) => setSplitGroupName(e.target.value)}
                placeholder="e.g. Johnson family"
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              />
            </label>
            <button
              onClick={() => void saveSplit()}
              disabled={saving || !splitGroupName.trim()}
              className="mt-4 min-h-12 w-full rounded-xl bg-black text-sm font-black text-white disabled:opacity-40"
            >
              Create Group
            </button>
            <button
              onClick={() => setSplitPassengerId(null)}
              className="mt-2 min-h-11 w-full rounded-xl border text-sm font-bold"
              style={{ borderColor: BORDER, color: INK }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {editPassengerId && (
        <div className="fixed inset-0 z-[10160] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <div className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl" style={{ borderColor: ACCENT, background: PAPER }}>
            <p className="text-sm font-black" style={{ color: INK }}>Correct this passenger's name</p>
            <label className="mt-4 block text-xs font-black">
              Full name
              <input
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              />
            </label>
            <label className="mt-3 block text-xs font-black">
              Last name
              <input
                value={editLastName}
                onChange={(e) => setEditLastName(e.target.value)}
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              />
            </label>
            <button
              onClick={() => void saveEditName()}
              disabled={saving || !editFullName.trim()}
              className="mt-4 min-h-12 w-full rounded-xl bg-black text-sm font-black text-white disabled:opacity-40"
            >
              Save Name
            </button>
            <button
              onClick={() => setEditPassengerId(null)}
              className="mt-2 min-h-11 w-full rounded-xl border text-sm font-bold"
              style={{ borderColor: BORDER, color: INK }}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {addPassengerOpen && (
        <div className="fixed inset-0 z-[10160] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <form
            onSubmit={(event) => { event.preventDefault(); void saveNewPassenger(); }}
            className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl"
            style={{ borderColor: ACCENT, background: PAPER }}
          >
            <p className="text-sm font-black" style={{ color: INK }}>Add a missing passenger</p>
            <label className="mt-4 block text-xs font-black">
              Passenger name
              <input
                value={newPassengerName}
                onChange={(e) => setNewPassengerName(e.target.value)}
                placeholder="Full name"
                required
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              />
            </label>
            <label className="mt-3 block text-xs font-black">
              Add to group
              <select
                value={newPassengerTargetId}
                onChange={(e) => setNewPassengerTargetId(e.target.value)}
                required
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              >
                <option value="" disabled>
                  Choose a group not yet on board
                </option>
                {parties.filter((party) => party.partyNumber === 0).map((party) => (
                  <option key={party.nodeId ?? party.partyName} value={party.nodeId ?? ''}>
                    {party.partyName} · {party.passengerCount} {party.passengerCount === 1 ? 'person' : 'people'}
                  </option>
                ))}
              </select>
            </label>
            {parties.filter((party) => party.partyNumber === 0).length === 0 && (
              <p className="mt-2 text-xs font-semibold text-red-600">Every group is already on board. Undo a boarding or create a new group first.</p>
            )}
            <button
              type="submit"
              disabled={saving || !newPassengerName.trim() || !newPassengerTargetId}
              className="mt-4 min-h-12 w-full rounded-xl bg-black text-sm font-black text-white disabled:opacity-40"
            >
              Add Passenger
            </button>
            <button
              type="button"
              onClick={() => setAddPassengerOpen(false)}
              className="mt-2 min-h-11 w-full rounded-xl border text-sm font-bold"
              style={{ borderColor: BORDER, color: INK }}
            >
              Cancel
            </button>
          </form>
        </div>
      )}

      {newGroupOpen && (
        <div className="fixed inset-0 z-[10160] flex items-end bg-black/45 sm:items-center sm:justify-center sm:p-6">
          <form
            onSubmit={(event) => { event.preventDefault(); void saveNewGroup(); }}
            className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl"
            style={{ borderColor: ACCENT, background: PAPER }}
          >
            <p className="text-sm font-black" style={{ color: INK }}>New empty group</p>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>Create it, then move passengers into it from their groups.</p>
            <label className="mt-4 block text-xs font-black">
              Group name
              <input
                value={newGroupName}
                onChange={(e) => setNewGroupName(e.target.value)}
                placeholder="e.g. Extended family"
                required
                className="mt-1.5 min-h-11 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: ACCENT, color: INK }}
              />
            </label>
            <button
              type="submit"
              disabled={saving || !newGroupName.trim()}
              className="mt-4 min-h-12 w-full rounded-xl bg-black text-sm font-black text-white disabled:opacity-40"
            >
              Create Group
            </button>
            <button
              type="button"
              onClick={() => setNewGroupOpen(false)}
              className="mt-2 min-h-11 w-full rounded-xl border text-sm font-bold"
              style={{ borderColor: BORDER, color: INK }}
            >
              Cancel
            </button>
          </form>
        </div>
      )}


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
              if (checkIn.nodeId) {
                const newTotal = parties.reduce((sum, entry) => sum + (entry.nodeId === updated.nodeId ? updated.passengerCount : entry.passengerCount), 0);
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
