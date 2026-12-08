import { useRef, useState } from 'react';
import { DocumentScannerSheet } from './DocumentScannerSheet';

export const USCG_VESSELS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export const USCG_CATEGORIES = [
  'Certificate of Inspection',
  'Certificate of Documentation',
  'Radio Station Authorization',
  'EPIRB Registration',
  'Radio Telephony Certificate',
  'Coast Pilot',
  'Light List',
  'Fire Inspection Report',
  'Work Instruction 31',
  'Sexual Misconduct',
  'Commercial',
] as const;
/* Suggested issuing authorities shown to a manager when entering a document.
   Free-text beyond these is still allowed. */
export const USCG_AUTHORITIES = [
  'US Coast Guard',
  'National Marine Manufacturers Association (NMMA)',
  'American Boat & Yacht Council (ABYC)',
  'State of Hawaii',
  'Insurance Carrier',
  'Manufacturer',
  'Classification Society',
] as const;
export type UscgVessel = typeof USCG_VESSELS[number];
export type ComplianceForm = {
  vessel: UscgVessel;
  category: string;
  title: string;
  issuingAuthority: string;
  issueDate: string;
  expirationDate: string;
  notes: string;
};

export type UploadSource = 'pdf' | 'scan';
export type UploadResult = { fileUrl: string; fileId: string; fileName: string; fileSize: number; source: UploadSource };
type UploadTransportState = 'requesting' | 'uploading' | 'receiving';

/*
 * LOCKED VERIFIED PRODUCTION UPLOADER — SCANNER MUST CONNECT THROUGH ADAPTER ONLY
 *
 * Contract: accept one finished browser File, validate its PDF identity without
 * changing its bytes, send the unchanged File as multipart data to Taskade Media,
 * then return only the permanent Media reference to the Compliance Library mapper.
 */
const LOCKED_PRODUCTION_PDF_ENDPOINT = '/api/taskade/webhooks/01KXGPXXFYC1E78DAX11PGQ6GK/run';
const FROGO_MEDIA_UPLOAD_URL = '/api/taskade/webhooks/01KXGPXXFYC1E78DAX11PGQ6GK/run';
const LEGACY_UPLOAD_URL = FROGO_MEDIA_UPLOAD_URL;
const MEDIA_REQUEST_START_TIMEOUT_MS = 10_000;
const MEDIA_ACTIVITY_TIMEOUT_MS = 90_000;

function assertLockedPdfUploadContract(file?: File, mediaReference?: string): void {
  if (FROGO_MEDIA_UPLOAD_URL !== LOCKED_PRODUCTION_PDF_ENDPOINT || LEGACY_UPLOAD_URL !== FROGO_MEDIA_UPLOAD_URL) {
    throw new Error('The protected Frogo Compliance Library upload route has changed. Workspace-owner authorization is required before changing it.');
  }
  if (file && (typeof File === 'undefined' || !(file instanceof File))) {
    throw new Error('The protected Compliance Library upload requires a browser File object.');
  }
  if (mediaReference && !mediaReference.startsWith('https://files.taskade.com/')) {
    throw new Error('The protected Compliance Library upload requires a permanent Taskade Media reference.');
  }
}

async function validatePdfInput(file: File): Promise<void> {
  assertLockedPdfUploadContract(file);
  if (file.type !== 'application/pdf') throw new Error('Choose a PDF with MIME type application/pdf.');
  if (!file.name.toLowerCase().endsWith('.pdf')) throw new Error('Choose a file with a .pdf filename.');
  const header = new TextDecoder().decode(await file.slice(0, 1024).arrayBuffer());
  if (!header.includes('%PDF-')) throw new Error('Choose a valid PDF document.');
}

