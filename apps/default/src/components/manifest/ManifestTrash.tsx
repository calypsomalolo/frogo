import { useMemo, useState } from 'react';
import { BOATS, formatDateDisplay } from '@/stores/logbookStore';
import { verifyManagerPasscode } from '@/lib/managerPasscode';
import { TRIP_LABELS, type CombinedManifestSession, type ManifestCheckIn } from '@/lib/manifestCheckins';

const PAPER = '#FBF7EF';
const SURFACE = '#FFFDF9';
const INK = '#22201D';
const INK_SOFT = '#5F594F';
const HAIRLINE = 'rgba(34,32,29,0.12)';
const RUST = '#8F4526';
const GOOD = '#16A34A';

type TrashTarget =
  | { kind: 'manifest'; value: ManifestCheckIn }
  | { kind: 'combined'; value: CombinedManifestSession };

function manifestBoatName(checkIn: ManifestCheckIn): string {
  return BOATS.find((boat) => boat.id === checkIn.boatId)?.name ?? checkIn.boatId.toUpperCase();
}

function targetDetails(target: TrashTarget): { name: string; boat: string; date: string; needsManager: boolean; note: string } {
  if (target.kind === 'manifest') {
    const checkIn = target.value;
    return {
      name: checkIn.sourceFileName || `${TRIP_LABELS[checkIn.tripKey]} manifest`,
      boat: manifestBoatName(checkIn),
      date: formatDateDisplay(checkIn.tripDate),
      needsManager: checkIn.status === 'checkingin',
      note: 'The manifest and its check-in history move to Trash. Party records stay attached for restoration.',
    };
  }
  return {
    name: 'Combined manifest view',
    boat: `${target.value.sourceCheckInKeys.length} source boats`,
    date: formatDateDisplay(target.value.tripDate),
    needsManager: false,
    note: 'Only this combined view moves to Trash. Source boat manifests and their check-ins stay untouched.',
  };
}

