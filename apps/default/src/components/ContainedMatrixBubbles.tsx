import { useEffect, useRef } from 'react';

/**
 * Floating binary digits (0s and 1s) contained within the green neon border card.
 * Dense vertical lines that drift straight up.
 */
export function ContainedMatrixBubbles() {
  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const container = containerRef.current;
    const canvas = canvasRef.current;
    if (!container || !canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    interface Digit {
      x: number;
      y: number;
      char: string;
      fontSize: number;
      speedY: number;
      baseAlpha: number;
      phase: number;
      phaseSpeed: number;
      hue: number;
    }

    let digits: Digit[] = [];

    function createDigits(w: number, h: number) {
      // Dense coverage — many floating binary characters
      const count = Math.floor((w * h) / 2400);
      digits = [];
      for (let i = 0; i < count; i++) {
        const fontSize = Math.random() * 14 + 9;
        digits.push({
          x: Math.random() * w,
          y: Math.random() * h,
          char: Math.random() > 0.5 ? '1' : '0',
          fontSize,
          speedY: Math.random() * 0.5 + 0.1,
          baseAlpha: Math.random() * 0.16 + 0.04,
          phase: Math.random() * Math.PI * 2,
          phaseSpeed: Math.random() * 0.015 + 0.004,
          hue: 80 + Math.random() * 40,
        });
      }
    }

    function resize() {
      const rect = container!.getBoundingClientRect();
      canvas!.width = rect.width;
      canvas!.height = rect.height;
      createDigits(rect.width, rect.height);
    }

    resize();
    window.addEventListener('resize', resize);

    function draw() {
      const w = canvas!.width;
      const h = canvas!.height;
      ctx!.clearRect(0, 0, w, h);

      for (const d of digits) {
        d.phase += d.phaseSpeed;
        const pulse = Math.sin(d.phase);
        const currentAlpha = d.baseAlpha + pulse * 0.05;

        // Soft glow behind the character
        const glowR = d.fontSize * 1.1;
        const glow = ctx!.createRadialGradient(d.x, d.y, 0, d.x, d.y, glowR);
        glow.addColorStop(0, `hsla(${d.hue}, 100%, 55%, ${currentAlpha * 0.5})`);
        glow.addColorStop(1, `hsla(${d.hue}, 100%, 45%, 0)`);
        ctx!.beginPath();
        ctx!.arc(d.x, d.y, glowR, 0, Math.PI * 2);
        ctx!.fillStyle = glow;
        ctx!.fill();

        // The digit character
        ctx!.font = `bold ${d.fontSize}px monospace`;
        ctx!.textAlign = 'center';
        ctx!.textBaseline = 'middle';
        ctx!.shadowColor = `hsla(${d.hue}, 100%, 55%, ${currentAlpha * 1.2})`;
        ctx!.shadowBlur = 6;
        ctx!.fillStyle = `hsla(${d.hue}, 100%, 62%, ${currentAlpha * 2})`;
        ctx!.fillText(d.char, d.x, d.y);
        ctx!.shadowBlur = 0;

        // Move — straight vertical only
        d.y -= d.speedY;

        // Wrap to bottom at same x
        if (d.y < -d.fontSize) {
          d.y = h + d.fontSize;
        }
      }

      animId = requestAnimationFrame(draw);
    }

    draw();

    return () => {
      cancelAnimationFrame(animId);
      window.removeEventListener('resize', resize);
    };
  }, []);

  return (
    <div
      ref={containerRef}
      className="pointer-events-none absolute z-[2]"
      style={{
        top: 12,
        left: 12,
        right: 12,
        bottom: 12,
        borderRadius: 20,
        overflow: 'hidden',
      }}
    >
      <canvas
        ref={canvasRef}
        className="pointer-events-none"
        style={{ width: '100%', height: '100%', opacity: 0.8 }}
      />
    </div>
  );
}
