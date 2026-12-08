import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { ArrowLeft, Camera, CheckCircle2, ChevronDown, ClipboardList, ImageIcon, Play, Plus, RefreshCw, Wrench } from 'lucide-react';
import { getNodes, updateNode } from '@/lib/genesis-data';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { WorkOrderPhotoGallery } from '@/components/WorkOrderPhotoGallery';
import { WorkOrderStatusTimeline } from '@/components/WorkOrderStatusTimeline';
import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { ServiceHistoryPanel } from '@/components/ServiceHistoryPanel';
import { completeLinkedOccurrence, calendarItemForEvent, findEventByWorkOrderId, type CalendarEventRow, type CalendarItem } from '@/lib/maintenanceCalendar';
import { compressPhoto, linkPhotosToWorkOrder, retainMaintenancePhotos, synchronizeMaintenancePhotos, type UploadedPhoto } from '@/lib/workOrderPhotos';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';
import { getPhotoJobs, photoFingerprint } from '@/lib/maintenancePhotoStore';
import { isCompleteStatus, saveStatusUpdate } from '@/lib/workOrderStatusUpdates';
import { serviceHistoryLine } from '@/lib/serviceHistory';
import { hawaiiToday } from '@/lib/maintenanceBriefingRules';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { priorityLabel, statusWord, TONE_STYLES, triageGroup, urgencyTone } from '@/lib/workOrderTriage';
import { MAINTENANCE_PROJECT_ID, prettyDate, toFixRow, type FixRow } from '@/components/maintenance/FixList';

/** The signed-in crew member's name, used to fill in "who did this" without asking. */
function useCrewName() {
  const auth = useAuth();
  return useMemo(() => {
    let crew = '';
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : '';
    } catch {
      crew = '';
    }
    return auth.user?.profile?.name || crew || auth.user?.profile?.preferred_username || '';
  }, [auth.user]);
}

/** Hawaii date and time, so the completion stamp matches the rest of the app. */
function hawaiiNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(now);
  const pick = (type: string) => parts.find((part) => part.type === type)?.value ?? '';
  const clock = `${pick('hour') === '24' ? '00' : pick('hour')}:${pick('minute')}`;
  return { date: `${pick('year')}-${pick('month')}-${pick('day')}`, time: clock };
}

function StatusPill({ priority, status }: { priority: string; status: string }) {
  const tone = TONE_STYLES[urgencyTone(priority, status)];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="rounded-full px-3 py-1 text-[13px] font-extrabold" style={{ background: tone.bg, color: tone.text, border: `1.5px solid ${tone.border}` }}>
        {statusWord(status)}
      </span>
      <span className="rounded-full px-3 py-1 text-[13px] font-extrabold" style={{ background: tone.bg, color: tone.text, border: `1.5px solid ${tone.border}` }}>
        {priorityLabel(priority)} priority
      </span>
    </div>
  );
}

/**
 * One work order, simplified: what is wrong, the photos, the history of this job,
 * and four large actions that call the app's existing status, note, photo and
 * completion paths. Nothing here writes a new record type or a second copy.
 */
