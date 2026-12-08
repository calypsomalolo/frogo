import { useState } from 'react';
import { formatHawaiiTime, type ManifestNoShow, type NoShowContactOutcome } from '@/lib/manifestCheckins';

const OUTCOMES: NoShowContactOutcome[] = [
  'Called party',
  'Left a message',
  'Spoke to passenger; confirmed they will not attend',
  'Other',
];

export function NoShowControl({
  noShow,
  partyNumber,
  onConfirm,
  onUndo,
}: {
  noShow: ManifestNoShow | null;
  partyNumber: number;
  onConfirm: (outcome: NoShowContactOutcome, otherReason?: string) => Promise<void>;
  onUndo: () => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [outcome, setOutcome] = useState<NoShowContactOutcome | ''>('');
  const [otherReason, setOtherReason] = useState('');
  const [saving, setSaving] = useState(false);
  const needsOtherReason = outcome === 'Other';
  const canConfirm = Boolean(outcome) && (!needsOtherReason || Boolean(otherReason.trim())) && !saving;

  const confirm = async () => {
    if (!canConfirm) return;
    setSaving(true);
    try {
      await onConfirm(outcome as NoShowContactOutcome, otherReason.trim());
      setOpen(false);
      setOutcome('');
      setOtherReason('');
    } finally {
      setSaving(false);
    }
  };

  const undo = async () => {
    if (saving) return;
    setSaving(true);
    try {
      await onUndo();
    } finally {
      setSaving(false);
    }
  };

  if (noShow) {
    const recorder = noShow.recordedBy ? ` by ${noShow.recordedBy}` : '';
    return (
      <div className="mt-2 rounded-xl border p-2.5" style={{ borderColor: '#B45309', background: '#FFFBEB' }}>
        <p className="text-xs font-black" style={{ color: '#92400E' }}>No Show</p>
        <p className="mt-0.5 text-[11px] font-semibold" style={{ color: '#78350F' }}>{noShow.outcome}</p>
        {noShow.otherReason ? <p className="mt-0.5 text-[11px] font-semibold" style={{ color: '#78350F' }}>Reason: {noShow.otherReason}</p> : null}
        <p className="mt-0.5 text-[11px]" style={{ color: '#92400E' }}>{formatHawaiiTime(noShow.recordedAt)}{recorder}</p>
        <button
          type="button"
          onClick={() => void undo()}
          disabled={saving}
          className="mt-2 min-h-10 w-full rounded-lg border px-3 text-xs font-black disabled:opacity-50"
          style={{ borderColor: '#B45309', color: '#92400E', background: '#FFFFFF' }}
        >
          {saving ? 'Restoring…' : 'Undo No Show'}
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2">
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-controls={`no-show-${partyNumber}`}
        className="min-h-10 w-full rounded-lg border px-3 text-xs font-black"
        style={{ borderColor: '#B45309', color: '#92400E', background: '#FFFBEB' }}
      >
        No Show
      </button>
      {open ? (
        <div id={`no-show-${partyNumber}`} className="mt-2 rounded-xl border p-2.5" style={{ borderColor: '#FCD34D', background: '#FFFBEB' }}>
          <label className="block text-[11px] font-bold" style={{ color: '#78350F' }}>
            Contact outcome
            <select
              value={outcome}
              onChange={(event) => {
                const nextOutcome = event.target.value as NoShowContactOutcome | '';
                setOutcome(nextOutcome);
                if (nextOutcome !== 'Other') setOtherReason('');
              }}
              className="manifest-field mt-1 min-h-11 w-full rounded-lg border px-2 text-xs font-semibold"
              style={{ borderColor: '#D6A95C', color: '#111111', backgroundColor: '#FFFDF9', colorScheme: 'light' }}
            >
              <option value="">Select an outcome</option>
              {OUTCOMES.map((item) => <option key={item} value={item}>{item}</option>)}
            </select>
          </label>
          {needsOtherReason ? (
            <label className="mt-2 block text-[11px] font-bold" style={{ color: '#111111' }}>
              No-show reason
              <input
                value={otherReason}
                onChange={(event) => setOtherReason(event.target.value)}
                autoComplete="off"
                required
                placeholder="Enter the reason"
                className="mt-1 min-h-11 w-full rounded-lg border px-2 text-xs font-semibold"
                style={{ borderColor: '#111111', color: '#111111', background: '#FBF7EF' }}
              />
            </label>
          ) : null}
          <button
            type="button"
            disabled={!canConfirm}
            onClick={() => void confirm()}
            className="mt-2 min-h-10 w-full rounded-lg px-3 text-xs font-black text-white disabled:opacity-40"
            style={{ background: '#B45309' }}
          >
            {saving ? 'Saving…' : 'Confirm No Show'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
