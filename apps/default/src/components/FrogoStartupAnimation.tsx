import { useState, useEffect, useRef } from 'react';

/* ── Types ──────────────────────────────────────────── */

interface FrogoStartupAnimationProps {
  logoUrl: string;
  color?: string;
  onComplete: () => void;
}

/* ── Constants ───────────────────────────────────────── */

const RING_DURATION_MS = 800;
const NUMBERS_DURATION_MS = 1000;
const FACE_DURATION_MS = 1700;
const PIXEL_GRID = 42;
const NUM_DROPS = 22;
const EYE_TOP = 0.26;
const EYE_BOTTOM = 0.44;
const MOUTH_TOP = 0.55;
const MOUTH_BOTTOM = 0.75;

type Phase = 'ring' | 'numbers' | 'face' | 'complete';

/* ── Types ──────────────────────────────────────────── */

interface DropStream {
  x: number;
  y: number;
  speed: number;
  chars: string[];
  charIndex: number;
  opacity: number;
  fontSize: number;
  decay: number;
}

interface PixelBlock {
  x: number;
  y: number;
  color: string;
  isEye: boolean;
  isMouth: boolean;
  isEdge: boolean;
}

interface PixelFragment {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  color: string;
  size: number;
  alpha: number;
  settled: boolean;
}

/* ── Helpers ─────────────────────────────────────────── */

function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}

/* ── Component ──────────────────────────────────────── */

