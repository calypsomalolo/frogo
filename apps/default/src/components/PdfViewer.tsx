import { useState, useRef, useCallback } from 'react';
import { cn } from '@/lib/utils';

interface PdfViewerProps {
  src: string;
  title?: string;
  className?: string;
}

type LoadState = 'loading' | 'loaded' | 'error';

/* PROTECTED PRODUCTION CONFIGURATION — DO NOT MODIFY.
   LOCKED: Compliance Library uses this iframe to reopen the permanent Taskade
   Media reference after a library refresh. Preserve the src, load, retry, and
   error behavior unless the workspace owner explicitly unlocks the upload path. */
export function PdfViewer({ src, title = 'PDF', className }: PdfViewerProps) {
  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [errorMsg, setErrorMsg] = useState('');
  const [retryKey, setRetryKey] = useState(0);
  const iframeRef = useRef<HTMLIFrameElement>(null);

  const handleRetry = useCallback(() => {
    setLoadState('loading');
    setErrorMsg('');
    setRetryKey(k => k + 1);
  }, []);

  const handleLoad = useCallback(() => {
    // Frogo Media PDFs load from a protected file domain. Browsers intentionally
    // prevent this app from reading an iframe's document, even when the PDF is valid.
    setLoadState('loaded');
    setErrorMsg('');
  }, []);

  const handleError = useCallback(() => {
    setLoadState('error');
    setErrorMsg('Failed to load the PDF. The URL may be unreachable, the file may not exist, or the response is not a valid PDF.');
  }, []);

  const isLoading = loadState === 'loading';
  const isError = loadState === 'error';

  return (
    <div className={cn('flex flex-col h-full w-full bg-[#0a0a0f]', className)}>
      {/* Loading overlay */}
      {isLoading && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-3 bg-[#0a0a0f]">
          <svg className="animate-spin" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="#6b7280" strokeWidth="2">
            <path d="M21 12a9 9 0 1 1-6.219-8.56" />
          </svg>
          <p className="text-sm text-slate-400">Loading PDF…</p>
        </div>
      )}

      {/* Error overlay with debug info */}
      {isError && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 p-6 bg-[#0a0a0f] overflow-auto">
          <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ef4444" strokeWidth="2">
            <circle cx="12" cy="12" r="10" />
            <line x1="12" y1="8" x2="12" y2="12" />
            <line x1="12" y1="16" x2="12.01" y2="16" />
          </svg>
          <p className="text-sm font-semibold text-red-400 text-center">PDF Failed to Load</p>
          <p className="text-xs text-red-300/70 text-center max-w-md">{errorMsg}</p>

          <button
            onClick={handleRetry}
            className="rounded-lg px-5 py-2 text-xs font-bold text-white bg-slate-700 hover:bg-slate-600 transition-colors active:scale-[0.98]"
          >
            Retry
          </button>
        </div>
      )}

      {/* PDF iframe */}
      <iframe
        key={retryKey}
        ref={iframeRef}
        src={src}
        title={title}
        className="w-full h-full border-0 flex-1"
        style={{ background: '#525659' }}
        onLoad={handleLoad}
        onError={handleError}
        sandbox="allow-scripts allow-same-origin"
      />
    </div>
  );
}
