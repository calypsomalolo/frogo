import * as React from 'react';
import { useState, useEffect, useCallback, useRef } from 'react';
import { kbAddDoc, kbUpdateDoc, kbDeleteDoc } from '@/lib/permitKnowledgeSync';

// ─── Types ────────────────────────────────────────────────────────────────────

export interface PermitDoc {
  id: string;
  vessel: string;
  docName: string;
  expiryDate: string; // ISO YYYY-MM-DD
  permitNo?: string;
  driveUrl?: string;
  imageUrl?: string; // direct image URL or data URL for in-app preview
}

const PROJECT_ID = 'EGd27J8oqLaWVDHM';
const API_BASE   = `/api/taskade/projects/${PROJECT_ID}/nodes`;
const MARKER     = 'PERMIT_DOC';

function encodeDoc(d: Omit<PermitDoc, 'id'>): string {
  return [MARKER, d.vessel, d.docName, d.expiryDate, d.permitNo ?? '', d.driveUrl ?? '', d.imageUrl ?? ''].join(' | ');
}

function decodeDoc(id: string, text: string): PermitDoc | null {
  if (!text.startsWith(MARKER)) return null;
  const parts = text.split(' | ');
  if (parts.length < 4) return null;
  return { id, vessel: parts[1] ?? '', docName: parts[2] ?? '', expiryDate: parts[3] ?? '', permitNo: parts[4] || undefined, driveUrl: parts[5] || undefined, imageUrl: parts[6] || undefined };
}

// ─── API helpers ──────────────────────────────────────────────────────────────

export async function fetchDocs(): Promise<PermitDoc[]> {
  const res = await fetch(API_BASE);
  if (!res.ok) throw new Error('Failed to fetch');
  const data = await res.json();
  const nodes: Array<{ id: string; fieldValues: { '/text'?: string } }> = data?.payload?.nodes ?? [];
  return nodes.map(n => decodeDoc(n.id, n.fieldValues['/text'] ?? '')).filter(Boolean) as PermitDoc[];
}

async function createDoc(doc: Omit<PermitDoc, 'id'>): Promise<void> {
  const res = await fetch(API_BASE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ '/text': encodeDoc(doc) }) });
  if (!res.ok) throw new Error('Failed to create');
}

async function updateDoc(doc: PermitDoc): Promise<void> {
  const res = await fetch(`${API_BASE}/${doc.id}`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ '/text': encodeDoc(doc) }) });
  if (!res.ok) throw new Error('Failed to update');
}

