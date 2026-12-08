import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, Check, Images, Search, Trash2 } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { loadSchedule, type ScheduleResult, type ScheduledItem } from '@/lib/maintenance/scheduledMaintenance';
import { completeScheduledService, hawaiiStamp, type CompletionResult } from '@/lib/maintenance/completeScheduled';
import { linkPhotosToWorkOrder } from '@/lib/workOrderPhotos';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';
import { notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { vesselLabel } from '@/components/maintenance/RecordWorkHub';
import { useCrewName } from '@/components/maintenance/useCrewName';

const GROUP_ORDER: Record<string, number> = { overdue: 0, 'due-soon': 1, upcoming: 2, recent: 3 };

/**
 * Takes the vessel name out of the words carried into the work description.
 *
 * The schedule's own saved wording can name the boat ("Calypso - change the oil"),
 * and the record already says which vessel it belongs to, so the name would only be
 * repeated in the history line the crew reads back.
 */
export function stripVesselPrefix(text: string, vessel: string): string {
  const label = vesselLabel(vessel);
  const head = text.trim();
  if (!label) return head;
  const pattern = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s*[-:–—]?\\s*`, 'i');
  const trimmed = head.replace(pattern, '').trim();
  return trimmed || head;
}

const GROUP_TONE: Record<string, { bg: string; text: string; border: string }> = {
  overdue: { bg: '#FDECEA', text: '#8A2B20', border: '#E8C9C4' },
  'due-soon': { bg: '#FDF2E3', text: '#8A5400', border: '#EFD6AE' },
  upcoming: { bg: '#EAF2FA', text: '#1A5C93', border: '#C6DAEE' },
  recent: { bg: '#EAF4EE', text: '#1B5E3A', border: '#B7DEC8' },
};

/**
 * Complete a Scheduled Service, from the Record Completed Work button.
 *
 * The list is the boat's own schedule, read by the same call "What's Due?" uses, and
 * the save goes through the existing scheduled-completion path, so history, the next
 * service requirement and the linked calendar occurrence behave exactly as they do
 * everywhere else. Nothing here writes a second record type.
 */
export function RecordScheduledService({ vessel, onBack, onRecorded }: {
  vessel: string;
  onBack: () => void;
  onRecorded: (notice: CompletionNotice) => void;
}) {
  const [result, setResult] = useState<ScheduleResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<ScheduledItem | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setResult(await loadSchedule(vessel));
    } catch {
      setError('The maintenance schedule could not be loaded. Check your connection, then try again.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [vessel]);

  const items = useMemo(() => {
    if (!result) return [];
    const needle = query.trim().toLowerCase();
    const list = needle
      ? result.items.filter((item) => [item.equipment, item.service, item.system, item.headline].join(' ').toLowerCase().includes(needle))
      : result.items;
    return [...list]
      .filter((item) => item.group !== 'recent')
      .sort((left, right) => (GROUP_ORDER[left.group] ?? 9) - (GROUP_ORDER[right.group] ?? 9) || left.urgency - right.urgency);
  }, [result, query]);

  const done = result ? result.items.filter((item) => item.group === 'recent').slice(0, 3) : [];

  return (
    <div className="fixed inset-0 z-[9990] flex flex-col overflow-hidden bg-[#F7F8FA] [color-scheme:light]">
      <header className="shrink-0" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={onBack} aria-label="Back" className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl px-3 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" /> Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">{vesselLabel(vessel)}</p>
            <h1 className="truncate text-[18px] font-extrabold leading-tight text-white">Scheduled Service</h1>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[430px] px-4 pb-8 pt-4 md:max-w-[640px]">
          <label htmlFor="scheduled-search" className="block text-[13px] font-bold" style={{ color: '#52606D' }}>Search the schedule</label>
          <div className="relative mt-1">
            <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#7B8794]" aria-hidden />
            <input
              id="scheduled-search"
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Type a name, like generator"
              autoComplete="off"
              className="min-h-12 w-full rounded-xl border-2 border-[#C9D2DC] bg-white pl-10 pr-3 text-[16px] text-[#17212B] outline-none focus:border-[#1F6FB2]"
            />
          </div>

          {loading ? (
            <div className="mt-4 space-y-3" aria-busy="true">
              {[0, 1, 2].map((key) => <div key={key} className="h-20 animate-pulse rounded-2xl border-2 border-[#E2E6EC] bg-white motion-reduce:animate-none" />)}
            </div>
          ) : error ? (
            <div role="alert" className="mt-4 rounded-2xl border-2 border-red-200 bg-red-50 px-4 py-5 text-center">
              <AlertTriangle className="mx-auto text-red-600" size={26} />
              <p className="mt-2 text-[15px] font-bold">{error}</p>
              <button type="button" onClick={() => void load()} className="mt-3 min-h-12 rounded-xl border-2 border-[#C9D2DC] bg-white px-5 text-[15px] font-extrabold">Try again</button>
            </div>
          ) : items.length === 0 ? (
            <div className="mt-4 rounded-2xl border-2 border-[#E2E6EC] bg-white px-4 py-6 text-center">
              <p className="text-[16px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>
                {query.trim() ? 'Nothing on the schedule matches that.' : 'Nothing is scheduled for this boat.'}
              </p>
              <p className="mt-1 text-[14px]" style={{ color: '#52606D' }}>If the work was not on the schedule, use Record Other Completed Work.</p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {items.map((item) => {
                const tone = GROUP_TONE[item.group] ?? GROUP_TONE.upcoming;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(item)}
                      className="flex min-h-[84px] w-full items-start gap-3 rounded-2xl border-2 border-[#E2E6EC] bg-white px-4 py-3 text-left transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25 motion-reduce:transform-none"
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[17px] font-extrabold leading-tight" style={{ color: '#17212B' }}>{stripVesselPrefix(item.equipment || item.service, vessel)}</span>
                        <span className="mt-0.5 block truncate text-[14px] font-semibold" style={{ color: '#52606D' }}>{item.service}</span>
                        <span className="mt-1 inline-flex rounded-full border px-2 py-0.5 text-[12px] font-extrabold" style={{ background: tone.bg, color: tone.text, borderColor: tone.border }}>
                          {item.stateLabel}
                        </span>
                      </span>
                      <span aria-hidden className="mt-1 shrink-0 text-[22px] leading-none text-[#1F6FB2]">&rsaquo;</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}

          {done.length > 0 ? (
            <p className="mt-4 text-[13px] font-semibold" style={{ color: '#7B8794' }}>
              Already finished recently: {done.map((item) => item.equipment || item.service).join(', ')}.
            </p>
          ) : null}
        </div>
      </main>

      {open ? (
        <ScheduledCompletionForm
          item={open}
          vessel={vessel}
          onClose={() => setOpen(null)}
          onRecorded={(notice) => { setOpen(null); onRecorded(notice); }}
        />
      ) : null}
    </div>
  );
}

export type CompletionNotice = {
  title: string;
  vessel: string;
  equipment: string;
  work: string;
  person: string;
  date: string;
  next: string;
  warnings: string[];
};

/** The completion form. Only what the crew member actually knows is asked for. */
function ScheduledCompletionForm({ item, vessel, onClose, onRecorded }: {
  item: ScheduledItem;
  vessel: string;
  onClose: () => void;
  onRecorded: (notice: CompletionNotice) => void;
}) {
  const stamp = useMemo(() => hawaiiStamp(), []);
  const crew = useCrewName();
  // Who did it: the person signed in on this device, else whoever the schedule already
  // names for this service. When neither exists the field starts empty and must be filled
  // in, so no generic name is ever recorded as if it were a real crew member.
  const [person, setPerson] = useState(crew || item.person || '');
  useEffect(() => {
    if (crew) setPerson((current) => (current.trim() ? current : crew));
  }, [crew]);
  // The work words start from what this service did last time, without repeating the
  // vessel name. The crew can rewrite them; nothing here changes the schedule.
  const [work, setWork] = useState(stripVesselPrefix(item.lastServiceWork || item.service, vessel));
  const [hours, setHours] = useState(item.hours?.current != null ? String(item.hours.current) : '');
  const [parts, setParts] = useState('');
  const [notes, setNotes] = useState('');
  const [date, setDate] = useState(stamp.date);
  const { photos, setPhotos, capture, stage, commit } = useMaintenancePhotoDrafts(vessel, person, 'after');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);

  const take = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    if (files.length) void addPhotos(files);
  };

  const addPhotos = async (files: File[]) => {
    setUploadError('');
    setUploading(true);
    for (const file of files) {
      try {
        const stored = await capture(file);
        setPhotos((current) => [...current, stored]);
      } catch (cause) {
        setUploadError(cause instanceof Error ? cause.message : 'That photo did not upload. Try again, or save without it.');
      }
    }
    setUploading(false);
  };

  const save = async () => {
    if (!work.trim()) { setError('Write down what was done.'); return; }
    if (!person.trim()) { setError('Add who did the work.'); return; }
    if (!item.rowId) {
      setError('This schedule entry has no maintenance record to complete. Use Record Other Completed Work instead.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      await stage(item.rowId);
      const result: CompletionResult = await completeScheduledService(item.rowId, {
        workPerformed: work,
        hours,
        parts,
        notes,
        person,
        date,
        photos: photos.map((photo) => photo.url).join('\n'),
      });
      const warnings = [...result.warnings];
      try { await commit(item.rowId); } catch { warnings.push('Work saved. Photo recovery storage failed; keep this screen open and contact maintenance management.'); }
      if (!result.alreadyComplete && photos.length > 0) {
        try {
          await linkPhotosToWorkOrder(item.rowId, vessel, person, photos);
        } catch {
          warnings.push('The photos saved on the record but did not reach the photo list.');
        }
      }
      if (result.calendar.attempted && !result.calendar.updated) {
        warnings.push('The calendar event still shows as open. Close it from the Schedule screen.');
      }
      notifyMaintenanceDataChanged();
      onRecorded({
        title: result.alreadyComplete ? 'This service was already saved' : 'WORK RECORDED SUCCESSFULLY',
        vessel,
        equipment: stripVesselPrefix(item.equipment || item.service, vessel),
        work: work.trim(),
        person,
        date,
        next: item.intervalText ? `Next ${item.intervalText}` : 'No recurring interval on this service.',
        warnings,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The completion was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const input = 'mt-1 min-h-12 w-full rounded-xl border-2 border-[#C9D2DC] bg-white px-3 text-[16px] text-[#17212B] outline-none focus:border-[#1F6FB2]';

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col overflow-hidden bg-white [color-scheme:light]">
      <header className="shrink-0" style={{ background: '#1F6FB2', paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={onClose} aria-label="Back to the schedule list" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/75">{vesselLabel(vessel)}</p>
            <h2 className="truncate text-[18px] font-extrabold text-white">Complete the Service</h2>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[430px] px-4 pb-40 pt-4 md:max-w-[640px]">
          <section className="rounded-2xl border-2 border-[#E2E6EC] bg-[#F7F8FA] p-3">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.1em]" style={{ color: '#52606D' }}>Filled in for you</p>
            <p className="mt-1 text-[16px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{stripVesselPrefix(item.equipment || item.service, vessel)}</p>
            <p className="text-[14px] font-semibold" style={{ color: '#52606D' }}>{item.service} · {item.intervalText}</p>
            <p className="mt-1 text-[13px]" style={{ color: '#7B8794' }}>
              {vesselLabel(vessel)}{item.person ? ` · ${item.person}` : ''} · {stamp.stamp.split(' ').slice(1).join(' ')} HST
            </p>
          </section>

          <label htmlFor="sched-work" className="mt-4 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>What was done?</label>
          <textarea
            id="sched-work"
            value={work}
            onChange={(event) => setWork(event.target.value)}
            rows={3}
            className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-3 py-3 text-[16px] leading-6 text-[#17212B] outline-none focus:border-[#1F6FB2]"
          />
          <p className="mt-1 text-[12px]" style={{ color: '#7B8794' }}>Tap the microphone on your keyboard to dictate.</p>

          <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
              {item.hours ? 'Engine hours at this service' : 'Engine hours (if used)'}
              <input value={hours} onChange={(event) => setHours(event.target.value)} inputMode="decimal" autoComplete="off" placeholder={item.hours ? 'Leave as is' : 'Not used'} className={input} />
            </label>
            <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
              Date done
              <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={input} />
            </label>
          </div>

          <label className="mt-3 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
            Done by
            <input value={person} onChange={(event) => setPerson(event.target.value)} autoComplete="name" placeholder="Your name" className={input} />
          </label>

          <label className="mt-3 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
            Parts used <span className="font-semibold text-[#7B8794]">(optional)</span>
            <input value={parts} onChange={(event) => setParts(event.target.value)} autoComplete="off" placeholder="Part name and number" className={input} />
          </label>

          <label className="mt-3 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
            Notes <span className="font-semibold text-[#7B8794]">(optional)</span>
            <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Anything to watch for next time" className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-3 py-2 text-[16px] outline-none focus:border-[#1F6FB2]" />
          </label>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <button type="button" onClick={() => cameraInput.current?.click()} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#1F6FB2] text-[15px] font-extrabold text-white active:scale-[0.99]">
              <Camera size={20} /> Take a Photo
            </button>
            <button type="button" onClick={() => libraryInput.current?.click()} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl border-2 border-[#C9D2DC] bg-white text-[15px] font-extrabold text-[#17212B] active:scale-[0.99]">
              <Images size={20} /> Choose a Photo
            </button>
          </div>
          <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="photofield" onChange={take} />
          <input ref={libraryInput} type="file" accept="image/*" multiple className="photofield" onChange={take} />

          {photos.length > 0 ? (
            <ul className="mt-3 grid grid-cols-3 gap-2">
              {photos.map((photo) => (
                <li key={photo.url} className="relative overflow-hidden rounded-xl border-2 border-[#E2E6EC]">
                  <img src={photo.url} alt={photo.fileName} className="h-20 w-full object-cover" />
                  <button type="button" onClick={() => setPhotos((current) => current.filter((item) => item.url !== photo.url))} aria-label={`Remove ${photo.fileName}`} className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white">
                    <Trash2 size={14} />
                  </button>
                </li>
              ))}
            </ul>
          ) : null}

          {uploading ? <p role="status" className="mt-3 text-[14px] font-semibold" style={{ color: '#52606D' }}>Uploading the photo...</p> : null}
          {uploadError ? <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[14px] font-semibold text-red-700">{uploadError}</p> : null}
          {error ? <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-700">{error}</p> : null}
        </div>
      </main>

      <div className="shrink-0 border-t border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[430px] md:max-w-[640px]">
          <button
            type="button"
            onClick={() => void save()}
            disabled={saving || uploading || !work.trim()}
            className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[18px] font-extrabold tracking-wide text-white active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30"
            style={{ border: '2px solid #21603B' }}
          >
            <Check size={22} aria-hidden />
            {saving ? 'Saving...' : uploading ? 'WAITING FOR PHOTOS...' : 'SAVE COMPLETED WORK'}
          </button>
        </div>
      </div>
    </div>
  );
}