export function ManifestDeleteDialog({
  target,
  onClose,
  onConfirm,
}: {
  target: TrashTarget;
  onClose: () => void;
  onConfirm: (managerName: string) => Promise<void>;
}) {
  const details = targetDetails(target);
  const [managerName, setManagerName] = useState('');
  const [passcode, setPasscode] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const managerRequired = details.needsManager;
  const managerReady = !managerRequired || (managerName.trim().length > 0 && passcode.length === 4);

  const deleteManifest = async () => {
    if (!managerReady || saving) return;
    setSaving(true);
    setError('');
    try {
      if (managerRequired) {
        const valid = await verifyManagerPasscode(passcode);
        if (!valid) {
          setError('Manager passcode was not accepted. The active check-in stays available.');
          setSaving(false);
          return;
        }
      }
      await onConfirm(managerName.trim() || 'Crew');
      onClose();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'This manifest could not be moved to Trash.');
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[11000] flex items-end bg-black/50 sm:items-center sm:justify-center sm:p-6" role="dialog" aria-modal="true" aria-label="Delete manifest confirmation">
      <section className="w-full max-w-md rounded-t-3xl p-5 sm:rounded-3xl" style={{ background: PAPER }}>
        <p className="text-xs font-black uppercase tracking-wide" style={{ color: RUST }}>Move to Trash</p>
        <h2 className="mt-1 text-lg font-black" style={{ color: INK }}>Delete this manifest?</h2>
        <dl className="mt-4 space-y-2 rounded-2xl border p-4 text-sm" style={{ background: SURFACE, borderColor: HAIRLINE }}>
          <div><dt className="text-[11px] font-bold uppercase" style={{ color: INK_SOFT }}>Manifest</dt><dd className="mt-0.5 font-black" style={{ color: INK }}>{details.name}</dd></div>
          <div><dt className="text-[11px] font-bold uppercase" style={{ color: INK_SOFT }}>Boat</dt><dd className="mt-0.5 font-semibold" style={{ color: INK }}>{details.boat}</dd></div>
          <div><dt className="text-[11px] font-bold uppercase" style={{ color: INK_SOFT }}>Trip date</dt><dd className="mt-0.5 font-semibold" style={{ color: INK }}>{details.date}</dd></div>
        </dl>
        <p className="mt-3 text-xs leading-5" style={{ color: INK_SOFT }}>{details.note}</p>

        {managerRequired ? (
          <div className="mt-4 rounded-2xl border p-4" style={{ borderColor: `${RUST}66`, background: `${RUST}0A` }}>
            <p className="text-sm font-black" style={{ color: RUST }}>Manager confirmation required</p>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>This manifest is currently being checked in. Enter your manager name and passcode before moving it to Trash.</p>
            <label className="mt-3 block text-xs font-bold" style={{ color: INK_SOFT }}>Manager name
              <input value={managerName} onChange={(event) => setManagerName(event.target.value)} autoComplete="name" className="mt-1 min-h-11 w-full rounded-xl border bg-white px-3 text-sm" style={{ borderColor: HAIRLINE, color: INK }} />
            </label>
            <label className="mt-3 block text-xs font-bold" style={{ color: INK_SOFT }}>Manager passcode
              <input value={passcode} onChange={(event) => setPasscode(event.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code" className="mt-1 min-h-11 w-full rounded-xl border bg-white px-3 text-sm tracking-[0.35em]" style={{ borderColor: HAIRLINE, color: INK }} />
            </label>
          </div>
        ) : null}

        {error ? <p role="alert" className="mt-3 rounded-xl border px-3 py-2 text-xs font-bold" style={{ color: RUST, borderColor: `${RUST}55`, background: `${RUST}0A` }}>{error}</p> : null}
        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} disabled={saving} className="min-h-11 flex-1 rounded-xl border text-sm font-bold" style={{ borderColor: HAIRLINE, color: INK }}>Cancel</button>
          <button type="button" onClick={() => void deleteManifest()} disabled={!managerReady || saving} className="min-h-11 flex-1 rounded-xl text-sm font-black text-white disabled:opacity-40" style={{ background: RUST }}>{saving ? 'Moving…' : 'Delete Manifest'}</button>
        </div>
      </section>
    </div>
  );
}

export function ManifestTrashDialog({
  manifests,
  combinedSessions,
  onClose,
  onRestoreManifest,
  onRestoreCombined,
}: {
  manifests: ManifestCheckIn[];
  combinedSessions: CombinedManifestSession[];
  onClose: () => void;
  onRestoreManifest: (checkIn: ManifestCheckIn) => Promise<void>;
  onRestoreCombined: (session: CombinedManifestSession) => Promise<void>;
}) {
  const [passcode, setPasscode] = useState('');
  const [unlocked, setUnlocked] = useState(false);
  const [error, setError] = useState('');
  const [busyKey, setBusyKey] = useState('');
  const hasItems = manifests.length + combinedSessions.length > 0;
  const orderedManifests = useMemo(() => [...manifests].sort((a, b) => b.trashedAt.localeCompare(a.trashedAt)), [manifests]);

  const unlock = async () => {
    const valid = await verifyManagerPasscode(passcode);
    if (valid) { setUnlocked(true); setError(''); }
    else setError('Manager passcode was not accepted.');
  };

  const restore = async (key: string, action: () => Promise<void>) => {
    setBusyKey(key);
    setError('');
    try { await action(); }
    catch (caught) { setError(caught instanceof Error ? caught.message : 'Could not restore this manifest.'); }
    finally { setBusyKey(''); }
  };

  return (
    <div className="fixed inset-0 z-[10900] flex items-end bg-black/50 sm:items-center sm:justify-center sm:p-6" role="dialog" aria-modal="true" aria-label="Manifest Trash">
      <section className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-3xl p-5 sm:rounded-3xl" style={{ background: PAPER }}>
        <div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-wide" style={{ color: RUST }}>Manager area</p><h2 className="mt-1 text-lg font-black" style={{ color: INK }}>Manifest Trash</h2></div><button type="button" onClick={onClose} aria-label="Close Manifest Trash" className="min-h-11 min-w-11 rounded-xl text-lg font-bold" style={{ color: INK_SOFT }}>×</button></div>
        {!unlocked ? (
          <div className="mt-5 rounded-2xl border p-4" style={{ background: SURFACE, borderColor: HAIRLINE }}>
            <p className="text-sm font-bold" style={{ color: INK }}>Manager passcode required</p>
            <label className="mt-3 block text-xs font-bold" style={{ color: INK_SOFT }}>Passcode
              <input value={passcode} onChange={(event) => setPasscode(event.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" autoComplete="one-time-code" className="mt-1 min-h-11 w-full rounded-xl border bg-white px-3 text-sm tracking-[0.35em]" style={{ borderColor: HAIRLINE, color: INK }} />
            </label>
            {error ? <p role="alert" className="mt-2 text-xs font-bold" style={{ color: RUST }}>{error}</p> : null}
            <button type="button" onClick={() => void unlock()} disabled={passcode.length !== 4} className="mt-4 min-h-11 w-full rounded-xl text-sm font-black text-white disabled:opacity-40" style={{ background: INK }}>Open Trash</button>
          </div>
        ) : !hasItems ? (
          <p className="mt-6 rounded-2xl border p-5 text-center text-sm font-bold" style={{ background: SURFACE, borderColor: HAIRLINE, color: INK_SOFT }}>Trash is empty.</p>
        ) : (
          <div className="mt-5 space-y-3">
            {orderedManifests.map((checkIn) => <article key={checkIn.checkInKey} className="rounded-2xl border p-4" style={{ background: SURFACE, borderColor: HAIRLINE }}><p className="text-sm font-black" style={{ color: INK }}>{manifestBoatName(checkIn)} · {formatDateDisplay(checkIn.tripDate)}</p><p className="mt-1 text-xs" style={{ color: INK_SOFT }}>{checkIn.sourceFileName || TRIP_LABELS[checkIn.tripKey]} · moved by {checkIn.trashedBy || 'Crew'}</p><button type="button" disabled={busyKey === checkIn.checkInKey} onClick={() => void restore(checkIn.checkInKey, () => onRestoreManifest(checkIn))} className="mt-3 min-h-10 rounded-xl px-4 text-xs font-black text-white disabled:opacity-40" style={{ background: GOOD }}>{busyKey === checkIn.checkInKey ? 'Restoring…' : 'Restore manifest'}</button></article>)}
            {combinedSessions.map((session) => <article key={session.combinedKey} className="rounded-2xl border p-4" style={{ background: SURFACE, borderColor: HAIRLINE }}><p className="text-sm font-black" style={{ color: INK }}>Combined · {formatDateDisplay(session.tripDate)}</p><p className="mt-1 text-xs" style={{ color: INK_SOFT }}>{TRIP_LABELS[session.tripKey]} · {session.sourceCheckInKeys.length} source boats · moved by {session.trashedBy || 'Crew'}</p><button type="button" disabled={busyKey === session.combinedKey} onClick={() => void restore(session.combinedKey, () => onRestoreCombined(session))} className="mt-3 min-h-10 rounded-xl px-4 text-xs font-black text-white disabled:opacity-40" style={{ background: GOOD }}>{busyKey === session.combinedKey ? 'Restoring…' : 'Restore combined view'}</button></article>)}
            {error ? <p role="alert" className="rounded-xl border px-3 py-2 text-xs font-bold" style={{ color: RUST, borderColor: `${RUST}55`, background: `${RUST}0A` }}>{error}</p> : null}
          </div>
        )}
      </section>
    </div>
  );
}
