import { useState, useRef, useEffect } from 'react';

const APP_URL = 'https://calypso-safety-portal-4145.taskade.app';
const QR_SIZE = 220;

function qrImageUrl(data: string, size: number): string {
  return `https://api.qrserver.com/v1/create-qr-code/?size=${size}x${size}&ecc=M&data=${encodeURIComponent(data)}`;
}

interface ShareAppModalProps {
  onClose: () => void;
}

export function ShareAppModal({ onClose }: ShareAppModalProps) {
  const [qrSrc, setQrSrc] = useState<string | null>(null);
  const [qrError, setQrError] = useState(false);
  const [copied, setCopied] = useState(false);
  const overlayRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setQrSrc(qrImageUrl(APP_URL, QR_SIZE));
  }, []);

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
      await navigator.clipboard.writeText(APP_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch { /* ignore */ }
  };

  const handleSms = () => {
    const body = encodeURIComponent(`Check out Frogo — your Calypso Virtual Assistant: ${APP_URL}`);
    window.open(`sms:?&body=${body}`, '_blank');
  };

  const handleEmail = () => {
    const subject = encodeURIComponent('Check out Frogo');
    const body = encodeURIComponent(`Hey,\n\nCheck out Frogo — your Calypso Virtual Assistant:\n${APP_URL}`);
    window.open(`mailto:?subject=${subject}&body=${body}`, '_blank');
  };

  return (
    <div
      ref={overlayRef}
      onClick={handleBackdrop}
      className="fixed inset-0 z-[10000] flex items-end justify-center bg-black/75 backdrop-blur-sm sm:items-center"
    >
      <div className="relative w-full max-w-sm rounded-t-3xl sm:rounded-3xl bg-[#07111f] border border-slate-700/60 shadow-2xl overflow-hidden">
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

        <div className="px-6 pb-7 pt-4 flex flex-col items-center gap-5">
          {/* Header */}
          <div className="text-center">
            <h2 className="text-lg font-bold text-white">Share Frogo</h2>
            <p className="text-xs text-slate-400 mt-1">Scan or send the link</p>
          </div>

          {/* QR code */}
          <div className="flex items-center justify-center rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200">
            {qrError ? (
              <div className="flex h-[220px] w-[220px] flex-col items-center justify-center gap-2 text-center px-4">
                <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" />
                </svg>
                <p className="text-xs text-red-500">Could not generate QR. Use link below.</p>
              </div>
            ) : !qrSrc ? (
              <div className="flex h-[220px] w-[220px] flex-col items-center justify-center gap-3">
                <div className="h-7 w-7 animate-spin rounded-full border-2 border-sky-400 border-t-transparent" />
                <p className="text-[10px] text-slate-400">Generating QR…</p>
              </div>
            ) : (
              <img
                src={qrSrc}
                alt="QR code for Frogo app"
                width={QR_SIZE}
                height={QR_SIZE}
                className="block rounded-lg"
                onError={() => setQrError(true)}
              />
            )}
          </div>

          {/* URL display */}
          <div className="w-full rounded-xl border border-slate-700/40 bg-slate-800/50 px-4 py-2.5 text-center">
            <p className="text-[11px] text-slate-400 font-mono break-all leading-relaxed">{APP_URL}</p>
          </div>

          {/* Action buttons */}
          <div className="flex w-full gap-2">
            {/* Copy */}
            <button
              onClick={handleCopy}
              className={`flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-[11px] font-semibold border transition-all duration-200 ${
                copied
                  ? 'bg-emerald-500/20 text-emerald-400 border-emerald-500/40'
                  : 'bg-sky-500/15 text-sky-400 border-sky-500/30 hover:bg-sky-500/25'
              }`}
            >
              {copied ? (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                  </svg>
                  Copied
                </>
              ) : (
                <>
                  <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="9" y="9" width="13" height="13" rx="2" /><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
                  </svg>
                  Copy
                </>
              )}
            </button>

            {/* SMS */}
            <button
              onClick={handleSms}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-[11px] font-semibold bg-emerald-500/10 text-emerald-400 border border-emerald-500/25 hover:bg-emerald-500/20 transition-all duration-200"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 4L12 13 2 4" />
              </svg>
              Text
            </button>

            {/* Email */}
            <button
              onClick={handleEmail}
              className="flex-1 flex items-center justify-center gap-2 rounded-xl py-2.5 text-[11px] font-semibold bg-violet-500/10 text-violet-400 border border-violet-500/25 hover:bg-violet-500/20 transition-all duration-200"
            >
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <rect x="2" y="4" width="20" height="16" rx="2" /><path d="M22 4L12 13 2 4" />
              </svg>
              Email
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
