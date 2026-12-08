import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import {
  ArrowLeft,
  Building2,
  Check,
  ChevronRight,
  Download,
  FileCheck2,
  FileText,
  Pencil,
  Plus,
  RotateCw,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { PdfViewer } from '@/components/PdfViewer';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  COMPANY_WIDE,
  EXPIRY_COPY,
  REGULATORY_AUTHORITIES,
  REGULATORY_GROUPS,
  REGULATORY_VESSELS,
  createRegulatoryDocument,
  removeRegulatoryDocument,
  downloadRegulatoryDocument,
  type RegulatoryDocumentInput,
  isDuplicate,
  loadRegulatoryDocuments,
  regulatoryExpiry,
  regulatoryGroup,
  replaceRegulatoryDocumentFile,
  updateRegulatoryDocument,
  type RegulatoryDocument,

  type RegulatoryGroupId,
} from '@/lib/regulatoryDocumentRegister';

const INK = '#17212B';
const MUTED = '#52606D';
const HAIRLINE = '#DDE3EA';
const FILL = '#F5F8FB';
const DANGER = '#C4392B';

const GROUP_COLOR: Record<RegulatoryGroupId, string> = {
  'commercial-permits': '#1F6FB2',
  'liquor-licenses': '#6B4CA0',
  insurance: '#2E7D4F',
  'business-licenses': '#3F5C7A',
};

const ALL = 'All';

