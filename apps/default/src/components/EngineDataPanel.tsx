import { useMemo, useState } from 'react';
import { AlertTriangle, Clock3, Fuel, Gauge, History, RefreshCw, Thermometer, Zap } from 'lucide-react';
import type { EngineBoat, EngineReading, EngineSnapshot } from '@/lib/engineData';
import { MobileCollapsibleSection } from '@/components/MobileCollapsibleSection';

const NOT_RECORDED = 'Not recorded';

type Props = {
  boat: EngineBoat;
  port: EngineSnapshot;
  starboard: EngineSnapshot;
  syncing: boolean;
  syncMessage: string;
  onSync: () => void;
  mobile?: boolean;
};

type MetricKey = 'hours' | 'oilPressure' | 'rpm' | 'temperature' | 'coolant' | 'voltage' | 'fuel' | 'fuelUsage';

const METRICS: { key: MetricKey; label: string; suffix?: string; icon: typeof Gauge }[] = [
  { key: 'hours', label: 'Engine hours', suffix: ' hrs', icon: Clock3 },
  { key: 'oilPressure', label: 'Oil pressure', suffix: ' PSI', icon: Gauge },
  { key: 'rpm', label: 'RPM', icon: Gauge },
  { key: 'temperature', label: 'Temperature', icon: Thermometer },
  { key: 'coolant', label: 'Coolant', icon: Thermometer },
  { key: 'voltage', label: 'Voltage', suffix: ' V', icon: Zap },
  { key: 'fuel', label: 'Fuel level', icon: Fuel },
  { key: 'fuelUsage', label: 'Fuel usage', icon: Fuel },
];

function display(value: string, suffix?: string): string {
  if (!value || !value.trim()) return NOT_RECORDED;
  return `${value}${suffix ?? ''}`;
}

function sourceLabel(reading: EngineReading | null): string {
  if (!reading) return 'No Captain’s Log source';
  return `${reading.boat} · ${reading.logDate || NOT_RECORDED} · ${reading.logId || NOT_RECORDED}`;
}

