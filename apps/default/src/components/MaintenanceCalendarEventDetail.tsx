import { useState } from 'react';
import { AlertTriangle, ArrowLeft, Ban, CalendarClock, CheckCircle2, ExternalLink, MapPin, Pencil, Repeat, User } from 'lucide-react';
import { PhotoLightbox } from '@/components/PhotoLightbox';
import { BOAT_COLORS, RECURRENCE_LABELS, markOccurrence, unmarkOccurrence, updateCalendarEvent, type CalendarItem, type ComputedStatus } from '@/lib/maintenanceCalendar';

const STATUS_STYLE: Record<ComputedStatus, { label: string; className: string; dot: string }> = {
  overdue: { label: 'Overdue', className: 'border-red-300 bg-red-50 text-red-900', dot: '#ef4444' },
  'due-soon': { label: 'Due Soon', className: 'border-orange-300 bg-orange-50 text-orange-900', dot: '#f97316' },
  scheduled: { label: 'Scheduled', className: 'border-sky-300 bg-sky-50 text-sky-900', dot: '#0ea5e9' },
  completed: { label: 'Completed', className: 'border-emerald-300 bg-emerald-50 text-emerald-900', dot: '#22c55e' },
  cancelled: { label: 'Cancelled', className: 'border-gray-300 bg-gray-100 text-gray-700', dot: '#94a3b8' },
};

