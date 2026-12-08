import { Check, X } from 'lucide-react';
import { UNANSWERED_BORDER, UNANSWERED_FILL, UNANSWERED_TEXT, VERDICT_COLORS, type Verdict } from './verdictPalette';

export { VERDICT_COLORS };
export type { Verdict };

/**
 * The one Pass / Fail control for every safety inspection in Frog OS.
 *
 * An unselected verdict is a neutral gray button. A selected verdict fills the
 * WHOLE button with its verdict color (solid green for Pass, solid red for Fail)
 * with white text and its icon, so the answer reads at a glance from across the
 * deck and on a phone in the sun. The selected state is rendered from the saved
 * value, so it survives section navigation, draft saves, reopening, and the
 * finalized read-only report.
 */

const ICONS: Record<Verdict, typeof Check> = { Pass: Check, Fail: X };

interface SafetyVerdictButtonsProps {
  /** Current saved verdict, `''` when unanswered. */
  value: string;
  onChange: (verdict: Verdict) => void;
  /** The checklist item this control answers, for the radio group's label. */
  label: string;
  /** Read-only rendering for a finalized, locked report. */
  readOnly?: boolean;
  /** Two buttons side by side by default; `stack` for narrow columns. */
  layout?: 'row' | 'stack';
}

export function SafetyVerdictButtons({
  value,
  onChange,
  label,
  readOnly = false,
  layout = 'row',
}: SafetyVerdictButtonsProps): React.ReactElement {
  const verdicts: Verdict[] = ['Pass', 'Fail'];

  return (
    <div
      className={layout === 'stack' ? 'grid gap-2' : 'grid grid-cols-2 gap-2'}
      role="radiogroup"
      aria-label={label}
    >
      {/* Scoped screen-local stylesheet: a parent screen's button rules never repaint a verdict. */}
      <style>{`.safety-verdict-button[data-selected="true"]{background-color:var(--safety-verdict-fill)!important;color:#ffffff!important;border-color:var(--safety-verdict-fill)!important}.safety-verdict-button[data-selected="true"]:hover,.safety-verdict-button[data-selected="true"]:focus,.safety-verdict-button[data-selected="true"]:active,.safety-verdict-button[data-selected="true"]:disabled{background-color:var(--safety-verdict-fill)!important;color:#ffffff!important;opacity:1!important}`}</style>
      {verdicts.map((verdict) => {
        const selected = value === verdict;
        const Icon = ICONS[verdict];
        return (
          <button
            key={verdict}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={`${label}: ${verdict}`}
            disabled={readOnly}
            onClick={() => onChange(verdict)}
            className={`safety-verdict-button flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border-2 px-3 text-base font-black transition-all ${
              readOnly ? 'cursor-default' : 'active:scale-[0.98]'
            }`}
            style={
              // The fill follows the SAVED value, so it reads the same after a save,
              // a reopen, and in the locked report. The scoped rule above carries
              // !important so no inherited button style can repaint a selected verdict.
              {
                '--safety-verdict-fill': VERDICT_COLORS[verdict],
                backgroundColor: selected ? VERDICT_COLORS[verdict] : UNANSWERED_FILL,
                borderColor: selected ? VERDICT_COLORS[verdict] : UNANSWERED_BORDER,
                color: selected ? '#ffffff' : UNANSWERED_TEXT,
                opacity: 1,
              } as React.CSSProperties
            }
            data-selected={selected ? 'true' : 'false'}
          >
            <Icon size={20} strokeWidth={3} aria-hidden="true" style={{ color: selected ? '#ffffff' : UNANSWERED_TEXT, opacity: selected ? 1 : 0.55 }} />
            <span className="text-base" style={{ color: selected ? '#ffffff' : UNANSWERED_TEXT }}>{verdict}</span>
          </button>
        );
      })}
    </div>
  );
}