function timeLabel(reading: EngineReading | null): string {
  if (!reading?.logTimestamp) return NOT_RECORDED;
  const date = new Date(reading.logTimestamp);
  return Number.isNaN(date.getTime()) ? reading.logDate || NOT_RECORDED : date.toLocaleString([], { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function fieldSource(snapshot: EngineSnapshot, metric: MetricKey): EngineReading | null {
  return snapshot.latestByMetric[metric] ?? null;
}

export function EngineDataPanel({ boat, port, starboard, syncing, syncMessage, onSync, mobile = false }: Props) {
  const [historySide, setHistorySide] = useState<'port' | 'starboard' | null>(null);
  const [open, setOpen] = useState(false);
  const cards = useMemo(() => [{ side: 'port' as const, title: 'PORT ENGINE', snapshot: port }, { side: 'starboard' as const, title: 'STARBOARD ENGINE', snapshot: starboard }], [port, starboard]);
  const activeHistory = cards.find((card) => card.side === historySide) ?? null;
  const hasMessage = Boolean(syncMessage);
  const anyWarning = cards.some((card) => card.snapshot.latestReading?.warningStatus === 'Attention noted');

  const syncButton = (
    <button onClick={(event) => { event.stopPropagation(); onSync(); }} disabled={syncing} className="flex min-h-11 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-black text-gray-900 disabled:opacity-60">
      <RefreshCw size={17} className={syncing ? 'animate-spin' : ''} />
      {syncing ? 'Synchronizing...' : 'Sync Captain’s Log Engine Data'}
    </button>
  );

  const body = (
    <>
      {hasMessage && <p role="status" className="mt-3 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-sm font-bold text-emerald-900">{syncMessage}</p>}
      <div className="mt-4 grid gap-4 xl:grid-cols-2">
        {cards.map((card) => <EngineCard key={card.side} title={card.title} snapshot={card.snapshot} onHistory={() => setHistorySide(card.side)} />)}
      </div>
      {activeHistory && <EngineHistory title={`${boat} ${activeHistory.title} history`} readings={activeHistory.snapshot.readings} onClose={() => setHistorySide(null)} />}
    </>
  );

  if (!mobile) {
    return <section className="mt-5 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
      <div className="flex flex-col gap-3 border-b border-gray-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[10px] font-black uppercase tracking-[0.22em] text-gray-500">Captain’s Log engine data</p>
          <h2 className="mt-1 text-xl font-black text-black">{boat} engine health</h2>
          <p className="mt-1 text-sm text-gray-600">Read directly from saved cloud Captain’s Logs. Port and Starboard stay separate.</p>
        </div>
        {syncButton}
      </div>
      {body}
    </section>;
  }

  const badge = anyWarning ? (
    <span className="shrink-0 rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-black text-amber-800">Attention noted</span>
  ) : (
    <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-black text-emerald-800">Nominal</span>
  );

  return (
    <MobileCollapsibleSection
      open={open}
      onToggle={() => setOpen((current) => !current)}
      title="Engine Health"
      badge={badge}
      ariaLabel="Engine Health"
      className="mt-5 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm"
      bodyClassName="px-4 pb-4"
    >
      <div className="flex flex-col gap-3 border-t border-gray-200 pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-gray-600">Read directly from saved cloud Captain’s Logs. Port and Starboard stay separate.</p>
        {syncButton}
      </div>
      {body}
    </MobileCollapsibleSection>
  );
}

function EngineCard({ title, snapshot, onHistory }: { title: string; snapshot: EngineSnapshot; onHistory: () => void }) {
  const latest = snapshot.latestReading;
  const warning = latest?.warningStatus === 'Attention noted';
  return <article className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
    <div className="flex items-start gap-3">
      <div className={`rounded-xl p-2.5 ${warning ? 'bg-amber-100 text-amber-800' : 'bg-gray-100 text-gray-700'}`}>
        {warning ? <AlertTriangle size={22} /> : <Gauge size={22} />}
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-xs font-black tracking-[0.12em] text-gray-500">{title}</p>
        <p className={`mt-1 text-sm font-black ${warning ? 'text-amber-800' : 'text-emerald-700'}`}>{latest?.warningStatus ?? 'No reading recorded'}</p>
        {latest?.warningNote && <p className="mt-1 line-clamp-2 text-xs leading-5 text-amber-900">{latest.warningNote}</p>}
      </div>
    </div>
    <div className="mt-4 grid gap-2 sm:grid-cols-2">
      {METRICS.map((metric) => {
        const source = fieldSource(snapshot, metric.key);
        const href = source?.nodeId ? `https://www.taskade.com/d/TjPzMUKZ83vUSiVf#node-${source.nodeId}` : null;
        const Icon = metric.icon;
        return <div key={metric.key} className="min-w-0 rounded-xl border border-gray-200 bg-gray-50 p-3">
          <div className="flex items-center gap-2 text-gray-500"><Icon size={15} /><p className="text-[10px] font-black uppercase tracking-wide">{metric.label}</p></div>
          <p className="mt-2 truncate text-lg font-black tabular-nums text-black">{display(source?.[metric.key] ?? '', metric.suffix)}</p>
          {href ? <a href={href} target="_blank" rel="noreferrer" className="mt-1 block truncate text-[10px] font-bold text-gray-900 underline" title={sourceLabel(source)}>Open source Captain’s Log</a> : <p className="mt-1 truncate text-[10px] font-semibold text-gray-500" title={sourceLabel(source)}>{sourceLabel(source)}</p>}
        </div>;
      })}
    </div>
    <div className="mt-4 rounded-xl border border-gray-200 bg-gray-50 p-3">
      <p className="text-[10px] font-black uppercase tracking-wide text-gray-500">Latest recorded entry</p>
      <p className="mt-1 text-sm font-bold text-gray-900">{timeLabel(latest)}</p>
      <p className="mt-1 break-all text-xs text-gray-600">{sourceLabel(latest)}</p>
      {latest?.captain && <p className="mt-1 text-xs text-gray-600">Captain: {latest.captain}</p>}
      {latest?.sourceMismatch && <p className="mt-2 text-xs font-bold text-amber-800">The embedded vessel label differed from this cloud record, so the source record’s vessel was used.</p>}
    </div>
    <button onClick={onHistory} className="mt-4 flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900"><History size={17} />View reading history</button>
  </article>;
}

function EngineHistory({ title, readings, onClose }: { title: string; readings: EngineReading[]; onClose: () => void }) {
  return <div className="mt-4 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm">
    <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] font-black uppercase tracking-[0.18em] text-gray-500">Cloud reading history</p><h3 className="mt-1 font-black text-black">{title}</h3></div><button onClick={onClose} className="min-h-11 rounded-xl px-3 text-sm font-bold text-gray-500">Close</button></div>
    {readings.length ? <div className="mt-4 max-h-96 space-y-3 overflow-y-auto overscroll-contain pr-1">{readings.map((reading) => <article key={reading.key} className="rounded-xl border border-gray-200 bg-gray-50 p-3"><div className="flex flex-wrap items-center justify-between gap-2"><p className="font-black text-gray-900">{reading.logDate || NOT_RECORDED}</p><span className={`rounded-full px-2 py-1 text-[10px] font-black ${reading.warningStatus === 'Attention noted' ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'}`}>{reading.warningStatus}</span></div><p className="mt-1 break-all text-xs text-gray-600">Captain’s Log ID: {reading.logId || NOT_RECORDED}</p>{reading.nodeId ? <a href={`https://www.taskade.com/d/TjPzMUKZ83vUSiVf#node-${reading.nodeId}`} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-bold text-gray-900 underline">Open source Captain’s Log</a> : null}<div className="mt-3 grid grid-cols-2 gap-2 text-xs text-gray-700 sm:grid-cols-3"><Metric label="Hours" value={reading.hours} /><Metric label="Oil PSI" value={reading.oilPressure} /><Metric label="RPM" value={reading.rpm} /><Metric label="Temp" value={reading.temperature} /><Metric label="Coolant" value={reading.coolant} /><Metric label="Voltage" value={reading.voltage} /><Metric label="Fuel" value={reading.fuel} /><Metric label="Fuel usage" value={reading.fuelUsage} /></div>{reading.warningNote && <p className="mt-3 text-xs leading-5 text-amber-900">{reading.warningNote}</p>}</article>)}</div> : <p className="mt-4 rounded-xl border border-dashed border-gray-300 p-4 text-sm text-gray-500">No engine readings have been recorded for this side yet.</p>}
  </div>;
}

function Metric({ label, value }: { label: string; value: string }) { return <div><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">{label}</p><p className="mt-1 font-bold text-gray-900">{display(value)}</p></div>; }
