import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, ChevronRight } from 'lucide-react';
import { FROGO_MARK, MAINTENANCE_NAVY } from '@/config/maintenanceHome';

/**
 * The one frame every Crew Resources screen shares, drawn from the Maintenance
 * home screen: the navy FROG OS header with a single Back control, a light page,
 * and a reading column that widens on iPad and desktop.
 *
 * This file holds presentation only. It never reads or writes data, and it has
 * no second or floating Back button: the header control is the only one.
 */

/** Chips, cards and table borders, the same greys the Maintenance screens use. */
export const CREW_INK = '#17212B';
export const CREW_MUTED = '#52606D';
export const CREW_LINE = '#DDE3EA';
export const CREW_FAINT = '#F4F6F9';

type ShellProps = {
  /** Shown under FROG OS in the navy header. */
  title: string;
  /** Spoken name of the screen Back returns to, for example "Crew Resources". */
  backLabel: string;
  onBack: () => void;
  children: ReactNode;
  /** The document title while this screen is open. */
  documentTitle?: string;
};

export function CrewHeader({ title, backLabel, onBack }: Omit<ShellProps, 'children' | 'documentTitle'>) {
  return (
    <header
      className="sticky top-0 z-30"
      style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
    >
      <div className="mx-auto grid w-full max-w-[560px] grid-cols-[auto_1fr_44px] items-start gap-2 px-3 pb-3 pt-2.5 md:max-w-[900px]">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${backLabel.replace(/^Back to\s+/i, '')}`}
          className="mt-1 flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <ArrowLeft size={20} aria-hidden="true" />
          Back
        </button>
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-[#7BC96F]">
            <img src={FROGO_MARK} alt="" className="h-11 w-11 object-cover" />
          </span>
          <h1 className="min-w-0 text-left leading-none text-white">
            <span className="block truncate text-[15px] font-bold tracking-[0.18em] text-white/70">FROG OS</span>
            <span className="mt-1 block truncate text-[24px] font-black tracking-tight">{title}</span>
          </h1>
        </div>
        <span aria-hidden className="h-11 w-11" />
      </div>
    </header>
  );
}

export function CrewScreenShell({ title, backLabel, onBack, children, documentTitle }: ShellProps) {
  useEffect(() => {
    if (!documentTitle) return;
    document.title = documentTitle;
    return () => {
      document.title = 'Frog OS';
    };
  }, [documentTitle]);

  return (
    <div className="fixed inset-0 z-[9950] overflow-y-auto overscroll-contain bg-white text-[#17212B] [color-scheme:light]">
      <CrewHeader title={title} backLabel={backLabel} onBack={onBack} />
      <main className="mx-auto w-full max-w-[430px] px-4 pb-16 pt-5 md:max-w-[900px]">{children}</main>
    </div>
  );
}

/**
 * The same navy band as the full screen header, for a panel that opens over a
 * page the crew member is still looking at. One heading, one Back control.
 */
export function CrewPanelHeader({ title, backLabel, onBack }: Omit<ShellProps, 'children' | 'documentTitle'>) {
  return (
    <header
      className="sticky top-0 z-30 rounded-t-2xl"
      style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 0px)' }}
    >
      <div className="grid grid-cols-[auto_1fr] items-center gap-2 px-2.5 py-2.5">
        <button
          type="button"
          onClick={onBack}
          aria-label={`Back to ${backLabel.replace(/^Back to\s+/i, '')}`}
          className="flex min-h-11 shrink-0 items-center justify-center gap-1 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <ArrowLeft size={19} aria-hidden="true" />
          Back
        </button>
        <h2 className="min-w-0 truncate text-right text-[17px] font-black tracking-tight text-white">{title}</h2>
      </div>
    </header>
  );
}

/** A section heading in the same weight, size and navy as the Maintenance screens. */
export function CrewSectionTitle({ children }: { children: ReactNode }) {
  return (
    <h2 className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
      {children}
    </h2>
  );
}

/** The grey line of guidance that sits under a heading on the Maintenance home. */
export function CrewSectionNote({ children }: { children: ReactNode }) {
  return (
    <p className="mt-1 text-[13px] font-semibold" style={{ color: CREW_MUTED }}>
      {children}
    </p>
  );
}

type CrewButtonProps = {
  label: string;
  detail?: string;
  /** Solid fill, the same role the Maintenance action buttons play. */
  color: string;
  /** One shade darker, for the depth edge and the shadow. */
  shade: string;
  icon?: ReactNode;
  /** A short count kept on the label line, for example "6 codes". */
  badge?: string;
  onClick?: () => void;
  href?: string;
  /** Set when the button opens a file or page outside the app. */
  external?: boolean;
  /** Extra layout classes, for a button that sits inside a panel. */
  className?: string;
};

/**
 * One large filled button: solid colour, white icon in a soft well, a bold label
 * and a plain-English detail line. This is the same shape as the Maintenance
 * home buttons, so a crew member recognises a door wherever they see one.
 */
export function CrewButton({ label, detail, color, shade, icon, badge, onClick, href, external, className: extraClass }: CrewButtonProps) {
  const body = (
    <>
      {icon ? (
        <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
          {icon}
        </span>
      ) : null}
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[19px] font-extrabold leading-tight">{label}</span>
          {badge ? (
            <span className="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-black tabular-nums">{badge}</span>
          ) : null}
        </span>
        {detail ? <span className="mt-1 block text-[13px] font-medium leading-snug text-white">{detail}</span> : null}
      </span>
      <ChevronRight size={20} className="shrink-0 text-white/80" aria-hidden />
    </>
  );

  const className = `${'flex w-full min-h-[72px] items-center gap-3.5 rounded-2xl px-4 py-4 text-left text-white transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none'}${extraClass ? ` ${extraClass}` : ''}`;
  const style = {
    background: color,
    border: `2px solid ${shade}`,
    boxShadow: `0 12px 24px -18px ${shade}`,
    ['--tw-ring-color' as string]: color,
  };

  if (href) {
    return (
      <a
        href={href}
        className={className}
        style={style}
        {...(external ? { target: '_blank', rel: 'noopener noreferrer' } : {})}
      >
        {body}
      </a>
    );
  }

  return (
    <button type="button" onClick={onClick} className={className} style={style}>
      {body}
    </button>
  );
}

/** Quiet white button for a secondary action beside a filled one. */
export function CrewQuietButton({
  label,
  icon,
  onClick,
  href,
}: {
  label: string;
  icon?: ReactNode;
  onClick?: () => void;
  href?: string;
}) {
  const className =
    'inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#C3CBD5] bg-white px-4 text-[15px] font-extrabold text-[#17212B] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25';
  if (href) {
    return (
      <a href={href} target="_blank" rel="noopener noreferrer" className={className}>
        {icon}
        {label}
      </a>
    );
  }
  return (
    <button type="button" onClick={onClick} className={className}>
      {icon}
      {label}
    </button>
  );
}

/** A white rounded panel holding one block of text. */
export function CrewPanel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <section className={`rounded-2xl border border-[#DDE3EA] bg-white px-4 py-3.5 ${className ?? ''}`}>
      {children}
    </section>
  );
}

/**
 * Status pill that always carries the meaning in words too, so colour is never
 * the only signal.
 */
export function CrewStatusPill({ tone, children }: { tone: 'good' | 'warn' | 'bad'; children: ReactNode }) {
  const palette = {
    good: { background: '#EEF6EF', color: '#1F5C36', border: '1px solid #C9E2CF' },
    warn: { background: '#FDF6E8', color: '#8A5A0B', border: '1px solid #EBD6A8' },
    bad: { background: '#FDF3F1', color: '#8A2B20', border: '1px solid #E8C9C4' },
  }[tone];
  return (
    <span
      className="inline-flex items-center rounded-full px-2.5 py-1 text-[11px] font-extrabold leading-none"
      style={palette}
    >
      {children}
    </span>
  );
}

/** Two columns once there is room (iPad and desktop), one column on a phone. */
export const CREW_TILE_GRID = 'grid grid-cols-1 gap-3 md:grid-cols-2 md:gap-4';

/**
 * A boat photograph keyed on the stored vessel name. A name without a picture
 * falls back to its first two letters, so a tile never renders broken art.
 */
const BOAT_PHOTOS: Record<string, string> = {
  Calypso: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg',
  Malolo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg',
  Quicksilver: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg',
};

export function boatPhoto(name: string): string | undefined {
  return Object.entries(BOAT_PHOTOS).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];
}

export function BoatImage({ name, size = 52 }: { name: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const photo = boatPhoto(name);
  useEffect(() => setFailed(false), [name]);
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white"
      style={{ width: size, height: size, border: '2px solid rgba(255,255,255,0.35)' }}
    >
      {photo && !failed ? (
        <img
          src={photo}
          alt=""
          className="h-full w-full object-contain"
          loading="eager"
          decoding="async"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="text-[13px] font-black text-[#17212B]">{name.slice(0, 2).toUpperCase()}</span>
      )}
    </span>
  );
}

/** Small uppercase label used above a value, matching the Information Center. */
export function CrewEyebrow({ children }: { children: ReactNode }) {
  return <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-[#52606D]">{children}</p>;
}
