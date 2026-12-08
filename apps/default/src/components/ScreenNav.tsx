import { ArrowLeft, X, DoorOpen } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The single navigation affordance rule for Frog OS screens that render their
 * own header (sheets, wizards, panels, inline module views).
 *
 * Pick by MEANING, never by convenience:
 *  - `back`  - go to the previous screen (or its logical parent).
 *  - `close` - dismiss this overlay/modal and stay where you are.
 *  - `exit`  - leave this workflow and return to its module dashboard.
 *
 * The control is always at least 48x48 CSS px, always carries a visible word
 * ("Back" / "Close" / "Exit"), sits upper-left, and inherits its parent text
 * color so the same component reads correctly on dark navy, white, and tinted
 * headers without per-screen color overrides.
 */

export type ScreenNavVariant = 'back' | 'close' | 'exit';
export type ScreenNavTone = 'inherit' | 'on-dark' | 'on-light';

const DEFAULT_LABEL: Record<ScreenNavVariant, string> = {
  back: 'Back',
  close: 'Close',
  exit: 'Exit',
};

const ICON: Record<ScreenNavVariant, typeof ArrowLeft> = {
  back: ArrowLeft,
  close: X,
  exit: DoorOpen,
};

const TONE: Record<ScreenNavTone, string> = {
  inherit: 'border-current/25 text-inherit hover:bg-current/10',
  'on-dark': 'border-white/25 text-white hover:bg-white/15 focus-visible:ring-white/70',
  'on-light': 'border-gray-300 text-gray-900 hover:bg-gray-100 focus-visible:ring-gray-500',
};

export function ScreenNav({
  onNav,
  variant = 'back',
  label,
  ariaLabel,
  tone = 'inherit',
  className,
  disabled = false,
}: {
  onNav: () => void;
  variant?: ScreenNavVariant;
  /** Visible text. Defaults to the variant word. */
  label?: string;
  /** Spoken label, e.g. "Back to Fleet Maintenance". */
  ariaLabel?: string;
  tone?: ScreenNavTone;
  className?: string;
  disabled?: boolean;
}) {
  const Icon = ICON[variant];
  const text = label ?? DEFAULT_LABEL[variant];
  return (
    <button
      type="button"
      onClick={onNav}
      aria-label={ariaLabel ?? text}
      disabled={disabled}
      className={cn(
        'frogos-nav-hit flex shrink-0 items-center justify-center gap-1.5 rounded-xl border px-3 text-sm font-bold',
        'transition-transform active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-1 focus-visible:ring-offset-transparent',
        TONE[tone],
        className,
      )}
    >
      <Icon size={18} aria-hidden="true" />
      <span className="whitespace-nowrap">{text}</span>
    </button>
  );
}

/**
 * Layout rule for full-height panels, exported as ready-made class strings so
 * every screen sizes the same way.
 *
 * `100dvh` tracks the *visible* height (it shrinks when a phone keyboard opens),
 * so the bottom controls never end up under the keyboard. Browsers without
 * `dvh` keep `100vh`, which is what they had before.
 */
export const FROGOS_FULL_HEIGHT = 'h-[100vh] supports-[height:100dvh]:h-[100dvh]';

/** Same rule for a panel that should at least fill the visible screen. */
export const FROGOS_MIN_FULL_HEIGHT = 'min-h-[100vh] supports-[height:100dvh]:min-h-[100dvh]';
