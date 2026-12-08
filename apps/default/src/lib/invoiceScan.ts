import type { ScanCorner, ScanPage } from '@/lib/documentScanPdf';

/**
 * Document scanning helpers for invoice capture.
 *
 * Runs entirely in the browser: there is no native iOS target in this app, so
 * Apple VisionKit is not reachable. These are the two halves that make a web
 * scanner feel like the iPhone Notes scanner:
 *   1. detectDocumentCorners - finds the sheet of paper in a single camera frame.
 *   2. buildScanPage - rectifies the quad into a flat page and enhances it.
 */

export type Quad = [ScanCorner, ScanCorner, ScanCorner, ScanCorner];

const FULL_QUAD = (): Quad => [
  { x: 0.02, y: 0.02 },
  { x: 0.98, y: 0.02 },
  { x: 0.98, y: 0.98 },
  { x: 0.02, y: 0.98 },
];

export function fullFrameQuad(): Quad {
  return FULL_QUAD();
}

type Luma = { data: Uint8ClampedArray; width: number; height: number };

const ANALYSIS_SIZE = 200;

function toLuma(source: HTMLVideoElement | HTMLImageElement, maxSize: number): Luma | null {
  const sourceWidth = source instanceof HTMLVideoElement ? source.videoWidth : source.naturalWidth;
  const sourceHeight = source instanceof HTMLVideoElement ? source.videoHeight : source.naturalHeight;
  if (!sourceWidth || !sourceHeight) return null;
  const scale = Math.min(1, maxSize / Math.max(sourceWidth, sourceHeight));
  const width = Math.max(1, Math.round(sourceWidth * scale));
  const height = Math.max(1, Math.round(sourceHeight * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(source, 0, 0, width, height);
  const rgba = context.getImageData(0, 0, width, height).data;
  const luma = new Uint8ClampedArray(width * height);
  for (let index = 0, pixel = 0; index < rgba.length; index += 4, pixel += 1) {
    luma[pixel] = (rgba[index] * 299 + rgba[index + 1] * 587 + rgba[index + 2] * 114) / 1000;
  }
  return { data: luma, width, height };
}

/** Box blur that keeps weak and strong edge responses continuous (poor man's Gaussian). */
function boxBlur(frame: Luma, radius: number): Uint8ClampedArray {
  const { width, height, data } = frame;
  const horizontal = new Uint8ClampedArray(width * height);
  for (let y = 0; y < height; y += 1) {
    let sum = 0;
    let count = 0;
    for (let x = -radius; x <= radius; x += 1) {
      const clamped = Math.min(width - 1, Math.max(0, x));
      sum += data[y * width + clamped];
      count += 1;
    }
    for (let x = 0; x < width; x += 1) {
      horizontal[y * width + x] = sum / count;
      const outgoing = Math.min(width - 1, Math.max(0, x - radius));
      const incoming = Math.min(width - 1, Math.max(0, x + radius + 1));
      sum += data[y * width + incoming] - data[y * width + outgoing];
    }
  }
  const output = new Uint8ClampedArray(width * height);
  for (let x = 0; x < width; x += 1) {
    let sum = 0;
    let count = 0;
    for (let y = -radius; y <= radius; y += 1) {
      const clamped = Math.min(height - 1, Math.max(0, y));
      sum += horizontal[clamped * width + x];
      count += 1;
    }
    for (let y = 0; y < height; y += 1) {
      output[y * width + x] = sum / count;
      const outgoing = Math.min(height - 1, Math.max(0, y - radius));
      const incoming = Math.min(height - 1, Math.max(0, y + radius + 1));
      sum += horizontal[incoming * width + x] - horizontal[outgoing * width + x];
    }
  }
  return output;
}

type EdgeMap = { gx: Float32Array; gy: Float32Array; width: number; height: number };

function sobel(data: Uint8ClampedArray, width: number, height: number): EdgeMap {
  const gx = new Float32Array(width * height);
  const gy = new Float32Array(width * height);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const at = (dx: number, dy: number) => data[(y + dy) * width + (x + dx)];
      gx[y * width + x] =
        -at(-1, -1) - 2 * at(-1, 0) - at(-1, 1) + at(1, -1) + 2 * at(1, 0) + at(1, 1);
      gy[y * width + x] =
        -at(-1, -1) - 2 * at(0, -1) - at(1, -1) + at(-1, 1) + 2 * at(0, 1) + at(1, 1);
    }
  }
  return { gx, gy, width, height };
}

