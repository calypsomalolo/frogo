import { useEffect, useRef, useState } from 'react';
import { getPhotoJobs } from '@/lib/maintenancePhotoStore';
import { ImageOff } from 'lucide-react';
import { loadWorkOrderPhotos, type WorkOrderPhoto } from '@/lib/workOrderPhotos';
import { PhotoLightbox } from '@/components/PhotoLightbox';

type Shown = { key: string; url: string; label: string };

const stampLabel = (value: string) => {
  const day = value.slice(0, 10);
  if (!day) return '';
  const parsed = new Date(`${day}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(parsed);
};

/**
 * Shows every photo permanently linked to this work order. Reads the shared
 * Work Order Photos store first, then any photo links held on the record row
 * so historical attachments keep displaying.
 */
export function WorkOrderPhotoGallery({ workOrderId, documents, reloadKey }: { workOrderId: string; documents: string; reloadKey?: number }) {
  const [linked, setLinked] = useState<WorkOrderPhoto[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState<string[]>([]);
  const [viewing, setViewing] = useState<Shown | null>(null);
  const [syncMessage, setSyncMessage] = useState('');
  const [readError, setReadError] = useState('');
  const [syncVersion, setSyncVersion] = useState(0);
  const verifiedSignature = useRef('');
  useEffect(() => {
    let live = true;
    verifiedSignature.current = '';
    const read = async () => {
      try {
        const jobs = (await getPhotoJobs()).filter((job) => job.workOrderId === workOrderId);
        if (!live) return;
        const pending = jobs.filter((job) => job.state !== 'attached-and-verified');
        const warning = pending.find((job) => job.error)?.error;
        setSyncMessage(pending.length ? `${pending.length} photo(s) pending synchronization.${warning ? ' ' + warning : ' They will resume when this device reconnects.'}` : '');
        const signature = jobs.filter((job) => job.state === 'attached-and-verified').map((job) => job.key).sort().join('|');
        if (signature !== verifiedSignature.current) { verifiedSignature.current = signature; setSyncVersion((version) => version + 1); }
      } catch (cause) { if (live) setSyncMessage(cause instanceof Error ? cause.message : 'Photo recovery storage could not be read.'); }
    };
    const listener = () => { void read(); };
    listener(); window.addEventListener('frogo:photo-sync-updated', listener);
    return () => { live = false; window.removeEventListener('frogo:photo-sync-updated', listener); };
  }, [workOrderId]);
  useEffect(() => {
    let live = true;
    setLoading(true);
    loadWorkOrderPhotos(workOrderId)
      .then((photos) => { if (live) { setLinked(photos); setReadError(''); } })
      .catch(() => { if (live) setReadError('The saved photo list could not be refreshed. Previously loaded photos remain shown.'); })
      .finally(() => { if (live) setLoading(false); });
    return () => { live = false; };
  }, [workOrderId, reloadKey, syncVersion]);

  const links = documents.split(/[\n\s,]+/).map((entry) => entry.trim()).filter((entry) => entry.startsWith('http'));
  const isImageLink = (url: string) => /\.(jpe?g|png|gif|webp|heic|heif|avif|bmp)(\?|#|$)/i.test(url);
  const rowPhotos: Shown[] = links.filter(isImageLink).map((url, index) => ({ key: `row-${index}-${url}`, url, label: 'Attached photo' }));
  const rowData: Shown[] = documents.startsWith('data:image') ? [{ key: 'row-data', url: documents, label: 'Attached photo' }] : [];
  const cloudPhotos: Shown[] = linked.map((photo) => ({ key: photo.id, url: photo.url, label: [photo.caption || photo.fileName, stampLabel(photo.uploadedAt)].filter(Boolean).join(' · ') }));
  const seen = new Set<string>();
  const photos = [...cloudPhotos, ...rowPhotos, ...rowData].filter((photo) => {
    const duplicate = seen.has(photo.url);
    seen.add(photo.url);
    return !duplicate;
  });
  const hasPhotos = photos.length > 0;
  const otherLinks = links.filter((url) => !isImageLink(url) && !seen.has(url));

  if (loading && !hasPhotos) {
    return <div className="mt-5"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Photos</p><div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3"><div className="h-28 animate-pulse rounded-xl bg-gray-200" /><div className="h-28 animate-pulse rounded-xl bg-gray-200" /></div></div>;
  }
  if (!hasPhotos && otherLinks.length === 0) {
    return <div className="mt-5"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Photos</p><p className="mt-1 text-sm text-gray-500">{syncMessage || readError || 'No photos attached to this work order.'}</p></div>;
  }
  return (
    <div className="mt-5">
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Photos</p>
      {(syncMessage || readError) && <p role="status" className="mt-2 text-sm text-gray-600">{syncMessage || readError}</p>}
      {hasPhotos && (
        <ul className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {photos.map((photo) => {
            const broken = failed.includes(photo.url);
            return (
              <li key={photo.key} className="overflow-hidden rounded-xl border border-gray-300 bg-white">
                {broken ? (
                  <a href={photo.url} target="_blank" rel="noreferrer" className="flex h-28 flex-col items-center justify-center gap-1 bg-gray-100 text-gray-500"><ImageOff size={20} /><span className="text-[10px] font-bold uppercase">Open photo</span></a>
                ) : (
                  <button type="button" onClick={() => setViewing(photo)} aria-label={`View ${photo.label || 'photo'} full size`} className="block w-full">
                    <img src={photo.url} alt={photo.label || 'Work order photo'} loading="lazy" onError={() => setFailed((current) => current.includes(photo.url) ? current : [...current, photo.url])} className="h-28 w-full object-cover" />
                  </button>
                )}
                {photo.label && <p className="truncate px-2 py-1.5 text-[11px] font-semibold text-gray-700">{photo.label}</p>}
              </li>
            );
          })}
        </ul>
      )}
      {otherLinks.map((link) => <a key={link} className="mt-2 block break-all text-sm font-bold text-gray-900" href={link} target="_blank" rel="noreferrer">Open attachment</a>)}
      {viewing && <PhotoLightbox url={viewing.url} label={viewing.label} onClose={() => setViewing(null)} />}
    </div>
  );
}
