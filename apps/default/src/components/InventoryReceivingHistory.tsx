import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getFieldValue, type GenesisNode } from '@/lib/genesis-data';
import { useLiveNodes } from '@/hooks/use-live-nodes';
import {
  INVOICE_FIELDS,
  INVOICES_PROJECT_ID,
  formatHst,
  hstDayKey,
  hstDayLabel,
  readApprovalStatus,
  type ApprovalStatus,
  type InvoicePage,
  type InvoiceRecord,
  type InvoiceSource,
  type InvoiceStatus,
} from '@/lib/inventoryInvoices';
import { REVIEW_NEEDED, UNKNOWN_SUPPLIER, invoiceFileName } from '@/lib/invoiceNaming';
import {
  EMPTY_FILTERS,
  backfillInvoiceSearch,
  hasFilters,
  matchesFilters,
  searchableFromRow,
  type InvoiceFilters,
  type OcrStatus,
  type SearchableInvoice,
} from '@/lib/invoiceSearch';
import { chooseSourcePage, loadExtraction, readInvoiceDocument } from '@/lib/invoiceExtraction';
import { InvoiceDeleteDialog } from '@/components/InvoiceDeleteDialog';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { InvoiceSearchBar } from '@/components/invoice/InvoiceSearchBar';

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const FLAG = '#b7791f';
const FLAG_BG = '#fdf3e0';

function parsePages(raw: string | null): InvoicePage[] {
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((item, index) => {
      if (typeof item !== 'object' || item === null) return [];
      const entry = item as Record<string, unknown>;
      if (typeof entry.url !== 'string') return [];
      return [{
        id: `page-${index}`,
        url: entry.url,
        name: typeof entry.name === 'string' ? entry.name : `Page ${index + 1}`,
        mimetype: typeof entry.mimetype === 'string' ? entry.mimetype : 'image/jpeg',
        role: entry.role === 'scan' ? 'scan' as const : 'upload' as const,
      }];
    });
  } catch {
    return [];
  }
}

type Row = InvoiceRecord & {
  /** The name this invoice reads under once it has been read; empty before that. */
  displayName: string;
  /** True when no supplier could be read, so a person still has to name it. */
  supplierReview: boolean;
  /** The particulars the search matches on, stored on the invoice row itself. */
  search: SearchableInvoice;
};

/** How the crew reads one invoice's OCR review state, with the colour it carries. */
const OCR_TONE: Record<OcrStatus, { background: string; color: string }> = {
  Read: { background: '#eefaf4', color: '#0b6e4f' },
  'Needs Review': { background: FLAG_BG, color: '#8a5a06' },
  'Read Failed': { background: '#fdf1f1', color: '#b42318' },
  'Not Read': { background: '#eef2f6', color: '#42596b' },
};

/** The original file under a readable download name. The stored file is never touched. */
function downloadName(record: Row, page: InvoicePage): string {
  const base = (record.displayName || page.name || record.documentId).trim();
  return /\.(pdf|jpe?g|png|heic|heif|webp)$/i.test(base) ? base : `${base}.pdf`;
}

/**
 * Saves the original file the database already holds.
 *
 * A stored file lives on the media host, so a plain link's download name is ignored and a
 * tap opens a viewer tab instead. The bytes are fetched and saved under the invoice name;
 * if the host refuses, the browser opens the URL so the crew still reaches the file.
 */
async function saveOriginal(url: string, name: string): Promise<'saved' | 'opened'> {
  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error('unavailable');
    const blob = await response.blob();
    const href = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = href;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(href), 4000);
    return 'saved';
  } catch {
    window.open(url, '_blank', 'noopener');
    return 'opened';
  }
}


