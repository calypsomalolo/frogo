import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, X, RefreshCw, Share2, Download } from 'lucide-react';
import { passengerHtmlFile, sharePassengerHtml, downloadPassengerHtml, PASSENGER_ATTENDANCE_NOTE, PASSENGER_TAB_NOTE, PASSENGER_NOTES_NOTE, PASSENGER_CONDITIONS_NOTE } from '@/lib/manifestPassengerExport';
import { cn } from '@/lib/utils';
import { loadArchivedPassengerTrips } from '@/lib/manifestPassengerSearch';
import type { ArchivedTable, PassengerSearchMatch, PassengerTripReference } from '@/lib/manifestPassengerArchive';

const paper = '#FBF7EF';
const surface = '#FFFDF9';
const ink = '#111111';
const line = '#D6D1C8';
const buttonStyle = { background: surface, color: ink, borderColor: '#222222' };
const buttonClass = 'inline-flex min-h-14 items-center justify-center gap-2 rounded-xl border px-4 py-3 text-sm font-black focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 active:scale-[0.99]';
type HistoryRecord = Awaited<ReturnType<typeof loadArchivedPassengerTrips>>[number];
function referenceKey(reference: PassengerTripReference): string { return `${reference.nodeId}:${reference.passenger.partyOrdinal}`; }
function DetailList({ items }: { items: Array<[string, string]> }) {
  return <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">{items.map(([label, value], index) => <div key={`${label}:${index}`} className="min-w-0"><dt className="text-xs font-bold">{label}</dt><dd className="mt-1 whitespace-pre-wrap break-words text-sm leading-relaxed tabular-nums">{value || 'Not recorded'}</dd></div>)}</dl>;
}
function SavedTable({ table, label, empty }: { table: ArchivedTable; label: string; empty: string }) {
  const hasRows = table.rows.length > 0;
  return hasRows ? <div className="overflow-x-auto rounded-lg border" style={{ borderColor: line }}><table className="w-full min-w-[480px] border-collapse text-left text-sm"><caption className="sr-only">{label}</caption><thead><tr>{table.headers.map((header, index) => <th key={`${header}:${index}`} scope="col" className="border-b px-3 py-3 align-top text-xs font-black" style={{ background: paper, borderColor: line }}>{header}</th>)}</tr></thead><tbody>{table.rows.map((row, index) => <tr key={index}>{row.map((value, column) => <td key={column} className="border-b px-3 py-3 align-top whitespace-pre-wrap break-words tabular-nums" style={{ borderColor: line }}>{value || 'Not recorded'}</td>)}</tr>)}</tbody></table></div> : <p className="text-sm leading-relaxed">{empty}</p>;
}
function SummarySection({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="rounded-xl border p-4 sm:p-6" style={{ background: surface, borderColor: line }}><h3 className="mb-4 border-b pb-3 text-base font-black" style={{ borderColor: '#222222' }}>{title}</h3>{children}</section>;
}
function TripSummary({ record }: { record: HistoryRecord }) {
  const { reference, summary, error } = record;
  const { index, passenger } = reference;
  if (!summary) return <article className="rounded-xl border p-5" style={{ borderColor: line, background: surface }}><h2 className="font-black">{index.dateLabel} | {index.vessel} | {index.tripType}</h2><p role="alert" className="mt-3 text-sm">{error}</p></article>;
  return <article className="space-y-4" aria-label={`${index.dateLabel}, ${index.vessel}, ${index.tripType}, Party ${passenger.partyNumber}`}>
    <div className="border-b pb-3" style={{ borderColor: '#222222' }}><h2 className="text-lg font-black sm:text-xl">{index.dateLabel} | {index.vessel} | {index.tripType}</h2><p className="mt-1 text-sm">Party {passenger.partyNumber} | {passenger.partyName}</p><p className="mt-2 text-xs">Manifest information is read-only from the original completed HTML. Captain’s Log source and availability are identified below. All saved timestamps are Hawaii Standard Time.</p></div>
    <p className="rounded-xl border p-4 text-sm leading-relaxed" style={{ background: surface, borderColor: line }}>{summary.identityNotice}</p>
    <SummarySection title="Passenger"><DetailList items={summary.passenger} /></SummarySection>
    <SummarySection title="Trip Information"><DetailList items={summary.trip} /></SummarySection>
    <SummarySection title="CAPTAIN'S LOG / OPERATING CONDITIONS">
      <p className="mb-4 text-sm leading-relaxed">{summary.conditionsNotice}</p>
      <DetailList items={summary.operating} />
    </SummarySection>
    <SummarySection title="SNORKEL DESTINATION CONDITIONS">
      {summary.destinations.length ? <div className="space-y-6">{summary.destinations.map((stop, position) => <section key={`${stop.title}:${position}`}><h4 className="mb-3 font-black">{stop.title}</h4><DetailList items={stop.details} /></section>)}</div> : <p className="text-sm leading-relaxed">{summary.destinationNotice}</p>}
      <p className="mt-4 text-xs leading-relaxed">{PASSENGER_CONDITIONS_NOTE}</p>
    </SummarySection>
    <SummarySection title="WEATHER & OCEAN CONDITIONS">
      {summary.weather.length ? <DetailList items={summary.weather} /> : <p className="text-sm">No applicable weather/ocean conditions were recorded or available.</p>}
      <p className="mt-4 text-xs leading-relaxed">{summary.weatherNotice}</p>
    </SummarySection>
    <SummarySection title="Check-In History">
      {summary.checkIns.length ? <div className="space-y-5">{summary.checkIns.map((stage, position) => <section key={`${stage.stage}:${position}`}><h4 className="font-black">{stage.stage}</h4><p className="mt-1 mb-3 text-xs">{stage.completion}</p><SavedTable table={stage.table} label={stage.stage} empty="No check-in record could be associated with this passenger’s party in the archive." /></section>)}</div> : <p className="text-sm">No check-in stages were recorded in this archive.</p>}
    </SummarySection>
    <SummarySection title="Onboard Guest Tab">
      {summary.tab.length ? <DetailList items={summary.tab} /> : <p className="text-sm">No Guest Tab record could be associated with this passenger’s party.</p>}
      <h4 className="mt-5 mb-3 font-black">Items and Quantities</h4><SavedTable table={summary.items} label="Archived Guest Tab items and quantities" empty="No items recorded in the archived party tab." /><p className="mt-3 text-xs">{PASSENGER_TAB_NOTE}</p>
    </SummarySection>
    <SummarySection title="Notes">
      {summary.notes.length ? <DetailList items={summary.notes} /> : <p className="text-sm">No notes or exceptions recorded for this party or trip.</p>}
      <p className="mt-4 text-xs">{PASSENGER_NOTES_NOTE}</p>
    </SummarySection>
  </article>;
}
export default function ManifestPassengerSummaryPage({ match, onBack, onClose }: { match: PassengerSearchMatch; onBack: () => void; onClose: () => void }) {
  const [records, setRecords] = useState<HistoryRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  const [sharing, setSharing] = useState(false);
  const [exportNotice, setExportNotice] = useState('');
  const [exportError, setExportError] = useState('');
  const shareLock = useRef(false);
  const [selection, setSelection] = useState(referenceKey(match.trips[0]));
  const title = useRef<HTMLHeadingElement>(null);
  const scroller = useRef<HTMLDivElement>(null);
  useEffect(() => { title.current?.focus(); }, []);
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    loadArchivedPassengerTrips(match.trips).then((result) => { if (active) setRecords(result); }).catch(() => {
      if (active) setError('The original archived Manifests could not be loaded. Check your connection and retry.');
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [match, retry]);
  const allTrips = selection === 'all';
  const selectedRecords = allTrips ? records : records.filter((record) => referenceKey(record.reference) === selection);
  const hasRecords = selectedRecords.length > 0;
  const tripCount = new Set(match.trips.map((trip) => trip.nodeId)).size;
  const exportDisabled = loading || Boolean(error) || !hasRecords || selectedRecords.some((record) => !record.summary) || sharing;
  const choose = (value: string) => { setSelection(value); setExportNotice(''); setExportError(''); scroller.current?.scrollTo({ top: 0 }); };
  const exportSummary = async (downloadOnly = false) => {
    if (exportDisabled || shareLock.current) return;
    shareLock.current = true;
    setSharing(true); setExportNotice(''); setExportError('');
    try {
      const file = passengerHtmlFile(match.name, selectedRecords, tripCount, allTrips);
      if (downloadOnly) {
        downloadPassengerHtml(file);
        setExportNotice('Full HTML download requested. Open the saved file in a browser to read or print.');
      } else setExportNotice(await sharePassengerHtml(file));
    } catch (failure) {
      setExportError(failure instanceof Error ? failure.message : 'The passenger HTML could not be exported. Try Download HTML or retry history.');
    } finally { shareLock.current = false; setSharing(false); }
  };
  return <div className="fixed inset-0 z-[10500] flex flex-col" role="dialog" aria-modal="true" aria-labelledby="passenger-summary-title" style={{ background: paper, color: ink, colorScheme: 'light' }}>
    <header className="sticky top-0 z-10 flex shrink-0 flex-wrap items-center gap-3 border-b px-4 py-3" style={{ background: surface, borderColor: line }}>
      <button type="button" onClick={onBack} className={buttonClass} style={buttonStyle}><ArrowLeft size={18} aria-hidden="true" />BACK</button>
      <div className="min-w-0 flex-1"><h1 ref={title} tabIndex={-1} id="passenger-summary-title" className="text-lg font-black focus-visible:outline focus-visible:outline-2">Passenger Summary</h1><p className="mt-1 break-words text-sm">{match.name}</p></div>
      <button type="button" onClick={onClose} className={buttonClass} style={buttonStyle}><X size={18} aria-hidden="true" />CLOSE</button>
    </header>
    <div ref={scroller} className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-5 sm:px-6"><main className="mx-auto w-full max-w-5xl space-y-6">
      <section className="rounded-xl border p-4 sm:p-6" style={{ background: surface, borderColor: line }} aria-label="Trip history">
        <h2 className="text-lg font-black">Trip History</h2><p className="mt-2 text-sm">{tripCount} matching archived trip{tripCount === 1 ? '' : 's'}. {PASSENGER_ATTENDANCE_NOTE}</p>
        <label htmlFor="passenger-history-trip" className="mt-4 mb-2 block text-sm font-bold">Select an individual trip</label>
        <select id="passenger-history-trip" value={selection} onChange={(event) => choose(event.target.value)} className="min-h-14 w-full rounded-xl border px-3 py-3 text-sm focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2" style={buttonStyle}>
          <option value="all">All Trip History</option>{match.trips.map((trip) => <option key={referenceKey(trip)} value={referenceKey(trip)}>{trip.index.dateLabel} | {trip.index.vessel} | {trip.index.tripType} | Party {trip.passenger.partyNumber}: {trip.passenger.partyName}</option>)}
        </select>
        <button type="button" onClick={() => choose('all')} aria-pressed={allTrips} className={cn(buttonClass, 'mt-3 w-full sm:w-auto')} style={buttonStyle}>All Trip History</button>
        <p className="mt-3 text-xs">Date | Vessel | Trip Type. Each party occurrence stays separate, including repeated names within the same Manifest.</p>
      </section>
      <section className="rounded-xl border p-4 sm:p-6" style={{ background: surface, borderColor: line }} aria-label="Share or export passenger document">
        <button type="button" disabled={exportDisabled} aria-busy={sharing} onClick={() => void exportSummary()} className={cn(buttonClass, 'min-h-16 w-full text-base disabled:cursor-not-allowed disabled:opacity-60')} style={buttonStyle}><Share2 size={22} aria-hidden="true" />{sharing ? 'PREPARING EXPORT…' : 'SHARE / EXPORT'}</button>
        <p className="mt-3 text-sm leading-relaxed">Export the full Rich HTML document for {allTrips ? 'all displayed trip history' : 'the selected trip'}, including check-ins, Captain’s Log conditions, Guest Tab and notes. Not a link or screenshot. Original records stay unchanged.</p>
        <button type="button" disabled={exportDisabled} onClick={() => void exportSummary(true)} className={cn(buttonClass, 'mt-3 w-full disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto')} style={buttonStyle}><Download size={18} aria-hidden="true" />Download HTML</button>
        <p className="mt-3 text-xs leading-relaxed">Your device’s share options depend on its browser and installed apps. If HTML file sharing is unavailable, a download is requested instead. Open the file in a browser to read or print it outside FROGos.</p>
        {exportNotice && <p role="status" className="mt-3 text-sm font-bold">{exportNotice}</p>}
        {exportError && <p role="alert" className="mt-3 text-sm font-bold">{exportError}</p>}
      </section>
      {loading ? <div role="status" aria-label="Loading archived passenger information" className="space-y-4"><div className="h-28 animate-pulse rounded-xl" style={{ background: '#EEEAE2' }} /><div className="h-64 animate-pulse rounded-xl" style={{ background: '#EEEAE2' }} /></div> : error ? <div role="alert" className="rounded-xl border p-5" style={{ background: surface, borderColor: '#222222' }}><p className="text-sm">{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className={cn(buttonClass, 'mt-3')} style={buttonStyle}><RefreshCw size={18} aria-hidden="true" />Retry history</button></div> : hasRecords ? <div className="space-y-8">{selectedRecords.map((record) => <TripSummary key={referenceKey(record.reference)} record={record} />)}</div> : <p className="rounded-xl border p-5 text-sm" style={{ background: surface, borderColor: line }}>No archived passenger information was available for this selection. Return to the Library and refresh the search.</p>}
      <div className="grid grid-cols-2 gap-3 border-t pt-5" style={{ borderColor: line }}><button type="button" onClick={onBack} className={buttonClass} style={buttonStyle}>BACK</button><button type="button" onClick={onClose} className={buttonClass} style={buttonStyle}>CLOSE</button></div>
    </main></div>
  </div>;
}