function uploadPdfToFrogoMedia(
  file: File,
  source: UploadSource,
  onProgress: (loaded: number, total: number) => void,
  onState: (state: UploadTransportState) => void,
): Promise<UploadResult> {
  assertLockedPdfUploadContract(file);
  return new Promise((resolve, reject) => {
    const body = new FormData();
    body.append('file', file);
    body.append('filename', file.name);

    const request = new XMLHttpRequest();
    const controller = new AbortController();
    let settled = false;
    let requestStarted = false;
    let startTimer = 0;
    let activityTimer = 0;

    const clearTimers = () => {
      window.clearTimeout(startTimer);
      window.clearTimeout(activityTimer);
    };
    const fail = (reason: Error) => {
      if (settled) return;
      settled = true;
      clearTimers();
      reject(reason);
    };
    const succeed = (result: UploadResult) => {
      if (settled) return;
      settled = true;
      clearTimers();
      resolve(result);
    };
    const noteActivity = (state: UploadTransportState) => {
      requestStarted = true;
      window.clearTimeout(startTimer);
      window.clearTimeout(activityTimer);
      onState(state);
      activityTimer = window.setTimeout(() => {
        controller.abort('Taskade Media stopped responding for 90 seconds. Your PDF and form details are still ready to retry.');
      }, MEDIA_ACTIVITY_TIMEOUT_MS);
    };

    controller.signal.addEventListener('abort', () => {
      if (request.readyState !== XMLHttpRequest.DONE) request.abort();
      const reason = controller.signal.reason;
      fail(new Error(typeof reason === 'string' ? reason : 'Taskade Media upload was cancelled. Your PDF is ready to retry.'));
    }, { once: true });

    request.open('POST', FROGO_MEDIA_UPLOAD_URL, true);
    request.upload.onloadstart = () => noteActivity('uploading');
    request.upload.onprogress = (event) => {
      noteActivity('uploading');
      if (event.lengthComputable) onProgress(event.loaded, event.total);
    };
    request.onloadstart = () => noteActivity('requesting');
    request.onprogress = () => noteActivity('receiving');
    request.onerror = () => fail(new Error('Frogo Media could not be reached. Check your connection and try again.'));
    request.onabort = () => fail(new Error('Taskade Media upload was cancelled. Your PDF is ready to retry.'));
    request.onload = () => {
      noteActivity('receiving');
      if (request.status < 200 || request.status >= 300) {
        const message = request.status === 413
          ? 'Taskade Media could not accept this PDF. The Compliance Library does not apply its own PDF size limit.'
          : `Frogo Media could not save this PDF (${request.status || 'network error'}). Please try again.`;
        fail(new Error(message));
        return;
      }
      try {
        const response = JSON.parse(request.responseText) as { fileUrl?: string; fileId?: string; fileName?: string; body?: { fileUrl?: string; fileId?: string; fileName?: string } };
        const result = response.body ?? response;
        if (!result.fileUrl) throw new Error('Frogo Media did not return a PDF reference.');
        assertLockedPdfUploadContract(file, result.fileUrl);
        succeed({
          fileUrl: result.fileUrl,
          fileId: result.fileId || '',
          fileName: result.fileName || file.name,
          fileSize: file.size,
          source,
        });
      } catch (error) {
        fail(error instanceof Error ? error : new Error('Frogo Media did not return a readable PDF reference.'));
      }
    };

    startTimer = window.setTimeout(() => {
      if (!requestStarted) controller.abort('Taskade Media did not begin within 10 seconds. Check your connection and retry.');
    }, MEDIA_REQUEST_START_TIMEOUT_MS);
    onState('requesting');
    request.send(body);
  });
}

