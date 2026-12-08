type PdfImage = { bytes: Uint8Array; width: number; height: number };

const encoder = new TextEncoder();
const PAGE_WIDTH = 612;
const PAGE_HEIGHT = 792;

function canvasToJpeg(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        reject(new Error('Could not prepare scanned page.'));
        return;
      }
      blob.arrayBuffer().then((buffer) => resolve(new Uint8Array(buffer))).catch(() => reject(new Error('Could not prepare scanned page.')));
    }, 'image/jpeg', 0.92);
  });
}

function loadImage(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => reject(new Error('Could not read scanned page.'));
    image.src = dataUrl;
  });
}

async function preparePage(dataUrl: string): Promise<PdfImage> {
  const image = await loadImage(dataUrl);
  const source = document.createElement('canvas');
  source.width = image.naturalWidth;
  source.height = image.naturalHeight;
  const sourceContext = source.getContext('2d');
  if (!sourceContext) throw new Error('Canvas is unavailable for scanned page preparation.');
  sourceContext.drawImage(image, 0, 0);
  const pixels = sourceContext.getImageData(0, 0, source.width, source.height).data;
  let minX = source.width;
  let minY = source.height;
  let maxX = -1;
  let maxY = -1;
  const step = Math.max(1, Math.floor(Math.min(source.width, source.height) / 500));
  for (let y = 0; y < source.height; y += step) {
    for (let x = 0; x < source.width; x += step) {
      const index = (y * source.width + x) * 4;
      const brightness = (pixels[index] + pixels[index + 1] + pixels[index + 2]) / 3;
      if (brightness < 245) {
        minX = Math.min(minX, x);
        minY = Math.min(minY, y);
        maxX = Math.max(maxX, x);
        maxY = Math.max(maxY, y);
      }
    }
  }
  const padding = Math.round(Math.min(source.width, source.height) * 0.03);
  const cropX = maxX >= 0 ? Math.max(0, minX - padding) : 0;
  const cropY = maxY >= 0 ? Math.max(0, minY - padding) : 0;
  const cropRight = maxX >= 0 ? Math.min(source.width, maxX + padding) : source.width;
  const cropBottom = maxY >= 0 ? Math.min(source.height, maxY + padding) : source.height;
  const cropped = document.createElement('canvas');
  cropped.width = Math.max(1, cropRight - cropX);
  cropped.height = Math.max(1, cropBottom - cropY);
  const croppedContext = cropped.getContext('2d');
  if (!croppedContext) throw new Error('Canvas is unavailable for scanned page preparation.');
  croppedContext.fillStyle = '#ffffff';
  croppedContext.fillRect(0, 0, cropped.width, cropped.height);
  croppedContext.drawImage(source, cropX, cropY, cropped.width, cropped.height, 0, 0, cropped.width, cropped.height);
  return { bytes: await canvasToJpeg(cropped), width: cropped.width, height: cropped.height };
}

function buildPdf(pages: PdfImage[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  const write = (value: string) => parts.push(encoder.encode(value));
  const writeBytes = (value: Uint8Array) => parts.push(value);
  const offset = () => parts.reduce((total, part) => total + part.length, 0);
  const object = (body: Uint8Array[]) => {
    offsets.push(offset());
    write(`${offsets.length} 0 obj\n`);
    body.forEach(writeBytes);
    write('\nendobj\n');
  };
  const pageRefs = pages.map((_, index) => `${3 + index * 3} 0 R`).join(' ');
  object([encoder.encode(`<</Type/Catalog/Pages 2 0 R>>`)]);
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

export async function scanPagesToPdf(pages: string[]): Promise<Blob> {
  if (pages.length === 0) throw new Error('At least one scanned page is required.');
  const prepared = await Promise.all(pages.map(preparePage));
  return new Blob([buildPdf(prepared)], { type: 'application/pdf' });
}
