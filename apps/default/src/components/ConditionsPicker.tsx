import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Mobile-friendly full-screen pickers for the Snorkel Destination condition
 * fields (Time In/Out, Wind, Visibility, Current). Same paper-white sheet
 * chrome as DestinationPicker so every tappable field in a Snorkel block
 * feels like one consistent picker suite.
 */

const COMPASS_DIRECTIONS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'] as const;

export const WIND_SPEED_OPTIONS = ['5 kt', '10 kt', '15 kt', '20 kt', '25 kt', '30 kt', '35 kt', '40+ kt'];
export const CURRENT_SPEED_OPTIONS = ['0.5 kt', '1 kt', '1.5 kt', '2 kt', '2.5 kt', '3 kt', '4 kt', '5+ kt'];
export const VISIBILITY_OPTIONS = ['5 ft', '10 ft', '15 ft', '20 ft', '25 ft', '30 ft', '40 ft', '50 ft', '75 ft', '100+ ft'];

function formatTime12(hhmm: string): string {
  const [hStr, mStr] = hhmm.split(':');
  const h = parseInt(hStr, 10);
  const m = parseInt(mStr, 10);
  if (Number.isNaN(h) || Number.isNaN(m)) return hhmm;
  const period = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${String(m).padStart(2, '0')} ${period}`;
}

function SheetHeader({ title, subtitle, onClose }: { title: string; subtitle: string; onClose: () => void }) {
  return (
    <header className="flex min-h-16 items-center justify-between gap-3 border-b border-[#ddd] px-4">
      <div className="min-w-0">
        <p className="truncate text-sm font-black">{title}</p>
        <p className="truncate text-xs text-[#666]">{subtitle}</p>
      </div>
      <button
        type="button"
        onClick={onClose}
        aria-label={`Close ${title} picker`}
        className="min-h-11 min-w-11 shrink-0 rounded-xl border border-[#ddd] text-lg"
      >
        ✕
      </button>
    </header>
  );
}

/** Full-screen time picker. Wraps a native time input so it opens the device's own time wheel. */
export function TimePicker({
  open,
  title,
  value,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  value: string;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [draft, setDraft] = useState('');

  useEffect(() => {
    if (open) setDraft('');
  }, [open]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white text-[#111]" role="dialog" aria-modal="true" aria-label={title}>
      <SheetHeader title={title} subtitle={value ? `Currently: ${value}` : 'Not set yet'} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        <label className="block text-xs font-bold text-[#555]">Pick a time</label>
        <input
          type="time"
          autoFocus
          aria-label={`${title} time`}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          className="mt-1 min-h-14 w-full rounded-xl border border-[#ccc] px-3 text-lg text-[#111]"
        />
        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={onClose} className="min-h-12 rounded-xl border border-[#ccc] text-sm font-bold">
            Cancel
          </button>
          <button
            type="button"
            disabled={!draft}
            onClick={() => {
              onSelect(formatTime12(draft));
              onClose();
            }}
            className="min-h-12 rounded-xl bg-[#111] text-sm font-black text-white disabled:opacity-40"
          >
            Set Time
          </button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen picker for a compass direction plus a speed, used for Wind and Current. */
export function DirectionSpeedPicker({
  open,
  title,
  calmLabel,
  speedOptions,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  calmLabel: string;
  speedOptions: string[];
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [direction, setDirection] = useState<string | null>(null);

  useEffect(() => {
    if (open) setDirection(null);
  }, [open]);

  if (!open) return null;

  const finish = (value: string) => {
    onSelect(value);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white text-[#111]" role="dialog" aria-modal="true" aria-label={title}>
      <SheetHeader
        title={title}
        subtitle={direction == null ? 'Choose a direction' : `Choose a speed from ${direction}`}
        onClose={onClose}
      />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        {direction == null ? (
          <>
            <div className="grid grid-cols-4 gap-2">
              {COMPASS_DIRECTIONS.map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setDirection(d)}
                  className="min-h-14 rounded-xl border border-[#e2e2e2] bg-[#f7f7f7] text-base font-black text-[#111] active:bg-[#eee]"
                >
                  {d}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => finish(calmLabel)}
              className="mt-3 min-h-12 w-full rounded-xl border-2 border-[#111] bg-white text-sm font-black text-[#111] shadow-sm active:bg-[#f2f2f2]"
            >
              {calmLabel}
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => setDirection(null)} className="mb-3 text-xs font-bold text-[#111] underline">
              ← Change direction
            </button>
            <div className="grid grid-cols-2 gap-2">
              {speedOptions.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => finish(`${direction} ${s}`)}
                  className="min-h-12 rounded-xl border border-[#e2e2e2] bg-[#f7f7f7] text-[15px] font-bold text-[#111] active:bg-[#eee]"
                >
                  {s}
                </button>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** The 8 compass points laid out clockwise from North, with their angle for placement on the rose. */
const COMPASS_POINTS: { dir: (typeof COMPASS_DIRECTIONS)[number]; angle: number }[] = COMPASS_DIRECTIONS.map(
  (dir, i) => ({ dir, angle: i * 45 }),
);

/** Compass heading in degrees for each of the 8 points, shown in the central readout. */
const COMPASS_DEGREES: Record<string, number> = { N: 0, NE: 45, E: 90, SE: 135, S: 180, SW: 225, W: 270, NW: 315 };

const PAPER = '#faf6ea';
const BRASS = '#b8935b';
const BRASS_LIGHT = '#d8c39c';
const BRASS_DARK = '#8a7546';
const DEEP_GREEN = '#1b4d3e';
const DEEP_GREEN_DARK = '#163f33';

/**
 * Full-screen compass rose picker for Wind Direction / Current Direction.
 * Paper-white face, thin brass rings, black direction labels, a deep-green
 * diamond badge on the selected point, a central readout of the current
 * selection (label + heading in degrees), and a rounded green
 * "Save Direction" button that closes the sheet.
 *
 * Tapping a point (or the Calm/None pill) highlights it and saves
 * immediately via `onSelect` - exactly like before - it just no longer
 * auto-closes the sheet; "Save Direction" is what calls `onClose` now, so
 * the same value keeps landing in the same field the instant it is tapped.
 * Sized generously and scaled up further at the `sm` breakpoint so the
 * touch targets stay large on both iPhone and iPad.
 */
export function CompassRosePicker({
  open,
  title,
  fieldLabel,
  value,
  calmLabel,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  /** Short context word shown in the central readout, e.g. "Wind" or "Current". */
  fieldLabel: string;
  /** Currently saved direction: one of the 8 compass letters, `calmLabel`, or empty. */
  value: string;
  calmLabel: string;
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  const [flash, setFlash] = useState<string | null>(null);

  useEffect(() => {
    if (open) setFlash(null);
  }, [open]);

  if (!open) return null;

  const selected = flash ?? value;
  const centerLine =
    selected === calmLabel
      ? calmLabel
      : selected
        ? `${selected} · ${String(COMPASS_DEGREES[selected] ?? 0).padStart(3, '0')}°`
        : 'Not set';

  const choose = (dir: string) => {
    setFlash(dir);
    onSelect(dir);
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col text-[#111]" style={{ background: PAPER }} role="dialog" aria-modal="true" aria-label={title}>
      <header className="flex min-h-14 items-center justify-between gap-3 border-b px-4" style={{ borderColor: BRASS_LIGHT, background: PAPER }}>
        <p className="min-w-0 truncate text-xs font-bold uppercase tracking-wide" style={{ color: BRASS_DARK }}>
          {title}
        </p>
        <button
          type="button"
          onClick={onClose}
          aria-label={`Close ${title} picker`}
          className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-full border-[1.5px] text-lg"
          style={{ borderColor: BRASS, background: PAPER, color: '#111' }}
        >
          ✕
        </button>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4">
        <div className="mx-auto flex max-w-[560px] flex-col items-center">
          <h2 className="mb-4 text-center font-serif text-2xl font-bold text-black sm:text-3xl">Select Direction</h2>
          <div className="relative aspect-square w-full max-w-[380px] sm:max-w-[460px] md:max-w-[520px]">
            {/* outer brass ring with 16 tick dots */}
            <div className="absolute inset-0 rounded-full border-[2px]" style={{ borderColor: BRASS }} />
            {Array.from({ length: 16 }).map((_, i) => {
              const deg = i * 22.5;
              const rad = (deg * Math.PI) / 180;
              const r = 49;
              const x = 50 + r * Math.sin(rad);
              const y = 50 - r * Math.cos(rad);
              return (
                <div
                  key={i}
                  className="absolute h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full"
                  style={{ left: `${x}%`, top: `${y}%`, background: BRASS }}
                />
              );
            })}
            {/* inner brass ring */}
            <div className="absolute inset-[9%] rounded-full border" style={{ borderColor: BRASS_LIGHT }} />
            <div className="absolute bottom-[7%] left-1/2 top-[7%] w-px -translate-x-1/2" style={{ background: BRASS_LIGHT }} />
            <div className="absolute left-[7%] right-[7%] top-1/2 h-px -translate-y-1/2" style={{ background: BRASS_LIGHT }} />
            {/* decorative 8-point compass star, sits behind the center readout */}
            <div className="absolute left-1/2 top-1/2 h-[54%] w-[54%] -translate-x-1/2 -translate-y-1/2">
              {[0, 45, 90, 135, 180, 225, 270, 315].map((deg, i) => (
                <div
                  key={deg}
                  className="absolute left-1/2 h-1/2 w-[16%]"
                  style={{
                    top: 0,
                    transform: `translateX(-50%) rotate(${deg}deg)`,
                    transformOrigin: '50% 100%',
                    clipPath: 'polygon(50% 0%, 100% 100%, 0% 100%)',
                    background: i % 2 === 0 ? DEEP_GREEN : '#efe4cc',
                    opacity: i % 2 === 0 ? 0.85 : 1,
                  }}
                />
              ))}
            </div>
            {/* central readout */}
            <div
              className="absolute left-1/2 top-1/2 flex h-[42%] w-[42%] -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border-[1.5px] shadow-sm"
              style={{ borderColor: BRASS, background: PAPER }}
            >
              <span className="text-[10px] font-bold uppercase tracking-wide sm:text-xs" style={{ color: BRASS_DARK }}>
                {fieldLabel} direction
              </span>
              <span
                className={cn('mt-1 px-1 text-center font-black tabular-nums', selected ? 'text-lg sm:text-2xl' : 'text-sm sm:text-base')}
                style={{ color: selected ? DEEP_GREEN : BRASS }}
              >
                {centerLine}
              </span>
            </div>
            {COMPASS_POINTS.map(({ dir, angle }) => {
              const rad = (angle * Math.PI) / 180;
              const radius = 40;
              const x = 50 + radius * Math.sin(rad);
              const y = 50 - radius * Math.cos(rad);
              const isCardinal = dir === 'N' || dir === 'E' || dir === 'S' || dir === 'W';
              const active = selected === dir;
              return (
                <button
                  key={dir}
                  type="button"
                  onClick={() => choose(dir)}
                  aria-label={`Set ${title} to ${dir}`}
                  aria-pressed={active}
                  style={{ left: `${x}%`, top: `${y}%` }}
                  className="absolute flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center sm:h-12 sm:w-12"
                >
                  {active ? (
                    <span className="relative flex items-center justify-center">
                      <span
                        className="flex h-10 w-10 rotate-45 items-center justify-center rounded-md shadow-md sm:h-11 sm:w-11"
                        style={{ background: DEEP_GREEN }}
                      >
                        <span className="-rotate-45 text-xs font-bold text-white sm:text-sm">{dir}</span>
                      </span>
                      <span
                        className="absolute -bottom-2 flex h-5 w-5 items-center justify-center rounded-full shadow"
                        style={{ background: PAPER, color: DEEP_GREEN }}
                      >
                        <Check size={12} strokeWidth={3} />
                      </span>
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'font-serif font-bold text-black',
                        isCardinal ? 'text-lg sm:text-xl' : 'text-sm sm:text-base text-black/80',
                      )}
                    >
                      {dir}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => choose(calmLabel)}
            className="mt-6 min-h-12 w-full max-w-[380px] rounded-full border-[1.5px] text-sm font-bold shadow-sm sm:max-w-[460px]"
            style={
              selected === calmLabel
                ? { borderColor: DEEP_GREEN, background: DEEP_GREEN, color: '#fff' }
                : { borderColor: BRASS, background: PAPER, color: '#111' }
            }
          >
            {calmLabel}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="mt-3 min-h-14 w-full max-w-[380px] rounded-full text-base font-bold text-white shadow-sm sm:max-w-[460px]"
            style={{ background: DEEP_GREEN, border: `1.5px solid ${BRASS}` }}
            onMouseDown={(e) => {
              e.currentTarget.style.background = DEEP_GREEN_DARK;
            }}
            onMouseUp={(e) => {
              e.currentTarget.style.background = DEEP_GREEN;
            }}
          >
            Save Direction
          </button>
        </div>
      </div>
    </div>
  );
}

/** Full-screen picker for a single value from a flat list, used for Visibility. */
export function OptionListPicker({
  open,
  title,
  subtitle,
  options,
  onClose,
  onSelect,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  options: string[];
  onClose: () => void;
  onSelect: (value: string) => void;
}) {
  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col bg-white text-[#111]" role="dialog" aria-modal="true" aria-label={title}>
      <SheetHeader title={title} subtitle={subtitle ?? ''} onClose={onClose} />
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-3">
        <div className={cn('grid gap-2', options.every((o) => o.length <= 6) ? 'grid-cols-3' : 'grid-cols-2')}>
          {options.map((opt) => (
            <button
              key={opt}
              type="button"
              onClick={() => {
                onSelect(opt);
                onClose();
              }}
              className="min-h-12 rounded-xl border border-[#e2e2e2] bg-[#f7f7f7] text-[15px] font-bold text-[#111] active:bg-[#eee]"
            >
              {opt}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