function toRecord(node: GenesisNode): Row {
  const reviewRaw = getFieldValue(node, 'Supplier Review', '/attributes/@invrv');
  const displayName = getFieldValue(node, 'Display Filename', '/attributes/@invfn') ?? '';
  const status = getFieldValue(node, 'Status', '/attributes/@invst');
  const source = getFieldValue(node, 'Source', '/attributes/@invsr');
  const pages = parsePages(getFieldValue(node, 'Files (JSON)', '/attributes/@invfl'));
  return {
    rowId: node.id,
    documentId: getFieldValue(node, 'Document ID', '/attributes/@invdi') ?? node.id,
    documentKey: getFieldValue(node, 'Document Key', '/attributes/@invdk') ?? node.id,
    vendor: getFieldValue(node, 'Vendor', '/attributes/@invvc') ?? '',
    capturedAt: getFieldValue(node, 'Captured At (HST)', '/attributes/@invdt') ?? node.createdAt ?? '',
    capturedBy: getFieldValue(node, 'Captured By', '/attributes/@invby') ?? '',
    status: (status === 'Draft' ? 'Draft' : 'Saved') as InvoiceStatus,
    source: (source === 'Scan' ? 'scan' : 'upload') as InvoiceSource,
    pages,
    approvalStatus: readApprovalStatus(getFieldValue(node, 'Approval Status', '/attributes/@invap')),
    receivedBy: getFieldValue(node, 'Received By', '/attributes/@invrb') ?? '',
    receivedAt: getFieldValue(node, 'Received At (HST)', '/attributes/@invrt') ?? '',
    createdAt: node.createdAt,
    displayName,
    // The stored flag is the record; an older row with no supplier and no flag yet is
    // still waiting for one, so it reads the same way.
    supplierReview: reviewRaw
      ? reviewRaw === REVIEW_NEEDED || reviewRaw === 'Needs Review'
      : !(getFieldValue(node, 'Vendor', '/attributes/@invvc') ?? '').trim(),
    search: searchableFromRow(node),
  };
}

/** The plain-language title a history row reads under. */
function supplierLabel(record: Row): string {
  if (record.vendor.trim()) return record.vendor.trim();
  return record.supplierReview ? UNKNOWN_SUPPLIER : 'Supplier invoice';
}

const isPdf = (page: InvoicePage) => page.mimetype === 'application/pdf';

function inlineMediaUrl(url: string) {
  return url.includes('?') ? `${url}&preview=1` : `${url}?preview=1`;
}

const ROW_ACCENT: Record<ApprovalStatus, string> = {
  'Pending Review': '#8aa4b5',
  Draft: '#f59e0b',
  Received: '#0b8a5f',
};

const APPROVAL_TONE: Record<ApprovalStatus, { background: string; color: string }> = {
  'Pending Review': { background: '#eef2f6', color: '#42596b' },
  Draft: { background: '#fdf3e0', color: '#8a5a06' },
  Received: { background: '#eefaf4', color: '#0b6e4f' },
};

/** Where the invoice stands in review: pending, saved as a draft, or received into stock. */
function ApprovalBadge({ status }: { status: ApprovalStatus }) {
  return (
    <span
      className="shrink-0 rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide"
      style={APPROVAL_TONE[status]}
    >
      {status}
    </span>
  );
}

/** The capture status, shown beside the approval badge only when the capture is a draft. */
function CaptureBadge({ status }: { status: InvoiceStatus }) {
  if (status !== 'Draft') return null;
  return (
    <span
      className="shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide"
      style={{ borderColor: '#e2c58f', background: '#ffffff', color: '#8a5a06' }}
    >
      Unsaved capture
    </span>
  );
}