type Line = { point: ScanCorner; direction: ScanCorner; votes: number };

function distanceToLine(line: Line, point: ScanCorner) {
  const { point: origin, direction } = line;
  return Math.abs(direction.x * (point.y - origin.y) - direction.y * (point.x - origin.x));
}

/**
 * Collects the straight, strong lines of the frame with a coarse Hough
 * accumulator. Each vote carries its direction, so a peak in the accumulator
 * is the average direction of the edge pixels that voted for it.
 */
function collectLines(edges: EdgeMap): Line[] {
  const { gx, gy, width, height } = edges;
  const magnitudes = new Float32Array(width * height);
  let peak = 0;
  for (let index = 0; index < gx.length; index += 1) {
    const value = Math.hypot(gx[index], gy[index]);
    magnitudes[index] = value;
    if (value > peak) peak = value;
  }
  if (peak < 30) return [];
  // A low threshold keeps the faint side of a page in a shadow; the vote count
  // and the extent check later throw away noise.
  const threshold = Math.max(26, peak * 0.22);

  const bins = 360;
  const maxRho = Math.hypot(width, height);
  const rhoStep = 1.5;
  const rhoBins = Math.ceil(maxRho / rhoStep) + 1;
  const accumulator = new Float32Array(bins * rhoBins);
  const cos = new Float32Array(bins);
  const sin = new Float32Array(bins);
  for (let bin = 0; bin < bins; bin += 1) {
    const theta = (bin * Math.PI) / bins;
    cos[bin] = Math.cos(theta);
    sin[bin] = Math.sin(theta);
  }

  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const index = y * width + x;
      if (magnitudes[index] < threshold) continue;
      // An edge's gradient points across it, so the line runs at gradient + 90 degrees.
      const theta = (Math.atan2(gy[index], gx[index]) * 180) / Math.PI + 90;
      let normalised = theta % 180;
      if (normalised < 0) normalised += 180;
      const bin = Math.min(bins - 1, Math.floor((normalised * bins) / 180));
      const rho = x * cos[bin] + y * sin[bin];
      const rhoIndex = Math.round(rho / rhoStep);
      if (rhoIndex < 0 || rhoIndex >= rhoBins) continue;
      accumulator[bin * rhoBins + rhoIndex] += Math.min(1, magnitudes[index] / (peak || 1)) * 4 + 1;
    }
  }

  type Raw = { bin: number; rhoIndex: number; value: number };
  const raw: Raw[] = [];
  for (let bin = 0; bin < bins; bin += 1) {
    for (let rhoIndex = 1; rhoIndex < rhoBins - 1; rhoIndex += 1) {
      const value = accumulator[bin * rhoBins + rhoIndex];
      if (value <= 0) continue;
      const left = accumulator[((bin + bins - 1) % bins) * rhoBins + rhoIndex];
      const right = accumulator[((bin + 1) % bins) * rhoBins + rhoIndex];
      const down = accumulator[bin * rhoBins + rhoIndex - 1];
      const up = accumulator[bin * rhoBins + rhoIndex + 1];
      if (value >= left && value >= right && value >= down && value >= up) raw.push({ bin, rhoIndex, value });
    }
  }
  raw.sort((a, b) => b.value - a.value);

  const lines: Line[] = [];
  for (const candidate of raw) {
    const theta = ((candidate.bin + 0.5) * Math.PI) / bins;
    const rho = candidate.rhoIndex * rhoStep;
    const direction = { x: -Math.sin(theta), y: Math.cos(theta) };
    const origin = { x: rho * Math.cos(theta), y: rho * Math.sin(theta) };
    // The sheet's long edge is at most half the diagonal, so a real border line
    // only collects a small share of the image's strongest gradients.
    if (candidate.value < width * 0.55) continue;
    const line: Line = { point: origin, direction, votes: candidate.value };
    // The origin can sit outside the frame; move it onto the visible segment.
    const projected = projectOntoFrame(line, width, height);
    if (!projected) continue;
    line.point = projected.point;
    if (!lines.every((other) => distanceToLine(other, projected.point) > Math.max(width, height) * 0.05)) continue;
    lines.push(line);
    if (lines.length >= 14) break;
  }
  return lines;
}

