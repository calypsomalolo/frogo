import type { ManifestFilenameMatch } from '@/lib/manifestCheckins';

export function ManifestDuplicateFilenameDialog({
  match,
  onOpen,
  onCancel,
}: {
  match: ManifestFilenameMatch;
  onOpen: () => void;
  onCancel: () => void;
}) {
  return (
    <div className="fixed inset-0 z-[10020] flex items-center justify-center bg-black/40 p-4" role="dialog" aria-modal="true" aria-labelledby="duplicate-manifest-title">
      <div className="w-full max-w-md rounded-2xl border bg-white p-5 shadow-xl">
        <h2 id="duplicate-manifest-title" className="text-lg font-black text-black">Filename already uploaded</h2>
        <p className="mt-2 text-sm text-black">{match.processing ? 'This upload is still being processed. Wait for it to finish before trying again.' : 'This filename has already been uploaded. Open the existing manifest or rename your new file.'}</p>
        <p className="mt-3 rounded-xl border border-gray-200 bg-white p-3 text-xs font-bold text-black">{match.fileName}</p>
        <div className="mt-5 flex gap-2">
          {!match.processing ? <button type="button" onClick={onOpen} className="min-h-11 flex-1 rounded-xl border border-black bg-white px-3 text-sm font-black text-black">Open Existing Manifest</button> : null}
          <button type="button" onClick={onCancel} className="min-h-11 flex-1 rounded-xl border border-gray-300 bg-white px-4 text-sm font-bold text-black">{match.processing ? 'Close' : 'Cancel'}</button>
        </div>
      </div>
    </div>
  );
}
