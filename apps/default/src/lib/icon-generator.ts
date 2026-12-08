/**
 * Calypso PWA Icon Generator
 *
 * Loads the official Calypso Pirate Frogo logo from the CDN and draws it
 * onto a canvas at the requested size, producing a data URL that can
 * be used as an apple-touch-icon and in the web app manifest.
 */

// Official Calypso app icon — Pirate Frogo logo
const ICON_CDN_URL =
  'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

// Cache resolved data URLs so we only fetch once per size
const _cache: Record<number, string> = {};

/**
 * Returns a Promise that resolves to a data URL of the Calypso icon
 * scaled to `size × size` pixels.
 */
export async function generateCalypsoIconAsync(size: number): Promise<string> {
  if (_cache[size]) return _cache[size];

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) { resolve(''); return; }
      ctx.drawImage(img, 0, 0, size, size);
      const dataUrl = canvas.toDataURL('image/png');
      _cache[size] = dataUrl;
      resolve(dataUrl);
    };

    img.onerror = () => {
      // Fallback: plain navy square so nothing breaks
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#0a1628';
        ctx.fillRect(0, 0, size, size);
      }
      const dataUrl = canvas.toDataURL('image/png');
      _cache[size] = dataUrl;
      resolve(dataUrl);
    };

    img.src = ICON_CDN_URL;
  });
}

/**
 * Synchronous shim — returns the CDN URL directly.
 * Used by pwa.ts for the manifest (browsers fetch data URLs lazily).
 */
export function generateCalypsoIcon(_size: number): string {
  // Return the CDN URL directly — the manifest & apple-touch-icon
  // tags accept external URLs just fine. Canvas resizing happens
  // asynchronously via generateCalypsoIconAsync for the preview.
  return ICON_CDN_URL;
}

export { ICON_CDN_URL };
