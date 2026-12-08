import { useEffect, useMemo, useRef, useState } from 'react';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import {
  EMPTY_TOTALS,
  LINE_FIELDS,
  chooseSourcePage,
  formatMoney,
  lineIssues,
  lineTotalSum,
  loadExtraction,
  readInvoiceDocument,
  saveExtraction,
  totalCheck,
  type InvoiceExtraction,
  type LineFieldKey,
  type LineItem,
} from '@/lib/invoiceExtraction';
import {
  exactSku,
  listCatalogProducts,
  suggestCatalogProducts,
  type CatalogProduct,
} from '@/lib/inventoryCatalog';
import { UNIT_WORD, packLabel } from '@/lib/inventoryPacks';
import {
  UNKNOWN_SUPPLIER,
  invoiceFileName,
  namingNotes,
  needsSupplierReview,
  saveInvoiceName,
} from '@/lib/invoiceNaming';
import { saveInvoiceIndex } from '@/lib/invoiceSearch';
import { formatHst, type InvoiceRecord } from '@/lib/inventoryInvoices';
import { COUNTABLE_LOCATIONS, locationById } from '@/lib/inventoryStock';
import {
  approvalBlockers,
  catalogProductById,
  listStock,
  loadApprovalState,
  markDraft,
  matchesFromLines,
  productStock,
  packInfoForLine,
  quantityInStockUnit,
  rememberCatalog,
  skippedLines,
  stockForCatalog,
  submitReceipt,
  unitForLine,
  unmatchedCount,
  withMatches,
  type ApprovalState,
  type LineMatch,
  type ReviewLine,
  type StockItem,
} from '@/lib/inventoryReceiving';

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const FLAG = '#b7791f';
const FLAG_BG = '#fdf3e0';

const FIELD_LABELS: Record<LineFieldKey, string> = {
  description: 'Product description',
  sku: 'SKU / item number',
  quantity: 'Quantity',
  uom: 'Unit of measure',
  unitPrice: 'Unit price',
  extendedTotal: 'Line total',
};

