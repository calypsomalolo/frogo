export type ScanCorner = { x: number; y: number };
export type ScanPage = {
  id: string;
  blob: Blob;
  corners: [ScanCorner, ScanCorner, ScanCorner, ScanCorner];
  rotation: 0 | 90 | 180 | 270;
  colorMode: 'color' | 'grayscale';
  contrast: number;
  glareDetected: boolean;
  /** The un-cropped camera frame, so a corner nudge can be re-cropped without a retake. */
  original?: Blob;
};

type PdfImage = { bytes: Uint8Array; width: number; height: number };

const encoder = new TextEncoder();
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(async (blob) => {
      if (!blob) {
        reject(new Error('Could not prepare this scanned page.'));
        return;
      }
      resolve(new Uint8Array(await blob.arrayBuffer()));
    }, 'image/jpeg', 0.78);
  });
}

async function canvasToJpegImage(image: HTMLImageElement): Promise<Uint8Array> {
  const canvas = document.createElement('canvas');
  canvas.width = image.naturalWidth;
  canvas.height = image.naturalHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas processing is unavailable.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, canvas.width, canvas.height);
  context.drawImage(image, 0, 0);
  return canvasToJpeg(canvas);
}

async function loadImage(blob: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(blob);
  try {
    return await new Promise((resolve, reject) => {
      const image = new Image();
      image.onload = () => resolve(image);
      image.onerror = () => reject(new Error('Could not read this scanned page.'));
      image.src = url;
    });
  } finally {
    URL.revokeObjectURL(url);
  }
}

function transformTriangle(
  context: CanvasRenderingContext2D,
  source: ScanCorner[],
  target: ScanCorner[],
  image: HTMLImageElement,
) {
  const [p0, p1, p2] = source;
  const [q0, q1, q2] = target;
  const determinant = p0.x * (p1.y - p2.y) + p1.x * (p2.y - p0.y) + p2.x * (p0.y - p1.y);
  if (Math.abs(determinant) < 0.0001) return;
  const a = (q0.x * (p1.y - p2.y) + q1.x * (p2.y - p0.y) + q2.x * (p0.y - p1.y)) / determinant;
  const c = (q0.x * (p2.x - p1.x) + q1.x * (p0.x - p2.x) + q2.x * (p1.x - p0.x)) / determinant;
  const e = (q0.x * (p1.x * p2.y - p2.x * p1.y) + q1.x * (p2.x * p0.y - p0.x * p2.y) + q2.x * (p0.x * p1.y - p1.x * p0.y)) / determinant;
  const b = (q0.y * (p1.y - p2.y) + q1.y * (p2.y - p0.y) + q2.y * (p0.y - p1.y)) / determinant;
  const d = (q0.y * (p2.x - p1.x) + q1.y * (p0.x - p2.x) + q2.y * (p1.x - p0.x)) / determinant;
  const f = (q0.y * (p1.x * p2.y - p2.x * p1.y) + q1.y * (p2.x * p0.y - p0.x * p2.y) + q2.y * (p0.x * p1.y - p1.x * p0.y)) / determinant;

  context.save();
  context.beginPath();
  context.moveTo(q0.x, q0.y);
  context.lineTo(q1.x, q1.y);
  context.lineTo(q2.x, q2.y);
  context.closePath();
  context.clip();
  context.transform(a, b, c, d, e, f);
  context.drawImage(image, 0, 0);
  context.restore();
}

function applyTone(canvas: HTMLCanvasElement, colorMode: ScanPage['colorMode'], contrast: number) {
  const context = canvas.getContext('2d');
  if (!context) return;
  const image = context.getImageData(0, 0, canvas.width, canvas.height);
  const contrastFactor = Math.max(0.5, Math.min(1.9, contrast / 100));
  for (let index = 0; index < image.data.length; index += 4) {
    let red = image.data[index];
    let green = image.data[index + 1];
    let blue = image.data[index + 2];
    if (colorMode === 'grayscale') {
      const gray = red * 0.299 + green * 0.587 + blue * 0.114;
      red = gray;
      green = gray;
      blue = gray;
    }
    image.data[index] = Math.max(0, Math.min(255, (red - 128) * contrastFactor + 128));
    image.data[index + 1] = Math.max(0, Math.min(255, (green - 128) * contrastFactor + 128));
    image.data[index + 2] = Math.max(0, Math.min(255, (blue - 128) * contrastFactor + 128));
  }
  context.putImageData(image, 0, 0);
}