/** Clips a line to the frame and returns its visible origin and length. */
function projectOntoFrame(line: Line, width: number, height: number) {
  const { point, direction } = line;
  const candidates: { t: number; point: ScanCorner }[] = [];
  const push = (t: number) => {
    const x = point.x + direction.x * t;
    const y = point.y + direction.y * t;
    if (x < -1 || x > width + 1 || y < -1 || y > height + 1) return;
    candidates.push({ t, point: { x, y } });
  };
  if (Math.abs(direction.x) > 1e-6) {
    push((0 - point.x) / direction.x);
    push((width - point.x) / direction.x);
  }
  if (Math.abs(direction.y) > 1e-6) {
    push((0 - point.y) / direction.y);
    push((height - point.y) / direction.y);
  }
  if (candidates.length < 2) return null;
  candidates.sort((a, b) => a.t - b.t);
  const start = candidates[0];
  const end = candidates[candidates.length - 1];
  const length = Math.hypot(end.point.x - start.point.x, end.point.y - start.point.y);
  if (length < Math.min(width, height) * 0.12) return null;
  return { point: start.point, end: end.point, length };
}

function intersectLines(a: Line, b: Line): ScanCorner | null {
  const det = a.direction.x * b.direction.y - a.direction.y * b.direction.x;
  if (Math.abs(det) < 0.08) return null;
  const dx = b.point.x - a.point.x;
  const dy = b.point.y - a.point.y;
  const t = (dx * b.direction.y - dy * b.direction.x) / det;
  return { x: a.point.x + a.direction.x * t, y: a.point.y + a.direction.y * t };
}

function quadArea(points: ScanCorner[]) {
  return Math.abs(
    points.reduce((sum, point, index) => {
      const next = points[(index + 1) % 4];
      return sum + (point.x * next.y - next.x * point.y);
    }, 0) / 2,
  );
}

/** Corners ordered top-left, top-right, bottom-right, bottom-left. */
function orderQuad(points: ScanCorner[]): Quad {
  const bySum = points.slice().sort((a, b) => a.x + a.y - (b.x + b.y));
  const tl = bySum[0];
  const br = bySum[3];
  const rest = [bySum[1], bySum[2]];
  const tr = rest[0].x >= rest[1].x ? rest[0] : rest[1];
  const bl = rest[0].x >= rest[1].x ? rest[1] : rest[0];
  return [tl, tr, br, bl];
}

/** Builds a quad from the intersection grid of up to four border lines. */
function quadFromLines(horizontals: Line[], verticals: Line[], width: number, height: number): Quad | null {
  if (horizontals.length < 2 || verticals.length < 2) return null;
  const tops = horizontals.slice().sort((a, b) => a.point.y - b.point.y);
  const top = tops[0];
  const bottom = tops[tops.length - 1];
  const verticalOrder = verticals.slice().sort((a, b) => a.point.x - b.point.x);
  const left = verticalOrder[0];
  const right = verticalOrder[verticalOrder.length - 1];
  const corners = [
    intersectLines(top, left),
    intersectLines(top, right),
    intersectLines(bottom, right),
    intersectLines(bottom, left),
  ];
  if (corners.some((corner) => corner === null)) return null;
  const quad = orderQuad(corners as ScanCorner[]);
  const paddingX = width * 0.02;
  const paddingY = height * 0.02;
  const inside = quad.every(
    (corner) =>
      corner.x > -paddingX &&
      corner.x < width + paddingX &&
      corner.y > -paddingY &&
      corner.y < height + paddingY,
  );
  if (!inside) return null;
  const area = quadArea(quad);
  if (area < width * height * 0.08 || area > width * height * 0.995) return null;
  const sides = [
    Math.hypot(quad[1].x - quad[0].x, quad[1].y - quad[0].y),
    Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y),
    Math.hypot(quad[3].x - quad[2].x, quad[3].y - quad[2].y),
    Math.hypot(quad[0].x - quad[3].x, quad[0].y - quad[3].y),
  ];
  const smallest = Math.min(...sides);
  if (smallest < Math.min(width, height) * 0.15) return null;
  // A page photographed normally is between roughly 1:1 and 1:2.2 in aspect.
  if (Math.max(...sides) / smallest > 2.6) return null;
  return quad;
}

