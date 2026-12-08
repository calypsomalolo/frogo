// The confirmation card Frogo shows inside the chat when a crew member asks for
// a maintenance calendar event or a work order in plain language. Nothing is
// written to the fleet records until Confirm and Create is pressed.
import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, CalendarDays, CheckCircle2, ClipboardList, Pencil, Ship, X } from 'lucide-react';
import { hawaiiToday } from '@/lib/maintenanceBriefingRules';
import {
  BOATS,
  CATEGORIES,
  PRIORITIES,
  calendarItemForEvent,
  createAssistantWorkOrder,
  createCalendarEventAndGetId,
  linkEventToWorkOrder,
  loadCalendarEvents,
  loadWorkOrderById,
  loadWorkOrders,
  updateCalendarEvent,
  type CalendarEventRow,
  type CalendarItem,
  type EventDraft,
  type RecurrenceType,
} from '@/lib/maintenanceCalendar';
import { updateNode } from '@/lib/genesis-data';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { MaintenanceRecordDetail, type MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { buildPhotoDraft, WorkOrderPhotoSection, type PhotoDraft } from '@/components/WorkOrderPhotoSection';
import { linkPhotosToWorkOrder, retainMaintenancePhotos, synchronizeMaintenancePhotos, uploadPhoto, type UploadedPhoto } from '@/lib/workOrderPhotos';
import {
  SYSTEM_NAMES,
  applyFollowUp,
  auditLine,
  hawaiiLongDate,
  kindLabel,
  nextFollowUp,
  parseMaintenanceRequest,
  recurrenceSummary,
  timeSummary,
  type CreationKind,
  type FollowUp,
  type MaintenanceDraft,
} from '@/lib/maintenanceRequestParser';

const WORKORDER_PROJECT_ID = '474wkz2BmbpiHfbW';
const REQUESTER_KEY = 'frogo:maintenance-requester';
const RECURRENCE_CHOICES: { value: RecurrenceType; label: string }[] = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'daily', label: 'Daily' },
  { value: 'weekly', label: 'Weekly' },
  { value: 'monthly', label: 'Monthly' },
  { value: 'quarterly', label: 'Quarterly' },
  { value: 'annually', label: 'Annually' },
  { value: 'enginehours', label: 'Every specified engine hours' },
];

type Stage = 'name' | 'asking' | 'preview' | 'editing' | 'duplicate' | 'creating' | 'created' | 'cancelled';

type DuplicateMatch = {
  key: string;
  label: string;
  detail: string;
  event?: CalendarEventRow;
  workOrder?: MaintenanceRow;
};

type CreatedRecords = { eventId: string; workOrderId: string };

const inputClass = 'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-black outline-none focus:border-gray-900';
const chipClass = 'min-h-11 rounded-xl border border-gray-300 bg-white px-3.5 text-sm font-bold text-black hover:border-gray-900';

function storedRequester(): string {
  if (typeof window === 'undefined') return '';
  return window.localStorage.getItem(REQUESTER_KEY) ?? '';
}

function normalizeTitle(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
}

function hawaiiStamp(): string {
  const now = new Date();
  const date = new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu' }).format(now);
  const time = new Intl.DateTimeFormat('en-US', { timeZone: 'Pacific/Honolulu', hour: '2-digit', minute: '2-digit' }).format(now);
  return `${date} ${time}`;
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-start justify-between gap-3 border-b border-gray-200 py-2 last:border-b-0">
      <span className="shrink-0 text-[11px] font-black uppercase tracking-wide text-gray-500">{label}</span>
      <span className="min-w-0 flex-1 text-right text-sm font-semibold text-black">{value}</span>
    </div>
  );
}

function FieldLabel({ label, children }: { label: string; children: React.ReactNode }) {
  return <label className="block"><span className="mb-1.5 block text-xs font-extrabold text-gray-700">{label}</span>{children}</label>;
}

