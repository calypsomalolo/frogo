import { useState } from 'react';
import type { ServiceEvent } from '@/lib/serviceHistory';

export type ServiceDraft = {
  date: string;
  workPerformed: string;
  hours: string;
  person: string;
  notes: string;
  attachments: string;
};

type Props = {
  title: string;
  description: string;
  initial: ServiceDraft;
  submitLabel: string;
  onClose: () => void;
  onSave: (draft: ServiceDraft) => Promise<void> | void;
};

export function ServiceEventDialog({ title, description, initial, submitLabel, onClose, onSave }: Props) {
  const [draft, setDraft] = useState<ServiceDraft>(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const field = 'mt-1 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 py-2 text-sm text-gray-900';
  const change = (key: keyof ServiceDraft, value: string) => setDraft((current) => ({ ...current, [key]: value }));
  const save = async () => {
    if (!draft.date || !draft.workPerformed.trim() || !draft.person.trim()) {
      setError('Enter the actual service date, work performed, and who completed it.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await onSave({ ...draft, workPerformed: draft.workPerformed.trim(), person: draft.person.trim() });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The service event was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };
  return <div className="fleet-paper fixed inset-0 z-[10000] flex items-end justify-center bg-black/40 p-3 sm:items-center"><section className="flex max-h-[92vh] w-full max-w-xl flex-col overflow-hidden rounded-3xl bg-white shadow-2xl"><header className="border-b border-gray-200 px-5 py-4"><div className="flex items-start justify-between gap-4"><div><p className="text-xs font-black uppercase tracking-[0.2em] text-gray-500">Service history</p><h2 className="mt-1 text-xl font-black text-black">{title}</h2><p className="mt-1 text-sm leading-6 text-gray-600">{description}</p></div><button type="button" onClick={onClose} className="min-h-11 rounded-xl px-3 text-sm font-bold text-gray-600">Close</button></div></header><div className="min-h-0 overflow-y-auto p-5"><label className="block text-xs font-black uppercase tracking-wide text-gray-500">Actual service date<input type="date" value={draft.date} onChange={(event) => change('date', event.target.value)} className={field} /></label><label className="mt-4 block text-xs font-black uppercase tracking-wide text-gray-500">Work performed<textarea value={draft.workPerformed} onChange={(event) => change('workPerformed', event.target.value)} className={`${field} min-h-24`} /></label><div className="mt-4 grid gap-4 sm:grid-cols-2"><label className="block text-xs font-black uppercase tracking-wide text-gray-500">Hours at service<input inputMode="decimal" value={draft.hours} onChange={(event) => change('hours', event.target.value)} placeholder="Optional" className={field} /></label><label className="block text-xs font-black uppercase tracking-wide text-gray-500">Completed by<input autoComplete="name" value={draft.person} onChange={(event) => change('person', event.target.value)} className={field} /></label></div><label className="mt-4 block text-xs font-black uppercase tracking-wide text-gray-500">Notes<textarea value={draft.notes} onChange={(event) => change('notes', event.target.value)} className={`${field} min-h-20`} placeholder="Optional service notes" /></label><label className="mt-4 block text-xs font-black uppercase tracking-wide text-gray-500">Attachment link<textarea value={draft.attachments} onChange={(event) => change('attachments', event.target.value)} className={`${field} min-h-20`} placeholder="Optional URL, one per line" /></label>{error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}</div><footer className="flex gap-3 border-t border-gray-200 p-4"><button type="button" onClick={onClose} className="min-h-14 flex-1 rounded-xl bg-gray-100 text-sm font-black text-gray-900">Cancel</button><button type="button" disabled={saving} onClick={() => void save()} className="min-h-14 flex-1 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] disabled:opacity-70">{saving ? 'Saving...' : submitLabel}</button></footer></section></div>;
}

export function serviceDraftFromEvent(event: ServiceEvent | null, fallback: Partial<ServiceDraft> = {}): ServiceDraft {
  return { date: event?.date ?? new Date().toISOString().slice(0, 10), workPerformed: event?.workPerformed ?? '', hours: event?.hours ?? '', person: event?.person ?? '', notes: event?.notes ?? '', attachments: event?.attachments ?? '', ...fallback };
}
