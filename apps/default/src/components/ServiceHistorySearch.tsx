import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CalendarDays, ChevronDown, ChevronRight, ExternalLink, Paperclip, Search, SlidersHorizontal, UserRound, X } from 'lucide-react';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { documentedServiceEvent, type ServiceEvent } from '@/lib/serviceHistory';
import { linkServiceEventsToCaptainLogs, type LinkedHourReading } from '@/lib/serviceHours';
import { ENGINE_DATA_UPDATED_EVENT } from '@/lib/engineData';

type Props = {
  rows: MaintenanceRow[];
  selectedBoat: string;
  onOpenRow: (row: MaintenanceRow) => void;
};

type SearchResult = {
  event: ServiceEvent;
  row: MaintenanceRow;
};

const normalize = (value: string) => value.toLowerCase().replace(/[’']/g, '').replace(/\s+/g, ' ').trim();
const canonicalToken = (value: string) => {
  const token = normalize(value).replace(/[^a-z0-9-]/g, '');
  if (token === 'zincs' || token === 'anodes') return 'zinc';
  if (token === 'changes') return 'change';
  return token.endsWith('s') && token.length > 3 ? token.slice(0, -1) : token;
};
const queryTokens = (value: string) => normalize(value).split(/\s+/).map(canonicalToken).filter(Boolean);
const dateOnly = (value: string) => value.slice(0, 10);
const formatDate = (value: string) => value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${dateOnly(value)}T12:00:00`)) : 'Date not recorded';
const attachmentValues = (value: string) => value.split(/\n|\s*,\s*/).map((item) => item.trim()).filter(Boolean);

function resultText(result: SearchResult) {
  return normalize([
    result.event.boat,
    result.event.equipment,
    result.event.component,
    result.event.serviceType,
    result.event.workPerformed,
    result.event.person,
    result.event.notes,
    result.event.attachments,
    result.row.title,
    result.row.item,
    result.row.system,
    result.row.side,
    originalCategory(result.row),
  ].filter(Boolean).join(' '));
}

function matchesQuery(result: SearchResult, query: string) {
  const tokens = queryTokens(query);
  if (!tokens.length) return true;
  const text = queryTokens(resultText(result));
  return tokens.every((token) => text.includes(token));
}

function componentLabel(event: ServiceEvent) {
  return event.component || event.equipment || 'Other equipment';
}

const ORIGINAL_SOURCE_TABS: Record<string, Record<string, string>> = {
  calypso: {
    'general maint': 'General Maint', epirb: 'Epirb', 'main engines oil': 'Main engines Oil',
    generator: 'Generator Oil', 'generator oil': 'Generator Oil', 'fuel filters': 'Fuel Filters',
    impellers: 'Impellers and zincs', 'impellers/zincs': 'Impellers and zincs', 'impellers and zincs': 'Impellers and zincs',
    cooling: 'Cooling', transmission: 'Transmission', 'batteries/electrical': 'Batteries/Electrical', plumbing: 'Plumbing',
  },
  malolo: {
    'general maint': 'General Maint', epirb: 'Epirb', 'main engines oil': 'Main engines Oil',
    'fuel filters': 'Fuel Filters', transmission: 'Transmission', impellers: 'Impellers',
    'batteries/electrical': 'Batteries/Electrical', rudders: 'Rudders', plumbing: 'Plumbing',
  },
  quicksilver: {
    'general maint': 'General Maint', epirb: 'Epirb', 'main engines oil': 'Main engines Oil',
    'fuel filters': 'Fuel Filters', transmission: 'Transmission', generator: 'Generator Oil', 'generator oil': 'Generator Oil',
    'batteries/electrical': 'Batteries/Electrical', impellers: 'Impellers and zincs',
    'impellers/zincs': 'Impellers and zincs', 'impellers and zincs': 'Impellers and zincs',
    'bf60 honda engine oil': 'BF60 Honda engine Oil',
  },
};

function originalCategory(row: MaintenanceRow) {
  const sourceRow = row.sourceRow?.trim() ?? '';
  const sourceTab = sourceRow.replace(/ [pP][0-9]+.*$| [rR][0-9]+.*$/, '').trim().toLowerCase();
  return ORIGINAL_SOURCE_TABS[normalize(row.boat)]?.[sourceTab] ?? 'Uncategorized';
}

export function ServiceHistorySearch({ rows, selectedBoat, onOpenRow }: Props) {
  const [query, setQuery] = useState('');
  const [boat, setBoat] = useState(selectedBoat);
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [showAllCategories, setShowAllCategories] = useState(false);
  const [component, setComponent] = useState('All Components');
  const [serviceType, setServiceType] = useState('All Service Types');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);

  const [linkedHours, setLinkedHours] = useState<Map<string, LinkedHourReading[]>>(new Map());
  const [hoursLoading, setHoursLoading] = useState(false);

  useEffect(() => {
    setBoat(selectedBoat);
    setSelectedCategory(null);
    setShowAllCategories(false);
  }, [selectedBoat]);

  const allResults = useMemo<SearchResult[]>(() => {
    const seen = new Set<string>();
    return rows
      .map((row) => {
        const event = documentedServiceEvent(row);
        return event ? { event, row } : null;
      })
      .filter((result): result is SearchResult => Boolean(result))
      .filter((result) => {
        const key = [
          normalize(result.event.boat),
          normalize(componentLabel(result.event)),
          normalize(result.event.serviceType),
          result.event.date,
          normalize(result.event.workPerformed),
          normalize(result.event.hours),
          normalize(result.event.person),
          normalize(result.event.notes),
          normalize(result.event.attachments),
        ].join('|');
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((left, right) => right.event.date.localeCompare(left.event.date));
  }, [rows]);

  useEffect(() => {
    let cancelled = false;
    setHoursLoading(true);
    void linkServiceEventsToCaptainLogs(allResults).then((next) => {
      if (!cancelled) setLinkedHours(next);
    }).finally(() => {
      if (!cancelled) setHoursLoading(false);
    });
    return () => { cancelled = true; };
  }, [allResults]);

  useEffect(() => {
    const refresh = () => {
      setHoursLoading(true);
      void linkServiceEventsToCaptainLogs(allResults).then(setLinkedHours).finally(() => setHoursLoading(false));
    };
    window.addEventListener(ENGINE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(ENGINE_DATA_UPDATED_EVENT, refresh);
  }, [allResults]);

  const components = useMemo(() => [...new Set(allResults.map(({ event }) => componentLabel(event)).filter(Boolean))].sort(), [allResults]);
  const serviceTypes = useMemo(() => [...new Set(allResults.map(({ event }) => event.serviceType).filter(Boolean))].sort(), [allResults]);
  const boats = ['All Boats', ...[...new Set([selectedBoat === 'All Boats' ? '' : selectedBoat, ...allResults.map(({ event }) => event.boat)].filter(Boolean))].sort()];
  const boatResults = useMemo(() => allResults.filter(({ event, row }) => boat === 'All Boats' || normalize(event.boat) === normalize(boat) || normalize(row.boat) === normalize(boat)), [allResults, boat]);
  const categories = useMemo(() => {
    const counts = new Map<string, number>();
    boatResults.forEach(({ row }) => {
      const category = originalCategory(row);
      counts.set(category, (counts.get(category) ?? 0) + 1);
    });
    return [...counts.entries()].sort(([left], [right]) => left === 'Uncategorized' ? 1 : right === 'Uncategorized' ? -1 : left.localeCompare(right));
  }, [boatResults]);

  const results = useMemo(() => boatResults.filter((result) => {
    const { event, row } = result;
    const matchesCategory = !selectedCategory || originalCategory(row) === selectedCategory;
    const matchesComponent = component === 'All Components' || componentLabel(event) === component;
    const matchesServiceType = serviceType === 'All Service Types' || event.serviceType === serviceType;
    const matchesFrom = !fromDate || event.date >= fromDate;
    const matchesTo = !toDate || event.date <= toDate;
    return matchesCategory && matchesComponent && matchesServiceType && matchesFrom && matchesTo && matchesQuery(result, query);
  }), [boatResults, component, fromDate, query, selectedCategory, serviceType, toDate]);

  const groups = useMemo(() => {
    const grouped = new Map<string, SearchResult[]>();
    results.forEach((result) => {
      const key = `${result.event.boat}||${componentLabel(result.event)}`;
      grouped.set(key, [...(grouped.get(key) ?? []), result]);
    });
    return [...grouped.entries()].sort(([, left], [, right]) => right[0].event.date.localeCompare(left[0].event.date));
  }, [results]);

  const showResults = Boolean(selectedCategory || showAllCategories || query.trim() || component !== 'All Components' || serviceType !== 'All Service Types' || fromDate || toDate);
  const hasFilters = Boolean(query || boat !== selectedBoat || component !== 'All Components' || serviceType !== 'All Service Types' || fromDate || toDate || selectedCategory);
  const chooseBoat = (nextBoat: string) => {
    setBoat(nextBoat);
    setSelectedCategory(null);
    setShowAllCategories(false);
  };
  const clearFilters = () => {
    setQuery('');
    setBoat(selectedBoat);
    setComponent('All Components');
    setServiceType('All Service Types');
    setFromDate('');
    setToDate('');
    setSelectedCategory(null);
    setShowAllCategories(false);
  };

  return (
    <section aria-labelledby="service-history-search" className="rounded-3xl bg-white shadow-sm ring-1 ring-black/5">
      <div className="border-b border-gray-100 px-5 py-5 md:px-7">
        <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
          <div>
            <p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">Maintenance records</p>
            <h2 id="service-history-search" className="mt-1 text-2xl font-black text-black">Search Service History</h2>
            <p className="mt-1 max-w-2xl text-sm leading-6 text-gray-600">Search completed work and documented historical services across Calypso, Malolo, and Quicksilver. Zinc, zincs, and anodes are treated as the same service term.</p>
          </div>
          <span className="rounded-full bg-gray-100 px-3 py-1.5 text-xs font-black text-gray-700">{results.length} {results.length === 1 ? 'event' : 'events'}</span>
        </div>
        <div className="mt-5 flex flex-col gap-3 lg:flex-row">
          <label className="relative min-w-0 flex-1">
            <span className="sr-only">Search service history</span>
            <Search size={19} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-gray-500" />
            <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search oil change, Calypso main engine, Malolo generator, zincs..." className="min-h-14 w-full rounded-2xl bg-gray-50 pl-12 pr-4 text-base font-bold text-gray-900 outline-none ring-1 ring-gray-200 placeholder:text-gray-400 focus:ring-4 focus:ring-gray-200" />
          </label>
          <button type="button" onClick={() => setFiltersOpen((open) => !open)} aria-expanded={filtersOpen} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-black px-5 text-sm font-black text-white transition hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-300"><SlidersHorizontal size={18} />Filters <ChevronDown size={17} className={filtersOpen ? 'rotate-180 transition' : 'transition'} /></button>
        </div>
        {selectedCategory ? <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-gray-200 bg-gray-50 p-3 sm:flex-row sm:items-center"><button type="button" onClick={() => { setSelectedCategory(null); setShowAllCategories(false); }} className="flex min-h-11 items-center justify-center gap-2 self-start rounded-xl bg-white px-3 text-sm font-black text-gray-800 ring-1 ring-gray-200 hover:bg-gray-100"><ArrowLeft size={16} />Back to Categories</button><p className="min-w-0 flex-1 text-sm font-bold text-gray-700">{boat === 'All Boats' ? 'All boats' : boat} <span className="text-gray-400">·</span> <span className="text-gray-950">{selectedCategory}</span></p><button type="button" onClick={() => { setSelectedCategory(null); setShowAllCategories(true); }} className="min-h-11 rounded-xl bg-black px-4 text-sm font-black text-white hover:bg-gray-800">Search all categories</button></div> : <div className="mt-4"><div className="mb-3"><h3 className="text-sm font-black uppercase tracking-wide text-gray-900">Browse original categories</h3><p className="mt-1 text-xs text-gray-500">{boat === 'All Boats' ? 'All boats' : boat} · choose a source section</p></div>{categories.length ? <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">{categories.map(([category, count]) => <button key={category} type="button" onClick={() => { setSelectedCategory(category); setShowAllCategories(false); }} className="flex min-h-14 items-center justify-between gap-3 rounded-xl border border-gray-200 bg-white px-4 text-left transition hover:border-gray-400 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200"><span className="min-w-0 truncate text-sm font-black text-gray-900">{category}</span><span className="flex shrink-0 items-center gap-2 text-xs font-bold tabular-nums text-gray-500">{count}<ChevronRight size={16} /></span></button>)}</div> : <p className="rounded-xl border border-dashed border-gray-300 bg-white p-4 text-sm text-gray-600">No documented categories for this boat yet. Records without a reliable source tab appear under Uncategorized.</p>}</div>}
        {filtersOpen && <div className="mt-4 grid gap-3 rounded-2xl bg-gray-50 p-4 sm:grid-cols-2 lg:grid-cols-3">
          <FilterSelect label="Boat" value={boat} onChange={chooseBoat} options={boats} />
          <FilterSelect label="Component" value={component} onChange={setComponent} options={['All Components', ...components]} />
          <FilterSelect label="Service type" value={serviceType} onChange={setServiceType} options={['All Service Types', ...serviceTypes]} />
          <DateFilter label="From date" value={fromDate} onChange={setFromDate} />
          <DateFilter label="To date" value={toDate} onChange={setToDate} />
          {hasFilters && <button type="button" onClick={clearFilters} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-white px-4 text-sm font-black text-gray-800 ring-1 ring-gray-200 hover:bg-gray-100"><X size={16} />Clear filters</button>}
        </div>}
      </div>
      <div className="p-4 md:p-6">
        {!allResults.length ? <div className="rounded-2xl bg-gray-50 p-8 text-center"><p className="font-black text-gray-900">No documented service history yet</p><p className="mt-1 text-sm text-gray-600">Genuine completed work will appear here when it has a documented date and service details.</p></div> : showResults ? <div><div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-xl bg-gray-50 px-4 py-3"><p className="text-sm font-bold text-gray-700">{selectedCategory ? `Showing ${selectedCategory}` : 'Searching all categories'} for {boat === 'All Boats' ? 'all boats' : boat}</p>{selectedCategory && <button type="button" onClick={() => { setSelectedCategory(null); setShowAllCategories(true); }} className="min-h-11 rounded-lg px-3 text-sm font-black text-gray-900 underline underline-offset-2">Search all categories</button>}</div>{!results.length ? <div className="rounded-2xl bg-orange-50 p-8 text-center"><p className="font-black text-orange-900">No matching service events</p><p className="mt-1 text-sm text-orange-800">Try another term, a different category, or a wider date range.</p></div> : <div className="space-y-5">{groups.map(([key, group]) => { const [groupBoat, groupComponent] = key.split('||'); return <section key={key} aria-label={`${groupBoat} ${groupComponent}`} className="overflow-hidden rounded-2xl bg-gray-50 ring-1 ring-gray-200"><div className="flex flex-col gap-1 border-b border-gray-200 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"><h3 className="font-black text-gray-950">{groupBoat} <span className="font-normal text-gray-500">·</span> {groupComponent}</h3><span className="text-xs font-black uppercase tracking-wide text-gray-500">{group.length} {group.length === 1 ? 'event' : 'events'}</span></div><div className="divide-y divide-gray-200">{group.map(({ event, row }) => <ServiceEventCard key={`${event.id}:${row.id}`} event={event} row={row} linkedHours={linkedHours.get(event.id) ?? []} hoursLoading={hoursLoading} onOpenRow={onOpenRow} />)}</div></section>; })}</div>}</div> : null}
      </div>
    </section>
  );
}

function FilterSelect({ label, value, onChange, options }: { label: string; value: string; onChange: (value: string) => void; options: string[] }) {
  return <label className="block"><span className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">{label}</span><select value={value} onChange={(event) => onChange(event.target.value)} className="min-h-12 w-full rounded-xl bg-white px-3 text-sm font-bold text-gray-900 outline-none ring-1 ring-gray-200 focus:ring-4 focus:ring-gray-200">{options.map((option) => <option key={option}>{option}</option>)}</select></label>;
}

function DateFilter({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
  return <label className="block"><span className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">{label}</span><span className="relative block"><CalendarDays size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" /><input type="date" value={value} onChange={(event) => onChange(event.target.value)} className="min-h-12 w-full rounded-xl bg-white pl-10 pr-3 text-sm font-bold text-gray-900 outline-none ring-1 ring-gray-200 focus:ring-4 focus:ring-gray-200" /></span></label>;
}

function ServiceEventCard({ event, row, linkedHours, hoursLoading, onOpenRow }: { event: ServiceEvent; row: MaintenanceRow; linkedHours: LinkedHourReading[]; hoursLoading: boolean; onOpenRow: (row: MaintenanceRow) => void }) {
  const attachments = attachmentValues(event.attachments);
  const displayedHours = event.hours ? [{ value: event.hours, label: 'Recorded at service.', meter: componentLabel(event), logDate: '', sourceUrl: '' }] : linkedHours;
  return <article className="bg-white p-4 md:p-5"><div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between"><div className="min-w-0"><div className="flex flex-wrap items-center gap-2 text-sm"><span className="font-black text-gray-950">{formatDate(event.date)}</span><span className="text-gray-400">·</span><span className="font-bold text-gray-600">{event.serviceType || 'Service event'}</span></div><p className="mt-2 text-xs font-black uppercase tracking-wide text-gray-500">{event.boat} · {originalCategory(row)} · {componentLabel(event)}</p><h4 className="mt-1 text-lg font-black text-gray-950">{event.workPerformed}</h4><div className="mt-2 rounded-xl bg-blue-50 p-3"><p className="text-[11px] font-black uppercase tracking-wide text-blue-900">Service hours</p>{hoursLoading && !event.hours ? <p className="mt-1 text-sm font-bold text-blue-800">Checking same-day Captain’s Log...</p> : displayedHours.length ? <div className="mt-1 space-y-1">{displayedHours.map((reading) => <div key={`${reading.meter}:${reading.value}:${reading.label}`} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-bold text-blue-950"><span>{reading.meter}: {reading.value} hrs</span><span className="text-blue-700">· {reading.label}</span>{reading.sourceUrl && <a href={reading.sourceUrl} target="_blank" rel="noreferrer" className="underline" onClick={(click) => click.stopPropagation()}>Open source Captain’s Log</a>}</div>)}</div> : <p className="mt-1 text-sm font-bold text-blue-800">Hours unavailable.</p>}</div><div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600">{event.person && <span className="flex items-center gap-1"><UserRound size={15} />{event.person}</span>}{event.notes && <span className="line-clamp-2">Notes: {event.notes}</span>}</div>{attachments.length > 0 && <div className="mt-3 flex flex-wrap gap-2">{attachments.map((attachment) => /^https?:\/\//i.test(attachment) ? <a key={attachment} href={attachment} target="_blank" rel="noreferrer" onClick={(click) => click.stopPropagation()} className="flex min-h-10 items-center gap-1.5 rounded-lg bg-gray-100 px-3 text-xs font-black text-gray-800 hover:bg-gray-200"><Paperclip size={14} />Attachment <ExternalLink size={13} /></a> : <span key={attachment} className="flex min-h-10 items-center gap-1.5 rounded-lg bg-gray-100 px-3 text-xs font-black text-gray-600"><Paperclip size={14} />{attachment}</span>)}</div>}</div><button type="button" onClick={() => onOpenRow(row)} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-black px-4 text-sm font-black text-white hover:bg-gray-800 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-300"><ExternalLink size={16} />Open original record</button></div></article>;
}
