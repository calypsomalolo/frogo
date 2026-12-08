import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, Camera, Check, ChevronDown, Images, Trash2 } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { getNodes } from '@/lib/genesis-data';
import { notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';
import { isCompleteStatus } from '@/lib/workOrderStatusUpdates';
import { hawaiiToday } from '@/lib/maintenanceBriefingRules';
import {
  CompletionSavedError,
  submitCompletionWrites,
  type CompletionInput,
} from '@/components/maintenance/FixDetail';
import { priorityLabel, urgencyTone, TONE_STYLES } from '@/lib/workOrderTriage';
import { MAINTENANCE_PROJECT_ID, toFixRow, type FixRow } from '@/components/maintenance/FixList';
import { vesselLabel } from '@/components/maintenance/RecordWorkHub';
import { useCrewName } from '@/components/maintenance/useCrewName';
import type { CompletionNotice } from '@/components/maintenance/RecordScheduledService';

const prettyDate = (value: string) => {
  const raw = value.slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(`${raw}T12:00:00`));
};

/**
 * Complete an Existing Repair, from the Record Completed Work button.
 *
 * The list is the boat's own open work orders, and the save reuses the Phase 2
 * completion path: the SAME row is updated, so no second work order is created and
 * no recurring interval on that row is touched. Supporting writes (photo list,
 * status updates, calendar) never undo a saved completion.
 */
