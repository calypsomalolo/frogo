/**
 * The claim written onto an Inventory Stock row by an approved receipt.
 *
 * "Last Receiving Record ID" is a plain text field, so it is used as a small ledger:
 *
 *   C1|<status>|<record id>|<line key>.<units>;<line key>.<units>...
 *
 * The `C1|` prefix marks this format. The status character is `C` while the receipt is
 * still being applied and `V` once the receiver holds every landed line, so an approval cut
 * off between the stock write and the record write is recognised and finished instead of
 * being treated as another receipt. Each claim names one invoice line (its id flattened,
 * then a `#` and a short fingerprint) and how many units it added in the unit the row
 * counts. Because the quantity and the claim travel in one update, a row never holds a
 * quantity whose claim was not saved beside it.
 */

export type RowClaim = {
  /** The receiving record that last moved this row. */
  recordId: string;
  /** 'C' while being applied, 'V' once the record holds every landed line. */
  status: 'C' | 'V';
  /** Units added, by line key. */
  claims: Record<string, number>;
};

const PREFIX = 'C1|';

/** A run of text reduced to what can live inside the claim without breaking it. */
export function flatten(value: string): string {
  return value.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
}

/** The part of a line id that can live inside a claim without breaking its separators. */
export function claimKey(lineId: string): string {
  const flat = lineId.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 18);
  const hash = [...lineId].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 1299709, 7);
  return `${flat || 'line'}#${hash.toString(36)}`;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function writeClaim(claim: RowClaim): string {
  const body = Object.entries(claim.claims)
    .map(([key, units]) => `${key}.${round(units)}`)
    .join(';');
  return `${PREFIX}${claim.status}|${claim.recordId}|${body}`;
}

/** The claim a row carries, or null when it carries something this format does not own. */
export function readClaim(raw: string | null | undefined): RowClaim | null {
  const text = (raw ?? '').trim();
  if (!text.startsWith(PREFIX)) return null;
  const [status, recordId, body] = text.slice(PREFIX.length).split('|');
  if (!recordId || (status !== 'C' && status !== 'V')) return null;
  const claims: Record<string, number> = {};
  (body ?? '')
    .split(';')
    .filter(Boolean)
    .forEach((entry) => {
      const split = entry.lastIndexOf('.');
      if (split <= 0) return;
      const key = entry.slice(0, split);
      const units = Number(entry.slice(split + 1));
      if (key && Number.isFinite(units) && units > 0) claims[key] = round(units);
    });
  return { recordId, status, claims };
}

/** The record id a row holds when it carries no claim body (an older receipt's row). */
export function legacyRecordId(raw: string | null | undefined): string {
  const text = (raw ?? '').trim();
  if (!text || readClaim(text)) return '';
  return flatten(text.split(/[|,\s]/)[0] ?? '');
}