function InvoiceViewer({ record, onBack, onOpen, onDelete, onRead }: {
  record: Row;
  onBack: () => void;
  onOpen: () => void;
  onDelete: () => void;
  onRead: () => void;
}) {
  const [pageIndex, setPageIndex] = useState(0);
  /** What happened to the last download, said plainly under the pages. */
  const [downloadNote, setDownloadNote] = useState('');
  const page = record.pages[pageIndex] ?? record.pages[0] ?? null;
  return (
    <div className="fixed inset-0 z-[9925] flex flex-col" style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}>
      <header
        className="shrink-0 border-b px-4 pb-3"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)',
          borderColor: HAIRLINE,
          background: 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(253,250,243,0.92) 100%)',
        }}
      >
        <div className="flex items-center gap-3">
          <InventoryBackButton onBack={onBack} ariaLabel="Back to receiving history" />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Supplier</p>
            <h1 className="truncate text-[20px] font-bold leading-tight" style={{ color: record.supplierReview && !record.vendor.trim() ? FLAG : INK }}>{supplierLabel(record)}</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>{formatHst(record.capturedAt)}</p>
            {record.supplierReview && (
              <p className="mt-1 inline-block rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ background: FLAG_BG, color: FLAG }}>
                Supplier needs review
              </p>
            )}
          </div>
          <ApprovalBadge status={record.approvalStatus ?? 'Pending Review'} />
        </div>
        <div className="mt-2 grid grid-cols-2 gap-2">
          <div className="min-w-0 rounded-lg border px-2.5 py-1.5" style={{ borderColor: HAIRLINE, background: '#f7fbfd' }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.14em]" style={{ color: '#8aa4b5' }}>Invoice number</p>
            <p className="truncate text-[12px] font-semibold" style={{ color: INK }}>
              {record.search.invoiceNumber || 'Not read yet'}
            </p>
          </div>
          <div className="min-w-0 rounded-lg border px-2.5 py-1.5" style={{ borderColor: HAIRLINE, background: '#f7fbfd' }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.14em]" style={{ color: '#8aa4b5' }}>Invoice date</p>
            <p className="truncate text-[12px] font-semibold" style={{ color: INK }}>
              {record.search.invoiceDate || 'Not read yet'}
            </p>
          </div>
        </div>
        {record.displayName && (
          <div className="mt-2 rounded-lg border px-2.5 py-1.5" style={{ borderColor: HAIRLINE, background: '#f7fbfd' }}>
            <p className="text-[9px] font-bold uppercase tracking-[0.14em]" style={{ color: '#8aa4b5' }}>File name</p>
            <p className="break-all text-[11.5px] font-semibold" style={{ color: INK }}>{record.displayName}</p>
          </div>
        )}
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}
      >
        {record.pages.length === 0 ? (
          <div className="rounded-[18px] border px-4 py-8 text-center" style={{ borderColor: HAIRLINE, background: '#ffffff' }}>
            <p className="text-[14px] font-bold" style={{ color: INK }}>The original file could not be found</p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: SUB }}>
              This invoice is still in the records, but no stored page is attached to it. Its supplier, number and date can still be searched.
            </p>
          </div>
        ) : (
          <>
            <div className="rounded-[18px] border p-3" style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}>
              <div className="flex items-center justify-between gap-3">
                <p className="text-[12px] font-bold" style={{ color: INK }}>Page {pageIndex + 1} of {record.pages.length}</p>
                {page && (
                  <button
                    type="button"
                    onClick={() => {
                      if (!page) return;
                      setDownloadNote('Saving the original file…');
                      void saveOriginal(page.url, downloadName(record, page)).then((how) => {
                        setDownloadNote(
                          how === 'saved'
                            ? 'The original file was saved to your downloads.'
                            : 'The file could not be saved here, so it was opened instead. Use Share to keep a copy.',
                        );
                      });
                    }}
                    className="flex min-h-11 items-center rounded-lg px-2 text-[12px] font-bold underline"
                    style={{ color: '#0b6e86' }}
                  >
                    Download original
                  </button>
                )}
              </div>
              {downloadNote && (
                <p role="status" className="mt-1 text-[10.5px] leading-relaxed" style={{ color: SUB }}>{downloadNote}</p>
              )}
              {page && (isPdf(page) ? (
                <a
                  href={inlineMediaUrl(page.url)}
                  target="_blank"
                  rel="noreferrer"
                  className="mt-3 flex min-h-12 items-center justify-center rounded-xl border text-[13px] font-bold"
                  style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                >
                  Open PDF
                </a>
              ) : (
                <div className="mt-3">
                  <img
                    src={page.url}
                    alt={`Invoice page ${pageIndex + 1}`}
                    className="max-h-[52vh] w-full rounded-xl bg-slate-100 object-contain"
                    onError={(event) => {
                      /* A stored page that will not load says so here instead of showing a
                         broken picture. The record itself is unchanged. */
                      event.currentTarget.style.display = 'none';
                      setDownloadNote('This page did not load. The record is still here, and the original can be downloaded.');
                    }}
                  />
                </div>
              ))}
              {page && isPdf(page) && (
                <p className="mt-2 text-[11px] leading-relaxed" style={{ color: SUB }}>
                  PDF pages open in your browser&apos;s document viewer.
                </p>
              )}
            </div>
            {record.pages.length > 1 && (
              <div className="mt-3 flex gap-2 overflow-x-auto overscroll-contain pb-1">
                {record.pages.map((item, index) => (
                  <button
                    key={`${item.url}-${index}`}
                    type="button"
                    onClick={() => setPageIndex(index)}
                    className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border-2"
                    style={{ borderColor: index === pageIndex ? A : HAIRLINE, background: '#ffffff' }}
                    aria-label={`Show page ${index + 1}`}
                  >
                    {isPdf(item) ? (
                      <span className="flex h-full w-full items-center justify-center text-[10px] font-bold" style={{ color: SUB }}>PDF</span>
                    ) : (
                      <img src={item.url} alt="" className="h-full w-full object-cover" />
                    )}
                    <span className="absolute bottom-0 right-0 bg-white/90 px-1 text-[9px] font-bold" style={{ color: INK }}>{index + 1}</span>
                  </button>
                ))}
              </div>
            )}
          </>
        )}

        <dl className="mt-4 space-y-1.5 rounded-xl border px-3.5 py-3 text-[11.5px]" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.78)', color: SUB }}>
          <div className="flex justify-between gap-3"><dt>Document ID</dt><dd className="min-w-0 truncate font-semibold" style={{ color: INK }}>{record.documentId}</dd></div>
          <div className="flex justify-between gap-3"><dt>Captured</dt><dd className="font-semibold" style={{ color: INK }}>{formatHst(record.capturedAt)}</dd></div>
          <div className="flex justify-between gap-3"><dt>Employee</dt><dd className="min-w-0 truncate font-semibold" style={{ color: INK }}>{record.capturedBy || 'Not recorded'}</dd></div>
          <div className="flex justify-between gap-3"><dt>Source</dt><dd className="font-semibold" style={{ color: INK }}>{record.source === 'scan' ? 'Camera scan' : 'Upload'}</dd></div>
          <div className="flex justify-between gap-3"><dt>Pages</dt><dd className="font-semibold" style={{ color: INK }}>{record.pages.length}</dd></div>
          <div className="flex justify-between gap-3"><dt>Approval</dt><dd className="font-semibold" style={{ color: INK }}>{record.approvalStatus ?? 'Pending Review'}</dd></div>
          <div className="flex items-center justify-between gap-3">
            <dt>Reading</dt>
            <dd>
              <span
                className="rounded-full px-2 py-0.5 text-[9.5px] font-bold uppercase tracking-wide"
                style={OCR_TONE[record.search.ocrStatus]}
              >
                {record.search.ocrStatus}
              </span>
            </dd>
          </div>
          {record.receivedAt && (
            <div className="flex justify-between gap-3"><dt>Received</dt><dd className="text-right font-semibold" style={{ color: INK }}>{formatHst(record.receivedAt)}{record.receivedBy ? ` by ${record.receivedBy}` : ''}</dd></div>
          )}
        </dl>

        <button
          type="button"
          onClick={onRead}
          disabled={record.pages.length === 0}
          className="mt-3 min-h-12 w-full rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
          style={{ background: A }}
        >
          Read invoice
        </button>

        <button
          type="button"
          onClick={onOpen}
          className="mt-2 min-h-12 w-full rounded-xl border text-[14px] font-bold transition-transform active:scale-[0.98]"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        >
          {record.approvalStatus === 'Received'
            ? 'Open receiving record'
            : record.approvalStatus === 'Draft' || record.status === 'Draft'
              ? 'Resume draft'
              : 'Review & approve'}
        </button>

        <button
          type="button"
          onClick={onDelete}
          className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98]"
          style={{ borderColor: '#f3c3c3', background: '#fdf1f1', color: '#b42318' }}
        >
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
            <polyline points="3 6 5 6 21 6" />
            <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
            <path d="M10 11v6" />
            <path d="M14 11v6" />
            <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
          </svg>
          Delete invoice
        </button>
      </div>
    </div>
  );
}

