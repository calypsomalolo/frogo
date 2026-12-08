import { useCallback, useEffect, useRef, useState } from 'react';
import { detectDocumentCorners, type Quad } from '@/lib/invoiceScan';

const A = '#00A8C6';

type Props = {
  /** Called with the raw frame; the caller rectifies and enhances it. */
  onCapture: (frame: Blob, quad: Quad | null) => void;
  onCancel: () => void;
  /** Pages already captured in this session, for the running counter. */
  pageCount: number;
};

type Box = { left: number; top: number; width: number; height: number };

/** Where the video actually lands inside its element when drawn with object-fit: contain. */
function videoBox(video: HTMLVideoElement): Box {
  const rect = video.getBoundingClientRect();
  const ratio = video.videoWidth / Math.max(1, video.videoHeight);
  const boxRatio = rect.width / Math.max(1, rect.height);
  if (!rect.width || !rect.height) return { left: 0, top: 0, width: 0, height: 0 };
  if (boxRatio > ratio) {
    const width = rect.height * ratio;
    return { left: (rect.width - width) / 2, top: 0, width, height: rect.height };
  }
  const height = rect.width / ratio;
  return { left: 0, top: (rect.height - height) / 2, width: rect.width, height };
}

/**
 * Live document camera. Edge detection runs on a small copy of each frame and
 * the detected sheet is drawn over the preview, so the operator sees what will
 * be cropped before pressing the shutter. When nothing is detected the shutter
 * still works and keeps the whole frame.
 */
