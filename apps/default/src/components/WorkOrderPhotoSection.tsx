import { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, Images, RotateCcw, X } from 'lucide-react';
import { compressPhoto, type UploadedPhoto } from '@/lib/workOrderPhotos';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { getPhotoJobs, putPhotoJob, photoFingerprint, type PhotoState } from '@/lib/maintenancePhotoStore';

export type PhotoDraft = {
  key: string;
  file: File;
  preview: string;
  status: 'ready' | 'uploading' | 'done' | 'failed';
  progress: number;
  error: string;
  uploaded?: UploadedPhoto;
};

export const newPhotoKey = () => `photo-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;

/** Wraps one picked file into a draft, compressing an oversized capture first. */
export async function buildPhotoDraft(file: File): Promise<PhotoDraft> {
  const prepared = await compressPhoto(file);
  const key = await photoFingerprint(prepared);
  const old = (await getPhotoJobs()).find((job) => job.key === key);
  await putPhotoJob({ ...old, key, file: prepared, fileName: prepared.name, state: old?.uploaded ? 'uploaded' : 'captured' });
  return { key, file: prepared, preview: URL.createObjectURL(prepared), status: old?.uploaded ? 'done' : 'ready', progress: old?.uploaded ? 100 : 0, error: '', uploaded: old?.uploaded };
}

export function WorkOrderPhotoSection({ photos, add, remove, retry, busy }: { photos: PhotoDraft[]; add: (files: File[]) => void; remove: (key: string) => void; retry: (key: string) => void; busy: boolean }) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const created = useRef<Set<string>>(new Set());
  const [viewing, setViewing] = useState<PhotoDraft | null>(null);
  const [states, setStates] = useState<Record<string, PhotoState>>({});
  useEffect(() => {
    const read = () => { void getPhotoJobs().then((jobs) => {
      const next: Record<string, PhotoState> = {};
      for (const photo of photos) {
        const associated = jobs.find((job) => job.key.endsWith(':' + photo.key) && (job.workOrderId || job.submissionKey));
        const job = associated || jobs.find((item) => item.key === photo.key);
        if (job) next[photo.key] = job.state;
      }
      setStates(next);
    }).catch(() => undefined); };
    read(); window.addEventListener('frogo:photo-sync-updated', read);
    return () => window.removeEventListener('frogo:photo-sync-updated', read);
  }, [photos]);
  for (const photo of photos) created.current.add(photo.preview);
  useEffect(() => { const seen = created.current; return () => { for (const preview of seen) URL.revokeObjectURL(preview); }; }, []);
  /** Reads the ref when tapped, so the first render never wires a dead button. */
  const pick = (input: { current: HTMLInputElement | null }) => (event: React.MouseEvent) => {
    event.preventDefault();
    const element = input.current;
    if (!element) return;
    element.value = '';
    element.click();
  };
  const take = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length > 0) add(files);
  };
  const hasPhotos = photos.length > 0;
  const failed = photos.filter((photo) => photo.status === 'failed').length;
  const working = photos.filter((photo) => photo.status === 'uploading' || photo.status === 'ready').length;
  const finished = photos.filter((photo) => photo.status === 'done').length;
  const stillViewing = viewing ? photos.find((photo) => photo.key === viewing.key) ?? null : null;
  return (
    <section className="mt-4 rounded-2xl border border-gray-300 bg-gray-50 p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-extrabold uppercase tracking-wide text-gray-700">Photos</p>
          <p className="mt-0.5 text-xs text-gray-600">{hasPhotos ? `${finished} of ${photos.length} uploaded${working > 0 ? ', upload in progress' : ''}.` : 'Attach photos of the issue. You can still save the work order without them and add photos later.'}</p>
        </div>
        {hasPhotos && <span className="shrink-0 rounded-md border border-gray-300 bg-white px-2 py-1 text-xs font-bold tabular-nums text-gray-700">{photos.length}</span>}
      </div>
      <div className="mt-3 grid grid-cols-2 gap-3">
        <button type="button" disabled={busy} onClick={pick(cameraInput)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-3 text-sm font-extrabold text-[#17212B] disabled:opacity-60">
          <Camera size={18} />Take Photo
        </button>
        <button type="button" disabled={busy} onClick={pick(libraryInput)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-gray-400 bg-white px-3 text-sm font-extrabold text-gray-900 disabled:opacity-60">
          <Images size={18} />Choose from Photo Library
        </button>
      </div>
      <input ref={cameraInput} id="frogo-wo-camera" type="file" accept="image/*" capture="environment" className="photofield" onChange={take} />
      <input ref={libraryInput} type="file" accept="image/*" multiple className="photofield" onChange={take} />
      {hasPhotos && (
        <ul className="mt-4 flex gap-3 overflow-x-auto overscroll-contain pb-2">
          {photos.map((photo) => {
            const uploading = photo.status === 'uploading' || photo.status === 'ready';
            const done = photo.status === 'done';
            const broken = photo.status === 'failed';
            const percent = done ? 100 : photo.progress;
            return (
              <li key={photo.key} className="w-36 shrink-0 overflow-hidden rounded-xl border border-gray-300 bg-white">
                <div className="relative">
                  <button type="button" onClick={() => setViewing(photo)} aria-label={`View ${photo.file.name} full size`} className="block w-full">
                    <img src={photo.preview} alt={photo.file.name} className="h-28 w-full object-cover" />
                  </button>
                  <button type="button" onClick={() => remove(photo.key)} aria-label={`Remove ${photo.file.name}`} className="absolute right-1 top-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg bg-black/60 text-white">
                    <X size={16} />
                  </button>
                </div>
                <div className="p-2">
                  <p className="truncate text-[11px] font-bold text-gray-800">{photo.file.name}</p>
                  <div className="mt-1.5 h-1.5 rounded-full bg-gray-200">
                    <div className={`h-1.5 rounded-full transition-all duration-200 ${broken ? 'bg-red-500' : done ? 'bg-emerald-600' : 'bg-[#C6A86A]'}`} style={{ width: `${broken ? 100 : Math.max(3, percent)}%` }} />
                  </div>
                  {uploading && <p className="mt-1 text-[11px] font-bold tabular-nums text-gray-700">Uploading {percent}%</p>}
                  {done && <p className="mt-1 flex items-center gap-1 text-[11px] font-black uppercase text-emerald-700"><CheckCircle2 size={12} />{states[photo.key] === 'attached-and-verified' ? 'Attached and verified' : states[photo.key] === 'attaching' ? 'Attaching' : states[photo.key] === 'pending-synchronization' ? 'Pending synchronization' : 'Uploaded, not yet attached'}</p>}
                  {broken && (
                    <>
                      <p className="mt-1 text-[11px] font-black uppercase text-red-700">Upload Failed</p>
                      <p className="mt-0.5 line-clamp-2 text-[10px] font-semibold text-red-700">{photo.error || 'The photo could not be uploaded.'}</p>
                      <button type="button" onClick={() => retry(photo.key)} className="mt-1.5 flex min-h-11 w-full items-center justify-center gap-1.5 rounded-lg border border-red-300 bg-red-50 text-[11px] font-black uppercase text-red-800">
                        <RotateCcw size={13} />Retry
                      </button>
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      {failed > 0 && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-xs font-semibold text-red-800">{failed === 1 ? 'One photo did not upload.' : `${failed} photos did not upload.`} You can submit the report now. These photos are retained on this device for automatic synchronization. Remove a photo only if you do not want to include it.</p>}
      {stillViewing && <PhotoLightbox url={stillViewing.preview} label={stillViewing.file.name} onClose={() => setViewing(null)} />}
    </section>
  );
}
