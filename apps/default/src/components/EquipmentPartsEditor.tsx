// Common Parts editor for one equipment record.
//
// A part is reference data only: a name, where it comes from and a link to order it
// by hand. Removing a part removes that entry from this list and nothing else - the
// equipment's maintenance records are separate and are never touched. Nothing is ever
// ordered from here.
import { useEffect, useState } from 'react';
import { Check, ExternalLink, Loader2, Pencil, Plus, Trash2 } from 'lucide-react';
import { newPartId, type EquipmentPart, type EquipmentRecord } from '@/lib/equipmentLibrary';

const input =
  'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 outline-none focus:border-gray-900';

const isLink = (value: string) => /^https?:\/\//i.test((value || '').trim());

const blank = (): EquipmentPart => ({
  id: newPartId(),
  name: '',
  manufacturer: '',
  partNumber: '',
  quantity: '',
  supplier: '',
  supplierUrl: '',
  orderUrl: '',
  notes: '',
});

function PartForm({
  draft,
  onChange,
  onSave,
  onCancel,
  saving,
  error,
}: {
  draft: EquipmentPart;
  onChange: (next: EquipmentPart) => void;
  onSave: () => void;
  onCancel: () => void;
  saving: boolean;
  error: string;
}) {
  const set = (changes: Partial<EquipmentPart>) => onChange({ ...draft, ...changes });
  return (
    <form
      onSubmit={(event) => { event.preventDefault(); onSave(); }}
      className="space-y-3 rounded-xl border border-gray-300 bg-white p-3"
    >
      <label className="block">
        <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Part name</span>
        <input className={input} value={draft.name} onChange={(event) => set({ name: event.target.value })} placeholder="Fuel filter element" autoComplete="off" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Manufacturer</span>
          <input className={input} value={draft.manufacturer} onChange={(event) => set({ manufacturer: event.target.value })} autoComplete="off" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Part number</span>
          <input className={input} value={draft.partNumber} onChange={(event) => set({ partNumber: event.target.value })} autoComplete="off" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Quantity / package size</span>
          <input className={input} value={draft.quantity} onChange={(event) => set({ quantity: event.target.value })} placeholder="1 each, box of 6" autoComplete="off" />
        </label>
        <label className="block">
          <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Preferred supplier</span>
          <input className={input} value={draft.supplier} onChange={(event) => set({ supplier: event.target.value })} autoComplete="off" />
        </label>
      </div>
      <label className="block">
        <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Supplier website</span>
        <input className={input} value={draft.supplierUrl} onChange={(event) => set({ supplierUrl: event.target.value })} inputMode="url" placeholder="https://" autoComplete="off" />
      </label>
      <label className="block">
        <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Direct ordering link</span>
        <input className={input} value={draft.orderUrl} onChange={(event) => set({ orderUrl: event.target.value })} inputMode="url" placeholder="https://" autoComplete="off" />
      </label>
      <label className="block">
        <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Notes</span>
        <textarea className={`${input} min-h-16 py-3`} value={draft.notes} onChange={(event) => set({ notes: event.target.value })} />
      </label>
      {error && <p role="alert" className="rounded-lg bg-red-50 p-2 text-xs font-semibold text-red-800">{error}</p>}
      <div className="flex gap-2">
        <button type="submit" disabled={saving} className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] disabled:opacity-70">
          {saving ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : <Check size={16} />}
          {saving ? 'Saving...' : 'Save part'}
        </button>
        <button type="button" onClick={onCancel} className="min-h-12 rounded-xl border border-gray-300 px-4 text-sm font-black text-gray-700">Cancel</button>
      </div>
    </form>
  );
}

