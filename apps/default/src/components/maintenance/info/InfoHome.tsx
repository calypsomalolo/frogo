import { useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  ChevronRight,
  FileText,
  Gauge,
  History,
  Package,
  Search,
  Wrench,
  X,
} from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  equipmentForVessel,
  groupHits,
  loadInfoSnapshot,
  searchInformation,
  workOrdersForVessel,
  type InfoSearchHit,
  type InfoSnapshot,
} from '@/lib/informationCenter';
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { safeHref } from '@/lib/genesis-links';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { SearchResultScreen } from './SearchResultScreen';
import { InfoEmpty, InfoError, InfoLoading, InfoShell, VesselLogo, vesselLabel } from './InfoShell';

export type InfoDestination =
  | 'equipment'
  | 'documents'
  | 'parts'
  | 'history'
  | 'hours'
  | 'layout';

const DESTINATIONS: Array<{
  id: InfoDestination;
  label: string;
  detail: string;
  icon: typeof Wrench;
  color: string;
  shade: string;
}> = [
  { id: 'equipment', label: 'Equipment Information', detail: 'Photos, specs and service intervals', icon: Wrench, color: '#1F6FB2', shade: '#16568B' },
  { id: 'documents', label: 'Manuals & Documents', detail: 'Manuals, diagrams and instructions', icon: BookOpen, color: '#6B4CA0', shade: '#52377D' },
  { id: 'parts', label: 'Parts & Specifications', detail: 'Filters, fluids, part numbers and suppliers', icon: Package, color: '#B4761B', shade: '#8E5C13' },
  { id: 'history', label: 'Maintenance History', detail: 'Every completed job, with photos and notes', icon: History, color: '#2E7D4F', shade: '#21603B' },
  { id: 'hours', label: 'Engine Hours', detail: "Captain's Log readings and next service", icon: Gauge, color: '#C4392B', shade: '#9B2A20' },
  { id: 'layout', label: 'Vessel Layout', detail: 'Find equipment by where it sits on the boat', icon: FileText, color: '#2F4A63', shade: '#22384B' },
];

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenDestination: (destination: InfoDestination) => void;
  onOpenHistory: (rowId: string) => void;
  onOpenDocument: (url: string) => void;
  onOpenEquipment: (recordId: string) => void | Promise<void>;
};

