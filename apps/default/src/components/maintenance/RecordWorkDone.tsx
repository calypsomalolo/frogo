import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';
import { vesselLabel } from '@/components/maintenance/RecordWorkHub';
import type { CompletionNotice } from '@/components/maintenance/RecordScheduledService';

const prettyDate = (value: string) => {
  const raw = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return value || 'Not recorded';
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${raw}T12:00:00`));
};

/**
 * The one confirmation screen for every way work gets recorded.
 *
 * It is only shown after the primary record has been confirmed saved, so the heading
 * never claims success for a write that did not land. Supporting writes that did not
 * save are listed here in plain words, next to the way to fix them.
 */
export function RecordWorkDone({ notice, onRecordMore, onReturn }: {
  notice: CompletionNotice;
  onRecordMore: () => void;
  onReturn: () => void;
}) {
  const label = vesselLabel(notice.vessel);
  const photo = vesselPhoto(notice.vessel);
  const row = (term: string, value: string) => (
    <div className="flex items-start gap-3 border-b border-[#EDF1F5] py-3 last:border-0 last:pb-0">
      <dt className="w-24 shrink-0 text-[12px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>{term}</dt>
      <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[16px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{value}</dd>
    </div>
  );
  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-white [color-scheme:light]">
      <div className="mx-auto flex min-h-full w-full max-w-[430px] flex-col px-5 pb-[max(env(safe-area-inset-bottom,0px),20px)] pt-8 md:max-w-[560px]">
        <div className="flex flex-col items-center text-center">
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#E8F5EE]">
            <CheckCircle2 size={58} className="text-[#2E7D4F]" aria-hidden />
          </div>
          <h1 className="mt-4 text-[24px] font-black uppercase leading-tight tracking-wide" style={{ color: MAINTENANCE_NAVY }}>
            {notice.title}
          </h1>
          <p className="mt-1 text-[15px] font-semibold" style={{ color: '#52606D' }}>It is in the maintenance history.</p>
        </div>

        <div className="mt-5 flex items-center gap-3 rounded-2xl border-2 border-[#E2E6EC] p-3">
          {photo ? <img src={photo} alt={`${label} logo`} className="h-14 w-14 shrink-0 rounded-xl border border-[#E2E6EC] bg-white object-contain p-1" /> : null}
          <div className="min-w-0">
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-[#7B8794]">Vessel</p>
            <p className="truncate text-[20px] font-black leading-tight" style={{ color: MAINTENANCE_NAVY }}>{label}</p>
          </div>
        </div>

        <dl className="mt-3 rounded-2xl border-2 border-[#E2E6EC] px-4 pb-3 pt-1">
          {row('Equipment', notice.equipment || 'Not specified')}
          {row('Work', notice.work)}
          {row('Done by', notice.person || 'Not recorded')}
          {row('Date', prettyDate(notice.date))}
          {row('Schedule', notice.next)}
        </dl>

        {notice.warnings.length > 0 ? (
          <div role="status" className="mt-3 rounded-2xl border-2 border-[#E8C77A] bg-[#FDF6E6] p-4">
            <p className="flex items-center gap-2 text-[15px] font-extrabold" style={{ color: '#6A4A00' }}>
              <AlertTriangle size={18} aria-hidden /> Saved, with one thing to check
            </p>
            <ul className="mt-2 list-disc space-y-1 pl-5 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>
              {notice.warnings.map((warning) => <li key={warning}>{warning}</li>)}
            </ul>
          </div>
        ) : null}

        <button
          type="button"
          onClick={onRecordMore}
          className="mt-6 flex min-h-16 w-full items-center justify-center rounded-2xl bg-[#2E7D4F] text-[17px] font-extrabold text-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30"
          style={{ border: '2px solid #21603B' }}
        >
          Record More Work
        </button>
        <button
          type="button"
          onClick={onReturn}
          className="mt-3 flex min-h-16 w-full items-center justify-center rounded-2xl border-2 border-[#C9D2DC] bg-white text-[17px] font-extrabold text-[#17212B] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/20"
        >
          Return to Maintenance
        </button>
      </div>
    </div>
  );
}
