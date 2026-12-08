/**
 * Pure-JS HTML-to-PDF base64 generator.
 * Renders HTML pages to canvas via SVG foreignObject, then wraps
 * the resulting JPEG images in a minimal valid PDF.
 *
 * Output: base64-encoded PDF string (no data URI prefix).
 */

const PDF_PAGE_W = 612; // 8.5 inches in points
const PDF_PAGE_H = 792; // 11 inches in points
const RENDER_SCALE = 2; // render at 2x for print quality
const RENDER_W = PDF_PAGE_W * RENDER_SCALE; // 1224px
const RENDER_H = PDF_PAGE_H * RENDER_SCALE; // 1584px
const JPEG_QUALITY = 0.92;

const encoder = new TextEncoder();

/** Split HTML at page-break markers into per-page fragments. */
function splitPages(html: string): string[] {
  // Split on page-break-after:always containers
  const marker = /page-break-after:\s*always/;
  const wrapperRe = /<div[^>]*class="[^"]*\b(?:cover|log-wrapper)\b[^"]*"[^>]*>/gi;

  // Strategy: find all wrapper divs and extract their content
  const pages: string[] = [];
  const bodyMatch = html.match(/<body[^>]*>([\s\S]*)<\/body>/i);
  if (!bodyMatch) return [html];

  const bodyHtml = bodyMatch[1];

  // Find all top-level wrapper divs
  const divRegex = /<div\s+class="([^"]*)"[^>]*>([\s\S]*?)<\/div>\s*(?=<div\s+class="|$)/gi;
  // Simpler: split on closing+opening wrapper pattern
  const splitRe = /<\/div>\s*(?=<div class="(?:cover|log-wrapper)")/g;

  const chunks = bodyHtml.split(splitRe);
  for (const chunk of chunks) {
    const trimmed = chunk.trim();
    if (trimmed) {
      pages.push(trimmed + (chunk.endsWith('</div>') ? '' : '</div>'));
    }
  }

  if (pages.length === 0) pages.push(bodyHtml);
  return pages;
}

/** Convert all <img src="..."> to data URIs so SVG foreignObject can render them. */
async function inlineImages(html: string, strict = false): Promise<string> {
  const imgRe = /<img\s+[^>]*src="([^"]*)"[^>]*>/gi;
  const srcs: string[] = [];
  let match: RegExpExecArray | null;
  imgRe.lastIndex = 0;
  while ((match = imgRe.exec(html)) !== null) {
    srcs.push(match[1]);
  }

  if (srcs.length === 0) return html;

  const dataUriMap = new Map<string, string>();

  await Promise.all(
    srcs.map(async (src) => {
      if (dataUriMap.has(src)) return;
      try {
        const res = await fetch(src);
        if (!res.ok) {
          if (strict) throw new Error('An official form page image could not be loaded, so the PDF was not created.');
          return;
        }
        const blob = await res.blob();
        const dataUrl = await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(reader.result as string);
          reader.readAsDataURL(blob);
        });
        dataUriMap.set(src, dataUrl);
      } catch {
        if (strict) throw new Error('An official form page image could not be loaded, so the PDF was not created.');
        // keep original src on failure
      }
    }),
  );

  let result = html;
  for (const [src, dataUri] of dataUriMap) {
    // Escape special regex chars in src
    const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    result = result.replace(new RegExp(escaped, 'g'), dataUri);
  }
  return result;
}

