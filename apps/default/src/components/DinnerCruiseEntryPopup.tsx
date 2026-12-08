import { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, RefreshCw, TriangleAlert } from 'lucide-react';
import type { DinnerRequirement } from '@/lib/dinnerCruiseRequirements';
import { formatHstStamp, isNoMusician, parsePax } from '@/lib/dinnerCruiseRequirements';

/**
 * Mandatory Calypso Dinner Cruise entry popup. It opens at or after 5 PM Hawaii
 * time whenever the log is missing PAX, the musician, or the Homebase captain
 * and crew, and it cannot be dismissed until those are valid and saved.
 */
export function DinnerCruiseEntryPopup({
  open,
  dateLabel,
  requirements,
  pax,
  musician,
  scheduleMusician,
  captain,
  crew,
  saving,
  retryingHomebase,
  canCorrect,
  error,
  saveStamp,
  onPax,
  onMusician,
  onConfirmMusician,
  onNoMusician,
  onRetryHomebase,
  onCorrectCrew,
  onSave,
  onCrewCorrection,
}: {
  open: boolean;
  dateLabel: string;
  requirements: DinnerRequirement[];
  pax: string;
  musician: string;
  scheduleMusician: string;
  captain: string;
  crew: string;
  saving: boolean;
  retryingHomebase: boolean;
  /** Only an app admin may change the captain / crew Away from Homebase on this log. */
  canCorrect: boolean;
  error: string;
  saveStamp: string;
  onPax: (value: string) => void;
  onMusician: (value: string) => void;
  onConfirmMusician: () => void;
  onNoMusician: () => void;
  onRetryHomebase: () => void;
  onCorrectCrew: () => void;
  onSave: () => void;
  onCrewCorrection: (field: 'dcCaptain' | 'dcCrew', value: string) => void;
}) {
  const paxInputRef = useRef<HTMLInputElement | null>(null);
  const openRef = useRef(open);
  openRef.current = open;
  const [touchedPax, setTouchedPax] = useState(false);
  const [touchedMusician, setTouchedMusician] = useState(false);
  /* The authorized correction opens in place: the popup never closes to edit the log behind it. */
  const [crewOpen, setCrewOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [open]);

  const paxNumber = parsePax(pax);
  const paxValid = paxNumber !== null;
  const musicianValue = musician.trim();
  /* A typed name counts as the captain's own entry; a scheduled suggestion must be confirmed below. */
  const musicianValid =
    musicianValue !== '' &&
    (isNoMusician(musicianValue) ||
      musicianValue !== scheduleMusician.trim() ||
      requirements.find((item) => item.key === 'musician')?.state === 'complete');
  const captainCrew = requirements.find((item) => item.key === 'captainCrew');
  const crewValid = captainCrew?.state === 'complete';

  const missingSummary = useMemo(() => {
    const names: string[] = [];
    if (!paxValid) names.push('Passenger count');
    if (!musicianValid) names.push('Musician');
    if (!crewValid) names.push('Captain and crew');
    if (names.length === 0) return '';
    if (names.length === 1) return `${names[0]} is still needed.`;
    return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]} are needed.`;
  }, [crewValid, musicianValid, paxValid]);

  if (!open) return null;

  const saveEnabled = paxValid && musicianValid && crewValid && !saving;

  const paxError = touchedPax && !paxValid;

  /* Out-of-app exits (browser back, swipe back, tab close) are caught while the entry is owed:
     the captain stays on the log and sees which fields are still needed. */
  useEffect(() => {
    if (!open) return;
    const guard = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', guard);
    return () => window.removeEventListener('beforeunload', guard);
  }, [open]);

  /* A fresh popup puts the cursor in the first field the captain still has to fill in. */
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      const target = document.getElementById(paxValid ? 'dc-popup-musician' : 'dc-popup-pax');
      target?.focus({ preventScroll: false });
    }, 120);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="dc-popup-title"
      className="fixed inset-0 z-[120] flex items-stretch bg-black/70 sm:items-center sm:justify-center sm:p-4"
      /* Backdrop taps do nothing: the popup closes only through a successful save. */
      onMouseDown={(event) => event.stopPropagation()}
      onClick={(event) => event.stopPropagation()}
      onTouchMove={(event) => event.stopPropagation()}
      onKeyDown={(event) => {
        if (event.key === 'Escape') event.preventDefault();
        if (event.key === 'Tab') {
          /* Keep focus inside the popup while it is open. */
          const root = event.currentTarget;
          const focusable = root.querySelectorAll<HTMLElement>(
            'button:not([disabled]), input, textarea, [href], select',
          );
          if (focusable.length === 0) return;
          const first = focusable[0];
          const last = focusable[focusable.length - 1];
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault();
            last.focus();
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault();
            first.focus();
          }
        }
      }}
    >
      <div className="flex h-full w-full flex-col overflow-hidden bg-red-800 text-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:max-w-xl sm:rounded-3xl sm:border-4 sm:border-red-950">
        {/* Header stays pinned so the warning never scrolls out of sight. */}
        <header className="shrink-0 border-b-4 border-red-950 bg-red-700 px-4 pb-3 pt-[max(1rem,env(safe-area-inset-top,0px))] sm:px-6 sm:pt-5">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white">
              <TriangleAlert className="h-7 w-7 text-red-700" strokeWidth={3} aria-hidden />
            </span>
            <div className="min-w-0">
              <h2
                id="dc-popup-title"
                className="text-[22px] font-black uppercase leading-[1.1] tracking-wide sm:text-3xl"
              >
                Warning — Required Information
              </h2>
              <p className="mt-1.5 text-[15px] font-black uppercase leading-tight text-red-50 sm:text-lg">
                Enter musician, passenger count, and crew
              </p>
              <p className="mt-1.5 text-[13px] font-semibold text-red-100">
                Calypso Dinner Cruise · {dateLabel} · 5:00 PM HST
              </p>
            </div>
          </div>
        </header>

        {/* Body scrolls; the save button sits below it, clear of the keyboard. */}
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4 sm:px-6">
          {/* PAX */}
          <section className="rounded-2xl bg-white p-3 text-red-950 sm:p-4">
            <label htmlFor="dc-popup-pax" className="block text-[13px] font-black uppercase tracking-wide">
              Passenger Count (PAX) <span className="text-red-600">Required</span>
            </label>
            <input
              ref={paxInputRef}
              id="dc-popup-pax"
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              autoComplete="off"
              enterKeyHint="next"
              value={pax}
              onChange={(event) => {
                /* Digits only: whole numbers, never a sign, decimal or letter. */
                const digits = event.target.value.replace(/[^0-9]/g, '');
                setTouchedPax(true);
                onPax(digits);
              }}
              onBlur={() => setTouchedPax(true)}
              placeholder="0"
              className="mt-2 min-h-[56px] w-full rounded-xl border-2 border-red-300 bg-red-50 px-3 text-2xl font-black tabular-nums text-red-950 outline-none focus:border-red-700 focus:ring-4 focus:ring-red-200"
            />
            <p className={`mt-1.5 text-[12px] font-bold ${paxError ? 'text-red-700' : 'text-red-900/70'}`}>
              {paxError
                ? 'Enter the passenger count as a whole number, 0 or more.'
                : 'Whole numbers only, 0 or more. Nothing is filled in for you.'}
            </p>
          </section>

          {/* Musician */}
          <section className="mt-3 rounded-2xl bg-white p-3 text-red-950 sm:p-4">
            <label htmlFor="dc-popup-musician" className="block text-[13px] font-black uppercase tracking-wide">
              Musician Name <span className="text-red-600">Required</span>
            </label>
            <input
              id="dc-popup-musician"
              type="text"
              autoComplete="off"
              enterKeyHint="done"
              value={musician}
              onChange={(event) => {
                onMusician(event.target.value);
                setTouchedMusician(true);
              }}
              placeholder="Type the musician's name"
              className="mt-2 min-h-[56px] w-full rounded-xl border-2 border-red-300 bg-red-50 px-3 text-lg font-bold text-red-950 outline-none focus:border-red-700 focus:ring-4 focus:ring-red-200"
            />
            {scheduleMusician !== '' && musician.trim() !== scheduleMusician.trim() && (
              <button
                type="button"
                onClick={() => {
                  onConfirmMusician();
                  setTouchedMusician(true);
                }}
                className="mt-2 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-emerald-700 bg-emerald-600 px-3 text-sm font-black uppercase text-white active:scale-[0.99]"
              >
                <Check className="h-5 w-5" strokeWidth={3} aria-hidden />
                Use scheduled musician {scheduleMusician}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                onNoMusician();
                setTouchedMusician(true);
              }}
              aria-pressed={isNoMusician(musician)}
              className={`mt-2 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 px-3 text-sm font-black uppercase active:scale-[0.99] ${
                isNoMusician(musician)
                  ? 'border-emerald-700 bg-emerald-600 text-white'
                  : 'border-red-700 bg-white text-red-800'
              }`}
            >
              {isNoMusician(musician) && <Check className="h-5 w-5" strokeWidth={3} aria-hidden />}
              No Musician
            </button>
            {touchedMusician && !musicianValid && (
              <p className="mt-1.5 text-[12px] font-bold text-red-700">
                Type the musician’s name, or choose No Musician.
              </p>
            )}
          </section>

          {/* Captain & crew */}
          <section className="mt-3 rounded-2xl bg-white p-3 text-red-950 sm:p-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-[13px] font-black uppercase tracking-wide">Captain &amp; Crew</h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black uppercase ${
                  crewValid ? 'bg-emerald-100 text-emerald-800' : 'bg-red-100 text-red-800'
                }`}
              >
                {crewValid ? 'From Homebase' : 'Missing'}
              </span>
            </div>
            <dl className="mt-2 space-y-1.5">
              <div className="flex items-baseline gap-2">
                <dt className="w-20 shrink-0 text-[11px] font-black uppercase text-red-900/70">Captain</dt>
                <dd className="min-w-0 flex-1 text-base font-bold">
                  {captain.trim() || <span className="text-red-700">Not assigned</span>}
                </dd>
              </div>
              <div className="flex items-baseline gap-2">
                <dt className="w-20 shrink-0 text-[11px] font-black uppercase text-red-900/70">Crew</dt>
                <dd className="min-w-0 flex-1 text-base font-bold">
                  {crew.trim() || <span className="text-red-700">Not assigned</span>}
                </dd>
              </div>
            </dl>
            {!crewValid && (
              <div className="mt-2 space-y-2">
                <p className="text-[12px] font-bold text-red-800">{captainCrew?.note}</p>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <button
                    type="button"
                    onClick={onRetryHomebase}
                    disabled={retryingHomebase}
                    className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-red-700 bg-white px-3 text-[12px] font-black uppercase text-red-800 active:scale-[0.99] disabled:opacity-60"
                  >
                    <RefreshCw
                      className={`h-4 w-4 ${retryingHomebase ? 'animate-spin motion-reduce:animate-none' : ''}`}
                      strokeWidth={3}
                      aria-hidden
                    />
                    {retryingHomebase ? 'Checking…' : 'Retry Homebase'}
                  </button>
                  {canCorrect ? (
                    <button
                      type="button"
                      onClick={() => {
                        /* A signed-in app admin corrects this one log. Homebase is not touched. */
                        onCorrectCrew();
                        setCrewOpen(true);
                      }}
                      aria-expanded={crewOpen}
                      className="flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-red-700 bg-red-700 px-3 text-[12px] font-black uppercase text-white active:scale-[0.99]"
                    >
                      Fix captain / crew
                    </button>
                  ) : (
                    <p className="rounded-xl border-2 border-red-200 bg-red-50 px-3 py-2 text-[11px] font-bold text-red-900">
                      Ask an app admin to correct the assignment on this log.
                    </p>
                  )}
                </div>
              </div>
            )}
            {crewOpen && (
              <div className="mt-2 rounded-xl border-2 border-red-200 bg-red-50 p-2.5">
                <p className="text-[11px] font-black uppercase text-red-900">
                  Correct the assignment for this Dinner Cruise log
                </p>
                {(['dcCaptain', 'dcCrew'] as const).map((field) => (
                  <label key={field} className="mt-2 block">
                    <span className="text-[11px] font-black uppercase text-red-900/70">
                      {field === 'dcCaptain' ? 'Captain' : 'Crew'}
                    </span>
                    <input
                      type="text"
                      autoComplete="off"
                      value={field === 'dcCaptain' ? captain : crew}
                      onChange={(event) => onCrewCorrection(field, event.target.value)}
                      placeholder={field === 'dcCaptain' ? 'Captain on this trip' : 'Crew on this trip'}
                      className="mt-1 min-h-[48px] w-full rounded-lg border-2 border-red-300 bg-white px-3 text-base font-bold text-red-950 outline-none focus:border-red-700 focus:ring-4 focus:ring-red-200"
                    />
                  </label>
                ))}
                <p className="mt-2 text-[11px] font-semibold text-red-800">
                  Admin correction: this updates the Dinner Cruise captain and crew on this log only.
                </p>
              </div>
            )}
          </section>

          {saveStamp && (
            <p className="mt-3 rounded-xl bg-emerald-700/90 px-3 py-2 text-[12px] font-black uppercase text-white">
              Saved {saveStamp}
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-3 rounded-xl border-2 border-white bg-white px-3 py-2 text-[13px] font-black text-red-800"
            >
              {error}
            </p>
          )}
        </div>

        {/* Footer: the one way out of this popup. */}
        <div className="shrink-0 border-t-4 border-red-950 bg-red-800 px-4 pb-[max(0.85rem,env(safe-area-inset-bottom))] pt-3 sm:px-6 sm:pb-4">
          <button
            type="button"
            onClick={onSave}
            disabled={!saveEnabled}
            className={`flex min-h-[64px] w-full items-center justify-center gap-2 rounded-2xl text-xl font-black uppercase tracking-wide transition active:scale-[0.99] touch-manipulation ${
              saveEnabled
                ? 'bg-white text-red-800 shadow-lg'
                : 'cursor-not-allowed bg-red-950/60 text-red-200/70'
            }`}
          >
            {saving ? (
              <>
                <Loader2 className="h-5 w-5 animate-spin motion-reduce:animate-none" aria-hidden />
                Saving…
              </>
            ) : (
              'Save & Continue'
            )}
          </button>
          <p className="mt-2 text-center text-[11px] font-bold uppercase text-red-100">
            {saveEnabled ? 'This cannot be closed until it is saved.' : missingSummary}
          </p>
        </div>
      </div>
    </div>
  );
}