const dateLabel = (value: string) =>
  value ? new Date(`${value}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : 'Not recorded';

const stampLabel = (value: string) =>
  value ? new Date(value).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof Error && error.message ? error.message : fallback;

/* ── Small shared pieces ── */

function ExpiryBadge({ doc }: { doc: RegulatoryDocument }) {
  const { state, days } = regulatoryExpiry(doc);
  const copy = EXPIRY_COPY[state];
  const suffix = state === 'expired' && days != null ? ` ${Math.abs(days)}d ago` : state === 'expiring' && days != null ? ` ${days}d` : '';
  return (
    <span
      className="inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-black uppercase tracking-wide"
      style={{ background: copy.fill, color: copy.text }}
    >
      <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: copy.dot }} />
      {copy.label}{suffix}
    </span>
  );
}

function StatusKey() {
  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1.5" aria-label="Document status colours">
      {(['current', 'expiring', 'expired', 'none'] as const).map((state) => (
        <li key={state} className="flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: MUTED }}>
          <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: EXPIRY_COPY[state].dot }} />
          {EXPIRY_COPY[state].label}
        </li>
      ))}
    </ul>
  );
}

function Sheet({ title, subtitle, onClose, children }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="fixed inset-0 z-[130] flex items-end justify-center bg-[#102A43]/60 px-0 pt-10 sm:items-center sm:px-4">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="max-h-[92vh] w-full max-w-[560px] overflow-y-auto overscroll-contain rounded-t-3xl bg-white p-5 pb-8 sm:rounded-2xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-[19px] font-black leading-tight" style={{ color: INK }}>{title}</h2>
            {subtitle ? <p className="mt-1 text-[13px] font-semibold" style={{ color: MUTED }}>{subtitle}</p> : null}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border"
            style={{ borderColor: HAIRLINE, color: INK }}
          >
            <X size={20} />
          </button>
        </div>
        <div className="mt-4">{children}</div>
      </div>
    </div>
  );
}

const fieldCls = 'min-h-12 w-full rounded-xl border bg-white px-3 text-[15px] outline-none focus-visible:ring-2';
const fieldStyle = { borderColor: HAIRLINE, color: INK };

function Field({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-[12px] font-extrabold uppercase tracking-wide" style={{ color: MUTED }}>{label}</span>
      {children}
      {hint ? <span className="mt-1 block text-[11px] font-medium" style={{ color: MUTED }}>{hint}</span> : null}
    </label>
  );
}

/* ── Document form (upload and edit) ── */

type FormState = {
  groupId: RegulatoryGroupId;
  kind: string;
  title: string;
  issuingAuthority: string;
  scope: string;
  issueDate: string;
  expirationDate: string;
  renewalDate: string;
  licenseNumber: string;
  notes: string;
};

function formFrom(doc: RegulatoryDocument | null, groupId: RegulatoryGroupId, scope: string): FormState {
  const group = regulatoryGroup(doc?.groupId ?? groupId);
  return {
    groupId: group.id,
    kind: doc?.kind || group.kinds[0],
    title: doc?.title || '',
    issuingAuthority: doc?.issuingAuthority || '',
    scope: doc?.scope || scope,
    issueDate: doc?.issueDate || '',
    expirationDate: doc?.expirationDate || '',
    renewalDate: doc?.renewalDate || '',
    licenseNumber: doc?.licenseNumber || '',
    notes: doc?.notes || '',
  };
}

const toInput = (form: FormState, file: File): RegulatoryDocumentInput => ({
  groupId: form.groupId,
  kind: form.kind,
  title: form.title.trim(),
  issuingAuthority: form.issuingAuthority,
  scope: form.scope,
  issueDate: form.issueDate,
  expirationDate: form.expirationDate,
  renewalDate: form.renewalDate,
  licenseNumber: form.licenseNumber,
  notes: form.notes,
  file,
});

function DocumentSheet({
  mode,
  doc,
  docs,
  groupId,
  scope,
  uploadedBy,
  onClose,
  onSaved,
}: {
  mode: 'create' | 'edit';
  doc: RegulatoryDocument | null;
  docs: RegulatoryDocument[];
  groupId: RegulatoryGroupId;
  scope: string;
  uploadedBy: string;
  onClose: () => void;
  onSaved: (doc: RegulatoryDocument, replaced: boolean) => void;
}) {
  const [form, setForm] = useState<FormState>(() => formFrom(doc, groupId, scope));
  const [file, setFile] = useState<File | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState('');
  const group = regulatoryGroup(form.groupId);
  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => setForm((current) => ({ ...current, [key]: value }));

  const duplicate = useMemo(
    () => (!doc ? isDuplicate(docs, form) : isDuplicate(docs, form, doc.id)),
    [docs, form, doc],
  );
  const preview = regulatoryExpiry({ expirationDate: form.expirationDate });
  const copy = EXPIRY_COPY[preview.state];
  const missing = [
    form.title.trim() ? '' : 'document name',
    mode === 'create' && !file ? 'a file' : '',
  ].filter(Boolean);

  const save = async () => {
    if (working || missing.length > 0 || duplicate) return;
    setWorking(true);
    setError('');
    try {
      if (mode === 'create' && file) {
        const saved = await createRegulatoryDocument(toInput(form, file), uploadedBy);
        onSaved(saved, false);
      } else if (doc) {
        const updated = await updateRegulatoryDocument(doc, {
          kind: form.kind,
          title: form.title.trim(),
          issuingAuthority: form.issuingAuthority,
          scope: form.scope,
          issueDate: form.issueDate,
          expirationDate: form.expirationDate,
          renewalDate: form.renewalDate,
          licenseNumber: form.licenseNumber,
          notes: form.notes,
        }, uploadedBy);
        const next = file ? await replaceRegulatoryDocumentFile(updated, file) : updated;
        onSaved(next, !!file);
      }
    } catch (reason) {
      setError(errorMessage(reason, 'The document could not be saved. Try again.'));
    } finally {
      setWorking(false);
    }
  };

  return (
    <Sheet
      title={mode === 'create' ? `Add ${group.short.toLowerCase()} document` : 'Edit document'}
      subtitle={mode === 'create' ? 'Upload the file and record what it is and when it expires.' : 'Correct the details, or replace the stored file.'}
      onClose={() => { if (!working) onClose(); }}
    >
      <div className="space-y-3">
        <Field label="Category">
          <select
            value={form.groupId}
            onChange={(event) => {
              const nextId = event.target.value as RegulatoryGroupId;
              const nextGroup = regulatoryGroup(nextId);
              setForm((current) => ({ ...current, groupId: nextId, kind: nextGroup.kinds.includes(current.kind) ? current.kind : nextGroup.kinds[0] }));
            }}
            className={fieldCls}
            style={fieldStyle}
          >
            {REGULATORY_GROUPS.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}
          </select>
        </Field>

        <Field label="Document type">
          <select value={form.kind} onChange={(event) => set('kind', event.target.value)} className={fieldCls} style={fieldStyle}>
            {group.kinds.map((kind) => <option key={kind} value={kind}>{kind}</option>)}
          </select>
        </Field>

        <Field label="Document name">
          <input
            value={form.title}
            onChange={(event) => set('title', event.target.value)}
            placeholder="e.g. Calypso Commercial Vessel Permit"
            autoComplete="off"
            className={fieldCls}
            style={fieldStyle}
          />
        </Field>

        <Field label="Applies to">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            {[...REGULATORY_VESSELS, COMPANY_WIDE].map((name) => {
              const selected = form.scope === name;
              return (
                <button
                  key={name}
                  type="button"
                  onClick={() => set('scope', name)}
                  aria-pressed={selected}
                  className="flex min-h-12 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-bold transition-colors"
                  style={{
                    borderColor: selected ? MAINTENANCE_NAVY : HAIRLINE,
                    background: selected ? MAINTENANCE_NAVY : '#FFFFFF',
                    color: selected ? '#FFFFFF' : INK,
                  }}
                >
                  {selected ? <Check size={15} strokeWidth={3} /> : null}
                  {name === COMPANY_WIDE ? 'Company-wide' : name}
                </button>
              );
            })}
          </div>
        </Field>

        <Field label="Issuing authority">
          <input
            value={form.issuingAuthority}
            onChange={(event) => set('issuingAuthority', event.target.value)}
            list="regulatory-authorities"
            placeholder="e.g. State of Hawaii"
            autoComplete="off"
            className={fieldCls}
            style={fieldStyle}
          />
          <datalist id="regulatory-authorities">
            {REGULATORY_AUTHORITIES.map((authority) => <option key={authority} value={authority} />)}
          </datalist>
        </Field>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Issue date">
            <input type="date" value={form.issueDate} onChange={(event) => set('issueDate', event.target.value)} className={fieldCls} style={fieldStyle} />
          </Field>
          <Field label="Expiration date" hint="Leave empty when the document never expires.">
            <input type="date" value={form.expirationDate} onChange={(event) => set('expirationDate', event.target.value)} className={fieldCls} style={fieldStyle} />
          </Field>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Field label="Renewal date" hint="When the renewal has to be filed.">
            <input type="date" value={form.renewalDate} onChange={(event) => set('renewalDate', event.target.value)} className={fieldCls} style={fieldStyle} />
          </Field>
          <Field label="License or permit number">
            <input value={form.licenseNumber} onChange={(event) => set('licenseNumber', event.target.value)} autoComplete="off" className={fieldCls} style={fieldStyle} />
          </Field>
        </div>

        <div className="flex items-center gap-2 rounded-xl px-3 py-2.5" style={{ background: copy.fill }}>
          <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: copy.dot }} />
          <p className="text-[13px] font-bold" style={{ color: copy.text }}>
            This document will show as {copy.label === 'No expiration' ? 'No expiration' : copy.label.toLowerCase()}.
          </p>
        </div>

        <Field label={mode === 'create' ? 'File' : 'Replace file (optional)'}>
          <label
            className="flex min-h-12 cursor-pointer items-center gap-2.5 rounded-xl border border-dashed px-3 text-[14px] font-bold"
            style={{ borderColor: '#B9C6D3', color: MAINTENANCE_NAVY }}
          >
            <Upload size={18} />
            <span className="min-w-0 flex-1 truncate">{file ? file.name : doc?.fileName ? `Current: ${doc.fileName}` : 'Choose a file'}</span>
            <input
              type="file"
              accept=".pdf,.jpg,.jpeg,.png,.heic,.heif,.doc,.docx,.xls,.xlsx"
              className="hidden"
              onChange={(event) => { setFile(event.target.files?.[0] ?? null); event.target.value = ''; }}
            />
          </label>
        </Field>

        <Field label="Notes">
          <textarea
            value={form.notes}
            onChange={(event) => set('notes', event.target.value)}
            rows={2}
            placeholder="Optional"
            className="w-full rounded-xl border bg-white p-3 text-[15px] outline-none focus-visible:ring-2"
            style={fieldStyle}
          />
        </Field>

        {duplicate ? (
          <p role="alert" className="rounded-xl px-3 py-2.5 text-[13px] font-bold" style={{ background: EXPIRY_COPY.expiring.fill, color: EXPIRY_COPY.expiring.text }}>
            This document already exists: {duplicate.title}. Open it from the list to update or replace it.
          </p>
        ) : null}
        {missing.length > 0 ? (
          <p role="status" className="text-[12px] font-semibold" style={{ color: MUTED }}>Add {missing.join(' and ')} to save.</p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl px-3 py-2.5 text-[13px] font-bold" style={{ background: EXPIRY_COPY.expired.fill, color: EXPIRY_COPY.expired.text }}>
            {error}
          </p>
        ) : null}

        <div className="flex gap-2 pt-1">
          <button type="button" onClick={onClose} disabled={working} className="min-h-12 flex-1 rounded-xl border text-[15px] font-bold" style={{ borderColor: HAIRLINE, color: INK }}>
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void save()}
            disabled={working || missing.length > 0 || !!duplicate}
            className="min-h-12 flex-1 rounded-xl text-[15px] font-black text-white disabled:opacity-45"
            style={{ background: MAINTENANCE_NAVY }}
          >
            {working ? (file ? 'Uploading…' : 'Saving…') : mode === 'create' ? 'Save document' : 'Save changes'}
          </button>
        </div>
      </div>
    </Sheet>
  );
}

/* ── One document card ── */

function DocumentCard({
  doc,
  canManage,
  onView,
  onEdit,
  onDelete,
}: {
  doc: RegulatoryDocument;
  canManage: boolean;
  onView: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [downloading, setDownloading] = useState(false);
  const [downloadError, setDownloadError] = useState('');
  const { state, days } = regulatoryExpiry(doc);
  const renewal = doc.renewalDate ? regulatoryExpiry({ expirationDate: doc.renewalDate }) : null;

  const download = async () => {
    if (downloading) return;
    setDownloading(true);
    setDownloadError('');
    try {
      await downloadRegulatoryDocument(doc);
    } catch (reason) {
      setDownloadError(errorMessage(reason, 'The download could not start. Try again.'));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <article className="rounded-2xl border bg-white p-4" style={{ borderColor: HAIRLINE }}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[17px] font-black leading-tight" style={{ color: INK }}>{doc.title}</p>
          <p className="mt-1 truncate text-[13px] font-bold" style={{ color: MUTED }}>
            {doc.scope === COMPANY_WIDE ? 'Company-wide' : doc.scope} · {doc.kind}
          </p>
        </div>
        <ExpiryBadge doc={doc} />
      </div>

      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[12px]">
        <div className="min-w-0">
          <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>Issuing authority</dt>
          <dd className="truncate font-semibold" style={{ color: INK }}>{doc.issuingAuthority || 'Not recorded'}</dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>Issue date</dt>
          <dd className="font-semibold" style={{ color: INK }}>{dateLabel(doc.issueDate)}</dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>Expiration</dt>
          <dd className="font-semibold" style={{ color: state === 'expired' ? EXPIRY_COPY.expired.text : state === 'expiring' ? EXPIRY_COPY.expiring.text : INK }}>
            {doc.expirationDate ? dateLabel(doc.expirationDate) : 'No expiration'}
            {state === 'expiring' && days != null ? ` · ${days} days` : ''}
          </dd>
        </div>
        <div className="min-w-0">
          <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>Renewal</dt>
          <dd className="font-semibold" style={{ color: INK }}>
            {doc.renewalDate ? dateLabel(doc.renewalDate) : 'Not recorded'}
            {renewal && renewal.state === 'expired' ? ' · overdue' : ''}
          </dd>
        </div>
        {doc.licenseNumber ? (
          <div className="col-span-2 min-w-0">
            <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>License / permit number</dt>
            <dd className="truncate font-semibold" style={{ color: INK }}>{doc.licenseNumber}</dd>
          </div>
        ) : null}
        {doc.fileName ? (
          <div className="col-span-2 min-w-0">
            <dt className="font-bold uppercase tracking-wide" style={{ color: MUTED }}>File</dt>
            <dd className="truncate font-semibold" style={{ color: INK }}>{doc.fileName}</dd>
          </div>
        ) : null}
      </dl>

      {doc.notes ? <p className="mt-3 text-[13px] leading-5" style={{ color: MUTED }}>{doc.notes}</p> : null}

      {downloadError ? <p role="alert" className="mt-2 text-[12px] font-bold" style={{ color: EXPIRY_COPY.expired.text }}>{downloadError}</p> : null}

      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onView}
          disabled={!doc.fileUrl}
          className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-[13px] font-black text-white disabled:opacity-45"
          style={{ background: MAINTENANCE_NAVY }}
        >
          <FileText size={16} /> View
        </button>
        <button
          type="button"
          onClick={() => void download()}
          disabled={!doc.fileUrl || downloading}
          className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-black disabled:opacity-45"
          style={{ borderColor: HAIRLINE, color: MAINTENANCE_NAVY }}
        >
          <Download size={16} /> {downloading ? 'Saving…' : 'Download'}
        </button>
        {canManage ? (
          <>
            <button
              type="button"
              onClick={onEdit}
              className="flex min-h-11 flex-1 items-center justify-center gap-1.5 rounded-xl border text-[13px] font-black"
              style={{ borderColor: HAIRLINE, color: INK }}
            >
              <Pencil size={15} /> Edit
            </button>
            <button
              type="button"
              onClick={onDelete}
              aria-label={`Remove ${doc.title}`}
              className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border"
              style={{ borderColor: HAIRLINE, color: DANGER }}
            >
              <Trash2 size={16} />
            </button>
          </>
        ) : null}
      </div>
      {doc.uploadedAt ? <p className="mt-2 text-[11px] font-medium" style={{ color: MUTED }}>Uploaded {stampLabel(doc.uploadedAt)}</p> : null}
    </article>
  );
}

/* ── Viewer ── */

function DocumentViewer({ doc, onClose }: { doc: RegulatoryDocument; onClose: () => void }) {
  const [saveError, setSaveError] = useState('');
  const saveFile = () => {
    setSaveError('');
    downloadRegulatoryDocument(doc).catch((reason) => {
      setSaveError(errorMessage(reason, 'That file could not be downloaded. Try again.'));
    });
  };
  const isPdf = /\.pdf$/i.test(doc.fileName) || doc.fileType === 'application/pdf' || doc.fileUrl.toLowerCase().includes('.pdf');
  const isImage = /\.(jpe?g|png|heic|heif)$/i.test(doc.fileName) || doc.fileType.startsWith('image/');
  return (
    <div className="fixed inset-0 z-[135] flex flex-col bg-white">
      <header className="flex flex-wrap items-center gap-2 border-b px-3 pb-2.5" style={{ borderColor: HAIRLINE, paddingTop: 'max(env(safe-area-inset-top, 0px), 12px)' }}>
        <button
          type="button"
          onClick={onClose}
          className="flex min-h-12 items-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold"
          style={{ color: MAINTENANCE_NAVY }}
        >
          <ArrowLeft size={20} /> Back
        </button>
        <div className="min-w-0 flex-1 text-right">
          <p className="truncate text-[15px] font-black" style={{ color: INK }}>{doc.title}</p>
          <p className="truncate text-[12px] font-semibold" style={{ color: MUTED }}>
            {doc.scope === COMPANY_WIDE ? 'Company-wide' : doc.scope} · {doc.kind}
          </p>
        </div>
      </header>
      <div className="min-h-0 flex-1 overflow-auto" style={{ background: FILL }}>
        {isPdf ? (
          <div className="h-full min-h-[70vh]"><PdfViewer src={doc.fileUrl} title={doc.title} /></div>
        ) : isImage ? (
          <div className="flex min-h-full items-center justify-center p-3">
            <img src={doc.fileUrl} alt={doc.title} className="max-h-[85vh] w-auto max-w-full rounded-xl object-contain" />
          </div>
        ) : (
          <div className="flex min-h-full flex-col items-center justify-center gap-3 p-8 text-center">
            <FileText size={40} style={{ color: MUTED }} />
            <p className="text-[15px] font-bold" style={{ color: INK }}>{doc.fileName || 'Attached file'}</p>
            <p className="text-[13px]" style={{ color: MUTED }}>This file type opens on your device after a download.</p>
            <button
              type="button"
              onClick={saveFile}
              className="mt-1 flex min-h-12 items-center gap-2 rounded-xl px-5 text-[15px] font-black text-white"
              style={{ background: MAINTENANCE_NAVY }}
            >
              <Download size={17} /> Download
            </button>
          </div>
        )}
      </div>
      {saveError ? (
        <p role="alert" className="border-t px-3 py-2 text-[12px] font-bold" style={{ borderColor: HAIRLINE, background: EXPIRY_COPY.expired.fill, color: EXPIRY_COPY.expired.text }}>
          {saveError}
        </p>
      ) : null}
      <div className="flex gap-2 border-t p-3" style={{ borderColor: HAIRLINE, paddingBottom: 'max(env(safe-area-inset-bottom, 0px), 12px)' }}>
        <button
          type="button"
          onClick={saveFile}
          className="flex min-h-12 flex-1 items-center justify-center gap-2 rounded-xl text-[15px] font-black text-white"
          style={{ background: MAINTENANCE_NAVY }}
        >
          <Download size={17} /> Download
        </button>
      </div>
    </div>
  );
}

/* ── Group list ── */

type VaultMode = 'index' | 'group';

export function RegulatoryDocumentVault({
  groupId,
  vessel,
  canManage,
  uploadedBy,
  onBack,
}: {
  groupId: RegulatoryGroupId | null;
  vessel: string;
  canManage: boolean;
  uploadedBy: string;
  onBack: () => void;
}) {
  const [mode, setMode] = useState<VaultMode>(groupId ? 'group' : 'index');
  const [activeGroup, setActiveGroup] = useState<RegulatoryGroupId | null>(groupId);
  const [docs, setDocs] = useState<RegulatoryDocument[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [notice, setNotice] = useState('');
  const [scopeFilter, setScopeFilter] = useState<string>(vessel || ALL);
  const [search, setSearch] = useState('');
  const [formMode, setFormMode] = useState<'create' | 'edit' | null>(null);
  const [editing, setEditing] = useState<RegulatoryDocument | null>(null);
  const [viewer, setViewer] = useState<RegulatoryDocument | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RegulatoryDocument | null>(null);

  useEffect(() => {
    let alive = true;
    loadRegulatoryDocuments()
      .then((loaded) => { if (alive) { setDocs(loaded); setLoadError(''); } })
      .catch((reason) => { if (alive) setLoadError(errorMessage(reason, 'The document library could not be read.')); })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, []);

  const reload = async () => {
    try {
      const loaded = await loadRegulatoryDocuments();
      setDocs(loaded);
      setLoadError('');
    } catch (reason) {
      setLoadError(errorMessage(reason, 'The document library could not be read.'));
    }
  };

  const countFor = (id: RegulatoryGroupId) => docs.filter((doc) => doc.groupId === id).length;
  const dueFor = (id: RegulatoryGroupId) =>
    docs.filter((doc) => doc.groupId === id && ['expiring', 'expired'].includes(regulatoryExpiry(doc).state)).length;

  const groupDocs = useMemo(() => {
    if (!activeGroup) return [];
    const query = search.trim().toLowerCase();
    return docs
      .filter((doc) => doc.groupId === activeGroup)
      .filter((doc) => scopeFilter === ALL || doc.scope === scopeFilter)
      .filter((doc) => !query
        || doc.title.toLowerCase().includes(query)
        || doc.kind.toLowerCase().includes(query)
        || doc.issuingAuthority.toLowerCase().includes(query)
        || doc.licenseNumber.toLowerCase().includes(query))
      .sort((a, b) => {
        const rank = (doc: RegulatoryDocument) => (regulatoryExpiry(doc).state === 'expired' ? 0 : regulatoryExpiry(doc).state === 'expiring' ? 1 : regulatoryExpiry(doc).state === 'none' ? 3 : 2);
        return rank(a) - rank(b) || a.title.localeCompare(b.title);
      });
  }, [docs, activeGroup, scopeFilter, search]);

  const openGroup = (id: RegulatoryGroupId) => {
    setActiveGroup(id);
    setSearch('');
    setNotice('');
    setMode('group');
  };

  if (formMode) {
    return (
      <DocumentSheet
        mode={formMode}
        doc={editing}
        docs={docs}
        groupId={activeGroup ?? 'commercial-permits'}
        scope={scopeFilter === ALL ? REGULATORY_VESSELS[0] : scopeFilter}
        uploadedBy={uploadedBy}
        onClose={() => { setFormMode(null); setEditing(null); }}
        onSaved={(saved, replaced) => {
          setFormMode(null);
          setEditing(null);
          setNotice(replaced ? 'The stored file was replaced on the same record.' : formMode === 'create' ? 'Document saved to the library.' : 'Document updated.');
          void reload();
          if (saved.groupId) setActiveGroup(saved.groupId);
        }}
      />
    );
  }

  if (viewer) return <DocumentViewer key={viewer.id} doc={viewer} onClose={() => setViewer(null)} />;

  const header = (
    <header
      className="sticky top-0 z-30"
      style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
    >
      <div className="mx-auto grid w-full max-w-[560px] grid-cols-[auto_1fr_auto] items-start gap-2 px-3 pb-3 pt-2.5 md:max-w-[820px]">
        <button
          type="button"
          onClick={() => { if (mode === 'group' && !groupId) { setMode('index'); setActiveGroup(null); } else { onBack(); } }}
          className="mt-1 flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <ArrowLeft size={20} aria-hidden /> Back
        </button>
        <div className="flex min-w-0 items-center gap-2.5">
          <span aria-hidden className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/12 text-white">
            <FileCheck2 size={22} />
          </span>
          <h1 className="min-w-0 text-left leading-none text-white">
            <span className="block truncate text-[15px] font-bold tracking-[0.18em] text-white/70">FROG OS</span>
            <span className="mt-1 block truncate text-[22px] font-black tracking-tight">
              {mode === 'group' && activeGroup ? regulatoryGroup(activeGroup).label : 'Documents'}
            </span>
          </h1>
        </div>
        <button
          type="button"
          onClick={onBack}
          className="mt-1 flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
        >
          <X size={19} aria-hidden /> Exit
        </button>
      </div>
    </header>
  );

  if (mode === 'index') {
    return (
      <div className="fixed inset-0 z-[120] overflow-y-auto overscroll-contain bg-white" style={{ color: INK, colorScheme: 'light' }}>
        {header}
        <main className="mx-auto w-full max-w-[430px] px-4 pb-16 pt-5 md:max-w-[820px]">
          <h2 className="text-[19px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>What Can I Open?</h2>
          <p className="mt-1 text-[13px] font-semibold" style={{ color: MUTED }}>
            {loading ? 'Checking the library' : loadError ? 'The library could not be read just now.' : `${docs.length} document${docs.length === 1 ? '' : 's'} on file`}
          </p>

          {loadError ? (
            <div role="status" className="mt-3 rounded-xl border px-3 py-2.5" style={{ borderColor: '#E8C9C4', background: EXPIRY_COPY.expired.fill }}>
              <p className="text-[13px] font-semibold" style={{ color: EXPIRY_COPY.expired.text }}>{loadError}</p>
              <button type="button" onClick={() => void reload()} className="mt-1.5 min-h-11 rounded-lg px-3 text-[13px] font-extrabold underline" style={{ color: MAINTENANCE_NAVY }}>
                Try again
              </button>
            </div>
          ) : null}

          <div className="mt-3.5 space-y-3">
            {REGULATORY_GROUPS.map((group) => {
              const count = countFor(group.id);
              const due = dueFor(group.id);
              return (
                <button
                  key={group.id}
                  type="button"
                  onClick={() => openGroup(group.id)}
                  className="flex min-h-[76px] w-full items-center gap-3.5 rounded-2xl px-4 py-4 text-left text-white transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-offset-2 motion-reduce:transition-none"
                  style={{
                    background: GROUP_COLOR[group.id],
                    border: `2px solid ${GROUP_COLOR[group.id]}`,
                    boxShadow: `0 12px 24px -18px ${GROUP_COLOR[group.id]}`,
                    ['--tw-ring-color' as string]: GROUP_COLOR[group.id],
                  }}
                >
                  <span aria-hidden className="flex h-10 w-10 shrink-0 items-center justify-center">
                    {group.id === 'business-licenses' ? <Building2 size={27} strokeWidth={2.3} /> : <FileText size={27} strokeWidth={2.3} />}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 truncate text-[18px] font-extrabold leading-tight">{group.label}</span>
                      <span className="shrink-0 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-black tabular-nums" aria-label={`${count} documents`}>{count}</span>
                    </span>
                    <span className="mt-1 block text-[13px] font-medium leading-snug text-white">{group.detail}</span>
                    {due > 0 ? (
                      <span className="mt-1 flex items-center gap-1.5 text-[12px] font-bold text-white">
                        <span aria-hidden className="h-2 w-2 rounded-full bg-white" />
                        {due} need{due === 1 ? 's' : ''} attention
                      </span>
                    ) : null}
                  </span>
                  <ChevronRight size={20} className="shrink-0 text-white" aria-hidden />
                </button>
              );
            })}
          </div>

          <div className="mt-6">
            <StatusKey />
          </div>
        </main>
      </div>
    );
  }

  const group = regulatoryGroup(activeGroup ?? 'commercial-permits');

  return (
    <div className="fixed inset-0 z-[120] overflow-y-auto overscroll-contain bg-white" style={{ color: INK, colorScheme: 'light' }}>
      {header}
      <main className="mx-auto w-full max-w-[430px] px-4 pb-20 pt-5 md:max-w-[820px]">
        <p className="text-[13px] font-semibold" style={{ color: MUTED }}>{group.detail}</p>

        <div className="mt-3 flex flex-wrap gap-2">
          {[ALL, ...REGULATORY_VESSELS, COMPANY_WIDE].map((name) => {
            const selected = scopeFilter === name;
            const count = docs.filter((doc) => doc.groupId === group.id && (name === ALL || doc.scope === name)).length;
            return (
              <button
                key={name}
                type="button"
                onClick={() => setScopeFilter(name)}
                aria-pressed={selected}
                className="flex min-h-11 items-center gap-1.5 rounded-xl border px-3 text-[13px] font-bold"
                style={{
                  borderColor: selected ? MAINTENANCE_NAVY : HAIRLINE,
                  background: selected ? MAINTENANCE_NAVY : '#FFFFFF',
                  color: selected ? '#FFFFFF' : INK,
                }}
              >
                {name === COMPANY_WIDE ? 'Company-wide' : name === ALL ? 'All' : name}
                <span className="tabular-nums opacity-75">{count}</span>
              </button>
            );
          })}
        </div>

        <div className="mt-3">
          <input
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search name, type, authority or number"
            aria-label="Search this category"
            className="min-h-12 w-full rounded-xl border bg-white px-3 text-[15px] outline-none focus-visible:ring-2"
            style={fieldStyle}
          />
        </div>

        {canManage ? (
          <button
            type="button"
            onClick={() => { setEditing(null); setFormMode('create'); }}
            className="mt-3 flex min-h-[64px] w-full items-center gap-3 rounded-2xl border-2 border-dashed px-4 text-left"
            style={{ borderColor: '#B9C6D3', color: MAINTENANCE_NAVY }}
          >
            <span aria-hidden className="flex h-10 w-10 items-center justify-center rounded-xl text-white" style={{ background: MAINTENANCE_NAVY }}>
              <Plus size={22} strokeWidth={2.6} />
            </span>
            <span className="min-w-0">
              <span className="block text-[16px] font-extrabold">Add document</span>
              <span className="block text-[12px] font-semibold" style={{ color: MUTED }}>Upload a {group.short.toLowerCase()} file and its dates</span>
            </span>
          </button>
        ) : null}

        {notice ? (
          <p role="status" className="mt-3 rounded-xl border px-3 py-2.5 text-[13px] font-bold" style={{ borderColor: '#BFE3CB', background: EXPIRY_COPY.current.fill, color: EXPIRY_COPY.current.text }}>
            {notice}
          </p>
        ) : null}

        <div className="mt-4">
          <StatusKey />
        </div>

        <div className="mt-3 space-y-3">
          {loading ? (
            <div className="space-y-3" aria-hidden>
              {[0, 1].map((row) => <div key={row} className="h-40 animate-pulse rounded-2xl" style={{ background: FILL }} />)}
            </div>
          ) : groupDocs.length === 0 ? (
            <div className="rounded-2xl border border-dashed px-5 py-10 text-center" style={{ borderColor: '#C8D4DF' }}>
              <FileText size={30} className="mx-auto" style={{ color: '#9AA8B5' }} aria-hidden />
              <p className="mt-2 text-[15px] font-extrabold" style={{ color: INK }}>
                {search || scopeFilter !== ALL ? 'Nothing matches that search' : 'No documents here yet'}
              </p>
              <p className="mt-1 text-[13px] font-medium" style={{ color: MUTED }}>
                {search || scopeFilter !== ALL
                  ? 'Try another boat, or clear the search.'
                  : canManage ? 'Add the first one with the button above.' : 'A manager can add documents here.'}
              </p>
            </div>
          ) : groupDocs.map((doc) => (
            <DocumentCard
              key={doc.id}
              doc={doc}
              canManage={canManage}
              onView={() => setViewer(doc)}
              onEdit={() => { setEditing(doc); setFormMode('edit'); }}
              onDelete={() => setDeleteTarget(doc)}
            />
          ))}
        </div>

        <p className="mt-5 flex items-center gap-1.5 text-[11px] font-semibold" style={{ color: MUTED }}>
          <RotateCw size={13} aria-hidden /> Files are stored in Frogo Media. Records stay when a file is replaced.
        </p>
      </main>

      {deleteTarget ? (
        <div className="fixed inset-0 z-[140] flex items-center justify-center bg-[#102A43]/60 px-4" onClick={() => setDeleteTarget(null)}>
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Remove document"
            className="w-full max-w-[440px] rounded-2xl bg-white p-5"
            onClick={(event) => event.stopPropagation()}
          >
            <p className="text-[17px] font-black" style={{ color: INK }}>Remove this record?</p>
            <p className="mt-1 text-[13px] font-medium" style={{ color: MUTED }}>
              {deleteTarget.title} will leave the library. The file itself stays in Frogo Media.
            </p>
            <div className="mt-4 flex gap-2">
              <button type="button" onClick={() => setDeleteTarget(null)} className="min-h-12 flex-1 rounded-xl border text-[15px] font-bold" style={{ borderColor: HAIRLINE, color: INK }}>
                Keep it
              </button>
              <button
                type="button"
                onClick={() => {
                  const target = deleteTarget;
                  setDeleteTarget(null);
                  setDocs((current) => current.filter((doc) => doc.id !== target.id));
                  removeRegulatoryDocument(target, uploadedBy)
                    .then(() => {
                      setNotice('Removed from the library. The stored file is untouched.');
                    })
                    .catch((reason) => {
                      setDocs((current) => (current.some((doc) => doc.id === target.id) ? current : [target, ...current]));
                      setNotice(errorMessage(reason, 'That record could not be removed. It is still in the library.'));
                    });
                }}
                className="min-h-12 flex-1 rounded-xl text-[15px] font-black text-white"
                style={{ background: DANGER }}
              >
                Remove
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