/**
 * Finds the invoice sheet in a camera frame. Returns null when no confident
 * quadrilateral was found, so the caller can keep the previous suggestion and
 * the shutter still captures the whole frame.
 *
 * The result is normalised to the camera image (0 to 1), not to the element on
 * screen, so the caller maps it through the drawn video rectangle.
 */
export function detectDocumentCorners(
  source: HTMLVideoElement | HTMLImageElement,
): Quad | null {
  const frame = toLuma(source, ANALYSIS_SIZE);
  if (!frame) return null;
  const smoothed = boxBlur(frame, 1);
  const edges = sobel(smoothed, frame.width, frame.height);
  const lines = collectLines(edges);
  if (lines.length < 4) return null;

  const horizontal: Line[] = [];
  const vertical: Line[] = [];
  lines.forEach((line) => {
    const dx = Math.abs(line.direction.x);
    const dy = Math.abs(line.direction.y);
    if (dx > dy * 2.2) horizontal.push(line);
    else if (dy > dx * 2.2) vertical.push(line);
  });
  if (horizontal.length > 4) horizontal.length = 4;
  if (vertical.length > 4) vertical.length = 4;

  const quad = quadFromLines(horizontal, vertical, frame.width, frame.height);
  if (!quad) return null;
  const normalised = quad.map((corner) => ({
    x: Math.min(1, Math.max(0, corner.x / frame.width)),
    y: Math.min(1, Math.max(0, corner.y / frame.height)),
  })) as Quad;
  return normalised;
}

type ToneOptions = { colorMode: 'color' | 'grayscale'; contrast: number; sharpen: boolean };

