import { TriangleAlert } from 'lucide-react';

/**
 * Inline Dinner Cruise status note. It never blocks: the mandatory entry lives in the
 * popup, and this line only shows what was saved or what is still missing.
 */
export function DinnerCruiseRequirementBanner({
  missing,
  summary,
  windowOpen,
  savedStamp,
  onEnterNow,
}: {
  missing: string[];
  summary: string;
  windowOpen: boolean;
  savedStamp?: string;
  onEnterNow?: () => void;
}) {
  const complete = missing.length === 0;
  return (
    <section
      aria-live="polite"
      className={`mx-4 mt-3 rounded-xl border px-3 py-2.5 ${
        complete ? 'border-emerald-300 bg-emerald-50 text-emerald-950' : 'border-orange-400 bg-orange-50 text-orange-950'
      }`}
    >
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex min-w-0 items-start gap-2">
          {!complete && <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" strokeWidth={3} aria-hidden />}
          <div className="min-w-0">
            <p className="text-[12px] font-black uppercase tracking-wide">
              {complete ? 'Dinner Cruise entry saved' : 'Dinner Cruise entry still required'}
            </p>
            <p className="mt-0.5 text-[12px] font-semibold leading-snug">
              {complete ? summary : `Missing: ${missing.join(', ')}.`}
              {!complete && (windowOpen ? ' Enter them in the popup to continue.' : ' The entry popup opens at 5:00 PM HST.')}
            </p>
            {savedStamp && (
              <p className="mt-0.5 text-[11px] font-semibold text-emerald-800">Saved {savedStamp} HST</p>
            )}
          </div>
        </div>
        {!complete && onEnterNow && (
          <button
            type="button"
            onClick={onEnterNow}
            className="min-h-11 shrink-0 rounded-lg border-2 border-orange-700 bg-white px-3 text-[12px] font-black uppercase text-orange-800 active:scale-[0.99]"
          >
            Enter now
          </button>
        )}
      </div>
    </section>
  );
}
