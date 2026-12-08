import { useCallback, useMemo, useRef, useState } from 'react';
import { buildCg2692Html, buildCg2692PdfPages } from '@/lib/cg2692Html';
import { htmlPagesToPdfBase64 } from '@/lib/pdfGenerator';
import type { Cg2692FinalVersion } from '@/lib/cg2692Data';

/**
 * The finished CG-2692, read-only.
 *
 * The document is rebuilt from the exact answers that were finalized, so this
 * version always prints the same way. It cannot be edited here: a correction is
 * made with Create Revised Version, which keeps this version and starts a new
 * one. View, Download, Print and Email or Share are the only other actions.
 */

const INK = '#1C1C1A';
const INK_MUTED = '#6E6C62';
const INK_FAINT = '#9B988C';
const CARD = '#FFFFFF';
const BORDER = '#E4E1D6';
const GREEN = '#1B8A57';

interface Cg2692FinalViewerProps {
  finalVersion: Cg2692FinalVersion;
  folderTitle: string;
  allVersions: Cg2692FinalVersion[];
  onOpenVersion: (version: Cg2692FinalVersion) => void;
  onCreateRevision: () => void;
  onClose: () => void;
}

function formatStamp(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString('en-US', { dateStyle: 'medium', timeStyle: 'short' });
}

