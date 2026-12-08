import React, { useEffect, useState } from 'react';
import { saveShareEntry, buildQrUrl, buildShareUrl } from './SharedAnswerPage';

interface QRShareModalProps {
  text: string;
  langLabel: string;
  flagEmoji: string;
  onClose: () => void;
}

/** Build a qrserver.com URL that returns a scannable QR PNG */
function qrImageUrl(data: string, size = 200): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&ecc=M&data=${encodeURIComponent(data)}`;
}

export function QRShareModal({ text, langLabel, flagEmoji, onClose }: QRShareModalProps) {
  const copyUrl = buildShareUrl(text, langLabel, flagEmoji);

  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);
  const overlayRef = React.useRef<HTMLDivElement>(null);

  // Save to server → get short key → build tiny URL → hand to qrserver
  useEffect(() => {
    let cancelled = false;
    saveShareEntry(text, langLabel, flagEmoji)
      .then(key => {
        if (cancelled) return;
        setQrSrc(qrImageUrl(buildQrUrl(key)));
      })
      .catch(() => {
        if (!cancelled) setQrError(true);
      });
    return () => { cancelled = true; };
  }, [text, langLabel, flagEmoji]);

  useEffect(() => {
    const handler = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, [onClose]);

  const handleBackdrop = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.target === overlayRef.current) onClose();
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(copyUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  const preview = text.length > 120 ? text.slice(0, 117) + '…' : text;

  return (
    <div
      ref={overlayRef}
      onClick={handleBackdrop}
      className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 backdrop-blur-sm sm:items-center"
      style={{ animation: 'fadeIn 0.15s ease-out' }}
    >
      <div
        className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#07111f] border border-slate-700/60 shadow-2xl overflow-hidden"
        style={{ animation: 'slideUp 0.2s cubic-bezier(0.32,0.72,0,1)' }}
      >
        {/* Top accent */}
        <div className="h-1 w-full bg-gradient-to-r from-sky-500 via-cyan-400 to-teal-500" />

        {/* Drag handle (mobile) */}
        <div className="flex justify-center pt-3 sm:hidden">
          <div className="h-1 w-10 rounded-full bg-slate-600" />
        </div>

        {/* Close button */}
        <button
          onClick={onClose}
          className="absolute right-2 top-2 z-10 flex min-h-12 min-w-12 items-center justify-center rounded-xl bg-slate-800 text-slate-300 transition-colors hover:bg-slate-700 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          aria-label="Close"
        >
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
            <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
          </svg>
        </button>

        <div className="px-6 pb-6 pt-4 flex flex-col items-center gap-5">
          {/* Header */}
          <div className="text-center">
            <div className="flex items-center justify-center gap-2 mb-1">
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#38bdf8" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/>
                <rect x="3" y="14" width="7" height="7" rx="1"/>
                <path d="M14 14h1v1h-1zm3 0h1v1h-1zm3 0v1h-1v-1zm-6 3h1v1h-1zm3 0h1v1h-1zm3 0h-1v1h1z"/>
              </svg>
              <h2 className="text-base font-bold text-white">Share Answer</h2>
            </div>
            {langLabel && (
              <p className="text-xs text-slate-400">
                {flagEmoji && <span className="mr-1">{flagEmoji}</span>}
                {langLabel} translation
              </p>
            )}
          </div>

          {/* QR image */}
          <div className="flex items-center justify-center rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200">
            {qrError ? (
              <div className="flex h-[200px] w-[200px] flex-col items-center justify-center gap-2 text-center px-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/>
                </svg>
                <p className="text-xs text-red-500">Could not generate QR. Use Copy link below.</p>
              </div>
            ) : !qrSrc ? (
              <div className="flex h-[200px] w-[200px] flex-col items-center justify-center gap-3">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                <p className="text-[10px] text-slate-400">Generating QR…</p>
              </div>
            ) : (
              <img
                src={qrSrc}
                alt="QR Code"
                width={200}
                height={200}
                className="block rounded-lg"
                onError={() => setQrError(true)}
              />
            )}
          </div>

          {/* Scan instruction */}
          <p className="text-center text-[11px] text-slate-400 leading-snug">
            Scan with any camera app — works on any device
          </p>

          {/* Answer preview */}
          <div className="w-full rounded-xl border border-slate-700/40 bg-slate-800/50 px-4 py-3">
            <p className="text-[10px] uppercase tracking-widest text-slate-500 mb-1.5 font-semibold">Answer preview</p>
            <p className="text-xs text-slate-300 leading-relaxed line-clamp-3">{preview}</p>
          </div>

          {/* Copy link */}
          <div className="flex w-full gap-2 items-stretch">
            <div className="flex-1 min-w-0 rounded-xl border border-slate-700/40 bg-slate-800/50 px-3 py-2 flex items-center">
              <p className="truncate text-[11px] text-slate-400 font-mono w-full">{copyUrl}</p>
            </div>
            <button
              onClick={handleCopy}
              className={`shrink-0 flex items-center gap-1.5 rounded-xl px-3 py-2 text-[11px] font-semibold border transition-all duration-200 ${
                copied
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                  : 'bg-sky-500/15 text-sky-400 border-sky-500/30 hover:bg-sky-500/25'
              }`}
            >
              {copied ? (
                <>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12"/>
                  </svg>
                  Copied!
                </>
              ) : (
                <>
                  <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2"/>
                    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>
                  </svg>
                  Copy link
                </>
              )}
            </button>
          </div>
        </div>
      </div>

      <style>{`
        @keyframes fadeIn { from { opacity: 0 } to { opacity: 1 } }
        @keyframes slideUp { from { transform: translateY(60px); opacity: 0 } to { transform: translateY(0); opacity: 1 } }
      `}</style>
    </div>
  );
}