async function deleteDoc(id: string): Promise<void> {
  const res = await fetch(`${API_BASE}/${id}`, { method: 'DELETE' });
  if (!res.ok) throw new Error('Failed to delete');
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

export function daysUntil(isoDate: string): number {
  const now = new Date(); now.setHours(0,0,0,0);
  const d   = new Date(isoDate); d.setHours(0,0,0,0);
  return Math.round((d.getTime() - now.getTime()) / 86400000);
}

export type DocLevel = 'expired' | 'critical' | 'warning' | 'ok';

export function docLevel(days: number): DocLevel {
  if (days < 0)   return 'expired';
  if (days <= 30) return 'critical';
  if (days <= 90) return 'warning';
  return 'ok';
}

const LEVEL_BADGE: Record<DocLevel, string> = {
  expired:  'bg-red-600 text-white',
  critical: 'bg-red-500/90 text-white',
  warning:  'bg-amber-500/90 text-white',
  ok:       'bg-emerald-600/80 text-white',
};
const LEVEL_LABEL: Record<DocLevel, string> = { expired:'EXPIRED', critical:'URGENT', warning:'EXPIRING', ok:'VALID' };

function fmtDate(iso: string) {
  return new Date(iso).toLocaleDateString('en-US', { month:'short', day:'numeric', year:'numeric' });
}
function expiryLabel(days: number): string {
  if (days < 0)  return `Expired ${Math.abs(days)}d ago`;
  if (days === 0) return 'Expires TODAY';
  return `${days}d remaining`;
}

const VESSELS = ['Calypso', 'Quicksilver', 'Malolo'];
const INPUT   = 'w-full rounded-xl border border-white/10 bg-white/5 px-4 py-3 text-sm text-white placeholder-white/25 outline-none focus:border-sky-500/60 focus:ring-1 focus:ring-sky-500/30 transition-all';
const LABEL   = 'block text-[11px] font-bold uppercase tracking-widest text-white/40 mb-1.5';

// ─── Delete Confirm Dialog ────────────────────────────────────────────────────

function DeleteConfirmDialog({ docName, onConfirm, onCancel }: { docName: string; onConfirm: () => void; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[10000] flex items-center justify-center px-6">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative w-full max-w-xs rounded-2xl border border-red-700/30 bg-[#0f1e2f] p-6 shadow-2xl">
        <div className="mb-4 flex items-start gap-3">
          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-900/50">
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="text-red-400">
              <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/>
            </svg>
          </div>
          <div>
            <p className="text-sm font-bold text-white">Delete Document?</p>
            <p className="mt-1 text-xs text-white/50">
              <span className="font-medium text-white/70">"{docName}"</span> will be removed. You can undo right after.
            </p>
          </div>
        </div>
        <div className="flex gap-2">
          <button onClick={onConfirm} className="flex-1 rounded-xl bg-red-600 py-2.5 text-sm font-bold text-white hover:bg-red-500 active:scale-95 transition-all">Delete</button>
          <button onClick={onCancel} className="flex-1 rounded-xl border border-white/10 py-2.5 text-sm font-semibold text-white/50 hover:border-white/20 hover:text-white/80 transition-all">Cancel</button>
        </div>
      </div>
    </div>
  );
}

// ─── Undo Toast ───────────────────────────────────────────────────────────────

function UndoToast({ docName, onUndo, onDismiss }: { docName: string; onUndo: () => void; onDismiss: () => void }) {
  useEffect(() => { const t = setTimeout(onDismiss, 6000); return () => clearTimeout(t); }, [onDismiss]);
  return (
    <div className="fixed bottom-6 left-1/2 z-[10001] -translate-x-1/2 w-full max-w-sm px-4">
      <div className="flex items-center gap-3 rounded-2xl border border-white/10 bg-[#0f1e2f] px-4 py-3 shadow-2xl">
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="shrink-0 text-white/40">
          <polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/>
        </svg>
        <p className="flex-1 text-xs text-white/60"><span className="font-semibold text-white/80">"{docName}"</span> deleted</p>
        <button onClick={onUndo} className="rounded-lg bg-sky-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-sky-500 active:scale-95 transition-all">Undo</button>
        <button onClick={onDismiss} className="text-white/25 hover:text-white/60 transition-colors">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
    </div>
  );
}

// ─── Image Lightbox ───────────────────────────────────────────────────────────

function ImageLightbox({ url, docName, onClose }: { url: string; docName: string; onClose: () => void }) {
  const isImg = /\.(png|jpe?g|gif|webp|svg|bmp)(\?|$)/i.test(url) || url.startsWith('data:image');
  return (
    <div className="fixed inset-0 z-[10000] flex flex-col bg-black/95 backdrop-blur-md">
      <div className="flex shrink-0 items-center justify-between border-b border-white/10 px-4 py-3">
        <button onClick={onClose} className="flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold text-sky-400 active:bg-sky-900/40">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
          Back
        </button>
        <p className="max-w-[180px] truncate text-xs font-bold text-white/60">{docName}</p>
        {!url.startsWith('data:') ? (
          <a href={url} target="_blank" rel="noopener noreferrer" className="flex items-center gap-1.5 rounded-lg bg-white/10 px-3 py-2 text-xs font-semibold text-white/70 hover:bg-white/20 hover:text-white transition-all">
            Open
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
          </a>
        ) : <div className="w-16" />}
      </div>
      <div className="flex flex-1 items-center justify-center overflow-auto p-4">
        {isImg
          ? <img src={url} alt={docName} className="max-h-full max-w-full rounded-xl object-contain shadow-2xl" />
          : <iframe src={url} title={docName} className="h-full w-full rounded-xl border border-white/10" />
        }
      </div>
    </div>
  );
}

// ─── Upload Button ────────────────────────────────────────────────────────────

function UploadDocButton({ onExtracted }: { onExtracted: (partial: Partial<Omit<PermitDoc,'id'>>, file: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [analyzing, setAnalyzing] = useState(false);

  const handleFile = async (file: File) => {
    setAnalyzing(true);
    try {
      const dataUrl = await new Promise<string>((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result as string);
        r.onerror = rej;
        r.readAsDataURL(file);
      });
      onExtracted({ imageUrl: dataUrl }, file);
    } finally { setAnalyzing(false); }
  };

  return (
    <>
      <input ref={inputRef} type="file" accept="image/*,application/pdf" className="hidden"
        onChange={e => { const f = e.target.files?.[0]; if (f) handleFile(f); e.target.value = ''; }} />
      <button onClick={() => inputRef.current?.click()} disabled={analyzing}
        className="flex items-center gap-2 rounded-xl border border-sky-700/40 bg-sky-950/40 px-3 py-2 text-sm font-bold text-sky-400 hover:bg-sky-900/50 hover:text-sky-300 active:scale-95 disabled:opacity-50 transition-all"
        title="Upload a document image or PDF to auto-fill the card">
        {analyzing
          ? <><svg className="animate-spin" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>Analyzing…</>
          : <><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>Upload</>
        }
      </button>
    </>
  );
}

// ─── Form ─────────────────────────────────────────────────────────────────────

interface FormProps { initial?: Partial<PermitDoc>; onSave:(d:Omit<PermitDoc,'id'>)=>Promise<void>; onCancel:()=>void; saving:boolean; previewImageUrl?: string; }

function DocForm({ initial, onSave, onCancel, saving, previewImageUrl }: FormProps) {
  const [form, setForm] = useState<Omit<PermitDoc,'id'>>({
    vessel:     initial?.vessel     ?? 'Quicksilver',
    docName:    initial?.docName    ?? '',
    expiryDate: initial?.expiryDate ?? '',
    permitNo:   initial?.permitNo   ?? '',
    driveUrl:   initial?.driveUrl   ?? '',
    imageUrl:   initial?.imageUrl   ?? '',
  });
  const [localPreview, setLocalPreview] = useState<string|undefined>(previewImageUrl ?? initial?.imageUrl);
  const uploadRef = useRef<HTMLInputElement>(null);

  const set = (k: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement|HTMLSelectElement>) => setForm(f=>({...f,[k]:e.target.value}));
  const submit = async (e: React.FormEvent) => { e.preventDefault(); if (!form.docName.trim()||!form.expiryDate) return; await onSave(form); };

  const handleInlineUpload = (file: File) => {
    const r = new FileReader();
    r.onload = () => { const url = r.result as string; setLocalPreview(url); setForm(f=>({...f, imageUrl: url})); };
    r.readAsDataURL(file);
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-3">
      {/* Image preview */}
      {localPreview && (
        <div className="relative overflow-hidden rounded-xl border border-white/10">
          <img src={localPreview} alt="Preview" className="h-32 w-full object-cover" />
          <button type="button" onClick={() => { setLocalPreview(undefined); setForm(f=>({...f, imageUrl:''})); }}
            className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-black/70 text-white/60 hover:text-white">
            <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      )}
      {/* Attach/replace image */}
      <div>
        <input ref={uploadRef} type="file" accept="image/*,application/pdf" className="hidden"
          onChange={e => { const f=e.target.files?.[0]; if(f) handleInlineUpload(f); e.target.value=''; }} />
        <button type="button" onClick={() => uploadRef.current?.click()}
          className="flex w-full items-center justify-center gap-2 rounded-xl border border-dashed border-white/15 py-2.5 text-xs font-semibold text-white/35 hover:border-sky-600/50 hover:text-sky-400 transition-all">
          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
          {localPreview ? 'Replace document image' : 'Attach document image or PDF'}
        </button>
      </div>

      <div><label className={LABEL}>Vessel</label>
        <select value={form.vessel} onChange={set('vessel')} className={INPUT+' appearance-none'}>
          {VESSELS.map(v=><option key={v} value={v}>{v}</option>)}
        </select>
      </div>
      <div><label className={LABEL}>Document Name</label>
        <input value={form.docName} onChange={set('docName')} placeholder="e.g. Mooring Permit, COI, COD…" required className={INPUT}/>
      </div>
      <div><label className={LABEL}>Expiration Date</label>
        <input type="date" value={form.expiryDate} onChange={set('expiryDate')} required className={INPUT+' [color-scheme:dark]'}/>
      </div>
      <div><label className={LABEL}>Permit / Doc No. (optional)</label>
        <input value={form.permitNo} onChange={set('permitNo')} placeholder="e.g. 20-359832" className={INPUT}/>
      </div>
      <div><label className={LABEL}>Document URL (optional)</label>
        <input type="url" value={form.driveUrl} onChange={set('driveUrl')} placeholder="https://drive.google.com/…" className={INPUT}/>
      </div>
      <div className="flex gap-3 pt-2">
        <button type="submit" disabled={saving} className="flex-1 rounded-xl bg-sky-600 py-3.5 text-sm font-bold text-white hover:bg-sky-500 active:scale-95 disabled:opacity-50 transition-all">
          {saving ? 'Saving…' : initial?.docName ? 'Save Changes' : 'Add Document'}
        </button>
        <button type="button" onClick={onCancel} className="rounded-xl border border-white/10 px-5 py-3.5 text-sm font-semibold text-white/50 hover:border-white/20 hover:text-white/80 transition-all">
          Cancel
        </button>
      </div>
    </form>
  );
}


// ─── Main Component ───────────────────────────────────────────────────────────

interface Props { onDocsChange?: (docs: PermitDoc[]) => void; }
type Mode = 'list' | 'add' | 'edit';
interface UndoEntry { doc: PermitDoc }

export function DocumentManager({ onDocsChange }: Props) {
  const [docs, setDocs]         = useState<PermitDoc[]>([]);
  const [loading, setLoading]   = useState(true);
  const [saving, setSaving]     = useState(false);
  const [error, setError]       = useState<string|null>(null);
  const [mode, setMode]         = useState<Mode>('list');
  const [editing, setEditing]   = useState<PermitDoc|null>(null);
  const [deleting, setDeleting] = useState<string|null>(null);
  const [filterV, setFilterV]   = useState('All');
  const [confirmDelete, setConfirmDelete] = useState<PermitDoc|null>(null);
  const [undoEntry, setUndoEntry]         = useState<UndoEntry|null>(null);
  const [lightbox, setLightbox]           = useState<{url:string;docName:string}|null>(null);
  const [uploadedPartial, setUploadedPartial] = useState<Partial<Omit<PermitDoc,'id'>>|undefined>();
  const [uploadPreview, setUploadPreview]     = useState<string|undefined>();
  const undoTimerRef = useRef<ReturnType<typeof setTimeout>|null>(null);

  const load = useCallback(async () => {
    try { setLoading(true); setError(null); const data = await fetchDocs(); setDocs(data); onDocsChange?.(data); }
    catch { setError('Could not load documents.'); }
    finally { setLoading(false); }
  }, [onDocsChange]);

  useEffect(() => { load(); }, [load]);

  const handleAdd = async (form: Omit<PermitDoc,'id'>) => {
    setSaving(true); setError(null);
    try {
      await createDoc(form);
      // Reload to get the newly-assigned node id, then sync to knowledge base
      const refreshed = await fetchDocs();
      setDocs(refreshed); onDocsChange?.(refreshed);
      // The newest doc will be the last one added — find it by matching docName + vessel + expiryDate
      const newDoc = refreshed.find(d => d.docName === form.docName && d.vessel === form.vessel && d.expiryDate === form.expiryDate);
      if (newDoc) kbAddDoc(newDoc); // fire-and-forget
      setMode('list'); setUploadedPartial(undefined); setUploadPreview(undefined);
    }
    catch { setError('Failed to save.'); } finally { setSaving(false); }
  };

  const handleEdit = async (form: Omit<PermitDoc,'id'>) => {
    if (!editing) return;
    setSaving(true); setError(null);
    try {
      const updated = { ...editing, ...form };
      await updateDoc(updated);
      kbUpdateDoc(updated); // fire-and-forget
      await load(); setMode('list'); setEditing(null);
    }
    catch { setError('Failed to update.'); } finally { setSaving(false); }
  };

  const handleDeleteConfirmed = async () => {
    const doc = confirmDelete; if (!doc) return;
    setConfirmDelete(null); setDeleting(doc.id); setError(null);
    // Optimistic remove
    setDocs(prev => { const next = prev.filter(d => d.id !== doc.id); onDocsChange?.(next); return next; });
    if (undoTimerRef.current) clearTimeout(undoTimerRef.current);
    setUndoEntry({ doc });
    try {
      await deleteDoc(doc.id);
      kbDeleteDoc(doc.id); // fire-and-forget — remove from knowledge base
    }
    catch {
      setDocs(prev => { const next = [...prev, doc]; onDocsChange?.(next); return next; });
      setError('Failed to delete. Document restored.'); setUndoEntry(null);
    } finally { setDeleting(null); }
  };

  const handleUndo = async () => {
    if (!undoEntry) return;
    const { doc } = undoEntry; setUndoEntry(null);
    setSaving(true);
    try {
      await createDoc({ vessel:doc.vessel, docName:doc.docName, expiryDate:doc.expiryDate, permitNo:doc.permitNo, driveUrl:doc.driveUrl, imageUrl:doc.imageUrl });
      kbAddDoc(doc); // fire-and-forget — restore in knowledge base too
      await load();
    }
    catch { setError('Could not restore document.'); } finally { setSaving(false); }
  };

  const handleUploadExtracted = (partial: Partial<Omit<PermitDoc,'id'>>) => {
    setUploadedPartial(partial); setUploadPreview(partial.imageUrl); setEditing(null); setMode('add');
  };

  const visible = filterV === 'All' ? docs : docs.filter(d => d.vessel === filterV);
  const goList  = () => { setMode('list'); setEditing(null); setUploadedPartial(undefined); setUploadPreview(undefined); };

  // ── Form view ───────────────────────────────────────────────────────────────
  if (mode === 'add' || mode === 'edit') {
    return (
      <>
        {lightbox && <ImageLightbox url={lightbox.url} docName={lightbox.docName} onClose={() => setLightbox(null)} />}
        <div className="w-full flex flex-col gap-4">
          <div className="flex items-center gap-3">
            <button onClick={goList} className="flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs font-semibold text-sky-400 hover:bg-sky-900/40 transition-colors">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="15 18 9 12 15 6"/></svg>
              All Documents
            </button>
            <p className="text-sm font-bold text-white">{mode === 'add' ? 'Add New Document' : 'Edit Document'}</p>
          </div>
          {error && <p className="rounded-xl bg-red-900/40 border border-red-700/40 px-4 py-3 text-sm text-red-300">{error}</p>}
          <DocForm
            initial={mode === 'edit' ? (editing ?? undefined) : uploadedPartial}
            onSave={mode === 'add' ? handleAdd : handleEdit}
            onCancel={goList}
            saving={saving}
            previewImageUrl={mode === 'add' ? uploadPreview : editing?.imageUrl}
          />
        </div>
      </>
    );
  }

  // ── List view ───────────────────────────────────────────────────────────────
  return (
    <>
      {confirmDelete && <DeleteConfirmDialog docName={confirmDelete.docName} onConfirm={handleDeleteConfirmed} onCancel={() => setConfirmDelete(null)} />}
      {undoEntry && <UndoToast docName={undoEntry.doc.docName} onUndo={handleUndo} onDismiss={() => setUndoEntry(null)} />}
      {lightbox && <ImageLightbox url={lightbox.url} docName={lightbox.docName} onClose={() => setLightbox(null)} />}

      <div className="w-full flex flex-col gap-3">
        {/* Toolbar */}
        <div className="flex items-center justify-between gap-2">
          <p className="text-xs text-white/40">{docs.length} document{docs.length !== 1 ? 's' : ''}</p>
          <div className="flex items-center gap-2">
            <UploadDocButton onExtracted={handleUploadExtracted} />
            <button onClick={() => { setMode('add'); setEditing(null); setUploadedPartial(undefined); setUploadPreview(undefined); }}
              className="flex items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-sm font-bold text-white hover:bg-sky-500 active:scale-95 transition-all">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>
              Add
            </button>
          </div>
        </div>

        {/* Vessel filter */}
        <div className="flex gap-2 overflow-x-auto pb-1">
          {['All', ...VESSELS].map(v => (
            <button key={v} onClick={() => setFilterV(v)}
              className={`shrink-0 rounded-full px-3 py-1.5 text-xs font-bold transition-all ${filterV === v ? 'bg-sky-600 text-white' : 'border border-white/10 text-white/40 hover:text-white/70'}`}>
              {v}
            </button>
          ))}
        </div>

        {error && <div className="rounded-xl bg-red-900/40 border border-red-700/40 px-4 py-3 text-sm text-red-300">{error}</div>}

        {loading && (
          <div className="flex items-center justify-center gap-3 py-16 text-white/30 text-sm">
            <svg className="animate-spin" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
            Loading documents…
          </div>
        )}

        {!loading && visible.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-16 text-white/25">
            <svg width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/></svg>
            <p className="text-sm">No documents yet — tap Add or Upload</p>
          </div>
        )}

        {!loading && visible.length > 0 && (
          <div className="flex flex-col gap-2">
            {visible.map(doc => {
              const days = daysUntil(doc.expiryDate);
              const lvl  = docLevel(days);
              const hasImg   = !!doc.imageUrl;
              const hasDrive = !!doc.driveUrl;
              return (
                <div key={doc.id} className="overflow-hidden rounded-2xl border border-white/[0.07] bg-white/[0.04]">
                  {/* Thumbnail */}
                  {hasImg && (
                    <button onClick={() => setLightbox({url: doc.imageUrl!, docName: doc.docName})} className="relative block w-full overflow-hidden">
                      <img src={doc.imageUrl} alt={doc.docName} className="h-24 w-full object-cover opacity-80 hover:opacity-100 transition-opacity" />
                      <div className="absolute inset-0 flex items-center justify-center bg-black/30 opacity-0 hover:opacity-100 transition-opacity">
                        <span className="flex items-center gap-1.5 rounded-full bg-black/60 px-3 py-1.5 text-xs font-semibold text-white">
                          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
                          View
                        </span>
                      </div>
                    </button>
                  )}

                  <div className="flex items-start gap-3 px-4 py-3.5">
                    <div className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${lvl === 'expired' ? 'bg-red-500' : lvl === 'critical' ? 'bg-red-400 animate-pulse' : lvl === 'warning' ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                    <div className="flex-1 min-w-0">
                      <p className="text-[11px] font-semibold text-sky-400 uppercase tracking-wider">{doc.vessel}</p>
                      <p className="text-sm font-bold text-white leading-snug">{doc.docName}</p>
                      {doc.permitNo && <p className="text-xs text-white/35 mt-0.5">#{doc.permitNo}</p>}
                      <div className="flex items-center gap-2 mt-1.5 flex-wrap">
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${LEVEL_BADGE[lvl]}`}>{LEVEL_LABEL[lvl]}</span>
                        <span className="text-xs text-white/40">{fmtDate(doc.expiryDate)}</span>
                        <span className="text-xs text-white/25">·</span>
                        <span className="text-xs text-white/40">{expiryLabel(days)}</span>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-col gap-1.5 pt-0.5">
                      {/* View image */}
                      {hasImg && (
                        <button onClick={() => setLightbox({url: doc.imageUrl!, docName: doc.docName})} title="View document image"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/30 hover:bg-sky-900/60 hover:text-sky-400 transition-colors">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>
                        </button>
                      )}
                      {/* Drive link */}
                      {hasDrive && (
                        <a href={doc.driveUrl} target="_blank" rel="noopener noreferrer" title="Open document link"
                          className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/30 hover:bg-sky-900/60 hover:text-sky-400 transition-colors">
                          <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>
                        </a>
                      )}
                      {/* Edit */}
                      <button onClick={() => { setEditing(doc); setMode('edit'); }} title="Edit"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/30 hover:bg-sky-900/60 hover:text-sky-400 transition-colors">
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>
                      </button>
                      {/* Delete */}
                      <button onClick={() => setConfirmDelete(doc)} disabled={deleting === doc.id} title="Delete"
                        className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/5 text-white/20 hover:bg-red-900/50 hover:text-red-400 disabled:opacity-40 transition-colors">
                        {deleting === doc.id
                          ? <svg className="animate-spin" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12a9 9 0 1 1-6.219-8.56"/></svg>
                          : <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6"/><path d="M14 11v6"/><path d="M9 6V4h6v2"/></svg>
                        }
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {!loading && docs.length > 0 && (
          <p className="text-center text-[10px] text-white/20 pt-2">Changes sync automatically</p>
        )}
      </div>
    </>
  );
}
