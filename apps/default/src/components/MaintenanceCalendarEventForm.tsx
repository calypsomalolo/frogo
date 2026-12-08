import { useMemo, useRef, useState } from 'react';
import { Search, X } from 'lucide-react';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { buildPhotoDraft, WorkOrderPhotoSection, type PhotoDraft } from '@/components/WorkOrderPhotoSection';
import { retainMaintenancePhotos, synchronizeMaintenancePhotos, uploadPhoto, type UploadedPhoto } from '@/lib/workOrderPhotos';
import {
  BOATS,
  CATEGORIES,
  PRIORITIES,
  createCalendarEvent,
  createLinkedWorkOrder,
  updateCalendarEvent,
  type CalendarEventRow,
  type EventDraft,
  type RecurrenceType,
} from '@/lib/maintenanceCalendar';

const SYSTEMS = ['General Maintenance', 'Main Engines', 'Generators', 'Cooling System', 'Fuel System', 'Transmissions', 'Impellers & Zincs', 'Batteries & Electrical', 'Plumbing', 'Rudders & Steering', 'EPIRB & Safety', 'Equipment Details'];
const RECURRENCE_OPTIONS: { value: RecurrenceType; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annually', label: 'Annually' },
  { value: 'enginehours', label: 'Every specified engine hours' },
  { value: 'custom', label: 'Custom interval (days)' },
];
type LinkMode = 'none' | 'create' | 'link';
const input = 'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-gray-900';

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-extrabold text-gray-700">{label}</span>{children}</label>;
}

