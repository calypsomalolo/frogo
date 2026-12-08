import { callPlugin, isNativeApp } from './native-bridge';

export interface ShareOptions {
  title?: string;
  text?: string;
  url?: string;
  files?: string[];
}

export interface PrintOptions {
  /** Local file URL or base64 data URL of the PDF to print. */
  data: string;
  /** Display name for the print job. */
  name?: string;
  /** Whether to show the iOS print preview dialog. */
  preview?: boolean;
}

/**
 * Open the native iOS share sheet. In a browser this falls back to the Web
 * Share API if available.
 */
export async function nativeShare(options: ShareOptions): Promise<void> {
  if (isNativeApp()) {
    await callPlugin<unknown>('Share', 'share', {
      title: options.title,
      text: options.text,
      url: options.url,
      files: options.files,
    });
    return;
  }

  if (navigator.share) {
    await navigator.share({
      title: options.title,
      text: options.text,
      url: options.url,
      files: options.files?.map((f) => new File([], f)),
    });
    return;
  }

  console.warn('[FrogOS Native] Share not available on this platform.');
}

/**
 * Print a PDF using the native printer. The PDF must already exist as a local
 * file or data URL inside the app (e.g. generated from a web PDF library).
 */
export async function nativePrintPDF(options: PrintOptions): Promise<void> {
  if (!isNativeApp()) {
    console.warn('[FrogOS Native] nativePrintPDF called outside native app.');
    return;
  }

  await callPlugin<unknown>('Printer', 'print', {
    data: options.data,
    name: options.name ?? 'Frog OS Document',
    preview: options.preview ?? true,
  });
}

/**
 * Export a generated PDF blob to the iOS Files app / share sheet.
 */
export async function exportPDFFile(blob: Blob, filename: string): Promise<void> {
  if (!isNativeApp()) {
    // Browser fallback: trigger download
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    a.click();
    URL.revokeObjectURL(url);
    return;
  }

  const reader = new FileReader();
  const dataUrl = await new Promise<string>((resolve, reject) => {
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });

  await nativeShare({
    title: filename,
    files: [dataUrl],
  });
}
