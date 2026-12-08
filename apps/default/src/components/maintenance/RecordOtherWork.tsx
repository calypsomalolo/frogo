import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowLeft, ArrowRight, Camera, Check, ChevronLeft, Images, Search, Trash2 } from 'lucide-react';
import { MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';
import { loadEquipmentLibrary, type EquipmentRecord } from '@/lib/equipmentLibrary';
import { groupByReportCategory, systemForReport, vesselEquipment } from '@/lib/reportProblem';
import { loadLatestHours, findExistingRecord, meterForEquipment, recordOtherWork, WORK_TYPES, workTypeLabel, type LatestHours, type WorkTypeId } from '@/lib/maintenance/recordOtherWork';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';
import { hawaiiStamp } from '@/lib/maintenance/completeScheduled';
import { loadServiceSettings } from '@/lib/serviceSettings';
import { loadServiceForecasts } from '@/lib/serviceForecast';
import { getNodes } from '@/lib/genesis-data';
import { MAINTENANCE_PROJECT_ID } from '@/components/maintenance/FixList';
import { toWorkOrderRow } from '@/lib/maintenanceCalendar';
import { vesselLabel } from '@/components/maintenance/RecordWorkHub';
import { useCrewName } from '@/components/maintenance/useCrewName';
import type { CompletionNotice } from '@/components/maintenance/RecordScheduledService';

const normalise = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Record Other Completed Work: four steps, each one question.
 *
 * Equipment comes from the vessel's existing library (or "Not Sure"), the work type is
 * a plain-word pick, the description is one large field that accepts dictation, and the
 * last step shows what the app already knows plus only the extras that apply. Nothing
 * here writes a schedule: the save stores the completion on the existing Fleet
 * Maintenance record shape through `recordOtherWork`.
 */
export function RecordOtherWorkForm({ vessel, onBack, onRecorded }: {
  vessel: string;
  onBack: () => void;
  onRecorded: (notice: CompletionNotice) => void;
}) {
  const crew = useCrewName();
  const stamp = useMemo(() => hawaiiStamp(), []);
  const [step, setStep] = useState(1);
  const [equipment, setEquipment] = useState<EquipmentRecord[]>([]);
  const [libraryLoading, setLibraryLoading] = useState(true);
  const [chosen, setChosen] = useState<EquipmentRecord | null>(null);
  const [categoryKey, setCategoryKey] = useState('');
  const [notSure, setNotSure] = useState(false);
  const [search, setSearch] = useState('');
  const [workType, setWorkType] = useState<WorkTypeId | ''>('');
  const [work, setWork] = useState('');
  const [hours, setHours] = useState('');
  const [latest, setLatest] = useState<LatestHours | null>(null);
  const [parts, setParts] = useState('');
  const [notes, setNotes] = useState('');
  // Prefilled from the device, but never overwriting an answer the crew already typed.
  const [person, setPerson] = useState(crew);
  useEffect(() => {
    if (crew) setPerson((current) => (current.trim() ? current : crew));
  }, [crew]);
  const [date, setDate] = useState(stamp.date);
  const { photos, setPhotos, capture, stage, commit, submissionKey } = useMaintenancePhotoDrafts(vessel, person, 'after');
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  /** A recurring service this work may belong to, offered as a question, never applied. */
  const [recurringMatch, setRecurringMatch] = useState<{ label: string; interval: string } | null>(null);
  const [recurringAnswer, setRecurringAnswer] = useState<'yes' | 'no' | ''>('');
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let cancelled = false;
    void loadEquipmentLibrary()
      .then((records) => { if (!cancelled) setEquipment(records); })
      .catch(() => { if (!cancelled) setEquipment([]); })
      .finally(() => { if (!cancelled) setLibraryLoading(false); });
    return () => { cancelled = true; };
  }, []);

  // Engine hours come from Captain's Log for the equipment's own meter. A missing
  // reading leaves the field empty instead of guessing a number.
  const chosenId = chosen?.id ?? '';
  useEffect(() => {
    let cancelled = false;
    void loadLatestHours(vessel, chosen).then((result) => {
      if (cancelled) return;
      setLatest(result);
      setHours((current) => (current ? current : result.value != null ? String(result.value) : ''));
    });
    return () => { cancelled = true; };
  }, [vessel, chosenId]);

  const groups = useMemo(() => groupByReportCategory(equipment, vessel), [equipment, vessel]);
  const allForVessel = useMemo(() => vesselEquipment(equipment, vessel), [equipment, vessel]);
  const searchResults = useMemo(() => {
    const term = normalise(search);
    if (!term) return [];
    return allForVessel.filter((record) => normalise(`${record.name} ${record.category} ${record.manufacturer} ${record.model}`).includes(term)).slice(0, 8);
  }, [allForVessel, search]);
  const activeGroup = groups.find((group) => group.key === categoryKey);

  // A recurring service already on this boat's schedule that the chosen work may be.
  // This is only a question for the crew: answering it never rewrites an interval.
  useEffect(() => {
    if (step !== 3 || recurringMatch) return;
    if (workType !== 'oil-change' && workType !== 'filter-replacement') return;
    let cancelled = false;
    void (async () => {
      try {
        const [nodes, settings] = await Promise.all([getNodes(MAINTENANCE_PROJECT_ID), loadServiceSettings()]);
        // The forecast reader works on the app's existing MaintenanceRow shape, so the
        // rows are built with that same reader rather than re-mapped by hand.
        const rows = nodes.map(toWorkOrderRow);
        const forecasts = await loadServiceForecasts(rows, settings);
        const words = normalise(`${chosen?.name ?? ''} ${work} ${workTypeLabel(workType)}`);
        const candidate = rows.find((row) => {
          if (row.boat.trim().toLowerCase() !== vessel.trim().toLowerCase()) return false;
          const rowWords = normalise(`${row.item} ${row.title} ${row.system}`);
          const related = words.split(' ').some((word) => word.length > 3 && rowWords.includes(word));
          if (!related) return false;
          return Boolean(row.interval || forecasts.get(row.id)?.intervalText);
        });
        if (!candidate || cancelled) return;
        setRecurringMatch({
          label: candidate.item || candidate.title,
          interval: candidate.interval || forecasts.get(candidate.id)?.intervalText || 'on a schedule',
        });
      } catch {
        /* No match found is the same as nothing to confirm. */
      }
    })();
    return () => { cancelled = true; };
  }, [step, workType, chosen?.id]);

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

  const canLeaveStep1 = Boolean(chosen) || notSure;
  const canLeaveStep2 = Boolean(workType) && work.trim().length > 0;
  const goNext = () => {
    if (step === 1 && !canLeaveStep1) { setError('Pick the equipment, or tap Not Sure.'); return; }
    if (step === 2 && !canLeaveStep2) { setError('Pick what you did and write a few words about it.'); return; }
    setError('');
    setStep((current) => Math.min(4, current + 1));
  };
  const goBack = () => (step === 1 ? onBack() : setStep((current) => current - 1));

  const save = async () => {
    if (saving || uploading) return;
    if (!workType || !work.trim()) { setStep(2); setError('Pick what you did and write a few words about it.'); return; }
    if (!person.trim()) { setError('Add who did the work.'); return; }
    if (recurringMatch && !recurringAnswer) { setError('Answer whether this was that scheduled service.'); return; }
    setSaving(true);
    setError('');
    try {
      // Checked before the write as well as inside it, so a second press or a slow double
      // tap never adds the same work twice.
      const already = await getNodes(MAINTENANCE_PROJECT_ID)
        .then((nodes) => findExistingRecord(nodes, {
          vessel,
          equipmentName: chosen?.name ?? '',
          workType: workType as WorkTypeId,
          workPerformed: work.trim(),
          person: person.trim(),
        }, date))
        .catch(() => '');
      if (already) {
        onRecorded({
          title: 'This work was already recorded',
          vessel,
          equipment: chosen?.name || workTypeLabel(workType),
          work: work.trim(),
          person: person.trim(),
          date,
          next: 'Nothing was added twice.',
          warnings: [],
        });
        return;
      }
      await stage('', submissionKey);
      const result = await recordOtherWork({
        submissionKey,
        vessel,
        equipmentName: chosen?.name ?? '',
        equipmentId: chosen?.equipmentId ?? '',
        system: chosen ? systemForReport(chosen) : 'General Maintenance',
        side: chosen?.side ?? '',
        workType,
        workPerformed: work.trim(),
        hours: hours.trim(),
        parts: parts.trim(),
        notes: [notes.trim(), recurringAnswer === 'yes' ? 'Crew confirmed this was the scheduled service.' : ''].filter(Boolean).join(' '),
        photos: photos.map((photo) => photo.url),
        person: person.trim(),
        date,
      });
      if (!result.duplicate) {
        try { await commit(result.rowId, submissionKey); } catch { result.warnings.push('Work saved. Photo recovery storage failed; keep this screen open and contact maintenance management.'); }
      }
      if (result.duplicate) {
        onRecorded({
          title: 'This work was already recorded',
          vessel,
          equipment: chosen?.name || workTypeLabel(workType),
          work: work.trim(),
          person: person.trim(),
          date,
          next: 'Nothing was added twice.',
          warnings: [],
        });
        return;
      }
      const warnings = [...result.warnings];
      if (recurringAnswer === 'yes') {
        warnings.push('Mark that scheduled service off in What is Due so its calendar entry closes. Its interval was not changed here.');
      }
      onRecorded({
        title: 'WORK RECORDED SUCCESSFULLY',
        vessel,
        equipment: chosen?.name || workTypeLabel(workType),
        work: work.trim(),
        person: person.trim(),
        date,
        next: 'Recorded as completed work. No recurring schedule was changed.',
        warnings,
      });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The work was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const logo = vesselPhoto(vessel);
  const label = vesselLabel(vessel);
  const input = 'min-h-12 w-full rounded-xl border-2 border-[#C9D2DC] bg-white px-3 text-[16px] text-[#17212B] outline-none focus:border-[#1F6FB2]';

  return (
    <div className="fixed inset-0 z-[9990] overflow-y-auto overscroll-contain bg-white [color-scheme:light]">
      <header className="sticky top-0 z-20" style={{ background: '#2E7D4F', paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={goBack} aria-label={step === 1 ? 'Back to Record Completed Work' : 'Previous step'} className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          {logo ? <img src={logo} alt="" className="h-9 w-9 shrink-0 rounded-lg border border-white/30 bg-white object-contain p-0.5" /> : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/80">{label}</p>
            <h1 className="truncate text-[18px] font-extrabold text-white">Other Completed Work</h1>
          </div>
          <span className="shrink-0 rounded-full bg-white/20 px-2.5 py-1 text-[12px] font-extrabold text-white">{step}/4</span>
        </div>
        <div className="mx-auto flex w-full max-w-[430px] gap-1.5 px-3 pb-2 md:max-w-[640px]" aria-hidden>
          {[1, 2, 3, 4].map((marker) => (
            <span key={marker} className="h-1.5 flex-1 rounded-full" style={{ background: marker <= step ? '#FFFFFF' : 'rgba(255,255,255,0.3)' }} />
          ))}
        </div>
      </header>

      <div className="mx-auto w-full max-w-[430px] px-4 pb-44 pt-4 md:max-w-[640px]">
        {step === 1 ? (
          <section aria-labelledby="other-step-1">
            <h2 id="other-step-1" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>What did you work on?</h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>Tap the equipment. Not sure is fine.</p>

            <label htmlFor="other-search" className="mt-4 block text-[13px] font-bold" style={{ color: '#52606D' }}>Or search by name</label>
            <div className="relative mt-1">
              <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#7B8794]" aria-hidden />
              <input
                id="other-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Type a name, like water maker"
                autoComplete="off"
                className="min-h-12 w-full rounded-xl border-2 border-[#C9D2DC] pl-10 pr-3 text-[16px] text-[#17212B] outline-none focus:border-[#1F6FB2]"
              />
            </div>
            {search.trim() ? (
              <ul className="mt-2 overflow-hidden rounded-xl border-2 border-[#E2E6EC]">
                {searchResults.length === 0 ? (
                  <li className="px-3 py-3 text-[14px] font-semibold" style={{ color: '#52606D' }}>Nothing matches. Pick a category below or choose Not Sure.</li>
                ) : searchResults.map((record) => (
                  <li key={record.id} className="border-b border-[#EDF1F5] last:border-b-0">
                    <button type="button" onClick={() => { setChosen(record); setNotSure(false); setCategoryKey(''); setSearch(''); setStep(2); }} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#F4F7FA]">
                      <span className="min-w-0">
                        <span className="block truncate text-[15px] font-extrabold" style={{ color: '#17212B' }}>{record.name}</span>
                        <span className="block truncate text-[12px] font-semibold" style={{ color: '#7B8794' }}>{record.category}{record.side ? ` - ${record.side}` : ''}</span>
                      </span>
                      <ArrowRight size={18} className="shrink-0 text-[#2E7D4F]" aria-hidden />
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}

            {libraryLoading ? (
              <div className="mt-4 grid grid-cols-2 gap-3" aria-busy="true">
                {[0, 1, 2, 3].map((key) => <div key={key} className="h-[76px] animate-pulse rounded-2xl bg-[#EEF2F7] motion-reduce:animate-none" />)}
              </div>
            ) : (
              <div className="mt-4 grid grid-cols-2 gap-3">
                {groups.map((group) => {
                  const active = categoryKey === group.key;
                  return (
                    <button
                      key={group.key}
                      type="button"
                      onClick={() => { setCategoryKey(group.key); setChosen(null); setNotSure(false); setSearch(''); }}
                      aria-pressed={active}
                      className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-center active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/25 ${active ? 'border-[#2E7D4F] bg-[#EAF4EE]' : 'border-[#E2E6EC] bg-white'}`}
                    >
                      <span className="text-[15px] font-extrabold leading-tight" style={{ color: active ? '#1B5E3A' : '#17212B' }}>{group.label}</span>
                      <span className="text-[12px] font-semibold" style={{ color: '#7B8794' }}>
                        {group.key === 'other' ? 'Not sure' : group.records.length === 0 ? 'None listed' : `${group.records.length} item${group.records.length === 1 ? '' : 's'}`}
                      </span>
                      {active ? <Check size={16} className="text-[#2E7D4F]" aria-hidden /> : null}
                    </button>
                  );
                })}
              </div>
            )}

            {activeGroup && activeGroup.records.length > 0 ? (
              <div className="mt-4">
                <p className="text-[13px] font-bold" style={{ color: '#52606D' }}>Pick the equipment</p>
                <ul className="mt-2 overflow-hidden rounded-xl border-2 border-[#E2E6EC]">
                  {activeGroup.records.map((record) => (
                    <li key={record.id} className="border-b border-[#EDF1F5] last:border-b-0">
                      <button type="button" onClick={() => { setChosen(record); setNotSure(false); setSearch(''); setStep(2); }} className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#F4F7FA]">
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold" style={{ color: '#17212B' }}>{record.name}</span>
                          <span className="block truncate text-[12px] font-semibold" style={{ color: '#7B8794' }}>{record.side || record.category}</span>
                        </span>
                        <ArrowRight size={18} className="shrink-0 text-[#2E7D4F]" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => { setNotSure(true); setChosen(null); setCategoryKey(''); setSearch(''); setStep(2); }}
              aria-pressed={notSure}
              className={`mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 px-4 text-[16px] font-extrabold active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/25 ${notSure ? 'border-[#2E7D4F] bg-[#EAF4EE] text-[#1B5E3A]' : 'border-[#C9D2DC] bg-white text-[#17212B]'}`}
            >
              {notSure ? <Check size={19} /> : null}
              Not Sure or Other
            </button>
          </section>
        ) : null}

        {step === 2 ? (
          <section aria-labelledby="other-step-2">
            <h2 id="other-step-2" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>What did you do?</h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>Pick one, then describe it in your own words.</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {WORK_TYPES.map((type) => {
                const active = workType === type.id;
                return (
                  <button
                    key={type.id}
                    type="button"
                    onClick={() => setWorkType(type.id)}
                    aria-pressed={active}
                    className={`flex min-h-[64px] items-center justify-center rounded-2xl border-2 px-2 text-center text-[15px] font-extrabold leading-tight active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/25 ${active ? 'border-[#2E7D4F] bg-[#EAF4EE] text-[#1B5E3A]' : 'border-[#E2E6EC] bg-white text-[#17212B]'}`}
                  >
                    {type.label}
                  </button>
                );
              })}
            </div>

            <label htmlFor="other-work" className="mt-5 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>Tell us what you did</label>
            <textarea
              id="other-work"
              value={work}
              onChange={(event) => setWork(event.target.value)}
              rows={5}
              placeholder="Changed the port engine oil and both fuel filters"
              className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-4 py-4 text-[17px] leading-snug text-[#17212B] outline-none focus:border-[#2E7D4F]"
            />
            <p className="mt-1 text-[12px]" style={{ color: '#7B8794' }}>Tap the microphone on your keyboard to talk instead of typing.</p>
          </section>
        ) : null}

        {step === 3 ? (
          <section aria-labelledby="other-step-3">
            <h2 id="other-step-3" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>Additional information</h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>Only what applies. Skip anything that does not.</p>

            {/* Only equipment the boat keeps an hour meter for gets this field. A hose or a
                hatch has no hours, so asking for them would be one more thing to skip. */}
            {meterForEquipment(chosen) ? (
              <label className="mt-4 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Engine hours
                <input value={hours} onChange={(event) => setHours(event.target.value)} inputMode="decimal" autoComplete="off" placeholder="Hours on the meter now" className={`mt-1 ${input}`} />
                {latest && latest.value != null ? (
                  <span className="mt-1 block text-[12px] font-semibold" style={{ color: '#52606D' }}>
                    {latest.date ? `From Captain's Log, ${latest.date}: ` : "From Captain's Log: "}{latest.value.toLocaleString()} {latest.meterLabel}. Change it if the meter reads differently.
                  </span>
                ) : null}
              </label>
            ) : null}

            {workType === 'oil-change' || workType === 'filter-replacement' || workType === 'repair' || workType === 'parts-replacement' || workType === 'fluid-check' ? (
              <label className="mt-4 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Parts used <span className="font-semibold text-[#7B8794]">(optional)</span>
                <input value={parts} onChange={(event) => setParts(event.target.value)} autoComplete="off" placeholder="Part name and number" className={`mt-1 ${input}`} />
              </label>
            ) : null}

            <label className="mt-4 block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
              Notes <span className="font-semibold text-[#7B8794]">(optional)</span>
              <textarea value={notes} onChange={(event) => setNotes(event.target.value)} rows={2} placeholder="Anything to watch for next time" className="mt-1 w-full rounded-2xl border-2 border-[#C9D2DC] px-3 py-2 text-[16px] outline-none focus:border-[#2E7D4F]" />
            </label>

            <div className="mt-4 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => cameraInput.current?.click()} className="flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[15px] font-extrabold text-white active:scale-[0.99]">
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

            {recurringMatch ? (
              <div className="mt-4 rounded-2xl border-2 border-[#E8C77A] bg-[#FDF6E6] p-4">
                <p className="text-[15px] font-extrabold" style={{ color: '#6A4A00' }}>Was this the scheduled service?</p>
                <p className="mt-1 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>
                  {recurringMatch.label} is scheduled on {recurringMatch.interval}. Answering does not change that schedule.
                </p>
                <div className="mt-3 grid grid-cols-2 gap-2.5">
                  {(['yes', 'no'] as const).map((answer) => (
                    <button
                      key={answer}
                      type="button"
                      onClick={() => setRecurringAnswer(answer)}
                      aria-pressed={recurringAnswer === answer}
                      className={`min-h-12 rounded-xl border-2 bg-white text-[15px] font-extrabold text-[#6A4A00] ${recurringAnswer === answer ? 'border-[#8A5400]' : 'border-[#EFD6AE]'}`}
                    >
                      {answer === 'yes' ? 'Yes, that one' : 'No, extra work'}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Who did it?
                <input value={person} onChange={(event) => setPerson(event.target.value)} autoComplete="name" className={`mt-1 ${input}`} />
              </label>
              <label className="block text-[15px] font-extrabold" style={{ color: '#17212B' }}>
                Date done
                <input type="date" value={date} onChange={(event) => setDate(event.target.value)} className={`mt-1 ${input}`} />
              </label>
            </div>
          </section>
        ) : null}

        {step === 4 ? (
          <section aria-labelledby="other-step-4">
            <h2 id="other-step-4" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>Check it, then save</h2>
            <dl className="mt-3 rounded-2xl border-2 border-[#E2E6EC] p-4 text-[15px]">
              {[
                { label: 'Vessel', value: label },
                { label: 'Equipment', value: chosen?.name || workTypeLabel(workType) || 'Not sure' },
                { label: 'Work', value: work.trim() || 'Not written' },
                { label: 'Done by', value: person.trim() || 'Not recorded' },
                { label: 'Date', value: date },
                ...(hours.trim() ? [{ label: 'Engine hours', value: hours.trim() }] : []),
                ...(parts.trim() ? [{ label: 'Parts', value: parts.trim() }] : []),
              ].map((entry) => (
                <div key={entry.label} className="flex items-start gap-3 border-b border-[#EDF1F5] py-2 first:pt-0 last:border-0 last:pb-0">
                  <dt className="w-24 shrink-0 text-[12px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>{entry.label}</dt>
                  <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{entry.value}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 rounded-xl bg-[#F7F8FA] px-3 py-2 text-[13px] font-semibold" style={{ color: '#52606D' }}>
              This adds a completed record to {label}. It does not change any service schedule.
            </p>
          </section>
        ) : null}

        {step < 4 && error ? <p role="alert" className="mt-3 rounded-xl bg-red-50 px-3 py-2 text-[15px] font-semibold text-red-700">{error}</p> : null}
        {step < 4 && !error ? (
          <p className="mt-3 flex items-start gap-2 rounded-xl bg-[#F7F8FA] px-3 py-2 text-[13px] font-semibold" style={{ color: '#52606D' }}>
            <AlertTriangle size={15} className="mt-0.5 shrink-0" aria-hidden />
            <span>Every answer stays if something fails. Nothing is saved until the last step.</span>
          </p>
        ) : null}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[430px] md:max-w-[640px]">
          {step < 4 ? (
            <div className="flex gap-3">
              <button type="button" onClick={goBack} className="flex min-h-14 flex-1 items-center justify-center gap-1 rounded-2xl border-2 border-[#C9D2DC] bg-white text-[16px] font-extrabold text-[#17212B] active:scale-[0.99]">
                <ChevronLeft size={19} />Back
              </button>
              <button type="button" onClick={goNext} className="flex min-h-14 flex-[2] items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[17px] font-extrabold text-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30">
                Next<ArrowRight size={19} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving || uploading}
              className="flex min-h-16 w-full items-center justify-center gap-2 rounded-2xl bg-[#2E7D4F] text-[18px] font-extrabold tracking-wide text-white active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#2E7D4F]/30"
              style={{ border: '2px solid #21603B' }}
            >
              <Check size={22} aria-hidden />
              {saving ? 'Saving...' : uploading ? 'WAITING FOR PHOTOS...' : 'SAVE COMPLETED WORK'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
