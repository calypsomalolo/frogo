import { useEffect, useState } from 'react';
import { adjustPartySize, formatHawaiiTime, type ManifestParty, type PartyAdjustment } from '@/lib/manifestCheckins';

const PAPER = '#FBF7EF';
const INK = '#111111';
const INK_SOFT = '#5F594F';
const BORDER = '#D1D5DB';

/**
 * Party-size adjustment popup. Shown on each party's first check-in stage.
 * Preserves the original booked count separately, records who adjusted and
 * when in Hawaii time, and for named-passenger manifests lets crew select
 * who is not attending instead of deleting names or guessing.
 */
export function AdjustPartySizeModal({
  checkInKey,
  party,
  adjustedBy,
  onSaved,
  onClose,
}: {
  checkInKey: string;
  party: ManifestParty;
  adjustedBy: string;
  onSaved: (updated: ManifestParty) => void;
  onClose: () => void;
}) {
  const originalBooked = party.bookedCount > 0 ? party.bookedCount : party.passengerCount;
  const [attending, setAttending] = useState(party.passengerCount);
  const [nonAttending, setNonAttending] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const hasNamedPassengers = party.passengerNames.length > 0;

  useEffect(() => {
    if (!hasNamedPassengers) return;
    const attendingNames = party.passengerNames
      .filter((p) => !nonAttending.has(p.passengerId))
      .length;
    if (attendingNames !== attending) {
      setAttending(attendingNames);
    }
  }, [nonAttending, hasNamedPassengers, party.passengerNames, attending]);

  const togglePassenger = (passengerId: string) => {
    setNonAttending((prev) => {
      const next = new Set(prev);
      if (next.has(passengerId)) next.delete(passengerId);
      else next.add(passengerId);
      return next;
    });
  };

  const decrement = () => {
    if (hasNamedPassengers) return;
    setAttending((v) => Math.max(0, v - 1));
  };

  const increment = () => {
    if (hasNamedPassengers) return;
    setAttending((v) => Math.min(originalBooked + 10, v + 1));
  };

  const handleNumberChange = (value: string) => {
    if (hasNamedPassengers) return;
    const parsed = parseInt(value, 10);
    if (Number.isNaN(parsed)) {
      setAttending(0);
    } else {
      setAttending(Math.max(0, Math.min(999, parsed)));
    }
  };

  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError('');

    const names = hasNamedPassengers
      ? party.passengerNames.filter((p) => nonAttending.has(p.passengerId)).map((p) => p.fullName)
      : [];

    try {
      const updated = await adjustPartySize(checkInKey, party, attending, adjustedBy, names);
      onSaved(updated);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the adjustment. Refresh and try again.');
    } finally {
      setSaving(false);
    }
  };

  const previousAdjustment: PartyAdjustment | null = party.adjustment;

  return (
    <div
      className="fixed inset-0 z-[10200] flex items-end sm:items-center sm:justify-center sm:p-6"
      style={{ background: 'rgba(0,0,0,0.45)' }}
      role="dialog"
      aria-modal="true"
      aria-label="Adjust party size"
    >
      <div
        className="w-full rounded-t-3xl border p-5 sm:max-w-md sm:rounded-3xl"
        style={{ borderColor: BORDER, background: PAPER, color: INK }}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black" style={{ color: INK }}>Adjust Party Size</h2>
            <p className="mt-0.5 text-xs font-semibold" style={{ color: INK_SOFT }}>
              Party {party.partyNumber} · {party.partyName}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close adjust party size"
            className="min-h-11 min-w-11 rounded-xl border text-lg font-black"
            style={{ borderColor: BORDER, color: INK }}
          >
            ×
          </button>
        </div>

        <div className="mt-4 rounded-xl border px-4 py-3" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
          <p className="text-xs font-bold" style={{ color: INK_SOFT }}>Original booked count</p>
          <p className="text-3xl font-black" style={{ color: INK }}>{originalBooked}</p>
        </div>

        {previousAdjustment && (
          <div className="mt-2 rounded-xl border px-4 py-2.5" style={{ borderColor: '#B45309', background: '#FFFBEB' }}>
            <p className="text-xs font-bold" style={{ color: '#92400E' }}>
              Last adjusted to {previousAdjustment.attendingCount} at {formatHawaiiTime(previousAdjustment.adjustedAt)} by {previousAdjustment.adjustedBy || 'crew'}
            </p>
            {previousAdjustment.nonAttendingNames.length > 0 && (
              <p className="mt-0.5 text-[11px] font-semibold" style={{ color: '#78350F' }}>
                Not attending: {previousAdjustment.nonAttendingNames.join(', ')}
              </p>
            )}
          </div>
        )}

        <div className="mt-4">
          <p className="text-xs font-black" style={{ color: INK }}>Actual guests attending</p>

          {hasNamedPassengers ? (
            <div className="mt-2 space-y-1.5">
              <p className="text-[11px] font-semibold" style={{ color: INK_SOFT }}>
                Tap the names of guests who are NOT attending
              </p>
              {party.passengerNames.map((passenger) => {
                const isNotAttending = nonAttending.has(passenger.passengerId);
                return (
                  <button
                    key={passenger.passengerId}
                    type="button"
                    onClick={() => togglePassenger(passenger.passengerId)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-xl border px-3 text-left text-sm font-semibold transition-colors"
                    style={{
                      borderColor: isNotAttending ? '#DC2626' : BORDER,
                      background: isNotAttending ? '#FEF2F2' : '#FFFFFF',
                      color: isNotAttending ? '#DC2626' : INK,
                    }}
                  >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full border text-xs font-black" style={{ borderColor: isNotAttending ? '#DC2626' : BORDER, color: isNotAttending ? '#DC2626' : INK_SOFT }}>
                      {isNotAttending ? '✕' : ''}
                    </span>
                    <span className="min-w-0 truncate">{passenger.fullName}</span>
                  </button>
                );
              })}
              <div className="mt-2 rounded-lg border px-3 py-2" style={{ borderColor: BORDER, background: '#FFFFFF' }}>
                <p className="text-sm font-black" style={{ color: INK }}>
                  {attending} of {party.passengerNames.length} attending
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-2 flex items-center gap-3">
              <button
                type="button"
                onClick={decrement}
                disabled={attending <= 0 || saving}
                aria-label="Decrease attending count"
                className="flex min-h-14 min-w-14 items-center justify-center rounded-2xl border-2 text-2xl font-black disabled:opacity-30"
                style={{ borderColor: INK, color: INK, background: '#FFFFFF' }}
              >
                −
              </button>
              <input
                type="number"
                min={0}
                max={999}
                inputMode="numeric"
                value={attending}
                onChange={(e) => handleNumberChange(e.target.value)}
                disabled={saving}
                aria-label="Actual guests attending"
                className="min-h-14 w-20 rounded-2xl border-2 px-2 text-center text-2xl font-black disabled:opacity-40"
                style={{ borderColor: INK, color: INK, background: '#FFFFFF' }}
              />
              <button
                type="button"
                onClick={increment}
                disabled={saving}
                aria-label="Increase attending count"
                className="flex min-h-14 min-w-14 items-center justify-center rounded-2xl border-2 text-2xl font-black disabled:opacity-30"
                style={{ borderColor: INK, color: INK, background: '#FFFFFF' }}
              >
                +
              </button>
            </div>
          )}
        </div>

        {attending === 0 && (
          <div className="mt-3 rounded-xl border px-3 py-2.5" style={{ borderColor: '#B45309', background: '#FFFBEB' }}>
            <p className="text-xs font-bold" style={{ color: '#92400E' }}>
              A count of zero will be recorded as an adjustment. Use the No Show control on this party for the formal no-show process.
            </p>
          </div>
        )}

        {error ? <p role="alert" className="mt-3 text-xs font-bold text-red-700">{error}</p> : null}

        <div className="mt-5 flex gap-2">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-12 flex-1 rounded-xl border text-sm font-bold disabled:opacity-40"
            style={{ borderColor: BORDER, color: INK }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || attending === party.passengerCount}
            className="min-h-12 flex-1 rounded-xl text-sm font-black text-white disabled:opacity-40"
            style={{ background: INK }}
          >
            {saving ? 'Saving…' : 'Save'}
          </button>
        </div>

        {adjustedBy && (
          <p className="mt-2 text-center text-[10px] font-semibold" style={{ color: INK_SOFT }}>
            Adjusted by {adjustedBy}
          </p>
        )}
      </div>
    </div>
  );
}
