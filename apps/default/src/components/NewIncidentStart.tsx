import { useState, useCallback } from 'react';
import { createIncidentFolder, buildIncidentFolderTitle, type IncidentFolderHandle } from '@/lib/incidentReportDB';

/**
 * NEW REPORT start step.
 *
 * Collects the injured party's full name and the incident date, then creates a
 * COMPLETELY NEW incident folder with its own unique Incident Folder ID before any
 * report is opened. A new report is never placed in a previously created folder.
 */

function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

interface NewIncidentStartProps {
  boatName: string;
  onCancel: () => void;
  onFolderCreated: (folder: IncidentFolderHandle, injuredName: string, incidentDate: string) => void;
}

export function NewIncidentStart({ boatName, onCancel, onFolderCreated }: NewIncidentStartProps) {
  const [injuredName, setInjuredName] = useState('');
  const [incidentDate, setIncidentDate] = useState(todayStr());
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');

  const trimmedName = injuredName.trim();
  const canCreate = trimmedName.length > 0 && incidentDate.length > 0;
  const previewTitle = canCreate ? buildIncidentFolderTitle(trimmedName, incidentDate) : '';

  const handleCreate = useCallback(async () => {
    if (creating) return; // guards a double tap from creating two folders
    if (!trimmedName) {
      setError("Enter the injured party's full name.");
      return;
    }
    if (!incidentDate) {
      setError('Enter the date of the incident.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const folder = await createIncidentFolder({
        injuredName: trimmedName,
        incidentDate,
        vessel: boatName,
        createdBy: 'Crew',
      });
      onFolderCreated(folder, trimmedName, incidentDate);
    } catch (e) {
      const detail = e instanceof Error ? e.message : '';
      setError(detail || 'The incident folder could not be created. Please try again.');
      setCreating(false);
    }
  }, [creating, trimmedName, incidentDate, boatName, onFolderCreated]);

  return (
    <div className="fixed inset-0 z-[10680] flex items-center justify-center bg-slate-900/70 px-3" style={{ colorScheme: 'light' }}>
      <div className="w-full max-w-sm rounded-2xl border border-sky-200 bg-white p-5 shadow-2xl">
        <h2 className="text-base font-bold text-slate-900">Start a New Incident</h2>
        <p className="mt-1 text-[11px] text-slate-600">
          This creates a new incident folder on {boatName}. The first report opens inside it.
        </p>

        <div className="mt-4 flex flex-col gap-3">
          <div>
            <label htmlFor="new-incident-injured" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Injured Party Full Name
            </label>
            <input
              id="new-incident-injured"
              type="text"
              value={injuredName}
              onChange={(e) => { setInjuredName(e.target.value); setError(''); }}
              onKeyDown={(e) => { if (e.key === 'Enter' && canCreate) handleCreate(); }}
              placeholder="First and last name"
              autoComplete="name"
              autoFocus
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div>
            <label htmlFor="new-incident-date" className="mb-1 block text-[10px] font-bold uppercase tracking-wider text-slate-500">
              Date of Incident
            </label>
            <input
              id="new-incident-date"
              type="date"
              value={incidentDate}
              onChange={(e) => { setIncidentDate(e.target.value); setError(''); }}
              className="w-full rounded-md border border-slate-300 bg-white px-2.5 py-2 text-sm text-slate-900 outline-none focus:border-sky-600 focus:ring-2 focus:ring-sky-100"
            />
          </div>

          <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2">
            <p className="text-[9px] font-bold uppercase tracking-wider text-slate-500">New folder name</p>
            <p className="mt-0.5 truncate text-sm font-bold text-slate-900">
              {previewTitle || 'Enter a name and date'}
            </p>
          </div>

          {error && (
            <p role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-[11px] font-semibold text-red-800">
              {error}
            </p>
          )}
        </div>

        <div className="mt-5 flex items-center justify-end gap-2">
          <button
            onClick={onCancel}
            disabled={creating}
            aria-label="Cancel and go back"
            className="flex min-h-12 items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-bold text-slate-700 hover:bg-slate-100 disabled:opacity-40"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>
          <button
            onClick={handleCreate}
            disabled={!canCreate || creating}
            className="min-h-11 rounded-lg bg-amber-700 px-4 py-2 text-[11px] font-bold text-amber-50 hover:bg-amber-600 disabled:opacity-40"
          >
            {creating ? 'Creating folder...' : 'Create Folder & Start Report'}
          </button>
        </div>
      </div>
    </div>
  );
}