/** The Information Center: one search field and six big doors, all for the chosen boat. */
export function InfoHome({ vessel, onBack, onOpenDestination, onOpenHistory, onOpenDocument, onOpenEquipment }: Props) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  // The complete maintenance history is read separately so a search result can open the
  // real record even when the Maintenance home screen has not cached it.
  const [historyRows, setHistoryRows] = useState<MaintenanceRow[]>([]);
  // The search result picked on this page, shown over the results list so Back returns here.
  const [picked, setPicked] = useState<InfoSearchHit | null>(null);

  // A quiet refresh keeps what is already on screen while the saved change is re-read.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setSnapshot(await loadInfoSnapshot());
    } catch {
      setError('Maintenance information could not be loaded. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
    // A failed history read must not empty the whole center, so it is reported on its own.
    // History hits then open the real record from the full history, not only from the
    // small set the Maintenance home screen happens to have cached.
    try {
      setHistoryRows(await loadWorkOrders());
    } catch {
      setHistoryRows([]);
    }
  };
  useEffect(() => {
    void load();
    // The center reloads when a crew member records work in another tab of the app.
    const refresh = () => void load({ quiet: true });
    window.addEventListener('frogo:maintenance-data-updated', refresh);
    return () => window.removeEventListener('frogo:maintenance-data-updated', refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const results = useMemo(
    () => (snapshot ? groupHits(searchInformation(snapshot, vessel, query)) : []),
    [snapshot, vessel, query],
  );
  const totalHits = results.reduce((sum, group) => sum + group.hits.length, 0);
  const searching = query.trim().length > 0;
  // A history hit prefers the record the center already holds, so the full record opens in its
  // usual reading screen; when this boat's history has not been cached the result opens here.
  // Every tap lands on a real screen: a document opens its saved file, a history hit opens the
  // record the center already holds (otherwise its own reading screen here), and an equipment or
  // parts hit opens that unit's record inside its destination.
  const openHit = (hit: InfoSearchHit) => {
    if (hit.kind === 'document') {
      const href = safeHref(hit.url);
      if (href) onOpenDocument(href);
      else setPicked(hit);
    } else if (hit.kind === 'history' && historyRows.some((row) => row.id === hit.row.id)) onOpenHistory(hit.row.id);
    else if (hit.kind === 'equipment') onOpenEquipment(hit.record.id);
    else if (hit.kind === 'part') onOpenEquipment(hit.record.id);
    else setPicked(hit);
  };

  if (picked) {
    return (
      <SearchResultScreen
        hit={picked}
        vessel={vessel}
        onBack={() => setPicked(null)}
        onOpenHistory={onOpenHistory}
      />
    );
  }

  return (
    <InfoShell title="Find Information" vessel={vessel} onBack={onBack} backLabel="Maintenance">
      <div className="flex items-center gap-3 rounded-2xl border border-[#DDE3EA] bg-white px-3 py-3">
        <VesselLogo vessel={vessel} size={52} />
        <div className="min-w-0">
          <p className="text-[12px] font-bold uppercase tracking-[0.14em] text-[#52606D]">Showing information for</p>
          <p className="truncate text-[22px] font-black leading-tight" style={{ color: MAINTENANCE_NAVY }}>
            {vesselLabel(vessel)}
          </p>
        </div>
      </div>

      <div className="mt-3">
        <label htmlFor="info-search" className="sr-only">
          Search this boat's maintenance information
        </label>
        <div className="flex items-center gap-2 rounded-2xl border-2 border-[#C3CBD5] bg-white px-3 focus-within:border-[#12294A]">
          <Search size={20} className="shrink-0 text-[#52606D]" aria-hidden />
          <input
            id="info-search"
            type="search"
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search equipment, part number, manual…"
            className="min-h-12 w-full min-w-0 bg-transparent text-[16px] font-semibold text-[#17212B] placeholder:text-[#8A94A3] focus:outline-none"
          />
          {query ? (
            <button
              type="button"
              onClick={() => setQuery('')}
              aria-label="Clear search"
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-[#52606D] hover:bg-[#F4F6F9]"
            >
              <X size={18} />
            </button>
          ) : null}
        </div>
      </div>

      {error ? (
        <div className="mt-3">
          <InfoError message={error} onRetry={() => void load()} />
        </div>
      ) : null}

      {searching ? (
        <section aria-label="Search results" className="mt-4">
          {loading && !snapshot ? (
            <InfoLoading label="Searching this boat's records…" />
          ) : totalHits === 0 ? (
            <InfoEmpty
              title={query.trim().length < 2 ? 'Keep typing' : 'Nothing matched on this boat'}
              detail={
                query.trim().length < 2
                  ? 'Type at least two letters of an equipment name, a part number, a manual title, or what was serviced.'
                  : `No record on ${vesselLabel(vessel)} contains "${query.trim()}". Try a shorter word, or a part number or model.`
              }
            />
          ) : (
            <div className="space-y-4">
              <p className="text-[13px] font-bold text-[#52606D]">
                {totalHits} {totalHits === 1 ? 'result' : 'results'} on {vesselLabel(vessel)}
              </p>
              {results.map((group) => (
                <div key={group.category}>
                  <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
                    {group.category}
                  </h2>
                  <ul className="mt-2 space-y-2">
                    {group.hits.map((hit, index) => (
                      <li key={`${group.category}-${index}`}>
                        <button
                          type="button"
                          onClick={() => openHit(hit)}
                          className="flex w-full min-h-[56px] items-center gap-3 rounded-xl border border-[#DDE3EA] bg-white px-3 py-2.5 text-left transition-colors active:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                        >
                          <span className="min-w-0 flex-1">
                            <span className="block truncate text-[15px] font-bold text-[#17212B]">
                              {hit.kind === 'equipment'
                                ? hit.record.name || 'Equipment record'
                                : hit.kind === 'history'
                                  ? hit.row.title || hit.row.item || 'Maintenance record'
                                  : hit.title}
                            </span>
                            <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">
                              {hit.kind === 'equipment'
                                ? hit.value || [hit.record.category, hit.record.location].filter(Boolean).join(' · ') || 'Equipment record'
                                : hit.kind === 'history'
                                  ? [hit.row.item, hit.row.system].filter(Boolean).join(' · ') || 'Maintenance record'
                                  : hit.kind === 'part'
                                    ? [hit.record.name, hit.detail].filter(Boolean).join(' · ')
                                    : hit.record.name}
                              {` · matched ${hit.matched}`}
                            </span>
                          </span>
                          <ChevronRight size={18} className="shrink-0 text-[#8A94A3]" aria-hidden />
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </section>
      ) : (
        <section aria-label="Browse information" className="mt-4">
          {loading && !snapshot ? (
            <InfoLoading label="Opening this boat's information…" />
          ) : (
            <div className="space-y-3">
              {DESTINATIONS.map((destination) => {
                const Icon = destination.icon;
                const count = snapshotCount(destination.id, snapshot, vessel);
                return (
                  <button
                    key={destination.id}
                    type="button"
                    onClick={() => onOpenDestination(destination.id)}
                    className="flex w-full min-h-[76px] items-center gap-3.5 rounded-2xl px-4 py-3 text-left text-white shadow-sm transition-transform active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A] focus-visible:ring-offset-2"
                    style={{ background: destination.color, borderBottom: `4px solid ${destination.shade}` }}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20">
                      <Icon size={24} aria-hidden />
                    </span>
                    <span className="min-w-0 flex-1">
                      <span className="block text-[17px] font-black leading-tight">{destination.label}</span>
                      <span className="mt-0.5 block text-[12px] font-semibold text-white/90">
                        {count || destination.detail}
                      </span>
                    </span>
                    <ChevronRight size={20} className="shrink-0 text-white/80" aria-hidden />
                  </button>
                );
              })}
            </div>
          )}
        </section>
      )}
    </InfoShell>
  );
}

/** A plain count of what is behind each door, or '' when there is nothing to count. */
function snapshotCount(id: InfoDestination, snapshot: InfoSnapshot | null, vessel: string) {
  if (!snapshot) return '';
  const onBoat = equipmentForVessel(snapshot, vessel);
  if (id === 'equipment') {
    return onBoat.length ? `${onBoat.length} equipment ${onBoat.length === 1 ? 'record' : 'records'}` : '';
  }
  if (id === 'documents') {
    // Only documents that actually open are counted, so the door never promises a file the
    // screen cannot show.
    const count = onBoat.reduce(
      (sum, record) =>
        sum +
        record.documentsList.filter((doc) => Boolean(safeHref(doc.url))).length +
        [record.manual, ...record.documents, ...record.partsDiagrams, ...record.wiring]
          .filter((url): url is string => Boolean(url && safeHref(url))).length,
      0,
    );
    return count ? `${count} ${count === 1 ? 'document' : 'documents'}` : '';
  }
  if (id === 'parts') {
    const count = onBoat.reduce((sum, record) => sum + record.partsList.length, 0);
    return count ? `${count} saved ${count === 1 ? 'part' : 'parts'}` : '';
  }
  if (id === 'history') {
    const count = workOrdersForVessel(snapshot, vessel).length;
    return count ? `${count} maintenance ${count === 1 ? 'record' : 'records'}` : '';
  }
  return '';
}