function TrashIcon() {
  return (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <polyline points="3 6 5 6 21 6" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
      <path d="M10 11v6" />
      <path d="M14 11v6" />
      <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
    </svg>
  );
}

export function InventoryReceivingHistory({
  onBack,
  onResume,
  onRead,
  initialNotice,
  onNoticeShown,
}: {
  onBack: () => void;
  onResume: (record: InvoiceRecord) => void;
  onRead: (record: InvoiceRecord) => void;
  initialNotice?: string;
  onNoticeShown?: () => void;
}) {
  const { nodes, loading, error, updatedAt, refresh } = useLiveNodes(INVOICES_PROJECT_ID);
  const [openId, setOpenId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<Row | null>(null);
  const [notice, setNotice] = useState<{ kind: 'success' | 'error'; text: string } | null>(
    initialNotice ? { kind: 'success', text: initialNotice } : null,
  );
  const [shownNotice] = useState(initialNotice ?? '');
  useEffect(() => {
    if (shownNotice) onNoticeShown?.();
  }, [shownNotice, onNoticeShown]);

  /* The filters the list is narrowed by. They are held for this visit only: receipts are
     searched for a moment and then put down, so nothing about a search outlives the tab. */
  const [filters, setFilters] = useState<InvoiceFilters>(EMPTY_FILTERS);
  const readingRef = useRef(false);
  const stoppedRef = useRef(false);
  const [indexNotice, setIndexNotice] = useState('');
  const [indexing, setIndexing] = useState(false);

  const records = useMemo(() => {
    /* Every invoice row is kept so a search covers the whole database. A row whose stored
       file cannot be fetched still matches, and its viewer says the file is missing. */
    return nodes
      .map(toRecord)
      .sort((a, b) => {
        const aTime = new Date(a.capturedAt || a.createdAt || 0).getTime();
        const bTime = new Date(b.capturedAt || b.createdAt || 0).getTime();
        return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
      });
  }, [nodes]);

  const visible = useMemo(
    () => (hasFilters(filters) ? records.filter((record) => matchesFilters(record.search, filters)) : records),
    [records, filters],
  );

  /**
   * Reads older invoices that were filed before searching existed, a few at a time, and
   * writes the supplier, number and date onto the same rows. The scan, its link and the
   * invoice record itself are never recreated or replaced.
   */
  const indexOlder = useCallback(async () => {
    if (readingRef.current) return;
    readingRef.current = true;
    setIndexing(true);
    try {
      const result = await backfillInvoiceSearch({
        limit: 3,
        rows: nodes,
        isStopped: () => stoppedRef.current,
        reindexOne: async (row) => {
          const entry = toRecord(row);
          /* No Document ID at all means nothing was ever filed for this invoice, so the
             scan is read. A failed lookup throws, which leaves the row untouched for a
             later pass instead of spending a read on a scan the crew already corrected. */
          if (!entry.documentId) return null;
          const stored = await loadExtraction(entry.documentId);
          const reading = stored.extraction;
          if (!reading) return null;
          const built = invoiceFileName({
            vendor: reading.vendor,
            invoiceDate: reading.invoiceDate,
            invoiceNumber: reading.invoiceNumber,
            capturedAt: entry.capturedAt,
          });
          return {
            vendor: reading.vendor,
            invoiceNumber: reading.invoiceNumber,
            invoiceDate: reading.invoiceDate,
            fileName: entry.displayName ? undefined : built.fileName,
            review: entry.displayName ? undefined : built.review,
          };
        },
        readOne: async (row) => {
          const entry = toRecord(row);
          const source = chooseSourcePage(entry.pages).page;
          if (!source) return null;
          const read = await readInvoiceDocument(source, {
            pageCount: entry.pages.length,
            vendorHint: entry.vendor,
            documentId: entry.documentId,
            readBy: 'Receiving History',
          });
          if (!read.extraction) return null;
          const built = invoiceFileName({
            vendor: read.extraction.vendor,
            invoiceDate: read.extraction.invoiceDate,
            invoiceNumber: read.extraction.invoiceNumber,
            capturedAt: entry.capturedAt,
          });
          return {
            vendor: read.extraction.vendor,
            invoiceNumber: read.extraction.invoiceNumber,
            invoiceDate: read.extraction.invoiceDate,
            fileName: entry.displayName ? undefined : built.fileName,
            review: entry.displayName ? undefined : built.review,
          };
        },
      });
      /* Each pass reports only what this pass did. The totals on screen are the same live
         list the search reads, so the line stays true pass by pass. */
      const readNow = result.indexed;
      const problems = result.problems.slice(0, 3).join(', ');
      const parts = [
        readNow > 0
          ? `${readNow} older invoice${readNow === 1 ? '' : 's'} read for searching.`
          : '',
        result.remaining > 0
          ? `${result.remaining} older invoice${result.remaining === 1 ? '' : 's'} still to read. This screen keeps reading while it is open, and picks up again next time.`
          : readNow > 0
            ? 'Every older invoice has now been read.'
            : '',
        result.problems.length > 0
          ? `${result.problems.length} could not be read, so ${result.problems.length === 1 ? 'it stays' : 'they stay'} unindexed: ${problems}${result.problems.length > 3 ? ' and more' : ''}.`
          : '',
      ].filter(Boolean);
      setIndexNotice(parts.join(' '));
      /* The refresh makes the next pass see the rows this one wrote. It only runs when
         something changed, so an all-failed pass does not loop on itself. */
      if (result.indexed > 0) await refresh();
    } catch {
      setIndexNotice('Older invoices could not be read right now. Searching still covers everything already read.');
    } finally {
      readingRef.current = false;
      setIndexing(false);
    }
  }, [nodes, refresh]);

  /* Once the list is on screen, older invoices are read for searching in the background,
     a few at a time, while the crew reads the screen. Each pass waits for the row it just
     wrote to arrive in the live list before it looks for the next one, so the loop moves
     through the older invoices instead of re-picking the same rows. */
  useEffect(() => {
    stoppedRef.current = false;
    if (updatedAt == null || records.length === 0) return undefined;
    let timer = window.setTimeout(() => { void indexOlder(); }, 800);
    if (indexing) timer = window.setTimeout(() => { void indexOlder(); }, 1200);
    return () => {
      stoppedRef.current = true;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [updatedAt, indexing]);

  const reviewCount = records.filter((record) => (record.approvalStatus ?? 'Pending Review') === 'Pending Review').length;
  const draftCount = records.filter((record) => record.approvalStatus === 'Draft').length;
  const receivedCount = records.filter((record) => record.approvalStatus === 'Received').length;
  const searching = hasFilters(filters);
  const countLine = [
    searching
      ? `${visible.length} of ${records.length} invoice${records.length === 1 ? '' : 's'}`
      : `${records.length} invoice${records.length === 1 ? '' : 's'}`,
    searching ? '' : reviewCount > 0 ? `${reviewCount} pending` : '',
    searching ? '' : draftCount > 0 ? `${draftCount} draft${draftCount === 1 ? '' : 's'}` : '',
    searching ? '' : receivedCount > 0 ? `${receivedCount} received` : '',
  ].filter(Boolean).join(' · ');
  const groups = useMemo(() => {
    const map = new Map<string, Row[]>();
    visible.forEach((record) => {
      const key = hstDayKey(record.capturedAt || record.createdAt);
      const list = map.get(key) ?? [];
      list.push(record);
      map.set(key, list);
    });
    return Array.from(map.entries()).sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [visible]);

  const open = records.find((record) => record.rowId === openId) ?? null;

  const noticeBar = notice ? (
    <div
      role="status"
      className="mb-3 flex items-start gap-2 rounded-xl border px-3 py-2.5 text-[12px] leading-relaxed"
      style={notice.kind === 'success'
        ? { borderColor: '#bfe6d6', background: '#eefaf4', color: '#0b6e4f' }
        : { borderColor: '#f3c3c3', background: '#fdf1f1', color: '#9b2c2c' }}
    >
      <span className="min-w-0 flex-1">{notice.text}</span>
      <button
        type="button"
        onClick={() => setNotice(null)}
        aria-label="Dismiss message"
        className="shrink-0 font-bold underline"
      >
        Dismiss
      </button>
    </div>
  ) : null;

  const deleteDialog = pendingDelete ? (
    <InvoiceDeleteDialog
      rowId={pendingDelete.rowId}
      label={pendingDelete.vendor || 'this invoice'}
      onCancel={() => setPendingDelete(null)}
      onDeleted={() => {
        const name = pendingDelete.vendor || 'this invoice';
        setPendingDelete(null);
        setOpenId(null);
        setNotice({ kind: 'success', text: `${name} was deleted. Its pages stay in the workspace Media library.` });
        void refresh();
      }}
      onFailed={() => {
        setNotice({ kind: 'error', text: 'The invoice could not be deleted, so it is still in your history.' });
      }}
    />
  ) : null;

  if (open) {
    return (
      <>
        {noticeBar}
        <InvoiceViewer
          record={open}
          onDelete={() => setPendingDelete(open)}
          onRead={() => {
            setOpenId(null);
            onRead(open);
          }}
          onBack={() => { setOpenId(null); void refresh(); }}
          onOpen={() => {
            setOpenId(null);
            onResume({
              rowId: open.rowId,
              documentId: open.documentId,
              documentKey: open.documentKey,
              vendor: open.vendor,
              capturedAt: open.capturedAt,
              capturedBy: open.capturedBy,
              status: open.status,
              source: open.source,
              pages: open.pages,
              createdAt: open.createdAt,
            });
          }}
        />
        {deleteDialog}
      </>
    );
  }

  return (
    <div className="fixed inset-0 z-[9920] flex flex-col" style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}>
      <header
        className="shrink-0 border-b px-4 pb-3"
        style={{
          paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)',
          borderColor: HAIRLINE,
          background: 'linear-gradient(180deg, rgba(255,255,255,0.96) 0%, rgba(253,250,243,0.92) 100%)',
        }}
      >
        <div className="flex items-center gap-3">
          <InventoryBackButton onBack={onBack} ariaLabel="Back to inventory" />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Inventory</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>Receiving History</h1>
            <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>
              {records.length === 0 ? 'No invoices saved yet' : countLine}
            </p>
          </div>
        </div>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}
      >
        {records.length > 0 && (
          <InvoiceSearchBar
            applied={filters}
            busy={indexing}
            onSearch={(next) => setFilters(next)}
            onClear={() => setFilters(EMPTY_FILTERS)}
            notice={indexNotice || undefined}
          />
        )}

        {loading && updatedAt == null && (
          <div className="space-y-2.5" aria-hidden>
            {[0, 1, 2].map((index) => (
              <div key={index} className="h-[76px] animate-pulse rounded-[16px] border" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.7)' }} />
            ))}
          </div>
        )}

        {error && updatedAt == null && (
          <div className="rounded-[18px] border px-4 py-6 text-center" style={{ borderColor: '#f3c3c3', background: '#fdf1f1' }}>
            <p className="text-[14px] font-bold" style={{ color: '#9b2c2c' }}>Invoices could not be loaded</p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: '#9b2c2c' }}>{error.message}</p>
            <button
              type="button"
              onClick={() => void refresh()}
              className="mt-3 min-h-11 rounded-xl border px-4 text-[13px] font-bold"
              style={{ borderColor: '#f3c3c3', background: '#ffffff', color: '#9b2c2c' }}
            >
              Try again
            </button>
          </div>
        )}

        {error && updatedAt != null && (
          <p className="mb-3 rounded-xl border px-3 py-2.5 text-[11px] leading-relaxed" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)', color: SUB }}>
            Showing the most recent list. The last refresh did not finish.{' '}
            <button type="button" onClick={() => void refresh()} className="font-bold underline" style={{ color: '#0b6e86' }}>Refresh now</button>
          </p>
        )}

        {!loading && updatedAt != null && records.length === 0 && (
          <div className="rounded-[18px] border border-dashed px-5 py-10 text-center" style={{ borderColor: '#b8d4e0', background: 'rgba(255,255,255,0.6)' }}>
            <p className="text-[14px] font-bold" style={{ color: INK }}>Nothing received yet</p>
            <p className="mx-auto mt-1.5 max-w-[30ch] text-[12px] leading-relaxed" style={{ color: SUB }}>
              Saved invoices and drafts appear here by the day you captured them, in Hawaii time.
            </p>
          </div>
        )}

        {!loading && updatedAt != null && records.length > 0 && visible.length === 0 && (
          <div className="rounded-[18px] border border-dashed px-5 py-8 text-center" style={{ borderColor: '#b8d4e0', background: 'rgba(255,255,255,0.6)' }}>
            <p className="text-[14px] font-bold" style={{ color: INK }}>No invoice matches that search</p>
            <p className="mx-auto mt-1.5 max-w-[32ch] text-[12px] leading-relaxed" style={{ color: SUB }}>
              {indexing
                ? 'Older invoices are still being read. Try again once they finish.'
                : 'Try a shorter invoice number or supplier name, widen the dates, or clear the filters to see all invoices.'}
            </p>
            <button
              type="button"
              onClick={() => setFilters(EMPTY_FILTERS)}
              className="mt-3 min-h-11 rounded-xl border px-4 text-[13px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
            >
              Clear filters
            </button>
          </div>
        )}

        {noticeBar}

        <div className="space-y-4">
          {groups.map(([dayKey, rows]) => (
            <section key={dayKey}>
              <h2 className="mb-2 px-1 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>{hstDayLabel(dayKey)}</h2>
              <ul className="space-y-2">
                {rows.map((record) => (
                  <li key={record.rowId}>
                    <div
                      className="relative flex items-center gap-3 overflow-hidden rounded-[16px] border pl-3.5 pr-1 transition-shadow"
                      style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)', boxShadow: '0 2px 8px rgba(15,47,79,0.06)' }}
                    >
                      <span aria-hidden className="absolute inset-y-0 left-0 w-[3px]" style={{ background: ROW_ACCENT[record.approvalStatus ?? 'Pending Review'] }} />
                      <button
                        type="button"
                        onClick={() => setOpenId(record.rowId)}
                        className="flex min-w-0 flex-1 items-center gap-3 py-3 text-left"
                      >
                        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: record.status === 'Draft' ? '#fdf3e0' : 'rgba(0,168,198,0.1)' }}>
                          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke={record.status === 'Draft' ? '#b7791f' : A} strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                            <path d="M14 2H6a1 1 0 0 0-1 1v18a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7z" />
                            <polyline points="14 2 14 7 19 7" />
                            <line x1="9" y1="13" x2="15" y2="13" />
                            <line x1="9" y1="17" x2="13" y2="17" />
                          </svg>
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-bold leading-tight" style={{ color: record.supplierReview && !record.vendor.trim() ? FLAG : INK }}>{supplierLabel(record)}</span>
                          <span className="mt-0.5 block truncate text-[11px] font-semibold" style={{ color: '#42637a' }}>
                            {record.search.invoiceNumber
                              ? `Invoice ${record.search.invoiceNumber}`
                              : `Record ${record.documentId}`}
                            {record.search.invoiceDate ? ` · ${record.search.invoiceDate}` : ''}
                          </span>
                          <span className="mt-0.5 block truncate text-[10.5px]" style={{ color: SUB }}>
                            Uploaded {formatHst(record.capturedAt).replace(' HST', '')}
                            {record.capturedBy ? ` by ${record.capturedBy}` : ''}
                            {' · '}{record.pages.length} {record.pages.length === 1 ? 'page' : 'pages'}
                          </span>
                          {record.displayName && (
                            <span className="mt-0.5 block truncate text-[10.5px] font-semibold" style={{ color: record.supplierReview ? FLAG : '#6b8398' }}>
                              {record.displayName}
                            </span>
                          )}
                          <span className="mt-1 flex flex-wrap items-center gap-1.5">
                            <span
                              className="inline-block rounded px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wide"
                              style={OCR_TONE[record.search.ocrStatus]}
                            >
                              {record.search.ocrStatus}
                            </span>
                            {record.supplierReview && !record.vendor.trim() && (
                              <span className="inline-block rounded px-1.5 py-0.5 text-[9.5px] font-bold" style={{ background: FLAG_BG, color: FLAG }}>
                                Supplier needs review
                              </span>
                            )}
                          </span>
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingDelete(record)}
                        aria-label={`Delete invoice ${record.vendor || record.documentId}`}
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform active:scale-95"
                        style={{ color: '#b42318' }}
                      >
                        <TrashIcon />
                      </button>
                    </div>
                    <div className="mt-1 flex items-center gap-1.5 px-1">
                      <ApprovalBadge status={record.approvalStatus ?? 'Pending Review'} />
                      <CaptureBadge status={record.status} />
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </div>
      {deleteDialog}
    </div>
  );
}

export default InventoryReceivingHistory;
