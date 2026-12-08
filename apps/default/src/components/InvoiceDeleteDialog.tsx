import { useEffect, useState } from 'react';
import { deleteInvoice } from '@/lib/inventoryInvoices';

const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const DANGER = '#b42318';

const DELETE_CONFIRM_TEXT = 'Are you sure you want to delete this invoice? This cannot be undone.';

/**
 * Shared delete flow: the confirmation card, the single in-flight request, and the
 * result. A caller passes the row id and a label; the row stays untouched unless the
 * delete resolves, so a failure leaves the invoice exactly as it was.
 */
export function InvoiceDeleteDialog({
  rowId,
  label,
  onCancel,
  onDeleted,
  onFailed,
}: {
  rowId: string;
  label: string;
  onCancel: () => void;
  onDeleted: () => void;
  onFailed: (message: string) => void;
}) {
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !working) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onCancel, working]);

  const confirm = async () => {
    if (working) return;
    setWorking(true);
    setError('');
    try {
      await deleteInvoice(rowId);
      onDeleted();
    } catch (reason) {
      const message = reason instanceof Error && reason.message
        ? reason.message
        : 'The invoice could not be deleted. Try again.';
      setError(message);
      onFailed(message);
      setWorking(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9950] flex items-end justify-center bg-black/40 px-4 pb-4 sm:items-center sm:pb-0">
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="invoice-delete-title"
        aria-describedby="invoice-delete-body"
        className="w-full max-w-[420px] rounded-[20px] border p-5 shadow-xl"
        style={{ borderColor: HAIRLINE, background: '#ffffff' }}
      >
        <div className="flex items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ background: '#fdecea' }}>
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={DANGER} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="3 6 5 6 21 6" />
              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
              <path d="M10 11v6" />
              <path d="M14 11v6" />
              <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <h2 id="invoice-delete-title" className="text-[15px] font-bold leading-snug" style={{ color: INK }}>
              Delete {label || 'this invoice'}?
            </h2>
            <p id="invoice-delete-body" className="mt-1.5 text-[12.5px] leading-relaxed" style={{ color: SUB }}>
              {DELETE_CONFIRM_TEXT}
            </p>
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border px-3 py-2 text-[11.5px] leading-relaxed" style={{ borderColor: '#f3c3c3', background: '#fdf1f1', color: '#9b2c2c' }}>
            {error}
          </p>
        )}

        <div className="mt-4 flex gap-2">
          <button
            type="button"
            onClick={onCancel}
            disabled={working}
            className="min-h-12 flex-1 rounded-xl border text-[14px] font-bold transition-transform active:scale-[0.98] disabled:opacity-60"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void confirm()}
            disabled={working}
            className="min-h-12 flex-1 rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-70"
            style={{ background: DANGER }}
          >
            {working ? 'Deleting…' : 'Delete'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default InvoiceDeleteDialog;
