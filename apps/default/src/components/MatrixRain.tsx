import { useEffect, useRef } from 'react';

/**
 * Subtle Matrix digital rain canvas rendered at ~10% opacity.
 * Includes falling green characters, faint scan-lines, and soft floating particles.
 */
export function MatrixRain() {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const chars = 'アイウエオカキクケコサシスセソタチツテトナニヌネノハヒフヘホマミムメモヤユヨラリルレロワヲン0123456789ABCDEF';
    const fontSize = 14;
    let columns = 0;
    let drops: number[] = [];

    // Floating particles
    const particles: { x: number; y: number; r: number; speed: number; alpha: number }[] = [];

    function resize() {
      canvas!.width = window.innerWidth;
      canvas!.height = window.innerHeight;
      columns = Math.floor(canvas!.width / fontSize);
      // Preserve existing drop positions, extend or trim
      const prev = drops.slice();
      drops = Array.from({ length: columns }, (_, i) =>
        i < prev.length ? prev[i] : Math.random() * -100
      );
      // Reset particles
      particles.length = 0;
      for (let i = 0; i < 30; i++) {
        particles.push({
          x: Math.random() * canvas!.width,
          y: Math.random() * canvas!.height,
          r: Math.random() * 1.5 + 0.5,
          speed: Math.random() * 0.3 + 0.1,
          alpha: Math.random() * 0.4 + 0.1,
        });
      }
    }

    resize();
    window.addEventListener('resize', resize);

    function draw() {
      const w = canvas!.width;
      const h = canvas!.height;

      // Fade trail
      ctx!.fillStyle = 'rgba(9, 21, 39, 0.12)';
      ctx!.fillRect(0, 0, w, h);

      // Matrix rain characters
      ctx!.font = `${fontSize}px monospace`;
      for (let i = 0; i < columns; i++) {
        const char = chars[Math.floor(Math.random() * chars.length)];
        const x = i * fontSize;
        const y = drops[i] * fontSize;

        // Brighter head character
        const headAlpha = 0.3 + Math.random() * 0.2;
        ctx!.fillStyle = `rgba(0, 168, 198, ${headAlpha})`;
        ctx!.fillText(char, x, y);

        // Dimmer trailing character above
        if (drops[i] > 1) {
          const trailChar = chars[Math.floor(Math.random() * chars.length)];
          ctx!.fillStyle = 'rgba(0, 168, 198, 0.1)';
          ctx!.fillText(trailChar, x, y - fontSize);
        }

        if (y > h && Math.random() > 0.975) {
          drops[i] = 0;
        }
        drops[i] += 0.5 + Math.random() * 0.5;
      }

      // Scan lines (very subtle)
      for (let sy = 0; sy < h; sy += 4) {
        ctx!.fillStyle = 'rgba(0, 168, 198, 0.015)';
        ctx!.fillRect(0, sy, w, 1);
      }

      // Floating particles
      for (const p of particles) {
        ctx!.beginPath();
        ctx!.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx!.fillStyle = `rgba(0, 168, 198, ${p.alpha})`;
        ctx!.fill();
        p.y -= p.speed;
        p.x += Math.sin(p.y * 0.01) * 0.3;
        if (p.y < -10) {
          p.y = h + 10;
          p.x = Math.random() * w;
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
    <canvas
      ref={canvasRef}
      className="pointer-events-none fixed inset-0 z-0"
      style={{ opacity: 0.1 }}
    />
  );
}
