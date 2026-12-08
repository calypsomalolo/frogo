import { useEffect, useState } from 'react';
import { History } from 'lucide-react';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { loadStatusUpdates, statusLabel, updateStamp, type StatusUpdate } from '@/lib/workOrderStatusUpdates';

const pillClass = (value: string) => {
  const label = statusLabel(value);
  if (label === 'Completed') return 'border-emerald-300 bg-emerald-50 text-emerald-900';
  if (label === 'In Progress') return 'border-sky-300 bg-sky-50 text-sky-900';
  if (label === 'Waiting for Parts') return 'border-orange-300 bg-orange-50 text-orange-900';
  if (label === 'On Hold') return 'border-red-300 bg-red-50 text-red-900';
  if (label === 'Ready for Review') return 'border-cyan-300 bg-cyan-50 text-cyan-900';
  return 'border-gray-300 bg-gray-100 text-gray-700';
};

/** Every status update any crew member has saved on this work order, newest first. */
export function WorkOrderStatusTimeline({ workOrderId, reloadKey }: { workOrderId: string; reloadKey?: number }) {
  const [updates, setUpdates] = useState<StatusUpdate[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [viewing, setViewing] = useState<{ url: string; label: string } | null>(null);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setFailed(false);
    loadStatusUpdates(workOrderId)
      .then((rows) => {
        if (!live) return;
        setUpdates(rows);
      })
      .catch(() => {
        if (live) setFailed(true);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [workOrderId, reloadKey]);

  return (
    <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex items-center gap-2">
        <History size={16} className="text-gray-500" />
        <h3 className="text-xs font-black uppercase tracking-wide text-gray-500">Status history</h3>
      </div>
      {loading ? (
        <div className="mt-3 space-y-2">
          <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
          <div className="h-16 animate-pulse rounded-xl bg-gray-200" />
        </div>
      ) : failed ? (
        <p className="mt-3 text-sm text-red-900">The status history could not be loaded. Check the connection and reopen this work order.</p>
      ) : updates.length === 0 ? (
        <p className="mt-3 text-sm text-gray-600">No status updates yet. Press UPDATE STATUS to post the first one for the crew.</p>
      ) : (
        <ol className="mt-3 space-y-3">
          {updates.map((update) => (
            <li key={update.id} className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${pillClass(update.status)}`}>{statusLabel(update.status)}</span>
                {update.percent != null && (
                  <span className="rounded-md border border-gray-300 bg-white px-2.5 py-1 text-xs font-bold text-gray-900">{update.percent}% complete</span>
                )}
              </div>
              <p className="mt-2 text-[11px] font-bold uppercase tracking-wide text-gray-500">
                {update.updatedBy || 'Crew not recorded'} · {updateStamp(update.updatedAt)}
              </p>
              {update.done && (
                <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-900">
                  <span className="font-bold">Completed: </span>
                  {update.done}
                </p>
              )}
              {update.remaining && (
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-gray-900">
                  <span className="font-bold">Remaining: </span>
                  {update.remaining}
                </p>
              )}
              {update.parts && (
                <p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-gray-900">
                  <span className="font-bold">Parts: </span>
                  {update.parts}
                </p>
              )}
              {update.photos.length > 0 && (
                <div className="mt-3 grid grid-cols-3 gap-2">
                  {update.photos.map((url) => (
                    <button
                      key={url}
                      type="button"
                      onClick={() => setViewing({ url, label: `${statusLabel(update.status)} · ${update.updatedBy || 'Crew'}` })}
                      className="overflow-hidden rounded-xl border border-gray-200 bg-gray-100"
                    >
                      <img src={url} alt={`Update photo from ${update.updatedBy || 'crew'}`} className="h-24 w-full object-cover" />
                    </button>
                  ))}
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {viewing && <PhotoLightbox url={viewing.url} label={viewing.label} onClose={() => setViewing(null)} />}
    </section>
  );
}