const displayDate = (iso: string) => iso ? new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${iso}T12:00:00`)) : 'Not scheduled';

function Value({ label, value, icon }: { label: string; value: string; icon?: React.ReactNode }) {
  if (!value) return null;
  return <div className="min-w-0"><p className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wide text-gray-500">{icon}{label}</p><p className="mt-1 truncate text-sm font-semibold text-gray-900">{value}</p></div>;
}

export function MaintenanceCalendarEventDetail({ item, onBack, onSaved, onEdit, onViewWorkOrder }: { item: CalendarItem; onBack: () => void; onSaved: () => void; onEdit: () => void; onViewWorkOrder: (workOrderId: string) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lightbox, setLightbox] = useState<string | null>(null);
  const status = STATUS_STYLE[item.computedStatus];
  const event = item.event;
  const isRecurring = Boolean(event && event.recurrence !== 'none' && event.recurrence !== 'enginehours');
  const occurrenceDone = item.computedStatus === 'completed';
  const occurrenceCancelled = item.computedStatus === 'cancelled';
  const timeRange = item.allDay ? 'All day' : [item.startTime, item.endTime].filter(Boolean).join(' - ');

  const act = async (kind: 'completed' | 'cancelled', undo: boolean) => {
    if (!event) return;
    setBusy(true);
    setError('');
    try {
      if (isRecurring) {
        if (undo) await unmarkOccurrence(event, item.dateISO, kind);
        else await markOccurrence(event, item.dateISO, kind);
      } else {
        await updateCalendarEvent(event.id, { ...eventToDraft(event), status: undo ? 'scheduled' : kind === 'completed' ? 'completed' : 'cancelled' });
      }
      onSaved();
    } catch {
      setError('That change was not saved. Check your connection and try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fleet-paper fixed inset-0 z-[9995] overflow-hidden bg-[#F7F8FA] text-gray-900">
      <div className="mx-auto flex h-full max-w-[900px] flex-col">
        <header className="border-b border-gray-200 bg-white px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex min-h-12 items-center gap-3">
            <button onClick={onBack} aria-label="Back to calendar" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"><ArrowLeft size={20} aria-hidden="true" />Back</button>
            <div className="min-w-0 flex-1">
              <p className="truncate text-[10px] font-black uppercase tracking-[0.24em]" style={{ color: BOAT_COLORS[item.boat] || '#64748b' }}>{item.boat || 'Fleet'}</p>
              <h1 className="truncate text-xl font-black text-black">{item.title || 'Maintenance event'}</h1>
            </div>
            {item.source === 'event' && <button onClick={onEdit} aria-label="Edit event" className="flex min-h-11 min-w-11 items-center justify-center rounded-xl border border-gray-300 bg-white text-gray-900"><Pencil size={18} /></button>}
          </div>
        </header>
        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10">
          <section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <span className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-bold ${status.className}`}><span className="h-2 w-2 rounded-full" style={{ background: status.dot }} />{status.label}</span>
              {item.priority && <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">{item.priority}</span>}
              {item.category && <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">{item.category}</span>}
            </div>
            <div className="mt-5 grid gap-4 sm:grid-cols-2">
              <Value label="Date" value={displayDate(item.dateISO)} icon={<CalendarClock size={12} />} />
              <Value label="Time" value={timeRange} />
              <Value label="Assigned employee" value={item.employee || 'Unassigned'} icon={<User size={12} />} />
              <Value label="Location" value={item.location} icon={<MapPin size={12} />} />
            </div>
            {isRecurring && event && <p className="mt-4 flex items-center gap-1.5 text-xs font-bold text-violet-700"><Repeat size={13} />{RECURRENCE_LABELS[event.recurrence]}{event.recurrenceEnd ? ` until ${displayDate(event.recurrenceEnd.slice(0, 10))}` : ''}</p>}
            {item.description && <div className="mt-4"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Description &amp; notes</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-gray-900">{item.description}</p></div>}
            {item.attachments.length > 0 && (
              <div className="mt-4">
                <p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Attachments</p>
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1">
                  {item.attachments.map((url) => (
                    <button type="button" key={url} onClick={() => setLightbox(url)} className="h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-gray-300">
                      <img src={url} alt="Attachment" className="h-full w-full object-cover" />
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {item.workOrderId && (
            <button type="button" onClick={() => onViewWorkOrder(item.workOrderId)} className="mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-gray-900 bg-white text-sm font-black text-gray-900">
              <ExternalLink size={17} />VIEW WORK ORDER
            </button>
          )}

          {item.source === 'event' && item.computedStatus !== 'completed' && item.computedStatus !== 'cancelled' && (
            <div className="mt-4 grid grid-cols-2 gap-3">
              <button disabled={busy} onClick={() => void act('completed', false)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-black text-white disabled:opacity-70"><CheckCircle2 size={18} />MARK COMPLETE</button>
              <button disabled={busy} onClick={() => void act('cancelled', false)} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-red-300 bg-red-50 text-sm font-black text-red-700 disabled:opacity-70"><Ban size={18} />CANCEL</button>
            </div>
          )}
          {item.source === 'event' && (occurrenceDone || occurrenceCancelled) && (
            <button disabled={busy} onClick={() => void act(occurrenceDone ? 'completed' : 'cancelled', true)} className="mt-4 flex min-h-12 w-full items-center justify-center rounded-xl border border-gray-300 bg-white text-sm font-bold text-gray-700 disabled:opacity-70">Undo {occurrenceDone ? 'completion' : 'cancellation'}</button>
          )}
          {isRecurring && <p className="mt-3 text-center text-[11px] text-gray-500">This only changes this occurrence on {displayDate(item.dateISO)} - future occurrences stay scheduled.</p>}
          {error && <p role="alert" className="mt-4 flex items-center gap-2 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700"><AlertTriangle size={16} />{error}</p>}
        </main>
      </div>
      {lightbox && <PhotoLightbox url={lightbox} label={item.title} onClose={() => setLightbox(null)} />}
    </div>
  );
}

function eventToDraft(event: NonNullable<CalendarItem['event']>) {
  return {
    title: event.title,
    boat: event.boat,
    category: event.category,
    priority: event.priority,
    status: event.status,
    employee: event.employee,
    date: event.date.slice(0, 10),
    endDate: event.endDate.slice(0, 10),
    startTime: event.startTime,
    endTime: event.endTime,
    allDay: event.allDay,
    description: event.description,
    location: event.location,
    workOrderId: event.workOrderId,
    recurrence: event.recurrence,
    recurrenceInterval: event.recurrenceInterval,
    recurrenceEnd: event.recurrenceEnd.slice(0, 10),
    engineHoursAtSetup: event.engineHoursAtSetup,
    attachments: event.attachments,
    createdBy: event.createdBy,
  };
}
