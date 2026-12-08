/**
 * The single source of truth for Pass / Fail colors across Frog OS safety
 * screens. The shared verdict control and the Safety Inspection Log's inline
 * Pass / Fail answers both read from here, so one answer can never render in
 * two different colors on two screens.
 */

export type Verdict = 'Pass' | 'Fail';

export const VERDICT_COLORS: Record<Verdict, string> = {
  Pass: '#15803d',
  Fail: '#b91c1c',
};

export const UNANSWERED_FILL = '#f1f5f9';
export const UNANSWERED_TEXT = '#475569';
export const UNANSWERED_BORDER = '#cbd5e1';
