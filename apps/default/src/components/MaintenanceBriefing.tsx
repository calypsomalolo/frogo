import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowLeft, CheckCircle2, RefreshCw, ShipWheel } from 'lucide-react';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { ItemCard, Stat } from '@/components/MaintenanceBriefingItemCard';
import { emptyBriefingMessage, loadBriefing } from '@/lib/maintenanceBriefing';
import type { Briefing, BriefingItem } from '@/lib/maintenanceBriefingRules';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';

export function MaintenanceBriefing({ onBack }: { onBack: () => void }) {
  const [briefing, setBriefing] = useState<Briefing | null>(null);
  const [selected, setSelected] = useState<MaintenanceRow | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const generate = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setBriefing(await loadBriefing(new Date()));
    } catch {
      setError('The briefing could not be generated from saved maintenance data. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void generate(); }, [generate]);
  useEffect(() => { const refresh = () => void generate(); window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh); }, [generate]);

  if (selected) return <MaintenanceRecordDetail row={selected} onBack={() => setSelected(null)} onSaved={() => void generate()} />;

  const hasItems = briefing != null && briefing.items.length > 0;
  const hasAttention = briefing != null && briefing.attention.length > 0;

  return <div className="fleet-paper fixed inset-0 z-[9994] overflow-hidden bg-[#F7F8FA] text-gray-900"><div className="mx-auto flex h-full max-w-[1100px] flex-col">
    <header className="border-b border-gray-200 bg-white px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
      <div className="flex min-h-12 items-center gap-3">
        <button onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><ArrowLeft size={20} aria-hidden="true" />Back</button>
        <div className="min-w-0 flex-1">
          <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">FROGO OS / FLEET MAINTENANCE</p>
          <h1 className="truncate text-xl font-black text-black">7-Day Maintenance Briefing</h1>
          <p className="mt-1 text-sm text-gray-500">{briefing ? briefing.window.label : 'Reading the last seven days of completed work'}</p>
        </div>
        <button onClick={() => void generate()} disabled={loading} className="flex min-h-11 items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 px-4 text-sm font-extrabold text-emerald-800 disabled:opacity-70"><RefreshCw size={16} className={loading ? 'animate-spin' : ''} />{loading ? 'Refreshing' : 'Refresh'}</button>
      </div>
    </header>
    <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-12">
      {loading ? <div className="space-y-3"><div className="h-40 animate-pulse rounded-2xl bg-gray-200" /><div className="h-64 animate-pulse rounded-2xl bg-gray-200" /></div>
        : error ? <div className="rounded-2xl border border-red-300 bg-red-50 p-8 text-center"><AlertTriangle className="mx-auto text-red-600" /><p className="mt-3 font-extrabold text-black">Briefing unavailable</p><p className="mt-2 text-sm text-gray-700">{error}</p><button onClick={() => void generate()} className="mt-5 min-h-12 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 font-bold text-[#17212B]">Try again</button></div>
        : briefing == null ? null
        : !hasItems ? <section className="rounded-2xl border border-gray-200 bg-white p-8 text-center shadow-sm"><CheckCircle2 className="mx-auto text-emerald-600" size={40} /><p className="mt-4 text-base font-extrabold text-black">{emptyBriefingMessage}</p><p className="mt-2 text-sm text-gray-500">Window covered: {briefing.window.label}. Generated {briefing.generatedAt} Hawaii time.</p></section>
        : <>
          <section className="rounded-2xl border border-gray-200 bg-white p-5 shadow-sm">
            <p className="text-[10px] font-black uppercase tracking-[0.22em] text-gray-500">Fleetwide summary</p>
            <h2 className="mt-1 text-lg font-black text-black">Where the fleet stands this week</h2>
            <p className="mt-1 text-sm text-gray-500">Seven days ending today: {briefing.window.label}. Generated {briefing.generatedAt} Hawaii time from saved maintenance records.</p>
            <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Jobs completed" value={briefing.totals.jobs} />
              <Stat label="Safety related" value={briefing.totals.safety} tone={briefing.totals.safety > 0 ? 'text-red-600' : undefined} />
              <Stat label="Routine service" value={briefing.totals.routine} tone="text-emerald-700" />
              <Stat label="Need a second look" value={briefing.totals.followUps} tone={briefing.totals.followUps > 0 ? 'text-amber-700' : undefined} />
            </div>
            <div className="mt-4 space-y-2">{briefing.overview.map((line) => <p key={line} className="text-sm leading-6 text-gray-800">{line}</p>)}</div>
          </section>

          {briefing.byBoat.map((group) => <section key={group.boat} className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-gray-200 px-5 py-4">
              <ShipWheel size={19} className="text-gray-700" />
              <h2 className="font-black tracking-wide text-black">{group.boat.toUpperCase()}</h2>
              <span className="ml-auto text-sm font-bold text-gray-600">{group.items.length} completed</span>
            </div>
            {group.items.length > 0 ? <div className="divide-y divide-gray-200">{group.items.map((item) => <ItemCard key={item.id} item={item} onOpen={() => setSelected(item)} />)}</div>
              : <p className="px-5 py-6 text-sm text-gray-500">No maintenance was recorded as completed on {group.boat} during these seven days.</p>}
          </section>)}

          <section className="mt-5 overflow-hidden rounded-2xl border border-amber-300 bg-white shadow-sm">
            <div className="flex items-center gap-2 border-b border-amber-200 bg-amber-50 px-5 py-4">
              <AlertTriangle size={19} className="text-amber-700" />
              <h2 className="font-black tracking-wide text-amber-900">ITEMS NEEDING MANAGEMENT ATTENTION</h2>
            </div>
            {hasAttention ? <div className="divide-y divide-gray-200">{briefing.attention.map((item: BriefingItem) => <div key={`attention-${item.id}`} className="px-5 py-4">
              <div className="flex flex-wrap items-start gap-3">
                <div className="min-w-0 flex-1">
                  <p className="text-base font-black text-black">{item.boatName} - {item.headline}</p>
                  <p className="mt-0.5 text-sm text-gray-600">Completed {item.completedOn} by {item.person || 'crew not recorded'}</p>
                </div>
                <button onClick={() => setSelected(item)} aria-label={`View the maintenance record for ${item.headline}`} className="min-h-11 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900">View Record</button>
              </div>
              <ul className="mt-2 space-y-1">{item.followUp.map((note) => <li key={note} className="text-sm leading-6 text-amber-900">{note}</li>)}</ul>
            </div>)}</div>
              : <p className="px-5 py-6 text-sm text-emerald-700">Nothing completed in this window has an open follow-up, a missing reading or a gap in its record.</p>}
          </section>
        </>}
    </main>
  </div></div>;
}
