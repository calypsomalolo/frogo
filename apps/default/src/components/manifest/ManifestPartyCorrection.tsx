import { useEffect, useState } from 'react';
import { correctManifestParty, type ManifestParty } from '@/lib/manifestCheckins';

export function ManifestPartyCorrection({ checkInKey, party, onSaved }: { checkInKey: string; party: ManifestParty; onSaved: () => void }) {
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState(party.partyName);
  const [count, setCount] = useState(String(party.passengerCount));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!editing) { setName(party.partyName); setCount(String(party.passengerCount)); }
  }, [party.partyName, party.passengerCount, editing]);

  const save = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    setError('');
    try {
      await correctManifestParty(checkInKey, party, name, Number(count));
      setEditing(false);
      onSaved();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not save the correction. Refresh and try again.');
      onSaved();
    } finally { setSaving(false); }
  };

  if (!editing) return <button type="button" onClick={() => { setError(''); setEditing(true); }} className="min-h-11 rounded-lg border border-[#6B7280] px-3 text-xs font-bold text-[#111111]">Correct party</button>;

  return <form onSubmit={(event) => void save(event)} className="mt-2 flex flex-wrap items-end gap-2 rounded-xl border border-[#D1D5DB] bg-white p-2">
    <label className="min-w-32 flex-1 text-xs font-bold text-[#111111]">Party name<input value={name} onChange={(event) => setName(event.target.value)} required className="mt-1 min-h-11 w-full rounded-lg border border-[#6B7280] px-2 text-sm" /></label>
    <label className="w-24 text-xs font-bold text-[#111111]">Guests<input type="number" min="1" step="1" value={count} onChange={(event) => setCount(event.target.value)} required className="mt-1 min-h-11 w-full rounded-lg border border-[#6B7280] px-2 text-sm" /></label>
    <button type="submit" disabled={saving} className="min-h-11 rounded-lg bg-[#111111] px-3 text-xs font-bold text-white disabled:opacity-50">{saving ? 'Saving…' : 'Save'}</button>
    <button type="button" onClick={() => { setEditing(false); setError(''); }} disabled={saving} className="min-h-11 rounded-lg border border-[#6B7280] px-3 text-xs font-bold">Cancel</button>
    {error && <p role="alert" className="w-full text-xs font-bold text-red-700">{error}</p>}
  </form>;
}