export function FrogoStartupAnimation({
  logoUrl,
  color = '#00A8C6',
  onComplete,
}: FrogoStartupAnimationProps) {
  /* ── Size ─────────────────────── */
  const [size, setSize] = useState(0);
  const [phase, setPhase] = useState<Phase>('ring');
  const [ringDrawn, setRingDrawn] = useState(false);
  const [pulse, setPulse] = useState(false);
  const numbersCanvasRef = useRef<HTMLCanvasElement>(null);
  const faceCanvasRef = useRef<HTMLCanvasElement>(null);
  const pixelBlocksRef = useRef<PixelBlock[]>([]);
  const fragmentsRef = useRef<PixelFragment[]>([]);
  const dropsRef = useRef<DropStream[]>([]);
  const numbersRafRef = useRef(0);
  const faceRafRef = useRef(0);
  const faceStartTimeRef = useRef(0);
  const imageRef = useRef<HTMLImageElement | null>(null);

  /* ── Detect reduced motion ────── */
  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) {
      setPhase('complete');
      onComplete();
    }
  }, [onComplete]);

  /* ── Calculate size ───────────── */
  useEffect(() => {
    const calc = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const fromVw = clamp(vw * 0.84, 200, 360);
      const fromVh = clamp(vh * 0.5, 180, 360);
      setSize(Math.min(fromVw, fromVh));
    };
    calc();
    window.addEventListener('resize', calc, { passive: true });
    return () => window.removeEventListener('resize', calc);
  }, []);

  /* ── Phase scheduler ──────────── */
  useEffect(() => {
    if (size === 0) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (mq.matches) return;

    requestAnimationFrame(() => setRingDrawn(true));

    const t1 = setTimeout(() => setPhase('numbers'), RING_DURATION_MS);
    const t2 = setTimeout(
      () => setPhase('face'),
      RING_DURATION_MS + NUMBERS_DURATION_MS,
    );
    const t3 = setTimeout(() => {
      faceStartTimeRef.current = performance.now();
      setPhase('complete');
      setPulse(true);
      setTimeout(() => setPulse(false), 600);
      onComplete();
    }, RING_DURATION_MS + NUMBERS_DURATION_MS + FACE_DURATION_MS);

    return () => {
      clearTimeout(t1);
      clearTimeout(t2);
      clearTimeout(t3);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [size]);

  /* ── Precompute pixel blocks ──── */
  useEffect(() => {
    if (size === 0) return;
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      imageRef.current = img;
      const off = document.createElement('canvas');
      off.width = PIXEL_GRID;
      off.height = PIXEL_GRID;
      const octx = off.getContext('2d')!;
      octx.drawImage(img, 0, 0, PIXEL_GRID, PIXEL_GRID);
      const data = octx.getImageData(0, 0, PIXEL_GRID, PIXEL_GRID);

      const getAlpha = (gx: number, gy: number) => {
        if (gx < 0 || gx >= PIXEL_GRID || gy < 0 || gy >= PIXEL_GRID) return 0;
        return data.data[(gy * PIXEL_GRID + gx) * 4 + 3];
      };

      const blocks: PixelBlock[] = [];
      for (let y = 0; y < PIXEL_GRID; y++) {
        for (let x = 0; x < PIXEL_GRID; x++) {
          const i = (y * PIXEL_GRID + x) * 4;
          const r = data.data[i];
          const g = data.data[i + 1];
          const b = data.data[i + 2];
          const a = data.data[i + 3];
          if (a < 25) continue;
          const yFrac = y / PIXEL_GRID;
          const isEye = yFrac >= EYE_TOP && yFrac <= EYE_BOTTOM;
          const isMouth = yFrac >= MOUTH_TOP && yFrac <= MOUTH_BOTTOM;
          const isEdge =
            getAlpha(x - 1, y) < 25 ||
            getAlpha(x + 1, y) < 25 ||
            getAlpha(x, y - 1) < 25 ||
            getAlpha(x, y + 1) < 25;
          blocks.push({ x, y, color: `rgb(${r},${g},${b})`, isEye, isMouth, isEdge });
        }
      }

      const edges = shuffle(blocks.filter((b) => b.isEdge && !b.isEye && !b.isMouth));
      const interior = shuffle(blocks.filter((b) => !b.isEdge && !b.isEye && !b.isMouth));
      const featureEdges = shuffle(blocks.filter((b) => b.isEdge && (b.isEye || b.isMouth)));
      const eye = shuffle(blocks.filter((b) => b.isEye && !b.isEdge));
      const mouth = shuffle(blocks.filter((b) => b.isMouth && !b.isEye));
      pixelBlocksRef.current = [...edges, ...interior, ...featureEdges, ...eye, ...mouth];
    };
    img.src = logoUrl;
  }, [size, logoUrl]);

  /* ── Falling numbers (phase 2-3) ─ */
  useEffect(() => {
    if (phase !== 'numbers' && phase !== 'face') return;
    if (!numbersCanvasRef.current || size === 0) return;

    const canvas = numbersCanvasRef.current;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const blockSize = size / PIXEL_GRID;

    /* Initialize drop streams */
    if (dropsRef.current.length === 0) {
      const drops: DropStream[] = [];
      for (let i = 0; i < NUM_DROPS; i++) {
        drops.push({
          x: Math.random() * size,
          y: Math.random() * -size * 1.2,
          speed: 0.4 + Math.random() * 2.2,
          chars: Array.from({ length: 4 + Math.floor(Math.random() * 6) }, () =>
            Math.random() > 0.5 ? '0' : '1',
          ),
          charIndex: 0,
          opacity: 0.15 + Math.random() * 0.5,
          fontSize: 7 + Math.random() * 9,
          decay: 0.002 + Math.random() * 0.004,
        });
      }
      dropsRef.current = drops;
    }

    let rafId = 0;
    const animate = () => {
      ctx.clearRect(0, 0, size, size);

      /* Clip to circle */
      ctx.save();
      ctx.beginPath();
      ctx.arc(size / 2, size / 2, size / 2 - 2, 0, Math.PI * 2);
      ctx.clip();

      const isFacePhase = phase === 'face';

      for (const d of dropsRef.current) {
        const fadeMult = isFacePhase ? 0.35 : 1;
        const alpha = d.opacity * fadeMult;
        ctx.globalAlpha = clamp(alpha, 0, 1);
        ctx.fillStyle = isFacePhase ? '#ffffff' : color;
        ctx.font = `${d.fontSize}px monospace`;

        /* Draw each char in the stream vertically */
        for (let ci = 0; ci < d.chars.length; ci++) {
          const charY = d.y - ci * (d.fontSize + 2);
          if (charY > -20 && charY < size + 20) {
            const trailAlpha = alpha * (1 - ci / d.chars.length);
            ctx.globalAlpha = clamp(trailAlpha, 0, 1);
            ctx.fillText(d.chars[(d.charIndex + ci) % d.chars.length], d.x, charY);
          }
        }

        d.y += d.speed * (isFacePhase ? 0.35 : 1);
        d.opacity -= d.decay;

        if (d.y > size + d.chars.length * d.fontSize + 20 || d.opacity <= 0.02) {
          d.y = -10;
          d.x = Math.random() * size;
          d.speed = 0.4 + Math.random() * 2.2;
          d.opacity = 0.15 + Math.random() * 0.5;
          d.charIndex = Math.floor(Math.random() * d.chars.length);
          d.fontSize = 7 + Math.random() * 9;
          d.decay = 0.002 + Math.random() * 0.004;
        }
      }

      /* Fragment pixels scattering toward face (face phase only) */
      if (isFacePhase && fragmentsRef.current.length > 0) {
        const faceElapsed = performance.now() - faceStartTimeRef.current;
        const faceProgress = clamp(faceElapsed / FACE_DURATION_MS, 0, 1);

        for (let i = 0; i < fragmentsRef.current.length; i++) {
          const f = fragmentsRef.current[i];
          const fragDelay = i / fragmentsRef.current.length;
          const fragProgress = clamp((faceProgress - fragDelay * 0.5) / 0.6, 0, 1);
          const eased = 1 - Math.pow(1 - fragProgress, 3);

          if (fragProgress <= 0) continue;

          if (eased >= 0.98 && !f.settled) {
            f.settled = true;
            f.x = f.targetX;
            f.y = f.targetY;
          } else if (!f.settled) {
            f.x += (f.targetX - f.x) * 0.12;
            f.y += (f.targetY - f.y) * 0.12;
          }

          ctx.globalAlpha = f.settled ? f.alpha * (0.85 + Math.random() * 0.15) : f.alpha;
          ctx.fillStyle = f.color;

          if (!f.settled && fragProgress < 0.7) {
            const glowSize = f.size * (1.3 + Math.random() * 0.4);
            ctx.shadowColor = color;
            ctx.shadowBlur = 4;
            ctx.fillRect(f.x - glowSize / 2, f.y - glowSize / 2, glowSize, glowSize);
            ctx.shadowBlur = 0;
          } else {
            ctx.fillRect(f.x - f.size / 2, f.y - f.size / 2, f.size, f.size);
          }
        }
        ctx.shadowBlur = 0;

        /* Random bright number flashes */
        if (Math.random() < 0.15) {
          ctx.globalAlpha = 0.4 + Math.random() * 0.5;
          ctx.fillStyle = '#ffffff';
          ctx.font = `${blockSize * 1.1}px monospace`;
          ctx.fillText(Math.random() > 0.5 ? '0' : '1', Math.random() * size, Math.random() * size);
        }

        /* Small glitch blocks */
        if (Math.random() < 0.1) {
          ctx.globalAlpha = 0.3 + Math.random() * 0.4;
          ctx.fillStyle = Math.random() > 0.5 ? '#ffffff' : color;
          ctx.fillRect(Math.random() * size, Math.random() * size, blockSize * 1.5, blockSize * 0.6);
        }
      }

      ctx.restore();
      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    numbersRafRef.current = rafId;

    return () => cancelAnimationFrame(rafId);
  }, [phase, size, color]);

  /* ── Precompute fragments (on face-phase entry) ── */
  useEffect(() => {
    if (phase !== 'face') return;
    if (fragmentsRef.current.length > 0) return;
    if (pixelBlocksRef.current.length === 0 || size === 0) return;
    faceStartTimeRef.current = performance.now();

    const blocks = pixelBlocksRef.current;
    const blockSize = size / PIXEL_GRID;
    const step = Math.max(1, Math.floor(blocks.length / 160));
    const frags: PixelFragment[] = [];
    for (let i = 0; i < blocks.length; i += step) {
      const b = blocks[i];
      const angle = Math.random() * Math.PI * 2;
      const dist = size * (0.55 + Math.random() * 0.7);
      frags.push({
        x: size / 2 + Math.cos(angle) * dist,
        y: size / 2 + Math.sin(angle) * dist,
        targetX: b.x * blockSize + blockSize / 2,
        targetY: b.y * blockSize + blockSize / 2,
        color: b.color,
        size: blockSize * (0.5 + Math.random() * 0.5),
        alpha: 0.6 + Math.random() * 0.4,
        settled: false,
      });
    }
    fragmentsRef.current = frags;
  }, [phase, size]);

  /* ── Face assembly (phase 3) ──── */
  useEffect(() => {
    if (phase !== 'face') return;
    if (!faceCanvasRef.current || size === 0) return;
    if (pixelBlocksRef.current.length === 0) return;

    const canvas = faceCanvasRef.current;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const blocks = pixelBlocksRef.current;
    const blockSize = size / PIXEL_GRID;
    const total = blocks.length;
    const startTime = faceStartTimeRef.current || performance.now();
    let rafId = 0;
    let flickerFrame = 0;

    const animate = () => {
      const elapsed = performance.now() - startTime;
      const progress = clamp(elapsed / FACE_DURATION_MS, 0, 1);
      const eased = 1 - Math.pow(1 - progress, 3);
      const count = Math.floor(eased * total);
      flickerFrame++;

      ctx.clearRect(0, 0, size, size);

      /* Draw blocky revealed face with occasional pixel flickers */
      for (let i = 0; i < count && i < total; i++) {
        const b = blocks[i];
        const flicker = flickerFrame % 6 === 0 && Math.random() < 0.03;
        ctx.globalAlpha = flicker ? 0.5 + Math.random() * 0.5 : 1;
        ctx.fillStyle = flicker && Math.random() > 0.5 ? '#ffffff' : b.color;
        ctx.fillRect(b.x * blockSize, b.y * blockSize, blockSize + 0.5, blockSize + 0.5);
      }
      ctx.globalAlpha = 1;

      /* Scatter pixels + glitch effects around unrevealed areas */
      if (count < total) {
        for (let s = 0; s < 18; s++) {
          const sx = Math.random() * size;
          const sy = Math.random() * size;
          ctx.globalAlpha = 0.1 + Math.random() * 0.25;
          ctx.fillStyle = Math.random() > 0.7 ? '#ffffff' : color;
          ctx.fillRect(sx, sy, blockSize * (0.4 + Math.random() * 0.8), blockSize * (0.4 + Math.random() * 0.8));
        }

        /* Glitch flash - horizontal strip */
        if (Math.random() < 0.06) {
          const gy = Math.random() * size;
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = 0.2 + Math.random() * 0.3;
          ctx.fillRect(0, gy, size, blockSize * (1 + Math.random() * 2));
        }

        /* Bright number pop */
        if (Math.random() < 0.09) {
          ctx.fillStyle = '#ffffff';
          ctx.globalAlpha = 0.35 + Math.random() * 0.4;
          ctx.font = `${blockSize * 1.3}px monospace`;
          ctx.fillText(Math.random() > 0.5 ? '0' : '1', Math.random() * size, Math.random() * size);
        }
        ctx.globalAlpha = 1;
      }

      if (progress < 1) {
        rafId = requestAnimationFrame(animate);
      }
    };

    rafId = requestAnimationFrame(animate);
    faceRafRef.current = rafId;

    return () => cancelAnimationFrame(rafId);
  }, [phase, size, color]);

  /* ── Ring SVG geometry ─────────── */
  const ringRadius = size > 0 ? size / 2 - 5 : 0;
  const circumference = 2 * Math.PI * ringRadius;
  const ringStrokeWidth = clamp(size / 120, 2, 3);

  /* ── Nothing to render yet ─────── */
  if (size === 0 || phase === 'complete') return null;

  return (
    <div
      className="relative flex items-center justify-center"
      style={{ width: size, height: size }}
    >
      {/* Background glow */}
      <div
        className="absolute inset-0"
        style={{
          borderRadius: '50%',
          background: `radial-gradient(circle, ${color}18 0%, transparent 55%)`,
          transform: 'scale(1.35)',
        }}
      />

      {/* ── SVG Ring ── */}
      <svg
        width={size}
        height={size}
        className="absolute inset-0"
        style={{ zIndex: 3 }}
      >
        <circle
          cx={size / 2}
          cy={size / 2}
          r={ringRadius}
          fill="none"
          stroke={color}
          strokeWidth={ringStrokeWidth}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={ringDrawn ? 0 : circumference}
          style={{
            transition: `stroke-dashoffset ${RING_DURATION_MS}ms linear`,
            filter: `drop-shadow(0 0 8px ${color}88)`,
            opacity: phase === 'ring' ? 1 : 0.35,
          }}
        />
      </svg>

      {/* ── Falling numbers canvas ── */}
      {(phase === 'numbers' || phase === 'face') && (
        <canvas
          ref={numbersCanvasRef}
          className="absolute inset-0"
          style={{
            zIndex: 4,
            borderRadius: '50%',
            opacity: phase === 'face' ? 0.5 : 1,
            transition: 'opacity 500ms ease',
          }}
        />
      )}

      {/* ── Face assembly canvas ── */}
      {phase === 'face' && (
        <canvas
          ref={faceCanvasRef}
          className="absolute inset-0"
          style={{ zIndex: 5, borderRadius: '50%' }}
        />
      )}

      {/* Pulse glow on completion */}
      {pulse && (
        <div
          className="absolute inset-0 pointer-events-none"
          style={{
            borderRadius: '50%',
            background: `radial-gradient(circle, ${color}28 0%, transparent 52%)`,
            animation: 'frogoPulseOut 600ms ease-out forwards',
          }}
        />
      )}
    </div>
  );
}

/* Inject keyframe style */
const styleId = 'frogo-startup-keyframes';
if (typeof document !== 'undefined' && !document.getElementById(styleId)) {
  const el = document.createElement('style');
  el.id = styleId;
  el.textContent =
    '@keyframes frogoPulseOut{0%{opacity:0;transform:scale(1.2)}40%{opacity:1;transform:scale(1.5)}100%{opacity:0;transform:scale(1.9)}}';
  document.head.appendChild(el);
}