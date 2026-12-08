// Equipment Documents: manuals, diagrams and instructions kept on the equipment record.
//
// Files upload through the app's existing workspace Media helper and only the returned
// https://files.taskade.com/... URL is stored on the library row, so a document stays
// with the equipment when work orders are completed or archived. The Compliance Library
// is not touched.
import { useEffect, useState } from 'react';
import { Check, ExternalLink, FileText, Loader2, Trash2, Upload } from 'lucide-react';
import { uploadFile } from '@/lib/genesis-data';
import {
  DOCUMENT_KINDS,
  newDocumentId,
  type DocumentKind,
  type EquipmentDocument,
  type EquipmentRecord,
} from '@/lib/equipmentLibrary';

const input =
  'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 outline-none focus:border-gray-900';

const kindLabel = (value: string) => value || 'Other document';

const nameFromUrl = (url: string) => {
  try {
    const last = decodeURIComponent(url.split('?')[0].split('/').filter(Boolean).pop() || '');
    return last || 'Document';
  } catch {
    return 'Document';
  }
};

/** Older rows hold a bare URL or a "Label | URL" line; both read as one document. */
const legacyEntries = (record: EquipmentRecord): EquipmentDocument[] => {
  const groups: { kind: DocumentKind; urls: string[] }[] = [
    { kind: "Owner's manual", urls: record.manual ? [record.manual] : [] },
    { kind: 'Other document', urls: record.documents },
    { kind: 'Wiring diagram', urls: record.wiring },
    { kind: 'Parts diagram', urls: record.partsDiagrams },
  ];
  return groups.flatMap((group) =>
    group.urls
      .map((raw) => {
        const trimmed = raw.trim();
        if (!trimmed) return null;
        const [head, ...rest] = trimmed.split('|').map((part) => part.trim());
        const url = rest.length ? rest.join('|') : head;
        if (!/^https?:\/\//i.test(url)) return null;
        return {
          id: `legacy-${group.kind}-${url}`,
          kind: group.kind,
          label: rest.length && head ? head : nameFromUrl(url),
          url,
          fileName: nameFromUrl(url),
        };
      })
      .filter((entry): entry is EquipmentDocument => entry != null),
  );
};

export type EquipmentDocumentsSectionProps = {
  record: EquipmentRecord;
  onSave: (documents: EquipmentDocument[]) => Promise<EquipmentRecord>;
  onChange: (record: EquipmentRecord) => void;
};

export function EquipmentDocumentsSection({ record, onSave, onChange }: EquipmentDocumentsSectionProps) {
  const [documents, setDocuments] = useState<EquipmentDocument[]>(record.documentsList);
  const [kind, setKind] = useState<DocumentKind>("Owner's manual");
  const [label, setLabel] = useState('');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const [confirming, setConfirming] = useState('');

  useEffect(() => { setDocuments(record.documentsList); }, [record.id, record.documentsList]);
  useEffect(() => { setConfirming(''); }, [record.id]);

  const legacy = legacyEntries(record);

  const upload = async (file: File) => {
    setUploading(true);
    setError('');
    setStatus('');
    try {
      const stored = await uploadFile(file);
      const next: EquipmentDocument[] = [
        ...documents,
        {
          id: newDocumentId(),
          kind,
          label: label.trim() || stored.name || file.name,
          url: stored.url,
          fileName: stored.name || file.name,
        },
      ];
      const saved = await onSave(next);
      setDocuments(saved.documentsList);
      onChange(saved);
      setLabel('');
      setStatus(`${file.name} uploaded and saved to this equipment.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The file was not uploaded. Check the connection and try again.');
    } finally {
      setUploading(false);
    }
  };

  const remove = async (document: EquipmentDocument) => {
    setUploading(true);
    setError('');
    setStatus('');
    try {
      const saved = await onSave(documents.filter((entry) => entry.id !== document.id));
      setDocuments(saved.documentsList);
      onChange(saved);
      setStatus(`${document.label || 'Document'} removed from this equipment list.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The document was not removed. Check the connection and try again.');
    } finally {
      setUploading(false);
      setConfirming('');
    }
  };

  return (
    <div className="space-y-3">
      {documents.length || legacy.length ? (
        <ul className="space-y-2">
          {documents.map((document) => (
            <li key={document.id} className="rounded-xl border border-gray-200 bg-white p-3">
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 gap-2">
                  <FileText size={18} className="mt-0.5 shrink-0 text-gray-500" />
                  <div className="min-w-0">
                    <p className="break-words text-sm font-extrabold text-black">{document.label || document.fileName}</p>
                    <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">{kindLabel(document.kind)}</p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setConfirming(document.id)}
                  aria-label={`Remove ${document.label || document.fileName}`}
                  className="flex min-h-11 min-w-11 shrink-0 items-center justify-center rounded-lg border border-gray-300 text-gray-700 active:bg-gray-50"
                >
                  <Trash2 size={16} />
                </button>
              </div>
              <a
                href={document.url}
                target="_blank"
                rel="noreferrer"
                className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg border border-gray-300 px-3 text-xs font-black text-gray-900 active:bg-gray-50"
              >
                <ExternalLink size={13} />Open document
              </a>
              {confirming === document.id && (
                <div className="mt-2 rounded-lg border border-amber-300 bg-amber-50 p-3">
                  <p className="text-xs font-semibold text-amber-900">
                    Remove this file from the equipment's document list? The file itself stays in workspace storage.
                  </p>
                  <div className="mt-2 flex gap-2">
                    <button type="button" onClick={() => void remove(document)} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-xs font-black text-[#17212B]">Remove</button>
                    <button type="button" onClick={() => setConfirming('')} className="min-h-11 rounded-lg border border-gray-300 bg-white px-3 text-xs font-black text-gray-800">Keep it</button>
                  </div>
                </div>
              )}
            </li>
          ))}
          {legacy.map((document) => (
            <li key={document.id} className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-3">
              <div className="flex min-w-0 gap-2">
                <FileText size={18} className="mt-0.5 shrink-0 text-gray-500" />
                <div className="min-w-0">
                  <p className="break-words text-sm font-extrabold text-black">{document.label}</p>
                  <p className="text-[11px] font-black uppercase tracking-wide text-gray-500">{kindLabel(document.kind)} · recorded earlier</p>
                </div>
              </div>
              <a href={document.url} target="_blank" rel="noreferrer" className="mt-2 inline-flex min-h-11 items-center gap-1 rounded-lg border border-gray-300 bg-white px-3 text-xs font-black text-gray-900 active:bg-gray-50">
                <ExternalLink size={13} />Open document
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-xl bg-[#F7F8FA] p-4 text-sm font-semibold text-gray-600">
          No manuals, diagrams or instructions are recorded for this equipment yet.
        </p>
      )}

      <div className="space-y-2 rounded-xl border border-gray-300 bg-white p-3">
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="block">
            <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Document type</span>
            <select className={input} value={kind} onChange={(event) => setKind(event.target.value as DocumentKind)}>
              {DOCUMENT_KINDS.map((option) => <option key={option} value={option}>{option}</option>)}
            </select>
          </label>
          <label className="block">
            <span className="mb-1 block text-[11px] font-black uppercase tracking-wide text-gray-500">Label (optional)</span>
            <input className={input} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="Uses the file name" autoComplete="off" />
          </label>
        </div>
        <label className={`flex min-h-12 w-full cursor-pointer items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] ${uploading ? 'opacity-70' : 'active:opacity-80'}`}>
          {uploading ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : <Upload size={16} />}
          {uploading ? 'UPLOADING...' : 'UPLOAD A DOCUMENT'}
          <input
            type="file"
            className="sr-only"
            disabled={uploading}
            accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.rtf,.ppt,.pptx,image/*"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (!file) return;
              void upload(file);
            }}
          />
        </label>
        <p className="text-[11px] font-semibold text-gray-500">PDFs and images work best. Files up to 10 MB.</p>
      </div>

      {error && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
      {status && (
        <p role="status" className="flex items-center gap-2 rounded-lg bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
          <Check size={15} />{status}
        </p>
      )}
    </div>
  );
}
