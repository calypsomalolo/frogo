import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CheckCircle2, ChevronRight, Search } from 'lucide-react';
import { getNodes, type GenesisNode } from '@/lib/genesis-data';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { isVisibleMaintenanceRecord, MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { readField } from '@/lib/maintenanceSelects';

const PROJECT_ID = '474wkz2BmbpiHfbW';
const BOATS = ['Calypso', 'Malolo', 'Quicksilver'];
const read = (node: GenesisNode, key: string) => readField(node, key);
const toRow = (node: GenesisNode): MaintenanceRow => ({ id: node.id, boat: read(node, '@boat1'), title: String(node.fieldValues['/text'] ?? ''), system: read(node, '@equip'), item: read(node, '@item'), status: read(node, '@status'), priority: read(node, '@prior'), due: read(node, '@due01'), person: read(node, '@assigned'), notes: read(node, '@notes1'), parts: read(node, '@parts1'), hours: read(node, '@hours'), interval: read(node, '@interval'), history: read(node, '@history'), documents: read(node, '@docs01') });
const isComplete = (row: MaintenanceRow) => row.status.toLowerCase().includes('complete');
const isArchivedDuplicate = (row: MaintenanceRow) => row.title.toLowerCase().startsWith('archived duplicate import summary');
// The documented service date comes first (the same source the maintenance reader uses),
// so a record is ordered by when the work happened, never by when the row was created.
// The due-date column also carries recurrence wording ("Quarterly"), so a value that is
// not a real calendar date is never used as a completion date or as a sort key.
const validDate = (value: string) => { const iso = (value || '').slice(0, 10); return /^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso : ''; };
// The due column is the NEXT scheduled date, never a completion date, so it is not consulted here.
const completionDate = (row: MaintenanceRow) => validDate(row.lastServiced || '') || validDate(row.history.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0] || '');
const displayDate = (value: string) => value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value.slice(0, 10)}T12:00:00`)) : 'Date not recorded';
const completedChip = (value: string) => (value ? `Completed ${displayDate(value)}` : 'Completed date not recorded');
const boatLabel = (value: string) => BOATS.find((boat) => boat.toLowerCase() === value.toLowerCase()) ?? (value || 'Fleet');

export function CompletedMaintenanceHistory({ onBack }: { onBack: () => void }) {
  const [rows, setRows] = useState<MaintenanceRow[]>([]);
  const [selected, setSelected] = useState<MaintenanceRow | null>(null);
  const [query, setQuery] = useState('');
  const [boat, setBoat] = useState('all');
  const [category, setCategory] = useState('all');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => { setLoading(true); setError(''); try { setRows((await getNodes(PROJECT_ID)).map(toRow)); } catch { setError('Completed maintenance could not be loaded. Check the connection and try again.'); } finally { setLoading(false); } };
  useEffect(() => { void load(); const refresh = () => void load(); window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); }, []);
  const completed = useMemo(() => rows.filter(isVisibleMaintenanceRecord).filter((row) => isComplete(row) && !isArchivedDuplicate(row)), [rows]);
  const categories = useMemo(() => [...new Set(completed.map((row) => row.system.trim()).filter(Boolean))].sort(), [completed]);
  const list = useMemo(() => completed
    .filter((row) => boat === 'all' || row.boat.toLowerCase() === boat.toLowerCase() || row.title.toLowerCase().includes(boat.toLowerCase()))
    .filter((row) => category === 'all' || row.system === category)
    .filter((row) => { const date = completionDate(row); if (from && (!date || date < from)) return false; if (to && (!date || date > to)) return false; return true; })
    .filter((row) => `${row.title} ${row.item} ${row.system} ${row.person} ${row.notes} ${row.parts} ${row.history}`.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => (completionDate(b) || '0000-00-00').localeCompare(completionDate(a) || '0000-00-00') || a.title.localeCompare(b.title)), [completed, boat, category, from, to, query]);
  if (selected) return <MaintenanceRecordDetail row={selected} onBack={() => setSelected(null)} onSaved={() => void load()} />;
  const control = 'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900';
  return <div className="fleet-paper fixed inset-0 z-[9991] overflow-hidden bg-[#F7F8FA] text-gray-900"><div className="mx-auto flex h-[100vh] max-w-[1450px] flex-col supports-[height:100dvh]:h-[100dvh]"><header className="border-b border-gray-200 bg-white px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}><div className="flex min-h-12 items-center gap-3"><button onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-sm font-black text-gray-900 active:bg-gray-100"><ArrowLeft size={20} aria-hidden="true" /><span>Back</span></button><div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p><h1 className="truncate text-xl font-black text-black">Completed Maintenance History</h1><p className="mt-1 text-sm text-gray-500">{list.length} completed record{list.length === 1 ? '' : 's'} across Calypso, Malolo and Quicksilver</p></div></div></header><main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10"><section className="space-y-3"><label className="relative block"><span className="sr-only">Search completed maintenance</span><Search className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" size={18} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search by keyword, equipment, technician, parts…" className="min-h-12 w-full rounded-xl border border-gray-300 bg-white pl-11 pr-4 text-sm text-gray-900" /></label><div className="grid gap-3 sm:grid-cols-2"><label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Boat<select value={boat} onChange={(event) => setBoat(event.target.value)} className={`mt-1 ${control}`}><option value="all">All boats</option>{BOATS.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Category<select value={category} onChange={(event) => setCategory(event.target.value)} className={`mt-1 ${control}`}><option value="all">All categories</option>{categories.map((item) => <option key={item} value={item}>{item}</option>)}</select></label><label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Completed from<input type="date" value={from} onChange={(event) => setFrom(event.target.value)} className={`mt-1 ${control}`} /></label><label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Completed to<input type="date" value={to} onChange={(event) => setTo(event.target.value)} className={`mt-1 ${control}`} /></label></div></section>{loading ? <div className="mt-4 space-y-3"><div className="h-28 animate-pulse rounded-xl bg-gray-200" /><div className="h-28 animate-pulse rounded-xl bg-gray-200" /></div> : error ? <div className="mt-4 rounded-xl border border-red-300 bg-red-50 p-4 text-red-900">{error}</div> : list.length ? <div className="mt-4 space-y-3">{list.map((row) => <button key={row.id} onClick={() => setSelected(row)} className="w-full rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm active:bg-gray-50"><div className="flex items-start gap-3"><div className="min-w-0 flex-1"><p className="text-lg font-black text-black">{row.item || row.title}</p><p className="mt-1 truncate text-sm text-gray-600">{boatLabel(row.boat)}{row.system ? ` · ${row.system}` : ''}</p></div><ChevronRight className="mt-1 shrink-0 text-gray-400" /></div><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-md border border-emerald-300 bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-900">{completedChip(completionDate(row))}</span><span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">{row.person || 'Crew not recorded'}</span></div>{row.notes && <p className="mt-3 line-clamp-3 whitespace-pre-wrap text-sm leading-6 text-gray-700">{row.notes}</p>}{row.documents && <p className="mt-2 text-xs font-bold uppercase tracking-wide text-gray-500">Attachment on record</p>}</button>)}</div> : <div className="mt-4 rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center"><CheckCircle2 className="mx-auto text-gray-400" /><p className="mt-3 font-extrabold text-black">No completed maintenance matches these filters</p><p className="mt-1 text-sm text-gray-500">Clear the filters to see the full history.</p></div>}</main></div></div>;
}