function enhance(canvas: HTMLCanvasElement, options: ToneOptions) {
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const contrastFactor = Math.max(0.6, Math.min(2.1, options.contrast / 100));
  const width = canvas.width;

  // Local illumination estimate: a low-resolution copy stretched back up gives
  // the paper tone, so removing it flattens phone-camera shadows and glare.
  const smallWidth = Math.max(8, Math.round(width / 16));
  const smallHeight = Math.max(8, Math.round(canvas.height / 16));
  const small = document.createElement('canvas');
  small.width = smallWidth;
  small.height = smallHeight;
  const smallContext = small.getContext('2d', { willReadFrequently: true });
  let illumination: Float32Array | null = null;
  if (smallContext) {
    smallContext.drawImage(canvas, 0, 0, smallWidth, smallHeight);
    const raw = smallContext.getImageData(0, 0, smallWidth, smallHeight).data;
    const blurCanvas = document.createElement('canvas');
    blurCanvas.width = smallWidth;
    blurCanvas.height = smallHeight;
    const blurContext = blurCanvas.getContext('2d');
    const source = blurContext ? blurCanvas : small;
    if (blurContext) {
      blurContext.filter = 'blur(3px)';
      blurContext.drawImage(small, 0, 0);
    }
    const smoothed = source.getContext('2d', { willReadFrequently: true })?.getImageData(0, 0, smallWidth, smallHeight).data ?? raw;
    illumination = new Float32Array(smallWidth * smallHeight);
    for (let pixel = 0; pixel < illumination.length; pixel += 1) {
      const offset = pixel * 4;
      illumination[pixel] = (smoothed[offset] * 299 + smoothed[offset + 1] * 587 + smoothed[offset + 2] * 114) / 1000;
    }
  }

  for (let y = 0; y < canvas.height; y += 1) {
    const smallY = Math.min(smallHeight - 1, Math.floor((y / canvas.height) * smallHeight));
    for (let x = 0; x < width; x += 1) {
      const offset = (y * width + x) * 4;
      let red = data[offset];
      let green = data[offset + 1];
      let blue = data[offset + 2];
      if (illumination) {
        const smallX = Math.min(smallWidth - 1, Math.floor((x / width) * smallWidth));
        const background = illumination[smallY * smallWidth + smallX];
        // Pull everything toward white by the local background level. Keeps
        // contrast on the ink while the paper reads as paper.
        const gain = Math.min(1.35, Math.max(0.75, 232 / Math.max(30, background)));
        red *= gain;
        green *= gain;
        blue *= gain;
      }
      if (options.colorMode === 'grayscale') {
        const gray = red * 0.299 + green * 0.587 + blue * 0.114;
        red = gray;
        green = gray;
        blue = gray;
      }
      data[offset] = Math.max(0, Math.min(255, (red - 128) * contrastFactor + 138));
      data[offset + 1] = Math.max(0, Math.min(255, (green - 128) * contrastFactor + 138));
      data[offset + 2] = Math.max(0, Math.min(255, (blue - 128) * contrastFactor + 138));
    }
  }

  if (options.sharpen) {
    const source = new Uint8ClampedArray(data);
    for (let y = 1; y < canvas.height - 1; y += 1) {
      for (let x = 1; x < width - 1; x += 1) {
        const offset = (y * width + x) * 4;
        for (let channel = 0; channel < 3; channel += 1) {
          const centre = source[offset + channel];
          const around =
            source[offset - 4 + channel] +
            source[offset + 4 + channel] +
            source[offset - width * 4 + channel] +
            source[offset + width * 4 + channel];
          data[offset + channel] = Math.max(0, Math.min(255, centre * 1.7 - around * 0.175));
        }
      }
    }
  }

  context.putImageData(image, 0, 0);
}

function loadImage(blob: Blob): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('This page could not be read.'));
    };
    image.src = url;
  });
}

type SourcePoint = { x: number; y: number };

/**
 * The homography that maps each of the four page corners onto its place in the
 * photo, returned as (a,b,c,d,e,f,g,h): x = (a u + b v + c) / (g u + h v + 1).
 */
function squareToQuad(points: SourcePoint[]) {
  const [p0, p1, p2, p3] = points;
  const sx = p0.x - p1.x + p2.x - p3.x;
  const sy = p0.y - p1.y + p2.y - p3.y;
  const dx1 = p1.x - p2.x;
  const dx2 = p3.x - p2.x;
  const dy1 = p1.y - p2.y;
  const dy2 = p3.y - p2.y;
  const den = dx1 * dy2 - dx2 * dy1;
  const g = den === 0 ? 0 : (sx * dy2 - dx2 * sy) / den;
  const h = den === 0 ? 0 : (dx1 * sy - sx * dy1) / den;
  return {
    a: p1.x - p0.x + g * p1.x,
    b: p3.x - p0.x + h * p3.x,
    c: p0.x,
    d: p1.y - p0.y + g * p1.y,
    e: p3.y - p0.y + h * p3.y,
    f: p0.y,
    g,
    h,
  };
}

/**
 * True projective rectification. The page is walked one output pixel at a time
 * and each pixel is read from the matching spot of the photo, so a sheet
 * photographed at an angle comes back square instead of sheared.
 */
