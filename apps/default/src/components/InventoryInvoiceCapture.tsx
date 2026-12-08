import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InventoryBackButton } from '@/components/InventoryBackButton';
import { InvoiceScanner } from '@/components/InvoiceScanner';
import { InvoiceDeleteDialog } from '@/components/InvoiceDeleteDialog';
import { createScannedPdfFile, type ScanPage } from '@/lib/documentScanPdf';
import { buildScanPage, fullFrameQuad, type Quad } from '@/lib/invoiceScan';
import { UPLOAD_MAX_BYTES } from '@/lib/genesis-data/upload';
import {
  createDocumentKey,
  findInvoiceByKey,
  formatHst,
  saveInvoice,
  uploadInvoicePages,
  type InvoicePage,
  type InvoiceRecord,
  type InvoiceSource,
} from '@/lib/inventoryInvoices';

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';

const bytesLabel = (value: number) =>
  value < 1048576 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / 1048576).toFixed(1)} MB`;

/** A page the person can still retake or delete: the file is local until saved. */
type LocalPage = { kind: 'local'; id: string; blob: Blob; file: File; scan: ScanPage | null; role: 'scan' | 'upload' };

/** A page already uploaded: its media URL is what the row keeps. */
type StoredPage = { kind: 'stored'; page: InvoicePage };

type PageRef = LocalPage | StoredPage;

/** A page's identity in the review list, whether it is still local or already stored. */
const pageKey = (page: PageRef) => (page.kind === 'local' ? page.id : page.page.id);

const ACCEPTED = '.pdf,.jpg,.jpeg,.png,.heic,.heif,application/pdf,image/*';
const IMAGE_EXT = /\.(jpe?g|png|heic|heif|webp|gif|bmp)$/i;

function useObjectUrl(blob: Blob | null) {
  const [url, setUrl] = useState('');
  useEffect(() => {
    if (!blob) { setUrl(''); return undefined; }
    const next = URL.createObjectURL(blob);
    setUrl(next);
    return () => URL.revokeObjectURL(next);
  }, [blob]);
  return url;
}

function useObjectUrls(pages: PageRef[]) {
  const [urls, setUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    const made: Record<string, string> = {};
    pages.forEach((page) => {
      if (page.kind === 'local') made[page.id] = URL.createObjectURL(page.blob);
    });
    setUrls(made);
    return () => Object.values(made).forEach((url) => URL.revokeObjectURL(url));
  }, [pages]);
  return urls;
}

/** Opens a web preview (Content-Disposition: inline) instead of forcing a download. */
function inlineMediaUrl(url: string) {
  return url.includes('?') ? `${url}&preview=1` : `${url}?preview=1`;
}

export function InventoryInvoiceCapture({
  mode,
  capturedBy,
  resume,
  onBack,
  onSaved,
  onDeleted,
  onRead,
}: {
  mode: InvoiceSource;
  capturedBy: string;
  resume?: InvoiceRecord | null;
  onBack: () => void;
  onSaved: () => void;
  onDeleted: (message: string) => void;
  onRead: (record: InvoiceRecord) => void;
}) {
  const resuming = Boolean(resume);
  const [pages, setPages] = useState<PageRef[]>(() =>
    resume
      ? resume.pages.map((page) => ({ kind: 'stored', page }) as StoredPage)
      : [],
  );
  const [selectedId, setSelectedId] = useState<string | null>(
    () => (resume?.pages[0] ? resume.pages[0].id : null),
  );
  const [cameraOpen, setCameraOpen] = useState(false);
  const [retakeId, setRetakeId] = useState<string | null>(null);
  const [vendor, setVendor] = useState(resume?.vendor ?? '');
  const [cameraError, setCameraError] = useState('');
  const [processing, setProcessing] = useState(false);
  const [reprocessing, setReprocessing] = useState(false);

  const [message, setMessage] = useState('');
  const [working, setWorking] = useState<'' | 'draft' | 'saved'>('');
  const [progress, setProgress] = useState('');
  const [confirmingDiscard, setConfirmingDiscard] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [saved, setSaved] = useState(false);
  const streamRef = useRef<MediaStream | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const busyRef = useRef(false);
  const insertAfterRef = useRef<string | null>(null);
  const documentKey = useRef(resume?.documentKey ?? createDocumentKey());
  const rowId = useRef<string | null>(resume?.rowId ?? null);
  const documentId = useRef<string | undefined>(resume?.documentId);
  const capturedAt = useRef(resume?.capturedAt ?? new Date().toISOString());
  const source = useRef<InvoiceSource>(resume?.source ?? mode);
  const urls = useObjectUrls(pages);

  const selected = useMemo(() => {
    if (!selectedId) return pages[0] ?? null;
    return pages.find((page) => pageKey(page) === selectedId) ?? pages[0] ?? null;
  }, [pages, selectedId]);
  const selectedIndex = selected ? pages.findIndex((page) => pageKey(page) === pageKey(selected)) : -1;
  const selectedUrl = selected ? (selected.kind === 'local' ? urls[selected.id] ?? '' : selected.page.url) : '';
  const dirty = pages.length > 0 || vendor.trim().length > 0;
  const pendingScans = pages.filter((page) => page.kind === 'local' && page.role === 'scan').length;
  /**
   * Deleting a saved invoice drops whatever was added or retyped since it opened,
   * so the delete waits until those edits are saved. Also blocks while a save runs.
   */
  const editedSinceOpen =
    vendor.trim() !== (resume?.vendor ?? '').trim() ||
    pages.some((page) => page.kind === 'local') ||
    pages.length !== (resume?.pages.length ?? 0);
  const canDeleteWhileIdle = !working && !processing && !reprocessing && !editedSinceOpen;
  /** A page already in storage can be added to; saving then writes the same row. */

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    setCameraOpen(false);
  }, []);
  useEffect(() => () => stopCamera(), [stopCamera]);

  const leave = () => {
    if (dirty && !saved) setConfirmingDiscard(true);
    else onBack();
  };

  const openCamera = (target: string | null = null) => {
    setCameraError('');
    setRetakeId(target);
    // Insert after the page on screen now; a page added meanwhile must not move the slot.
    insertAfterRef.current = target ? target : selectedId;
    setCameraOpen(true);
  };

  /**
   * The scanner hands back one frame plus the quad it detected. The page is
   * rectified and enhanced right away, so review shows the finished page.
   */
  const handleScanned = async (frame: Blob, quad: Quad | null) => {
    setProcessing(true);
    setCameraError('');
    try {
      const id = retakeId
        ?? (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));
      const scan = await buildScanPage(id, frame, quad ?? fullFrameQuad());
      const file = new File([scan.blob], `invoice-page-${Date.now()}.jpg`, { type: 'image/jpeg' });
      const local: LocalPage = { kind: 'local', id, blob: scan.blob, file, scan, role: 'scan' };
      // A retake replaces the page in place; a new capture takes the slot after the
      // page on screen, so scanning runs in the order the paper was in.
      setPages((current) => {
        if (retakeId) return current.map((page) => (pageKey(page) === retakeId ? local : page));
        const at = current.findIndex((page) => pageKey(page) === insertAfterRef.current);
        if (at < 0 || at === current.length - 1) return [...current, local];
        const next = [...current];
        next.splice(at + 1, 0, local);
        return next;
      });
      setSelectedId(id);
      setMessage('');
      stopCamera();
      setRetakeId(null);
    } catch (reason) {
      setCameraError(reason instanceof Error ? reason.message : 'This page could not be processed. Try again.');
    } finally {
      setProcessing(false);
    }
  };

  const addFiles = (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const accepted: LocalPage[] = [];
    const rejected: string[] = [];
    Array.from(fileList).forEach((file) => {
      const looksImage = file.type.startsWith('image/') || IMAGE_EXT.test(file.name);
      const looksPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
      if (!looksImage && !looksPdf) {
        rejected.push(file.name);
        return;
      }
      accepted.push({
        kind: 'local',
        id: typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`,
        blob: file,
        file,
        scan: null,
        role: 'upload',
      });
    });
    if (accepted.length > 0) {
      setPages((current) => [...current, ...accepted]);
      setSelectedId(accepted[0].id);
      setMessage('');
    }
    if (rejected.length > 0) {
      setMessage(`Only PDF, JPG, PNG and HEIC files can be added. Skipped: ${rejected.join(', ')}.`);
    }
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  /**
   * Rebuilds a scanned page from the un-cropped frame. The crop runs once at
   * capture, so a corner nudge or a tone change re-crops from the original
   * instead of editing values the page no longer uses.
   */
  const rebuildScan = async (page: LocalPage, patch: Partial<ScanPage>) => {
    if (!page.scan) return;
    const merged = { ...page.scan, ...patch };
    const original = page.scan.original ?? page.blob;
    setReprocessing(true);
    try {
      const rebuilt = await buildScanPage(page.id, original, merged.corners, {
        colorMode: merged.colorMode,
        contrast: merged.contrast,
        enhance: true,
      });
      const file = new File([rebuilt.blob], page.file.name || `invoice-page-${Date.now()}.jpg`, { type: 'image/jpeg' });
      setPages((current) => current.map((item) => (
        pageKey(item) === page.id
          ? ({ ...page, blob: rebuilt.blob, file, scan: { ...rebuilt, rotation: 0, original } } as LocalPage)
          : item
      )));
    } catch (reason) {
      setMessage(reason instanceof Error ? reason.message : 'This page could not be recropped.');
    } finally {
      setReprocessing(false);
    }
  };

  const updateScan = (patch: Partial<ScanPage>) => {
    if (!selected || selected.kind !== 'local' || !selected.scan || reprocessing) return;
    void rebuildScan(selected, patch);
  };

  const setCorner = (index: number, axis: 'x' | 'y', value: number) => {
    if (!selected || selected.kind !== 'local' || !selected.scan) return;
    const corners = selected.scan.corners.map((corner, itemIndex) =>
      itemIndex === index ? { ...corner, [axis]: value / 100 } : corner,
    ) as ScanPage['corners'];
    updateScan({ corners });
  };

  const removePage = (id: string) => {
    const next = pages.filter((page) => pageKey(page) !== id);
    setPages(next);
    setSelectedId(next[0] ? pageKey(next[0]) : null);
    setMessage('');
  };

  const movePage = (id: string, direction: -1 | 1) => {
    const from = pages.findIndex((page) => pageKey(page) === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= pages.length) return;
    setPages((current) => {
      const next = [...current];
      const [item] = next.splice(from, 1);
      next.splice(to, 0, item);
      return next;
    });
  };

  /**
   * Turns the unsaved pages into uploads. One upload per page keeps every page its own
   * file in storage, so a retake can replace a single page later. A PDF the person
   * picked stays one PDF. When the pages together are too large for one request they
   * are sent one at a time, which the storage layer already does.
   */
  const prepareUpload = async (): Promise<{ id: string; file: File; role: 'scan' | 'upload' }[]> => {
    const local = pages.filter((page): page is LocalPage => page.kind === 'local');
    if (local.length === 0) return [];
    local.forEach((page) => {
      if (page.file.size > UPLOAD_MAX_BYTES) {
        throw new Error(
          `${page.file.name || 'This page'} is ${bytesLabel(page.file.size)}, and one file can be at most ${bytesLabel(UPLOAD_MAX_BYTES)}. Retake it as a photo, or choose a smaller file.`,
        );
      }
    });
    if (local.length === 1) {
      const only = local[0];
      return [{ id: only.id, file: only.file, role: only.role }];
    }
    const allFiles = local.every((page) => page.role === 'upload');
    const allScans = local.every((page) => page.role === 'scan' && page.scan !== null);
    if (allFiles) {
      return local.map((page) => ({ id: page.id, file: page.file, role: 'upload' as const }));
    }
    if (allScans) {
      const scans = local.map((page) => page.scan as ScanPage);
      const total = local.reduce((sum, page) => sum + page.file.size, 0);
      if (total <= 6_000_000) {
        const pdf = await createScannedPdfFile(scans, `invoice-${Date.now()}.pdf`);
        if (pdf.size <= UPLOAD_MAX_BYTES) return [{ id: `pdf-${Date.now()}`, file: pdf, role: 'scan' }];
      }
      return local.map((page) => ({ id: page.id, file: page.file, role: 'scan' as const }));
    }
    throw new Error(
      'This invoice mixes camera pages with uploaded files. Save it in two steps, or remove the camera pages before uploading.',
    );
  };

  const persist = async (status: 'Draft' | 'Saved') => {
    if (busyRef.current) return;
    if (pages.length === 0) {
      setMessage('Add at least one page before saving.');
      return;
    }
    busyRef.current = true;
    setWorking(status === 'Draft' ? 'draft' : 'saved');
    setMessage('');
    setProgress('');
    let pending: { id: string; file: File; role: 'scan' | 'upload' }[] = [];
    const storedPages: InvoicePage[] = pages
      .filter((page): page is StoredPage => page.kind === 'stored')
      .map((page) => page.page);
    try {
      pending = await prepareUpload();
      for (let index = 0; index < pending.length; index += 1) {
        const item = pending[index];
        setProgress(
          pending.length === 1
            ? 'Saving the document…'
            : `Saving page ${index + 1} of ${pending.length}…`,
        );
        const [uploaded] = await uploadInvoicePages([item]);
        storedPages.push(uploaded);
        // Move the page to storage as soon as it lands, so a later failure cannot
        // upload it a second time.
        setPages((current) => current.map((page) => (
          page.kind === 'local' && page.id === item.id
            ? ({ kind: 'stored', page: uploaded } as StoredPage)
            : page
        )));
      }
      setProgress('Writing the invoice record…');
      const result = await saveInvoice({
        documentKey: documentKey.current,
        documentId: documentId.current,
        vendor,
        capturedBy,
        source: source.current,
        status,
        pages: storedPages,
        capturedAt: capturedAt.current,
        existingRowId: rowId.current ?? undefined,
      });
      rowId.current = result.rowId;
      documentId.current = result.documentId;
      setSaved(true);
      setProgress('');
      onSaved();
    } catch (reason) {
      // A create whose response never came back still left a row behind. Find it by
      // the document key and update that row, so a retry cannot file the invoice twice.
      let recovered = false;
      if (!rowId.current) {
        try {
          const existing = await findInvoiceByKey(documentKey.current);
          if (existing) {
            rowId.current = existing.rowId;
            documentId.current = existing.documentId;
            const stored = pages
              .filter((page): page is StoredPage => page.kind === 'stored')
              .map((page) => page.page);
            await saveInvoice({
              documentKey: documentKey.current,
              documentId: documentId.current,
              vendor,
              capturedBy,
              source: source.current,
              status,
              pages: stored.length > 0 ? stored : storedPages,
              capturedAt: capturedAt.current,
              existingRowId: existing.rowId,
            });
            recovered = true;
            setSaved(true);
            setProgress('');
            onSaved();
          }
        } catch {
          recovered = false;
        }
      }
      if (!recovered) {
        setMessage(reason instanceof Error ? reason.message : 'The invoice could not be saved. Try again.');
        setProgress('');
      }
    } finally {
      busyRef.current = false;
      setWorking('');
    }
  };

  if (cameraOpen) {
    return (
      <InvoiceScanner
        pageCount={pages.length}
        onCapture={(frame, quad) => void handleScanned(frame, quad)}
        onCancel={() => {
          stopCamera();
          setRetakeId(null);
        }}
      />
    );
  }

  const statusLabel = resume?.status === 'Draft' ? 'Resume draft' : resuming ? 'Saved invoice' : mode === 'scan' ? 'Scan invoice' : 'Upload invoice';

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
          <InventoryBackButton onBack={leave} />
          <div className="min-w-0 flex-1">
            <p className="text-[9px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>Goods receiving</p>
            <h1 className="truncate text-[19px] font-bold leading-tight" style={{ color: INK }}>{statusLabel}</h1>
          </div>
          <span
            className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide"
            style={{ background: 'rgba(0,168,198,0.12)', color: '#0b6e86' }}
          >
            {pages.length} {pages.length === 1 ? 'page' : 'pages'}
          </span>
        </div>
      </header>

      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4"
        style={{ paddingBottom: 'max(calc(env(safe-area-inset-bottom, 20px) + 132px), 152px)' }}
      >
        <div className="space-y-3">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void openCamera()}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98]"
              style={{ background: A }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
                <circle cx="12" cy="13" r="4" />
              </svg>
              {pages.length > 0 ? 'Scan another page' : 'Scan page'}
            </button>
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-12 items-center justify-center gap-2 rounded-xl border text-[14px] font-bold transition-transform active:scale-[0.98]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
                <polyline points="17 8 12 3 7 8" />
                <line x1="12" y1="3" x2="12" y2="15" />
              </svg>
              Upload pages
            </button>
          </div>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPTED}
            multiple
            className="hidden"
            onChange={(event) => addFiles(event.target.files)}
          />


          {cameraError && (
            <p role="alert" className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold leading-relaxed" style={{ borderColor: '#f3c3c3', background: '#fdf1f1', color: '#9b2c2c' }}>
              {cameraError}
            </p>
          )}
          {message && (
            <p role="alert" className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold leading-relaxed" style={{ borderColor: '#f3c3c3', background: '#fdf1f1', color: '#9b2c2c' }}>
              {message}
            </p>
          )}
          {(processing || reprocessing) && (
            <p className="rounded-xl border px-3 py-2.5 text-[11px] font-semibold" style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}>
              {processing ? 'Cropping and brightening the page…' : 'Recropping this page…'}
            </p>
          )}
          {pendingScans > 0 && !processing && !reprocessing && (
            <p className="text-[11px] leading-relaxed" style={{ color: SUB }}>
              {pendingScans} scanned {pendingScans === 1 ? 'page will' : 'pages will'} be saved together as one PDF.
            </p>
          )}

          {pages.length === 0 ? (
            <div className="rounded-[18px] border border-dashed px-5 py-10 text-center" style={{ borderColor: '#b8d4e0', background: 'rgba(255,255,255,0.6)' }}>
              <p className="text-[14px] font-bold" style={{ color: INK }}>No pages yet</p>
              <p className="mx-auto mt-1.5 max-w-[30ch] text-[12px] leading-relaxed" style={{ color: SUB }}>
                Scan each page of the invoice: edges are found and the page is straightened and brightened for you. You can also add a PDF or photo from this device. Pages stay on this device until you save.
              </p>
            </div>
          ) : (
            <>
              <div className="rounded-[18px] border p-3" style={{ borderColor: HAIRLINE, background: 'linear-gradient(180deg,#ffffff 0%,#fdfaf3 100%)' }}>
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[12px] font-bold" style={{ color: INK }}>
                    Page {selectedIndex + 1} of {pages.length}
                  </p>
                  <span className="text-[10px] font-bold uppercase tracking-wide" style={{ color: selected?.kind === 'local' ? '#0b6e86' : SUB }}>
                    {selected?.kind === 'local' ? 'Not saved yet' : 'Stored'}
                  </span>
                </div>
                {selected?.kind === 'local' && selected.file.type === 'application/pdf' && (
                  <p className="mt-2 rounded-lg bg-[#eaf9fc] px-2.5 py-2 text-[11px] leading-relaxed text-[#0b6e86]">
                    {selected.file.name} · {bytesLabel(selected.file.size)}. PDF pages are shown by your browser&apos;s PDF viewer once opened.
                  </p>
                )}
                {selected && selectedUrl && selected.kind === 'local' && selected.file.type !== 'application/pdf' && (
                  <img src={selectedUrl} alt={`Invoice page ${selectedIndex + 1}`} className="mt-3 max-h-[46vh] w-full rounded-xl bg-slate-100 object-contain" />
                )}
                {selected?.kind === 'stored' && (
                  selected.page.mimetype === 'application/pdf' ? (
                    <a
                      href={inlineMediaUrl(selected.page.url)}
                      target="_blank"
                      rel="noreferrer"
                      className="mt-3 flex min-h-11 items-center justify-center rounded-xl border text-[13px] font-bold"
                      style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                    >
                      Open stored PDF
                    </a>
                  ) : (
                    <img src={selected.page.url} alt={`Stored invoice page ${selectedIndex + 1}`} className="mt-3 max-h-[46vh] w-full rounded-xl bg-slate-100 object-contain" />
                  )
                )}

                <div className="mt-3 grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void openCamera(selected ? pageKey(selected) : null)}
                    disabled={!selected}
                    className="min-h-11 rounded-xl border text-[12px] font-bold disabled:opacity-40"
                    style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                  >
                    Retake
                  </button>
                  <button
                    type="button"
                    onClick={() => selected && movePage(pageKey(selected), -1)}
                    disabled={selectedIndex <= 0}
                    className="min-h-11 rounded-xl border text-[12px] font-bold disabled:opacity-30"
                    style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                  >
                    Move up
                  </button>
                  <button
                    type="button"
                    onClick={() => selected && removePage(pageKey(selected))}
                    className="min-h-11 rounded-xl border text-[12px] font-bold"
                    style={{ borderColor: '#f3c3c3', background: '#ffffff', color: '#b42318' }}
                  >
                    Delete
                  </button>
                </div>

                {selected?.kind === 'local' && selected.scan && selected.scan.rotation !== undefined && (
                  <div className="mt-3 rounded-xl border p-3" style={{ borderColor: HAIRLINE, background: '#fbfdff' }}>
                    <p className="text-[11px] font-bold" style={{ color: INK }}>Trim and tone</p>
                    <p className="mt-1 text-[11px] leading-relaxed" style={{ color: SUB }}>
                      {reprocessing
                        ? 'Recropping this page…'
                        : 'This page was cropped and straightened when you captured it. Move a corner to pull in more or less of the paper, and the page is recropped.'}
                    </p>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      {selected.scan.corners.map((corner, index) => (
                        <label key={index} className="rounded-lg border p-2 text-[10px] font-bold" style={{ borderColor: HAIRLINE, color: SUB }}>
                          Corner {index + 1}
                          <div className="mt-1 flex gap-1">
                            <input type="range" min="2" max="98" value={Math.round(corner.x * 100)} onChange={(event) => setCorner(index, 'x', Number(event.target.value))} className="w-full" aria-label={`Corner ${index + 1} horizontal`} />
                            <input type="range" min="2" max="98" value={Math.round(corner.y * 100)} onChange={(event) => setCorner(index, 'y', Number(event.target.value))} className="w-full" aria-label={`Corner ${index + 1} vertical`} />
                          </div>
                        </label>
                      ))}
                    </div>
                    <div className="mt-2 grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => updateScan({ rotation: ((selected.scan!.rotation + 90) % 360) as ScanPage['rotation'] })}
                        className="min-h-11 rounded-xl border text-[12px] font-bold"
                        style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
                      >
                        Rotate
                      </button>
                      <label className="flex min-h-11 items-center justify-between rounded-xl border px-2.5 text-[12px] font-bold" style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}>
                        Grayscale
                        <input
                          type="checkbox"
                          checked={selected.scan.colorMode === 'grayscale'}
                          onChange={(event) => updateScan({ colorMode: event.target.checked ? 'grayscale' : 'color' })}
                          className="h-5 w-5"
                        />
                      </label>
                    </div>
                  </div>
                )}
              </div>

              <div>
                <p className="mb-1.5 text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>Pages in order</p>
                <div className="flex gap-2 overflow-x-auto overscroll-contain pb-1">
                  {pages.map((page, index) => {
                    const thumb = page.kind === 'local' ? urls[page.id] : page.page.url;
                    const isPdf = (page.kind === 'local' ? page.file.type === 'application/pdf' : page.page.mimetype === 'application/pdf');
                    return (
                      <button
                        key={pageKey(page)}
                        type="button"
                        onClick={() => setSelectedId(pageKey(page))}
                        aria-label={`Show page ${index + 1}`}
                        className="relative h-20 w-16 shrink-0 overflow-hidden rounded-lg border-2"
                        style={{ borderColor: selected && pageKey(selected) === pageKey(page) ? A : HAIRLINE, background: '#ffffff' }}
                      >
                        {isPdf || !thumb ? (
                          <span className="flex h-full w-full items-center justify-center text-[10px] font-bold" style={{ color: SUB }}>PDF</span>
                        ) : (
                          <img src={thumb} alt="" className="h-full w-full object-cover" />
                        )}
                        <span className="absolute bottom-0 right-0 bg-white/90 px-1 text-[9px] font-bold" style={{ color: INK }}>{index + 1}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </>
          )}

          <label className="block">
            <span className="mb-1.5 block text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: '#8aa4b5' }}>Vendor (optional)</span>
            <input
              value={vendor}
              onChange={(event) => setVendor(event.target.value)}
              placeholder="Who is this invoice from?"
              autoComplete="off"
              className="min-h-12 w-full rounded-xl border px-3.5 text-[15px] outline-none focus:ring-2"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            />
          </label>

          <div className="rounded-xl border px-3.5 py-3" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
            <dl className="space-y-1 text-[11px]" style={{ color: SUB }}>
              <div className="flex justify-between gap-3"><dt>Captured</dt><dd className="font-semibold" style={{ color: INK }}>{formatHst(capturedAt.current)}</dd></div>
              <div className="flex justify-between gap-3"><dt>Employee</dt><dd className="min-w-0 truncate font-semibold" style={{ color: INK }}>{capturedBy}</dd></div>
              <div className="flex justify-between gap-3"><dt>Status</dt><dd className="font-semibold" style={{ color: INK }}>{resume?.status ?? 'Not saved'}</dd></div>
            </dl>
          </div>
        </div>
      </div>

      <div
        className="shrink-0 border-t px-4 pt-3"
        style={{
          borderColor: HAIRLINE,
          background: 'rgba(255,255,255,0.96)',
          paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)',
          boxShadow: '0 -6px 20px rgba(15,47,79,0.08)',
        }}
      >
        {progress && <p className="mb-2 text-center text-[11px] font-semibold" style={{ color: '#0b6e86' }}>{progress}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => void persist('Draft')}
            disabled={Boolean(working) || pages.length === 0}
            className="min-h-12 rounded-xl border text-[14px] font-bold transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
          >
            {working === 'draft' ? 'Saving draft…' : 'Save Draft'}
          </button>
          <button
            type="button"
            onClick={() => void persist('Saved')}
            disabled={Boolean(working) || pages.length === 0}
            className="min-h-12 rounded-xl text-[14px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{ background: A }}
          >
            {working === 'saved' ? 'Saving…' : 'Save Invoice'}
          </button>
        </div>
        {resuming && resume && (
          <button
            type="button"
            onClick={() => {
              if (editedSinceOpen) {
                setMessage('Save your changes first, then read this invoice so the reader sees the latest pages.');
                return;
              }
              const pagesNow = pages
                .filter((page): page is StoredPage => page.kind === 'stored')
                .map((page) => page.page);
              onRead({ ...resume, vendor: vendor.trim() || resume.vendor, pages: pagesNow });
            }}
            disabled={Boolean(working) || processing || reprocessing || pages.length === 0}
            className="mt-2 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-45"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: '#0b6e86' }}
          >
            Read invoice
          </button>
        )}
        {resuming && (
          <button
            type="button"
            onClick={() => setConfirmingDelete(true)}
            disabled={Boolean(working) || !canDeleteWhileIdle}
            className="mt-2 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-45"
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
        )}
        {resuming && !canDeleteWhileIdle && (
          <p className="mt-1.5 text-center text-[11px] leading-relaxed" style={{ color: SUB }}>
            Save your changes before deleting this invoice.
          </p>
        )}
      </div>

      {confirmingDelete && rowId.current && (
        <InvoiceDeleteDialog
          rowId={rowId.current}
          label={vendor.trim() || resume?.vendor || 'this invoice'}
          onCancel={() => setConfirmingDelete(false)}
          onDeleted={() => {
            setConfirmingDelete(false);
            onDeleted('Invoice deleted.');
          }}
          onFailed={(text) => setMessage(text)}
        />
      )}

      {confirmingDiscard && (
        <div className="fixed inset-0 z-[9935] flex items-end bg-[#0f2233]/60 p-0 sm:items-center sm:justify-center sm:p-6">
          <div className="w-full rounded-t-3xl bg-white p-5 sm:max-w-sm sm:rounded-3xl" style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 20px), 20px)' }}>
            <p className="text-[16px] font-bold" style={{ color: INK }}>Discard this invoice?</p>
            <p className="mt-1.5 text-[12px] leading-relaxed" style={{ color: SUB }}>
              These pages have not been saved. Leaving now loses them.
            </p>
            <div className="mt-4 grid gap-2">
              <button
                type="button"
                onClick={() => setConfirmingDiscard(false)}
                className="min-h-12 rounded-xl text-[14px] font-bold text-white"
                style={{ background: A }}
              >
                Keep editing
              </button>
              <button
                type="button"
                onClick={() => { setConfirmingDiscard(false); onBack(); }}
                className="min-h-12 rounded-xl border text-[14px] font-bold"
                style={{ borderColor: '#f3c3c3', background: '#ffffff', color: '#b42318' }}
              >
                Discard and leave
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default InventoryInvoiceCapture;
