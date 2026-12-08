import { useEffect } from 'react';
import { X } from 'lucide-react';

/** Full-screen photo viewer used by the work order photo row and galleries. */
export function PhotoLightbox({ url, label, onClose }: { url: string; label?: string; onClose: () => void }) {
  useEffect(() => {
    const escape = (event: KeyboardEvent) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', escape);
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', escape); document.body.style.overflow = previous; };
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label={label || 'Photo'} className="fixed inset-0 z-[10050] flex flex-col bg-black/95" onClick={onClose}>
      <div className="flex items-center gap-3 px-4 pb-3" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <p className="min-w-0 flex-1 truncate text-sm font-bold text-white">{label || 'Photo'}</p>
        <button type="button" onClick={onClose} aria-label="Close photo" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl bg-white/15 text-white">
          <X size={20} />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center p-3">
        <img src={url} alt={label || 'Work order photo'} onClick={(event) => event.stopPropagation()} className="max-h-full max-w-full object-contain" />
      </div>
      <p className="px-4 pb-6 text-center text-xs font-semibold text-white/60">Tap anywhere to close</p>
    </div>
  );
}
