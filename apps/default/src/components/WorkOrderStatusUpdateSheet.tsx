import { useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { Camera, Check, X } from 'lucide-react';
import { compressPhoto, linkPhotosToWorkOrder, uploadPhoto } from '@/lib/workOrderPhotos';
import { STATUS_OPTIONS, saveStatusUpdate, toStatusValue, type StatusUpdate, type StatusValue } from '@/lib/workOrderStatusUpdates';

/** Falls back through profile, crew sign-in, then username so the update is always attributed. */
function useCrewName() {
  const auth = useAuth();
  return useMemo(() => {
    let crew = '';
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : '';
    } catch {
      crew = '';
    }
    return auth.user?.profile?.name ?? crew ?? auth.user?.profile?.preferred_username ?? '';
  }, [auth.user]);
}

type Pending = { url: string; attachmentId: string; fileName: string; fileSize: number };

/**
 * Collects one shared status update. Saving appends a new row to the shared
 * timeline; the parent record mirrors the latest status and reuses Mark Complete
 * when the crew selects Completed.
 */
export function WorkOrderStatusUpdateSheet({
  workOrderId,
  boat,
  currentStatus,
  currentPercent,
  onClose,
  onSaved,
}: {
  workOrderId: string;
  boat: string;
  currentStatus: string;
  currentPercent: string;
  onClose: () => void;
  onSaved: (update: StatusUpdate, warning?: string) => Promise<void> | void;
}) {
  const crewName = useCrewName();
  const [status, setStatus] = useState<StatusValue>(toStatusValue(currentStatus));
  const [percent, setPercent] = useState(currentPercent);
  const [done, setDone] = useState('');
  const [remaining, setRemaining] = useState('');
  const [parts, setParts] = useState('');
  const [person, setPerson] = useState(crewName);
  const [photos, setPhotos] = useState<Pending[]>([]);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const photoInput = useRef<HTMLInputElement>(null);

  const addPhoto = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const prepared = await compressPhoto(file);
      const uploaded = await uploadPhoto(prepared);
      setPhotos((current) => [...current, uploaded]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The photo was not uploaded. Check the connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const save = async () => {
    if (saving || uploading) return;
    const named = person.trim();
    if (!named) {
      setError('Enter your name so the crew knows who posted this update.');
      return;
    }
    setSaving(true);
    setError('');
    // The update itself always saves; a photo that cannot be filed is reported after it.
    let photoWarning = '';
    try {
      if (photos.length) {
        try {
          await linkPhotosToWorkOrder(workOrderId, boat, named, photos);
        } catch {
          photoWarning = ' The photos are pending synchronization. Keep this device data; do not upload them again.';
        }
      }
      const stored = await saveStatusUpdate({
        workOrderId,
        boat,
        status,
        percent,
        done,
        remaining,
        parts,
        updatedBy: named,
        photoUrls: photos.map((photo) => photo.url),
      });
      await onSaved(stored, photoWarning || undefined);
    } catch {
      setSaving(false);
      setError('The update was not saved. Check the connection and try again.');
    }
  };

  const field = 'mt-1 w-full rounded-xl border border-gray-300 bg-white p-3 text-sm text-gray-900';
  return (
    <div className="fleet-paper fixed inset-0 z-[9995] flex flex-col bg-[#F7F8FA] text-gray-900">
      <header className="border-b border-gray-200 bg-white px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="flex min-h-12 items-center gap-3">
          <button type="button" onClick={onClose} aria-label="Cancel update" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-gray-300 bg-white text-gray-900">
            <X size={22} />
          </button>
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">{boat || 'Fleet'}</p>
            <h2 className="truncate text-xl font-black text-black">Update Status</h2>
          </div>
        </div>
      </header>
      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-32">
        <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Status</p>
          <div className="mt-2 grid grid-cols-2 gap-2">
            {STATUS_OPTIONS.map((option) => {
              const active = option.value === status;
              return (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setStatus(option.value)}
                  className={`flex min-h-12 items-center justify-center gap-2 rounded-xl border px-2 text-center text-sm font-black ${
                    active ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-gray-900'
                  }`}
                >
                  {active && <Check size={16} />}
                  {option.label}
                </button>
              );
            })}
          </div>
        </section>

        <section className="mt-4 space-y-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
            Percent complete
            <input
              type="number"
              inputMode="numeric"
              min={0}
              max={100}
              value={percent}
              onChange={(event) => setPercent(event.target.value)}
              placeholder="0 - 100"
              className={`${field} min-h-12`}
            />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
            Work completed so far
            <textarea value={done} onChange={(event) => setDone(event.target.value)} placeholder="What has been finished on this work order" className={`${field} min-h-24`} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
            Remaining work
            <textarea value={remaining} onChange={(event) => setRemaining(event.target.value)} placeholder="What is still left to do" className={`${field} min-h-24`} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
            Parts used or parts needed
            <textarea value={parts} onChange={(event) => setParts(event.target.value)} placeholder="Part numbers, quantities, what to order" className={`${field} min-h-20`} />
          </label>
          <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">
            Your name
            <input value={person} onChange={(event) => setPerson(event.target.value)} autoComplete="name" placeholder="Who is posting this update" className={`${field} min-h-12`} />
          </label>
        </section>

        <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
          <p className="text-xs font-bold uppercase tracking-wide text-gray-500">Photos (optional)</p>
          <button
            type="button"
            onClick={() => { if (!uploading) photoInput.current?.click(); }}
            className="mt-2 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900"
          >
            <Camera size={18} />
            {uploading ? 'UPLOADING...' : 'ADD PHOTO'}
          </button>
          {photos.length > 0 && (
            <div className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((photo) => (
                <div key={photo.url} className="overflow-hidden rounded-xl border border-gray-200 bg-gray-100">
                  <img src={photo.url} alt={photo.fileName} className="h-24 w-full object-cover" />
                </div>
              ))}
            </div>
          )}
          <input
            ref={photoInput}
            type="file"
            accept="image/*"
            className="photofield"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              void addPhoto(file);
            }}
          />
        </section>

        {error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}
      </main>
      <div className="border-t border-gray-200 bg-white p-4" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 16px), 16px)' }}>
        <button
          type="button"
          disabled={saving || uploading}
          onClick={() => void save()}
          className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] disabled:opacity-70"
        >
          <Check size={19} />
          {saving ? 'SAVING UPDATE...' : 'SAVE UPDATE'}
        </button>
      </div>
    </div>
  );
}
