import { useCallback, useMemo, useState } from 'react';
import type { IncidentReport } from '@/lib/incidentReportDB';

/**
 * Completion screen shown after an incident report has been finalized and its
 * official Kahikolu LTD HTML document generated. The document is already stored
 * with the report in the incident folder; everything here is a way to hand the
 * finished file to someone else.
 */

interface IncidentFinalizeCompleteProps {
  report: IncidentReport;
  html: string;
  fileName: string;
  version: number;
  onClose: () => void;
}

function formatDate(value: string): string {
  const dateOnly = (value || '').slice(0, 10);
  const [y, m, d] = dateOnly.split('-');
  return y && m && d ? `${m}/${d}/${y}` : dateOnly;
}

export function IncidentFinalizeComplete({ report, html, fileName, version, onClose }: IncidentFinalizeCompleteProps) {
  const [previewing, setPreviewing] = useState(false);
  const [note, setNote] = useState('');

  const subject = useMemo(() => {
    const parts = [
      'Kahikolu LTD Official Incident Report',
      report.vessel || report.boatName,
      formatDate(report.incidentDate),
      report.injuredName,
    ].filter((p) => (p || '').trim());
    return parts.join(' - ');
  }, [report.vessel, report.boatName, report.incidentDate, report.injuredName]);

  const makeFile = useCallback(
    () => new File([new Blob([html], { type: 'text/html' })], fileName, { type: 'text/html' }),
    [html, fileName],
  );

  const downloadFile = useCallback(() => {
    const blob = new Blob([html], { type: 'text/html' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  }, [html, fileName]);

  const canShareFile = useCallback(() => {
    const nav = navigator as Navigator & {
      share?: (data?: ShareData) => Promise<void>;
      canShare?: (data?: ShareData) => boolean;
    };
    if (nav.share == null || nav.canShare == null) return false;
    try {
      return nav.canShare({ files: [makeFile()] });
    } catch {
      return false;
    }
  }, [makeFile]);

  const handleDownload = useCallback(() => {
    downloadFile();
    setNote(`Saved ${fileName} to this device.`);
  }, [downloadFile, fileName]);

  /**
   * Opens the device share sheet with the real .html file attached, so Mail can
   * be picked as the destination and the file travels as an attachment.
   * Where the browser cannot attach a file to a share, the file is saved to the
   * device and an email draft is opened for the crew to attach it.
   */
  const handleEmail = useCallback(async () => {
    const file = makeFile();
    if (canShareFile()) {
      try {
        await navigator.share({
          files: [file],
          title: subject,
          text: `${subject}\n\nThe official incident report is attached as an HTML file.`,
        });
        setNote('Share sheet opened with the official HTML file attached. Choose Mail, add recipients and send.');
        return;
      } catch {
        /* the crew dismissed the sheet, or this browser refused the file: fall through */
      }
    }
    downloadFile();
    const body = [
      'The Kahikolu LTD official incident report is attached.',
      '',
      `File: ${fileName}`,
      `Vessel: ${report.vessel || report.boatName}`,
      `Incident date: ${formatDate(report.incidentDate)}`,
      `Injured party: ${report.injuredName}`,
      `Report ID: ${report.id}`,
      '',
      'Attach the downloaded HTML file to this message before sending.',
    ].join('\n');
    window.location.href = `mailto:?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
    setNote(`This browser cannot attach a file for you. ${fileName} was saved to this device and an email draft was opened. Attach that file before sending.`);
  }, [makeFile, canShareFile, subject, downloadFile, fileName, report]);

  const handleShare = useCallback(async () => {
    const file = makeFile();
    if (canShareFile()) {
      try {
        await navigator.share({ files: [file], title: subject });
        setNote('Share sheet opened with the official HTML file attached.');
        return;
      } catch {
        /* dismissed or unsupported: fall through to a download */
      }
    }
    downloadFile();
    setNote(`Sharing is not available in this browser. ${fileName} was saved to this device so it can be sent from there.`);
  }, [makeFile, canShareFile, subject, downloadFile, fileName]);

  return (
    <div className="fixed inset-0 z-[10800] flex flex-col bg-slate-50 text-slate-900" style={{ colorScheme: 'light' }}>
      <div className="sticky top-0 z-10 shrink-0 border-b border-slate-300 bg-white px-3 py-2.5 shadow-sm">
        <div className="mx-auto flex max-w-2xl items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[9px] font-bold uppercase tracking-[0.18em] text-slate-500">Kahikolu LTD</p>
            <h1 className="truncate text-sm font-bold text-slate-900" style={{ fontFamily: 'Georgia, serif' }}>
              Official report finalized
            </h1>
          </div>
          <button
            onClick={onClose}
            className="min-h-11 shrink-0 rounded-lg bg-slate-900 px-5 py-2 text-sm font-bold text-white hover:bg-slate-800 active:bg-black"
          >
            Close
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-3 py-4" style={{ overscrollBehavior: 'contain' }}>
        <div className="mx-auto flex max-w-2xl flex-col gap-4">
          <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-4">
            <p className="text-sm font-bold text-emerald-900">
              {version > 1 ? `Revised final version ${version} generated.` : 'Official HTML document generated.'}
            </p>
            <p className="mt-1 text-[12px] text-emerald-900">
              Status is now FINAL. The document is stored with this report in the incident folder, and the editable
              source report is still available in Frogo.
            </p>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">File name</p>
            <p className="mt-1 break-all text-[12px] font-semibold text-slate-900">{fileName}</p>
            <dl className="mt-3 grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
              <div className="flex min-w-0 gap-2">
                <dt className="text-[11px] font-bold text-slate-500">Vessel</dt>
                <dd className="min-w-0 truncate text-[11px] text-slate-900">{report.vessel || report.boatName}</dd>
              </div>
              <div className="flex min-w-0 gap-2">
                <dt className="text-[11px] font-bold text-slate-500">Incident date</dt>
                <dd className="min-w-0 truncate text-[11px] text-slate-900">{formatDate(report.incidentDate)}</dd>
              </div>
              <div className="flex min-w-0 gap-2">
                <dt className="text-[11px] font-bold text-slate-500">Injured party</dt>
                <dd className="min-w-0 truncate text-[11px] text-slate-900">{report.injuredName || 'Not recorded'}</dd>
              </div>
              <div className="flex min-w-0 gap-2">
                <dt className="text-[11px] font-bold text-slate-500">Report ID</dt>
                <dd className="min-w-0 truncate text-[11px] text-slate-900">{report.id.slice(0, 8).toUpperCase()}</dd>
              </div>
            </dl>
          </div>

          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <button
              onClick={() => setPreviewing(true)}
              className="min-h-12 rounded-lg bg-slate-900 px-4 py-3 text-sm font-bold text-white hover:bg-slate-800 active:bg-black"
            >
              Preview Official HTML
            </button>
            <button
              onClick={handleEmail}
              className="min-h-12 rounded-lg bg-sky-800 px-4 py-3 text-sm font-bold text-white hover:bg-sky-700 active:bg-sky-900"
            >
              Email Report
            </button>
            <button
              onClick={handleDownload}
              className="min-h-12 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-100"
            >
              Download HTML
            </button>
            <button
              onClick={handleShare}
              className="min-h-12 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-100"
            >
              Share
            </button>
          </div>

          {note && (
            <p role="status" className="rounded-lg border border-sky-200 bg-sky-50 px-3 py-2 text-[11px] text-sky-900">
              {note}
            </p>
          )}

          <p className="text-[11px] leading-relaxed text-slate-600">
            The email is not sent for you. Frogo opens your device email or share screen with the official HTML file
            attached so recipients can be chosen and the message reviewed before sending.
          </p>

          <button
            onClick={onClose}
            className="min-h-12 rounded-lg border border-slate-300 bg-white px-4 py-3 text-sm font-bold text-slate-700 hover:bg-slate-100"
          >
            Close and return to Incident Reports
          </button>
        </div>
      </div>

      {previewing && (
        <div className="fixed inset-0 z-[10850] flex flex-col bg-slate-900/95">
          <div className="shrink-0 flex items-center justify-between gap-3 border-b border-slate-700 bg-slate-900 px-3 py-2.5">
            <span className="min-w-0 truncate text-[12px] font-semibold text-slate-200">{fileName}</span>
            <button
              onClick={() => setPreviewing(false)}
              className="min-h-11 shrink-0 rounded-lg bg-white px-5 py-2 text-sm font-bold text-slate-900 hover:bg-slate-200"
            >
              Close Preview
            </button>
          </div>
          <div className="flex-1 overflow-hidden bg-white">
            <iframe
              srcDoc={html}
              title={`Official incident report preview - ${fileName}`}
              className="h-full w-full border-0"
              sandbox="allow-same-origin"
            />
          </div>
        </div>
      )}
    </div>
  );
}