function rotateCanvas(source: HTMLCanvasElement, rotation: ScanPage['rotation']) {
  if (rotation === 0) return source;
  const vertical = rotation === 90 || rotation === 270;
  const output = document.createElement('canvas');
  output.width = vertical ? source.height : source.width;
  output.height = vertical ? source.width : source.height;
  const context = output.getContext('2d');
  if (!context) throw new Error('Canvas rotation is unavailable.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, output.width, output.height);
  if (rotation === 90) {
    context.translate(output.width, 0);
    context.rotate(Math.PI / 2);
  } else if (rotation === 180) {
    context.translate(output.width, output.height);
    context.rotate(Math.PI);
  } else {
    context.translate(0, output.height);
    context.rotate(-Math.PI / 2);
  }
  context.drawImage(source, 0, 0);
  return output;
}

/** A full-frame quad (0,0)-(1,1) means the page is already rectified. */
function isFullFrame(page: ScanPage) {
  return page.corners.every((corner, index) => {
    const expected = index === 0 || index === 3 ? 0 : 1;
    const expectedY = index === 0 || index === 1 ? 0 : 1;
    return Math.abs(corner.x - expected) < 0.005 && Math.abs(corner.y - expectedY) < 0.005;
  });
}

async function renderPage(page: ScanPage): Promise<PdfImage> {
  const image = await loadImage(page.blob);
  if (isFullFrame(page) && page.rotation === 0 && page.colorMode === 'color') {
    // Already cropped and enhanced at capture time: re-warping would soften it.
    return { bytes: await canvasToJpegImage(image), width: image.naturalWidth, height: image.naturalHeight };
  }
  const points = page.corners.map((corner) => ({ x: corner.x * image.naturalWidth, y: corner.y * image.naturalHeight }));
  const top = Math.hypot(points[1].x - points[0].x, points[1].y - points[0].y);
  const bottom = Math.hypot(points[2].x - points[3].x, points[2].y - points[3].y);
  const left = Math.hypot(points[3].x - points[0].x, points[3].y - points[0].y);
  const right = Math.hypot(points[2].x - points[1].x, points[2].y - points[1].y);
  const targetWidth = Math.max(640, Math.min(1600, Math.round(Math.max(top, bottom))));
  const targetHeight = Math.max(640, Math.min(2200, Math.round(Math.max(left, right))));
  const canvas = document.createElement('canvas');
  canvas.width = targetWidth;
  canvas.height = targetHeight;
  const context = canvas.getContext('2d');
  if (!context) throw new Error('Canvas processing is unavailable.');
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, targetWidth, targetHeight);
  const destination = [
    { x: 0, y: 0 },
    { x: targetWidth, y: 0 },
    { x: targetWidth, y: targetHeight },
    { x: 0, y: targetHeight },
  ];
  transformTriangle(context, [points[0], points[1], points[2]], [destination[0], destination[1], destination[2]], image);
  transformTriangle(context, [points[0], points[2], points[3]], [destination[0], destination[2], destination[3]], image);
  applyTone(canvas, page.colorMode, page.contrast);
  const rotated = rotateCanvas(canvas, page.rotation);
  return { bytes: await canvasToJpeg(rotated), width: rotated.width, height: rotated.height };
}

function buildPdf(pages: PdfImage[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  const write = (value: string) => parts.push(encoder.encode(value));
  const writeBytes = (value: Uint8Array) => parts.push(value);
  write('%PDF-1.4\n');
  const offset = () => parts.reduce((total, part) => total + part.length, 0);
  const object = (body: Uint8Array[]) => {
    offsets.push(offset());
    write(`${offsets.length} 0 obj\n`);
    body.forEach(writeBytes);
    write('\nendobj\n');
  };
  const pageRefs = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ');
  object([encoder.encode('<</Type/Catalog/Pages 2 0 R>>')]);
  object([encoder.encode(`<</Type/Pages/Kids[${pageRefs}]/Count ${pages.length}>>`)]);
  pages.forEach((page, index) => {
    const pageNumber = 3 + index * 3;
    const contentNumber = pageNumber + 1;
    const imageNumber = pageNumber + 2;
    const scale = Math.min(PAGE_WIDTH / page.width, PAGE_HEIGHT / page.height);
    const width = page.width * scale;
    const height = page.height * scale;
    const x = (PAGE_WIDTH - width) / 2;
    const y = (PAGE_HEIGHT - height) / 2;
    object([encoder.encode(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}]/Contents ${contentNumber} 0 R/Resources<</XObject<</Im0 ${imageNumber} 0 R>>>>>>`)]);
    const content = encoder.encode(`q ${width} 0 0 ${height} ${x} ${y} cm /Im0 Do Q`);
    object([encoder.encode(`<</Length ${content.length}>>stream\n`), content, encoder.encode('\nendstream')]);
    object([encoder.encode(`<</Type/XObject/Subtype/Image/Width ${page.width}/Height ${page.height}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${page.bytes.length}>>stream\n`), page.bytes, encoder.encode('\nendstream')]);
  });
  const xrefOffset = offset();
  write(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`);
  offsets.forEach((item) => write(`${String(item).padStart(10, '0')} 00000 n \n`));
  write(`trailer\n<</Size ${offsets.length + 1}/Root 1 0 R>>\nstartxref\n${xrefOffset}\n%%EOF\n`);
  const result = new Uint8Array(parts.reduce((total, part) => total + part.length, 0));
  let position = 0;
  parts.forEach((part) => { result.set(part, position); position += part.length; });
  return result;
}

export function safePdfFileName(value: string) {
  const base = value.trim().replace(/\.pdf$/i, '').replace(/[^a-z0-9._-]+/gi, '-').replace(/^-+|-+$/g, '');
  return `${base || 'frogo-compliance-scan'}.pdf`;
}

export async function createScannedPdfFile(pages: ScanPage[], fileName: string): Promise<File> {
  if (pages.length === 0) throw new Error('Add at least one page before creating the PDF.');
  const prepared = await Promise.all(pages.map(renderPage));
  const bytes = buildPdf(prepared);
  const buffer = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
  return new File([buffer], safePdfFileName(fileName), { type: 'application/pdf' });
}
