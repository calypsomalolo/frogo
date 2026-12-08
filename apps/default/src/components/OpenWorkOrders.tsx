import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, ChevronRight, ClipboardList, RefreshCw } from 'lucide-react';
import { getNodes, type GenesisNode } from '@/lib/genesis-data';
import { isVisibleMaintenanceRecord, MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { isCompleteStatus, statusLabel, updateStamp } from '@/lib/workOrderStatusUpdates';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { readField } from '@/lib/maintenanceSelects';

const PROJECT_ID = '474wkz2BmbpiHfbW';

const read = (node: GenesisNode, key: string) => readField(node, key);

type OpenRow = MaintenanceRow & { created: string };

const toRow = (node: GenesisNode): OpenRow => ({
  id: node.id,
  boat: read(node, '@boat1'),
  title: String(node.fieldValues['/text'] ?? ''),
  system: read(node, '@equip'),
  item: read(node, '@item'),
  status: read(node, '@status'),
  priority: read(node, '@prior'),
  due: read(node, '@due01'),
  person: read(node, '@assigned'),
  notes: read(node, '@notes1'),
  parts: read(node, '@parts1'),
  hours: read(node, '@hours'),
  interval: read(node, '@interval'),
  history: read(node, '@history'),
  documents: read(node, '@docs01'),
  percent: read(node, '@pcomp'),
  latestUpdate: read(node, '@lstup'),
  latestBy: read(node, '@lstby'),
  latestAt: read(node, '@lstat'),
  created: read(node, '@created'),
});

const day = (value: string) => value.slice(0, 10);
const displayDate = (value: string) =>
  value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${day(value)}T12:00:00`)) : 'Not recorded';

const isOpen = (row: OpenRow) => !isCompleteStatus(row.status);
const isOverdue = (row: OpenRow) => Boolean(row.due) && new Date(`${day(row.due)}T12:00:00`).getTime() < new Date().setHours(0, 0, 0, 0);

const priorityRank = (priority: string) => {
  const value = priority.toLowerCase();
  if (value === 'critical') return 0;
  if (value === 'high') return 1;
  if (value === 'medium') return 2;
  if (value === 'low') return 3;
  return 4;
};

// Oldest first: an empty created date sorts after every recorded date so
// newly-imported rows without the field don't jump the queue.
const createdRank = (row: OpenRow) => {
  const time = row.created ? new Date(row.created).getTime() : NaN;
  return Number.isFinite(time) ? time : Number.POSITIVE_INFINITY;
};

const statusClass = (value: string) => {
  const label = statusLabel(value);
  if (label === 'In Progress') return 'border-sky-300 bg-sky-50 text-sky-900';
  if (label === 'Waiting for Parts') return 'border-orange-300 bg-orange-50 text-orange-900';
  if (label === 'On Hold') return 'border-red-300 bg-red-50 text-red-900';
  if (label === 'Ready for Review') return 'border-cyan-300 bg-cyan-50 text-cyan-900';
  if (label === 'Scheduled') return 'border-violet-300 bg-violet-50 text-violet-900';
  if (label === 'Completed') return 'border-emerald-300 bg-emerald-50 text-emerald-900';
  return 'border-amber-300 bg-amber-50 text-amber-900';
};

const priorityClass = (value: string) =>
  value.toLowerCase() === 'critical'
    ? 'border-red-300 bg-red-50 text-red-900'
    : value.toLowerCase() === 'high'
    ? 'border-orange-300 bg-orange-50 text-orange-900'
    : 'border-gray-300 bg-gray-100 text-gray-700';

export function OpenWorkOrders({ onBack, boat }: { onBack: () => void; boat?: string }) {
  const [nodes, setNodes] = useState<GenesisNode[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [selected, setSelected] = useState<{ row: OpenRow; openStatus: boolean } | null>(null);
  const open = (row: OpenRow, openStatus = false) => setSelected({ row, openStatus });

  const refresh = useCallback(async () => {
    setError('');
    try {
      setNodes(await getNodes(PROJECT_ID));
    } catch {
      setError('Open work orders could not be loaded. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // The list must refresh the instant any screen creates, updates, or
  // completes a work order.
  useEffect(() => {
    const onChange = () => void refresh();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onChange);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onChange);
  }, [refresh]);

  const openRows = useMemo(() => {
    const rows = nodes
      .map(toRow)
      .filter(isVisibleMaintenanceRecord)
      .filter(isOpen)
      // The boat chosen on the maintenance home screen scopes this list to that boat.
      .filter((row) => !boat || row.boat.toLowerCase() === boat.toLowerCase() || row.title.toLowerCase().includes(boat.toLowerCase()));
    return rows.sort((a, b) => {
      const priorityDiff = priorityRank(a.priority) - priorityRank(b.priority);
      if (priorityDiff !== 0) return priorityDiff;
      return createdRank(a) - createdRank(b);
    });
  }, [nodes, boat]);

  if (selected) {
    return (
      <MaintenanceRecordDetail
        row={selected.row}
        openStatusUpdate={selected.openStatus}
        onBack={() => setSelected(null)}
        onSaved={() => {
          void refresh();
          setSelected(null);
        }}
      />
    );
  }

  return (
    <div className="fleet-paper fixed inset-0 z-[9991] overflow-hidden bg-[#F7F8FA] text-gray-900">
      <div className="mx-auto flex h-full max-w-[1450px] flex-col">
        <header
          className="border-b border-gray-200 bg-[#ffffff] px-4 pb-4 shadow-sm"
          style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}
        >
          <div className="flex min-h-12 items-center gap-3">
            <button
              onClick={onBack}
              aria-label="Back to Fleet Maintenance"
              className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
            >
              <ArrowLeft size={20} aria-hidden="true" />
              Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p>
              <h1 className="truncate text-xl font-black text-black">Open Work Orders</h1>
              <p className="mt-1 text-sm text-gray-500">
                {openRows.length} open work order{openRows.length === 1 ? '' : 's'} {boat ? `on ${boat}` : 'across the fleet'} · Critical and High Priority first
              </p>
            </div>
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10">
          {loading ? (
            <div className="space-y-3">
              <div className="h-32 animate-pulse rounded-xl bg-gray-200" />
              <div className="h-32 animate-pulse rounded-xl bg-gray-200" />
              <div className="h-32 animate-pulse rounded-xl bg-gray-200" />
            </div>
          ) : error ? (
            <div className="flex items-center gap-3 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">
              <AlertTriangle size={20} />
              <span>Open work orders could not be loaded. Check the connection and try again.</span>
            </div>
          ) : openRows.length ? (
            <div className="space-y-3">
              {openRows.map((row) => (
                <div key={row.id} className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
                  <button type="button" onClick={() => open(row)} className="w-full text-left active:opacity-70">
                    <div className="flex items-start gap-3">
                      <div className="min-w-0 flex-1">
                        <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{row.boat || 'Fleet'}</p>
                        <p className="mt-0.5 text-lg font-black text-black">{row.item || row.title}</p>
                        <p className="mt-1 truncate text-sm text-gray-600">{row.notes || row.title || 'No description recorded'}</p>
                      </div>
                      <ChevronRight className="mt-1 shrink-0 text-gray-400" />
                    </div>
                    <div className="mt-4 flex flex-wrap gap-2">
                      <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${priorityClass(row.priority)}`}>
                        {row.priority ? `${row.priority.charAt(0).toUpperCase()}${row.priority.slice(1)} priority` : 'Medium priority'}
                      </span>
                      <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${statusClass(row.status)}`}>{statusLabel(row.status)}</span>
                      {Boolean(row.percent) && (
                        <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-900">
                          {row.percent}% complete
                        </span>
                      )}
                      {isOverdue(row) && (
                        <span className="rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-900">Overdue</span>
                      )}
                    </div>
                    {row.latestUpdate ? (
                      <p className="mt-3 rounded-xl border border-gray-200 bg-[#F7F8FA] p-3 text-sm leading-6 text-gray-900">
                        <span className="font-bold">Latest update: </span>
                        {row.latestUpdate}
                        <span className="mt-1 block text-[11px] font-bold uppercase tracking-wide text-gray-500">
                          {row.latestBy || 'Crew not recorded'}
                          {row.latestAt ? ` · ${updateStamp(row.latestAt)}` : ''}
                        </span>
                      </p>
                    ) : null}
                    <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
                      <Meta label="Date created" value={displayDate(row.created)} />
                      <Meta label="Due date" value={displayDate(row.due)} />
                      <Meta label="Assigned" value={row.person || 'Unassigned'} />
                      <Meta label="System" value={row.system || 'Not recorded'} />
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => open(row, true)}
                    className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] active:opacity-80"
                  >
                    <RefreshCw size={17} />
                    UPDATE STATUS
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
              <ClipboardList className="mx-auto text-gray-400" />
              <p className="mt-3 font-extrabold text-black">No open work orders.</p>
            </div>
          )}
        </main>
      </div>
    </div>
  );
}

function Meta({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p>
      <p className="mt-1 truncate text-sm font-semibold text-gray-900">{value}</p>
    </div>
  );
}
