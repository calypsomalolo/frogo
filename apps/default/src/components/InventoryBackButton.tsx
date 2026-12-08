import { cn } from '@/lib/utils';

const INK = '#0f2233';
const HAIRLINE = '#cfe3ef';

/**
 * The way back out of an inventory sub-screen: a left arrow in the upper-right of the
 * header, beside the title, with the word "Back" spelled out and a 48px touch target.
 *
 * It is one component rather than a button copied into each screen, so every inventory
 * screen keeps the same size, wording and hit area. Below 360px the label is dropped and
 * the arrow alone stays, so a tiny phone header never overflows sideways.
 */
export function InventoryBackButton({
  onBack,
  label = 'Back',
  ariaLabel,
  className,
}: {
  onBack: () => void;
  /** The visible word. Defaults to "Back". */
  label?: string;
  /** What a screen reader announces, when the plain word would be vague. */
  ariaLabel?: string;
  className?: string;
}) {
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={ariaLabel ?? label}
      className={cn(
        'flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-[14px] font-bold transition-transform active:scale-95 focus-visible:outline-none focus-visible:ring-2',
        className,
      )}
      style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
    >
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke={INK}
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <line x1="19" y1="12" x2="5" y2="12" />
        <polyline points="12 19 5 12 12 5" />
      </svg>
      <span className="hidden min-[360px]:inline">{label}</span>
    </button>
  );
}

export default InventoryBackButton;