export function MaintenanceAssistantCard({ requestText }: { requestText: string }) {
  const todayISO = useMemo(() => hawaiiToday(), []);
  const [draft, setDraft] = useState<MaintenanceDraft>(() => parseMaintenanceRequest(requestText, todayISO));
  const [requester, setRequester] = useState(() => storedRequester());
  const [nameEntry, setNameEntry] = useState('');
  const [stage, setStage] = useState<Stage>(() => (storedRequester() ? 'asking' : 'name'));
  const [answer, setAnswer] = useState('');
  const [photos, setPhotos] = useState<PhotoDraft[]>([]);
  const [error, setError] = useState('');
  const [duplicates, setDuplicates] = useState<DuplicateMatch[]>([]);
  const [created, setCreated] = useState<CreatedRecords>({ eventId: '', workOrderId: '' });
  const [viewing, setViewing] = useState<'event' | 'workorder' | null>(null);
  const [viewRow, setViewRow] = useState<MaintenanceRow | null>(null);
  const [viewItem, setViewItem] = useState<CalendarItem | undefined>(undefined);
  const writing = useRef(false);
  const submissionKey = useRef(crypto.randomUUID());

  const follow: FollowUp | null = useMemo(() => (stage === 'asking' ? nextFollowUp(draft) : null), [stage, draft]);

  useEffect(() => {
    if (stage === 'asking' && follow == null) setStage('preview');
  }, [stage, follow]);

  const uploading = photos.filter((photo) => photo.status === 'uploading' || photo.status === 'ready').length;
  const failed = photos.filter((photo) => photo.status === 'failed').length;
  const photosBlocked = uploading > 0 || failed > 0;

  const setPhoto = (key: string, changes: Partial<PhotoDraft>) => setPhotos((current) => current.map((photo) => (photo.key === key ? { ...photo, ...changes } : photo)));
  const sendPhoto = async (photo: PhotoDraft): Promise<UploadedPhoto | null> => {
    setPhoto(photo.key, { status: 'uploading', progress: 0, error: '' });
    try {
      const uploaded = await uploadPhoto(photo.file, (percent) => setPhoto(photo.key, { progress: percent }));
      setPhoto(photo.key, { status: 'done', progress: 100, error: '', uploaded });
      return uploaded;
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : 'The photo upload failed. Retry to try again.';
      setPhoto(photo.key, { status: 'failed', error: message });
      return null;
    }
  };
  const addPhotos = async (files: File[]) => {
    setError('');
    for (const file of files) {
      let prepared: PhotoDraft;
      try {
        prepared = await buildPhotoDraft(file);
      } catch {
        setError('That photo could not be prepared. Take it again.');
        continue;
      }
      setPhotos((current) => [...current, prepared]);
      await sendPhoto(prepared);
    }
  };
  const removePhoto = (key: string) => setPhotos((current) => {
    const going = current.find((photo) => photo.key === key);
    if (going) URL.revokeObjectURL(going.preview);
    return current.filter((photo) => photo.key !== key);
  });
  const retryPhoto = async (key: string) => {
    const photo = photos.find((item) => item.key === key);
    if (photo) await sendPhoto(photo);
  };

  const saveRequester = () => {
    const name = nameEntry.trim();
    if (name.length < 2) {
      setError('Enter your name so the record shows who requested it.');
      return;
    }
    setError('');
    setRequester(name);
    if (typeof window !== 'undefined') window.localStorage.setItem(REQUESTER_KEY, name);
    setStage('asking');
  };

  const submitAnswer = (value: string) => {
    if (!follow) return;
    const next = applyFollowUp(draft, follow.field, value, todayISO);
    if (next === draft) {
      setError(follow.field === 'dateISO' ? 'That date was not clear. Try a weekday, a month and day, or 2026-09-20.' : 'That answer was not clear. Try again.');
      return;
    }
    setError('');
    setAnswer('');
    setDraft(next);
    const remaining = nextFollowUp(next);
    setStage(remaining ? 'asking' : 'preview');
  };

  /** Existing records for the same boat that could be the same job, checked before anything is written. */
  const findDuplicates = async (): Promise<DuplicateMatch[]> => {
    const [events, workOrders] = await Promise.all([loadCalendarEvents(), loadWorkOrders()]);
    const title = normalizeTitle(draft.title);
    const boat = draft.boat.toLowerCase();
    const matches: DuplicateMatch[] = [];
    for (const event of events) {
      if (event.status === 'cancelled') continue;
      if (event.boat.toLowerCase() !== boat) continue;
      const eventTitle = normalizeTitle(event.title);
      const sameTitle = Boolean(title) && (eventTitle === title || eventTitle.includes(title) || title.includes(eventTitle));
      const sameDate = event.date.slice(0, 10) === draft.dateISO;
      if (!sameTitle && !sameDate) continue;
      if (!sameTitle && sameDate && normalizeTitle(event.category) !== normalizeTitle(draft.category)) continue;
      matches.push({
        key: `event-${event.id}`,
        label: `Calendar event: ${event.title || 'Untitled event'}`,
        detail: `${event.boat} | ${hawaiiLongDate(event.date.slice(0, 10))}${event.employee ? ` | ${event.employee}` : ''}`,
        event,
      });
    }
    for (const row of workOrders) {
      if ((row.boat || '').toLowerCase() !== boat) continue;
      if (['complete', 'completed', 'cancelled'].includes(row.status.toLowerCase())) continue;
      const rowTitle = normalizeTitle(row.item || row.title);
      const sameTitle = Boolean(title) && (rowTitle === title || rowTitle.includes(title) || title.includes(rowTitle));
      const sameDate = Boolean(row.due) && row.due.slice(0, 10) === draft.dateISO;
      const sameSystem = Boolean(row.system) && normalizeTitle(row.system) === normalizeTitle(draft.system);
      if (!sameTitle && !(sameDate && sameSystem)) continue;
      matches.push({
        key: `wo-${row.id}`,
        label: `Work order: ${row.item || row.title}`,
        detail: `${row.boat || 'Fleet'} | ${row.due ? hawaiiLongDate(row.due.slice(0, 10)) : 'No due date'}${row.person ? ` | ${row.person}` : ''}`,
        workOrder: row,
      });
    }
    return matches.slice(0, 4);
  };

  const eventDraftFrom = (workOrderId: string, photoUrls: string[], audit: string): EventDraft => ({
    title: draft.title,
    boat: draft.boat,
    category: draft.category,
    priority: draft.priority,
    status: 'scheduled',
    employee: draft.employee,
    date: draft.dateISO,
    endDate: '',
    startTime: draft.allDay ? '' : draft.startTime,
    endTime: draft.allDay ? '' : draft.endTime,
    allDay: draft.allDay,
    description: [draft.description, audit].filter(Boolean).join('\n\n'),
    location: '',
    workOrderId,
    recurrence: draft.recurrence,
    recurrenceInterval: draft.recurrenceInterval,
    recurrenceEnd: '',
    engineHoursAtSetup: draft.engineHoursAtSetup,
    attachments: photoUrls,
    createdBy: requester,
  });

  /** Every attached photo, uploaded before a record is written so nothing is created with a half-uploaded attachment. */
  const uploadPending = async (): Promise<UploadedPhoto[] | null> => {
    const done = photos.filter((photo) => photo.status === 'done' && photo.uploaded).map((photo) => photo.uploaded as UploadedPhoto);
    for (const photo of photos.filter((photo) => photo.status !== 'done')) {
      const result = await sendPhoto(photo);
      if (!result) return null;
      done.push(result);
    }
    return done;
  };

  const write = async () => {
    const audit = auditLine(draft, requester || 'Frogo user', requestText, hawaiiStamp());
    const uploadedPhotos = await uploadPending();
    if (uploadedPhotos == null) {
      setError('A photo did not upload. Retry or remove it, then confirm again.');
      return null;
    }
    const photoUrls = uploadedPhotos.map((photo) => photo.url);
    let workOrderId = '';
    let eventId = '';
    if (draft.kind === 'workorder' || draft.kind === 'linked') {
      await retainMaintenancePhotos('', submissionKey.current, draft.boat, requester, photos);
      workOrderId = await createAssistantWorkOrder({
        submissionKey: submissionKey.current,
        boat: draft.boat,
        issue: draft.title,
        system: draft.system,
        priority: draft.priority.toLowerCase(),
        technician: draft.employee,
        date: draft.dateISO,
        notes: [draft.description, audit].filter(Boolean).join('\n\n'),
        history: audit,
        photoUrls,
      });
      await retainMaintenancePhotos(workOrderId, submissionKey.current, draft.boat, requester, photos);
      void synchronizeMaintenancePhotos().catch((cause) => setError(String(cause)));
      if (workOrderId && uploadedPhotos.length > 0) {
        try {
          await linkPhotosToWorkOrder(workOrderId, draft.boat, requester, uploadedPhotos);
        } catch {
          /* the photo urls are already stored on the work order row itself */
        }
      }
    }
    if (draft.kind === 'event' || draft.kind === 'linked') {
      eventId = await createCalendarEventAndGetId(eventDraftFrom(workOrderId, photoUrls, audit));
      if (eventId && workOrderId) {
        try {
          await updateNode(WORKORDER_PROJECT_ID, workOrderId, maintenanceWrite({ '/attributes/@history': `${audit}\nLinked calendar event: ${eventId}` }) as Record<string, string>);
          await linkEventToWorkOrder(eventId, workOrderId);
        } catch {
          /* the calendar event already carries the work order id */
        }
      }
    }
    notifyMaintenanceDataChanged();
    return { eventId, workOrderId };
  };

  const confirm = async (skipDuplicateCheck = false) => {
    if (writing.current || stage === 'created') return;
    if (photosBlocked) {
      setError(uploading > 0 ? 'Waiting for every photo to finish uploading.' : 'Retry or remove the failed photo, then confirm.');
      return;
    }
    writing.current = true;
    setError('');
    setStage('creating');
    try {
      if (!skipDuplicateCheck) {
        const matches = await findDuplicates();
        if (matches.length > 0) {
          setDuplicates(matches);
          setStage('duplicate');
          writing.current = false;
          return;
        }
      }
      const result = await write();
      if (!result) {
        setStage('preview');
        writing.current = false;
        return;
      }
      setCreated(result);
      setStage('created');
    } catch {
      setError('Nothing was created. Check the connection and confirm again.');
      setStage('preview');
    } finally {
      writing.current = false;
    }
  };

  /** Updates the record the crew picked instead of creating a second one. */
  const updateExisting = async (match: DuplicateMatch) => {
    if (writing.current) return;
    writing.current = true;
    setError('');
    setStage('creating');
    try {
      const audit = auditLine(draft, requester || 'Frogo user', requestText, hawaiiStamp());
      const uploadedPhotos = await uploadPending();
      if (uploadedPhotos == null) {
        setError('A photo did not upload. Retry or remove it, then try again.');
        setStage('duplicate');
        writing.current = false;
        return;
      }
      const photoUrls = uploadedPhotos.map((photo) => photo.url);
      if (match.event) {
        await updateCalendarEvent(match.event.id, {
          ...eventDraftFrom(match.event.workOrderId, [...match.event.attachments, ...photoUrls], audit),
          status: match.event.status,
          createdBy: match.event.createdBy || requester,
        });
        setCreated({ eventId: match.event.id, workOrderId: match.event.workOrderId });
      } else if (match.workOrder) {
        await updateNode(WORKORDER_PROJECT_ID, match.workOrder.id, maintenanceWrite({
          '/attributes/@item': draft.title,
          '/attributes/@equip': draft.system,
          '/attributes/@prior': draft.priority.toLowerCase(),
          '/attributes/@assigned': draft.employee,
          '/attributes/@due01': draft.dateISO,
          '/attributes/@notes1': [match.workOrder.notes, audit].filter(Boolean).join('\n\n'),
          '/attributes/@history': [match.workOrder.history, audit].filter(Boolean).join('\n'),
          ...(photoUrls.length > 0 ? { '/attributes/@docs01': [match.workOrder.documents, ...photoUrls].filter(Boolean).join('\n') } : {}),
        }) as Record<string, string>);
        notifyMaintenanceDataChanged();
        setCreated({ eventId: '', workOrderId: match.workOrder.id });
      }
      setStage('created');
    } catch {
      setError('That record was not updated. Check the connection and try again.');
      setStage('duplicate');
    } finally {
      writing.current = false;
    }
  };

  const openWorkOrder = async (id: string) => {
    setError('');
    try {
      const row = await loadWorkOrderById(id);
      if (!row) {
        setError('That work order could not be opened. Open Fleet Maintenance to find it.');
        return;
      }
      setViewRow(row);
      setViewing('workorder');
    } catch {
      setError('That work order could not be opened. Check the connection and try again.');
    }
  };

  const openEvent = async (id: string) => {
    setError('');
    try {
      setViewItem(await calendarItemForEvent(id, todayISO));
    } catch {
      setViewItem(undefined);
    }
    setViewing('event');
  };

  if (viewing === 'workorder' && viewRow) {
    return <MaintenanceRecordDetail row={viewRow} onBack={() => { setViewing(null); setViewRow(null); }} onSaved={() => notifyMaintenanceDataChanged()} />;
  }
  if (viewing === 'event') {
    return <MaintenanceCalendar initialView="agenda" initialItem={viewItem} onBack={() => { setViewing(null); setViewItem(undefined); }} />;
  }

  const header = (
    <div className="flex items-center gap-2 border-b border-gray-200 pb-2.5">
      <ClipboardList size={16} className="shrink-0 text-gray-700" aria-hidden="true" />
      <p className="text-[11px] font-black uppercase tracking-[0.18em] text-gray-600">Maintenance request</p>
    </div>
  );

  const shell = (children: React.ReactNode) => (
    <div className="rounded-2xl border border-gray-300 bg-[#F7F8FA] p-3.5 text-black shadow-sm">
      {header}
      <div className="pt-3">{children}</div>
      {error ? <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p> : null}
    </div>
  );

  if (stage === 'name') {
    return shell(
      <div>
        <p className="text-sm font-semibold leading-6">Before I create fleet records, who is requesting this? Your name is saved on the record.</p>
        <input
          className={`${inputClass} mt-3`}
          value={nameEntry}
          onChange={(event) => setNameEntry(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); saveRequester(); } }}
          placeholder="Your name"
          autoComplete="name"
          aria-label="Your name"
        />
        <button type="button" onClick={saveRequester} className="mt-3 min-h-12 w-full rounded-xl bg-gray-900 text-sm font-black text-white">CONTINUE</button>
      </div>,
    );
  }

  if (stage === 'asking' && follow) {
    return shell(
      <div>
        <p className="text-sm font-semibold leading-6">{follow.question}</p>
        {follow.options.length > 0 ? (
          <div className="mt-3 flex flex-wrap gap-2">
            {follow.options.map((option) => (
              <button key={option.value} type="button" onClick={() => submitAnswer(option.value)} className={chipClass}>{option.label}</button>
            ))}
          </div>
        ) : null}
        {follow.freeText ? (
          <div className="mt-3 flex flex-col gap-2 sm:flex-row">
            <input
              className={inputClass}
              value={answer}
              onChange={(event) => setAnswer(event.target.value)}
              onKeyDown={(event) => { if (event.key === 'Enter') { event.preventDefault(); submitAnswer(answer); } }}
              placeholder={follow.placeholder}
              aria-label={follow.question}
            />
            <button type="button" onClick={() => submitAnswer(answer)} className="min-h-12 shrink-0 rounded-xl bg-gray-900 px-5 text-sm font-black text-white">SEND</button>
          </div>
        ) : null}
        <button type="button" onClick={() => setStage('cancelled')} className="mt-3 min-h-11 text-xs font-bold uppercase tracking-wide text-gray-600">Cancel request</button>
      </div>,
    );
  }

  if (stage === 'editing') {
    return shell(
      <div className="space-y-3">
        <FieldLabel label="What to create">
          <select className={inputClass} value={draft.kind} onChange={(event) => setDraft({ ...draft, kind: event.target.value as CreationKind })}>
            <option value="event">Calendar event only</option>
            <option value="workorder">Work order only</option>
            <option value="linked">Linked calendar event and work order</option>
          </select>
        </FieldLabel>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="Boat">
            <select className={inputClass} value={draft.boat} onChange={(event) => setDraft({ ...draft, boat: event.target.value })}>
              {BOATS.map((boat) => <option key={boat}>{boat}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label="Priority">
            <select className={inputClass} value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value })}>
              {PRIORITIES.map((priority) => <option key={priority}>{priority}</option>)}
            </select>
          </FieldLabel>
        </div>
        <FieldLabel label="Maintenance item">
          <input className={inputClass} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} />
        </FieldLabel>
        <FieldLabel label="Description">
          <textarea className={`${inputClass} min-h-20 py-2`} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} />
        </FieldLabel>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="Date (Hawaii time)">
            <input type="date" className={inputClass} value={draft.dateISO} onChange={(event) => setDraft({ ...draft, dateISO: event.target.value })} />
          </FieldLabel>
          <FieldLabel label="Start time">
            <input type="time" className={inputClass} value={draft.startTime} onChange={(event) => setDraft({ ...draft, startTime: event.target.value, allDay: event.target.value === '' })} />
          </FieldLabel>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm font-bold text-black">
          <input type="checkbox" checked={draft.allDay} onChange={(event) => setDraft({ ...draft, allDay: event.target.checked, startTime: event.target.checked ? '' : draft.startTime })} />
          All day
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="Category">
            <select className={inputClass} value={draft.category} onChange={(event) => setDraft({ ...draft, category: event.target.value })}>
              {CATEGORIES.map((category) => <option key={category}>{category}</option>)}
            </select>
          </FieldLabel>
          <FieldLabel label="System">
            <select className={inputClass} value={draft.system} onChange={(event) => setDraft({ ...draft, system: event.target.value })}>
              {SYSTEM_NAMES.map((system) => <option key={system}>{system}</option>)}
            </select>
          </FieldLabel>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <FieldLabel label="Assigned employee">
            <input className={inputClass} value={draft.employee} onChange={(event) => setDraft({ ...draft, employee: event.target.value })} placeholder="Leave empty for unassigned" />
          </FieldLabel>
          <FieldLabel label="Repeats">
            <select className={inputClass} value={draft.recurrence} onChange={(event) => setDraft({ ...draft, recurrence: event.target.value as RecurrenceType })}>
              {RECURRENCE_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
            </select>
          </FieldLabel>
        </div>
        {draft.recurrence !== 'none' ? (
          <FieldLabel label={draft.recurrence === 'enginehours' ? 'Engine hours between services' : 'Repeat every'}>
            <input type="number" min={1} className={inputClass} value={draft.recurrenceInterval} onChange={(event) => setDraft({ ...draft, recurrenceInterval: Math.max(1, Number(event.target.value) || 1) })} />
          </FieldLabel>
        ) : null}
        <div className="grid grid-cols-2 gap-2 pt-1">
          <button type="button" onClick={() => setStage('preview')} className="min-h-12 rounded-xl bg-gray-900 text-sm font-black text-white">DONE EDITING</button>
          <button type="button" onClick={() => setStage('cancelled')} className="min-h-12 rounded-xl border border-gray-300 bg-white text-sm font-black text-black">CANCEL</button>
        </div>
      </div>,
    );
  }

  if (stage === 'duplicate') {
    return shell(
      <div>
        <div className="flex items-start gap-2">
          <AlertTriangle size={17} className="mt-0.5 shrink-0 text-amber-600" aria-hidden="true" />
          <p className="text-sm font-semibold leading-6">This may already exist. Check before I create another record.</p>
        </div>
        <div className="mt-3 space-y-2">
          {duplicates.map((match) => (
            <div key={match.key} className="rounded-xl border border-gray-300 bg-white p-3">
              <p className="text-sm font-black text-black">{match.label}</p>
              <p className="mt-1 text-xs font-semibold text-gray-600">{match.detail}</p>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button type="button" onClick={() => { if (match.workOrder) void openWorkOrder(match.workOrder.id); else if (match.event) void openEvent(match.event.id); }} className="min-h-11 rounded-xl border border-gray-900 bg-white text-xs font-black text-black">OPEN EXISTING</button>
                <button type="button" onClick={() => void updateExisting(match)} className="min-h-11 rounded-xl bg-gray-900 text-xs font-black text-white">UPDATE EXISTING</button>
              </div>
            </div>
          ))}
        </div>
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => void confirm(true)} className="min-h-12 rounded-xl border border-amber-500 bg-amber-50 text-sm font-black text-amber-900">CREATE ANYWAY</button>
          <button type="button" onClick={() => setStage('cancelled')} className="min-h-12 rounded-xl border border-gray-300 bg-white text-sm font-black text-black">CANCEL</button>
        </div>
      </div>,
    );
  }

  if (stage === 'creating') {
    return shell(<p className="text-sm font-semibold leading-6">Saving to the fleet records...</p>);
  }

  if (stage === 'cancelled') {
    return shell(
      <div className="flex items-start gap-2">
        <X size={16} className="mt-0.5 shrink-0 text-gray-500" aria-hidden="true" />
        <p className="text-sm font-semibold leading-6">Cancelled. Nothing was created.</p>
      </div>,
    );
  }

  if (stage === 'created') {
    const message = created.eventId && created.workOrderId
      ? 'Work order and calendar event created and linked.'
      : created.eventId
        ? 'Maintenance calendar event created.'
        : 'Work order created.';
    return shell(
      <div>
        <div className="flex items-start gap-2">
          <CheckCircle2 size={17} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden="true" />
          <p className="text-sm font-black leading-6">{message}</p>
        </div>
        <p className="mt-2 text-sm font-semibold text-gray-700">{draft.boat} | {draft.title} | {hawaiiLongDate(draft.dateISO)} | {timeSummary(draft)}</p>
        <div className="mt-3 grid gap-2 sm:grid-cols-2">
          {created.eventId ? (
            <button type="button" onClick={() => void openEvent(created.eventId)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl bg-gray-900 text-sm font-black text-white"><CalendarDays size={16} />VIEW CALENDAR EVENT</button>
          ) : null}
          {created.workOrderId ? (
            <button type="button" onClick={() => void openWorkOrder(created.workOrderId)} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gray-900 bg-white text-sm font-black text-black"><ClipboardList size={16} />VIEW WORK ORDER</button>
          ) : null}
        </div>
      </div>,
    );
  }

  return shell(
    <div>
      <p className="text-sm font-semibold leading-6">Here is what I will create. Nothing is saved until you confirm.</p>
      <div className="mt-3 rounded-xl border border-gray-300 bg-white px-3 py-1.5">
        <Row label="Type" value={kindLabel(draft.kind)} />
        <Row label="Boat" value={draft.boat} />
        <Row label="Item" value={draft.title} />
        <Row label="Date" value={hawaiiLongDate(draft.dateISO)} />
        <Row label="Time" value={timeSummary(draft)} />
        <Row label="Category" value={draft.category} />
        {draft.kind === 'event' ? null : <Row label="System" value={draft.system} />}
        <Row label="Priority" value={draft.priority} />
        <Row label="Assigned" value={draft.employee || 'Unassigned'} />
        <Row label="Repeats" value={recurrenceSummary(draft)} />
        <Row label="Requested by" value={requester || 'Not recorded'} />
      </div>
      <div className="mt-3 rounded-xl border border-gray-300 bg-white p-3">
        <WorkOrderPhotoSection photos={photos} add={(files) => void addPhotos(files)} remove={removePhoto} retry={(key) => void retryPhoto(key)} busy={stage !== 'preview'} />
      </div>
      {photosBlocked ? (
        <p className="mt-2 text-center text-xs font-bold text-gray-600">{uploading > 0 ? 'Waiting for every photo to finish uploading.' : 'Retry or remove the failed photo to continue.'}</p>
      ) : null}
      <div className="mt-3 space-y-2">
        <button type="button" onClick={() => void confirm()} disabled={photosBlocked} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-black text-white disabled:opacity-60"><CheckCircle2 size={18} />CONFIRM AND CREATE</button>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setStage('editing')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gray-900 bg-white text-sm font-black text-black"><Pencil size={15} />EDIT</button>
          <button type="button" onClick={() => setStage('cancelled')} className="flex min-h-12 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-black"><X size={15} />CANCEL</button>
        </div>
      </div>
      <p className="mt-2 flex items-center gap-1.5 text-[11px] font-semibold text-gray-500"><Ship size={12} aria-hidden="true" />All dates are Hawaii time.</p>
    </div>,
  );
}