/** Render an HTML fragment to a canvas via SVG foreignObject. */
async function htmlToCanvas(html: string, width: number, height: number): Promise<HTMLCanvasElement> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas 2D context unavailable');

  const styleReset = `
    <style>
      html, body { margin:0; padding:0; width:${width}px; height:${height}px; overflow:hidden; }
      .cover { height:${height}px !important; }
    </style>`;

  const svgString = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <foreignObject width="100%" height="100%">
        <div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;height:${height}px">
          ${styleReset}
          ${html}
        </div>
      </foreignObject>
    </svg>`;

  const svgBlob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(svgBlob);

  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0);
      URL.revokeObjectURL(url);
      resolve(canvas);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('SVG image failed to load'));
    };
    img.src = url;
  });
}

/** Extract JPEG bytes from a canvas. */
async function canvasToJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Uint8Array> {
  return new Promise((resolve) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) { resolve(new Uint8Array()); return; }
        blob.arrayBuffer().then((buf) => resolve(new Uint8Array(buf)));
      },
      'image/jpeg',
      quality,
    );
  });
}

/** Build a minimal valid multi-page PDF from an array of JPEG page images. */
function buildPdfBytes(pages: Uint8Array[], withHeader = false): Uint8Array {
  const N = pages.length;
  const parts: Uint8Array[] = [];
  const objByteOffsets: number[] = [];

  function wr(s: string) { parts.push(encoder.encode(s)); }
  function wrb(b: Uint8Array) { parts.push(b); }
  function offset(): number { return parts.reduce((s, p) => s + p.length, 0); }
  function addObj(body: Uint8Array[]) {
    objByteOffsets.push(offset());
    wr(`${objByteOffsets.length} 0 obj\n`);
    for (const b of body) wrb(b);
    wr('\nendobj\n');
  }

  if (withHeader) wr('%PDF-1.4\n');

  // Object 1: Catalog
  const kidsRefs: string[] = [];
  for (let i = 0; i < N; i++) {
    const pageNum = 3 + i * 3;
    kidsRefs.push(`${pageNum} 0 R`);
  }
  addObj([encoder.encode(`<</Type/Catalog/Pages 2 0 R>>`)]);

  // Object 2: Pages
  addObj([encoder.encode(`<</Type/Pages/Kids[${kidsRefs.join(' ')}]/Count ${N}/MediaBox[0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}]>>`)]);

  // Page objects, content streams, image XObjects
  for (let i = 0; i < N; i++) {
    const pageNum = 3 + i * 3;
    const contentNum = pageNum + 1;
    const imageNum = pageNum + 2;

    // Page
    addObj([encoder.encode(
      `<</Type/Page/Parent 2 0 R/MediaBox[0 0 ${PDF_PAGE_W} ${PDF_PAGE_H}]/Contents ${contentNum} 0 R/Resources<</XObject<</Im0 ${imageNum} 0 R>>>>>>`,
    )]);

    // Content stream
    const contentStr = `q ${PDF_PAGE_W} 0 0 ${PDF_PAGE_H} 0 0 cm /Im0 Do Q`;
    const contentBytes = encoder.encode(contentStr);
    addObj([encoder.encode(`<</Length ${contentBytes.length}>>stream\n`), contentBytes, encoder.encode('\nendstream')]);

    // Image XObject
    const jpegBytes = pages[i];
    addObj([
      encoder.encode(
        `<</Type/XObject/Subtype/Image/Width ${RENDER_W}/Height ${RENDER_H}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${jpegBytes.length}>>stream\n`,
      ),
      jpegBytes,
      encoder.encode('\nendstream'),
    ]);
  }

  const xrefOffset = offset();
  wr('xref\n');
  wr(`0 ${objByteOffsets.length + 1}\n`);
  wr('0000000000 65535 f \n');
  for (const off of objByteOffsets) {
    wr(String(off).padStart(10, '0') + ' 00000 n \n');
  }

  wr('trailer\n');
  wr(`<</Size ${objByteOffsets.length + 1}/Root 1 0 R>>\n`);
  wr('startxref\n');
  wr(`${xrefOffset}\n`);
  wr('%%EOF\n');

  // Concatenate all parts
  const totalLen = parts.reduce((s, p) => s + p.length, 0);
  const result = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of parts) {
    result.set(p, pos);
    pos += p.length;
  }
  return result;
}

/** Convert Uint8Array to base64 string. */
function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Convert an HTML string to a base64-encoded PDF.
 * Renders each page via SVG foreignObject → Canvas → JPEG → PDF.
 */
export async function htmlToPdfBase64(html: string): Promise<string> {
  const inlined = await inlineImages(html);
  const pageFragments = splitPages(inlined);
  const pageJpegs: Uint8Array[] = [];
  for (const fragment of pageFragments) {
    const canvas = await htmlToCanvas(fragment, RENDER_W, RENDER_H);
    const jpeg = await canvasToJpeg(canvas, JPEG_QUALITY);
    if (jpeg.length > 0) pageJpegs.push(jpeg);
  }
  return bytesToBase64(buildPdfBytes(pageJpegs));
}

/** Safety documents need XHTML serialization: HTML void tags and entities are not valid SVG XML. */
export async function safetyHtmlToPdfBase64(html: string): Promise<string> {
  const parsed = new DOMParser().parseFromString(html, 'text/html');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = 'position:fixed;left:-100000px;top:0;width:816px;height:1056px;border:0;visibility:hidden;pointer-events:none;';
  document.body.appendChild(frame);
  try {
    const doc = frame.contentDocument;
    if (!doc) throw new Error('The official document could not be prepared. Retry finalization.');
    const styles = Array.from(parsed.querySelectorAll('style')).map((style) =>
      (style.textContent || '').replace(/\bbody\s*\{/g, '.safety-pdf-document {'),
    ).join('\n');
    const sheet = doc.createElement('style');
    sheet.textContent = `${styles}\nhtml,body{margin:0;padding:0;width:816px;background:#fff;} .safety-pdf-document{display:flow-root;}`;
    doc.head.appendChild(sheet);
    const content = doc.createElement('div');
    content.className = 'safety-pdf-document';
    // This is escaped, app-authored report HTML, not arbitrary submitted markup.
    for (const child of Array.from(parsed.body.childNodes)) content.appendChild(doc.importNode(child, true));
    doc.body.appendChild(content);
    if (doc.fonts) await doc.fonts.ready;
    const totalHeight = Math.ceil(content.getBoundingClientRect().height);
    if (!Number.isFinite(totalHeight) || totalHeight <= 0) throw new Error('The official document is empty. Retry finalization.');
    const origin = content.getBoundingClientRect().top;
    const protectedRanges = Array.from(content.querySelectorAll('tr, li, .sign-line, .sign-caption, h2, .letterhead')).map((element) => {
      const rect = element.getBoundingClientRect();
      return { top: rect.top - origin, bottom: rect.bottom - origin };
    });
    const serializer = new window.XMLSerializer();
    const xhtml = serializer.serializeToString(content);
    const pageJpegs: Uint8Array[] = [];
    const pageHeight = 992;
    for (let start = 0; start < totalHeight;) {
      let end = Math.min(start + pageHeight, totalHeight);
      for (const range of protectedRanges) {
        if (range.top > start + 1 && range.top < end && range.bottom > end) end = range.top;
      }
      if (end <= start) throw new Error('The official document could not be paginated. Retry finalization.');
      const page = doc.createElement('div');
      page.style.cssText = 'width:1224px;height:1584px;background:#fff;overflow:hidden;';
      const pageStyle = doc.createElement('style');
      pageStyle.textContent = styles;
      page.appendChild(pageStyle);
      const scaled = doc.createElement('div');
      scaled.style.cssText = 'width:816px;height:1056px;transform:scale(1.5);transform-origin:top left;padding-top:32px;';
      const viewport = doc.createElement('div');
      viewport.style.cssText = `width:816px;height:${end - start}px;overflow:hidden;position:relative;`;
      const translated = doc.createElement('div');
      translated.style.cssText = `width:816px;transform:translateY(-${start}px);`;
      const fragment = new DOMParser().parseFromString(xhtml, 'application/xhtml+xml');
      if (fragment.querySelector('parsererror')) throw new Error('The official document contains invalid rendering markup. Retry finalization.');
      translated.appendChild(doc.importNode(fragment.documentElement, true));
      viewport.appendChild(translated);
      scaled.appendChild(viewport);
      page.appendChild(scaled);
      const canvas = await htmlToCanvas(serializer.serializeToString(page), RENDER_W, RENDER_H);
      const jpeg = await canvasToJpeg(canvas, JPEG_QUALITY);
      if (jpeg.length === 0) throw new Error('The official PDF page could not be rendered. Retry finalization.');
      pageJpegs.push(jpeg);
      start = end;
    }
    if (pageJpegs.length === 0) throw new Error('The official PDF contains no pages. Retry finalization.');
    return bytesToBase64(buildPdfBytes(pageJpegs, true));
  } finally {
    frame.remove();
  }
}

/** Render an explicit ordered list of full-page HTML fragments into one Letter PDF. */
export async function htmlPagesToPdfBase64(pages: string[]): Promise<string> {
  if (pages.length === 0) throw new Error('There are no pages to export.');
  const inlinedPages = await Promise.all(pages.map((page) => inlineImages(page, true)));
  const pageJpegs: Uint8Array[] = [];
  for (const page of inlinedPages) {
    const canvas = await htmlToCanvas(page, RENDER_W, RENDER_H);
    const jpeg = await canvasToJpeg(canvas, JPEG_QUALITY);
    if (jpeg.length === 0) throw new Error('A page could not be rendered, so the PDF was not created.');
    pageJpegs.push(jpeg);
  }
  return bytesToBase64(buildPdfBytes(pageJpegs));
}
