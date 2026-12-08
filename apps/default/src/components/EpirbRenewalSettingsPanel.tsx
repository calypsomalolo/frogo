import { useState } from 'react';
import { Check, RotateCcw, Settings2 } from 'lucide-react';
import { useEpirbRenewalSettings, DEFAULT_RENEWAL_ADVANCE_DAYS } from '@/stores/epirbRenewalSettingsStore';

/**
 * Small, self-contained control for the EPIRB registration renewal notice
 * windows (defaults 90/60/30 days before expiry). Kept out of the way so the
 * maintence surface stays simple; only the operator who opens this panel sees it.
 */
export function EpirbRenewalSettingsPanel() {
  const advanceDays = useEpirbRenewalSettings((s) => s.advanceDays);
  const setAdvanceDays = useEpirbRenewalSettings((s) => s.setAdvanceDays);
  const resetAdvanceDays = useEpirbRenewalSettings((s) => s.resetAdvanceDays);

  const [draft, setDraft] = useState<string[]>(advanceDays.map(String));
  const [open, setOpen] = useState(false);
  const [message, setMessage] = useState('');

  const dirty = draft.filter(Boolean).length !== advanceDays.length
    || draft.filter(Boolean).some((d) => !advanceDays.includes(Number(d)));

  function save() {
    const parsed = draft
      .map((d) => Number(d))
      .filter((n) => Number.isFinite(n) && n > 0);
    if (parsed.length === 0) {
      setMessage('Enter at least one number of days, each greater than zero.');
      return;
    }
    setAdvanceDays(parsed);
    setDraft(parsed.map(String));
    setMessage('Saved. Renewal reminders will use these windows after the next refresh.');
  }

  function reset() {
    resetAdvanceDays();
    setDraft(DEFAULT_RENEWAL_ADVANCE_DAYS.map(String));
    setMessage('Reset to the default 90/60/30-day windows.');
  }

  function setDraftAt(index: number, value: string) {
    setDraft((current) => {
      const next = [...current];
      next[index] = value;
      return next;
    });
  }

  return <section className="rounded-2xl bg-white p-4 shadow-sm ring-1 ring-black/5">
    <button type="button" onClick={() => setOpen((value) => !value)} className="flex min-h-11 w-full items-center justify-between text-left">
      <span><span className="flex items-center gap-2 text-sm font-black text-black"><Settings2 size={17} /> EPIRB renewal reminders</span><span className="mt-1 block text-xs text-gray-500">Notices before each registration expires, in days</span></span>
      <span className="text-xs font-black text-gray-500">{open ? 'Close' : 'Configure'}</span>
    </button>
    {open && <div className="mt-4 grid gap-3 border-t border-gray-100 pt-4">
      <div className="grid gap-3 sm:grid-cols-3">
        {[0, 1, 2].map((index) => (
          <label key={index} className="text-xs font-black text-gray-700">Window {index + 1}, days
            <input type="number" min="1" step="1" value={draft[index] ?? ''} onChange={(event) => setDraftAt(index, event.target.value)} className="mt-1 min-h-11 w-full rounded-xl bg-gray-50 px-3 text-sm font-bold" />
          </label>
        ))}
      </div>
      <p className="text-xs font-semibold text-gray-500">Leave a window blank to remove it. Windows are ordered largest to smallest automatically.</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={save} disabled={!dirty && advanceDays.length === draft.filter(Boolean).length} className="flex min-h-11 items-center gap-2 rounded-xl bg-black px-4 text-sm font-black text-white disabled:opacity-50"><Check size={16} />Save</button>
        <button type="button" onClick={reset} className="flex min-h-11 items-center gap-2 rounded-xl bg-gray-100 px-4 text-sm font-black text-gray-700"><RotateCcw size={16} />Reset defaults</button>
        {message && <p className="text-xs font-bold text-gray-600">{message}</p>}
      </div>
      <p className="text-xs font-semibold text-gray-500">Currently: {advanceDays.join(' / ')} days before expiry.</p>
    </div>}
  </section>;
}