export function Cg2692FinalViewer({
  finalVersion,
  folderTitle,
  allVersions,
  onOpenVersion,
  onCreateRevision,
  onClose,
}: Cg2692FinalViewerProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [note, setNote] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [confirmRevision, setConfirmRevision] = useState(false);

  const html = useMemo(
    () =>
      buildCg2692Html(finalVersion.values, finalVersion.sources, finalVersion.documents, {
        version: finalVersion.version,
        finalizedAt: finalVersion.finalizedAt,
        finalizedBy: finalVersion.finalizedBy,
        folderTitle,
      }),
    [finalVersion, folderTitle],
  );

  const makeFile = useCallback(
    () => new File([new Blob([html], { type: 'text/html' })], finalVersion.fileName, { type: 'text/html' }),
    [html, finalVersion.fileName],
  );

  const handleDownload = useCallback(() => {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = finalVersion.fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    setNote(`Saved ${finalVersion.fileName} to this device.`);
  }, [html, finalVersion.fileName]);

  const handleDownloadPdf = useCallback(async () => {
    if (pdfBusy) return;
    setPdfBusy(true);
    setNote('');
    try {
      const base64 = await htmlPagesToPdfBase64(buildCg2692PdfPages(finalVersion.values));
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const filename = finalVersion.fileName.replace(/\.html$/i, '.pdf');
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = filename;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 4000);
      setNote(`Saved ${filename} to this device.`);
    } catch (error) {
      setNote(error instanceof Error ? error.message : 'The PDF could not be created.');
    } finally {
      setPdfBusy(false);
    }
  }, [finalVersion.fileName, finalVersion.values, pdfBusy]);

  const handlePrint = useCallback(() => {
    iframeRef.current?.contentWindow?.focus();
    iframeRef.current?.contentWindow?.print();
  }, []);

  const handleShare = useCallback(async () => {
    const nav = navigator as Navigator & {
      share?: (data?: ShareData) => Promise<void>;
      canShare?: (data?: ShareData) => boolean;
    };
    const subject = `CG-2692 - ${finalVersion.values.vesselName || ''} - ${(finalVersion.values.casualtyDate || '').slice(0, 10)}`;
    try {
      if (nav.share != null && nav.canShare != null) {
        const file = makeFile();
        if (nav.canShare({ files: [file] })) {
          await nav.share({ files: [file], title: subject, text: `Coast Guard CG-2692 for ${folderTitle}` });
          setNote('Shared. Pick Mail in the share sheet to send it as an attachment.');
          return;
        }
      }
    } catch {
      /* fall through to the download-and-draft path */
    }
    handleDownload();
    const body = encodeURIComponent(`The completed Coast Guard CG-2692 for ${folderTitle} is attached.\n\nFile: ${finalVersion.fileName}`);
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${body}`;
    setNote(`Saved ${finalVersion.fileName} to this device and opened an email draft - attach the file to send it.`);
  }, [finalVersion.fileName, finalVersion.values.casualtyDate, finalVersion.values.vesselName, folderTitle, handleDownload, makeFile]);

  const hasOlderVersions = allVersions.length > 1;

  return (
    <div className="fixed inset-0 z-[10900] flex flex-col" style={{ background: '#F7F6F1', colorScheme: 'light' }}>
      <div className="shrink-0 px-3 py-2.5 sm:px-5" style={{ background: CARD, borderBottom: `1px solid ${BORDER}` }}>
        <div className="flex items-center justify-between gap-2">
          <button
            onClick={onClose}
            aria-label="Close the completed CG-2692"
            className="flex min-h-12 shrink-0 items-center gap-1.5 rounded-xl px-2.5 text-xs font-semibold transition-colors hover:bg-black/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-current"
            style={{ color: INK_MUTED }}
          >
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></svg>
            Close
          </button>
          <div className="min-w-0 flex-1 text-center">
            <p className="text-[10px] font-bold uppercase tracking-[0.16em]" style={{ color: GREEN }}>
              Completed CG-2692 · Version {finalVersion.version}
            </p>
            <p className="truncate text-[12px] font-bold" style={{ color: INK }}>{finalVersion.fileName}</p>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => { void handleShare(); }}
              className="min-h-11 rounded-lg px-2.5 py-2 text-[11px] font-bold"
              style={{ background: CARD, border: `1px solid ${BORDER}`, color: INK }}
            >
              Email / Share
            </button>
            <button
              onClick={handlePrint}
              className="min-h-11 rounded-lg px-2.5 py-2 text-[11px] font-bold"
              style={{ background: CARD, border: `1px solid ${BORDER}`, color: INK }}
            >
              Print
            </button>
            <button
              onClick={() => { void handleDownloadPdf(); }}
              disabled={pdfBusy}
              aria-label="Download three-page CG-2692 PDF"
              title="Download PDF"
              className="min-h-11 rounded-lg px-2 py-2 text-[11px] font-bold disabled:opacity-50"
              style={{ background: CARD, border: `1px solid ${BORDER}`, color: INK }}
            >
              {pdfBusy ? 'PDF…' : 'PDF'}
            </button>
            <button
              onClick={handleDownload}
              className="min-h-11 rounded-lg px-2.5 py-2 text-[11px] font-bold text-white"
              style={{ background: GREEN }}
            >
              Download
            </button>
          </div>
        </div>
        <p className="mt-1.5 text-center text-[10.5px]" style={{ color: INK_FAINT }}>
          Finalized {formatStamp(finalVersion.finalizedAt)} by {finalVersion.finalizedBy} · This document is read-only.
        </p>
        {note && <p className="mt-1 text-center text-[10.5px] font-semibold" style={{ color: GREEN }}>{note}</p>}
      </div>

      <div className="flex-1 overflow-hidden">
        <iframe
          ref={iframeRef}
          srcDoc={html}
          className="h-full w-full border-0"
          title={`Completed CG-2692 - ${folderTitle}`}
          sandbox="allow-same-origin allow-modals"
        />
      </div>

      <div className="shrink-0 px-3 py-3 sm:px-5" style={{ background: CARD, borderTop: `1px solid ${BORDER}` }}>
        <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
          {hasOlderVersions && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold" style={{ color: INK_MUTED }}>Versions:</span>
              {allVersions.map((v) => {
                const active = v.version === finalVersion.version;
                return (
                  <button
                    key={v.version}
                    onClick={() => onOpenVersion(v)}
                    className="min-h-11 rounded-lg px-2.5 py-2 text-[11px] font-bold"
                    style={{
                      background: active ? 'rgba(27,138,87,0.10)' : '#F1F0EA',
                      border: `1px solid ${active ? GREEN : BORDER}`,
                      color: INK,
                    }}
                  >
                    v{v.version}
                  </button>
                );
              })}
            </div>
          )}

          {confirmRevision ? (
            <div className="rounded-xl px-3 py-3" style={{ background: '#FFF8EC', border: '1px solid #F0DDB6' }}>
              <p className="text-[12px] font-semibold" style={{ color: '#6B5210' }}>
                Version {finalVersion.version} stays exactly as it is. A new revised version opens for editing and becomes version {finalVersion.version + 1} when you finalize it again.
              </p>
              <div className="mt-2.5 flex gap-2">
                <button
                  onClick={() => setConfirmRevision(false)}
                  className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold"
                  style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
                >
                  Keep it locked
                </button>
                <button
                  onClick={onCreateRevision}
                  className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold text-white"
                  style={{ background: GREEN }}
                >
                  Create Revised Version
                </button>
              </div>
            </div>
          ) : (
            <div className="flex gap-2">
              <button
                onClick={() => setConfirmRevision(true)}
                className="min-h-12 flex-1 rounded-xl px-3 py-3 text-[13px] font-bold"
                style={{ background: CARD, color: GREEN, border: `1.5px solid ${GREEN}` }}
              >
                Create Revised Version
              </button>
              <button
                onClick={onClose}
                className="min-h-12 rounded-xl px-5 py-3 text-[13px] font-bold sm:w-36"
                style={{ background: '#F1F0EA', color: INK, border: `1px solid ${BORDER}` }}
              >
                Close
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