export function RecordExistingRepair({ vessel, onBack, onRecorded }: {
  vessel: string;
  onBack: () => void;
  onRecorded: (notice: CompletionNotice) => void;
}) {
  const [rows, setRows] = useState<FixRow[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [open, setOpen] = useState<FixRow | null>(null);

  const load = async () => {
    setLoading(true);
    setError('');
    try {
      setRows((await getNodes(MAINTENANCE_PROJECT_ID)).map(toFixRow));
    } catch {
      setError('The work orders could not be loaded. Check your connection, then try again.');
    } finally {
      setLoading(false);
    }
  };
  useEffect(() => { void load(); }, [vessel]);

  const open_ = useMemo(() => {
    if (!rows) return [];
    return rows
      .filter((row) => row.boat.trim().toLowerCase() === vessel.trim().toLowerCase())
      .filter((row) => !isCompleteStatus(row.status))
      .filter((row) => !row.title.toLowerCase().startsWith('archived duplicate import summary'))
      .sort((left, right) => {
        const rank = (value: string) => (value.toLowerCase() === 'critical' ? 0 : value.toLowerCase() === 'high' ? 1 : 2);
        return rank(left.priority) - rank(right.priority) || left.item.localeCompare(right.item);
      });
  }, [rows, vessel]);

  return (
    <div className="fixed inset-0 z-[9990] flex flex-col overflow-hidden bg-[#F7F8FA] [color-scheme:light]">
      <header className="shrink-0" style={{ background: MAINTENANCE_NAVY, paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={onBack} aria-label="Back" className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl px-3 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" /> Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/70">{vesselLabel(vessel)}</p>
            <h1 className="truncate text-[18px] font-extrabold leading-tight text-white">Existing Repair</h1>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[430px] px-4 pb-8 pt-4 md:max-w-[640px]">
          <h2 className="text-[20px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>Which repair did you finish?</h2>
          <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>Tap the one that is done.</p>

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
          ) : open_.length === 0 ? (
            <div className="mt-4 rounded-2xl border-2 border-[#B7DEC8] bg-[#EAF4EE] px-4 py-6 text-center">
              <Check className="mx-auto text-[#1B5E3A]" size={28} />
              <p className="mt-2 text-[16px] font-extrabold" style={{ color: '#1B5E3A' }}>Nothing is open on {vesselLabel(vessel)}.</p>
              <p className="mt-1 text-[14px] font-semibold" style={{ color: '#1B5E3A' }}>If you finished work that was not reported, use Record Other Completed Work.</p>
            </div>
          ) : (
            <ul className="mt-4 space-y-3">
              {open_.map((row) => {
                const tone = TONE_STYLES[urgencyTone(row.priority, row.status)];
                return (
                  <li key={row.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(row)}
                      className="flex min-h-[88px] w-full items-start gap-3 rounded-2xl bg-white px-4 py-3 text-left transition-transform duration-150 active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#12294A]/25 motion-reduce:transform-none"
                      style={{ border: `2px solid ${tone.border}` }}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[17px] font-extrabold leading-tight" style={{ color: '#17212B' }}>{row.item || row.title}</span>
                        <span className="mt-0.5 block truncate text-[14px] font-semibold" style={{ color: '#52606D' }}>{row.system || 'General Maintenance'}</span>
                        <span className="mt-1 inline-flex rounded-full px-2 py-0.5 text-[12px] font-extrabold" style={{ background: tone.bg, color: tone.text, border: `1px solid ${tone.border}` }}>
                          {priorityLabel(row.priority)} priority
                        </span>
                      </span>
                      <span aria-hidden className="mt-1 shrink-0 text-[22px] leading-none text-[#1F6FB2]">&rsaquo;</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </main>

      {open ? (
        <RepairCompletionForm
          row={open}
          vessel={vessel}
          onClose={() => setOpen(null)}
          onRecorded={(notice) => { setOpen(null); onRecorded(notice); }}
        />
      ) : null}
    </div>
  );
}

/** The completion form. Everything the app already knows is shown, not asked for. */
function RepairCompletionForm({ row, vessel, onClose, onRecorded }: {
  row: FixRow;
  vessel: string;
  onClose: () => void;
  onRecorded: (notice: CompletionNotice) => void;
}) {
  const crew = useCrewName();
  const today = hawaiiToday();
  const [work, setWork] = useState(row.item || row.title);
  const [parts, setParts] = useState(row.parts || '');
  const [hours, setHours] = useState(row.hours || '');
  const [notes, setNotes] = useState('');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [showOptional, setShowOptional] = useState(false);
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  // Who did it: the person signed in on this device, else whoever the repair was
  // assigned to. A blank field must be filled, so no generic name is ever recorded.
  const [person, setPerson] = useState(crew || row.person || '');
  const { photos, setPhotos, capture, stage, commit } = useMaintenancePhotoDrafts(vessel, person, 'after');
  const input = 'mt-1 min-h-12 w-full rounded-xl border-2 border-[#C9D2DC] bg-white px-3 text-[16px] text-[#17212B] outline-none focus:border-[#1F6FB2]';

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

  const submit = async () => {
    if (saving || uploading) return;
    if (!work.trim()) { setError('Write what was done before completing the work.'); return; }
    if (!person.trim()) { setError('Add who did the work.'); return; }
    setSaving(true);
    setError('');
    try {
      await stage(row.id);
      const warnings = await completeRepair(row, {
        work: work.trim(),
        parts: parts.trim(),
        hours: hours.trim(),
        notes: notes.trim(),
        photos,
        person: person.trim(),
        date: today,
      });
      try { await commit(row.id); } catch { warnings.push('Work saved. Photo recovery storage failed; keep this screen open and contact maintenance management.'); }
      notifyMaintenanceDataChanged();
      onRecorded({
        title: 'WORK RECORDED SUCCESSFULLY',
        vessel,
        equipment: row.item || row.title,
        work: work.trim(),
        person: person.trim(),
        date: today,
        next: row.interval ? `Next ${row.interval}` : 'No recurring interval on this repair.',
        warnings,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The work was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[9999] flex flex-col overflow-hidden bg-white [color-scheme:light]">
      <header className="shrink-0" style={{ background: '#1F6FB2', paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={onClose} aria-label="Back to the repair list" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/75">{vesselLabel(vessel)}</p>
            <h2 className="truncate text-[18px] font-extrabold text-white">Complete the Repair</h2>
          </div>
        </div>
      </header>

      <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <div className="mx-auto w-full max-w-[430px] px-4 pb-40 pt-4 md:max-w-[640px]">
          <section className="rounded-2xl border-2 border-[#E2E6EC] bg-[#F7F8FA] p-3">
            <p className="text-[12px] font-extrabold uppercase tracking-[0.1em]" style={{ color: '#52606D' }}>Filled in for you</p>
            <dl className="mt-2 grid grid-cols-2 gap-2 text-[14px]">
              <div className="min-w-0"><dt className="font-bold" style={{ color: '#7B8794' }}>Boat</dt><dd className="truncate font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{row.boat || vesselLabel(vessel)}</dd></div>
              <div className="min-w-0"><dt className="font-bold" style={{ color: '#7B8794' }}>Done by</dt><dd className="truncate font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{person.trim() || 'Add below'}</dd></div>
              <div className="min-w-0"><dt className="font-bold" style={{ color: '#7B8794' }}>Date</dt><dd className="font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{prettyDate(today)}</dd></div>
              <div className="min-w-0"><dt className="font-bold" style={{ color: '#7B8794' }}>Equipment</dt><dd className="truncate font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{row.item || row.title}</dd></div>
            </dl>
          </section>

          <label htmlFor="repair-work" className="mt-4 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>What was done?</label>
          <textarea
            id="repair-work"
            value={work}
            onChange={(event) => setWork(event.target.value)}
            rows={4}
            className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-3 py-3 text-[16px] leading-6 text-[#17212B] outline-none focus:border-[#1F6FB2]"
            placeholder="Replaced the raw water impeller and checked the housing"
          />
          <p className="mt-1 text-[12px]" style={{ color: '#7B8794' }}>Tap the microphone on your keyboard to dictate.</p>

          <label className="mt-3 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
            Who did the work?
            <input value={person} onChange={(event) => setPerson(event.target.value)} autoComplete="name" placeholder="Your name" className={input} />
          </label>

          <label className="mt-3 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
            Parts used
            <input value={parts} onChange={(event) => setParts(event.target.value)} autoComplete="off" placeholder="Part name and number, or leave blank" className={input} />
          </label>

          <button type="button" onClick={() => setShowOptional((current) => !current)} className="mt-3 flex min-h-11 w-full items-center justify-between rounded-xl px-1 text-[15px] font-extrabold" style={{ color: '#33414F' }}>
            Engine hours, notes and photos
            <ChevronDown size={18} className={showOptional ? 'rotate-180 transition-transform motion-reduce:transition-none' : 'transition-transform motion-reduce:transition-none'} aria-hidden />
          </button>
          {showOptional ? (
            <div className="mt-1 space-y-3">
              <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Hours at this service
                <input value={hours} onChange={(event) => setHours(event.target.value)} inputMode="decimal" autoComplete="off" placeholder="Hours on the meter now" className={input} />
              </label>
              <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Notes
                <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Anything to watch for next time" className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-3 py-2 text-[16px] outline-none focus:border-[#1F6FB2]" />
              </label>
            </div>
          ) : null}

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

          {row.interval ? (
            <p className="mt-4 rounded-xl bg-[#F7F8FA] px-3 py-2 text-[13px] font-semibold" style={{ color: '#52606D' }}>
              This repair&apos;s schedule is {row.interval}. Completing it records the work; it does not change the schedule.
            </p>
          ) : null}
        </div>
      </main>

      <div className="shrink-0 border-t border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[430px] md:max-w-[640px]">
          <button
            type="button"
            onClick={() => void submit()}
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

/**
 * The Phase 2 completion, on the SAME repair row.
 *
 * `submitCompletionWrites` is the exact writer the work-order detail screen has
 * used since Phase 2: it updates this row, and it never creates a work order or
 * writes the recurring interval. A saved completion whose supporting writes
 * (gallery, status timeline, calendar) failed comes back as a warning list, so
 * the crew is told precisely what to fix by hand.
 */
async function completeRepair(row: FixRow, input: CompletionInput): Promise<string[]> {
  try {
    await submitCompletionWrites(row, input);
    return [];
  } catch (cause) {
    if (cause instanceof CompletionSavedError) return [cause.message];
    throw cause;
  }
}