function warpQuad(
  image: HTMLImageElement,
  quad: ScanCorner[],
  targetWidth: number,
  targetHeight: number,
) {
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new Error('This browser cannot process the scan.');

  const imageWidth = image.naturalWidth;
  const imageHeight = image.naturalHeight;
  const sourceCanvas = document.createElement('canvas');
  sourceCanvas.width = imageWidth;
  sourceCanvas.height = imageHeight;
  const sourceContext = sourceCanvas.getContext('2d', { willReadFrequently: true });
  if (!sourceContext) throw new Error('This browser cannot process the scan.');
  sourceContext.drawImage(image, 0, 0, imageWidth, imageHeight);

  const map = squareToQuad(quad.map((corner) => ({
    x: corner.x * imageWidth,
    y: corner.y * imageHeight,
  })));
  const output = context.createImageData(targetWidth, targetHeight);
  const pixels = output.data;

  // Photo rows are read in bands around the one being filled, so a full
  // resolution photo never has to sit in memory as raw RGBA.
  const band = 64;
  let loadedFrom = -1;
  let loadedTo = -1;
  let bandPixels: Uint8ClampedArray | null = null;

  const rowAt = (row: number) => {
    if (!bandPixels || row < loadedFrom || row >= loadedTo) {
      loadedFrom = Math.max(0, row - band);
      loadedTo = Math.min(imageHeight, row + band + 1);
      bandPixels = sourceContext.getImageData(0, loadedFrom, imageWidth, loadedTo - loadedFrom).data;
    }
    return bandPixels;
  };

  for (let y = 0; y < targetHeight; y += 1) {
    const v = targetHeight <= 1 ? 0 : y / (targetHeight - 1);
    for (let x = 0; x < targetWidth; x += 1) {
      const u = targetWidth <= 1 ? 0 : x / (targetWidth - 1);
      const divisor = map.g * u + map.h * v + 1 || 1;
      const sourceX = Math.min(imageWidth - 1, Math.max(0, Math.round((map.a * u + map.b * v + map.c) / divisor)));
      const sourceY = Math.min(imageHeight - 1, Math.max(0, Math.round((map.d * u + map.e * v + map.f) / divisor)));
      const bandData = rowAt(sourceY);
      const from = ((sourceY - loadedFrom) * imageWidth + sourceX) * 4;
      const to = (y * targetWidth + x) * 4;
      pixels[to] = bandData[from];
      pixels[to + 1] = bandData[from + 1];
      pixels[to + 2] = bandData[from + 2];
      pixels[to + 3] = 255;
    }
  }

  context.putImageData(output, 0, 0);
  return canvas;
}

/** Rectifies the quad into a flat, upright page and enhances it. */
export async function buildScanPage(
  id: string,
  blob: Blob,
  quad: Quad,
  options: { colorMode?: 'color' | 'grayscale'; contrast?: number; enhance?: boolean } = {},
): Promise<ScanPage> {
  const image = await loadImage(blob);
  const selected: Quad = quad.map((corner) => {
    const x = Math.min(1, Math.max(0, corner.x));
    const y = Math.min(1, Math.max(0, corner.y));
    return { x, y };
  }) as Quad;
  const width = selected.map((corner) => corner.x * image.naturalWidth);
  const height = selected.map((corner) => corner.y * image.naturalHeight);
  const top = Math.hypot(width[1] - width[0], height[1] - height[0]);
  const bottom = Math.hypot(width[2] - width[3], height[2] - height[3]);
  const left = Math.hypot(width[3] - width[0], height[3] - height[0]);
  const right = Math.hypot(width[2] - width[1], height[2] - height[1]);
  if (Math.max(top, bottom, left, right) < 40) {
    throw new Error('The crop is too small. Drag the corners out and try again.');
  }
  const targetHeight = Math.max(700, Math.min(2200, Math.round(Math.max(left, right))));
  // Keep the sheet's own proportions, but never let one side run away.
  const ratio = (top + bottom) / Math.max(1, left + right);
  const targetWidth = Math.max(520, Math.min(1700, Math.round(targetHeight * ratio)));

  const canvas = warpQuad(image, selected, targetWidth, targetHeight);

  enhance(canvas, {
    colorMode: options.colorMode ?? 'color',
    contrast: options.contrast ?? 112,
    sharpen: options.enhance ?? true,
  });

  const flattened = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.9));
  if (!flattened) throw new Error('This page could not be finished.');
  const uniqueId = id || (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : String(Date.now()));

  return {
    id: uniqueId,
    blob: flattened,
    corners: [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 1, y: 1 },
      { x: 0, y: 1 },
    ],
    rotation: 0,
    colorMode: options.colorMode ?? 'color',
    contrast: options.contrast ?? 112,
    glareDetected: false,
    original: blob,
  };
}
