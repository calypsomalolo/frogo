import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  CalendarDays,
  Camera,
  Check,
  CheckCircle2,
  Library,
  Settings,
  Wrench,
} from 'lucide-react';
import {
  FROGO_MARK,
  MAINTENANCE_ACTIONS,
  MAINTENANCE_NAVY,
  vesselPhoto,
  type MaintenanceActionId,
} from '@/config/maintenanceHome';
import { VESSEL_NAMES, type VesselName } from '@/stores/maintenanceSelectionStore';

const ACTION_ICON = {
  fixing: Wrench,
  due: CalendarDays,
  report: Camera,
  record: CheckCircle2,
  information: BookOpen,
  library: Library,
} as const;

type Props = {
  vessel: VesselName;
  onSelectVessel: (vessel: VesselName) => void;
  onAction: (action: MaintenanceActionId) => void;
  onBack: () => void;
  onOpenAdmin: () => void;
  loading?: boolean;
  counts?: { fixing: number; due: number } | null;
  /** Set when the maintenance records could not be read. The five actions still work. */
  error?: string;
  onRetry?: () => void;
};

/**
 * What the crew sees. The stored value keeps the backend spelling ("Quicksilver")
 * so records still match; only the label is capitalised as the approved design shows.
 */
const VESSEL_LABEL: Record<VesselName, string> = {
  Calypso: 'Calypso',
  Malolo: 'Malolo',
  Quicksilver: 'QuickSilver',
};
const labelFor = (name: string) => VESSEL_LABEL[name as VesselName] ?? name;

/** One vessel tile: photo on top, name and tick below. Selection is a navy frame plus a tick, never colour alone. */
function VesselTile({ name, selected, onSelect }: { name: VesselName; selected: boolean; onSelect: () => void }) {
  const [photoFailed, setPhotoFailed] = useState(false);
  const photo = vesselPhoto(name);
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={selected}
      aria-label={`Choose ${labelFor(name)}${selected ? ' (selected)' : ''}`}
      className="flex min-h-[140px] flex-col overflow-hidden rounded-2xl bg-white text-left transition-transform duration-200 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/30 motion-reduce:transition-none"
      style={{
        border: selected ? `3px solid ${MAINTENANCE_NAVY}` : '3px solid #DDE3EA',
        boxShadow: selected ? '0 14px 28px -16px rgba(18,41,74,0.65)' : '0 4px 14px -10px rgba(18,41,74,0.4)',
      }}
    >
      {/* The whole logo sits inside a fixed square, so no part of it is ever cropped. */}
      <div className="relative flex h-[92px] w-full items-center justify-center overflow-hidden bg-white p-2 sm:h-[128px] sm:p-3">
        {photoFailed || !photo ? (
          <div className="flex h-full w-full items-center justify-center rounded-lg" style={{ background: '#EEF2F7' }}>
            <span className="text-2xl font-black" style={{ color: MAINTENANCE_NAVY }}>
              {name.slice(0, 2).toUpperCase()}
            </span>
          </div>
        ) : (
          <img
            src={photo}
            alt={`${labelFor(name)} logo`}
            loading="eager"
            decoding="async"
            onError={() => setPhotoFailed(true)}
            className="mx-auto block h-full w-full object-contain"
            style={{ objectFit: 'contain', objectPosition: 'center' }}
          />
        )}
      </div>
      <div className="flex min-h-[50px] items-center gap-1.5 px-3 py-2.5">
        <span className="min-w-0 flex-1 truncate text-[16px] font-extrabold" style={{ color: '#17212B' }}>
          {labelFor(name)}
        </span>
        <span
          aria-hidden
          className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border-2"
          style={{
            borderColor: selected ? MAINTENANCE_NAVY : '#C3CBD5',
            background: selected ? MAINTENANCE_NAVY : '#FFFFFF',
            color: '#FFFFFF',
          }}
        >
          {selected ? <Check size={15} strokeWidth={3} /> : null}
        </span>
      </div>
    </button>
  );
}