export function FixDetail({ workOrderId, vessel, onBack, onChanged }: {
  workOrderId: string;
  vessel: string;
  onBack: () => void;
  onChanged: () => void;
}) {
  const crew = useCrewName();
  const photoInput = useRef<HTMLInputElement>(null);
  const [row, setRow] = useState<FixRow | null>(null);
  const [rows, setRows] = useState<FixRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [notice, setNotice] = useState('');
  const [photoVersion, setPhotoVersion] = useState(0);
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [panel, setPanel] = useState<'none' | 'note' | 'complete'>('none');
  const [note, setNote] = useState('');
  const [viewingEvent, setViewingEvent] = useState<{ event: CalendarEventRow; item?: CalendarItem } | null>(null);

  const reload = useCallback(async () => {
    try {
      const nodes = await getNodes(MAINTENANCE_PROJECT_ID);
      const all = nodes.map(toFixRow);
      setRows(all);
      const found = all.find((candidate) => candidate.id === workOrderId);
      if (found) setRow(found);
      else setError('This work order could not be found. It may have been removed.');
    } catch {
      setError('This work order could not be loaded. Check the connection, then try again.');
    } finally {
      setLoading(false);
    }
  }, [workOrderId]);

  useEffect(() => { void reload(); }, [reload]);

  const openCalendarEvent = async () => {
    try {
      const event = await findEventByWorkOrderId(workOrderId);
      if (!event) { setError('No calendar event is linked to this work order.'); return; }
      const item = await calendarItemForEvent(event.id, hawaiiToday()).catch(() => undefined);
      setViewingEvent({ event, item });
    } catch {
      setError('The linked calendar event could not be opened.');
    }
  };

  const startWork = async () => {
    if (!row || busy) return;
    if (triageGroup(row.status) === 'in-progress') { setNotice('This job is already marked In Progress.'); return; }
    setBusy('start');
    setError('');
    setNotice('');
    const person = crew || row.person;
    const stamp = hawaiiNow();
    const line = `${stamp.date} ${stamp.time}: Work started by ${person || 'crew'}`;
    try {
      // The same status and latest-update fields the app's existing status sheet writes,
      // so the record reads the same wherever it is opened.
      await updateNode(MAINTENANCE_PROJECT_ID, row.id, maintenanceWrite({
        '/attributes/@status': 'inprogress',
        '/attributes/@history': [row.history, line].filter(Boolean).join('\n'),
        '/attributes/@lstup': line,
        '/attributes/@lstby': person,
        '/attributes/@lstat': `${stamp.date}T${stamp.time}:00`,
      }) as Record<string, string>);
      const timelineSaved = await saveStatusUpdate({
        workOrderId: row.id,
        boat: row.boat || vessel,
        status: 'inprogress',
        percent: '',
        done: '',
        remaining: '',
        parts: '',
        updatedBy: person,
        photoUrls: [],
      }).then(() => true).catch(() => false);
      notifyMaintenanceDataChanged();
      await reload();
      setTimelineVersion((current) => current + 1);
      onChanged();
      setNotice(timelineSaved
        ? `Started. ${row.item || row.title} is now In Progress.`
        : `Started. ${row.item || row.title} is now In Progress, but the status timeline entry did not save.`);
    } catch {
      setError('Work could not be started. Check the connection and try again.');
    } finally {
      setBusy('');
    }
  };

  const saveNote = async () => {
    if (!row || busy) return;
    const text = note.trim();
    if (!text) { setError('Type the note before saving it.'); return; }
    setBusy('note');
    setError('');
    setNotice('');
    const stamp = hawaiiNow();
    try {
      await updateNode(MAINTENANCE_PROJECT_ID, row.id, maintenanceWrite({
        '/attributes/@notes1': [row.notes, `${stamp.date} ${stamp.time} ${crew || row.person || 'Crew'}: ${text}`].filter(Boolean).join('\n'),
        '/attributes/@history': [row.history, `${stamp.date}: ${text}`].filter(Boolean).join('\n'),
      }) as Record<string, string>);
      notifyMaintenanceDataChanged();
      setNote('');
      setPanel('none');
      await reload();
      onChanged();
      setNotice('Note saved to the work order.');
    } catch {
      setError('The note was not saved. Check the connection and try again.');
    } finally {
      setBusy('');
    }
  };

  const savePhoto = async (file: File) => {
    if (!row || busy) return;
    setBusy('photo');
    setError('');
    setNotice('Uploading the photo...');
    try {
      const prepared = await compressPhoto(file);
      await retainMaintenancePhotos(row.id, row.id, row.boat || vessel, crew || row.person, [{ file: prepared }]);
      await synchronizeMaintenancePhotos();
      const key = `association:${row.id}:${await photoFingerprint(prepared)}`;
      const gallerySaved = (await getPhotoJobs()).find((job) => job.key === key)?.state === 'attached-and-verified';
      notifyMaintenanceDataChanged();
      setPhotoVersion((current) => current + 1);
      await reload();
      onChanged();
      setNotice(gallerySaved
        ? 'Photo saved and linked to this work order.'
        : 'Report saved - photos will synchronize automatically.');
    } catch (cause) {
      setNotice('');
      setError(cause instanceof Error ? cause.message : 'The photo was not saved. Check the connection and try again.');
    } finally {
      setBusy('');
    }
  };

  if (viewingEvent) {
    return <MaintenanceCalendar initialView="agenda" initialItem={viewingEvent.item} onBack={() => setViewingEvent(null)} />;
  }

  const done = row ? isCompleteStatus(row.status) : false;

  return (
    <div className="fixed inset-0 z-[9992] overflow-hidden bg-[#F7F8FA] text-[#17212B] [color-scheme:light]">
      <div className="mx-auto flex h-full max-w-[430px] flex-col md:max-w-[760px]">
        <header className="sticky top-0 z-30" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex items-start gap-2 px-3 pb-3 pt-2.5">
            <button
              type="button"
              onClick={onBack}
              aria-label="Back to the work order list"
              className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-3 text-[15px] font-bold text-white transition-colors hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70"
            >
              <ArrowLeft size={20} aria-hidden="true" />
              Back
            </button>
            <div className="min-w-0 flex-1 pt-0.5">
              <p className="text-[12px] font-bold uppercase tracking-[0.2em] text-white/70">{row?.boat || vessel}</p>
              <h1 className="line-clamp-2 text-[20px] font-black leading-tight text-white">{row ? row.item || row.title : 'Work order'}</h1>
            </div>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pb-14 pt-3">
          {loading ? (
            <div className="space-y-3" aria-busy="true">
              <div className="h-32 animate-pulse rounded-2xl bg-[#E6EBF1] motion-reduce:animate-none" />
              <div className="h-24 animate-pulse rounded-2xl bg-[#E6EBF1] motion-reduce:animate-none" />
            </div>
          ) : !row ? (
            <div role="alert" className="rounded-2xl border-2 border-[#E8C9C4] bg-[#FDF3F1] p-4">
              <p className="text-[15px] font-bold" style={{ color: '#8A2B20' }}>{error || 'This work order could not be loaded.'}</p>
              <button type="button" onClick={() => { setLoading(true); void reload(); }} className="mt-2 min-h-11 rounded-xl px-3 text-[15px] font-extrabold underline">Try again</button>
            </div>
          ) : (
            <>
              <section className="rounded-2xl border border-[#DDE3EA] bg-white p-4">
                <StatusPill priority={row.priority} status={row.status} />
                <p className="mt-3 whitespace-pre-wrap text-[17px] leading-7 text-[#17212B]">{row.title !== row.item ? row.title : row.notes || 'No description was written for this problem.'}</p>
                <dl className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3 text-[14px]">
                  <div className="min-w-0">
                    <dt className="text-[12px] font-bold uppercase tracking-wide text-[#7B8794]">Equipment</dt>
                    <dd className="truncate font-semibold">{row.item || row.title}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[12px] font-bold uppercase tracking-wide text-[#7B8794]">System</dt>
                    <dd className="truncate font-semibold">{row.system || 'Not recorded'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[12px] font-bold uppercase tracking-wide text-[#7B8794]">Assigned to</dt>
                    <dd className="truncate font-semibold">{row.person || 'Not assigned'}</dd>
                  </div>
                  <div className="min-w-0">
                    <dt className="text-[12px] font-bold uppercase tracking-wide text-[#7B8794]">Reported</dt>
                    <dd className="font-semibold">{prettyDate(row.created) || 'Not recorded'}</dd>
                  </div>
                </dl>
              </section>

              {notice ? (
                <p role="status" className="mt-3 flex items-start gap-2 rounded-2xl border-2 border-[#B7DEC8] bg-[#E9F5EE] px-4 py-3 text-[15px] font-bold" style={{ color: '#1E5B37' }}>
                  <CheckCircle2 size={20} className="mt-0.5 shrink-0" aria-hidden />
                  <span>{notice}</span>
                </p>
              ) : null}
              {error ? <p role="alert" className="mt-3 rounded-2xl border-2 border-[#E8C9C4] bg-[#FDF3F1] px-4 py-3 text-[15px] font-bold" style={{ color: '#8A2B20' }}>{error}</p> : null}

              <section className="mt-3 grid grid-cols-2 gap-2.5">
                <BigAction
                  icon={<Play size={22} />}
                  label={triageGroup(row.status) === 'in-progress' ? 'Work Started' : 'Start Work'}
                  tone="progress"
                  disabled={done || busy !== ''}
                  onClick={() => void startWork()}
                />
                <BigAction icon={<Plus size={22} />} label="Add a Note" tone="neutral" disabled={busy !== ''} onClick={() => { setPanel(panel === 'note' ? 'none' : 'note'); setError(''); setNotice(''); }} />
                <BigAction icon={<Camera size={22} />} label={busy === 'photo' ? 'Saving Photo' : 'Add a Photo'} tone="neutral" disabled={busy !== ''} onClick={() => photoInput.current?.click()} />
                <BigAction icon={<CheckCircle2 size={22} />} label={done ? 'Completed' : 'Complete Work'} tone="done" disabled={done || busy !== ''} onClick={() => { setPanel(panel === 'complete' ? 'none' : 'complete'); setError(''); setNotice(''); }} />
              </section>

              {panel === 'note' ? (
                <section className="mt-3 rounded-2xl border border-[#DDE3EA] bg-white p-4">
                  <label htmlFor="fix-note" className="block text-[15px] font-extrabold">What should the crew know?</label>
                  <p className="mt-0.5 text-[13px] text-[#52606D]">You can dictate with the microphone key on your keyboard.</p>
                  <textarea
                    id="fix-note"
                    value={note}
                    onChange={(event) => setNote(event.target.value)}
                    rows={4}
                    autoFocus
                    className="mt-2 w-full rounded-xl border border-[#C3CBD5] p-3 text-[16px] leading-6 outline-none focus:border-[#12294A] focus:ring-2 focus:ring-[#12294A]/20"
                    placeholder="Parts ordered, what you found, what is left to do"
                  />
                  <div className="mt-2 grid grid-cols-2 gap-2.5">
                    <button type="button" onClick={() => { setPanel('none'); setNote(''); }} className="min-h-[52px] rounded-xl border-2 border-[#C3CBD5] bg-white text-[16px] font-extrabold">Cancel</button>
                    <button type="button" disabled={busy === 'note'} onClick={() => void saveNote()} className="min-h-[52px] rounded-xl text-[16px] font-extrabold text-white disabled:opacity-60" style={{ background: MAINTENANCE_NAVY }}>
                      {busy === 'note' ? 'Saving...' : 'Save Note'}
                    </button>
                  </div>
                </section>
              ) : null}

              {panel === 'complete' ? (
                <CompleteWork
                  row={row}
                  crew={crew}
                  onCancel={() => setPanel('none')}
                  onDone={async (message) => {
                    setPanel('none');
                    setPhotoVersion((current) => current + 1);
                    setTimelineVersion((current) => current + 1);
                    await reload();
                    onChanged();
                    setNotice(message);
                  }}
                  onError={(message) => setError(message)}
                />
              ) : null}

              <section className="mt-3 rounded-2xl border border-[#DDE3EA] bg-white p-4">
                <WorkOrderPhotoGallery workOrderId={row.id} documents={row.documents} reloadKey={photoVersion} />
              </section>

              <section className="mt-3 rounded-2xl border border-[#DDE3EA] bg-white p-4">
                <h2 className="flex items-center gap-2 text-[15px] font-extrabold"><ClipboardList size={18} aria-hidden />What has been done</h2>
                <p className="mt-2 whitespace-pre-wrap text-[15px] leading-6 text-[#33414F]">{row.history || 'No work recorded yet.'}</p>
                {row.lastServiced ? (
                  <p className="mt-3 rounded-xl bg-[#F1F4F8] px-3 py-2 text-[14px] text-[#33414F]">
                    Last service {prettyDate(row.lastServiced)}{row.lastServiceHours ? ` at ${row.lastServiceHours} hours` : ''}{row.lastServiceWork ? `: ${row.lastServiceWork}` : ''}
                  </p>
                ) : null}
                {row.interval ? (
                  <p className="mt-2 text-[13px] text-[#52606D]">Service schedule for this item: {row.interval}. Completing the work does not change the schedule.</p>
                ) : null}
              </section>

              <WorkOrderStatusTimeline workOrderId={row.id} reloadKey={timelineVersion} />
              <ServiceHistoryPanel row={row} rows={rows} onAddPastService={async (draft) => {
                const changes: Record<string, string> = {
                  '/attributes/@history': [row.history, serviceHistoryLine(draft)].filter(Boolean).join('\n'),
                  '/attributes/@lsdte': draft.date,
                  '/attributes/@lswrk': draft.workPerformed,
                  ...(draft.hours ? { '/attributes/@lshrs': draft.hours } : {}),
                };
                await updateNode(MAINTENANCE_PROJECT_ID, row.id, maintenanceWrite(changes) as Record<string, string>);
                notifyMaintenanceDataChanged();
                await reload();
                onChanged();
              }} />

              <section className="mt-3 grid gap-2.5">
                <button type="button" onClick={() => void openCalendarEvent()} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-[#DDE3EA] bg-white text-[15px] font-extrabold text-[#17212B]">
                  <Wrench size={18} aria-hidden /> See the linked calendar event
                </button>
                <button type="button" onClick={() => void reload()} className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-[#DDE3EA] bg-white text-[15px] font-extrabold text-[#17212B]">
                  <RefreshCw size={18} aria-hidden /> Refresh this work order
                </button>
              </section>
            </>
          )}
        </main>
      </div>
      <input
        ref={photoInput}
        type="file"
        accept="image/*"
        capture="environment"
        className="photofield"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = '';
          if (file) void savePhoto(file);
        }}
      />
    </div>
  );
}

function BigAction({ icon, label, tone, disabled, onClick }: {
  icon: React.ReactNode;
  label: string;
  tone: 'progress' | 'done' | 'neutral';
  disabled?: boolean;
  onClick: () => void;
}) {
  const palette = tone === 'progress'
    ? { bg: '#1F6FB2', border: '#16568B', text: '#FFFFFF' }
    : tone === 'done'
    ? { bg: '#2E7D4F', border: '#21603B', text: '#FFFFFF' }
    : { bg: '#FFFFFF', border: '#C3CBD5', text: '#17212B' };
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="flex min-h-[72px] w-full items-center justify-center gap-2 rounded-2xl px-2 text-[15px] font-extrabold transition-transform duration-150 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/30 disabled:opacity-55 motion-reduce:transition-none"
      style={{ background: palette.bg, border: `2px solid ${palette.border}`, color: palette.text }}
    >
      <span aria-hidden className="shrink-0">{icon}</span>
      <span className="min-w-0 text-center leading-tight">{label}</span>
    </button>
  );
}

/**
 * Completing a job. Every fact the app already knows is filled in and shown as
 * read-only, so the crew only answers what actually happened.
 */
function CompleteWork({ row, crew, onCancel, onDone, onError }: {
  row: FixRow;
  crew: string;
  onCancel: () => void;
  onDone: (notice: string) => Promise<void>;
  onError: (message: string) => void;
}) {
  const today = hawaiiToday();
  const [work, setWork] = useState(row.item || row.title);
  const [parts, setParts] = useState(row.parts || '');
  const [hours, setHours] = useState(row.hours || '');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localError, setLocalError] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const person = crew || row.person || 'Crew not recorded';
  const { photos, setPhotos, capture, stage, commit } = useMaintenancePhotoDrafts(row.boat, person, 'after');
  const savedNotice = `${row.item || row.title} is complete and saved to the maintenance history.`;

  const addPhoto = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setLocalError('');
    try {
      const uploaded = await capture(file);
      setPhotos((current) => [...current, uploaded]);
    } catch (cause) {
      setLocalError(cause instanceof Error ? cause.message : 'The photo was not uploaded. Try again.');
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    if (saving || uploading) return;
    if (!work.trim()) { setLocalError('Write what was done before completing the work.'); return; }
    setSaving(true);
    setLocalError('');
    try {
      await stage(row.id);
      await submitCompletionWrites(row, { work: work.trim(), parts: parts.trim(), hours: hours.trim(), notes: notes.trim(), photos, person, date: today });
      try { await commit(row.id); } catch { await onDone(savedNotice + ' Photo recovery storage failed; keep this device data and contact maintenance management.'); return; }
      await onDone(savedNotice);
    } catch (cause) {
      if (cause instanceof CompletionSavedError) {
        try { await commit(row.id); } catch { setLocalError('Work saved. Photo recovery storage failed; keep this screen open.'); return; }
        await onDone(cause.message);
        return;
      }
      setLocalError(cause instanceof Error ? cause.message : 'The work was not saved. Check the connection and try again.');
      onError('');
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="mt-3 rounded-2xl border-2 border-[#21603B] bg-white p-4">
      <h2 className="text-[18px] font-black text-[#17212B]">Complete this work</h2>
      <p className="mt-0.5 text-[13px] text-[#52606D]">The boat, crew member and date are already filled in.</p>

      <div className="mt-3 grid grid-cols-2 gap-2 rounded-xl bg-[#F1F4F8] p-3 text-[13px]">
        <div className="min-w-0"><p className="font-bold uppercase tracking-wide text-[#7B8794]">Boat</p><p className="truncate font-semibold">{row.boat}</p></div>
        <div className="min-w-0"><p className="font-bold uppercase tracking-wide text-[#7B8794]">Crew</p><p className="truncate font-semibold">{person}</p></div>
        <div className="min-w-0"><p className="font-bold uppercase tracking-wide text-[#7B8794]">Date</p><p className="font-semibold">{prettyDate(today)}</p></div>
        <div className="min-w-0"><p className="font-bold uppercase tracking-wide text-[#7B8794]">Equipment</p><p className="truncate font-semibold">{row.item || row.title}</p></div>
      </div>

      <label htmlFor="done-work" className="mt-4 block text-[15px] font-extrabold">What was done?</label>
      <textarea
        id="done-work"
        value={work}
        onChange={(event) => setWork(event.target.value)}
        rows={4}
        className="mt-1 w-full rounded-xl border border-[#C3CBD5] p-3 text-[16px] leading-6 outline-none focus:border-[#12294A] focus:ring-2 focus:ring-[#12294A]/20"
        placeholder="Replaced the raw water impeller and checked the housing"
      />
      <p className="mt-1 text-[12px] text-[#7B8794]">You can dictate with the microphone key on your keyboard.</p>

      <label htmlFor="done-parts" className="mt-3 block text-[15px] font-extrabold">Parts used</label>
      <input
        id="done-parts"
        value={parts}
        onChange={(event) => setParts(event.target.value)}
        className="mt-1 min-h-[52px] w-full rounded-xl border border-[#C3CBD5] px-3 text-[16px] outline-none focus:border-[#12294A] focus:ring-2 focus:ring-[#12294A]/20"
        placeholder="Part name and number, or leave blank"
      />

      <button type="button" onClick={() => setShowOptional((current) => !current)} className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl px-1 text-[15px] font-extrabold text-[#33414F]">
        Engine hours, notes and photos
        <ChevronDown size={18} className={showOptional ? 'rotate-180 transition-transform' : 'transition-transform'} aria-hidden />
      </button>
      {showOptional ? (
        <div className="mt-1 space-y-3">
          <div>
            <label htmlFor="done-hours" className="block text-[14px] font-bold">Engine hours</label>
            <input
              id="done-hours"
              value={hours}
              onChange={(event) => setHours(event.target.value)}
              inputMode="numeric"
              className="mt-1 min-h-[52px] w-full rounded-xl border border-[#C3CBD5] px-3 text-[16px] outline-none focus:border-[#12294A] focus:ring-2 focus:ring-[#12294A]/20"
              placeholder="Hours on the meter now"
            />
          </div>
          <div>
            <label htmlFor="done-notes" className="block text-[14px] font-bold">Notes</label>
            <textarea
              id="done-notes"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              rows={2}
              className="mt-1 w-full rounded-xl border border-[#C3CBD5] p-3 text-[16px] outline-none focus:border-[#12294A] focus:ring-2 focus:ring-[#12294A]/20"
              placeholder="Anything to watch for next time"
            />
          </div>
        </div>
      ) : null}

      <button type="button" disabled={uploading || saving} onClick={() => fileInput.current?.click()} className="mt-3 flex min-h-[52px] w-full items-center justify-center gap-2 rounded-xl border-2 border-[#C3CBD5] bg-white text-[15px] font-extrabold disabled:opacity-60">
        <ImageIcon size={18} aria-hidden />{uploading ? 'Uploading photo...' : 'Add photos (optional)'}
      </button>
      {photos.length ? (
        <ul className="mt-2 grid grid-cols-3 gap-2">
          {photos.map((photo) => (
            <li key={photo.url} className="relative overflow-hidden rounded-lg border border-[#DDE3EA]">
              <img src={photo.url} alt={photo.fileName} className="h-20 w-full object-cover" />
              <button type="button" aria-label={`Remove ${photo.fileName}`} onClick={() => setPhotos((current) => current.filter((item) => item.url !== photo.url))} className="absolute right-0 top-0 flex h-8 w-8 items-center justify-center rounded-bl-lg bg-black/60 text-white">×</button>
            </li>
          ))}
        </ul>
      ) : null}

      {localError ? <p role="alert" className="mt-3 rounded-xl border-2 border-[#E8C9C4] bg-[#FDF3F1] px-3 py-2 text-[14px] font-bold" style={{ color: '#8A2B20' }}>{localError}</p> : null}

      <button
        type="button"
        disabled={saving || uploading}
        onClick={() => void submit()}
        className="mt-4 flex min-h-[64px] w-full items-center justify-center gap-2 rounded-2xl text-[18px] font-black text-white disabled:opacity-60"
        style={{ background: '#2E7D4F', border: '2px solid #21603B' }}
      >
        {saving ? 'Saving...' : uploading ? 'Waiting for photos...' : 'Save and Complete'}
      </button>
      <button type="button" disabled={saving} onClick={onCancel} className="mt-2 min-h-[48px] w-full rounded-xl text-[15px] font-bold text-[#52606D]">Cancel</button>
      <input ref={fileInput} type="file" accept="image/*" capture="environment" className="photofield" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void addPhoto(file); }} />
    </section>
  );
}

/**
 * One update to the existing work order, using the same fields the app already
 * completes with, so maintenance history and service intervals stay consistent.
 */
export type CompletionInput = {
  work: string;
  parts: string;
  hours: string;
  notes: string;
  photos: UploadedPhoto[];
  person: string;
  date: string;
};

export async function submitCompletionWrites(row: FixRow, input: CompletionInput) {
  // Same status, history and last-service fields the app already completes with, so
  // maintenance history and the service schedule keep their existing meaning.
  const details = serviceHistoryLine({
    date: input.date,
    workPerformed: input.work,
    person: input.person,
    hours: input.hours,
    notes: [input.notes, input.parts ? `Parts: ${input.parts}` : ''].filter(Boolean).join(' '),
  });
  const photoUrls = input.photos.map((photo) => photo.url);
  const changes = {
    '/attributes/@status': 'complete',
    '/attributes/@history': [row.history, details].filter(Boolean).join('\n'),
    '/attributes/@notes1': [row.notes, input.notes].filter(Boolean).join('\n'),
    '/attributes/@lsdte': input.date,
    '/attributes/@lswrk': input.work,
    '/attributes/@pcomp': '100',
    '/attributes/@lstup': input.work,
    '/attributes/@lstby': input.person,
    ...(input.hours ? { '/attributes/@lshrs': input.hours } : {}),
    ...(input.parts ? { '/attributes/@parts1': [row.parts, input.parts].filter(Boolean).join('\n') } : {}),
    ...(photoUrls.length ? { '/attributes/@docs01': [row.documents.startsWith('data:image') ? '' : row.documents, ...photoUrls].filter(Boolean).join('\n') } : {}),
  };
  try {
    await updateNode(MAINTENANCE_PROJECT_ID, row.id, maintenanceWrite(changes) as Record<string, string>);
  } catch {
    throw new Error('The work was not saved. Check the connection and try again. Nothing was marked complete.');
  }
  // The record is complete from here on. The shared gallery rows, the status
  // timeline entry and the linked calendar occurrence are supporting writes: each
  // is attempted once, and a failure never turns a saved completion into an error.
  // The crew is told plainly when one of them did not go through.
  let gallerySaved = true;
  if (input.photos.length) {
    gallerySaved = await linkPhotosToWorkOrder(row.id, row.boat, input.person, input.photos)
      .then(() => true)
      .catch(() => false);
  }
  const timelineSaved = await saveStatusUpdate({
    workOrderId: row.id,
    boat: row.boat,
    status: 'complete',
    percent: '100',
    done: input.work,
    remaining: '',
    parts: input.parts,
    updatedBy: input.person,
    photoUrls,
  }).then(() => true).catch(() => false);
  const calendarSaved = await completeLinkedOccurrence(row.id, input.date).then(() => true).catch(() => false);
  notifyMaintenanceDataChanged();

  if (!gallerySaved || !timelineSaved || !calendarSaved) {
    const missing = [gallerySaved ? '' : 'the photo gallery', timelineSaved ? '' : 'the status updates', calendarSaved ? '' : 'the schedule'].filter(Boolean).join(', ');
    throw new CompletionSavedError(`The work is saved and complete. ${missing.charAt(0).toUpperCase()}${missing.slice(1)} did not save - mark it off by hand from the Schedule screen.`);
  }
}

/** The work order saved, but a supporting write did not; the message says exactly that. */
export class CompletionSavedError extends Error {}


