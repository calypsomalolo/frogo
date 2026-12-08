import { useRef, useState } from 'react';
import { ArrowLeft, CheckCircle2 } from 'lucide-react';
import { updateNode } from '@/lib/genesis-data';
import { createMaintenancePhotoRecord as createNode } from '@/lib/maintenancePhotoRecord';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { buildPhotoDraft, WorkOrderPhotoSection, type PhotoDraft } from '@/components/WorkOrderPhotoSection';
import { linkPhotosToWorkOrder, retainMaintenancePhotos, synchronizeMaintenancePhotos, uploadPhoto, type UploadedPhoto } from '@/lib/workOrderPhotos';

const PROJECT_ID = '474wkz2BmbpiHfbW';
const VESSELS = ['Calypso', 'Malolo', 'Quicksilver'];
const SYSTEMS = ['General Maintenance', 'Main Engines', 'Generators', 'Cooling System', 'Fuel System', 'Transmissions', 'Impellers & Zincs', 'Batteries & Electrical', 'Plumbing', 'Rudders & Steering', 'EPIRB & Safety', 'Equipment Details'];
type WorkOrder = { id: string; boat: string; title: string; item: string; status: string };

export function CompletedMaintenanceForm({ boat, workOrders, componentName = '', equipmentId = '', system = '', onBack, onSaved }: { boat: string; workOrders: WorkOrder[]; componentName?: string; equipmentId?: string; system?: string; onBack: () => void; onSaved: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [form, setForm] = useState({ boat, date: today, time: new Date().toTimeString().slice(0, 5), system: system || 'General Maintenance', equipment: componentName, equipmentId, description: '', reason: '', hours: '', parts: '', technician: '', notes: '', workOrderId: '', nextService: '' });
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [saving, setSaving] = useState(false);
  const [success, setSuccess] = useState(false);
  const [photoConfirmation, setPhotoConfirmation] = useState('');
  const [error, setError] = useState('');
  const change = (key: keyof typeof form, value: string) => setForm((current) => ({ ...current, [key]: value }));
  const setPhoto = (key: string, changes: Partial<PhotoDraft>) => setPhotos((current) => current.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo)));
  /** Shows each thumbnail as soon as it is ready, then uploads it straight away - same as the New Work Order flow. */
  const addPhotos = async (files: File[]) => {
    setError('');
    for (const file of files) {
      let draft: PhotoDraft;
      try {
        draft = await buildPhotoDraft(file);
      } catch {
        setError('That photo could not be prepared. Try taking it again.');
        continue;
      }
      setPhotos((current) => [...current, draft]);
      await sendPhoto(draft);
    }
  };
  const removePhoto = (key: string) => setPhotos((current) => {
    const going = current.find((photo) => photo.key === key);
    if (going) URL.revokeObjectURL(going.preview);
    return current.filter((photo) => photo.key !== key);
  });
  /** Uploads one draft to Frogo media storage, reporting progress into its card. */
  const sendPhoto = async (photo: PhotoDraft): Promise<UploadedPhoto | null> => {
    setPhoto(photo.key, { status: 'uploading', progress: 0, error: '' });
    try {
      const uploaded = await uploadPhoto(photo.file, (percent) => setPhoto(photo.key, { progress: percent }));
      setPhoto(photo.key, { status: 'done', progress: 100, error: '', uploaded });
      return uploaded;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The photo upload failed. Retry to try again.';
      setPhoto(photo.key, { status: 'failed', error: message });
      return null;
    }
  };
  const retryPhoto = async (key: string) => {
    const photo = photos.find((item) => item.key === key);
    if (!photo) return;
    setError('');
    await sendPhoto(photo);
  };
  const uploadingCount = photos.filter((photo) => photo.status === 'uploading' || photo.status === 'ready').length;
  const failedCount = photos.filter((photo) => photo.status === 'failed').length;
  const blocked = uploadingCount > 0 || failedCount > 0;
  const saveAttempt = useRef(crypto.randomUUID());
  const saveUncertain = useRef(false);
  const save = async () => {
    if (saving || success || saveUncertain.current) return;
    if (!form.equipment.trim() || !form.description.trim() || !form.technician.trim()) { setError('Add the equipment, completed maintenance, and technician before saving.'); return; }
    setSaving(true);
    setError('');
    const pending = photos.filter((photo) => photo.status !== 'done');
    const uploaded: UploadedPhoto[] = photos.filter((photo) => photo.status === 'done' && photo.uploaded).map((photo) => photo.uploaded as UploadedPhoto);
    for (const photo of pending) {
      const result = await sendPhoto(photo);
      if (result) uploaded.push(result);
    }
    const related = workOrders.find((item) => item.id === form.workOrderId);
    const history = `Completed ${form.date} at ${form.time} by ${form.technician}. Reason: ${form.reason || 'Not recorded'}. ${form.description}${related ? ` Related work order: ${related.title || related.item || related.id}.` : ''}`;
    const stamp = saveAttempt.current;
    let recordId = '';
    try {
      await retainMaintenancePhotos('', stamp, form.boat, form.technician, photos, 'after');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Photo recovery storage failed. Keep this screen open.'); setSaving(false); return;
    }
    try {
      const result = await createNode(PROJECT_ID, maintenanceWrite({ '/text': `${form.boat} - ${form.equipment} maintenance - ${form.date}`, '/attributes/@boat1': form.boat, '/attributes/@equip': form.system, '/attributes/@item': form.equipment, '/attributes/@status': 'complete', '/attributes/@prior': 'medium', '/attributes/@assigned': form.technician, '/attributes/@hours': form.hours, '/attributes/@parts1': form.parts, '/attributes/@notes1': [form.description, form.reason && `Reason: ${form.reason}`, form.notes, form.nextService && `Next service: ${form.nextService}`].filter(Boolean).join('\n'), '/attributes/@history': history, '/attributes/@interval': form.nextService, '/attributes/@eqid1': form.equipmentId, '/attributes/@approved': 'approved', '/attributes/@created': new Date().toISOString(), '/attributes/@phkey': stamp, ...(uploaded.length > 0 ? { '/attributes/@docs01': uploaded.map((photo) => photo.url).join('\n') } : {}) }));
      recordId = result.id || '';
      if (result.ignoredKeys.length) setError('The record saved, but some maintenance fields were not accepted. Contact maintenance management.');
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'Save status is not confirmed yet. Do not submit a second record.';
      saveUncertain.current = !message.startsWith('Report not saved.');
      setError(message);
      setSaving(false);
      return;
    }
    if (related) {
      try {
        await updateNode(PROJECT_ID, related.id, { '/attributes/@status': 'complete', '/attributes/@history': `${history}\nLinked completed maintenance record.`, ...(form.equipmentId ? { '/attributes/@eqid1': form.equipmentId } : {}) });
      } catch {
        /* the maintenance record itself is already saved */
      }
    }
    try {
      await retainMaintenancePhotos(recordId, stamp, form.boat, form.technician, photos, 'after');
      if (photos.length) {
        setPhotoConfirmation('Report saved - photos will synchronize automatically.');
        if (recordId && uploaded.length === photos.length) {
          try { await linkPhotosToWorkOrder(recordId, form.boat, form.technician, uploaded); setPhotoConfirmation('Report saved - photos attached.'); } catch { /* Durable queue owns recovery. */ }
        }
        void synchronizeMaintenancePhotos().catch((cause) => setPhotoConfirmation(cause instanceof Error ? cause.message : 'Photo synchronization did not finish.'));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Photo recovery storage failed. Keep this screen open.');
      setSaving(false);
      return;
    }
    notifyMaintenanceDataChanged();
    setPhotos([]);
    setSaving(false);
    setSuccess(true);
    onSaved();
  };
  if (success) return <div className="fleet-paper fixed inset-0 z-[9993] bg-[#F7F8FA] p-5 text-gray-900"><div className="mx-auto flex h-full max-w-xl items-center justify-center"><section className="w-full rounded-2xl border border-emerald-200 bg-white p-8 text-center shadow-sm"><CheckCircle2 className="mx-auto text-emerald-600" size={48} /><h1 className="mt-4 text-xl font-black text-black">Maintenance record saved successfully.</h1><p className="mt-2 text-sm text-gray-500">{photoConfirmation || "The completed work is now in the selected vessel's maintenance history."}</p><button onClick={onBack} className="mt-6 min-h-12 rounded-xl bg-emerald-600 px-5 font-black text-white">Back to Fleet Maintenance</button></section></div></div>;
  return <div className="fleet-paper fixed inset-0 z-[9993] overflow-hidden bg-[#F7F8FA] text-gray-900"><div className="mx-auto flex h-[100vh] max-w-3xl flex-col supports-[height:100dvh]:h-[100dvh]"><header className="border-b border-gray-200 bg-[#ffffff] px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}><div className="flex min-h-12 items-center gap-3"><button onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-sm font-black text-gray-900 active:bg-gray-100"><ArrowLeft size={20} aria-hidden="true" /><span>Back</span></button><div><p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p><h1 className="text-xl font-black text-black">Record Maintenance</h1></div></div></header><main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10"><form onSubmit={(event) => { event.preventDefault(); void save(); }} className="mx-auto space-y-4"><div className="grid gap-4 sm:grid-cols-2"><Field label="Boat"><select value={form.boat} onChange={(event) => change('boat', event.target.value)}>{VESSELS.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Maintenance category or system"><select value={form.system} onChange={(event) => change('system', event.target.value)}>{SYSTEMS.map((item) => <option key={item}>{item}</option>)}</select></Field><Field label="Date completed"><input type="date" value={form.date} onChange={(event) => change('date', event.target.value)} /></Field><Field label="Time completed"><input type="time" value={form.time} onChange={(event) => change('time', event.target.value)} /></Field></div><Field label="Equipment or component"><input value={form.equipment} onChange={(event) => change('equipment', event.target.value)} /></Field><Field label="Description of maintenance performed"><textarea value={form.description} onChange={(event) => change('description', event.target.value)} /></Field><Field label="Reason for maintenance"><textarea value={form.reason} onChange={(event) => change('reason', event.target.value)} /></Field><div className="grid gap-4 sm:grid-cols-2"><Field label="Engine hours, if applicable"><input inputMode="decimal" value={form.hours} onChange={(event) => change('hours', event.target.value)} /></Field><Field label="Technician or crew member"><input autoComplete="name" value={form.technician} onChange={(event) => change('technician', event.target.value)} /></Field></div><Field label="Parts and materials used"><textarea value={form.parts} onChange={(event) => change('parts', event.target.value)} /></Field><Field label="Related work order number, if applicable"><select value={form.workOrderId} onChange={(event) => change('workOrderId', event.target.value)}><option value="">No related work order</option>{workOrders.filter((item) => item.boat.toLowerCase() === form.boat.toLowerCase() && !item.status.toLowerCase().includes('complete')).map((item) => <option key={item.id} value={item.id}>{item.title || item.item || item.id}</option>)}</select></Field><Field label="Next service date or engine-hour interval, if applicable"><input value={form.nextService} onChange={(event) => change('nextService', event.target.value)} placeholder="2026-10-01 or every 250 hours" /></Field><Field label="Additional notes"><textarea value={form.notes} onChange={(event) => change('notes', event.target.value)} /></Field><WorkOrderPhotoSection photos={photos} add={(files) => void addPhotos(files)} remove={removePhoto} retry={(key) => void retryPhoto(key)} busy={saving} />{error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}{blocked && <p className="text-center text-xs font-bold text-gray-600">{uploadingCount > 0 ? 'Waiting for every photo to finish uploading.' : 'You can save now. Pending photos will synchronize automatically.'}</p>}<button disabled={saving} type="submit" className="flex min-h-14 w-full items-center justify-center rounded-xl bg-emerald-600 px-5 text-sm font-black text-white disabled:opacity-70">{saving ? 'SAVING...' : uploadingCount > 0 ? `UPLOADING ${uploadingCount} ${uploadingCount === 1 ? 'PHOTO' : 'PHOTOS'}...` : 'SAVE MAINTENANCE RECORD'}</button></form></main></div></div>;
}
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-xs font-black uppercase tracking-wide text-gray-500"><span className="mb-1.5 block">{label}</span><div className="[&_input]:min-h-12 [&_input]:w-full [&_input]:rounded-xl [&_input]:border [&_input]:border-gray-300 [&_input]:bg-white [&_input]:px-3 [&_input]:text-base [&_input]:text-gray-900 [&_select]:min-h-12 [&_select]:w-full [&_select]:rounded-xl [&_select]:border [&_select]:border-gray-300 [&_select]:bg-white [&_select]:px-3 [&_select]:text-base [&_select]:text-gray-900 [&_textarea]:min-h-24 [&_textarea]:w-full [&_textarea]:rounded-xl [&_textarea]:border [&_textarea]:border-gray-300 [&_textarea]:bg-white [&_textarea]:p-3 [&_textarea]:text-base [&_textarea]:text-gray-900">{children}</div></label>; }