export function InvoiceScanner({ onCapture, onCancel, pageCount }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const areaRef = useRef<HTMLDivElement>(null);
  const quadRef = useRef<Quad | null>(null);
  const busyRef = useRef(false);
  const [quad, setQuad] = useState<Quad | null>(null);
  const [box, setBox] = useState<Box>({ left: 0, top: 0, width: 0, height: 0 });
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [shutter, setShutter] = useState(false);

  const stop = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  useEffect(() => {
    let cancelled = false;
    let timer: number | undefined;

    const measure = () => {
      const video = videoRef.current;
      if (!video) return;
      const next = videoBox(video);
      setBox((current) =>
        Math.abs(current.width - next.width) < 1 &&
        Math.abs(current.height - next.height) < 1 &&
        Math.abs(current.left - next.left) < 1 &&
        Math.abs(current.top - next.top) < 1
          ? current
          : next,
      );
    };

    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError('This browser cannot open the camera. Use "Upload pages" instead.');
        return;
      }
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: { ideal: 'environment' }, width: { ideal: 2560 }, height: { ideal: 2560 } },
          audio: false,
        });
        if (cancelled) {
          stream.getTracks().forEach((track) => track.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => undefined);
        }
        setReady(true);
        measure();
      } catch {
        setError('Camera access was not granted. Allow camera access in your browser, or add pages from Files or Photos.');
        return;
      }

      // Detection is a coarse search a few times a second; a frame that finds
      // nothing keeps the last good quad rather than flickering to none.
      const tick = () => {
        const video = videoRef.current;
        if (video && video.videoWidth && video.videoHeight) {
          measure();
          try {
            const found = document.hidden ? null : detectDocumentCorners(video);
            if (found) {
              quadRef.current = found;
              setQuad(found);
            }
          } catch {
            // Detection is best effort: the shutter always keeps the full frame.
          }
        }
        timer = window.setTimeout(tick, 600);
      };
      timer = window.setTimeout(tick, 450);
    };

    window.addEventListener('resize', measure);
    window.addEventListener('orientationchange', measure);
    void start();
    return () => {
      cancelled = true;
      if (timer) window.clearTimeout(timer);
      window.removeEventListener('resize', measure);
      window.removeEventListener('orientationchange', measure);
      stop();
    };
  }, [stop]);

  const capture = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight || busyRef.current) return;
    busyRef.current = true;
    setShutter(true);
    try {
      const scale = Math.min(1, 2600 / Math.max(video.videoWidth, video.videoHeight));
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(video.videoWidth * scale);
      canvas.height = Math.round(video.videoHeight * scale);
      const context = canvas.getContext('2d');
      if (!context) throw new Error('This browser could not process the camera image.');
      context.drawImage(video, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.94));
      if (!blob) throw new Error('This page could not be captured. Try again.');
      onCapture(blob, quadRef.current);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'This page could not be captured. Try again.');
    } finally {
      window.setTimeout(() => {
        busyRef.current = false;
        setShutter(false);
      }, 240);
    }
  };

  return (
    <div className="fixed inset-0 z-[9930] flex flex-col bg-black text-white">
      <header
        className="flex items-center justify-between gap-3 px-4 pb-2"
        style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
      >
        <div className="min-w-0">
          <p className="text-[15px] font-bold">Scan invoice</p>
          <p className="mt-0.5 text-[11px] text-white/70">
            {quad ? 'Page found. Hold steady, then capture.' : 'Fit the whole page inside the frame.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          {pageCount > 0 && (
            <span className="rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-bold">{pageCount} scanned</span>
          )}
          <button
            type="button"
            onClick={() => { stop(); onCancel(); }}
            aria-label="Close scanner"
            className="flex min-h-12 min-w-12 items-center justify-center rounded-full bg-white/15 text-[15px] font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
          >
            ✕
          </button>
        </div>
      </header>

      <main ref={areaRef} className="relative min-h-0 flex-1 overflow-hidden">
        <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-contain" />
        {ready && box.width > 0 && (
          <div
            aria-hidden
            className="pointer-events-none absolute"
            style={{
              left: box.left,
              top: box.top,
              width: box.width,
              height: box.height,
            }}
          >
            {quad && (
              <svg viewBox="0 0 100 100" preserveAspectRatio="none" className="h-full w-full">
                <polygon
                  points={quad.map((corner) => `${corner.x * 100},${corner.y * 100}`).join(' ')}
                  fill="none"
                  stroke={A}
                  strokeWidth="0.5"
                  vectorEffect="non-scaling-stroke"
                  strokeLinejoin="round"
                  strokeDasharray="2 1.4"
                />
              </svg>
            )}
            {!quad && (
              <div className="absolute inset-[6%] rounded-xl border border-dashed border-white/40" />
            )}
          </div>
        )}
        {!ready && !error && (
          <p className="absolute inset-x-0 bottom-6 text-center text-[12px] font-semibold text-white/70">Starting camera…</p>
        )}
        {error && (
          <div className="absolute inset-x-5 bottom-4 rounded-2xl bg-white/95 px-4 py-3 text-[12px] font-semibold leading-relaxed text-[#9b2c2c]">
            {error}
          </div>
        )}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 bg-white transition-opacity duration-150"
          style={{ opacity: shutter ? 0.85 : 0 }}
        />
      </main>

      <footer
        className="shrink-0 px-4 pt-3"
        style={{ paddingBottom: 'max(env(safe-area-inset-bottom, 18px), 18px)' }}
      >
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3">
          <button
            type="button"
            onClick={() => { stop(); onCancel(); }}
            className="min-h-11 rounded-xl border border-white/25 bg-white/10 text-[13px] font-bold"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void capture()}
            disabled={!ready}
            aria-label="Capture page"
            className="flex h-[68px] w-[68px] items-center justify-center rounded-full border-4 border-white/85 transition-transform active:scale-95 disabled:opacity-50"
            style={{ background: A }}
          >
            <span className="h-[54px] w-[54px] rounded-full border border-white/70" />
          </button>
          <div className="text-right text-[11px] font-semibold leading-tight text-white/60">
            {pageCount === 0 ? 'First page' : 'Add another page'}
          </div>
        </div>
        <p className="mt-2 text-center text-[10px] leading-tight text-white/45">
          {quad
            ? 'The outlined page will be cropped and straightened. Adjust the corners after capture if needed.'
            : 'No page outline found yet, so the whole frame is kept. You can drag the corners after capture.'}
        </p>
      </footer>
    </div>
  );
}

export default InvoiceScanner;
