import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * The one navigation header every Frog OS screen uses.
 *
 * Rules it enforces so no screen has to remember them:
 *  - Back sits upper-left, with a left arrow AND the word "Back" (never an icon alone).
 *  - The control is at least 48x48 CSS px, high contrast, and always reachable.
 *  - The bar is sticky, sits above page content, and pads for safe areas.
 *  - Below `md` the title stays on one line and truncates, so it never clips
 *    the Back control or forces horizontal scrolling on a narrow phone.
 *  - A Close variant exists for overlays; a plain Exit variant for workflows
 *    that leave a module.
 */

export type NavigationBarVariant = 'back' | 'close' | 'exit';

export type NavigationBarTone = 'dark' | 'light' | 'navy' | 'plain';

export type NavigationBarProps = {
  /** Where the control goes, spoken by a screen reader ("Back to Fleet Maintenance"). */
  backLabel: string;
  onBack: () => void;
  variant?: NavigationBarVariant;
  /** Visible control text. Defaults to Back / Close / Exit. */
  backText?: string;
  title?: string;
  subtitle?: string;
  /** Small overline above the title, e.g. the vessel or module name. */
  overline?: string;
  /** Rendered on the right side of the bar (actions, status chips). */
  right?: ReactNode;
  /** Slot under the title row, for tabs or filters that belong to the header. */
  below?: ReactNode;
  tone?: NavigationBarTone;
  className?: string;
  /** Extra classes for the inner container (width clamps differ per module). */
  containerClassName?: string;
  /**
   * When the app shell already paints a bar above this screen, pass its height
   * (or a CSS length such as `'calc(env(safe-area-inset-top,0px) + 56px)'`) so
   * this bar sticks below it instead of sliding underneath it.
   */
  stickyOffset?: string;
};

const TONE: Record<NavigationBarTone, { bar: string; text: string; sub: string; button: string }> = {
  dark: {
    bar: 'bg-[#091527]/95 backdrop-blur-md border-b border-white/10',
    text: 'text-white',
    sub: 'text-sky-300/80',
    button:
      'border border-white/20 bg-white/10 text-white hover:bg-white/20 active:bg-white/25 focus-visible:ring-white/70',
  },
  light: {
    bar: 'bg-white/95 backdrop-blur-md border-b border-gray-200',
    text: 'text-gray-900',
    sub: 'text-gray-500',
    button:
      'border border-gray-300 bg-white text-gray-900 hover:bg-gray-50 active:bg-gray-100 focus-visible:ring-gray-500',
  },
  navy: {
    bar: 'border-b border-white/10',
    text: 'text-white',
    sub: 'text-white/75',
    button:
      'text-white/90 hover:bg-white/10 active:bg-white/20 focus-visible:ring-white/70 border border-transparent',
  },
  plain: {
    bar: 'bg-transparent',
    text: 'text-current',
    sub: 'text-current opacity-70',
    button: 'text-current hover:bg-current/10 focus-visible:ring-current border border-transparent',
  },
};

const DEFAULT_TEXT: Record<NavigationBarVariant, string> = {
  back: 'Back',
  close: 'Close',
  exit: 'Exit',
};

export function NavigationBar({
  backLabel,
  onBack,
  variant = 'back',
  backText,
  title,
  subtitle,
  overline,
  right,
  below,
  tone = 'dark',
  className,
  containerClassName,
  stickyOffset,
}: NavigationBarProps) {
  const palette = TONE[tone];
  const label = backText ?? DEFAULT_TEXT[variant];
  // Always labelled: an icon alone does not tell a first-time crew member what
  // the control does, so the word wins over the title when space is tight.
  const textClassName = 'whitespace-nowrap';
  const Icon = variant === 'back' ? ArrowLeft : X;

  return (
    <header
      className={cn('sticky z-40 w-full', palette.bar, className)}
      style={{
        top: `var(--frogos-nav-top, ${stickyOffset ?? '0px'})`,
        // Installed (standalone/PWA) mode draws under the status bar, so the
        // bar always clears the notch and paints its own background behind it.
        paddingTop: 'env(safe-area-inset-top, 0px)',
        paddingLeft: 'env(safe-area-inset-left, 0px)',
        paddingRight: 'env(safe-area-inset-right, 0px)',
      }}
    >
      <div
        className={cn(
          'mx-auto flex w-full max-w-lg items-center gap-1.5 px-2.5 py-2 sm:gap-2 sm:px-3',
          containerClassName,
        )}
      >
        <button
          type="button"
          onClick={onBack}
          aria-label={backLabel}
          className={cn(
            'flex min-h-12 min-w-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold transition-colors focus-visible:outline-none focus-visible:ring-2',
            palette.button,
          )}
        >
          <Icon size={20} aria-hidden="true" />
          <span className={textClassName}>{label}</span>
        </button>

        <div className="min-w-0 flex-1 text-center">
          {overline ? (
            <p className={cn('truncate text-[10px] font-bold uppercase tracking-[0.18em]', palette.sub)}>
              {overline}
            </p>
          ) : null}
          {title ? (
            <h1
              className={cn('truncate text-[16px] font-extrabold leading-tight', palette.text)}
              style={{ fontFamily: 'Fredoka One, sans-serif' }}
            >
              {title}
            </h1>
          ) : null}
          {subtitle ? (
            <p className={cn('truncate text-[11px] font-semibold', palette.sub)}>{subtitle}</p>
          ) : null}
        </div>

        <div className="flex min-h-12 min-w-12 shrink-0 items-center justify-end gap-1.5">{right}</div>
      </div>
      {below ? <div className="mx-auto w-full max-w-lg px-3 pb-2">{below}</div> : null}
    </header>
  );
}

/**
 * A tiny helper for the common case: the crew pressed Back on a screen that may
 * hold unsaved work. Resolve once, then run the caller's exit action.
 */
export function useNavigationBarState() {
  const mounted = useRef(true);
  const [busy, setBusy] = useState(false);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const run = useCallback(async (fn: () => void | Promise<void>) => {
    if (busy) return;
    setBusy(true);
    try {
      await fn();
    } finally {
      if (mounted.current) setBusy(false);
    }
  }, [busy]);
  return { busy, run };
}
