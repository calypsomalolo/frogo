import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Search } from 'lucide-react';

import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { sameVessel, recordedDate } from '@/lib/informationCenter';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { InfoEmpty, InfoError, InfoLoading, InfoShell } from './InfoShell';

// The same rule the existing completed-history screen uses, so both read the same records.
// The stored value is "complete"; a saved label ("Completed") and the older in-progress spellings
// are all read here so a finished job can never drop out of history because of how it was typed.
const isComplete = (row: MaintenanceRow) => {
  const status = row.status.toLowerCase().replace(/[\s_-]/g, '');
  return status === 'complete' || status === 'completed';
};
const isArchivedDuplicate = (row: MaintenanceRow) =>
  row.title.trim().toLowerCase().startsWith('archived duplicate import summary');

/** The day a completed job happened: the documented service date first, else the history text. */
const completionDate = (row: MaintenanceRow) => {
  const direct = recordedDate(row.lastServiced);
  if (direct) return (row.lastServiced ?? '').slice(0, 10);
  const iso = (row.history || '').match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] ?? '';
  return recordedDate(iso) ? iso : '';
};

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenRecord: (row: MaintenanceRow) => void;
};

/**
 * The complete history of finished jobs for this boat, with the filters a crew member
 * needs to find an old repair. This is not the 30-day recap: it reads every completed
 * record and never drops the old ones.
 */
export function HistoryScreen({ vessel, onBack, onOpenRecord }: Props) {
  const [rows, setRows] = useState<MaintenanceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [equipment, setEquipment] = useState('all');
  const [type, setType] = useState('all');
  const [employee, setEmployee] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  // A quiet refresh keeps what is already on screen while the saved change is re-read.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      const all = await loadWorkOrders();
      setRows(all.filter(isComplete).filter((row) => !isArchivedDuplicate(row)));
    } catch {
      setError('Maintenance history could not be loaded. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // Work recorded in another tab joins this history without leaving the screen.
    const refresh = () => void load({ quiet: true });
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const boatRows = useMemo(
    () =>
      rows.filter((row) => {
        // A record with no stated vessel cannot be attributed to this boat, so it stays out.
        if (!row.boat.trim()) return false;
        return sameVessel(row.boat, vessel);
      }),
    [rows, vessel],
  );

  const equipmentOptions = useMemo(
    () => [...new Set(boatRows.map((row) => row.item.trim()).filter(Boolean))].sort(),
    [boatRows],
  );
  const typeOptions = useMemo(
    () => [...new Set(boatRows.map((row) => row.system.trim()).filter(Boolean))].sort(),
    [boatRows],
  );
  const employeeOptions = useMemo(
    () => [...new Set(boatRows.map((row) => row.person.trim()).filter(Boolean))].sort(),
    [boatRows],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return boatRows
      .filter((row) => {
        if (equipment !== 'all' && row.item.trim() !== equipment) return false;
        if (type !== 'all' && row.system.trim() !== type) return false;
        if (employee !== 'all' && row.person.trim() !== employee) return false;
        const day = completionDate(row);
        if (from && (!day || day < from)) return false;
        if (to && (!day || day > to)) return false;
        if (!needle) return true;
        return [row.title, row.item, row.system, row.person, row.notes, row.lastServiceWork, row.parts]
          .join(' ')
          .toLowerCase()
          .includes(needle);
      })
      .sort((a, b) => (completionDate(b) || '').localeCompare(completionDate(a) || ''));
  }, [boatRows, query, equipment, type, employee, from, to]);

  const selectClass =
    'min-h-11 w-full rounded-xl border border-[#C3CBD5] bg-white px-3 text-[15px] font-semibold text-[#17212B] focus:border-[#12294A] focus:outline-none';

  return (
    <InfoShell title="Maintenance History" vessel={vessel} onBack={onBack} backLabel="Find Information">
      <div className="flex items-center gap-2 rounded-2xl border-2 border-[#C3CBD5] bg-white px-3 focus-within:border-[#12294A]">
        <Search size={19} className="shrink-0 text-[#52606D]" aria-hidden />
        <label htmlFor="history-search" className="sr-only">
          Search completed maintenance
        </label>
        <input
          id="history-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search activity, equipment or notes"
          className="min-h-12 w-full min-w-0 bg-transparent text-[16px] font-semibold text-[#17212B] placeholder:text-[#8A94A3] focus:outline-none"
        />
      </div>

      <div className="mt-3 grid grid-cols-2 gap-2">
        <label className="block">
          <span className="mb-1 block text-[12px] font-bold text-[#52606D]">Equipment</span>
          <select value={equipment} onChange={(event) => setEquipment(event.target.value)} className={selectClass}>
            <option value="all">All equipment</option>
            {equipmentOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-bold text-[#52606D]">Type</span>
          <select value={type} onChange={(event) => setType(event.target.value)} className={selectClass}>
            <option value="all">All types</option>
            {typeOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="mb-1 block text-[12px] font-bold text-[#52606D]">Employee</span>
          <select value={employee} onChange={(event) => setEmployee(event.target.value)} className={selectClass}>
            <option value="all">Anyone</option>
            {employeeOptions.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="mb-1 block text-[12px] font-bold text-[#52606D]">From</span>
            <input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={selectClass} />
          </label>
          <label className="block">
            <span className="mb-1 block text-[12px] font-bold text-[#52606D]">To</span>
            <input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={selectClass} />
          </label>
        </div>
      </div>

      {error ? (
        <div className="mt-3">
          <InfoError message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="mt-3">
          <InfoLoading label="Reading this boat's completed work…" />
        </div>
      ) : boatRows.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty
            title="No completed work recorded for this boat yet"
            detail="Finished jobs appear here as soon as they are recorded."
          />
        </div>
      ) : filtered.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty title="No jobs matched" detail="Try clearing a filter or a date, or a shorter search word." />
        </div>
      ) : (
        <>
          <p className="mt-3 text-[13px] font-bold text-[#52606D]">
            {filtered.length} completed {filtered.length === 1 ? 'job' : 'jobs'}
          </p>
          <ul className="mt-2 space-y-2">
            {filtered.map((row) => {
              const day = completionDate(row);
              return (
                <li key={row.id}>
                  <button
                    type="button"
                    onClick={() => onOpenRecord(row)}
                    className="flex w-full min-h-[72px] items-start gap-3 rounded-xl border border-[#DDE3EA] bg-white px-3 py-2.5 text-left transition-colors active:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[15px] font-extrabold text-[#17212B]">
                        {row.item || row.title || 'Maintenance record'}
                      </span>
                      <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">
                        {[recordedDate(day) || 'Date not recorded', row.system, row.person].filter(Boolean).join(' · ')}
                      </span>
                      {row.notes || row.lastServiceWork ? (
                        <span className="mt-1 line-clamp-2 block text-[12px] font-medium text-[#52606D]">
                          {row.lastServiceWork || row.notes}
                        </span>
                      ) : null}
                    </span>
                    <ChevronRight size={18} className="mt-1 shrink-0 text-[#8A94A3]" aria-hidden />
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="mt-3 text-[12px] font-medium text-[#8A94A3]">
            Showing every completed record for {vessel}, however old. Tap one to open the original record with its
            photos and notes.
          </p>
        </>
      )}
    </InfoShell>
  );
}

