/**
 * The invoice search controls. They sit above the history list and narrow it without
 * leaving the screen.
 *
 * A phone shows one compact row (a search button and the applied-filter count), and the
 * fields open over the list when the crew wants them. A search only runs on Search, so
 * typing never re-filters the list under a thumb that is still working, and the open
 * controls stay open while the results change beneath.
 */
import { useEffect, useState } from 'react';
import {
  EMPTY_FILTERS,
  hasFilters,
  type InvoiceFilters,
} from '@/lib/invoiceSearch';

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';

const LABEL = 'block text-[10px] font-bold uppercase tracking-[0.14em]';

function Field({
  label,
  value,
  onChange,
  placeholder,
  type = 'text',
  inputMode,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  type?: 'text' | 'date';
  inputMode?: 'text' | 'numeric' | 'search';
  autoComplete?: string;
}) {
  return (
    <label className="block min-w-0">
      <span className={LABEL} style={{ color: '#8aa4b5' }}>{label}</span>
      <input
        type={type}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        inputMode={inputMode}
        autoComplete={autoComplete ?? 'off'}
        spellCheck={false}
        className="mt-1 min-h-11 w-full min-w-0 rounded-xl border px-3 text-[14px] outline-none focus-visible:ring-2"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
      />
    </label>
  );
}

export function InvoiceSearchBar({
  applied,
  busy,
  onSearch,
  onClear,
  notice,
}: {
  /** The filters the list is currently narrowed by. */
  applied: InvoiceFilters;
  /** True while older invoices are being read to fill their search fields. */
  busy: boolean;
  onSearch: (filters: InvoiceFilters) => void;
  onClear: () => void;
  /** A plain line about the last search or the reading progress. */
  notice?: string;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<InvoiceFilters>(applied);
  /* A search run from anywhere else on the screen, or a cleared list, shows its own
     values in the fields, so the boxes never disagree with the list beneath them. */
  useEffect(() => {
    setDraft(applied);
  }, [applied]);
  const active = hasFilters(applied);
  const appliedCount = [
    applied.invoiceNumber.trim(),
    applied.supplier.trim(),
    applied.dateFrom,
    applied.dateTo,
  ].filter(Boolean).length;

  const submit = () => {
    /* One date on its own is a search for that exact day, so an empty "from" takes the
       "to" date and the other way round. */
    const from = draft.dateFrom || draft.dateTo;
    const to = draft.dateTo || draft.dateFrom;
    onSearch({ ...draft, dateFrom: from, dateTo: to });
    setOpen(false);
  };

  const clear = () => {
    setDraft(EMPTY_FILTERS);
    onSearch(EMPTY_FILTERS);
    setOpen(false);
  };

  return (
    <div className="mb-3">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setDraft(applied);
            setOpen((current) => !current);
          }}
          aria-expanded={open}
          aria-controls="invoice-search-fields"
          className="flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded-xl border px-3 text-[13px] font-bold transition-transform active:scale-[0.99]"
          style={
            active || open
              ? { borderColor: A, background: 'rgba(0,168,198,0.10)', color: '#0b6e86' }
              : { borderColor: HAIRLINE, background: '#ffffff', color: INK }
          }
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <circle cx="11" cy="11" r="7" />
            <line x1="16.5" y1="16.5" x2="21" y2="21" />
          </svg>
          <span className="truncate">
            {active ? `Searching ${appliedCount} filter${appliedCount === 1 ? '' : 's'}` : 'Search invoices'}
          </span>
        </button>
        {active && (
          <button
            type="button"
            onClick={clear}
            className="min-h-11 shrink-0 rounded-xl border px-3 text-[12.5px] font-bold transition-transform active:scale-[0.98]"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
          >
            Clear
          </button>
        )}
      </div>

      {notice && (
        <p className="mt-1.5 flex items-start gap-1.5 px-1 text-[11px] leading-relaxed" style={{ color: SUB }}>
          {busy && (
            <span
              aria-hidden
              className="mt-1 h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-2 border-transparent motion-reduce:animate-none"
              style={{ borderTopColor: A, borderRightColor: A }}
            />
          )}
          <span className="min-w-0 flex-1">{notice}</span>
        </p>
      )}

      {open && (
        <form
          id="invoice-search-fields"
          className="mt-2 rounded-[16px] border p-3"
          style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-2.5 sm:grid-cols-2">
            <Field
              label="Invoice number"
              value={draft.invoiceNumber}
              onChange={(value) => setDraft((current) => ({ ...current, invoiceNumber: value }))}
              placeholder="Full or part, e.g. INV1234"
              inputMode="search"
            />
            <Field
              label="Supplier name"
              value={draft.supplier}
              onChange={(value) => setDraft((current) => ({ ...current, supplier: value }))}
              placeholder="Full or part, e.g. Sysco"
              inputMode="search"
            />
            <Field
              label="Invoice date from"
              type="date"
              value={draft.dateFrom}
              onChange={(value) => setDraft((current) => ({ ...current, dateFrom: value }))}
              placeholder="Any date"
            />
            <Field
              label="Invoice date to"
              type="date"
              value={draft.dateTo}
              onChange={(value) => setDraft((current) => ({ ...current, dateTo: value }))}
              placeholder="Any date"
            />
          </div>
          <p className="mt-2 text-[10.5px] leading-relaxed" style={{ color: SUB }}>
            Filled fields narrow the list together. Dates search the invoice date printed on the paper, not the upload day.
            A supplier search also finds invoices by the name on the file, before it has been read.
          </p>
          <div className="mt-2.5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={clear}
              className="min-h-11 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Clear filters
            </button>
            {/* Searching never waits on the background read: a slow older invoice must
                not hold up a search the crew is waiting for. */}
            <button
              type="submit"
              className="min-h-11 rounded-xl text-[13px] font-bold text-white transition-transform active:scale-[0.98]"
              style={{ background: A }}
            >
              Search
            </button>
          </div>
        </form>
      )}
    </div>
  );
}

export default InvoiceSearchBar;
