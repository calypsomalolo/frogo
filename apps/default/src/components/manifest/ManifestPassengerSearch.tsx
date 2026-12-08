import { useEffect, useMemo, useState } from 'react';
import { Search, ArrowRight, RefreshCw } from 'lucide-react';
import { normalizePassengerName, type PassengerSearchMatch } from '@/lib/manifestPassengerArchive';
import { loadPassengerSearchCatalog, type PassengerSearchCatalog } from '@/lib/manifestPassengerSearch';

const ink = '#111111';
const paper = '#FFFDF9';
export function ManifestPassengerSearch({ refreshToken, onSelect }: { refreshToken: number; onSelect: (match: PassengerSearchMatch) => void }) {
  const [query, setQuery] = useState('');
  const [catalog, setCatalog] = useState<PassengerSearchCatalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (refreshToken === 0) return;
    let active = true;
    setLoading(true);
    setError('');
    loadPassengerSearchCatalog().then((result) => { if (active) setCatalog(result); }).catch(() => {
      if (active) setError('Passenger history could not be refreshed. Check your connection and retry.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [refreshToken, retry]);
  const search = normalizePassengerName(query);
  const matches = useMemo(() => search ? (catalog?.matches ?? []).filter((match) => match.key.includes(search)) : [], [catalog, search]);
  const hasQuery = Boolean(search);
  const hasMatches = matches.length > 0;
  const limited = matches.length > 50;
  const emptyCatalog = catalog?.indexedReports === 0;
  const retryButton = <button type="button" onClick={() => setRetry((value) => value + 1)} className="ml-2 inline-flex min-h-11 items-center gap-2 rounded-xl border px-3 font-bold" style={{ background: paper, color: ink, borderColor: '#222222' }}><RefreshCw size={16} aria-hidden="true" />Retry</button>;
  return (
    <section className="px-3 pt-4 pb-3" style={{ color: ink, background: paper, borderBottom: '1px solid #D6D1C8', colorScheme: 'light' }} aria-label="Passenger search">
      <label htmlFor="manifest-passenger-search" className="mb-2 block text-base font-black">Search Passenger</label>
      <div className="relative">
        <Search size={22} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2" aria-hidden="true" />
        <input id="manifest-passenger-search" type="search" autoComplete="off" value={query} onChange={(event) => setQuery(event.target.value)} placeholder="First name, last name, or full name" className="min-h-14 w-full rounded-xl border py-3 pl-12 pr-4 text-base focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" style={{ background: '#FFFFFF', color: ink, borderColor: '#222222' }} aria-describedby="manifest-passenger-search-help" />
      </div>
      <p id="manifest-passenger-search-help" className="mt-2 text-xs leading-relaxed">Searches completed HTML Manifests across every vessel and month. Only names actually recorded can be found.</p>
      {loading && <div role="status" className="mt-3 space-y-2"><div className="h-5 w-52 animate-pulse rounded" style={{ background: '#EEEAE2' }} /><p className="text-xs">Preparing historical passenger search...</p></div>}
      {error && <p role="alert" className="mt-2 text-sm">{catalog ? 'Showing the last loaded passenger history. ' : ''}{error}{retryButton}</p>}
      {catalog && !loading && <p className="mt-2 text-xs">{catalog.indexedReports} archived Manifest{catalog.indexedReports === 1 ? '' : 's'} indexed.{emptyCatalog ? ' Finish a Manifest and save its final HTML report to begin.' : ''}</p>}
      {catalog?.pendingReports ? <p className="mt-2 text-xs">{catalog.pendingReports} completed session(s) have no finalized HTML yet and are not included.</p> : null}
      {catalog?.unreadableReports ? <p role="alert" className="mt-2 text-sm">{catalog.unreadableReports} archived report(s) could not be indexed. These results are incomplete.{retryButton}</p> : null}
      {catalog?.unsavedIndexes ? <p className="mt-2 text-xs">Search is available, but {catalog.unsavedIndexes} index(es) could not be saved for the next visit.{retryButton}</p> : null}
      {hasQuery && catalog && <div className="mt-3" aria-live="polite">
        {hasMatches ? <>
          <p className="mb-2 text-xs font-semibold">{matches.length} matching recorded name{matches.length === 1 ? '' : 's'}. Select a name to review its trips.</p>
          <ul className="max-h-[35vh] space-y-2 overflow-y-auto overscroll-contain p-1">
            {matches.slice(0, 50).map((match) => {
              const tripCount = new Set(match.trips.map((trip) => trip.nodeId)).size;
              const first = match.trips[0];
              const primaryOnly = match.trips.every((trip) => trip.passenger.nameSource === 'primary_guest');
              return <li key={match.key}><button type="button" onClick={() => onSelect(match)} className="flex min-h-16 w-full items-center gap-3 rounded-xl border px-4 py-3 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.99]" style={{ background: paper, color: ink, borderColor: '#BDB8AF' }}>
                <span className="min-w-0 flex-1"><span className="block break-words text-base font-bold">{match.name}</span><span className="mt-1 block break-words text-xs">{tripCount} trip{tripCount === 1 ? '' : 's'} | {first.index.dateLabel} | {first.index.vessel}</span>{primaryOnly && <span className="mt-1 block text-xs">Recorded primary guest / party name</span>}</span><ArrowRight size={20} className="shrink-0" aria-hidden="true" />
              </button></li>;
            })}
          </ul>
          {limited && <p className="mt-2 text-xs">Showing the first 50 names. Keep typing to narrow the results.</p>}
        </> : <p className="rounded-xl border px-4 py-4 text-sm" style={{ borderColor: '#D6D1C8' }}>No recorded names match this search. Try another spelling or part of the name.</p>}
      </div>}
    </section>
  );
}
