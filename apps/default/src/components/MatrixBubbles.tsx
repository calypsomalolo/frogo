import { useEffect, useRef } from 'react';

/**
 * Matrix-style floating green bubble art.
 * Renders translucent, glowing green orbs of varying sizes that drift
 * upward with gentle horizontal sway and soft pulsing opacity.
 */
export function MatrixBubbles() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;

    interface Bubble {
      x: number;
      y: number;
      r: number;
      baseR: number;
      speedY: number;
      speedX: number;
      alpha: number;
      baseAlpha: number;
      phase: number;       // for pulsing
      phaseSpeed: number;
      hue: number;         // slight hue variation around green
    }

    let bubbles: Bubble[] = [];

    function createBubbles() {
      const w = canvas!.width;
      const h = canvas!.height;
      const count = Math.floor((w * h) / 12000); // density scales with screen
      bubbles = [];

      for (let i = 0; i < count; i++) {
        const r = Math.random() * 28 + 4; // radius 4–32
        bubbles.push({
          x: Math.random() * w,
          y: Math.random() * h,
          r,
          baseR: r,
          speedY: Math.random() * 0.4 + 0.1,
          speedX: (Math.random() - 0.5) * 0.3,
          alpha: Math.random() * 0.12 + 0.03,
          baseAlpha: Math.random() * 0.12 + 0.03,
          phase: Math.random() * Math.PI * 2,
          phaseSpeed: Math.random() * 0.015 + 0.005,
          hue: 80 + Math.random() * 40, // 80–120 (yellow-green to green)
        });
      }
    }

    function resize() {
      canvas!.width = window.innerWidth;
      canvas!.height = window.innerHeight;
      createBubbles();
    }

    resize();
    window.addEventListener('resize', resize);

    function draw() {
      const w = canvas!.width;
      const h = canvas!.height;

      ctx!.clearRect(0, 0, w, h);

      for (const b of bubbles) {
        // Pulse size & opacity
        b.phase += b.phaseSpeed;
        const pulse = Math.sin(b.phase);
        const currentR = b.baseR + pulse * 2;
        const currentAlpha = b.baseAlpha + pulse * 0.03;

        // Draw glowing bubble
        const gradient = ctx!.createRadialGradient(b.x, b.y, 0, b.x, b.y, currentR);
        gradient.addColorStop(0, `hsla(${b.hue}, 100%, 60%, ${currentAlpha * 1.8})`);
        gradient.addColorStop(0.4, `hsla(${b.hue}, 100%, 50%, ${currentAlpha})`);
        gradient.addColorStop(0.7, `hsla(${b.hue}, 100%, 45%, ${currentAlpha * 0.4})`);
        gradient.addColorStop(1, `hsla(${b.hue}, 100%, 40%, 0)`);

        ctx!.beginPath();
        ctx!.arc(b.x, b.y, currentR, 0, Math.PI * 2);
        ctx!.fillStyle = gradient;
        ctx!.fill();

        // Bright inner highlight
        const hlR = currentR * 0.25;
        const hlGrad = ctx!.createRadialGradient(
          b.x - currentR * 0.2,
          b.y - currentR * 0.2,
          0,
          b.x - currentR * 0.2,
          b.y - currentR * 0.2,
          hlR,
        );
        hlGrad.addColorStop(0, `hsla(${b.hue}, 100%, 85%, ${currentAlpha * 1.2})`);
        hlGrad.addColorStop(1, `hsla(${b.hue}, 100%, 85%, 0)`);
        ctx!.beginPath();
        ctx!.arc(b.x - currentR * 0.2, b.y - currentR * 0.2, hlR, 0, Math.PI * 2);
        ctx!.fillStyle = hlGrad;
        ctx!.fill();

        // Move
        b.y -= b.speedY;
        b.x += b.speedX + Math.sin(b.phase * 0.7) * 0.2;

        // Wrap around
        if (b.y < -b.baseR * 2) {
          b.y = h + b.baseR * 2;
          b.x = Math.random() * w;
        }
        if (b.x < -b.baseR * 2) b.x = w + b.baseR;
        if (b.x > w + b.baseR * 2) b.x = -b.baseR;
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
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0"
      style={{ zIndex: 1, opacity: 0.7 }}
    />
  );
}
