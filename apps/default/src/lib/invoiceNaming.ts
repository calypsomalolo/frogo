/**
 * What an invoice is called once its particulars are known.
 *
 * The display name is built from what the reading found, never from the upload. The
 * stored file keeps its own name and URL: naming here changes the label the crew reads,
 * not the media file, so no attachment link and no record reference moves.
 *
 * Format: `<Supplier> - <Invoice Date> - <Invoice Number>.pdf`
 *
 * A missing invoice number is filled with the upload time so the name stays unique, and
 * a supplier the reading could not find is called `Unknown Supplier` and flagged for
 * review rather than guessed.
 *
 * The name is only the label. The searchable particulars are written separately, by the
 * caller, so this module never has to import the search code.
 */
import { INVOICE_FIELDS, INVOICES_PROJECT_ID } from '@/lib/inventoryInvoices';
import { captureDay, normaliseInvoiceDate, uploadStamp } from '@/lib/invoiceKeys';
import { updateNode } from '@/lib/genesis-data';

export { normaliseInvoiceDate, uploadStamp } from '@/lib/invoiceKeys';

export const UNKNOWN_SUPPLIER = 'Unknown Supplier';

/** Field keys this module writes. The display name lives beside the invoice, not in Media. */
export const FILENAME_FIELD = '/attributes/@invfn';
export const REVIEW_FIELD = '/attributes/@invrv';

/** Options of the Supplier Review select. A select stores an option id, never a boolean. */
export const REVIEW_CONFIRMED = 'opt-invok';
export const REVIEW_NEEDED = 'opt-invrv';

/** What the crew reads between the parts of a name: an en dash with spaces. */
const SEPARATOR = ' \u2013 ';

/** A reading's particulars, as far as naming cares. */
export type NamingInput = {
  vendor: string;
  invoiceDate: string;
  invoiceNumber: string;
  /** The capture time, so a nameless invoice still gets a unique stamp. */
  capturedAt: string;
};

/** Characters a filename cannot carry on iOS, Android or Windows. */
export function cleanPart(part: string): string {
  return (part || '')
    .replace(/[\u0000-\u001f]/g, '')
    .replace(/[\\/:*?"<>|]/g, '-')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^[-.\s]+|[-.\s]+$/g, '');
}

const clean = cleanPart;

/** True when the reading produced no supplier name at all. */
export function needsSupplierReview(input: Pick<NamingInput, 'vendor'>): boolean {
  return !clean(input.vendor);
}

/**
 * The display filename for an invoice, and whether the crew has to check the supplier.
 *
 * A missing printed date is shown as the Hawaii capture day, so a name always reads as a
 * real day rather than a blank. The extension is always `.pdf`: scans are saved as PDF,
 * and a photographed page keeps its image stored while the name reads as the invoice it
 * belongs to.
 */
export function invoiceFileName(input: NamingInput): { fileName: string; review: boolean } {
  const supplier = clean(input.vendor) || UNKNOWN_SUPPLIER;
  const day = normaliseInvoiceDate(input.invoiceDate) || captureDay(input.capturedAt);
  const number = clean(input.invoiceNumber) || clean(uploadStamp(input.capturedAt));
  return {
    fileName: `${supplier}${SEPARATOR}${day}${SEPARATOR}${number}.pdf`,
    review: !clean(input.vendor),
  };
}

/** Why a name reads the way it does, in words the crew can act on. */
export function namingNotes(input: NamingInput): string[] {
  const notes: string[] = [];
  if (!clean(input.vendor)) {
    notes.push('Supplier not found on the invoice, so it is named Unknown Supplier and flagged for review.');
  }
  if (!clean(input.invoiceNumber)) {
    notes.push('No invoice number was printed, so the upload time keeps the name unique.');
  }
  if (!normaliseInvoiceDate(input.invoiceDate)) {
    notes.push('No invoice date was readable, so the capture date is shown.');
  }
  return notes;
}

/**
 * Writes the display name onto an existing invoice row.
 *
 * This is a label-only write: the row keeps its Document ID, stored pages, attachment
 * URLs, vendor, status and every other field. Nothing is created, so re-running it can
 * never file a second copy. The row title follows the supplier so Receiving History reads
 * plainly, and a row without a supplier is marked for review instead of looking filed.
 *
 * The searchable supplier, number and date are written by `saveInvoiceIndex` in the same
 * action, so an invoice is never findable under one value and labelled with another.
 */
export async function saveInvoiceName(
  rowId: string,
  input: {
    fileName: string;
    review: boolean;
    vendor: string;
  },
): Promise<void> {
  if (!rowId) throw new Error('This invoice has no record to name.');
  const name = clean(input.fileName);
  if (!name) throw new Error('An invoice name cannot be empty.');
  const supplier = clean(input.vendor);
  const written = await updateNode(INVOICES_PROJECT_ID, rowId, {
    [FILENAME_FIELD]: name,
    [REVIEW_FIELD]: input.review ? REVIEW_NEEDED : REVIEW_CONFIRMED,
    '/text': supplier || UNKNOWN_SUPPLIER,
    ...(supplier ? { [INVOICE_FIELDS.vendor]: supplier } : {}),
  });
  if (written.ignoredKeys.length > 0) {
    throw new Error('The invoice name could not be saved. The invoice itself is unchanged.');
  }
}