function newId(): string {
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();
  return `line-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function blankLine(): LineItem {
  return {
    id: newId(),
    description: '',
    sku: '',
    quantity: '',
    uom: '',
    unitPrice: '',
    extendedTotal: '',
    page: '',
    uncertain: [],
    source: '',
  };
}

/** Only the values worth keeping - the reader's raw extra fields are dropped. */
function plain(extraction: InvoiceExtraction): InvoiceExtraction {
  return {
    ...extraction,
    totals: { ...EMPTY_TOTALS, ...extraction.totals },
    lineItems: extraction.lineItems.map((line) => ({
      id: line.id,
      description: line.description,
      sku: line.sku,
      quantity: line.quantity,
      uom: line.uom,
      unitPrice: line.unitPrice,
      extendedTotal: line.extendedTotal,
      page: line.page,
      uncertain: line.uncertain,
      source: line.source,
    })),
  };
}

function inlineMediaUrl(url: string) {
  return url.includes('?') ? `${url}&preview=1` : `${url}?preview=1`;
}

type ProductOrder = { sku: string; description: string };

/**
 * Product lines the approval will open in stock, because no stock row carries them yet.
 * They are named before the button is armed rather than arriving inside a success message.
 */
function productOrder(lines: ReviewLine[], stock: StockItem[]): ProductOrder[] {
  const seen = new Set<string>();
  const ordered: ProductOrder[] = [];
  lines.forEach((line) => {
    if (line.match.unmatched || !line.match.catalogId || line.match.stockId) return;
    if (!line.description.trim() && !line.quantity.trim()) return;
    if (quantityInStockUnit(line, stock) === null) return;
    const key = line.match.catalogId;
    if (seen.has(key)) return;
    seen.add(key);
    const catalogRow = catalogProductById(key);
    ordered.push({
      sku: catalogRow?.sku || line.sku,
      description: catalogRow?.description || line.description,
    });
  });
  return ordered;
}



/** The action button is held down for a moment before it arms, so a thumb cannot receive by accident. */
const HOLD_MS = 700;

type Phase = 'loading' | 'idle' | 'reading' | 'review';

export function InvoiceExtractionReview({
  record,
  capturedBy,
  onBack,
  onSaved,
}: {
  record: InvoiceRecord;
  /** Who is reviewing, from the crew identity already carried by the invoice. */
  capturedBy: string;
  onBack: () => void;
  onSaved: (message: string) => void;
}) {
  const source = useMemo(() => chooseSourcePage(record.pages), [record.pages]);
  const [phase, setPhase] = useState<Phase>('loading');
  const [extraction, setExtraction] = useState<InvoiceExtraction | null>(null);
  const [rowId, setRowId] = useState('');
  /* What this invoice is called now, and whether the supplier still needs a person. */
  const [displayName, setDisplayName] = useState('');
  const [supplierReview, setSupplierReview] = useState(false);
  const [message, setMessage] = useState('');
  const [messageError, setMessageError] = useState(false);
  const [saving, setSaving] = useState<'' | 'draft' | 'receive'>('');
  const [showOriginal, setShowOriginal] = useState(true);
  const [pageIndex, setPageIndex] = useState(0);
  const [openLine, setOpenLine] = useState<string | null>(null);
  const [stock, setStock] = useState<StockItem[]>([]);
  const [catalog, setCatalog] = useState<CatalogProduct[]>([]);
  const [stockError, setStockError] = useState('');
  const [approval, setApproval] = useState<ApprovalState | null>(null);
  const [armed, setArmed] = useState(false);
  /* Where this delivery lands. Chosen once per invoice, because one delivery goes one
     place; a line is never spread across vessels by a guess. */
  const [locationId, setLocationId] = useState('warehouse');
  const holdRef = useRef<number | null>(null);
  const busyRef = useRef(false);

  /* A saved reading opens straight in review, with the crew's corrections intact. */
  useEffect(() => {
    let cancelled = false;
    if (record.pages.length === 0) { setPhase('idle'); return undefined; }
    void (async () => {
      setPhase('loading');
      try {
        const stored = await loadExtraction(record.documentId);
        if (cancelled) return;
        if (stored.extraction) {
          setExtraction(stored.extraction);
          setRowId(stored.rowId);
          const built = invoiceFileName({
            vendor: stored.extraction.vendor,
            invoiceDate: stored.extraction.invoiceDate,
            invoiceNumber: stored.extraction.invoiceNumber,
            capturedAt: record.capturedAt,
          });
          setDisplayName(built.fileName);
          setSupplierReview(built.review);
          setPhase('review');
          /* An invoice read before names existed carries no display name yet. Opening it
             writes the name it should already have, which is how the older uploads pick
             the convention up: the same row is relabelled, nothing is re-uploaded. */
          if (record.rowId && !record.displayName) {
            /* The label and the search fields are two separate writes: one failing must
               not stop the other, or an invoice ends up named but unfindable. */
            try {
              await saveInvoiceName(record.rowId, {
                fileName: built.fileName,
                review: built.review,
                vendor: stored.extraction.vendor,
              });
            } catch {
              /* A label that could not be written now is written again on the next save. */
            }
            /* Reopening an old invoice also files it for searching, so an invoice read
               before search existed is findable the moment its crew opens it. */
            try {
              await saveInvoiceIndex(record.rowId, {
                vendor: stored.extraction.vendor,
                invoiceNumber: stored.extraction.invoiceNumber,
                invoiceDate: stored.extraction.invoiceDate,
                capturedAt: record.capturedAt,
              });
            } catch {
              /* The row is still searchable by supplier and date; the next save rewrites it. */
            }
          }
          return;
        }
      } catch {
        /* A failed lookup only means there is nothing to reopen yet. */
      }
      if (!cancelled) setPhase('idle');
    })();
    return () => { cancelled = true; };
  }, [record.documentId, record.pages.length, record.capturedAt]);

  /* The stock list, the catalog and this invoice's approval state, for the matching controls. */
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const [items, products, state] = await Promise.all([
          listStock(),
          listCatalogProducts(),
          loadApprovalState(record.documentId, record.rowId),
        ]);
        if (cancelled) return;
        /* The catalog is read here and remembered for the approval path. Stock rows are
           then given their pack counts, so a case reading converts without a second read.
           Only a count the catalog states plainly is used; anything else stays null and the
           screen asks for units instead. */
        rememberCatalog(products);
        const productBySku = new Map(
          products.filter((row) => row.sku.trim()).map((row) => [exactSku(row.sku), row]),
        );
        const withPacks = items.map((item) => {
          const product = productBySku.get(exactSku(item.sku));
          return product
            ? { ...item, perCase: product.packInfo.perCase, perPack: product.packInfo.perPack }
            : item;
        });
        setStock(withPacks);
        setCatalog(products);
        setApproval(state);
        setStockError('');
      } catch {
        if (!cancelled) setStockError('The stock and catalog lists could not be loaded. Matching will not work until they do.');
      }
    })();
    return () => { cancelled = true; };
  }, [record.documentId, record.rowId]);

  const receiveLocation = locationById(locationId) ?? COUNTABLE_LOCATIONS[3];
  /* Matching works on ONE row per product: the chosen location's when that product is
     stocked there, and none at all when it is stocked only elsewhere. Another vessel's row
     is never offered, because this receipt never touches another shelf: the line keeps its
     catalog product and approval opens the row at this location. The same pool feeds the
     checks and the approval, so the conversion a crew approves is the one the receipt uses. */
  const scopedStock = useMemo(
    () => productStock(stock.filter((item) => item.locationOptionId === receiveLocation.optionId)),
    [stock, receiveLocation.optionId],
  );

  /* Products already stocked somewhere else. Receiving one here opens its own row here and
     leaves the other location's quantity exactly as it was. */
  const stockedElsewhere = useMemo(() => {
    const here = new Set(scopedStock.map((item) => exactSku(item.sku)).filter(Boolean));
    return productStock(stock.filter((item) => item.locationOptionId !== receiveLocation.optionId))
      .filter((item) => {
        const key = exactSku(item.sku);
        return Boolean(key) && !here.has(key);
      });
  }, [stock, scopedStock, receiveLocation.optionId]);

  /** The reading's lines with their product match, including a fresh guess. */
  const lines = useMemo(
    () => (extraction ? withMatches(extraction.lineItems, scopedStock, extraction.matches ?? {}, catalog) : []),
    [extraction, scopedStock, catalog],
  );

  const patchMatch = (id: string, patch: Partial<LineMatch>) => {
    setExtraction((current) => {
      if (!current) return current;
      const saved = { ...(current.matches ?? {}) };
      const line = current.lineItems.find((item) => item.id === id);
      if (!line) return current;
      const base = saved[id] ?? { stockId: '', flagged: false, unmatched: false };
      saved[id] = { ...base, ...patch };
      return { ...current, matches: saved };
    });
  };

  const matchFor = (id: string): LineMatch =>
    lines.find((line) => line.id === id)?.match ?? { stockId: '', flagged: false, unmatched: false };

  /**
   * Names the invoice from what the reading found. It writes the display name and the
   * supplier on the SAME existing row, so the stored file, its URL, the Document ID and
   * every attachment link stay exactly as they were, and no second invoice is filed.
   */
  const nameInvoice = async (
    reading: InvoiceExtraction,
    options: { note?: string } = {},
  ): Promise<{ problem: string }> => {
    const built = invoiceFileName({
      vendor: reading.vendor,
      invoiceDate: reading.invoiceDate,
      invoiceNumber: reading.invoiceNumber,
      capturedAt: record.capturedAt,
    });
    setDisplayName(built.fileName);
    setSupplierReview(built.review);
    if (!record.rowId) return { problem: '' };
    /* The name and the searchable fields are two writes on the SAME row. Each is reported
       on its own, so a failed index never reads as a failed name and the other way round. */
    const problems: string[] = [];
    try {
      await saveInvoiceName(record.rowId, {
        fileName: built.fileName,
        review: built.review,
        vendor: reading.vendor,
      });
    } catch (reason) {
      const why = reason instanceof Error ? reason.message : 'try again in a moment';
      problems.push(`${options.note ?? 'The invoice was read'} The new name could not be saved: ${why}`);
    }
    try {
      /* A corrected supplier, number or date becomes what a search finds from then on. */
      await saveInvoiceIndex(record.rowId, {
        vendor: reading.vendor,
        invoiceNumber: reading.invoiceNumber,
        invoiceDate: reading.invoiceDate,
        capturedAt: record.capturedAt,
      });
    } catch (reason) {
      const why = reason instanceof Error ? reason.message : 'try again in a moment';
      problems.push(`This invoice could not be saved for searching: ${why}`);
    }
    if (problems.length > 0) {
      /* The reading and the invoice itself are already saved at this point, so a failed
         label or index write is a warning and never thrown: the crew still sees the name
         this invoice carries, and nothing they did is lost. */
      return { problem: `${problems.join(' ')} The reading, the upload and the invoice record are unchanged.` };
    }
    return { problem: '' };
  };

  const runExtract = async () => {
    if (!source.page || busyRef.current) return;
    busyRef.current = true;
    setMessage('');
    setMessageError(false);
    setPhase('reading');
    try {
      const result = await readInvoiceDocument(source.page, {
        pageCount: record.pages.length,
        vendorHint: record.vendor,
        documentId: record.documentId,
        readBy: capturedBy,
      });
      if (!result.extraction) {
        setMessage(result.error);
        setMessageError(true);
        setPhase('idle');
        return;
      }
      // The invoice is named as soon as it is read, before the crew touches anything, so a
      // filed invoice never sits under the uploaded file's own name. A supplier the reader
      // could not find is labelled and flagged instead of guessed.
      const named = await nameInvoice(result.extraction);
      const nameProblem = named.problem;
      setExtraction((current) => {
        const fresh = result.extraction!;
        const kept: Record<string, LineMatch> = {};
        const previous = current?.lineItems ?? [];
        fresh.lineItems = fresh.lineItems.map((line, index) => {
          const old = previous[index];
          const match = old ? current?.matches?.[old.id] : undefined;
          if (match) kept[line.id] = match;
          return line;
        });
        return { ...fresh, matches: kept };
      });
      setPhase('review');
      if (nameProblem) {
        setMessageError(true);
        setMessage(nameProblem);
      } else if (source.singlePageOnly) {
        setMessage(
          `This invoice is stored as ${record.pages.length} separate photos, and the reader takes one file at a time, so page 1 was read. Check the other pages on the invoice itself before saving.`,
        );
      }
    } catch (reason) {
      setMessageError(true);
      setMessage(
        reason instanceof Error
          ? reason.message
          : 'The invoice could not be read. Nothing was changed: try again in a moment.',
      );
      setPhase('idle');
    } finally {
      busyRef.current = false;
    }
  };

  const patchHeader = (patch: Partial<InvoiceExtraction>) => {
    setExtraction((current) => (current ? { ...current, ...patch } : current));
  };

  const patchLine = (id: string, patch: Partial<LineItem>) => {
    setExtraction((current) => {
      if (!current) return current;
      return {
        ...current,
        lineItems: current.lineItems.map((line) => {
          if (line.id !== id) return line;
          const next = { ...line, ...patch };
          // Typing over a flagged value clears the flag for that value: the crew just
          // confirmed it. The values they did not touch stay flagged.
          const touched = Object.keys(patch).filter((key): key is LineFieldKey => key in FIELD_LABELS);
          if (touched.length > 0) {
            next.uncertain = next.uncertain.filter((field) => !touched.includes(field as LineFieldKey));
          }
          return next;
        }),
      };
    });
  };

  const addLine = () => {
    const line = blankLine();
    setExtraction((current) => (current ? { ...current, lineItems: [...current.lineItems, line] } : current));
    setOpenLine(line.id);
  };



  const removeLine = (id: string) => {
    setExtraction((current) => (current ? { ...current, lineItems: current.lineItems.filter((line) => line.id !== id) } : current));
    setOpenLine((current) => (current === id ? null : current));
  };

  const patchTotals = (patch: Partial<InvoiceExtraction['totals']>) => {
    setExtraction((current) => (current ? { ...current, totals: { ...current.totals, ...patch } } : current));
  };

  /**
   * Save Draft keeps the reviewed reading with this invoice and changes no stock. It is
   * ONE row per Document ID, so saving again updates it instead of filing a second.
   */
  const saveDraft = async () => {
    if (!extraction || saving || busyRef.current) return;
    setSaving('draft');
    setMessage('');
    setMessageError(false);
    try {
      const reviewed: InvoiceExtraction = {
        ...plain(extraction),
        vendor: extraction.vendor.trim(),
        invoiceNumber: extraction.invoiceNumber.trim(),
        reviewedAt: new Date().toISOString(),
        reviewedBy: capturedBy,
        matches: matchesFromLines(lines),
      };
      const written = await saveExtraction(reviewed, { status: 'draft', rowId });
      setRowId(written.rowId);
      setExtraction(reviewed);
      // A corrected supplier renames the invoice straight away, so the crew's fix is the
      // name they see in Receiving History, not a label left over from the first read.
      const named = await nameInvoice(reviewed, { note: 'The draft was saved, but' });
      if (named.problem) {
        setMessageError(true);
        setMessage(named.problem);
        return;
      }
      const state = await loadApprovalState(record.documentId, record.rowId);
      setApproval(state);
      await markDraft(record.rowId, written.rowId, state.status);
      setApproval((current) => (current && current.status !== 'Received' ? { ...current, status: 'Draft' } : current));
      const notice = `Draft saved for ${reviewed.vendor || reviewed.documentId}. Your corrections and product matches are kept. Stock was not changed.`;
      setMessage(notice);
      onSaved(notice);
    } catch (reason) {
      setMessageError(true);
      setMessage(reason instanceof Error ? reason.message : 'The draft could not be saved. Try again.');
    } finally {
      setSaving('');
    }
  };

  /* The checks read the chosen location's rows, the same pool the approval reads: a line's
     quantity is converted against the shelf it will actually land on, and a product stocked
     only on another vessel is not reported as already having a row here. */
  const blockers = approvalBlockers(lines, scopedStock);
  const passOver = skippedLines(lines, scopedStock);
  const alreadyReceived = approval?.status === 'Received';

  /**
   * Approve & Receive is the only path that changes stock. The reading is saved first,
   * then each matched line is added to its stock item. Approving the same invoice again
   * applies nothing twice.
   */
  const receive = async () => {
    if (!extraction || saving || busyRef.current) return;
    setArmed(false);
    /* Products with no stock row yet are expected here: the confirmation card named every
       one of them before the button armed, so the crew has already agreed to open them. */
    const problems = approvalBlockers(lines, scopedStock);
    if (problems.length > 0) {
      setMessage(problems[0]);
      setMessageError(true);
      setArmed(false);
      return;
    }
    setSaving('receive');
    setMessage('');
    setMessageError(false);
    busyRef.current = true;
    try {
      const reviewed: InvoiceExtraction = {
        ...plain(extraction),
        vendor: extraction.vendor.trim(),
        invoiceNumber: extraction.invoiceNumber.trim(),
        reviewedAt: new Date().toISOString(),
        reviewedBy: capturedBy,
        matches: matchesFromLines(lines),
      };
      const written = await saveExtraction(reviewed, { status: 'draft', rowId });
      setRowId(written.rowId);
      setExtraction(reviewed);
      const named = await nameInvoice(reviewed, { note: 'The invoice was submitted for approval, but' });

      /* Phase 2C: crew SUBMIT only. This files the receipt for management approval and
         never moves stock. Stock only changes when a designated inventory manager approves
         and posts from the management queue. */
      const outcome = await submitReceipt({
        documentId: record.documentId,
        invoiceRowId: record.rowId,
        readingRowId: written.rowId,
        extraction: reviewed,
        lines,
        pages: record.pages,
        receivedBy: capturedBy,
        location: { optionId: receiveLocation.optionId, name: receiveLocation.name },
      });

      const state = await loadApprovalState(record.documentId, record.rowId);
      setApproval(state);
      setArmed(false);

      const parts = [
        outcome.alreadyFiled
          ? 'This invoice was already submitted, so nothing was changed again.'
          : 'Submitted for approval. Stock is unchanged until a manager approves and posts it.',
        'The scanned invoice is attached to the receiving record.',
        named.problem,
      ].filter(Boolean);
      setMessageError(Boolean(named.problem));
      setMessage(parts.join(' '));
      onSaved(parts.join(' '));
    } catch (reason) {
      setMessageError(true);
      setMessage(reason instanceof Error ? reason.message : 'The invoice could not be received. Try again.');
    } finally {
      setSaving('');
      busyRef.current = false;
    }
  };

  const needsAttention = useMemo(() => {
    if (!extraction) return 0;
    return extraction.lineItems.filter((line) => {
      const issues = lineIssues(line);
      return issues.missing.length > 0 || issues.uncertain.length > 0;
    }).length;
  }, [extraction]);

  const needsMatching = unmatchedCount(lines);
  const receivableLineCount = lines.filter(
    (line) => !line.match.unmatched && (line.description.trim() || line.quantity.trim()),
  ).length;
  const heldProducts = productOrder(lines, stock);
  const flaggedCount = lines.filter((line) => line.match.flagged).length;
  const flaggedOut = lines.filter(
    (line) => line.match.unmatched && (line.description.trim() || line.quantity.trim()),
  );

  const check = extraction ? totalCheck(extraction) : { ok: true, message: '' };
  const sum = extraction ? lineTotalSum(extraction.lineItems) : null;

  const pdfPage = source.page && source.page.mimetype === 'application/pdf' ? source.page : null;
  const imagePage = !pdfPage ? record.pages[Math.min(pageIndex, record.pages.length - 1)] ?? source.page : null;

  return (
    <div
      className="fixed inset-0 z-[9920] flex flex-col"
      style={{ background: 'linear-gradient(180deg, #faf5eb 0%, #fdf0e4 42%, #e2f2f6 100%)' }}
    >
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
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Read invoice</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>
              {extraction?.vendor || record.vendor || 'Invoice ' + record.documentId}
            </h1>
          </div>
          {extraction && (
            <span
              className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide"
              style={{
                background: rowId ? 'rgba(0,168,198,0.12)' : FLAG_BG,
                color: rowId ? '#0b6e86' : FLAG,
              }}
            >
              {rowId ? 'Saved' : 'Not saved'}
            </span>
          )}
        </div>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 20px) + 96px), 116px)' }}
      >
        <div className="space-y-3">
          <div className="rounded-xl border px-3.5 py-3" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
            <dl className="space-y-1 text-[11px]" style={{ color: SUB }}>
              <div className="flex justify-between gap-3"><dt>Document ID</dt><dd className="min-w-0 truncate font-semibold" style={{ color: INK }}>{record.documentId}</dd></div>
              <div className="flex justify-between gap-3"><dt>Captured</dt><dd className="font-semibold" style={{ color: INK }}>{formatHst(record.capturedAt)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Employee</dt><dd className="min-w-0 truncate font-semibold" style={{ color: INK }}>{record.capturedBy || capturedBy || 'Crew member'}</dd></div>
              <div className="flex justify-between gap-3"><dt>Pages</dt><dd className="font-semibold" style={{ color: INK }}>{record.pages.length}</dd></div>
            </dl>
          </div>

          {message && (
            <p
              role={messageError ? 'alert' : 'status'}
              className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold leading-relaxed"
              style={messageError
                ? { borderColor: '#f3c3c3', background: '#fdf1f1', color: '#9b2c2c' }
                : { borderColor: '#bfe6d6', background: '#eefaf4', color: '#0b6e4f' }}
            >
              {message}
            </p>
          )}

          {stockError && (
            <p
              role="alert"
              className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold leading-relaxed"
              style={{ borderColor: '#ecd9b0', background: FLAG_BG, color: FLAG }}
            >
              {stockError}
            </p>
          )}

          {phase === 'loading' && (
            <p className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold" style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}>
              Checking whether this invoice already has a saved reading…
            </p>
          )}

          {phase === 'reading' && (
            <p className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold" style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}>
              Reading the invoice pages and the printed lines…
            </p>
          )}

          {phase === 'idle' && (
            <div className="rounded-[18px] border px-4 py-5 text-center" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.8)' }}>
              <p className="text-[14px] font-bold" style={{ color: INK }}>
                {record.pages.length === 0 ? 'This invoice has no stored file' : 'Read this invoice'}
              </p>
              <p className="mx-auto mt-1.5 max-w-[34ch] text-[12px] leading-relaxed" style={{ color: SUB }}>
                {record.pages.length === 0
                  ? 'Without a stored page there is nothing to read. Reopen the invoice from Receiving History once its pages are saved.'
                  : 'The recorded page is read and the vendor, invoice number, dates, line items and totals come back for you to check. Nothing is changed in stock.'}
              </p>
              {record.pages.length > 0 && (
                <button
                  type="button"
                  onClick={() => void runExtract()}
                  className="mt-4 min-h-12 w-full rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98]"
                  style={{ background: A }}
                >
                  Read invoice
                </button>
              )}
            </div>
          )}

          {phase !== 'idle' && source.page && (
            <div className="rounded-[18px] border p-3" style={{ borderColor: HAIRLINE, background: '#ffffff' }}>
              <button
                type="button"
                onClick={() => setShowOriginal((current) => !current)}
                aria-expanded={showOriginal}
                className="flex min-h-11 w-full items-center justify-between gap-2 text-[12px] font-bold"
                style={{ color: INK }}
              >
                Original invoice
                <span className="text-[11px] font-semibold" style={{ color: '#0b6e86' }}>{showOriginal ? 'Hide' : 'Show'}</span>
              </button>
              {showOriginal && (
                <div className="mt-2">
                  {pdfPage ? (
                    <a
                      href={inlineMediaUrl(pdfPage.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="flex min-h-11 items-center justify-center rounded-xl border text-[13px] font-bold"
                      style={{ borderColor: HAIRLINE, background: '#fbfdff', color: '#0b6e86' }}
                    >
                      Open the {record.pages.length > 1 ? `${record.pages.length}-page ` : ''}invoice PDF
                    </a>
                  ) : imagePage ? (
                    <>
                      <img
                        src={imagePage.url}
                        alt={`Original invoice page ${pageIndex + 1}`}
                        className="max-h-[38vh] w-full rounded-xl bg-slate-100 object-contain"
                      />
                      {record.pages.length > 1 && (
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <button
                            type="button"
                            onClick={() => setPageIndex((current) => Math.max(0, current - 1))}
                            disabled={pageIndex <= 0}
                            className="min-h-11 rounded-xl border px-3 text-[12px] font-bold disabled:opacity-40"
                            style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                          >
                            Previous
                          </button>
                          <span className="text-[11px] font-semibold" style={{ color: SUB }}>
                            Page {Math.min(pageIndex, record.pages.length - 1) + 1} of {record.pages.length}
                          </span>
                          <button
                            type="button"
                            onClick={() => setPageIndex((current) => Math.min(record.pages.length - 1, current + 1))}
                            disabled={pageIndex >= record.pages.length - 1}
                            className="min-h-11 rounded-xl border px-3 text-[12px] font-bold disabled:opacity-40"
                            style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                          >
                            Next
                          </button>
                        </div>
                      )}
                    </>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {extraction && phase !== 'loading' && (
            <>
              <section className="rounded-[18px] border p-3.5" style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>Invoice details</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field
                    label="Vendor / supplier"
                    value={extraction.vendor}
                    onChange={(value) => {
                      patchHeader({ vendor: value });
                      const built = invoiceFileName({
                        vendor: value,
                        invoiceDate: extraction.invoiceDate,
                        invoiceNumber: extraction.invoiceNumber,
                        capturedAt: record.capturedAt,
                      });
                      setDisplayName(built.fileName);
                      setSupplierReview(built.review);
                    }}
                    placeholder="Not printed on the invoice"
                    flagged={needsSupplierReview({ vendor: extraction.vendor })}
                  />
                  <Field
                    label="Invoice number"
                    value={extraction.invoiceNumber}
                    onChange={(value) => {
                      patchHeader({ invoiceNumber: value });
                      const built = invoiceFileName({
                        vendor: extraction.vendor,
                        invoiceDate: extraction.invoiceDate,
                        invoiceNumber: value,
                        capturedAt: record.capturedAt,
                      });
                      setDisplayName(built.fileName);
                      setSupplierReview(built.review);
                    }}
                    placeholder="Not printed"
                  />
                  <Field
                    label="Invoice date"
                    value={extraction.invoiceDate}
                    onChange={(value) => {
                      patchHeader({ invoiceDate: value });
                      const built = invoiceFileName({
                        vendor: extraction.vendor,
                        invoiceDate: value,
                        invoiceNumber: extraction.invoiceNumber,
                        capturedAt: record.capturedAt,
                      });
                      setDisplayName(built.fileName);
                      setSupplierReview(built.review);
                    }}
                    placeholder="YYYY-MM-DD"
                  />
                  <Field label="Currency" value={extraction.currency} onChange={(value) => patchHeader({ currency: value.toUpperCase().slice(0, 3) })} placeholder="USD" />
                </div>
                {displayName && (
                  <div
                    className="mt-2.5 rounded-lg border px-2.5 py-2"
                    style={supplierReview
                      ? { borderColor: '#e2c58f', background: FLAG_BG }
                      : { borderColor: HAIRLINE, background: '#f7fbfd' }}
                  >
                    <p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: '#8aa4b5' }}>
                      Invoice file name
                      {supplierReview && (
                        <span className="rounded px-1 py-0.5 text-[9px] font-bold normal-case" style={{ background: '#ffffff', color: FLAG }}>
                          {UNKNOWN_SUPPLIER} · needs review
                        </span>
                      )}
                    </p>
                    <p className="mt-0.5 break-all text-[12px] font-semibold" style={{ color: INK }}>{displayName}</p>
                    <p className="mt-1 text-[10px] leading-relaxed" style={{ color: SUB }}>
                      Saving updates this name only. The uploaded file, its link and this invoice record stay exactly where they are.
                    </p>
                  </div>
                )}
                {displayName && namingNotes({
                  vendor: extraction.vendor,
                  invoiceDate: extraction.invoiceDate,
                  invoiceNumber: extraction.invoiceNumber,
                  capturedAt: record.capturedAt,
                }).map((note) => (
                  <p key={note} className="mt-1.5 text-[10px] leading-relaxed" style={{ color: FLAG }}>{note}</p>
                ))}
                {extraction.notes && (
                  <p className="mt-2.5 rounded-lg px-2.5 py-2 text-[11px] leading-relaxed" style={{ background: FLAG_BG, color: FLAG }}>
                    {extraction.notes}
                  </p>
                )}
                <p className="mt-2.5 text-[10px] leading-relaxed" style={{ color: SUB }}>
                  Read {formatHst(extraction.readAt)}{extraction.readBy ? ` by ${extraction.readBy}` : ''}. Empty fields were not printed on the invoice and were not guessed.
                </p>
              </section>

              <section className="rounded-[18px] border p-3" style={{ borderColor: HAIRLINE, background: '#ffffff' }}>
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>
                    Line items · {extraction.lineItems.length}
                  </p>
                  <span className="flex shrink-0 gap-1.5">
                    {needsAttention > 0 && (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: FLAG_BG, color: FLAG }}>
                        {needsAttention} to check
                      </span>
                    )}
                    {needsMatching > 0 && (
                      <span className="rounded-full px-2 py-0.5 text-[10px] font-bold" style={{ background: '#eaf6fb', color: '#0b6e86' }}>
                        {needsMatching} to match
                      </span>
                    )}
                  </span>
                </div>
                <p className="mt-1.5 text-[10.5px] leading-relaxed" style={{ color: SUB }}>
                  Match each line to the stock item it belongs to. A line with no matching item can be flagged and received without changing stock.
                </p>

                {extraction.lineItems.length === 0 ? (
                  <p className="mt-3 rounded-xl border border-dashed px-3 py-6 text-center text-[12px] leading-relaxed" style={{ borderColor: '#b8d4e0', color: SUB }}>
                    No line items were read. Add them by hand below, or read the invoice again with a sharper scan.
                  </p>
                ) : (
                  <ol className="mt-2 space-y-2">
                    {lines.map((line, index) => {
                      const issues = lineIssues(line);
                      const flagged = issues.missing.length > 0 || issues.uncertain.length > 0;
                      const open = openLine === line.id;
                      const match = matchFor(line.id);
                      const tone = match.unmatched
                        ? { borderColor: '#ecd9b0', background: '#fffdf6' }
                        : match.stockId
                          ? { borderColor: HAIRLINE, background: '#fbfdff' }
                          : { borderColor: '#d8c9a4', background: '#fffbf0' };
                      return (
                        <li
                          key={line.id}
                          className="rounded-xl border"
                          style={tone}
                        >
                          <div className="flex items-start gap-2 p-2.5">
                            <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[10px] font-bold" style={{ background: 'rgba(0,168,198,0.1)', color: '#0b6e86' }}>
                              {index + 1}
                            </span>
                            <button
                              type="button"
                              onClick={() => setOpenLine(open ? null : line.id)}
                              aria-expanded={open}
                              className="min-w-0 flex-1 text-left"
                            >
                              <p className="truncate text-[13px] font-bold" style={{ color: line.description ? INK : '#9b2c2c' }}>
                                {line.description || 'Description not read'}
                              </p>
                              <p className="mt-0.5 truncate text-[11px]" style={{ color: SUB }}>
                                {[
                                  line.sku ? `SKU ${line.sku}` : '',
                                  line.quantity ? `${line.quantity}${line.uom ? ` ${line.uom}` : ''}` : 'Quantity not read',
                                  line.unitPrice ? `@ ${line.unitPrice}` : '',
                                  line.extendedTotal ? `= ${line.extendedTotal}` : '',
                                ].filter(Boolean).join(' · ')}
                              </p>
                              {flagged && (
                                <p className="mt-1 text-[10px] font-semibold" style={{ color: FLAG }}>
                                  {[...issues.missing, ...issues.uncertain]
                                    .map((key) => FIELD_LABELS[key as LineFieldKey] ?? key)
                                    .filter(Boolean)
                                    .join(', ')} needs a look
                                </p>
                              )}
                            </button>
                            <span className="shrink-0 pt-0.5 text-[12px] font-bold tabular-nums" style={{ color: INK }}>
                              {formatMoney(line.extendedTotal, extraction.currency)}
                            </span>
                          </div>
                          {open && (
                            <div className="border-t px-2.5 pb-2.5 pt-2" style={{ borderColor: HAIRLINE }}>
                              <div className="grid gap-2 sm:grid-cols-2">
                                {LINE_FIELDS.map((field) => (
                                  <Field
                                    key={field.key}
                                    label={field.label}
                                    value={line[field.key]}
                                    placeholder="Not printed"
                                    flagged={line.uncertain.includes(field.key)}
                                    onChange={(value) => patchLine(line.id, { [field.key]: value } as Partial<LineItem>)}
                                  />
                                ))}
                              </div>
                              {line.source && line.source !== line.description && (
                                <p className="mt-2 text-[10px] leading-relaxed" style={{ color: SUB }}>
                                  Originally read as: {line.source}
                                </p>
                              )}
                              <LineMatchPicker
                                line={line}
                                stock={stock}
                                catalog={catalog}
                                disabled={alreadyReceived}
                                onChange={(patch) => patchMatch(line.id, patch)}
                              />
                              <button
                                type="button"
                                onClick={() => removeLine(line.id)}
                                className="mt-2 min-h-11 w-full rounded-xl border text-[12px] font-bold"
                                style={{ borderColor: '#f3c3c3', background: '#ffffff', color: '#b42318' }}
                              >
                                Remove this line
                              </button>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ol>
                )}

                <button
                  type="button"
                  onClick={addLine}
                  className="mt-2 min-h-11 w-full rounded-xl border text-[12px] font-bold"
                  style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                >
                  Add a line item
                </button>
              </section>

              <section className="rounded-[18px] border p-3.5" style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}>
                <p className="mb-2 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>Totals</p>
                <div className="grid gap-2.5 sm:grid-cols-2">
                  <Field label="Subtotal" value={extraction.totals.subtotal} onChange={(value) => patchTotals({ subtotal: value })} placeholder="Not printed" />
                  <Field label="Tax" value={extraction.totals.tax} onChange={(value) => patchTotals({ tax: value })} placeholder="Not printed" />
                  <Field label="Other charges" value={extraction.totals.otherCharges} onChange={(value) => patchTotals({ otherCharges: value })} placeholder="Not printed" />
                  <Field label="Invoice total" value={extraction.totals.total} onChange={(value) => patchTotals({ total: value })} placeholder="Not printed" />
                </div>
                <div className="mt-2.5 flex justify-between gap-3 text-[11px]" style={{ color: SUB }}>
                  <span>Sum of line totals</span>
                  <span className="font-bold tabular-nums" style={{ color: INK }}>
                    {sum === null ? 'Not all lines have a total' : formatMoney(String(sum), extraction.currency)}
                  </span>
                </div>
                {!check.ok && (
                  <p className="mt-2 rounded-lg px-2.5 py-2 text-[11px] font-semibold leading-relaxed" style={{ background: FLAG_BG, color: FLAG }}>
                    {check.message}
                  </p>
                )}
              </section>

              <div className="rounded-xl border px-3.5 py-3" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
                <p className="text-[11px] font-semibold" style={{ color: INK }}>
                  {alreadyReceived ? 'This invoice has been received into stock.' : 'Stock changes only after a manager approves.'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed" style={{ color: SUB }}>
                  {alreadyReceived
                    ? `Approved${approval?.receivedBy ? ` by ${approval.receivedBy}` : ''}${approval?.receivedAt ? ` on ${formatHst(approval.receivedAt)}` : ''}. The scanned invoice is attached to the receiving record. Approving again changes nothing.`
                    : 'Save draft keeps your corrections and product matches with this invoice. Nothing is added to stock until a manager approves and posts it from the management queue.'}
                </p>
                {extraction.reviewedAt && (
                  <p className="mt-2 text-[10px] leading-relaxed" style={{ color: '#0b6e86' }}>
                    Last saved {formatHst(extraction.reviewedAt)}{extraction.reviewedBy ? ` by ${extraction.reviewedBy}` : ''}.
                  </p>
                )}
              </div>
            </>
          )}
        </div>
      </div>

      {extraction && (
        <div
          className="shrink-0 border-t px-4 pt-3"
          style={{
            borderColor: HAIRLINE,
            background: 'rgba(255,255,255,0.96)',
            paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)',
            boxShadow: '0 -6px 20px rgba(15,47,79,0.08)',
          }}
        >
          {armed && !alreadyReceived && !stockError && blockers.length === 0 ? (
            <div className="rounded-xl border px-3 py-2.5" style={{ borderColor: '#bfe6d6', background: '#eefaf4' }}>
              <p className="text-[12px] font-bold" style={{ color: '#0b6e4f' }}>
                Add {receivableLineCount} approved {receivableLineCount === 1 ? 'line' : 'lines'} to stock?
              </p>
              <p className="mt-1 text-[11px] leading-relaxed" style={{ color: '#0b6e4f' }}>
                This changes inventory quantities and files a receiving record with the scanned invoice attached. It runs once per invoice.
              </p>
              {heldProducts.length > 0 && (
                <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: FLAG }}>
                  New stock items: {heldProducts.slice(0, 3).map((item) => item.description).join(', ')}
                  {heldProducts.length > 3 ? ` and ${heldProducts.length - 3} more` : ''}. They are added to the stock list by this receipt.
                </p>
              )}
              {(flaggedCount > 0 || flaggedOut.length > 0) && (
                <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: FLAG }}>
                  {flaggedCount > 0 ? `${flaggedCount} ${flaggedCount === 1 ? 'line is' : 'lines are'} flagged for a second look. ` : ''}
                  {flaggedOut.length > 0 ? `${flaggedOut.length} ${flaggedOut.length === 1 ? 'line has' : 'lines have'} no stock record and will be received without changing stock.` : ''}
                </p>
              )}
              {passOver.length > 0 && (
                <p className="mt-1.5 text-[11px] leading-relaxed" style={{ color: FLAG }}>
                  Passed over: {passOver.slice(0, 4).map((line) => `${line.description} (${line.reason})`).join(', ')}
                  {passOver.length > 4 ? ` and ${passOver.length - 4} more` : ''}.
                </p>
              )}
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setArmed(false)}
                  disabled={saving === 'receive'}
                  aria-label="Cancel receiving"
                  className="min-h-11 rounded-xl border text-[13px] font-bold disabled:opacity-45"
                  style={{ borderColor: '#bfe6d6', background: '#ffffff', color: '#0b6e4f' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void receive()}
                  disabled={saving === 'receive' || Boolean(stockError)}
                  className="min-h-11 rounded-xl text-[13px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
                  style={{ background: '#0b8a5f' }}
                >
                  {saving === 'receive' ? 'Receiving…' : 'Yes, receive'}
                </button>
              </div>
            </div>
          ) : (
            <>
              {!alreadyReceived && !stockError && blockers.length === 0 && heldProducts.length > 0 && (
                <p className="mb-2 text-[11px] leading-relaxed" style={{ color: FLAG }}>
                  Not in stock yet: {heldProducts.slice(0, 3).map((item) => item.description).join(', ')}
                  {heldProducts.length > 3 ? ` and ${heldProducts.length - 3} more` : ''}. Receiving adds {heldProducts.length === 1 ? 'it' : 'them'} to the stock list.
                </p>
              )}
              {!alreadyReceived && (
                <div className="mb-2.5 rounded-xl border px-3 py-2.5" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.78)' }}>
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: SUB }}>
                    This delivery lands at
                  </p>
                  <div className="mt-1.5 grid grid-cols-2 gap-1.5">
                    {COUNTABLE_LOCATIONS.map((location) => {
                      const chosen = location.id === receiveLocation.id;
                      return (
                        <button
                          key={location.id}
                          type="button"
                          onClick={() => setLocationId(location.id)}
                          aria-pressed={chosen}
                          className="min-h-11 rounded-lg border px-2 text-[12.5px] font-bold transition-transform active:scale-[0.97]"
                          style={{
                            borderColor: chosen ? A : HAIRLINE,
                            background: chosen ? 'rgba(0,168,198,0.12)' : '#ffffff',
                            color: chosen ? '#0b6e86' : INK,
                          }}
                        >
                          {location.name}
                        </button>
                      );
                    })}
                  </div>
                  {stockedElsewhere.length > 0 && (
                    <p className="mt-2 text-[10.5px] leading-relaxed" style={{ color: SUB }}>
                      Already stocked elsewhere: {stockedElsewhere.slice(0, 3).map((item) => item.name).join(', ')}
                      {stockedElsewhere.length > 3 ? ` and ${stockedElsewhere.length - 3} more` : ''}. Receiving here
                      opens {stockedElsewhere.length === 1 ? 'its own row' : 'their own rows'} at {receiveLocation.name}
                      {' '}and leaves the other location unchanged.
                    </p>
                  )}
                </div>
              )}
              <button
                type="button"
                onPointerDown={(event) => {
                  /* Only a press held for a moment arms the receipt. A short tap is ignored,
                     so a thumb scrolling past the button can never ask to receive. */
                  event.currentTarget.setPointerCapture?.(event.pointerId);
                  if (holdRef.current !== null) window.clearTimeout(holdRef.current);
                  holdRef.current = window.setTimeout(() => {
                    holdRef.current = null;
                    setArmed(true);
                    if (typeof navigator !== 'undefined' && navigator.vibrate) navigator.vibrate(12);
                  }, HOLD_MS);
                }}
                onPointerUp={() => {
                  if (holdRef.current !== null) window.clearTimeout(holdRef.current);
                  holdRef.current = null;
                }}
                onPointerCancel={() => {
                  if (holdRef.current !== null) window.clearTimeout(holdRef.current);
                  holdRef.current = null;
                }}
                onContextMenu={(event) => event.preventDefault()}
                disabled={Boolean(saving) || phase === 'reading' || alreadyReceived || blockers.length > 0 || Boolean(stockError)}
                className="min-h-12 w-full rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
                style={{ background: alreadyReceived ? '#6b7f8d' : armed ? '#0b6e4f' : '#0b8a5f' }}
              >
                {alreadyReceived
                  ? 'Already received'
                  : stockError
                    ? 'Stock list unavailable'
                    : blockers.length > 0
                      ? 'Match every line to approve'
                      : `Hold to receive${receivableLineCount > 0 ? ` (${receivableLineCount})` : ''}`}
              </button>
            </>
          )}
          <div className="mt-2 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void saveDraft()}
              disabled={Boolean(saving) || phase === 'reading'}
              className="min-h-11 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-45"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              {saving === 'draft' ? 'Saving draft…' : 'Save draft'}
            </button>
            <button
              type="button"
              onClick={() => void runExtract()}
              disabled={Boolean(saving) || phase === 'reading' || alreadyReceived}
              className="min-h-11 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-45"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
            >
              Read again
            </button>
          </div>
          <p className="mt-1.5 text-center text-[10px] leading-relaxed" style={{ color: SUB }}>
            {alreadyReceived
              ? 'Received. This invoice cannot be received a second time.'
              : stockError
                ? stockError
                : blockers.length > 0
                  ? blockers[0]
                  : 'Save draft keeps your work. Approve & Receive updates stock once.'}
          </p>
        </div>
      )}
    </div>
  );
}

/**
 * Picks the stock item a line belongs to, or flags the line as having no stock record.
 * Only matched lines reach stock: a flagged line is received without touching it, which
 * the crew has to choose on purpose.
 */
function LineMatchPicker({
  line,
  stock,
  catalog,
  disabled,
  onChange,
}: {
  line: ReviewLine;
  stock: StockItem[];
  catalog: CatalogProduct[];
  disabled: boolean;
  onChange: (patch: Partial<LineMatch>) => void;
}) {
  const { match } = line;
  const [query, setQuery] = useState('');
  const product = catalogProductById(match.catalogId);
  const onHand = stock.find((item) => item.rowId === match.stockId) ?? null;
  const suggested = useMemo(
    () =>
      suggestCatalogProducts(catalog, line, 6).filter(
        (entry) => entry.product.rowId !== match.catalogId,
      ),
    [catalog, line, match.catalogId],
  );
  const found = useMemo(() => {
    const text = query.trim().toLowerCase();
    if (text.length === 0) return [];
    return catalog
      .filter(
        (row) =>
          row.sku.toLowerCase().includes(text) ||
          row.description.toLowerCase().includes(text) ||
          row.brand.toLowerCase().includes(text),
      )
      .slice(0, 6);
  }, [catalog, query]);

  const tone = match.unmatched
    ? { borderColor: '#ecd9b0', background: FLAG_BG }
    : match.stockId || match.catalogId
      ? { borderColor: '#bfe6d6', background: '#f2fbf7' }
      : { borderColor: '#ecd9b0', background: '#fffdf6' };

  const info = packInfoForLine(line, stock);
  const unit = unitForLine(line);
  const inStock = quantityInStockUnit(line, stock);
  const factor = info.perCase !== null ? `${info.perCase} units per case` : '';
  const statusText = match.unmatched
    ? 'Received without a stock record. Say what it is below, so a product can be added later.'
    : !match.stockId && !match.catalogId
      ? 'No product matched. Choose one from the catalog, or flag this line.'
      : match.stockId
        ? `Counts are added to this stock item${unit === 'each' ? '' : ` (${factor || 'no pack size stated'})`}.`
        : `Approving opens ${product?.description ?? 'this product'} in stock, because this product is not stocked yet and a delivery is the first proof it is on hand.`;
  const conversion = match.unmatched
    ? ''
    : inStock !== null && unit !== 'each'
      ? `${line.quantity || '0'} ${UNIT_WORD[unit]}${line.quantity.trim() === '1' ? '' : 's'} = ${inStock} units in stock.`
      : unit !== 'each' && line.quantity.trim().length > 0
        ? 'The catalog does not state the pack size, so say how many units this line adds.'
        : '';

  const needsLook = !match.unmatched && !match.stockId && !match.catalogId;
  const saidWhatItIs = line.description.trim().length > 0 || (match.noneDescription ?? '').trim().length > 0;

  return (
    <div className="mt-2.5 rounded-xl border px-2.5 py-2.5" style={tone}>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: '#8aa4b5' }}>
          Catalog product
        </span>
        {needsLook && <span className="text-[10px] font-bold" style={{ color: FLAG }}>Needs a choice</span>}
      </div>

      {product && !match.unmatched ? (
        <div className="mt-1.5 rounded-lg border px-2.5 py-2" style={{ borderColor: '#bfe6d6', background: '#ffffff' }}>
          <p className="min-w-0 break-words text-[12.5px] font-bold leading-snug" style={{ color: INK }}>{product.description}</p>
          <p className="mt-0.5 break-words text-[10.5px]" style={{ color: SUB }}>
            <span className="font-mono tabular-nums">{product.sku || 'no SKU'}</span>
            {product.brand ? ` · ${product.brand}` : ''}
            {packLabel(product.pack, product.size) ? ` · ${packLabel(product.pack, product.size)}` : ''}
          </p>
          {onHand && (
            <p className="mt-0.5 text-[10.5px] tabular-nums" style={{ color: SUB }}>
              On hand now: {onHand.quantity} {onHand.uom || 'units'}
            </p>
          )}
        </div>
      ) : (
        <p className="mt-1 text-[11px]" style={{ color: SUB }}>
          {match.unmatched ? 'No catalog product on this line.' : 'No catalog product matched yet.'}
        </p>
      )}

      {!disabled && (
        <>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {suggested.map((entry) => (
              <button
                key={entry.product.rowId}
                type="button"
                onClick={() =>
                  onChange({
                    catalogId: entry.product.rowId,
                    stockId: stockForCatalog(entry.product.rowId, stock)?.rowId ?? '',
                    unmatched: false,
                  })
                }
                className="min-h-9 max-w-full rounded-lg border px-2 text-left text-[10.5px] font-semibold"
                style={{
                  borderColor: entry.exactSku ? '#0b8a5f' : HAIRLINE,
                  background: entry.exactSku ? '#f2fbf7' : '#ffffff',
                  color: entry.exactSku ? '#0b6e4f' : INK,
                }}
              >
                <span className="font-mono tabular-nums">{entry.product.sku || '—'}</span>
                {' '}
                <span className="line-clamp-1 inline align-bottom" style={{ maxWidth: '18rem' }}>
                  {entry.product.description}
                </span>
                {entry.exactSku && <span className="ml-1 font-bold">SKU match</span>}
              </button>
            ))}
          </div>

          <label className="mt-2 block">
            <span className="sr-only">Find a catalog product</span>
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search catalog by SKU or item"
              autoComplete="off"
              className="min-h-11 w-full rounded-lg border px-2.5 text-[13px] outline-none focus-visible:ring-2"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            />
          </label>
          {found.length > 0 && (
            <ul className="mt-1.5 overflow-hidden rounded-lg border" style={{ borderColor: HAIRLINE }}>
              {found.map((row) => (
                <li key={row.rowId} className="border-b last:border-b-0" style={{ borderColor: HAIRLINE }}>
                  <button
                    type="button"
                    onClick={() => {
                      onChange({
                        catalogId: row.rowId,
                        stockId: stockForCatalog(row.rowId, stock)?.rowId ?? '',
                        unmatched: false,
                      });
                      setQuery('');
                    }}
                    className="flex min-h-11 w-full items-center gap-2 px-2.5 text-left"
                    style={{ background: '#ffffff' }}
                  >
                    <span className="shrink-0 font-mono text-[10.5px] tabular-nums" style={{ color: '#0b6e86' }}>{row.sku || '—'}</span>
                    <span className="min-w-0 flex-1 truncate text-[11.5px]" style={{ color: INK }}>{row.description}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}

      <p className="mt-1.5 text-[10px] leading-relaxed" style={{ color: needsLook || match.unmatched ? FLAG : '#0b6e4f' }}>
        {statusText}
      </p>
      {conversion && (
        <p className="mt-0.5 text-[10px] font-semibold tabular-nums" style={{ color: needsLook ? FLAG : SUB }}>
          {conversion}
        </p>
      )}

      {!disabled && unit !== 'each' && line.quantity.trim().length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          <span className="text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: '#8aa4b5' }}>Counted in</span>
          {(['case', 'pack', 'each'] as const).map((option) => {
            const blocked = option === 'case' ? info.perCase === null : option === 'pack' ? info.perPack === null : false;
            const on = unit === option;
            return (
              <button
                key={option}
                type="button"
                disabled={blocked}
                aria-pressed={on}
                onClick={() => onChange({ unit: option })}
                className="min-h-9 rounded-full border px-2.5 text-[10.5px] font-bold disabled:opacity-35"
                style={on
                  ? { borderColor: '#0b8a5f', background: '#f2fbf7', color: '#0b6e4f' }
                  : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
              >
                {UNIT_WORD[option]}s
              </button>
            );
          })}
        </div>
      )}

      <div className="mt-2 grid grid-cols-2 gap-2">
        <button
          type="button"
          disabled={disabled}
          onClick={() => onChange({ flagged: !match.flagged })}
          className="min-h-11 rounded-lg border text-[11.5px] font-bold disabled:opacity-45"
          style={match.flagged
            ? { borderColor: '#e2c58f', background: FLAG_BG, color: FLAG }
            : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
        >
          {match.flagged ? 'Flagged ✓' : 'Flag for review'}
        </button>
        <button
          type="button"
          disabled={disabled || match.unmatched || (!match.stockId && !match.catalogId)}
          onClick={() => onChange({ stockId: '', catalogId: '', unit: undefined, unmatched: false, flagged: false })}
          className="min-h-11 rounded-lg border text-[11.5px] font-bold disabled:opacity-40"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
        >
          Clear match
        </button>
      </div>
      {!disabled && (
        <button
          type="button"
          disabled={match.unmatched}
          onClick={() => onChange({ unmatched: true, stockId: '', catalogId: '' })}
          className="mt-2 min-h-9 w-full rounded-lg border text-[10.5px] font-semibold disabled:opacity-40"
          style={{ borderColor: '#ecd9b0', background: '#ffffff', color: FLAG }}
        >
          No stock record: receive without adding stock
        </button>
      )}
      {!disabled && match.unmatched && (
        <input
          value={match.noneDescription ?? ''}
          onChange={(event) => onChange({ noneDescription: event.target.value })}
          aria-label="What this line is, for adding it as a product later"
          placeholder="What is this item? (needed when it has no stock record)"
          autoComplete="off"
          spellCheck={false}
          className="mt-2 min-h-11 w-full rounded-lg border px-2.5 text-[12.5px] outline-none focus:ring-2"
          style={{ borderColor: saidWhatItIs ? HAIRLINE : '#e2c58f', background: '#ffffff', color: INK }}
        />
      )}
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  placeholder,
  flagged = false,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  flagged?: boolean;
}) {
  return (
    <label className="block min-w-0">
      <span className="mb-1 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.1em]" style={{ color: '#8aa4b5' }}>
        {label}
        {flagged && (
          <span className="rounded px-1 py-0.5 text-[9px] font-bold normal-case" style={{ background: FLAG_BG, color: FLAG }}>
            check
          </span>
        )}
      </span>
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        autoComplete="off"
        spellCheck={false}
        className="min-h-11 w-full rounded-xl border px-3 text-[14px] outline-none focus:ring-2"
        style={{ borderColor: flagged ? '#e2c58f' : HAIRLINE, background: '#ffffff', color: INK }}
      />
    </label>
  );
}

export default InvoiceExtractionReview;
