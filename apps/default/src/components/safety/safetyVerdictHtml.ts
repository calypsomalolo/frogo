const escape = (value: string) => value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char] || char));

/** Pass / Fail fill colors shared by the screen controls and every printed document. */
const FILL = { pass: '#15803d', fail: '#b91c1c' } as const;

const INK = {
  pass: 'display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:5px;font-weight:700;font-size:10pt;border:1px solid #15803d;background:#15803d;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;',
  fail: 'display:inline-flex;align-items:center;gap:5px;padding:3px 10px;border-radius:5px;font-weight:700;font-size:10pt;border:1px solid #b91c1c;background:#b91c1c;color:#ffffff;-webkit-print-color-adjust:exact;print-color-adjust:exact;',
};

/**
 * A Pass or Fail value for a printed or archived document: solid green with a
 * check for Pass, solid red with an X for Fail, so the signed report keeps the
 * same colors the inspector saw. Anything else is escaped and printed as text.
 */
export function verdictCell(value: string | boolean | undefined | null): string {
  if (typeof value === 'boolean') return value ? `<span style="${INK.pass}">&#10003; Pass</span>` : `<span style="${INK.fail}">&#10005; Fail</span>`;
  const raw = (value ?? '').trim();
  if (raw === 'Pass') return `<span style="${INK.pass}">&#10003; Pass</span>`;
  if (raw === 'Fail') return `<span style="${INK.fail}">&#10005; Fail</span>`;
  return escape(raw);
}

export { FILL as VERDICT_FILL, escape as escapeVerdictText };
