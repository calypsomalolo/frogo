import { useEffect, useMemo, useState } from 'react';
import { CalendarClock, FileText, History, Plus } from 'lucide-react';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { latestServiceForItem, serviceHistoryForItem, type ServiceEvent } from '@/lib/serviceHistory';
import { ServiceEventDialog, type ServiceDraft } from '@/components/ServiceEventDialog';
import { linkServiceEventsToCaptainLogs, type LinkedHourReading } from '@/lib/serviceHours';
import { ENGINE_DATA_UPDATED_EVENT } from '@/lib/engineData';

export function ServiceHistoryPanel({ row, rows, onAddPastService }: { row: MaintenanceRow; rows: MaintenanceRow[]; onAddPastService: (draft: ServiceDraft) => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [adding, setAdding] = useState(false);
  const events = useMemo(() => serviceHistoryForItem(row, rows), [row, rows]);
  const [linkedHours, setLinkedHours] = useState<Map<string, LinkedHourReading[]>>(new Map());
  useEffect(() => {
    let cancelled = false;
    void linkServiceEventsToCaptainLogs(events.map((event) => ({ event, row }))).then((next) => {
      if (!cancelled) setLinkedHours(next);
    });
    const refresh = () => void linkServiceEventsToCaptainLogs(events.map((event) => ({ event, row }))).then((next) => {
      if (!cancelled) setLinkedHours(next);
    });
    window.addEventListener(ENGINE_DATA_UPDATED_EVENT, refresh);
    return () => { cancelled = true; window.removeEventListener(ENGINE_DATA_UPDATED_EVENT, refresh); };
  }, [events, row]);
  const latest = events[0] ?? latestServiceForItem(row, rows);
  return <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between"><div><p className="text-[10px] font-black uppercase tracking-wide text-gray-500">Service tracking</p><h2 className="mt-1 text-lg font-black text-black">Last Serviced</h2><p className="mt-1 text-sm text-gray-700">{latest ? `${formatDate(latest.date)}${latest.hours ? ` · ${latest.hours} hrs` : ''}` : 'No service recorded'}</p>{latest && <p className="mt-1 text-sm leading-6 text-gray-600">{latest.workPerformed}</p>}{row.nextService && <p className="mt-1 text-sm font-bold text-gray-600">Next service: {row.nextService}</p>}</div><div className="flex flex-wrap gap-2"><button type="button" onClick={() => setOpen((current) => !current)} className="flex min-h-11 items-center gap-2 rounded-xl bg-gray-100 px-3 text-sm font-black text-gray-900"><History size={16} />{open ? 'Hide History' : 'Service History'}</button><button type="button" onClick={() => setAdding(true)} className="flex min-h-11 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-3 text-sm font-black text-[#17212B]"><Plus size={16} />Add Past Service</button></div></div>{open && <div className="mt-4 space-y-3 border-t border-gray-100 pt-4">{events.length ? events.map((event) => <ServiceHistoryEvent key={event.id} event={event} linkedHours={linkedHours.get(event.id) ?? []} />) : <p className="rounded-xl bg-gray-50 p-4 text-sm text-gray-600">No documented service matches this boat, equipment, and service type.</p>}</div>}{adding && <ServiceEventDialog title="Add Past Service" description="Record a known service without changing the original service date or import date." initial={{ date: new Date().toISOString().slice(0, 10), workPerformed: '', hours: '', person: '', notes: '', attachments: '' }} submitLabel="Save Past Service" onClose={() => setAdding(false)} onSave={async (draft) => { await onAddPastService(draft); setAdding(false); setOpen(true); }} />}</section>;
}

function ServiceHistoryEvent({ event, linkedHours }: { event: ServiceEvent; linkedHours: LinkedHourReading[] }) {
  const readings = event.hours ? [{ value: event.hours, label: 'Recorded at service.', meter: 'Recorded service hours', sourceUrl: '' }] : linkedHours;
  return <article className="rounded-xl bg-gray-50 p-4"><div className="flex flex-wrap items-center justify-between gap-2"><p className="flex items-center gap-2 text-sm font-black text-black"><CalendarClock size={16} />{formatDate(event.date)}</p></div>{readings.length ? <div className="mt-2 space-y-1 text-xs font-bold text-blue-800">{readings.map((reading) => <p key={`${reading.meter}:${reading.value}`}><span>{reading.meter}: {reading.value} hrs</span> <span>· {reading.label}</span> {reading.sourceUrl && <a href={reading.sourceUrl} target="_blank" rel="noreferrer" className="underline">Open source Captain’s Log</a>}</p>)}</div> : <p className="mt-2 text-xs font-bold text-gray-600">Hours unavailable.</p>}<p className="mt-2 text-sm font-bold text-gray-900">{event.workPerformed}</p>{event.person && <p className="mt-1 text-sm text-gray-700">Completed by {event.person}</p>}{event.notes && <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-gray-600">{event.notes}</p>}{event.attachments && <div className="mt-2 space-y-1">{event.attachments.split(/\s*[\n,]\s*/).filter(Boolean).map((attachment) => /^https?:\/\//i.test(attachment) ? <a key={attachment} href={attachment} target="_blank" rel="noreferrer" className="flex items-center gap-1 text-xs font-bold text-blue-700 underline"><FileText size={14} />Open attachment</a> : <p key={attachment} className="flex items-center gap-1 text-xs font-bold text-gray-600"><FileText size={14} />{attachment}</p>)}</div>}</article>;
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${value.slice(0, 10)}T12:00:00`));
}
