import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The visible way out of a bottom sheet or a full-height overlay that has no
 * header of its own. It is deliberately a real 48px control with the word
 * "Close" beside the icon, because a drag handle and a dimmed backdrop are not
 * navigation a first-time crew member can find.
 */
export function SheetCloseButton({
  onClose,
  label = 'Close',
  className,
  tone = 'light',
}: {
  onClose: () => void;
  label?: string;
  className?: string;
  tone?: 'light' | 'dark';
}) {
  return (
    <button
      type="button"
      onClick={onClose}
      aria-label={label}
      className={cn(
        'flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-2.5 text-[14px] font-bold transition-transform active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent',
        tone === 'dark'
          ? 'border-white/25 text-white hover:bg-white/15 focus-visible:ring-white/70'
          : 'border-current/25 hover:bg-current/10 focus-visible:ring-current',
        className,
      )}
    >
      <X size={18} aria-hidden="true" />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}
