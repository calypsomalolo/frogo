import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { InvoiceScanner } from '@/components/InvoiceScanner';
import { createScannedPdfFile, type ScanPage } from '@/lib/documentScanPdf';
import { buildScanPage, fullFrameQuad, type Quad } from '@/lib/invoiceScan';

const bytesLabel = (value: number) => value < 1048576 ? `${Math.max(1, Math.round(value / 1024))} KB` : `${(value / 1048576).toFixed(1)} MB`;
const newId = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(16).slice(2));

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

export type ScannerAdapterState = {
  pageCount: number;
  processing: boolean;
  generatedFile: File | null;
};

/**
 * Compliance Library scanner. It uses the same camera component as Inventory
 * Goods Receiving: live edge detection, automatic crop and enhancement at
 * capture. Pages are reviewed locally, then handed to the existing Compliance
 * PDF upload sheet as one unchanged PDF File.
 */
export function DocumentScannerSheet({ onUsePdf, onCancel, onStateChange }: {
  onUsePdf: (file: File) => void | Promise<void>;
  onCancel: () => void;
  onStateChange?: (state: ScannerAdapterState) => void;
}) {
  const [pages, setPages] = useState<ScanPage[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [retakeId, setRetakeId] = useState<string | null>(null);
  const [fileName, setFileName] = useState('frogo-compliance-scan.pdf');
  const [prepared, setPrepared] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [error, setError] = useState('');
  const insertAfterRef = useRef<string | null>(null);
  const selected = useMemo(() => pages.find((page) => page.id === selectedId) ?? pages[0] ?? null, [pages, selectedId]);
  const selectedUrl = useObjectUrl(selected?.blob ?? null);

  const clearPages = useCallback(() => { setPages([]); setSelectedId(null); setPrepared(null); }, []);
  const busy = working || processing;

  useEffect(() => {
    onStateChange?.({ pageCount: pages.length, processing: busy, generatedFile: prepared });
  }, [onStateChange, pages.length, prepared, busy]);

  const openCamera = (target: string | null = null) => {
    setError('');
    setRetakeId(target);
    insertAfterRef.current = target ?? selectedId;
    setCameraOpen(true);
  };

  /** The camera hands back one frame plus the quad it detected; the page is cropped and enhanced right away. */
  const handleScanned = async (frame: Blob, quad: Quad | null) => {
    setProcessing(true);
    setError('');
    try {
      const id = retakeId ?? newId();
      const scan = await buildScanPage(id, frame, quad ?? fullFrameQuad());
      setPages((current) => {
        if (retakeId) return current.map((page) => (page.id === retakeId ? scan : page));
        const at = current.findIndex((page) => page.id === insertAfterRef.current);
        if (at < 0 || at === current.length - 1) return [...current, scan];
        const next = [...current];
        next.splice(at + 1, 0, scan);
        return next;
      });
      setSelectedId(id);
      setPrepared(null);
      setCameraOpen(false);
      setRetakeId(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This page could not be processed. Try again.');
    } finally {
      setProcessing(false);
    }
  };

  /**
   * A tone change re-renders the page from the un-cropped camera frame, the same
   * way Inventory does. The crop was baked in at capture, so the rebuild always
   * starts from the original frame with the full-page quad.
   */
  const rebuildTone = async (patch: Partial<ScanPage>) => {
    if (!selected || processing) return;
    const original = selected.original ?? selected.blob;
    setProcessing(true);
    setError('');
    try {
      const rebuilt = await buildScanPage(selected.id, original, fullFrameQuad(), {
        colorMode: patch.colorMode ?? selected.colorMode,
        contrast: patch.contrast ?? selected.contrast,
        enhance: true,
      });
      setPages((current) => current.map((page) => (
        page.id === selected.id
          ? { ...rebuilt, id: selected.id, rotation: page.rotation, original }
          : page
      )));
      setPrepared(null);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This page could not be updated.');
    } finally {
      setProcessing(false);
    }
  };

  const setRotation = () => {
    if (!selected) return;
    const rotation = ((selected.rotation + 90) % 360) as ScanPage['rotation'];
    setPages((current) => current.map((page) => (page.id === selected.id ? { ...page, rotation } : page)));
    setPrepared(null);
  };

  const remove = (id: string) => {
    const next = pages.filter((page) => page.id !== id);
    setPages(next);
    setSelectedId(next[0]?.id ?? null);
    setPrepared(null);
  };

  const move = (id: string, direction: -1 | 1) => {
    const from = pages.findIndex((page) => page.id === id);
    const to = from + direction;
    if (from < 0 || to < 0 || to >= pages.length) return;
    setPages((current) => { const next = [...current]; const [item] = next.splice(from, 1); next.splice(to, 0, item); return next; });
    setPrepared(null);
  };

  const prepare = async () => {
    if (pages.length === 0 || busy) return;
    setWorking(true);
    setError('');
    try {
      const file = await createScannedPdfFile(pages, fileName);
      setPrepared(file);
      setFileName(file.name);
    } catch (reason) {
      setPrepared(null);
      setError(reason instanceof Error ? reason.message : 'The PDF could not be created. Try again.');
    } finally {
      setWorking(false);
    }
  };

  const usePdf = async () => {
    if (!prepared || prepared.type !== 'application/pdf' || working) return;
    setError('');
    try {
      await onUsePdf(prepared);
      clearPages();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This PDF could not be readied for the Compliance Library. Try again.');
    }
  };

  const cancel = () => { setCameraOpen(false); clearPages(); onCancel(); };

  if (cameraOpen) {
    return <InvoiceScanner
      pageCount={retakeId ? Math.max(0, pages.length - 1) : pages.length}
      onCapture={(frame, quad) => { void handleScanned(frame, quad); }}
      onCancel={() => { setCameraOpen(false); setRetakeId(null); }}
    />;
  }

  return <ScannerSurface
    pages={pages}
    selected={selected}
    selectedUrl={selectedUrl}
    processing={processing}
    fileName={fileName}
    prepared={prepared}
    working={working}
    error={error}
    onCancel={cancel}
    onOpenCamera={openCamera}
    onSelect={setSelectedId}
    onTone={(patch) => void rebuildTone(patch)}
    onRotate={setRotation}
    onRemove={remove}
    onMove={move}
    onFileName={setFileName}
    onPrepare={() => void prepare()}
    onUse={() => void usePdf()}
  />;
}

type SurfaceProps = {
  pages: ScanPage[];
  selected: ScanPage | null;
  selectedUrl: string;
  processing: boolean;
  fileName: string;
  prepared: File | null;
  working: boolean;
  error: string;
  onCancel: () => void;
  onOpenCamera: (target?: string | null) => void;
  onSelect: (id: string) => void;
  onTone: (patch: Partial<ScanPage>) => void;
  onRotate: () => void;
  onRemove: (id: string) => void;
  onMove: (id: string, direction: -1 | 1) => void;
  onFileName: (name: string) => void;
  onPrepare: () => void;
  onUse: () => void;
};

function ScannerSurface(props: SurfaceProps) {
  const { pages, selected, selectedUrl, processing, fileName, prepared, working, error, onCancel, onOpenCamera, onSelect, onTone, onRotate, onRemove, onMove, onFileName, onPrepare, onUse } = props;
  const selectedIndex = selected ? pages.findIndex((page) => page.id === selected.id) : -1;
  const hasPages = pages.length > 0;
  const canUse = prepared?.type === 'application/pdf' && !working && !processing;

  return (
    <div className="fixed inset-0 z-[115] flex items-end bg-[#102A43]/60">
      <section className="max-h-[96vh] w-full overflow-y-auto rounded-t-3xl bg-[#F4FBFF] p-5 pb-8 text-[#102A43] overscroll-contain">
        <header className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black tracking-tight">Scan Document</h2>
            <p className="mt-1 text-xs leading-5 text-[#486581]">Pages stay in memory until you create one PDF for the existing Compliance Library form.</p>
          </div>
          <button type="button" onClick={onCancel} aria-label="Close scanner" className="min-h-11 min-w-11 rounded-xl border border-[#D9EAF2] bg-white">✕</button>
        </header>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onOpenCamera()} disabled={processing} className="min-h-12 rounded-xl bg-[#00A8C6] text-sm font-black text-white disabled:opacity-50">
            {processing ? 'Scanning…' : hasPages ? 'Add page' : 'Scan page'}
          </button>
          <button type="button" onClick={() => selected && onOpenCamera(selected.id)} disabled={!selected || processing} className="min-h-12 rounded-xl border border-[#00A8C6]/60 bg-white text-sm font-black text-[#0B6E86] disabled:opacity-40">
            Retake page
          </button>
        </div>

        {!hasPages && <p className="mt-5 rounded-2xl border border-dashed border-[#B8D4E0] p-6 text-center text-sm text-[#486581]">Start with one clear page. The scanner finds the page outline, crops and straightens it, and keeps every page until you create the final PDF.</p>}

        {selected && (
          <div className="mt-4 rounded-2xl border border-[#D9EAF2] bg-white p-3">
            <div className="flex items-center justify-between gap-3">
              <p className="text-sm font-black">Page {selectedIndex + 1} of {pages.length}</p>
              {processing ? <span role="status" className="text-[10px] font-black text-[#0B6E86]">Cropping…</span> : <span className="text-[10px] font-bold text-emerald-700">Cropped and straightened</span>}
            </div>
            <img src={selectedUrl} alt={`Scanned page ${selectedIndex + 1}`} className="mt-3 max-h-[38vh] w-full rounded-xl bg-slate-100 object-contain" />
            <p className="mt-3 text-[11px] leading-4 text-[#486581]">The page outline was found and straightened automatically. If this page came out wrong, use Retake page above.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <label className="rounded-xl border border-[#D9EAF2] p-2 text-xs font-bold text-[#334E68]">
                Color
                <select value={selected.colorMode} onChange={(event) => onTone({ colorMode: event.target.value as ScanPage['colorMode'] })} className="mt-1 min-h-9 w-full rounded-lg border border-[#D9EAF2] bg-white px-2 text-[#102A43]">
                  <option value="color">Color</option>
                  <option value="grayscale">Grayscale</option>
                </select>
              </label>
              <label className="rounded-xl border border-[#D9EAF2] p-2 text-xs font-bold text-[#334E68]">
                Contrast
                <input type="range" min="75" max="170" value={selected.contrast} onChange={(event) => onTone({ contrast: Number(event.target.value) })} className="mt-2 w-full accent-[#00A8C6]" />
                <span className="text-[10px] text-[#486581]">{selected.contrast}%</span>
              </label>
            </div>
            <div className="mt-3 grid grid-cols-4 gap-2">
              <button type="button" onClick={onRotate} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white text-xs font-black text-[#0B6E86]">Rotate</button>
              <button type="button" onClick={() => onMove(selected.id, -1)} disabled={selectedIndex <= 0} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white text-xs font-black text-[#0B6E86] disabled:opacity-30">← Move</button>
              <button type="button" onClick={() => onMove(selected.id, 1)} disabled={selectedIndex < 0 || selectedIndex >= pages.length - 1} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white text-xs font-black text-[#0B6E86] disabled:opacity-30">Move →</button>
              <button type="button" onClick={() => onRemove(selected.id)} className="min-h-11 rounded-xl border border-red-200 bg-white text-xs font-black text-red-600">Delete</button>
            </div>
          </div>
        )}

        {hasPages && (
          <>
            <div className="mt-4">
              <p className="mb-2 text-xs font-black uppercase tracking-wide text-[#334E68]">Pages in order</p>
              <div className="flex gap-2 overflow-x-auto pb-1">
                {pages.map((page, index) => (
                  <button type="button" key={page.id} onClick={() => onSelect(page.id)} className={`min-h-11 shrink-0 rounded-xl border px-3 text-xs font-black ${selected?.id === page.id ? 'border-[#00A8C6] bg-[#EAF9FC] text-[#0B6E86]' : 'border-[#D9EAF2] bg-white text-[#0B6E86]'}`}>Page {index + 1}</button>
                ))}
              </div>
            </div>
            <div className="mt-4 rounded-2xl border border-[#9EDBE8] bg-[#EAF9FC] p-3">
              <label className="block text-xs font-black text-[#0B6E86]">
                PDF filename
                <input value={fileName} onChange={(event) => onFileName(event.target.value)} onBlur={(event) => onFileName(event.target.value.trim().endsWith('.pdf') ? event.target.value.trim() : `${event.target.value.trim() || 'frogo-compliance-scan'}.pdf`)} className="mt-2 min-h-11 w-full rounded-xl border border-[#9EDBE8] bg-white px-3 text-sm text-[#102A43]" />
              </label>
              {prepared && <p className="mt-3 text-xs font-bold text-[#0B6E86]">Ready: {prepared.name} · {prepared.type} · {bytesLabel(prepared.size)}</p>}
              <button type="button" onClick={onPrepare} disabled={working || processing} className="mt-3 min-h-11 w-full rounded-xl border border-[#00A8C6]/60 bg-white text-sm font-black text-[#0B6E86] disabled:opacity-40">{working ? 'Creating PDF…' : prepared ? 'Recreate PDF' : 'Create PDF'}</button>
              <button type="button" onClick={onUse} disabled={!canUse} className="mt-2 min-h-12 w-full rounded-xl bg-[#00A8C6] text-sm font-black text-white disabled:opacity-40">Use This PDF</button>
            </div>
          </>
        )}

        {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-xs font-bold text-red-700">{error}</p>}
        <p className="mt-4 text-center text-[11px] leading-4 text-[#627D98]">No page photos leave this device. The scanner uploads nothing until you review this PDF and submit the Compliance Library form.</p>
      </section>
    </div>
  );
}
