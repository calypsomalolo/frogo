import { useState } from 'react';
import type { UscgCloudDocument } from '@/lib/uscgLibraryCloud';
import type { UscgVessel } from './UscgUploadSheet';

type Props = { initialVessel: UscgVessel; initialCategory?: string; onCancel: () => void; onSaved: (document: UscgCloudDocument) => void };

const diagnostics = [
  ['OCR provider', 'Not connected'],
  ['Connection status', 'Not configured'],
  ['Job ID', 'No job submitted'],
  ['Submitted time', 'Not submitted'],
  ['Current status', 'Stopped'],
  ['HTTP response code', 'No request sent'],
  ['Last error message', 'OCR service is not configured. Connect an OCR provider to continue.'],
] as const;

export function ComplianceOcrUpload({ onCancel }: Props) {
  const [showDiagnostics, setShowDiagnostics] = useState(true);
  return <div className="fixed inset-0 z-[105] flex items-end bg-black/70"><div className="max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-slate-900 p-5 pb-8 text-white overscroll-contain"><h2 className="text-lg font-black">Upload Compliance Document</h2><p className="mt-1 text-xs text-slate-400">The original PDF remains the official compliance record. A searchable viewing copy is only created after a real OCR service completes.</p><div role="alert" className="mt-5 rounded-2xl border border-amber-400/40 bg-amber-400/10 p-4"><p className="text-sm font-black text-amber-100">OCR service is not configured. Connect an OCR provider to continue.</p><p className="mt-2 text-xs leading-5 text-amber-100/75">Frogo has stopped the unfinished conversion flow. No OCR job, queue record, processing status, or Ready document has been created for this upload.</p></div><div className="mt-4 rounded-2xl border border-slate-700 bg-slate-950/60 p-4"><p className="text-sm font-bold text-sky-100">Required connection</p><p className="mt-1 text-xs leading-5 text-slate-300">Connect Azure AI Document Intelligence through a secure HTTP connection using a Document Intelligence endpoint and API key. The provider must return a job ID, status, extracted pages, tables, and text before Frogo can create the viewing copy.</p></div><button onClick={() => setShowDiagnostics((value) => !value)} className="mt-4 min-h-11 w-full rounded-xl border border-slate-600 px-3 text-left text-xs font-bold">{showDiagnostics ? 'Hide' : 'Show'} OCR diagnostics</button>{showDiagnostics && <dl className="mt-3 divide-y divide-slate-800 rounded-2xl border border-slate-700 bg-slate-950/60 px-4">{diagnostics.map(([label, value]) => <div key={label} className="py-3"><dt className="text-[10px] font-bold uppercase tracking-wide text-slate-500">{label}</dt><dd className="mt-1 text-xs text-slate-200">{value}</dd></div>)}</dl>}<div className="mt-5 flex gap-2"><button onClick={onCancel} className="min-h-11 flex-1 rounded-xl border border-slate-600 text-sm font-bold">Close</button><button onClick={() => setShowDiagnostics(true)} className="min-h-11 flex-1 rounded-xl border border-amber-400/40 text-sm font-bold text-amber-100">Retry OCR</button></div></div></div>;
}
