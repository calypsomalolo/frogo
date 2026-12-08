import { ArrowLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The inline Back control for panels that render their own header instead of
 * using NavigationBar. Same rules as the shared bar: left arrow plus the word
 * "Back" upper-left, at least 48x48 CSS px, visible focus ring.
 *
 * Colors are inherited (`text-current`, transparent border with `border-current`)
 * so the control adopts whatever header it lands in - dark navy maintenance
 * screens and white inventory screens alike - without per-screen overrides.
 * Pass `tone="solid"` for a filled chip on busy backgrounds.
 */
export function BackLink({
  onBack,
  label = 'Back',
  ariaLabel,
  className,
  tone = 'quiet',
  disabled = false,
}: {
  onBack: () => void;
  /** Visible text. Defaults to "Back". */
  label?: string;
  /** Spoken label, e.g. "Back to Fleet Maintenance". */
  ariaLabel?: string;
  className?: string;
  tone?: 'quiet' | 'solid';
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onBack}
      aria-label={ariaLabel ?? label}
      disabled={disabled}
      className={cn(
        'flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border text-sm font-bold',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-offset-1',
        'disabled:cursor-not-allowed disabled:opacity-60 active:scale-[0.98] transition-transform',
        tone === 'solid'
          ? 'border-black/10 bg-white/90 px-4 shadow-sm text-inherit'
          : 'border-current/25 px-4',
        className,
      )}
    >
      <ArrowLeft size={18} aria-hidden="true" />
      <span className="whitespace-nowrap">{label}</span>
    </button>
  );
}