/* Shared metadata form (vessel, category, name, expiration, notes) used by both inputs. */
export function ComplianceMetaFields({ form, setForm }: {
  form: ComplianceForm;
  setForm: (next: ComplianceForm) => void;
}) {
  return (
    <div className="mt-4 space-y-3">
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Vessel</span>
        <select value={form.vessel} onChange={(e) => setForm({ ...form, vessel: e.target.value as UscgVessel })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]">
          {USCG_VESSELS.map((vessel) => <option key={vessel} value={vessel}>{vessel}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Category</span>
        <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]">
          {USCG_CATEGORIES.map((category) => <option key={category} value={category}>{category}</option>)}
        </select>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Document name</span>
        <input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder="Document name" className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43] placeholder:text-[#9FB3C8]" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Issuing authority (optional)</span>
        <input value={form.issuingAuthority} onChange={(e) => setForm({ ...form, issuingAuthority: e.target.value })} list="uscg-authorities" placeholder="e.g. US Coast Guard" className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43] placeholder:text-[#9FB3C8]" />
        <datalist id="uscg-authorities">
          {USCG_AUTHORITIES.map((authority) => <option key={authority} value={authority} />)}
        </datalist>
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Issue date (optional)</span>
        <input type="date" value={form.issueDate} onChange={(e) => setForm({ ...form, issueDate: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Expiration date (optional)</span>
        <input type="date" value={form.expirationDate} onChange={(e) => setForm({ ...form, expirationDate: e.target.value })} className="min-h-11 w-full rounded-xl border border-[#D9EAF2] bg-white px-3 text-[#102A43]" />
      </label>
      <label className="block">
        <span className="mb-1 block text-xs font-bold text-[#334E68]">Notes (optional)</span>
        <textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Notes" className="min-h-20 w-full rounded-xl border border-[#D9EAF2] bg-white p-3 text-sm text-[#102A43] placeholder:text-[#9FB3C8]" />
      </label>
    </div>
  );
}

function SheetShell({ title, subtitle, children, onCancel }: { title: string; subtitle: string; children: React.ReactNode; onCancel: () => void }) {
  return (
    <div className="fixed inset-0 z-[105] flex items-end bg-[#102A43]/50">
      <div className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-[#F4FBFF] p-5 pb-8 text-[#102A43] overscroll-contain">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-black tracking-tight">{title}</h2>
            <p className="mt-1 text-xs text-[#486581]">{subtitle}</p>
          </div>
          <button onClick={onCancel} aria-label="Close" className="min-h-12 min-w-12 rounded-xl border border-[#D9EAF2] bg-white text-sm text-[#102A43]">✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* PROTECTED PRODUCTION CONFIGURATION — DO NOT MODIFY.
   LOCKED: PdfUploadSheet owns the verified native File selection, PDF validation,
   progress, error handling, and upload event behavior. Changes require explicit
   workspace-owner authorization to unlock the Compliance PDF upload path. */
export function PdfUploadSheet({ form, setForm, onCancel, onUploaded, startScanner = false }: {
  form: ComplianceForm;
  setForm: (next: ComplianceForm) => void;
  onCancel: () => void;
  onUploaded: (upload: UploadResult) => Promise<void>;
  startScanner?: boolean;
}) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [selectedPdfFile, setSelectedPdfFile] = useState<File | null>(null);
  const [scannerOpen, setScannerOpen] = useState(startScanner);
  const [scannerPages, setScannerPages] = useState(0);
  const [scannerProcessing, setScannerProcessing] = useState(false);
  const [generatedScannedFile, setGeneratedScannedFile] = useState<File | null>(null);
  const [mediaUploading, setMediaUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [uploadStage, setUploadStage] = useState('Ready');
  const [selectionMessage, setSelectionMessage] = useState('Choose the original PDF to save in Frogo Media.');
  const [error, setError] = useState('');
  /* A synchronous latch: a quick double tap cannot start a second upload. */
  const savingRef = useRef(false);

  const missingRequiredFields = [
    form.title.trim() ? '' : 'Document name',
    form.vessel ? '' : 'Vessel',
    form.category ? '' : 'Compliance category',
  ].filter(Boolean);
  const hasMissingRequiredFields = missingRequiredFields.length > 0;
  const saveDisabled = !selectedPdfFile || hasMissingRequiredFields || mediaUploading || scannerProcessing;
  const activeWork = mediaUploading || scannerProcessing;

  const chooseFile = () => fileInputRef.current?.click();

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    event.target.value = '';
    if (!file) return;
    setError('');
    setUploadProgress(1);
    setUploadStage('Validating original PDF');
    setSelectionMessage('Checking PDF…');
    try {
      await validatePdfInput(file);
      setGeneratedScannedFile(null);
      setSelectedPdfFile(file);
      setUploadProgress(0);
      setUploadStage('Ready');
      setSelectionMessage(`Ready: ${file.name}`);
    } catch (err) {
      setSelectedPdfFile(null);
      setUploadProgress(0);
      setUploadStage('Ready');
      setSelectionMessage('Choose the original PDF to save in Frogo Media.');
      setError(err instanceof Error ? err.message : 'Choose a valid PDF document.');
    }
  };

  const acceptScannedPdf = async (file: File) => {
    setError('');
    setScannerProcessing(true);
    setUploadProgress(5);
    setUploadStage('Validating scanned PDF');
    try {
      await validatePdfInput(file);
      setGeneratedScannedFile(file);
      setSelectedPdfFile(file);
      setUploadProgress(0);
      setUploadStage('Ready');
      setSelectionMessage(`Ready from scanner: ${file.name}`);
      setScannerOpen(false);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'The scanned PDF could not be readied for the Compliance Library.');
    } finally {
      setScannerProcessing(false);
    }
  };

  const cancel = () => {
    if (activeWork || savingRef.current) return;
    setSelectedPdfFile(null);
    setGeneratedScannedFile(null);
    setError('');
    setUploadProgress(0);
    setUploadStage('Ready');
    onCancel();
  };

  const save = async () => {
    if (!selectedPdfFile || hasMissingRequiredFields || activeWork || savingRef.current) return;
    savingRef.current = true;
    const source: UploadSource = generatedScannedFile === selectedPdfFile ? 'scan' : 'pdf';
    setMediaUploading(true);
    setError('');
    setUploadProgress(1);
    setUploadStage('Preparing original PDF');
    try {
      await validatePdfInput(selectedPdfFile);
      setUploadProgress(10);
      setUploadStage('Starting Taskade Media upload');
      const upload = await uploadPdfToFrogoMedia(
        selectedPdfFile,
        source,
        (loaded, total) => {
          const transferPercent = total > 0 ? Math.round((loaded / total) * 80) : 0;
          setUploadProgress(Math.max(10, Math.min(90, 10 + transferPercent)));
        },
        (state) => setUploadStage(state === 'receiving' ? 'Confirming Taskade Media response' : 'Uploading to Taskade Media'),
      );
      setUploadProgress(92);
      setUploadStage('Creating Compliance Library record');
      await onUploaded(upload);
      setUploadProgress(100);
      setUploadStage('Media and record confirmed');
      setSelectedPdfFile(null);
      setGeneratedScannedFile(null);
      setForm({ vessel: form.vessel, category: USCG_CATEGORIES[0], title: '', issuingAuthority: '', issueDate: '', expirationDate: '', notes: '' });
    } catch (err) {
      setUploadProgress(0);
      setUploadStage('Ready to retry');
      setError(err instanceof Error ? err.message : 'Frogo Media could not save this PDF. Try again.');
    } finally {
      savingRef.current = false;
      setMediaUploading(false);
    }
  };

  const scannerStatus = scannerPages > 0 ? `${scannerPages} scanner page${scannerPages === 1 ? '' : 's'} prepared` : '';
  const hasSelection = selectedPdfFile !== null;
  if (scannerOpen) {
    return <DocumentScannerSheet
      onUsePdf={acceptScannedPdf}
      onCancel={() => { setScannerOpen(false); setScannerPages(0); setScannerProcessing(false); }}
      onStateChange={({ pageCount, processing, generatedFile }) => {
        setScannerPages(pageCount);
        setScannerProcessing(processing);
        setGeneratedScannedFile(generatedFile);
      }}
    />;
  }
  return (
    <SheetShell title="Upload PDF" subtitle="Your original PDF goes directly to Frogo Media. The Compliance Library keeps only its permanent Media reference." onCancel={cancel}>
      <ComplianceMetaFields form={form} setForm={setForm} />
      <div className="mt-4 space-y-3">
        <input ref={fileInputRef} type="file" accept="application/pdf,.pdf" onChange={(event) => void handleFileChange(event)} className="hidden" />
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={chooseFile} disabled={activeWork} className="min-h-12 rounded-xl border border-dashed border-[#00A8C6]/60 bg-[#00A8C6]/10 px-3 text-xs font-bold text-[#0B6E86] disabled:opacity-50">
            {hasSelection ? 'Choose a different PDF' : 'Choose PDF'}
          </button>
          <button type="button" onClick={() => setScannerOpen(true)} disabled={activeWork} className="min-h-12 rounded-xl bg-[#0B6E86] px-3 text-xs font-bold text-white disabled:opacity-50">
            Scan Document
          </button>
        </div>
        <p role="status" className="text-xs font-semibold text-[#486581]">{selectionMessage}</p>
        {scannerStatus && <p className="text-xs font-semibold text-[#486581]">{scannerStatus}</p>}
        {activeWork && <p role="status" className="text-xs font-semibold text-[#0B6E86]">{uploadStage}: {uploadProgress}%</p>}
        <p className="text-[10px] font-black uppercase tracking-wide text-[#0B6E86]">LOCKED VERIFIED PRODUCTION UPLOADER — SCANNER MUST CONNECT THROUGH ADAPTER ONLY</p>
        {hasMissingRequiredFields && <p role="alert" className="text-xs font-semibold text-amber-800">Complete: {missingRequiredFields.join(', ')}.</p>}
      </div>
      {error && <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3"><p role="alert" className="text-xs font-semibold text-red-700">{error}</p>{hasSelection && <button type="button" onClick={() => void save()} disabled={saveDisabled} className="mt-2 min-h-10 rounded-lg bg-red-600 px-3 text-xs font-black text-white disabled:opacity-40">Retry upload</button>}</div>}
      <div className="mt-5 flex gap-2">
        <button type="button" onClick={cancel} disabled={activeWork} className="min-h-11 flex-1 rounded-xl border border-[#D9EAF2] bg-white text-sm font-bold text-[#102A43] disabled:opacity-40">Cancel</button>
        <button type="button" onClick={() => void save()} disabled={saveDisabled} className="min-h-11 flex-1 rounded-xl bg-[#00A8C6] text-sm font-bold text-white shadow-sm transition-all disabled:opacity-40">
          {mediaUploading ? 'Saving PDF…' : 'Save PDF to Compliance Library'}
        </button>
      </div>
    </SheetShell>
  );
}

