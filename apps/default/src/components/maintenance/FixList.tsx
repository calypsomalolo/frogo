import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, CheckCircle2, CircleDot, Clock3, RefreshCw, User } from 'lucide-react';
import { getNodes, type GenesisNode } from '@/lib/genesis-data';
import { getFieldValue } from '@/lib/genesis-data/fields';
import { isVisibleMaintenanceRecord, MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { loadPhotosForWorkOrders, type WorkOrderPhoto } from '@/lib/workOrderPhotos';
import { triageGroup, TONE_STYLES, urgencySortRank, urgencyTone, priorityLabel, statusWord, TRIAGE_GROUPS, type TriageGroup } from '@/lib/workOrderTriage';
import { MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';

import { FixDetail } from '@/components/maintenance/FixDetail';

export const MAINTENANCE_PROJECT_ID = '474wkz2BmbpiHfbW';

/** A whole text field, read through the shared helper so the key forms cannot drift. */
const read = (node: GenesisNode, key: string) => getFieldValue(node, key, `/attributes/${key}`) ?? '';

/**
 * A single-select value arrives as its option id inside an object, so it is resolved
 * to the label a person reads. Any other spelling is passed through unchanged.
 */
const readSelect = (node: GenesisNode, key: string, options: Record<string, string>) => {
  const raw = readOptionId(node, key);
  return options[raw] ?? raw;
};

/** The option id a single-select actually stores, whatever shape it arrives in. */
const readOptionId = (node: GenesisNode, key: string) => {
  const raw = node.fieldValues[`/attributes/${key}`] ?? node.fieldValues[key];
  const id = raw && typeof raw === 'object' && 'optionId' in raw ? String((raw as { optionId?: unknown }).optionId ?? '') : String(raw ?? '');
  return id.trim().toLowerCase();
};

const BOAT_LABEL: Record<string, string> = { calypso: 'Calypso', malolo: 'Malolo', quicksilver: 'Quicksilver' };
const PRIORITY_LABEL: Record<string, string> = { critical: 'critical', high: 'high', medium: 'medium', low: 'low' };

/** One work order as the simple screens need it, plus fields the detail screen reuses. */
export type FixRow = {
  id: string;
  boat: string;
  title: string;
  system: string;
  item: string;
  status: string;
  priority: string;
  due: string;
  person: string;
  notes: string;
  parts: string;
  hours: string;
  history: string;
  documents: string;
  created: string;
  equipId: string;
  lastServiced: string;
  lastServiceHours: string;
  lastServiceWork: string;
  interval: string;
};

export const toFixRow = (node: GenesisNode): FixRow => ({
  id: node.id,
  boat: readSelect(node, '@boat1', BOAT_LABEL),
  title: String(node.fieldValues['/text'] ?? node.fieldValues.text ?? ''),
  system: read(node, '@equip'),
  item: read(node, '@item'),
  status: readOptionId(node, '@status'),
  priority: readSelect(node, '@prior', PRIORITY_LABEL),
  due: read(node, '@due01'),
  person: read(node, '@assigned'),
  notes: read(node, '@notes1'),
  parts: read(node, '@parts1'),
  hours: read(node, '@hours'),
  history: read(node, '@history'),
  documents: read(node, '@docs01'),
  created: read(node, '@created'),
  equipId: read(node, '@eqid1'),
  lastServiced: read(node, '@lsdte'),
  lastServiceHours: read(node, '@lshrs'),
  lastServiceWork: read(node, '@lswrk'),
  interval: read(node, '@interval'),
});

/**
 * Only the stored boat field places a work order on a vessel. A row with no boat
 * recorded is left out rather than guessed onto a boat from words in its title.
 */
const onVessel = (row: FixRow, vessel: string) => row.boat.trim().toLowerCase() === vessel.trim().toLowerCase();

export const prettyDate = (value: string) => {
  const raw = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${raw}T12:00:00`));
};

/** Newest first inside each priority band. */
const reportedRank = (row: FixRow) => {
  const time = row.created ? new Date(row.created).getTime() : NaN;
  return Number.isFinite(time) ? time : 0;
};

/**
 * One large card. Every card carries an icon, the priority word and the status
 * word, so urgency and state are never communicated by colour alone.
 */
function FixCard({ row, photo, onOpen }: { row: FixRow; photo?: WorkOrderPhoto; onOpen: () => void }) {
  const tone = TONE_STYLES[urgencyTone(row.priority, row.status)];
  const group = triageGroup(row.status);
  const ToneIcon = group === 'completed' ? CheckCircle2 : group === 'in-progress' ? Clock3 : urgencyTone(row.priority, row.status) === 'urgent' ? AlertTriangle : CircleDot;
  // Only a recorded report date is shown here. A due date is a target, not the day
  // the problem was reported, so it is never presented as one.
  const reported = prettyDate(row.created) || 'Date not recorded';
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`${row.item || row.title}. ${statusWord(row.status)}, priority ${priorityLabel(row.priority)}. Open work order.`}
      className="w-full overflow-hidden rounded-2xl bg-white text-left shadow-[0_6px_18px_-12px_rgba(18,41,74,0.6)] transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/30 motion-reduce:transition-none"
      style={{ border: `2px solid ${tone.border}` }}
    >
      <div className="flex items-center gap-2 px-3.5 py-2" style={{ background: tone.bg, borderBottom: `1px solid ${tone.border}` }}>
        <ToneIcon size={18} style={{ color: tone.text }} aria-hidden />
        <span className="min-w-0 truncate text-[13px] font-black uppercase tracking-wide" style={{ color: tone.text }}>
          {priorityLabel(row.priority)}
        </span>
        <span className="ml-auto shrink-0 rounded-full border px-2 py-0.5 text-[12px] font-extrabold" style={{ borderColor: tone.border, color: tone.text }}>
          {statusWord(row.status)}
        </span>
      </div>
      <div className="flex gap-3 px-3.5 py-3">
        {photo ? (
          <img
            src={photo.url}
            alt={`Photo of ${row.item || row.title}`}
            loading="lazy"
            decoding="async"
            className="h-[76px] w-[76px] shrink-0 rounded-xl border border-[#DDE3EA] object-cover"
          />
        ) : (
          <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-xl border border-dashed border-[#C3CBD5] bg-[#F7F8FA]" aria-hidden>
            <Camera size={24} color="#7B8794" />
          </div>
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[19px] font-extrabold leading-tight text-[#17212B]">{row.item || row.title}</p>
          {row.title && row.title !== row.item ? (
            <p className="mt-1 line-clamp-2 text-[14px] leading-snug text-[#52606D]">{row.title}</p>
          ) : row.notes ? (
            <p className="mt-1 line-clamp-2 text-[14px] leading-snug text-[#52606D]">{row.notes}</p>
          ) : null}
          <dl className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-[#52606D]">
            {row.system ? <div className="min-w-0"><dt className="sr-only">System</dt><dd className="truncate">{row.system}</dd></div> : null}
            <div><dt className="sr-only">Date reported</dt><dd>Reported {reported}</dd></div>
            <div className="flex min-w-0 items-center gap-1"><dt className="sr-only">Assigned to</dt><User size={14} aria-hidden /><dd className="truncate">{row.person || 'Not assigned'}</dd></div>
          </dl>
        </div>
      </div>
    </button>
  );
}

/**
 * "What Needs Fixing?" - the selected boat's work orders in three plain views.
 * Every row comes from the existing maintenance project; nothing is copied.
 */
export function FixList({ vessel, loading: parentLoading, error: parentError, onBack, onRetry }: {
  vessel: string;
  loading?: boolean;
  error?: string;
  onBack: () => void;
  onRetry?: () => void;
}) {
  const [rows, setRows] = useState<FixRow[]>([]);
  const [photos, setPhotos] = useState<Map<string, WorkOrderPhoto>>(new Map());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [tab, setTab] = useState<TriageGroup>('needs-fixing');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setError('');
    setLoading(true);
    try {
      const nodes = await getNodes(MAINTENANCE_PROJECT_ID);
      const all = nodes.map(toFixRow).filter(isVisibleMaintenanceRecord);
      setRows(all);
      // One read of the shared photo project gives every card its newest photo.
      try {
        const linked = await loadPhotosForWorkOrders(all.map((row) => row.id));
        const first = new Map<string, WorkOrderPhoto>();
        linked.forEach((photo) => {
          if (photo.workOrderId && !first.has(photo.workOrderId)) first.set(photo.workOrderId, photo);
        });
        setPhotos(first);
      } catch {
        setPhotos(new Map());
      }
    } catch {
      setError('The work orders could not be loaded. Check the connection, then try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void refresh(); }, [refresh]);
  useEffect(() => {
    const onChange = () => void refresh();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onChange);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, onChange);
  }, [refresh]);

  const vesselRows = useMemo(() => rows.filter((row) => onVessel(row, vessel)), [rows, vessel]);
  const grouped = useMemo(() => {
    const sort = (list: FixRow[]) => [...list].sort((a, b) => {
      const rank = urgencySortRank(a.priority, a.status) - urgencySortRank(b.priority, b.status);
      if (rank !== 0) return rank;
      return reportedRank(b) - reportedRank(a);
    });
    return {
      'needs-fixing': sort(vesselRows.filter((row) => triageGroup(row.status) === 'needs-fixing')),
      'in-progress': sort(vesselRows.filter((row) => triageGroup(row.status) === 'in-progress')),
      completed: sort(vesselRows.filter((row) => triageGroup(row.status) === 'completed')),
    } as Record<TriageGroup, FixRow[]>;
  }, [vesselRows]);

  const selected = selectedId ? vesselRows.find((row) => row.id === selectedId) ?? null : null;
  if (selected) {
    return (
      <FixDetail
        workOrderId={selected.id}
        vessel={vessel}
        onBack={() => { setSelectedId(null); void refresh(); }}
        onChanged={() => void refresh()}
      />
    );
  }

  const shown = grouped[tab];
  const logo = vesselPhoto(vessel);

  return (
    <div className="fixed inset-0 z-[9991] overflow-hidden bg-[#F7F8FA] text-[#17212B] [color-scheme:light]">
      <div className="mx-auto flex h-full max-w-[430px] flex-col md:max-w-[760px]">
        <header className="sticky top-0 z-30" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex items-center gap-2 px-3 pb-3 pt-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to the maintenance menu"
              className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[15px] font-bold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <ArrowLeft size={20} aria-hidden="true" />
              Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-white/70">{vessel}</p>
              <h1 className="truncate text-[22px] font-black leading-tight text-white">What Needs Fixing?</h1>
            </div>
            {logo ? <img src={logo} alt="" aria-hidden className="h-9 w-14 shrink-0 rounded-md bg-white object-contain p-1" /> : null}
            <button
              type="button"
              onClick={() => void refresh()}
              aria-label="Refresh work orders"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <RefreshCw size={19} className={loading ? 'animate-spin motion-reduce:animate-none' : ''} />
            </button>
          </div>
        </header>

        <div className="border-b border-[#DDE3EA] bg-white px-3 pb-3 pt-3">
          <div role="tablist" aria-label="Work order views" className="grid grid-cols-3 gap-2">
            {TRIAGE_GROUPS.map((group) => {
              const active = tab === group.id;
              return (
                <button
                  key={group.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(group.id)}
                  className="flex min-h-[56px] flex-col items-center justify-center rounded-xl px-1 text-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                  style={{
                    background: active ? MAINTENANCE_NAVY : '#F1F4F8',
                    color: active ? '#FFFFFF' : '#33414F',
                    border: `2px solid ${active ? MAINTENANCE_NAVY : '#DDE3EA'}`,
                  }}
                >
                  <span className="text-[26px] font-black leading-none tabular-nums">{grouped[group.id].length}</span>
                  <span className="mt-0.5 text-[12px] font-bold leading-tight">{group.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-12 pt-3">
          {loading || parentLoading ? (
            <div className="space-y-3" aria-busy="true" aria-live="polite">
              <p className="sr-only">Loading work orders</p>
              <div className="h-28 animate-pulse rounded-2xl bg-[#E6EBF1] motion-reduce:animate-none" />
              <div className="h-28 animate-pulse rounded-2xl bg-[#E6EBF1] motion-reduce:animate-none" />
              <div className="h-28 animate-pulse rounded-2xl bg-[#E6EBF1] motion-reduce:animate-none" />
            </div>
          ) : error || parentError ? (
            <div role="alert" className="rounded-2xl border-2 border-[#E8C9C4] bg-[#FDF3F1] p-4">
              <p className="text-[15px] font-bold" style={{ color: '#8A2B20' }}>{error || parentError}</p>
              <button
                type="button"
                onClick={() => { void refresh(); onRetry?.(); }}
                className="mt-2 min-h-11 rounded-xl px-3 text-[15px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                style={{ color: MAINTENANCE_NAVY }}
              >
                Try again
              </button>
            </div>
          ) : shown.length === 0 ? (
            <div className="mt-6 rounded-2xl border-2 border-dashed border-[#DDE3EA] bg-white p-6 text-center">
              <CheckCircle2 size={40} className="mx-auto" style={{ color: '#2E7D4F' }} aria-hidden />
              <p className="mt-3 text-[18px] font-extrabold text-[#17212B]">
                {tab === 'needs-fixing' ? `Nothing needs fixing on ${vessel}` : tab === 'in-progress' ? 'No work is in progress right now' : 'No completed work recorded yet'}
              </p>
              <p className="mt-1 text-[14px] text-[#52606D]">
                {tab === 'needs-fixing' ? 'Report a problem from the main menu and it will appear here.' : tab === 'in-progress' ? 'Start work on a job and it moves here.' : 'Completed jobs appear here with their history.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {shown.map((row) => (
                <li key={row.id}>
                  <FixCard row={row} photo={photos.get(row.id)} onOpen={() => setSelectedId(row.id)} />
                </li>
              ))}
            </ul>
          )}
          {!loading && shown.length > 0 ? (
            <p className="mt-4 text-center text-[12px] text-[#7B8794]">Hawaii time · {new Date().toLocaleDateString('en-US', { timeZone: 'Pacific/Honolulu', month: 'short', day: 'numeric', year: 'numeric' })}</p>
          ) : null}
        </main>
      </div>
    </div>
  );
}
