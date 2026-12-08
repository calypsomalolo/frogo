import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import { FROGO_MARK, MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';

export const VESSEL_LABEL: Record<string, string> = {
  Calypso: 'Calypso',
  Malolo: 'Malolo',
  Quicksilver: 'QuickSilver',
};
export const vesselLabel = (name: string) => VESSEL_LABEL[name] ?? name;

/** The vessel photograph, with a plain fallback when the picture cannot load. */
export function VesselLogo({ vessel, size = 56 }: { vessel: string; size?: number }) {
  const [failed, setFailed] = useState(false);
  const photo = vesselPhoto(vessel);
  useEffect(() => setFailed(false), [vessel]);
  return (
    <span
      className="flex shrink-0 items-center justify-center overflow-hidden rounded-xl border-2 border-white/25 bg-white/10"
      style={{ width: size, height: size }}
    >
      {photo && !failed ? (
        <img
          src={photo}
          alt={`${vesselLabel(vessel)}`}
          className="h-full w-full object-cover"
          onError={() => setFailed(true)}
        />
      ) : (
        <span className="text-[13px] font-black text-white/80">{vesselLabel(vessel).slice(0, 2)}</span>
      )}
    </span>
  );
}

type Props = {
  title: string;
  vessel: string;
  onBack: () => void;
  children: ReactNode;
  /** Rendered under the header, inside the scrolling area. */
  below?: ReactNode;
  /** The name of the screen Back returns to, spoken to a screen reader. */
  backLabel?: string;
};

/**
 * The one frame every Information Center screen uses: the boat is always on screen, the
 * back arrow always returns one level, and the content scrolls in one column.
 */
export function InfoShell({ title, vessel, onBack, children, below, backLabel }: Props) {
  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-[#F4F6F9] text-[#17212B] [color-scheme:light]">
      <header
        className="sticky top-0 z-30"
        style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <div className="mx-auto grid w-full max-w-[560px] grid-cols-[auto_1fr_44px] items-center gap-2 px-3 pb-3 pt-2.5 md:max-w-[820px]">
          <button
            type="button"
            onClick={onBack}
            aria-label={backLabel ? `Back to ${backLabel}` : "Go back"}
            className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <VesselLogo vessel={vessel} size={40} />
            <h1 className="min-w-0 text-left leading-none text-white">
              <span className="block truncate text-[12px] font-bold tracking-[0.16em] text-white/70">
                {vesselLabel(vessel).toUpperCase()}
              </span>
              <span className="mt-1 block truncate text-[19px] font-black tracking-tight">{title}</span>
            </h1>
          </div>
          <span className="flex h-11 w-11 items-center justify-center overflow-hidden rounded-xl bg-[#7BC96F]">
            <img src={FROGO_MARK} alt="" className="h-11 w-11 object-cover" />
          </span>
        </div>
      </header>
      {below}
      <main className="mx-auto w-full max-w-[430px] px-4 pb-16 pt-4 md:max-w-[820px]">{children}</main>
    </div>
  );
}

export function InfoLoading({ label }: { label: string }) {
  return (
    <div
      role="status"
      className="flex items-center gap-3 rounded-2xl border border-[#DDE3EA] bg-white px-4 py-5"
    >
      <Loader2 size={20} className="animate-spin text-[#52606D]" aria-hidden />
      <span className="text-[14px] font-semibold text-[#52606D]">{label}</span>
    </div>
  );
}

export function InfoError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="rounded-2xl border border-[#E8C9C4] bg-[#FDF3F1] px-4 py-4">
      <p className="text-[14px] font-semibold text-[#8A2B20]">{message}</p>
      <button
        type="button"
        onClick={onRetry}
        className="mt-2 min-h-11 rounded-lg px-3 text-[14px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
        style={{ color: MAINTENANCE_NAVY }}
      >
        Try again
      </button>
    </div>
  );
}

export function InfoEmpty({ title, detail }: { title: string; detail: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-[#C3CBD5] bg-white px-4 py-6 text-center">
      <p className="text-[15px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>
        {title}
      </p>
      <p className="mt-1 text-[13px] font-medium text-[#52606D]">{detail}</p>
    </div>
  );
}

/** One labelled fact. A blank value is shown as not recorded, never filled in. */
export function InfoFact({
  label,
  value,
  missing = 'Not recorded',
}: {
  label: string;
  value: string | null | undefined;
  missing?: string;
}) {
  const text = (value ?? '').trim();
  return (
    <div className="flex items-start justify-between gap-3 border-b border-[#EDF0F4] py-2 last:border-b-0">
      <dt className="text-[13px] font-semibold text-[#52606D]">{label}</dt>
      <dd
        className={
          text
            ? 'max-w-[62%] break-words text-right text-[14px] font-bold text-[#17212B]'
            : 'max-w-[62%] text-right text-[13px] font-semibold text-[#8A94A3]'
        }
      >
        {text || missing}
      </dd>
    </div>
  );
}

export function InfoSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-4">
      <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
        {title}
      </h2>
      <div className="mt-2 rounded-2xl border border-[#DDE3EA] bg-white px-4 py-1.5">{children}</div>
    </section>
  );
}
