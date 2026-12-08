import { useEffect, useRef, useState } from 'react';

interface FrogoPixelLoaderProps {
  logoUrl: string;
  color?: string;
  label?: string;
}

const GRID = 42;
const BUILD_MS = 2800;

function clamp(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

export function FrogoPixelLoader({ logoUrl, color = '#00A8C6', label = 'Searching Subchapter T…' }: FrogoPixelLoaderProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imageRef = useRef<HTMLImageElement | null>(null);
  const [reducedMotion, setReducedMotion] = useState(false);
  const [logoReady, setLogoReady] = useState(false);

  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReducedMotion(media.matches);
    update();
    media.addEventListener('change', update);
    return () => media.removeEventListener('change', update);
  }, []);

  useEffect(() => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.onload = () => {
      imageRef.current = image;
      setLogoReady(true);
    };
    image.src = logoUrl;
  }, [logoUrl]);

  useEffect(() => {
    if (!logoReady || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const context = canvas.getContext('2d');
    if (!context) return;

    const image = imageRef.current;
    if (!image) return;
    const size = 156;
    canvas.width = size;
    canvas.height = size;

    const render = () => {
      context.clearRect(0, 0, size, size);
      context.drawImage(image, 0, 0, GRID, GRID);
      const source = context.getImageData(0, 0, GRID, GRID).data;
      const block = size / GRID;
      context.clearRect(0, 0, size, size);

      const startedAt = performance.now();
      let frame = 0;
      let raf = 0;
      const animate = (now: number) => {
        const elapsed = now - startedAt;
        const progress = reducedMotion ? 1 : clamp(elapsed / BUILD_MS, 0, 1);
        const revealRow = Math.floor(progress * GRID);
        const pulse = reducedMotion ? 0.72 + Math.sin(now / 1100) * 0.08 : 1;
        const scanRow = reducedMotion ? -1 : Math.floor((now / 2400) % GRID);
        frame += 1;

        context.clearRect(0, 0, size, size);
        context.shadowBlur = 0;
        for (let y = 0; y < GRID; y += 1) {
          for (let x = 0; x < GRID; x += 1) {
            const alpha = source[(y * GRID + x) * 4 + 3];
            if (alpha < 25 || (!reducedMotion && y > revealRow)) continue;
            const index = (y * GRID + x) * 4;
            const fill = `rgba(${source[index]}, ${source[index + 1]}, ${source[index + 2]}, ${pulse})`;
            const isScanning = !reducedMotion && y === scanRow;
            context.fillStyle = isScanning ? '#ffffff' : fill;
            context.shadowColor = isScanning ? '#ffffff' : color;
            context.shadowBlur = isScanning ? 9 : frame % 7 === 0 ? 2 : 0;
            context.fillRect(x * block, y * block, block + 0.6, block + 0.6);
          }
        }
        context.shadowBlur = 0;
        raf = requestAnimationFrame(animate);
      };

      raf = requestAnimationFrame(animate);
      return () => cancelAnimationFrame(raf);
    };

    const cleanup = render();
    return cleanup;
  }, [color, logoReady, logoUrl, reducedMotion]);

  return (
    <div className="flex min-h-[104px] flex-row items-center justify-center gap-3 py-2 text-left">
      <div className="relative flex h-[72px] w-[72px] shrink-0 items-center justify-center">
        <div
          aria-hidden="true"
          className="absolute inset-1 rounded-full opacity-70"
          style={{ background: `radial-gradient(circle, ${color}24 0%, transparent 68%)` }}
        />
        <canvas ref={canvasRef} aria-label="Frogo is thinking" className="relative z-[1] h-[72px] w-[72px]" />
      </div>
      <p className="max-w-[190px] text-xs font-semibold tracking-[0.04em] text-sky-700 motion-safe:animate-pulse">{label}</p>
    </div>
  );
}
