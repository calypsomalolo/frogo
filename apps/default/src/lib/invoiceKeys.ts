/**
 * The small rules naming and searching share: how a printed date is read, how a value is
 * folded for matching, and the upload stamp that keeps two nameless invoices apart.
 *
 * They live here so the naming code and the search code can both use them without
 * importing each other.
 */
import { hstDayKey } from '@/lib/inventoryInvoices';

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** A printed date read as `YYYY-MM-DD`, or '' when nothing date-like was printed. */
export function normaliseInvoiceDate(raw: string): string {
  const value = (raw || '').trim();
  const iso = value.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const [, year, month, day] = iso;
    if (Number(month) >= 1 && Number(month) <= 12 && Number(day) >= 1 && Number(day) <= 31) {
      return `${year}-${month}-${day}`;
    }
  }
  const named = value.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{4})$/);
  if (named) {
    const index = MONTHS.findIndex(
      (month) => month.toLowerCase() === named[1].slice(0, 3).toLowerCase(),
    );
    if (index >= 0) {
      return `${named[3]}-${String(index + 1).padStart(2, '0')}-${named[2].padStart(2, '0')}`;
    }
  }
  const slashed = value.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (slashed) {
    const month = Number(slashed[1]);
    const day = Number(slashed[2]);
    const year = slashed[3].length === 2 ? `20${slashed[3]}` : slashed[3];
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  return '';
}

/** Lowercase, punctuation folded away, so `INV-12 345` finds `inv12345`. */
export function fold(value: string): string {
  return (value || '')
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '');
}

/** The Hawaii calendar day of a capture, which is the day the crew filed it. */
export function captureDay(capturedAt: string): string {
  const date = capturedAt ? new Date(capturedAt) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  return hstDayKey(safe.toISOString());
}

/** The capture moment as one filename-safe token, e.g. `20261112-214319-HST`. */
export function uploadStamp(capturedAt: string): string {
  const date = capturedAt ? new Date(capturedAt) : new Date();
  const safe = Number.isNaN(date.getTime()) ? new Date() : date;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  }).formatToParts(safe);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  return `${pick('year')}${pick('month')}${pick('day')}-${pick('hour')}${pick('minute')}${pick('second')}-HST`;
}
