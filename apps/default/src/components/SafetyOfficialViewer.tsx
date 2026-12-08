import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { OFFICIAL_LOCK_MESSAGE } from '@/lib/complianceFinalization';
import { htmlToPdfBase64 } from '@/lib/pdfGenerator';

/**
 * Read-only viewer for a finalized (Completed & Locked) compliance document.
 * The document is rendered as its official standalone HTML snapshot inside an
 * isolated iframe; there are no editing controls and no path back to editing.
 * Actions are print, download PDF, share, and viewing addenda.
 */
export function SafetyOfficialViewer({
  title,
  documentId,
  html,
  pdfBase64,
  pdfMediaUrl,
  fileNameBase,
  addenda,
  results,
  onBack,
  onExit,
}: {
  title: string;
  documentId: string;
  html: string;
  /** Base64 PDF snapshot, present after a fresh finalization (in-memory only). */
  pdfBase64?: string;
  /** Permanent Media archive URL recorded at finalization; preferred for downloads. */
  pdfMediaUrl?: string;
  fileNameBase: string;
  addenda: Array<{ authoredBy: string; note: string; dated: string }>;
  /** Locked Pass / Fail answers, shown above the archived document. Read-only. */
  results?: ReactNode;
  onBack: () => void;
  onExit: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  const [archiveError, setArchiveError] = useState<string | null>(null);
  const printFrame = useRef<HTMLIFrameElement>(null);
  const generatedRef = useRef<string>('');
  const mediaRef = useRef<Map<string, string>>(new Map());

  // The archived PDF is a byte-for-byte snapshot taken at finalization and stored
  // in Media. Prefer its permanent URL; a freshly finalized record also carries
  // the base64 in memory.
  //
  // A record that carries `pdfMediaUrl` was finalized AFTER PDF archival was
  // wired, so its archive is the authoritative document. If that archive is
  // unreachable or unreadable, the record reports an archive failure and never
  // silently regenerates a substitute: a regenerated PDF would not be the exact
  // document that was signed and locked. Regeneration is reserved for legacy
  // records finalized before archival existed (no `pdfMediaUrl`).
  const resolvePdfBytes = useCallback(async (): Promise<string> => {
    if (pdfMediaUrl) {
      const cached = mediaRef.current?.get(pdfMediaUrl);
      if (cached) return cached;
      let res: Response;
      try {
        res = await fetch(pdfMediaUrl);
      } catch {
        throw new Error('The archived official document could not be reached.');
      }
      if (!res.ok) {
        throw new Error(`The archived official document could not be loaded (${res.status}).`);
      }
      const blob = await res.blob();
      const base64 = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve((reader.result as string).split(',')[1] ?? '');
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
      if (!base64 || !base64.startsWith('JVBERi')) {
        throw new Error('The archived official document is not a readable PDF.');
      }
      mediaRef.current?.set(pdfMediaUrl, base64);
      return base64;
    }
    if (pdfBase64) return pdfBase64;
    if (generatedRef.current) return generatedRef.current;
    generatedRef.current = await htmlToPdfBase64(html);
    return generatedRef.current;
  }, [pdfMediaUrl, pdfBase64, html]);

  // Verify the permanent archive is readable as soon as a finalized record opens,
  // so a broken archive is visible immediately rather than only when someone
  // clicks Download. Only records that carry a `pdfMediaUrl` are checked; legacy
  // records without one defer to regeneration and show no archive banner.
  useEffect(() => {
    if (!pdfMediaUrl) return;
    let cancelled = false;
    void (async () => {
      try {
        await resolvePdfBytes();
        if (!cancelled) setArchiveError(null);
      } catch (err) {
        if (!cancelled) setArchiveError(err instanceof Error && err.message ? err.message : 'The archived official document could not be read.');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [pdfMediaUrl, resolvePdfBytes]);

  const downloadPdf = useCallback(async () => {
    if (busy) return;
    setBusy(true);
    setNote('');
    try {
      const base64 = await resolvePdfBytes();
      const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = `${fileNameBase}.pdf`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNote(`Saved ${fileNameBase}.pdf to this device.`);
    } catch (err) {
      setNote(err instanceof Error && err.message ? err.message : 'The PDF could not be created.');
    } finally {
      setBusy(false);
    }
  }, [busy, resolvePdfBytes, fileNameBase]);

  const print = useCallback(() => {
    try {
      const win = printFrame.current?.contentWindow;
      if (!win || printFrame.current?.contentDocument?.readyState !== 'complete') {
        setNote('The official document is still loading. Try Print again.');
        return;
      }
      setNote('');
      win.focus();
      win.print();
    } catch (error) {
      setNote(error instanceof Error ? `Could not open Print: ${error.message}` : 'Could not open Print. Download the PDF and print it from your device.');
    }
  }, []);

  const share = useCallback(async () => {
    const nav = navigator as Navigator & { share?: (data?: ShareData) => Promise<void> };
    if (nav.share != null) {
      try {
        const base64 = await resolvePdfBytes();
        const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
        const file = new File([bytes], `${fileNameBase}.pdf`, { type: 'application/pdf' });
        await nav.share({ files: [file], title, text: `${title} - ${documentId}` });
        return;
      } catch {
        /* fall through to download */
      }
    }
    await downloadPdf();
  }, [resolvePdfBytes, fileNameBase, title, documentId, downloadPdf]);

  return (
    <div className="safety-viewer fixed inset-0 z-[11010] flex flex-col bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-20 flex items-center justify-between border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur">
        <button onClick={onBack} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600">Back</button>
        <div className="min-w-0 text-center">
          <div className="flex items-center justify-center gap-2">
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900 text-xs font-black text-white" aria-hidden>🔒</span>
            <span className="text-xs font-black uppercase tracking-wider text-slate-900">Completed &amp; Locked</span>
          </div>
          <p className="mt-1 truncate text-xs text-slate-500">{documentId}</p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={print} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700">Print</button>
          <button onClick={share} disabled={busy} className="min-h-11 rounded-xl border border-slate-300 bg-white px-3 text-sm font-bold text-slate-700">Share</button>
          <button onClick={downloadPdf} disabled={busy} className="min-h-11 rounded-xl bg-emerald-600 px-3 text-sm font-bold text-white">{busy ? 'Preparing…' : 'Download PDF'}</button>
        </div>
      </header>
      <div className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-semibold text-amber-800">
        {OFFICIAL_LOCK_MESSAGE}
      </div>
      {archiveError && (
        <div className="border-b border-red-200 bg-red-50 px-4 py-2 text-center text-xs font-semibold text-red-700">
          {archiveError} The archived document could not be opened; nothing was regenerated.
        </div>
      )}
      {results ? (
        <section className="max-h-[45vh] shrink-0 overflow-y-auto overscroll-contain border-b border-slate-200 bg-slate-50 px-4 py-3">
          {results}
        </section>
      ) : null}
      <main className="min-h-0 flex-1 overflow-hidden">
        <iframe ref={printFrame} sandbox="allow-same-origin allow-modals" title={`${title} official document`} srcDoc={html} className="h-full w-full border-0 bg-white" />
      </main>
      {addenda.length > 0 && (
        <section className="max-h-48 overflow-y-auto border-t border-slate-200 bg-white px-4 py-3">
          <h2 className="text-sm font-black uppercase tracking-wide text-slate-700">Addenda ({addenda.length})</h2>
          {addenda.map((a, i) => (
            <div key={i} className="mt-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <p className="text-xs font-bold text-slate-500">{new Date(a.dated).toLocaleString()} · {a.authoredBy}</p>
              <p className="mt-1 whitespace-pre-wrap text-sm text-slate-800">{a.note}</p>
            </div>
          ))}
        </section>
      )}
      <footer className="flex items-center justify-between border-t border-slate-200 bg-white px-4 py-3">
        <button onClick={onBack} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600">Back</button>
        <span className="text-xs text-slate-400">Official Kahikolu LTD compliance record</span>
        <button onClick={onExit} className="min-h-11 rounded-xl px-3 text-sm font-bold text-slate-600">Exit</button>
      </footer>
      {note && <div className="px-4 pb-3 text-center text-xs text-slate-500">{note}</div>}
    </div>
  );
}
