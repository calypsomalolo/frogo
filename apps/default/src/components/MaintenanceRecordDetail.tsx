import { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowLeft, Camera, CheckCircle2, PackagePlus, Pencil, Plus, RefreshCw } from 'lucide-react';
import { getNodes, updateNode, type GenesisNode } from '@/lib/genesis-data';
import { isVisibleMaintenanceRecord, maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { WorkOrderPhotoGallery } from '@/components/WorkOrderPhotoGallery';
import { WorkOrderStatusTimeline } from '@/components/WorkOrderStatusTimeline';
import { WorkOrderStatusUpdateSheet } from '@/components/WorkOrderStatusUpdateSheet';
import { compressPhoto, retainMaintenancePhotos, synchronizeMaintenancePhotos } from '@/lib/workOrderPhotos';
import { isCompleteStatus, statusLabel, summarize, updateStamp, type StatusUpdate } from '@/lib/workOrderStatusUpdates';
import { calendarItemForEvent, completeLinkedOccurrence, findEventByWorkOrderId, type CalendarEventRow, type CalendarItem } from '@/lib/maintenanceCalendar';
import { hawaiiToday } from '@/lib/maintenanceBriefingRules';
import { MaintenanceCalendar } from '@/components/MaintenanceCalendar';
import { CalendarDays } from 'lucide-react';
import { ServiceHistoryPanel } from '@/components/ServiceHistoryPanel';
import { ServiceEventDialog, serviceDraftFromEvent, type ServiceDraft } from '@/components/ServiceEventDialog';
import { serviceHistoryLine } from '@/lib/serviceHistory';

const PROJECT_ID = '474wkz2BmbpiHfbW';
export type MaintenanceRow = { id: string; boat: string; title: string; system: string; item: string; side?: string; approved?: string; status: string; priority: string; due: string; person: string; notes: string; parts: string; hours: string; interval: string; history: string; documents: string; lastServiced?: string; lastServiceHours?: string; lastServiceWork?: string; nextService?: string; percent?: string; latestUpdate?: string; latestBy?: string; latestAt?: string; equipmentId?: string; sourceRow?: string; sourceFile?: string };
import { readField } from '@/lib/maintenanceSelects';

const day = (value: string) => value.slice(0, 10);
const date = (value: string) => value ? new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${day(value)}T12:00:00`)) : 'Not recorded';
const statusClass = (value: string) => { const label = statusLabel(value); if (label === 'Completed') return 'border-emerald-300 bg-emerald-50 text-emerald-900'; if (label === 'In Progress') return 'border-sky-300 bg-sky-50 text-sky-900'; if (label === 'Waiting for Parts') return 'border-orange-300 bg-orange-50 text-orange-900'; if (label === 'On Hold') return 'border-red-300 bg-red-50 text-red-900'; if (label === 'Ready for Review') return 'border-cyan-300 bg-cyan-50 text-cyan-900'; return 'border-amber-300 bg-amber-50 text-amber-900'; };
const priorityClass = (value: string) => value.toLowerCase() === 'critical' ? 'border-red-300 bg-red-50 text-red-900' : value.toLowerCase() === 'high' ? 'border-orange-300 bg-orange-50 text-orange-900' : 'border-gray-300 bg-gray-100 text-gray-700';
// Selects are stored as objects; reading their option id keeps a opened record's vessel
// and status comparable with every other screen's.
const field = (node: GenesisNode, key: string) => readField(node, key);
/** Re-reads one work order from the shared store so another crew member's update shows on open. */
const toFreshRow = (node: GenesisNode): MaintenanceRow => ({ id: node.id, boat: field(node, '@boat1'), title: String(node.fieldValues['/text'] ?? ''), system: field(node, '@equip'), item: field(node, '@item'), side: field(node, '@side1'), approved: field(node, '@approved'), status: field(node, '@status'), priority: field(node, '@prior'), due: field(node, '@due01'), person: field(node, '@assigned'), notes: field(node, '@notes1'), parts: field(node, '@parts1'), hours: field(node, '@hours'), interval: field(node, '@interval'), history: field(node, '@history'), documents: field(node, '@docs01'), lastServiced: field(node, '@lsdte'), lastServiceHours: field(node, '@lshrs'), lastServiceWork: field(node, '@lswrk'), nextService: field(node, '@nxtsv'), percent: field(node, '@pcomp'), latestUpdate: field(node, '@lstup'), latestBy: field(node, '@lstby'), latestAt: field(node, '@lstat'), equipmentId: field(node, '@eqid1'), sourceRow: field(node, '@srcrw'), sourceFile: field(node, '@srcfl') });

export function MaintenanceRecordDetail({ row: openedRow, onBack, onSaved, openStatusUpdate = false }: { row: MaintenanceRow; onBack: () => void; onSaved: () => void; openStatusUpdate?: boolean }) {
  const [row, setRow] = useState<MaintenanceRow>(openedRow);
  const [allRows, setAllRows] = useState<MaintenanceRow[]>([openedRow]);
  const [statusOpen, setStatusOpen] = useState(openStatusUpdate);
  const [completionOpen, setCompletionOpen] = useState(false);
  const [completionDraft, setCompletionDraft] = useState<ServiceDraft>(() => serviceDraftFromEvent(null, { workPerformed: openedRow.item || openedRow.title, person: openedRow.person }));
  const [timelineVersion, setTimelineVersion] = useState(0);
  const [refreshing, setRefreshing] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [update, setUpdate] = useState('');
  const [draft, setDraft] = useState({ item: row.item || row.title, system: row.system, status: row.status, priority: row.priority, person: row.person, due: day(row.due), hours: row.hours, interval: row.interval, parts: row.parts, notes: row.notes });
  const photoInput = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const [photoVersion, setPhotoVersion] = useState(0);
  const [completing, setCompleting] = useState(false);
  const [linkedEvent, setLinkedEvent] = useState<CalendarEventRow | null>(null);
  const [linkedItem, setLinkedItem] = useState<CalendarItem | undefined>(undefined);
  const [viewingEvent, setViewingEvent] = useState(false);
  const completed = isCompleteStatus(row.status) || completing;

  // A work order created together with a calendar event can open that event.
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const event = await findEventByWorkOrderId(openedRow.id);
        if (!cancelled) setLinkedEvent(event);
      } catch {
        /* the work order still opens without its linked event */
      }
    })();
    return () => { cancelled = true; };
  }, [openedRow.id]);

  /** Completing this work order closes only the occurrence it is linked to, never future ones. */
  const closeLinkedOccurrence = async () => {
    if (!linkedEvent) return;
    try {
      await completeLinkedOccurrence(row.id, hawaiiToday());
    } catch {
      /* the work order is complete; the calendar occurrence can be closed by hand */
    }
  };

  const openLinkedEvent = async () => {
    if (!linkedEvent) return;
    try {
      setLinkedItem(await calendarItemForEvent(linkedEvent.id, hawaiiToday()));
    } catch {
      setLinkedItem(undefined);
    }
    setViewingEvent(true);
  };
  const save = async (changes: Record<string, string>) => { setSaving(true); setError(''); try { await updateNode(PROJECT_ID, row.id, maintenanceWrite(changes) as Record<string, string>); notifyMaintenanceDataChanged(); onSaved(); setEditing(false); setUpdate(''); } catch { setError('The maintenance record was not updated. Check the connection and try again.'); } finally { setSaving(false); } };

  // Any crew member may have posted an update since this row was listed, so the
  // record is re-read from the shared store the moment it is opened.
  const reload = useCallback(async () => {
    setRefreshing(true);
    try {
      const nodes = await getNodes(PROJECT_ID);
      const freshRows = nodes.map(toFreshRow);
      setAllRows(freshRows.filter(isVisibleMaintenanceRecord));
      const found = freshRows.find((candidate) => candidate.id === openedRow.id);
      if (found) setRow(found);
    } catch {
      /* the row opened from the list stays on screen */
    } finally {
      setRefreshing(false);
    }
  }, [openedRow.id]);
  useEffect(() => { void reload(); }, [reload]);
  // Returning to the tab or device is the moment another crew member's update should appear.
  useEffect(() => {
    const onReturn = () => {
      if (document.visibilityState === 'hidden') return;
      void reload();
      setTimelineVersion((current) => current + 1);
    };
    window.addEventListener('focus', onReturn);
    document.addEventListener('visibilitychange', onReturn);
    return () => {
      window.removeEventListener('focus', onReturn);
      document.removeEventListener('visibilitychange', onReturn);
    };
  }, [reload]);

  /** The exact completion write the Mark Complete workflow uses, so Recently Completed keeps working. */
  const completionWrite = (source: MaintenanceRow, draft: ServiceDraft): Record<string, string> => {
    const details = serviceHistoryLine({ date: draft.date, workPerformed: draft.workPerformed, person: draft.person, hours: draft.hours, notes: draft.notes });
    return { '/attributes/@status': 'complete', '/attributes/@history': [source.history, details].filter(Boolean).join('\n'), '/attributes/@notes1': [source.notes, draft.notes].filter(Boolean).join('\n'), '/attributes/@lsdte': draft.date, '/attributes/@lshrs': draft.hours, '/attributes/@lswrk': draft.workPerformed, ...(draft.attachments ? { '/attributes/@docs01': [source.documents, draft.attachments].filter(Boolean).join('\n') } : {}) };
  };
  const markComplete = () => {
    if (completed || saving) return;
    setCompletionDraft(serviceDraftFromEvent(null, { workPerformed: row.item || row.title, hours: row.hours, person: row.person || '' }));
    setCompletionOpen(true);
  };
  const confirmCompletion = async (draft: ServiceDraft) => {
    setCompleting(true);
    setSaving(true);
    setError('');
    try {
      await updateNode(PROJECT_ID, row.id, maintenanceWrite(completionWrite(row, draft)) as Record<string, string>);
      await closeLinkedOccurrence();
      notifyMaintenanceDataChanged();
      onSaved();
    } catch {
      setCompleting(false);
      throw new Error('The maintenance record was not marked complete. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };
  const addPastService = async (draft: ServiceDraft) => {
    const changes: Record<string, string> = { '/attributes/@history': [row.history, serviceHistoryLine(draft)].filter(Boolean).join('\n'), '/attributes/@lsdte': draft.date, '/attributes/@lswrk': draft.workPerformed, ...(draft.hours ? { '/attributes/@lshrs': draft.hours } : {}), ...(draft.attachments ? { '/attributes/@docs01': [row.documents, draft.attachments].filter(Boolean).join('\n') } : {}) };
    await save(changes);
    await reload();
  };

  const nowStamp = () => { const now = new Date(); return `${now.toISOString().slice(0, 10)} ${now.toTimeString().slice(0, 5)}`; };

  /**
   * Mirrors the newest shared update onto the work order record without touching
   * earlier updates, and routes a Completed selection through Mark Complete.
   */
  const applyStatusUpdate = async (posted: StatusUpdate, photoWarning?: string) => {
    const stamp = nowStamp();
    const person = posted.updatedBy || row.person || 'Crew not recorded';
    const line = [`${stamp}: ${statusLabel(posted.status)} by ${person}`, posted.percent == null ? '' : `${posted.percent}% complete`, posted.done && `Completed: ${posted.done}`, posted.remaining && `Remaining: ${posted.remaining}`, posted.parts && `Parts: ${posted.parts}`, posted.photos.length ? `${posted.photos.length} photo${posted.photos.length === 1 ? '' : 's'} attached` : ''].filter(Boolean).join(' | ');
    const finishing = isCompleteStatus(posted.status);
    const changes: Record<string, string | number> = {
      '/attributes/@status': finishing ? row.status : posted.status,
      '/attributes/@history': [row.history, line].filter(Boolean).join('\n'),
      '/attributes/@lstup': summarize(posted),
      '/attributes/@lstby': person,
      '/attributes/@lstat': posted.updatedAt,
    };
    if (posted.percent != null) changes['/attributes/@pcomp'] = String(posted.percent);
    if (posted.photos.length) changes['/attributes/@docs01'] = [row.documents.startsWith('data:image') ? '' : row.documents, ...posted.photos].filter(Boolean).join('\n');
    setSaving(true);
    setError('');
    try {
      await updateNode(PROJECT_ID, row.id, maintenanceWrite(Object.fromEntries(Object.entries(changes).map(([key, value]) => [key, String(value)]))) as Record<string, string>);
      notifyMaintenanceDataChanged();
      setStatusOpen(false);
      setTimelineVersion((current) => current + 1);
      setPhotoVersion((current) => current + 1);
      // The update is saved either way; a photo that could not join the gallery says so.
      if (photoWarning) setError(photoWarning.trim());
      if (finishing) {
        setCompletionDraft(serviceDraftFromEvent(null, { workPerformed: posted.done || '', hours: row.hours, person, notes: posted.parts, attachments: posted.photos.join('\n') }));
        setCompletionOpen(true);
        return;
      }
      await reload();
    } catch {
      setError('The status update was saved to the timeline but the work order record was not refreshed. Reopen the work order to retry.');
      setStatusOpen(false);
      setTimelineVersion((current) => current + 1);
    } finally {
      setSaving(false);
    }
  };
  const addUpdate = () => { if (!update.trim()) return; const stamp = new Date().toISOString().slice(0, 10); void save({ '/attributes/@notes1': [row.notes, update.trim()].filter(Boolean).join('\n'), '/attributes/@history': [row.history, `${stamp}: ${update.trim()}`].filter(Boolean).join('\n') }); };
  /** Uploads to Frogo's shared storage so the photo survives on any device. */
  const addPhoto = async (file?: File) => {
    if (!file) return;
    setUploading(true);
    setError('');
    try {
      const prepared = await compressPhoto(file);
      await retainMaintenancePhotos(row.id, row.id, row.boat, row.person, [{ file: prepared }]);
      await synchronizeMaintenancePhotos();
      setPhotoVersion((current) => current + 1);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The photo was not uploaded. Check the connection and try again.');
    } finally {
      setUploading(false);
    }
  };
  const openParts = () => { setEditing(true); };
  const changes = { '/attributes/@item': draft.item, '/attributes/@equip': draft.system, '/attributes/@status': draft.status, '/attributes/@prior': draft.priority, '/attributes/@assigned': draft.person, '/attributes/@due01': draft.due, '/attributes/@hours': draft.hours, '/attributes/@interval': draft.interval, '/attributes/@parts1': draft.parts, '/attributes/@notes1': draft.notes };
  if (viewingEvent) return <MaintenanceCalendar initialView="agenda" initialItem={linkedItem} onBack={() => { setViewingEvent(false); setLinkedItem(undefined); }} />;
  return <div className="fleet-paper fixed inset-0 z-[9992] overflow-hidden bg-[#F7F8FA] text-gray-900"><div className="mx-auto flex h-[100vh] max-w-[1450px] flex-col supports-[height:100dvh]:h-[100dvh]"><header className="border-b border-gray-200 bg-[#ffffff] px-4 pb-4 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}><div className="flex min-h-12 items-center gap-3"><button onClick={onBack} aria-label="Back to maintenance list" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-3 text-sm font-black text-gray-900 active:bg-gray-100"><ArrowLeft size={20} aria-hidden="true" /><span>Back</span></button><div className="min-w-0 flex-1"><p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">{row.boat}</p><h1 className="truncate text-xl font-black text-black">{row.item || row.title}</h1></div></div></header><main className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 pb-10">{editing ? <Edit draft={draft} setDraft={setDraft} saving={saving} cancel={() => setEditing(false)} save={() => void save(changes)} /> : <><section className="rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><div className="flex flex-wrap items-center gap-2"><span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${statusClass(row.status)}`}>{statusLabel(row.status)}</span><span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${priorityClass(row.priority)}`}>{row.priority || 'Medium'}</span>{row.percent && <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-900">{row.percent}% complete</span>}{refreshing && <span className="flex items-center gap-1 text-[11px] font-bold uppercase tracking-wide text-gray-500"><RefreshCw size={12} className="animate-spin" />Syncing</span>}</div>{row.latestUpdate && <p className="mt-3 rounded-xl border border-gray-200 bg-[#F7F8FA] p-3 text-sm leading-6 text-gray-900"><span className="font-bold">Latest update: </span>{row.latestUpdate}<span className="mt-1 block text-[11px] font-bold uppercase tracking-wide text-gray-500">{row.latestBy || 'Crew not recorded'}{row.latestAt ? ` · ${updateStamp(row.latestAt)}` : ''}</span></p>}<div className="mt-5 grid gap-4 sm:grid-cols-2"><Value label="Boat" value={row.boat} /><Value label="System" value={row.system} /><Value label="Equipment" value={row.item} /><Value label="Description" value={row.title} /><Value label="Assigned person" value={row.person || 'Unassigned'} /><Value label="Date" value={row.history.match(/\d{4}-\d{2}-\d{2}/)?.[0] ? date(row.history.match(/\d{4}-\d{2}-\d{2}/)?.[0] ?? '') : 'Not recorded'} /><Value label="Due date" value={date(row.due)} /><Value label="Current hours" value={row.hours ? `${row.hours} hrs` : 'Not applicable'} /><Value label="Last service" value={row.lastServiced ? `${date(row.lastServiced)}${row.lastServiceHours ? ` · ${row.lastServiceHours} hrs` : ''}${row.lastServiceWork ? ` · ${row.lastServiceWork}` : ''}` : 'No service recorded'} />{row.nextService && <Value label="Next service" value={row.nextService} />}<Value label="Service interval" value={row.interval || 'Not recorded'} /><Value label="Parts used" value={row.parts || 'None recorded'} /><Value label="Part numbers" value={row.parts || 'None recorded'} /></div><Value label="Notes" value={row.notes || 'No notes recorded.'} /><Value label="Maintenance history" value={row.history || 'No history recorded.'} /><WorkOrderPhotoGallery workOrderId={row.id} documents={row.documents} reloadKey={photoVersion} /></section><ServiceHistoryPanel row={row} rows={allRows} onAddPastService={addPastService} /><WorkOrderStatusTimeline workOrderId={row.id} reloadKey={timelineVersion} />{linkedEvent && <section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">Linked calendar event</p><p className="mt-1 text-sm font-black text-black">{linkedEvent.title || 'Maintenance calendar event'}</p><p className="mt-1 text-sm text-gray-600">{date(linkedEvent.date)}{linkedEvent.recurrence !== 'none' ? ' · repeating series' : ''}</p><button type="button" onClick={() => void openLinkedEvent()} className="mt-3 flex min-h-14 w-full items-center justify-center gap-2 rounded-xl border border-gray-900 bg-white text-sm font-black text-black"><CalendarDays size={17} />VIEW CALENDAR EVENT</button></section>}<section className="mt-4"><button type="button" disabled={saving} onClick={() => setStatusOpen(true)} className="flex min-h-16 w-full items-center justify-center gap-2 rounded-xl bg-gray-900 text-base font-black text-white disabled:opacity-70"><RefreshCw size={19} />UPDATE STATUS</button></section><section className="mt-3 grid grid-cols-2 gap-3"><Action icon={<Pencil size={18} />} label="EDIT" onClick={() => setEditing(true)} /><Action icon={<Plus size={18} />} label="ADD UPDATE" onClick={addUpdate} /><Action icon={<Camera size={18} />} label={uploading ? 'UPLOADING...' : 'ADD PHOTO'} onClick={() => { if (!uploading) photoInput.current?.click(); }} /><Action icon={<PackagePlus size={18} />} label="ADD PARTS" onClick={openParts} /><button disabled={saving || completed} onClick={() => void markComplete()} className="col-span-2 flex min-h-14 items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-black text-white disabled:opacity-70"><CheckCircle2 size={19} />{completed ? 'COMPLETED' : 'MARK COMPLETE'}</button></section><section className="mt-4 rounded-xl border border-gray-200 bg-white p-4 shadow-sm"><label className="block text-xs font-bold uppercase tracking-wide text-gray-500">Add update<textarea value={update} onChange={(event) => setUpdate(event.target.value)} className="mt-2 min-h-24 w-full rounded-xl border border-gray-300 bg-white p-3 text-sm text-gray-900" placeholder="Record a progress update or service note" /></label></section>{error && <p className="mt-4 rounded-xl bg-red-50 p-3 text-sm text-red-900">{error}</p>}<input ref={photoInput} type="file" accept="image/*" className="photofield" onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ''; void addPhoto(file); }} /></>}</main></div>{statusOpen && <WorkOrderStatusUpdateSheet workOrderId={row.id} boat={row.boat} currentStatus={row.status} currentPercent={row.percent ?? ''} onClose={() => setStatusOpen(false)} onSaved={applyStatusUpdate} />}{completionOpen && <ServiceEventDialog title="Confirm Completed Service" description="Use the actual service date and record what was completed. This updates Last Serviced for this item." initial={completionDraft} submitLabel="Mark Complete" onClose={() => setCompletionOpen(false)} onSave={async (draft) => { await confirmCompletion(draft); setCompletionOpen(false); }} />}</div>;
}
function Value({ label, value }: { label: string; value: string }) { return <div className="mt-4 min-w-0"><p className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</p><p className="mt-1 whitespace-pre-wrap text-sm leading-6 text-gray-900">{value}</p></div>; }
function Action({ icon, label, onClick }: { icon: React.ReactNode; label: string; onClick: () => void }) { return <button onClick={onClick} className="flex min-h-14 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900">{icon}{label}</button>; }
function Edit({ draft, setDraft, saving, cancel, save }: { draft: { item: string; system: string; status: string; priority: string; person: string; due: string; hours: string; interval: string; parts: string; notes: string }; setDraft: React.Dispatch<React.SetStateAction<{ item: string; system: string; status: string; priority: string; person: string; due: string; hours: string; interval: string; parts: string; notes: string }>>; saving: boolean; cancel: () => void; save: () => void }) { const input = 'mt-1 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900'; const change = (key: keyof typeof draft, value: string) => setDraft((current) => ({ ...current, [key]: value })); return <div className="space-y-4"><Field label="Maintenance item"><input className={input} value={draft.item} onChange={(event) => change('item', event.target.value)} /></Field><Field label="System / equipment"><input className={input} value={draft.system} onChange={(event) => change('system', event.target.value)} /></Field><div className="grid grid-cols-2 gap-3"><Field label="Status"><input className={input} value={draft.status} onChange={(event) => change('status', event.target.value)} /></Field><Field label="Priority"><input className={input} value={draft.priority} onChange={(event) => change('priority', event.target.value)} /></Field></div><Field label="Assigned person"><input className={input} value={draft.person} onChange={(event) => change('person', event.target.value)} /></Field><div className="grid grid-cols-2 gap-3"><Field label="Due date"><input type="date" className={input} value={draft.due} onChange={(event) => change('due', event.target.value)} /></Field><Field label="Current hours"><input className={input} value={draft.hours} onChange={(event) => change('hours', event.target.value)} /></Field></div><Field label="Next service date / hours"><input className={input} value={draft.interval} onChange={(event) => change('interval', event.target.value)} /></Field><Field label="Parts used / part numbers"><textarea className={`${input} min-h-20 py-3`} value={draft.parts} onChange={(event) => change('parts', event.target.value)} /></Field><Field label="Notes"><textarea className={`${input} min-h-28 py-3`} value={draft.notes} onChange={(event) => change('notes', event.target.value)} /></Field><div className="grid grid-cols-2 gap-3"><button onClick={cancel} className="min-h-14 rounded-xl border border-gray-300 bg-white text-sm font-black text-gray-900">CANCEL</button><button disabled={saving} onClick={save} className="min-h-14 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] disabled:opacity-70">{saving ? 'SAVING...' : 'SAVE'}</button></div></div>; }
function Field({ label, children }: { label: string; children: React.ReactNode }) { return <label className="block text-xs font-bold uppercase tracking-wide text-gray-500">{label}{children}</label>; }
