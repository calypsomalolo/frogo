import { ArrowLeft, CheckCircle2, PencilLine, Wrench } from 'lucide-react';
import { MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';

export type RecordWorkRoute = 'scheduled' | 'repair' | 'other';

const VESSEL_LABEL: Record<string, string> = { Calypso: 'Calypso', Malolo: 'Malolo', Quicksilver: 'QuickSilver' };
export const vesselLabel = (name: string) => VESSEL_LABEL[name] ?? name;

const CHOICES: {
  id: RecordWorkRoute;
  title: string;
  detail: string;
  color: string;
  shade: string;
  icon: 'check' | 'wrench' | 'pencil';
}[] = [
  {
    id: 'scheduled',
    title: 'Complete a Scheduled Service',
    detail: 'The work was already on the boat\u2019s schedule.',
    color: '#DE7C10',
    shade: '#B3610A',
    icon: 'check',
  },
  {
    id: 'repair',
    title: 'Complete an Existing Repair',
    detail: 'Someone already reported it in What Needs Fixing.',
    color: '#C4392B',
    shade: '#9B2A20',
    icon: 'wrench',
  },
  {
    id: 'other',
    title: 'Record Other Completed Work',
    detail: 'Something else got done that was not on a list.',
    color: '#2E7D4F',
    shade: '#21603B',
    icon: 'pencil',
  },
];

/**
 * The first screen behind the green Record Completed Work button.
 *
 * The boat chosen on the maintenance home screen is carried in and shown with its full
 * logo, so the crew never re-picks a boat and never records work onto the wrong one.
 * The three choices are the only decision this screen asks for.
 */
export function RecordWorkHub({ vessel, onChoose, onBack }: {
  vessel: string;
  onChoose: (route: RecordWorkRoute) => void;
  onBack: () => void;
}) {
  const photo = vesselPhoto(vessel);
  const label = vesselLabel(vessel);
  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-[#F7F8FA] [color-scheme:light]">
      <header className="sticky top-0 z-20" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button
            type="button"
            onClick={onBack}
            aria-label="Back to the maintenance menu"
            className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl px-3 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            <ArrowLeft size={20} aria-hidden="true" /> Back
          </button>
          <h1 className="min-w-0 flex-1 truncate text-[18px] font-extrabold text-white">Record Completed Work</h1>
        </div>
      </header>

      <main className="mx-auto w-full max-w-[430px] px-4 pb-[max(env(safe-area-inset-bottom,0px),20px)] pt-4 md:max-w-[560px]">
        <section className="flex items-center gap-3 rounded-2xl border-2 border-[#E2E6EC] bg-white p-3">
          {photo ? (
            <img src={photo} alt={`${label} logo`} className="h-16 w-16 shrink-0 rounded-xl border border-[#E2E6EC] bg-white object-contain p-1" />
          ) : (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-xl border border-[#E2E6EC] bg-[#EEF2F7] text-lg font-black" style={{ color: MAINTENANCE_NAVY }}>
              {label.slice(0, 2).toUpperCase()}
            </div>
          )}
          <div className="min-w-0">
            <p className="text-[12px] font-bold uppercase tracking-[0.16em] text-[#7B8794]">Recording work on</p>
            <p className="truncate text-[24px] font-black leading-tight" style={{ color: MAINTENANCE_NAVY }}>{label}</p>
          </div>
        </section>

        <h2 className="mt-5 text-[20px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
          What did you finish?
        </h2>
        <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>Tap one. Each takes a few taps to record.</p>

        <div className="mt-4 space-y-3">
          {CHOICES.map((choice) => (
            <button
              key={choice.id}
              type="button"
              onClick={() => onChoose(choice.id)}
              className="flex min-h-[92px] w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-white shadow-[0_10px_22px_-14px_rgba(18,41,74,0.75)] transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/30 motion-reduce:transform-none"
              style={{ background: choice.color, border: `2px solid ${choice.shade}` }}
            >
              <span aria-hidden className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-white/20">
                {choice.icon === 'wrench'
                  ? <Wrench size={26} aria-hidden />
                  : choice.icon === 'pencil'
                    ? <PencilLine size={26} aria-hidden />
                    : <CheckCircle2 size={26} aria-hidden />}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[18px] font-extrabold leading-tight">{choice.title}</span>
                <span className="mt-0.5 block text-[13px] font-semibold text-white/85">{choice.detail}</span>
              </span>
              <span aria-hidden className="shrink-0 text-[22px] leading-none">&rsaquo;</span>
            </button>
          ))}
        </div>

        <p className="mt-5 text-center text-[13px] font-semibold" style={{ color: '#7B8794' }}>
          Not sure? Pick the closest one. You can always add a note.
        </p>
      </main>
    </div>
  );
}