export function MaintenanceCalendarEventForm({ defaultBoat, defaultDate, workOrders, initial, onClose, onSaved }: { defaultBoat: string; defaultDate: string; workOrders: MaintenanceRow[]; initial?: CalendarEventRow; onClose: () => void; onSaved: () => void }) {
  const editing = Boolean(initial);
  const [form, setForm] = useState({
    title: initial?.title ?? '',
    boat: initial?.boat || defaultBoat,
    category: initial?.category || CATEGORIES[0],
    priority: initial?.priority || 'Medium',
    employee: initial?.employee ?? '',
    date: initial ? initial.date.slice(0, 10) : defaultDate,
    endDate: initial?.endDate.slice(0, 10) ?? '',
    startTime: initial?.startTime ?? '',
    endTime: initial?.endTime ?? '',
    allDay: initial?.allDay ?? false,
    description: initial?.description ?? '',
    location: initial?.location ?? '',
    recurrence: (initial?.recurrence ?? 'none') as RecurrenceType,
    recurrenceInterval: initial?.recurrenceInterval ?? 1,
    recurrenceEnd: initial?.recurrenceEnd.slice(0, 10) ?? '',
    engineHoursAtSetup: initial?.engineHoursAtSetup ?? 0,
    system: SYSTEMS[0],
    technician: '',
  });
  const [linkMode, setLinkMode] = useState<LinkMode>(initial?.workOrderId ? 'link' : 'none');
  const [linkedWorkOrderId, setLinkedWorkOrderId] = useState(initial?.workOrderId ?? '');
  const [workOrderQuery, setWorkOrderQuery] = useState('');
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const submissionKey = useRef(crypto.randomUUID());
  const savedWorkOrder = useRef('');
  const [error, setError] = useState('');
  const change = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => setForm((current) => ({ ...current, [key]: value }));

  const matchingWorkOrders = useMemo(() => {
    const query = workOrderQuery.trim().toLowerCase();
    return workOrders
      .filter((row) => row.boat.toLowerCase() === form.boat.toLowerCase())
      .filter((row) => !query || `${row.item} ${row.title} ${row.system}`.toLowerCase().includes(query))
      .slice(0, 20);
  }, [workOrders, workOrderQuery, form.boat]);

  const setPhoto = (key: string, changes: Partial<PhotoDraft>) => setPhotos((current) => current.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo)));
  const sendPhoto = async (photo: PhotoDraft): Promise<UploadedPhoto | null> => {
    setPhoto(photo.key, { status: 'uploading', progress: 0, error: '' });
    try {
      const uploaded = await uploadPhoto(photo.file, (percent) => setPhoto(photo.key, { progress: percent }));
      setPhoto(photo.key, { status: 'done', progress: 100, error: '', uploaded });
      return uploaded;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The attachment upload failed. Retry to try again.';
      setPhoto(photo.key, { status: 'failed', error: message });
      return null;
    }
  };
  const addPhotos = async (files: File[]) => {
    setError('');
    for (const file of files) {
      let draft: PhotoDraft;
      try {
        draft = await buildPhotoDraft(file);
      } catch {
        setError('That attachment could not be prepared. Try again.');
        continue;
      }
      setPhotos((current) => [...current, draft]);
      await sendPhoto(draft);
    }
  };
  const removePhoto = (key: string) => setPhotos((current) => { const going = current.find((photo) => photo.key === key); if (going) URL.revokeObjectURL(going.preview); return current.filter((photo) => photo.key !== key); });
  const retryPhoto = async (key: string) => { const photo = photos.find((item) => item.key === key); if (photo) await sendPhoto(photo); };

  const save = async () => {
    if (!form.title.trim()) { setError('Give this maintenance event a title.'); return; }
    if (!form.date) { setError('Choose a date for this event.'); return; }
    if (linkMode === 'link' && !linkedWorkOrderId) { setError('Choose the existing work order to link, or switch to Calendar Event Only.'); return; }
    setSaving(true);
    setError('');
    const pending = photos.filter((photo) => photo.status !== 'done');
    const uploaded = photos.filter((photo) => photo.status === 'done' && photo.uploaded).map((photo) => photo.uploaded as UploadedPhoto);
    for (const photo of pending) {
      const result = await sendPhoto(photo);
      if (!result) { setError('The event was not saved because an attachment did not upload. Retry or remove it, then save again.'); setSaving(false); return; }
      uploaded.push(result);
    }
    let workOrderId = linkMode === 'link' ? linkedWorkOrderId : editing ? initial!.workOrderId : '';
    try {
      if (linkMode === 'create' && !editing) {
        await retainMaintenancePhotos('', submissionKey.current, form.boat, form.employee, photos);
        workOrderId = savedWorkOrder.current || await createLinkedWorkOrder({ submissionKey: submissionKey.current, boat: form.boat, issue: form.title, system: form.system, priority: form.priority, technician: form.technician || form.employee, date: form.date, notes: form.description });
        savedWorkOrder.current = workOrderId;
      }
      if (workOrderId || linkMode === 'create') {
        await retainMaintenancePhotos(workOrderId, submissionKey.current, form.boat, form.employee, photos);
        void synchronizeMaintenancePhotos().catch((cause) => setError(String(cause)));
      }
      const draft: EventDraft = {
        title: form.title.trim(),
        boat: form.boat,
        category: form.category,
        priority: form.priority,
        status: initial?.status ?? 'scheduled',
        employee: form.employee,
        date: form.date,
        endDate: form.endDate,
        startTime: form.allDay ? '' : form.startTime,
        endTime: form.allDay ? '' : form.endTime,
        allDay: form.allDay,
        description: form.description,
        location: form.location,
        workOrderId,
        recurrence: form.recurrence,
        recurrenceInterval: form.recurrenceInterval,
        recurrenceEnd: form.recurrenceEnd,
        engineHoursAtSetup: form.engineHoursAtSetup,
        attachments: [...(initial?.attachments ?? []), ...uploaded.map((photo) => photo.url)],
        createdBy: initial?.createdBy ?? form.employee,
      };
      if (editing) await updateCalendarEvent(initial!.id, draft);
      else await createCalendarEvent(draft);
    } catch {
      setError('The event was not saved. Check your connection and try again.');
      setSaving(false);
      return;
    }
    setSaving(false);
    onSaved();
  };

  const recurring = form.recurrence !== 'none';
  const showEngineHours = form.recurrence === 'enginehours';

  return (
    <div className="fleet-paper fixed inset-0 z-[9997] bg-black/40 p-3 backdrop-blur-sm">
      <form onSubmit={(event) => { event.preventDefault(); void save(); }} className="mx-auto flex h-full max-w-xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl">
        <header className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-gray-500">Maintenance Calendar</p>
            <h2 className="text-xl font-black text-black">{editing ? 'Edit Event' : 'New Calendar Event'}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close the calendar event form" className="flex min-h-12 min-w-12 items-center justify-center rounded-xl text-gray-600 hover:bg-gray-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><X size={20} aria-hidden="true" /></button>
        </header>
        <div className="flex-1 overflow-y-auto p-5 text-gray-900">
          <Field label="Maintenance title"><input className={input} value={form.title} onChange={(event) => change('title', event.target.value)} placeholder="e.g. Quarterly safety inspection" /></Field>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Boat"><select className={input} value={form.boat} onChange={(event) => change('boat', event.target.value)}>{BOATS.map((item) => <option key={item}>{item}</option>)}<option value="Fleet">Fleet</option></select></Field>
            <Field label="Category"><select className={input} value={form.category} onChange={(event) => change('category', event.target.value)}>{CATEGORIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Priority"><select className={input} value={form.priority} onChange={(event) => change('priority', event.target.value)}>{PRIORITIES.map((item) => <option key={item}>{item}</option>)}</select></Field>
            <Field label="Assigned employee"><input className={input} value={form.employee} onChange={(event) => change('employee', event.target.value)} placeholder="Name or team" /></Field>
          </div>
          <div className="mt-4 grid gap-4 sm:grid-cols-2">
            <Field label="Date"><input type="date" className={input} value={form.date} onChange={(event) => change('date', event.target.value)} /></Field>
            <Field label="End date (optional)"><input type="date" className={input} value={form.endDate} onChange={(event) => change('endDate', event.target.value)} /></Field>
          </div>
          <label className="mt-4 flex min-h-11 items-center gap-2 text-sm font-bold text-gray-800"><input type="checkbox" className="h-5 w-5 rounded border-gray-400" checked={form.allDay} onChange={(event) => change('allDay', event.target.checked)} />All-day event</label>
          {!form.allDay && (
            <div className="mt-3 grid gap-4 sm:grid-cols-2">
              <Field label="Start time"><input type="time" className={input} value={form.startTime} onChange={(event) => change('startTime', event.target.value)} /></Field>
              <Field label="End time"><input type="time" className={input} value={form.endTime} onChange={(event) => change('endTime', event.target.value)} /></Field>
            </div>
          )}
          <div className="mt-4"><Field label="Location"><input className={input} value={form.location} onChange={(event) => change('location', event.target.value)} placeholder="Slip, marina, or shop" /></Field></div>
          <div className="mt-4"><Field label="Description and notes"><textarea className={`${input} min-h-24 py-3`} value={form.description} onChange={(event) => change('description', event.target.value)} placeholder="What needs to happen" /></Field></div>

          <section className="mt-5 rounded-2xl border border-gray-300 bg-gray-50 p-4">
            <p className="text-xs font-extrabold uppercase tracking-wide text-gray-700">Recurring schedule</p>
            <div className="mt-3"><Field label="Repeats"><select className={input} value={form.recurrence} onChange={(event) => change('recurrence', event.target.value as RecurrenceType)}>{RECURRENCE_OPTIONS.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></Field></div>
            {recurring && !showEngineHours && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label={form.recurrence === 'custom' ? 'Repeat every (days)' : `Repeat every (${form.recurrence === 'daily' ? 'days' : form.recurrence === 'weekly' ? 'weeks' : form.recurrence === 'monthly' ? 'months' : form.recurrence === 'quarterly' ? 'quarters' : 'years'})`}><input type="number" min={1} className={input} value={form.recurrenceInterval} onChange={(event) => change('recurrenceInterval', Math.max(1, Number(event.target.value) || 1))} /></Field>
                <Field label="Ends on (optional)"><input type="date" className={input} value={form.recurrenceEnd} onChange={(event) => change('recurrenceEnd', event.target.value)} /></Field>
              </div>
            )}
            {showEngineHours && (
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label="Engine hours at setup"><input type="number" min={0} className={input} value={form.engineHoursAtSetup} onChange={(event) => change('engineHoursAtSetup', Number(event.target.value) || 0)} /></Field>
                <Field label="Due every (hours)"><input type="number" min={1} className={input} value={form.recurrenceInterval} onChange={(event) => change('recurrenceInterval', Math.max(1, Number(event.target.value) || 1))} /></Field>
              </div>
            )}
          </section>

          <section className="mt-4 rounded-2xl border border-gray-300 bg-gray-50 p-4">
            <p className="text-xs font-extrabold uppercase tracking-wide text-gray-700">Work order connection</p>
            <div className="mt-3 grid grid-cols-1 gap-2">
              <label className="flex min-h-12 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900"><input type="radio" name="linkmode" checked={linkMode === 'none'} onChange={() => setLinkMode('none')} />Calendar Event Only</label>
              <label className="flex min-h-12 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900"><input type="radio" name="linkmode" checked={linkMode === 'create'} onChange={() => setLinkMode('create')} disabled={editing} />Create and Link New Work Order</label>
              <label className="flex min-h-12 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900"><input type="radio" name="linkmode" checked={linkMode === 'link'} onChange={() => setLinkMode('link')} />Link Existing Work Order</label>
            </div>
            {linkMode === 'create' && !editing && <div className="mt-3"><Field label="System / equipment"><select className={input} value={form.system} onChange={(event) => change('system', event.target.value)}>{SYSTEMS.map((item) => <option key={item}>{item}</option>)}</select></Field></div>}
            {linkMode === 'link' && (
              <div className="mt-3">
                <label className="relative block"><Search className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} /><input className={`${input} pl-9`} value={workOrderQuery} onChange={(event) => setWorkOrderQuery(event.target.value)} placeholder={`Search ${form.boat} work orders...`} /></label>
                <div className="mt-2 max-h-40 space-y-1 overflow-y-auto">
                  {matchingWorkOrders.length ? matchingWorkOrders.map((row) => (
                    <button type="button" key={row.id} onClick={() => setLinkedWorkOrderId(row.id)} className={`block w-full rounded-lg border px-3 py-2 text-left text-sm ${linkedWorkOrderId === row.id ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-gray-900'}`}>
                      <span className="font-bold">{row.item || row.title}</span>
                      <span className={`ml-2 text-xs ${linkedWorkOrderId === row.id ? 'text-gray-300' : 'text-gray-500'}`}>{row.status || 'Open'}</span>
                    </button>
                  )) : <p className="rounded-lg border border-dashed border-gray-300 p-3 text-center text-xs text-gray-500">No matching work orders for {form.boat}.</p>}
                </div>
              </div>
            )}
          </section>

          <div className="mt-4"><WorkOrderPhotoSection photos={photos} add={addPhotos} remove={removePhoto} retry={retryPhoto} busy={saving} /></div>
          {error && <p role="alert" className="mt-4 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
        </div>
        <footer className="border-t border-gray-200 p-4">
          <button disabled={saving} type="submit" className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-extrabold text-[#17212B] disabled:opacity-70">{saving ? 'Saving event...' : editing ? 'SAVE CHANGES' : 'CREATE EVENT'}</button>
        </footer>
      </form>
    </div>
  );
}