function PartRow({ part, onEdit, onRemove }: { part: EquipmentPart; onEdit: () => void; onRemove: () => void }) {
  const [confirming, setConfirming] = useState(false);
  return (
    <li className="rounded-xl border border-gray-200 bg-white p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="break-words text-sm font-extrabold text-black">{part.name || 'Unnamed part'}</p>
          <p className="mt-0.5 break-words text-xs font-semibold text-gray-600">
            {[part.manufacturer, part.partNumber && `P/N ${part.partNumber}`, part.quantity].filter(Boolean).join(' · ') || 'No manufacturer details recorded'}
          </p>
          {part.supplier && <p className="mt-1 break-words text-xs font-semibold text-gray-600">Supplier: {part.supplier}</p>}
        </div>
        <div className="flex shrink-0 gap-1">
          <button type="button" onClick={onEdit} aria-label={`Edit ${part.name || 'part'}`} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-300 text-gray-700 active:bg-gray-50">
            <Pencil size={16} />
          </button>
          <button type="button" onClick={() => setConfirming(true)} aria-label={`Remove ${part.name || 'part'}`} className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-gray-300 text-gray-700 active:bg-gray-50">
            <Trash2 size={16} />
          </button>
        </div>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {isLink(part.supplierUrl) && (
          <a href={part.supplierUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-gray-300 px-3 text-xs font-black text-gray-900">
            <ExternalLink size={13} />Supplier site
          </a>
        )}
        {isLink(part.orderUrl) && (
          <a href={part.orderUrl} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-1 rounded-lg border border-gray-300 px-3 text-xs font-black text-gray-900">
            <ExternalLink size={13} />Order page
          </a>
        )}
      </div>
      {part.notes && <p className="mt-2 whitespace-pre-wrap break-words text-xs leading-5 text-gray-600">{part.notes}</p>}
      {confirming && (
        <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
          <p className="text-xs font-semibold text-amber-900">
            Remove this part from the equipment's parts list? Maintenance records and purchase history are not affected.
          </p>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={onRemove} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-xs font-black text-[#17212B]">Remove part</button>
            <button type="button" onClick={() => setConfirming(false)} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-xs font-black text-gray-800">Keep it</button>
          </div>
        </div>
      )}
    </li>
  );
}

export type EquipmentPartsEditorProps = {
  record: EquipmentRecord;
  /** Writes the new list to the library row and resolves with the saved record. */
  onSave: (parts: EquipmentPart[]) => Promise<EquipmentRecord>;
  onChange: (record: EquipmentRecord) => void;
};

export function EquipmentPartsEditor({ record, onSave, onChange }: EquipmentPartsEditorProps) {
  const [editing, setEditing] = useState<EquipmentPart | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [parts, setParts] = useState<EquipmentPart[]>(record.partsList);

  useEffect(() => { setParts(record.partsList); }, [record.id, record.partsList]);

  const commit = async (next: EquipmentPart[], message: string) => {
    setSaving(true);
    setError('');
    setStatus('');
    try {
      const saved = await onSave(next);
      setParts(saved.partsList);
      onChange(saved);
      setStatus(message);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The parts list was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
      setEditing(null);
    }
  };

  const saveDraft = () => {
    if (!editing) return;
    if (!editing.name.trim()) {
      setError('Give the part a name before saving it.');
      return;
    }
    const exists = parts.some((part) => part.id === editing.id);
    const next = exists ? parts.map((part) => (part.id === editing.id ? editing : part)) : [...parts, editing];
    void commit(next, exists ? 'Part updated.' : 'Part added.');
  };

  return (
    <div className="space-y-3">
      {parts.length ? (
        <ul className="space-y-2">
          {parts.map((part) => (
            <PartRow
              key={part.id}
              part={part}
              onEdit={() => { setEditing(part); setError(''); setStatus(''); }}
              onRemove={() => void commit(parts.filter((entry) => entry.id !== part.id), 'Part removed from the list.')}
            />
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-[#F7F8FA] p-4 text-sm font-semibold text-gray-600">
          No common parts are recorded for this equipment yet.
        </p>
      )}

      {editing ? (
        <PartForm
          draft={editing}
          onChange={setEditing}
          onSave={saveDraft}
          onCancel={() => { setEditing(null); setError(''); }}
          saving={saving}
          error={error}
        />
      ) : (
        <button
          type="button"
          onClick={() => { setEditing(blank()); setError(''); setStatus(''); }}
          disabled={saving}
          className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900 active:bg-gray-50 disabled:opacity-60"
        >
          {saving ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : <Plus size={16} />}
          {saving ? 'Saving...' : 'Add a part'}
        </button>
      )}

      {error && !editing && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
      {status && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
          <Check size={15} />{status}
        </p>
      )}
      <p className="text-xs font-semibold text-gray-500">Nothing is ordered from this card. Links open the supplier page for you to order by hand.</p>
    </div>
  );
}
