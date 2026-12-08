import { flushSync } from 'react-dom';
import { useEffect, useMemo, useState } from 'react';
import { PdfViewer } from './PdfViewer';
import type { UserRole } from './DocumentsPanel';
import {
  COMPLIANCE_STORAGE_SETTINGS,
  clearUscgDocumentCache,
  documentStatus,
  editUscgDocument,
  loadUscgDocuments,
  saveUscgDocument,
  softDeleteUscgDocument,
  type DocumentStatus,
  type UscgCloudDocument,
} from '@/lib/uscgLibraryCloud';
import { USCG_CATEGORIES, USCG_VESSELS, PdfUploadSheet, type ComplianceForm, type UploadResult, type UscgVessel } from './UscgUploadSheet';

type Mode = 'library' | 'pdf';
type DownloadState = {
  recordId: string;
  fileName: string;
  loaded: number;
  total: number | null;
};

const fresh = (vessel: UscgVessel): ComplianceForm => ({ vessel, title: '', category: USCG_CATEGORIES[0], issuingAuthority: '', issueDate: '', expirationDate: '', notes: '' });
const dateLabel = (value: string) => value ? new Date(`${value}T00:00:00`).toLocaleDateString() : 'Not recorded';
const uploadDateLabel = (value: string) => value ? new Date(value).toLocaleDateString() : 'Not recorded';
const whoLabel = (value: string) => value && value !== 'Compliance' ? value : 'Workspace owner';
const bytesLabel = (value: number) => {
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${Math.round(value / 1024)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
};

/* Color + label for a document's compliance status. Expiring Soon rides amber,
   Expired rides red, Current rides calm teal - the three states the operator
   acts on for renewal. */
function statusBadge(status: DocumentStatus): { label: string; classes: string } {
  switch (status) {
    case 'expired': return { label: 'Expired', classes: 'bg-red-100 text-red-700' };
    case 'expiring-soon': return { label: 'Expiring Soon', classes: 'bg-amber-100 text-amber-800' };
    default: return { label: 'Current', classes: 'bg-emerald-100 text-emerald-700' };
  }
}

export function UscgComplianceDocuments({ onBack, userRole = 'manager' }: { onBack: () => void; userRole?: UserRole }) {
  /* Owners, administrators, and authorized managers may upload, replace, edit,
     or delete. All other roles (captains, crew, guests) view only. */
  const canManage = userRole === 'manager';
  const [vessel, setVessel] = useState<UscgVessel | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [docs, setDocs] = useState<UscgCloudDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [notice, setNotice] = useState('');
  const [mode, setMode] = useState<Mode>('library');
  const [form, setForm] = useState<ComplianceForm>(fresh('Calypso'));
  const [startScanner, setStartScanner] = useState(false);
  const [viewerFile, setViewerFile] = useState<{ url: string; title: string; caption: string } | null>(null);
  const [download, setDownload] = useState<DownloadState | null>(null);
  const [recentUploadId, setRecentUploadId] = useState<string | null>(null);

  /* Search + filter state for the active category list. */
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'current' | 'expiring-soon' | 'expired'>('all');
  const [authorityFilter, setAuthorityFilter] = useState('all');

  /* Activity history panel for a single document. */
  const [historyDoc, setHistoryDoc] = useState<UscgCloudDocument | null>(null);
  /* Edit + delete confirm state, manager-only. */
  const [editingDoc, setEditingDoc] = useState<UscgCloudDocument | null>(null);
  const [editForm, setEditForm] = useState<ComplianceForm | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<UscgCloudDocument | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);

  const reload = async (force = false) => { const next = await loadUscgDocuments(force); setDocs(next); setLoading(false); return next; };
  useEffect(() => { void reload(true).catch(() => setLoading(false)); }, []);

  const openPdf = () => { setForm(fresh(vessel || 'Calypso')); setStartScanner(false); setMode('pdf'); };
  const openScan = () => { setForm(fresh(vessel || 'Calypso')); setStartScanner(true); setMode('pdf'); };

  const sync = async () => {
    if (syncing) return;
    const started = Date.now();
    flushSync(() => setSyncing(true));
    setNotice('Syncing compliance documents…');
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
    try {
      clearUscgDocumentCache();
      await reload(true);
      const wait = Math.max(0, 400 - (Date.now() - started));
      if (wait) await new Promise((resolve) => window.setTimeout(resolve, wait));
      setNotice('Compliance documents synced');
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Compliance documents could not sync.');
    } finally {
      setSyncing(false);
    }
  };

  /* PROTECTED PRODUCTION CONFIGURATION — DO NOT MODIFY.
     LOCKED: Map only the approved Media result into the existing reference-only
     record, then reload the library. Do not change this handoff without explicit
     workspace-owner authorization to unlock the Compliance PDF upload path. */
  const handlePdfUploaded = async (upload: UploadResult) => {
    let saved: UscgCloudDocument;
    try {
      saved = await saveUscgDocument({
        title: form.title.trim(),
        vessel: form.vessel,
        category: form.category,
        issuingAuthority: form.issuingAuthority.trim(),
        uploadDate: new Date().toISOString().slice(0, 10),
        issueDate: form.issueDate,
        expirationDate: form.expirationDate,
        notes: form.notes.trim(),
        fileName: upload.fileName,
        fileType: 'application/pdf',
        fileSize: upload.fileSize,
        fileUrl: upload.fileUrl,
        fileId: upload.fileId,
        uploadedBy: 'Workspace owner',
        source: upload.source,
      });
    } catch {
      throw new Error('The PDF reached Frogo Media, but its Compliance Library record could not be saved. Try again.');
    }

    clearUscgDocumentCache();
    try {
      const refreshed = await reload(true);
      setDocs(refreshed);
    } catch {
      setDocs((current) => [saved, ...current]);
    }
    setVessel(form.vessel);
    setCategory(form.category);
    setSearch('');
    setStatusFilter('all');
    setAuthorityFilter('all');
    setRecentUploadId(saved.recordId);
    setMode('library');
    setNotice(`PDF saved to Frogo Compliance Library: ${saved.title}. Download it below whenever you need a local copy.`);
  };

  /* LOCKED: retain the current record and replace only its verified permanent
     Media reference through the protected storage mapper. */
  const handleReplaceUploaded = async (upload: UploadResult) => {
    if (!replaceTarget) throw new Error('The original Compliance document is no longer available.');
    const target = replaceTarget;
    let updated: UscgCloudDocument | null;
    try {
      const { replaceUscgDocumentFile } = await import('@/lib/uscgLibraryCloud');
      updated = await replaceUscgDocumentFile(target.recordId, {
        fileName: upload.fileName,
        fileType: 'application/pdf',
        fileSize: upload.fileSize,
        fileUrl: upload.fileUrl,
        fileId: upload.fileId,
      }, 'Workspace owner');
    } catch {
      throw new Error('PDF uploaded to cloud, but the original Compliance record could not be updated.');
    }
    if (!updated) throw new Error('The original Compliance record could not be found.');

    setDocs((current) => current.map((document) => document.recordId === updated.recordId ? updated : document));
    setReplaceTarget(null);
    setViewerFile({ url: updated.fileUrl, title: updated.title, caption: `${updated.vessel} · PDF document (replaced)` });
    setNotice(`PDF uploaded successfully. ${updated.title} now points at the new file.`);
  };

  const categoriesForVessel = useMemo(() => USCG_CATEGORIES.map((cat) => ({
    category: cat,
    documents: docs.filter((doc) => doc.vessel === vessel && doc.category === cat),
  })), [docs, vessel]);
  /* Must run on every render, before any early return below, or React throws
     a "change in number of hooks" error the moment mode/viewer/replace state
     causes an early return - which is what broke the Upload PDF button. */
  const authoritiesInCategory = useMemo(() => Array.from(new Set(docs.map((d) => d.issuingAuthority).filter(Boolean))).sort(), [docs]);

  const showVesselDocs = () => { setCategory(null); setSearch(''); setStatusFilter('all'); setAuthorityFilter('all'); };

  const openDocument = (doc: UscgCloudDocument) => {
    setViewerFile({ url: doc.fileUrl, title: doc.title, caption: `${doc.vessel} · ${doc.category}` });
  };

  const downloadDocument = (doc: UscgCloudDocument) => {
    if (!doc.fileUrl || download) return;
    setNotice('');
    setDownload({ recordId: doc.recordId, fileName: doc.fileName || `${doc.title}.pdf`, loaded: 0, total: null });

    const request = new XMLHttpRequest();
    request.open('GET', doc.fileUrl, true);
    request.responseType = 'blob';
    request.onprogress = (event) => {
      setDownload((current) => {
        if (!current || current.recordId !== doc.recordId) return current;
        return { ...current, loaded: event.loaded, total: event.lengthComputable ? event.total : null };
      });
    };
    request.onerror = () => {
      setDownload(null);
      setNotice(`Download could not start for ${doc.title}. Check your connection and try again.`);
    };
    request.onload = () => {
      const completed = request.status >= 200 && request.status < 300;
      if (!completed || !request.response) {
        setDownload(null);
        setNotice(`Download could not start for ${doc.title}. Try again.`);
        return;
      }

      const link = document.createElement('a');
      const localUrl = URL.createObjectURL(request.response);
      link.href = localUrl;
      link.download = doc.fileName || `${doc.title}.pdf`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(localUrl), 0);
      setDownload(null);
      setNotice(`Download ready: ${doc.fileName || doc.title}`);
    };
    request.send();
  };

  /* Manager-only payload to replace a document's underlying PDF bytes. When
     this is set, the PdfUploadSheet runs in replace mode: it picks + uploads
     the new file, then we swap the cloud reference on the SAME record so the
     metadata and history are preserved. */
  const [replaceTarget, setReplaceTarget] = useState<UscgCloudDocument | null>(null);

  /* Manager-only actions. */
  const beginEdit = (doc: UscgCloudDocument) => {
    setEditingDoc(doc);
    setEditForm({
      vessel: doc.vessel as UscgVessel,
      category: doc.category,
      title: doc.title,
      issuingAuthority: doc.issuingAuthority,
      issueDate: doc.issueDate,
      expirationDate: doc.expirationDate,
      notes: doc.notes,
    });
  };
  const saveEdit = async () => {
    if (!editingDoc || !editForm) return;
    setSavingEdit(true);
    try {
      const updated = await editUscgDocument(editingDoc.recordId, {
        title: editForm.title.trim(),
        category: editForm.category,
        issuingAuthority: editForm.issuingAuthority.trim(),
        issueDate: editForm.issueDate,
        expirationDate: editForm.expirationDate,
        notes: editForm.notes.trim(),
      }, 'Workspace owner');
      if (updated) {
        setDocs((current) => current.map((d) => d.recordId === updated.recordId ? updated : d));
        setEditingDoc(null); setEditForm(null);
        setNotice(`Document updated: ${updated.title}`);
      }
    } finally { setSavingEdit(false); }
  };
  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const updated = await softDeleteUscgDocument(deleteTarget.recordId, 'Workspace owner');
    if (updated) {
      setDocs((current) => current.filter((d) => d.recordId !== updated.recordId));
      setDeleteTarget(null);
      setNotice(`Document removed: ${updated.title}`);
    }
  };

  const ActionBar = canManage ? (
    <div className="mb-4 grid grid-cols-3 gap-2">
      <button onClick={openScan} disabled={syncing} className="min-h-12 rounded-2xl bg-[#00A8C6] px-2 text-xs font-black text-white shadow-sm disabled:opacity-50">SCAN DOCUMENT</button>
      <button onClick={openPdf} disabled={syncing} className="min-h-12 rounded-2xl bg-[#00A8C6] px-2 text-xs font-black text-white shadow-sm disabled:opacity-50">UPLOAD PDF</button>
      <button onClick={() => void sync()} disabled={syncing} className="min-h-12 rounded-2xl bg-[#0B6E86] px-2 text-xs font-black text-white shadow-sm disabled:opacity-50">
        {syncing ? '↻ SYNCING…' : 'SYNC'}
      </button>
    </div>
  ) : null;

  /* Manager-only edit sheet. */
  if (editingDoc && editForm) {
    return (
      <div className="fixed inset-0 z-[105] flex items-end bg-[#102A43]/50">
        <div className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-[#F4FBFF] p-5 pb-8 text-[#102A43] overscroll-contain">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-lg font-black tracking-tight">Edit document</h2>
              <p className="mt-1 text-xs text-[#486581]">Update metadata or upload a replacement PDF. The original file reference is preserved.</p>
            </div>
            <button onClick={() => { setEditingDoc(null); setEditForm(null); }} aria-label="Close" className="min-h-12 min-w-12 rounded-xl border border-[#D9EAF2] bg-white text-sm text-[#102A43]">✕</button>
          </div>
          <div className="mt-4 space-y-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-[#334E68]">Document name</span>
              <input value={editForm.title} onChange={(e) => setEditForm({ ...editForm, title: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-[#334E68]">Category</span>
              <select value={editForm.category} onChange={(e) => setEditForm({ ...editForm, category: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]">
                {USCG_CATEGORIES.map((cat) => <option key={cat} value={cat}>{cat}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-[#334E68]">Issuing authority</span>
              <input value={editForm.issuingAuthority} onChange={(e) => setEditForm({ ...editForm, issuingAuthority: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-[#334E68]">Issue date</span>
                <input type="date" value={editForm.issueDate} onChange={(e) => setEditForm({ ...editForm, issueDate: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
              </label>
              <label className="block">
                <span className="mb-1 block text-xs font-bold text-[#334E68]">Expiration date</span>
                <input type="date" value={editForm.expirationDate} onChange={(e) => setEditForm({ ...editForm, expirationDate: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
              </label>
            </div>
            <label className="block">
              <span className="mb-1 block text-xs font-bold text-[#334E68]">Notes</span>
              <textarea value={editForm.notes} onChange={(e) => setEditForm({ ...editForm, notes: e.target.value })} className="min-h-20 w-full rounded-xl border border-[#D9EAF2] bg-white p-3 text-sm text-[#102A43]" />
            </label>
          </div>
          <div className="mt-5 flex gap-2">
            <button onClick={() => { setEditingDoc(null); setEditForm(null); }} disabled={savingEdit} className="min-h-11 flex-1 rounded-xl border border-[#D9EAF2] bg-white text-sm font-bold text-[#102A43] disabled:opacity-40">Cancel</button>
            <button onClick={() => void saveEdit()} disabled={!editForm.title.trim() || savingEdit} className="min-h-11 flex-1 rounded-xl bg-[#00A8C6] text-sm font-bold text-white disabled:opacity-40">{savingEdit ? 'Saving…' : 'Save changes'}</button>
          </div>
        </div>
      </div>
    );
  }

  /* Activity history panel. */
  if (historyDoc) {
    return (
      <div className="fixed inset-0 z-[105] flex items-end bg-[#102A43]/50">
        <div className="max-h-[90vh] w-full overflow-y-auto rounded-t-3xl bg-[#F4FBFF] p-5 pb-8 text-[#102A43] overscroll-contain">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-lg font-black tracking-tight">Activity history</h2>
              <p className="mt-1 truncate text-xs text-[#486581]">{historyDoc.title}</p>
            </div>
            <button onClick={() => setHistoryDoc(null)} aria-label="Close" className="min-h-12 min-w-12 rounded-xl border border-[#D9EAF2] bg-white text-sm text-[#102A43]">✕</button>
          </div>
          {historyDoc.history.length === 0 ? (
            <p className="mt-6 rounded-2xl border border-dashed border-[#B8D4E0] p-6 text-center text-sm text-[#486581]">No activity recorded yet.</p>
          ) : (
            <ol className="mt-5 space-y-3">
              {[...historyDoc.history].reverse().map((entry, index) => (
                <li key={index} className="rounded-2xl border border-[#D9EAF2] bg-white p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-black uppercase tracking-wide text-[#0B6E86]">{entry.action}</p>
                    <p className="shrink-0 text-[10px] text-[#627D98]">{new Date(entry.at).toLocaleString()}</p>
                  </div>
                  <p className="mt-1 text-xs text-[#334E68]">by {whoLabel(entry.by)}</p>
                  {entry.detail && <p className="mt-1 break-words text-xs text-[#486581]">{entry.detail}</p>}
                </li>
              ))}
            </ol>
          )}
          {canManage && historyDoc.fileUrl && (
            <button onClick={() => { setViewerFile({ url: historyDoc.fileUrl, title: historyDoc.title, caption: historyDoc.category }); setHistoryDoc(null); }} className="mt-4 min-h-11 w-full rounded-xl bg-[#0B6E86] text-xs font-black text-white">Open {historyDoc.fileName || 'document'}</button>
          )}
        </div>
      </div>
    );
  }

  /* Delete confirmation, manager-only. */
  if (deleteTarget) {
    return (
      <div className="fixed inset-0 z-[105] flex items-end bg-[#102A43]/50">
        <div className="w-full rounded-t-3xl bg-[#F4FBFF] p-5 pb-8 text-[#102A43]">
          <h2 className="text-lg font-black tracking-tight">Remove document?</h2>
          <p className="mt-2 text-xs leading-5 text-[#486581]">{deleteTarget.title} will be hidden from the Compliance Library. Its record and cloud file are preserved in the workspace history.</p>
          <div className="mt-5 flex gap-2">
            <button onClick={() => setDeleteTarget(null)} className="min-h-11 flex-1 rounded-xl border border-[#D9EAF2] bg-white text-sm font-bold text-[#102A43]">Cancel</button>
            <button onClick={() => void confirmDelete()} className="min-h-11 flex-1 rounded-xl bg-red-600 text-sm font-bold text-white">Remove</button>
          </div>
        </div>
      </div>
    );
  }

  /* Viewer overlay: open inside Frogo, scroll + zoom, Back to return. */
  if (viewerFile) {
    return (
      <div className="fixed inset-0 z-[110] flex flex-col bg-[#F4FBFF]">
        <header className="flex min-h-16 items-center justify-between gap-3 border-b border-[#D9EAF2] bg-white px-4">
          <button onClick={() => setViewerFile(null)} className="flex min-h-11 items-center gap-2 rounded-xl px-2 text-sm font-bold text-[#0B6E86]">← Back</button>
          <div className="min-w-0 text-right">
            <p className="truncate text-sm font-bold text-[#102A43]">{viewerFile.title}</p>
            <p className="text-xs text-[#486581]">{viewerFile.caption}</p>
          </div>
        </header>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="h-full">
            <PdfViewer src={viewerFile.url} title={viewerFile.title} />
          </div>
        </div>
      </div>
    );
  }

  if (replaceTarget) {
    return (
      <PdfUploadSheet
        form={{ vessel: replaceTarget.vessel as UscgVessel, category: replaceTarget.category, title: replaceTarget.title, issuingAuthority: replaceTarget.issuingAuthority, issueDate: replaceTarget.issueDate, expirationDate: replaceTarget.expirationDate, notes: replaceTarget.notes }}
        setForm={() => undefined}
        onCancel={() => setReplaceTarget(null)}
        onUploaded={handleReplaceUploaded}
      />
    );
  }
  if (mode === 'pdf') {
    return <PdfUploadSheet form={form} setForm={setForm} onCancel={() => setMode('library')} onUploaded={handlePdfUploaded} startScanner={startScanner} />;
  }

  /* Vessel list */
  if (!vessel) {
    return (
      <div className="fixed inset-0 z-[95] overflow-y-auto bg-[#F4FBFF] px-4 pb-10 text-[#102A43]" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <header className="mb-6 flex items-center gap-3">
          <button onClick={onBack} aria-label="Return to documents" className="min-h-11 min-w-11 rounded-xl text-[#0B6E86]">←</button>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-[.2em] text-[#0B6E86]">Frogo Compliance</p>
            <h1 className="text-xl font-black tracking-tight">Compliance Library</h1>
          </div>
        </header>
        {ActionBar}
        <p className="mb-4 rounded-2xl border border-[#D9EAF2] bg-white p-4 text-xs leading-5 text-[#486581]">Cloud-based document library. Files stay in {COMPLIANCE_STORAGE_SETTINGS.provider}; this library stores their permanent references, syncs them to authorized devices, and preserves them when a record is removed.</p>
        <p className="mb-2 min-h-5 text-xs text-[#486581]">{notice || 'Choose a vessel to browse its compliance documents.'}</p>
        <div className="space-y-3">
          {USCG_VESSELS.map((name) => {
            const count = docs.filter((doc) => doc.vessel === name).length;
            const due = docs.filter((doc) => doc.vessel === name && documentStatus(doc) !== 'current').length;
            return (
              <button key={name} onClick={() => setVessel(name)} className="flex min-h-24 w-full items-center justify-between rounded-2xl border border-[#D9EAF2] bg-white px-5 text-left shadow-sm transition-all active:scale-[0.98]">
                <div>
                  <p className="text-lg font-black tracking-tight text-[#102A43]">{name}</p>
                  <p className="mt-1 text-base font-bold leading-5 text-[#334E68]">{count} Document{count === 1 ? '' : 's'}</p>
                  {due > 0 && <p className="mt-0.5 text-xs font-semibold text-amber-700">{due} need{due === 1 ? 's' : ''} attention</p>}
                </div>
                <span className="text-xl text-[#00A8C6]">›</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  /* Category list within a vessel */
  if (!category) {
    return (
      <div className="fixed inset-0 z-[95] overflow-y-auto bg-[#F4FBFF] px-4 pb-12 text-[#102A43]" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <header className="mb-4 flex items-center justify-between gap-3">
          <button onClick={() => setVessel(null)} className="flex min-h-11 items-center gap-2 text-sm font-bold text-[#0B6E86]">← Vessels</button>
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#0B6E86]">Compliance Library</p>
            <h1 className="text-lg font-black tracking-tight text-[#102A43]">{vessel}</h1>
          </div>
        </header>
        {ActionBar}
        <p className="mb-2 min-h-5 text-xs text-[#486581]">{notice || 'Choose a category.'}</p>
        <div className="mt-4 grid grid-cols-2 gap-2">
          {categoriesForVessel.map(({ category: cat, documents }) => {
            const hasDocs = documents.length > 0;
            const dueCount = documents.filter((d) => documentStatus(d) !== 'current').length;
            return (
              <button key={cat} onClick={() => setCategory(cat)} className={`flex min-h-24 flex-col items-start justify-between rounded-2xl border p-3 text-left transition-all active:scale-[0.98] ${hasDocs ? 'border-[#00A8C6]/50 bg-white shadow-sm' : 'border-dashed border-[#B8D4E0] bg-white/60'}`}>
                <p className={`text-xs font-black leading-4 ${hasDocs ? 'text-[#0B6E86]' : 'text-[#486581]'}`}>{cat}</p>
                <div className="mt-1">
                  <p className="text-[10px] text-[#486581]">{documents.length} document{documents.length === 1 ? '' : 's'}</p>
                  {dueCount > 0 && <p className="text-[10px] font-semibold text-amber-700">{dueCount} need{dueCount === 1 ? 's' : ''} attention</p>}
                </div>
              </button>
            );
          })}
        </div>
      </div>
    );
  }

  /* Documents within a category, with search + status/authority filters. */
  const inCategory = docs.filter((doc) => doc.vessel === vessel && doc.category === category);
  const filtered = inCategory.filter((doc) => {
    if (statusFilter !== 'all' && documentStatus(doc) !== statusFilter) return false;
    if (authorityFilter !== 'all' && doc.issuingAuthority !== authorityFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const match = doc.title.toLowerCase().includes(q) || doc.issuingAuthority.toLowerCase().includes(q) || doc.notes.toLowerCase().includes(q) || doc.fileName.toLowerCase().includes(q);
      if (!match) return false;
    }
    return true;
  });

  return (
    <div className="fixed inset-0 z-[95] overflow-y-auto bg-[#F4FBFF] px-4 pb-12 text-[#102A43]" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
      <header className="mb-4 flex items-center justify-between gap-3">
        <button onClick={showVesselDocs} className="flex min-h-11 items-center gap-2 text-sm font-bold text-[#0B6E86]">← {vessel}</button>
        <div className="text-right">
          <p className="text-[10px] font-bold uppercase tracking-[.18em] text-[#0B6E86]">{vessel}</p>
          <h1 className="text-lg font-black tracking-tight text-[#102A43]">{category}</h1>
        </div>
      </header>
      {ActionBar}
      <p className="mb-2 min-h-5 text-xs text-[#486581]">{notice || `${inCategory.length} document${inCategory.length === 1 ? '' : 's'} in this category.`}</p>

      {/* Search + filters */}
      <div className="mb-3 space-y-2">
        <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search title, authority, notes, file…" className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-sm text-[#102A43] placeholder:text-[#9FB3C8]" />
        <div className="grid grid-cols-2 gap-2">
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as typeof statusFilter)} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white px-3 text-xs text-[#102A43]">
            <option value="all">All statuses</option>
            <option value="current">Current</option>
            <option value="expiring-soon">Expiring Soon</option>
            <option value="expired">Expired</option>
          </select>
          <select value={authorityFilter} onChange={(e) => setAuthorityFilter(e.target.value)} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white px-3 text-xs text-[#102A43]">
            <option value="all">All authorities</option>
            {authoritiesInCategory.map((authority) => <option key={authority} value={authority}>{authority}</option>)}
          </select>
        </div>
      </div>

      {loading && <div className="h-24 animate-pulse rounded-2xl bg-[#D9EAF2]" />}
      <div className="space-y-3">
        {filtered.map((doc) => {
          const status = documentStatus(doc);
          const badge = statusBadge(status);
          const isDownloading = download?.recordId === doc.recordId;
          const isRecentUpload = recentUploadId === doc.recordId;
          const progressTotal = download?.total ?? 0;
          const hasDownloadTotal = progressTotal > 0;
          const downloadPercent = isDownloading && hasDownloadTotal ? Math.round(((download?.loaded ?? 0) / progressTotal) * 100) : 0;
          const downloadProgressLabel = hasDownloadTotal ? `${downloadPercent}%` : bytesLabel(download?.loaded ?? 0);
          const downloadFileName = download?.fileName ?? doc.fileName;
          return (
            <article key={doc.recordId} className="rounded-2xl border border-[#D9EAF2] bg-white p-4 shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="truncate font-black tracking-tight text-[#102A43]">{doc.title}</p>
                  <p className="mt-1 text-xs font-semibold text-[#0B6E86]">{doc.issuingAuthority || doc.category}</p>
                </div>
                <div className="flex shrink-0 flex-col items-end gap-1">
                  <span className={`rounded-full px-2 py-1 text-[10px] font-black ${badge.classes}`}>{badge.label}</span>
                  <span className="rounded-full bg-[#E6F4F8] px-2 py-1 text-[10px] font-black text-[#0B6E86]">{doc.source === 'scan' ? 'Scan' : 'PDF'}</span>
                </div>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-2 text-xs text-[#334E68]">
                <div><dt className="text-[#627D98]">Issuing authority</dt><dd className="truncate">{doc.issuingAuthority || 'Not recorded'}</dd></div>
                <div><dt className="text-[#627D98]">Issue date</dt><dd>{dateLabel(doc.issueDate)}</dd></div>
                <div><dt className="text-[#627D98]">Expiration</dt><dd className={status === 'expired' ? 'font-semibold text-red-700' : status === 'expiring-soon' ? 'font-semibold text-amber-700' : ''}>{dateLabel(doc.expirationDate)}</dd></div>
                <div><dt className="text-[#627D98]">Upload date</dt><dd>{uploadDateLabel(doc.uploadedAt || doc.uploadDate)}</dd></div>
                <div className="col-span-2"><dt className="text-[#627D98]">Uploaded by</dt><dd>{whoLabel(doc.uploadedBy)}</dd></div>
              </dl>
              {doc.notes && <p className="mt-3 text-xs leading-5 text-[#486581]">{doc.notes}</p>}
              {isRecentUpload && !isDownloading && (
                <div className="mt-4 flex min-h-11 items-center justify-between gap-3 rounded-xl border border-[#9EDBE8] bg-[#E6F8FC] px-3 py-2">
                  <div className="min-w-0">
                    <p className="text-xs font-black text-[#0B6E86]">Upload complete</p>
                    <p className="truncate text-[11px] text-[#486581]">Download the original PDF to this device.</p>
                  </div>
                  <button onClick={() => downloadDocument(doc)} disabled={!doc.fileUrl || !!download} className="min-h-9 shrink-0 rounded-lg bg-[#00A8C6] px-3 text-xs font-black text-white transition-all active:scale-[0.98] disabled:opacity-50">Download PDF</button>
                </div>
              )}
              {isDownloading && (
                <div className="mt-4" role="status" aria-live="polite">
                  <div className="mb-1 flex items-center justify-between gap-2 text-[11px] font-bold text-[#0B6E86]">
                    <span className="truncate">Downloading {downloadFileName}</span>
                    <span className="shrink-0">{downloadProgressLabel}</span>
                  </div>
                  <div className="h-2 overflow-hidden rounded-full bg-[#D9EAF2]"><div className="h-full rounded-full bg-[#00A8C6] transition-[width] duration-200" style={{ width: `${downloadPercent}%` }} /></div>
                </div>
              )}
              <div className="mt-4 grid grid-cols-3 gap-2">
                <button onClick={() => openDocument(doc)} className="min-h-11 rounded-xl bg-[#00A8C6] text-xs font-black text-white shadow-sm transition-all active:scale-[0.98]">View in Frogo</button>
                <button onClick={() => downloadDocument(doc)} disabled={!!download || !doc.fileUrl} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white text-xs font-black text-[#0B6E86] transition-all active:scale-[0.98] disabled:opacity-50">{isDownloading ? 'Downloading…' : 'Download'}</button>
                <button onClick={() => setHistoryDoc(doc)} className="min-h-11 rounded-xl border border-[#D9EAF2] bg-white text-xs font-black text-[#0B6E86] transition-all active:scale-[0.98]">History</button>
              </div>
              {canManage && (
                <div className="mt-2 grid grid-cols-3 gap-2">
                  <button onClick={() => beginEdit(doc)} className="min-h-10 rounded-xl border border-[#D9EAF2] bg-white text-xs font-bold text-[#0B6E86]">Edit</button>
                  <button onClick={() => setReplaceTarget(doc)} className="min-h-10 rounded-xl border border-[#D9EAF2] bg-white text-xs font-bold text-[#0B6E86]">Replace PDF</button>
                  <button onClick={() => setDeleteTarget(doc)} className="min-h-10 rounded-xl border border-red-200 bg-white text-xs font-bold text-red-600">Remove</button>
                </div>
              )}
            </article>
          );
        })}
        {!loading && filtered.length === 0 && (
          <div className="rounded-2xl border border-dashed border-[#B8D4E0] p-8 text-center text-sm text-[#486581]">
            {search || statusFilter !== 'all' || authorityFilter !== 'all' ? 'No documents match your search or filters.' : 'No documents in this category.'}
          </div>
        )}
      </div>
    </div>
  );
}
