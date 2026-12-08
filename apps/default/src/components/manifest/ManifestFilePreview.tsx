const INK = '#111111';
const INK_SOFT = '#4B5563';
const BORDER = '#E5E5E5';

function isPdfFile(fileName: string): boolean {
  return fileName.toLowerCase().trim().endsWith('.pdf');
}

/**
 * Shows the manifest crew just uploaded (or one attached to a saved check-in).
 * Photos render inline - browsers do that reliably everywhere. PDFs get a
 * plain white card with an "Open" button instead of an inline iframe: on an
 * iPhone/iPad home-screen app, a PDF embedded in an iframe frequently renders
 * as a solid black box with no readable text, because the in-app PDF chrome
 * paints itself before (and sometimes instead of) the document. Opening the
 * file in the browser's own PDF viewer avoids that entirely and always stays
 * readable.
 */
export function ManifestFilePreview({ fileUrl, fileName }: { fileUrl: string; fileName: string }) {
  if (!fileUrl) return null;
  const pdf = isPdfFile(fileName);

  return (
    <div className="overflow-hidden rounded-xl border bg-white" style={{ borderColor: BORDER }}>
      {pdf ? (
        <div className="flex items-center gap-3 p-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border text-xs font-black" style={{ borderColor: BORDER, color: INK }}>
            PDF
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-bold" style={{ color: INK }}>
              {fileName || 'Manifest.pdf'}
            </p>
            <p className="text-[11px]" style={{ color: INK_SOFT }}>
              Opens in your browser's PDF viewer
            </p>
          </div>
          <a
            href={fileUrl}
            target="_blank"
            rel="noreferrer"
            className="shrink-0 rounded-lg border px-3 py-2 text-xs font-black"
            style={{ borderColor: INK, color: INK }}
          >
            Open
          </a>
        </div>
      ) : (
        <>
          <img
            src={fileUrl}
            alt={fileName ? `Uploaded manifest photo: ${fileName}` : 'Uploaded manifest photo'}
            className="max-h-72 w-full bg-white object-contain"
          />
          <div className="flex items-center justify-between border-t px-3 py-2" style={{ borderColor: BORDER }}>
            <p className="truncate text-xs font-bold" style={{ color: INK }}>
              {fileName || 'Manifest photo'}
            </p>
            <a href={fileUrl} target="_blank" rel="noreferrer" className="shrink-0 text-xs font-bold underline" style={{ color: INK }}>
              Open full size
            </a>
          </div>
        </>
      )}
    </div>
  );
}