/** One full-width filled action button: solid colour, white icon, label and a plain-English detail line. */
function ActionButton({
  actionId,
  count,
  onPress,
}: {
  actionId: MaintenanceActionId;
  count?: number;
  onPress: () => void;
}) {
  const action = MAINTENANCE_ACTIONS.find((item) => item.id === actionId);
  if (!action) return null;
  const Icon = ACTION_ICON[action.id];
  return (
    <button
      type="button"
      onClick={onPress}
      className="flex min-h-[72px] w-full items-center gap-3.5 rounded-2xl px-4 py-4 text-left text-white transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none"
      style={{
        background: action.color,
        border: `2px solid ${action.shade}`,
        boxShadow: `0 12px 24px -18px ${action.shade}`,
        ['--tw-ring-color' as string]: action.color,
      }}
    >
      <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center">
        <Icon size={28} strokeWidth={2.4} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="flex items-center gap-2">
          <span className="min-w-0 truncate text-[19px] font-extrabold leading-tight">{action.label}</span>
          {count != null && count > 0 ? (
            <span className="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-black tabular-nums" aria-label={`${count} open`}>
              {count}
            </span>
          ) : null}
        </span>
        <span className="mt-1 block text-[13px] font-medium leading-snug text-white">{action.detail}</span>
      </span>
    </button>
  );
}

export function MaintenanceHomeScreen({ vessel, onSelectVessel, onAction, onBack, onOpenAdmin, loading, counts, error, onRetry }: Props) {
  useEffect(() => {
    document.title = 'Frog OS Maintenance';
  }, []);
  const statusCopy = useMemo(() => {
    if (loading) return 'Checking the records';
    if (!counts) return '';
    return `${counts.fixing} open · ${counts.due} due soon`;
  }, [counts, loading]);

  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-white text-[#17212B] [color-scheme:light]">
      <header
        className="sticky top-0 z-30"
        style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <div className="mx-auto grid w-full max-w-[560px] grid-cols-[auto_1fr_44px] items-start gap-2 px-3 pb-3 pt-2.5 md:max-w-[820px]">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to Frogo OS home"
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
              <span className="mt-1 block truncate text-[24px] font-black tracking-tight">Maintenance</span>
            </h1>
          </div>
          <button
            type="button"
            onClick={onOpenAdmin}
            aria-label="Advanced maintenance settings"
            className="mt-1 flex h-11 w-11 items-center justify-center rounded-xl text-white/80 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <Settings size={21} />
          </button>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[430px] px-4 pb-12 pt-5 md:max-w-[820px]">
        <section aria-labelledby="step-one">
          <h2 id="step-one" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
            1. Choose a Boat
          </h2>
          <div className="mt-2.5 grid grid-cols-3 gap-2.5 md:gap-4">
            {VESSEL_NAMES.map((name) => (
              <VesselTile key={name} name={name} selected={vessel === name} onSelect={() => onSelectVessel(name)} />
            ))}
          </div>
        </section>

        <section aria-labelledby="step-two" className="mt-6">
          <h2 id="step-two" className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
            2. What Do You Want to Do?
          </h2>
          <p className="mt-1 text-[13px] font-semibold" style={{ color: '#52606D' }}>
            {labelFor(vessel)}
            {statusCopy ? ` · ${statusCopy}` : ''}
          </p>
          {error ? (
            <div role="status" className="mt-3 rounded-xl border border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2.5">
              <p className="text-[13px] font-semibold" style={{ color: '#8A2B20' }}>{error}</p>
              {onRetry ? (
                <button
                  type="button"
                  onClick={onRetry}
                  className="mt-1.5 min-h-11 rounded-lg px-3 text-[13px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                  style={{ color: MAINTENANCE_NAVY }}
                >
                  Try again
                </button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-3.5 space-y-3">
            {MAINTENANCE_ACTIONS.map((action) => (
              <ActionButton
                key={action.id}
                actionId={action.id}
                count={action.id === 'fixing' ? counts?.fixing : action.id === 'due' ? counts?.due : undefined}
                onPress={() => onAction(action.id)}
              />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
