import { useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, Camera, Check, CheckCircle2, ChevronLeft, Images, Search, Trash2 } from 'lucide-react';
import { MAINTENANCE_NAVY, vesselPhoto } from '@/config/maintenanceHome';
import type { EquipmentRecord } from '@/lib/equipmentLibrary';
import {
  REPORT_PRIORITIES,
  groupByReportCategory,
  systemForReport,
  vesselEquipment,
  type ReportPriorityId,
} from '@/lib/reportProblem';

/**
 * Report a Problem, in four steps a ten-year-old can follow.
 *
 * The screen only collects: the vessel comes from the maintenance home selection, the
 * equipment comes from the records that already exist, and the save still goes through
 * the fleet work-order path, so nothing about the maintenance record changes.
 */
export function ReportProblemForm({
  vessel,
  equipment,
  photos,
  draft,
  onDraftChange,
  onAddPhotos,
  onRemovePhoto,
  onSubmit,
  onReportAnother,
  onDone,
  onCancel,
  photoWarning,
  photoFeedback,
  saving,
  error,
  submitted,
}: {
  vessel: string;
  equipment: EquipmentRecord[];
  photos: {
    key: string;
    url: string;
    name: string;
    status: 'ready' | 'uploading' | 'done' | 'failed';
    error?: string;
  }[];
  draft: { issue: string; priority: ReportPriorityId | '' };
  onDraftChange: (next: { issue?: string; priority?: ReportPriorityId }) => void;
  onAddPhotos: (files: File[]) => void;
  onRemovePhoto: (key: string) => void;
  onSubmit: (report: { issue: string; priority: ReportPriorityId; equipmentId: string; equipmentName: string; system: string; side: string }) => void;
  onReportAnother: () => void;
  onDone: () => void;
  onCancel: () => void;
  /** Re-attaches the photos that did not upload. It never files the report again. */
  onRetryPhotos: () => void;
  /** Set when the pictures uploaded but the record's photo list did not take them. */
  photoWarning: string;
  /** The retry's own progress: working, finished, or why it could not finish. */
  photoFeedback?: { state: 'working' | 'handled' | 'failed'; message: string } | null;
  saving: boolean;
  error: string;
  submitted: { issue: string; priority: ReportPriorityId; equipmentLabel: string } | null;
}) {
  const cameraInput = useRef<HTMLInputElement>(null);
  const libraryInput = useRef<HTMLInputElement>(null);
  const [step, setStep] = useState(1);
  const [categoryKey, setCategoryKey] = useState('');
  const [chosen, setChosen] = useState<EquipmentRecord | null>(null);
  const [notSure, setNotSure] = useState(false);
  const [search, setSearch] = useState('');
  // The words and the urgency belong to the parent, so a save that fails keeps them on screen.
  const issue = draft.issue;
  const priority = draft.priority;
  const setIssue = (value: string) => onDraftChange({ issue: value });
  const setPriority = (value: ReportPriorityId) => onDraftChange({ priority: value });

  const logo = vesselPhoto(vessel);
  const groups = useMemo(() => groupByReportCategory(equipment, vessel), [equipment, vessel]);
  const allForVessel = useMemo(() => vesselEquipment(equipment, vessel), [equipment, vessel]);

  const searchResults = useMemo(() => {
    const term = search.trim().toLowerCase();
    if (!term) return [];
    return allForVessel.filter((record) => `${record.name} ${record.category} ${record.manufacturer} ${record.model}`.toLowerCase().includes(term)).slice(0, 8);
  }, [allForVessel, search]);

  const take = (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(event.target.files ?? []);
    event.target.value = '';
    // A photo added from the confirmation belongs to the same saved report. The pending
    // photo step stays as it is, so pressing retry sends everything still missing in one
    // pass and never clears photos that are already waiting to be indexed.
    if (files.length > 0) onAddPhotos(files);
  };
  const pick = (input: { current: HTMLInputElement | null }) => (event: React.MouseEvent) => {
    event.preventDefault();
    if (!input.current) return;
    input.current.value = '';
    input.current.click();
  };

  const chooseCategory = (key: string) => {
    setCategoryKey(key);
    setChosen(null);
    setNotSure(false);
    setSearch('');
  };
  const activeGroup = groups.find((group) => group.key === categoryKey);
  // "Other" carries no equipment name, so it only moves on once the crew member says
  // choosing a real piece would be wrong. Every other category needs a pick from its list.
  const canSubmit = issue.trim().length > 0 && Boolean(priority);

  const goNext = () => setStep((current) => Math.min(4, current + 1));
  const goBack = () => (step === 1 ? onCancel() : setStep((current) => current - 1));

  const submit = () => {
    if (!canSubmit || saving || !priority) return;
    const picked = notSure ? null : chosen;
    onSubmit({
      issue: issue.trim(),
      priority,
      equipmentId: picked?.equipmentId || '',
      equipmentName: picked?.name || issue.trim(),
      system: systemForReport(picked),
      side: picked?.side || '',
    });
  };

  if (submitted) {
    // Anything still not on the record when the confirmation shows is listed here, so a
    // photo that could not travel with the report is never lost silently.
    const pendingPhotos = photos.filter((photo) => photo.status !== 'done');
    // Pictures that uploaded but did not reach the record's photo list stay on screen as
    // done, so the retry card can show exactly what the last step will finish.
    const uploadedPhotos = photos.filter((photo) => photo.status === 'done');
    return (
      <div className="fixed inset-0 z-[9999] overflow-y-auto overscroll-contain bg-white [color-scheme:light]">
        <div className="mx-auto flex min-h-full w-full max-w-[430px] flex-col items-center justify-center px-5 py-10 text-center md:max-w-[560px]">
          <div className="flex h-24 w-24 items-center justify-center rounded-full bg-[#E8F5EE]">
            <CheckCircle2 size={58} className="text-[#2E7D4F]" aria-hidden />
          </div>
          <h1 className="mt-5 text-[26px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
            Problem Reported Successfully
          </h1>
          <p className="mt-2 text-[15px] font-semibold" style={{ color: '#52606D' }}>
            It is now in What Needs Fixing.
          </p>

          <dl className="mt-6 w-full rounded-2xl border-2 border-[#E2E6EC] p-4 text-left">
            <div className="flex items-start gap-3 border-b border-[#EDF1F5] pb-3">
              <dt className="w-24 shrink-0 text-[13px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>Vessel</dt>
              <dd className="min-w-0 flex-1 text-[16px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{vessel}</dd>
            </div>
            <div className="flex items-start gap-3 border-b border-[#EDF1F5] py-3">
              <dt className="w-24 shrink-0 text-[13px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>Equipment</dt>
              <dd className="min-w-0 flex-1 break-words text-[16px] font-extrabold" style={{ color: MAINTENANCE_NAVY }}>{submitted.equipmentLabel}</dd>
            </div>
            <div className="flex items-start gap-3 border-b border-[#EDF1F5] py-3">
              <dt className="w-24 shrink-0 text-[13px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>Problem</dt>
              <dd className="min-w-0 flex-1 whitespace-pre-wrap break-words text-[16px] font-semibold" style={{ color: '#17212B' }}>{submitted.issue}</dd>
            </div>
            <div className="flex items-start gap-3 pt-3">
              <dt className="w-24 shrink-0 text-[13px] font-bold uppercase tracking-wide" style={{ color: '#7B8794' }}>Priority</dt>
              <dd className="min-w-0 flex-1">
                <PriorityChip id={submitted.priority} />
              </dd>
            </div>
          </dl>

          {photoFeedback?.state === 'handled' && photos.length === 0 ? (
            <div className="mt-4 w-full rounded-2xl border-2 border-[#BFE3CD] bg-[#E8F5EE] p-4 text-left" role="status">
              <p className="text-[15px] font-extrabold" style={{ color: '#1F5136' }}>Report saved - photos attached.</p>
              <p className="mt-1 text-[14px] font-semibold" style={{ color: '#1F5136' }}>
                Nothing else is left to do. The problem stays in What Needs Fixing.
              </p>
            </div>
          ) : null}

          {(photoWarning || uploadedPhotos.length > 0 || photoFeedback?.state === 'working' || photoFeedback?.state === 'failed') ? (
            <div className="mt-4 w-full rounded-2xl border-2 border-[#E8C77A] bg-[#FDF6E6] p-4 text-left" role="status">
              <p className="text-[15px] font-extrabold" style={{ color: '#6A4A00' }}>Report saved - photos will synchronize automatically.</p>
              <p className="mt-1 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>
                {photoFeedback?.state === 'working'
                  ? 'Adding your photos to the record now.'
                  : photoWarning
                    || 'Uploaded photos are waiting for their record association to be verified.'}
              </p>
              {uploadedPhotos.length > 0 ? (
                <ul className="mt-3 grid grid-cols-3 gap-2">
                  {uploadedPhotos.map((photo) => (
                    <li key={photo.key} className="relative overflow-hidden rounded-xl border-2 border-[#E2E6EC] bg-white">
                      <img src={photo.url} alt={photo.name} className="h-20 w-full object-cover" />
                      <span className="absolute inset-x-0 bottom-0 bg-[#2E7D4F]/90 px-1 py-0.5 text-center text-[10px] font-bold text-white">
                        Uploaded
                      </span>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-3 text-sm font-semibold">No need to submit again. Pending photos resume automatically when this app is open and connected.</p>
            </div>
          ) : null}

          {pendingPhotos.length > 0 ? (
            <div className="mt-4 w-full rounded-2xl border-2 border-[#E8C77A] bg-[#FDF6E6] p-4 text-left" role="status">
              <p className="text-[15px] font-extrabold" style={{ color: '#6A4A00' }}>
                {pendingPhotos.some((photo) => photo.status === 'uploading' || photo.status === 'ready')
                  ? 'The report is saved. Your photos are still uploading.'
                  : photoFeedback?.state === 'working'
                    ? 'Adding the uploaded photos to the record now.'
                    : photoFeedback?.state === 'handled'
                      ? 'This report is saved. The photos below are still being added.'
                      : photoFeedback?.state === 'failed'
                        ? 'The last photo step did not finish.'
                        : `${pendingPhotos.length} ${pendingPhotos.length === 1 ? 'photo did' : 'photos did'} not upload.`}
              </p>
              <p className="mt-1 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>
                The problem is saved. Photos are retained on this device and synchronize automatically while the app is open and connected.
              </p>
              {photoWarning ? (
                <p className="mt-1 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>{photoWarning}</p>
              ) : null}
              <ul className="mt-3 grid grid-cols-3 gap-2">
                {pendingPhotos.map((photo) => (
                  <li key={photo.key} className="relative overflow-hidden rounded-xl border-2 border-[#E2E6EC] bg-white">
                    <img src={photo.url} alt={photo.name} className="h-20 w-full object-cover" />
                    <span className="absolute inset-x-0 bottom-0 bg-[#B4450A]/90 px-1 py-0.5 text-center text-[10px] font-bold text-white">
                      {photo.status === 'uploading' || photo.status === 'ready' ? 'Uploading' : 'Not uploaded'}
                    </span>
                  </li>
                ))}
              </ul>
              {pendingPhotos.some((photo) => photo.status === 'failed') ? (
                <p className="mt-2 text-[14px] font-semibold" style={{ color: '#6A4A00' }}>These photos are also retained for automatic synchronization.</p>
              ) : null}
            </div>
          ) : null}

          <button type="button" onClick={onReportAnother} className="mt-6 flex min-h-14 w-full items-center justify-center rounded-2xl bg-[#1F6FB2] text-[17px] font-extrabold text-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/30">
            Report Another Problem
          </button>
          <button type="button" onClick={onDone} className="mt-3 flex min-h-14 w-full items-center justify-center rounded-2xl border-2 border-[#C9D2DC] bg-white text-[17px] font-extrabold text-[#17212B] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/20">
            Return to Maintenance
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[9999] overflow-y-auto overscroll-contain bg-white [color-scheme:light]">
      <header className="sticky top-0 z-10" style={{ background: '#1F6FB2', paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
        <div className="mx-auto flex min-h-[60px] w-full max-w-[430px] items-center gap-2 px-3 py-2 md:max-w-[640px]">
          <button type="button" onClick={goBack} aria-label={step === 1 ? 'Back to maintenance home' : 'Previous step'} className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl px-2.5 text-[15px] font-bold text-white/90 hover:bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/70">
            <ArrowLeft size={20} aria-hidden="true" />
            Back
          </button>
          {logo ? <img src={logo} alt="" className="h-9 w-9 shrink-0 rounded-lg object-cover" /> : null}
          <div className="min-w-0 flex-1">
            <p className="truncate text-[11px] font-bold uppercase tracking-[0.18em] text-white/75">{vessel}</p>
            <h1 className="truncate text-[18px] font-extrabold text-white">Report a Problem</h1>
          </div>
          <span className="shrink-0 rounded-full bg-white/15 px-2.5 py-1 text-[12px] font-extrabold text-white">{step}/4</span>
        </div>
        <div className="mx-auto flex w-full max-w-[430px] gap-1.5 px-3 pb-2 md:max-w-[640px]" aria-hidden>
          {[1, 2, 3, 4].map((marker) => (
            <span key={marker} className="h-1.5 flex-1 rounded-full" style={{ background: marker <= step ? '#FFFFFF' : 'rgba(255,255,255,0.3)' }} />
          ))}
        </div>
      </header>

      <div className="mx-auto w-full max-w-[430px] px-4 pb-40 pt-4 md:max-w-[640px]">
        {step === 1 && (
          <section aria-labelledby="step-equipment">
            <h2 id="step-equipment" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
              What equipment has a problem?
            </h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>
              Tap what is broken. You can pick &ldquo;Not Sure&rdquo;.
            </p>

            <label htmlFor="equipment-search" className="mt-4 block text-[13px] font-bold" style={{ color: '#52606D' }}>
              Or search by name
            </label>
            <div className="relative mt-1">
              <Search size={18} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#7B8794]" aria-hidden />
              <input
                id="equipment-search"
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
                  <li className="px-3 py-3 text-[14px] font-semibold" style={{ color: '#52606D' }}>
                    Nothing matches. Pick a category below or choose Not Sure.
                  </li>
                ) : (
                  searchResults.map((record) => (
                    <li key={record.id} className="border-b border-[#EDF1F5] last:border-b-0">
                      <button
                        type="button"
                        onClick={() => { setChosen(record); setNotSure(false); setSearch(''); setStep(2); }}
                        className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#F4F7FA]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold" style={{ color: '#17212B' }}>{record.name}</span>
                          <span className="block truncate text-[12px] font-semibold" style={{ color: '#7B8794' }}>{record.category}{record.side ? ` - ${record.side}` : ''}</span>
                        </span>
                        <ArrowRight size={18} className="shrink-0 text-[#1F6FB2]" aria-hidden />
                      </button>
                    </li>
                  ))
                )}
              </ul>
            ) : null}

            <div className="mt-4 grid grid-cols-2 gap-3">
              {groups.map((group) => {
                const active = categoryKey === group.key;
                return (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => chooseCategory(group.key)}
                    aria-pressed={active}
                    className={`flex min-h-[76px] flex-col items-center justify-center gap-1 rounded-2xl border-2 px-2 py-3 text-center active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/25 ${active ? 'border-[#1F6FB2] bg-[#EAF2FA]' : 'border-[#E2E6EC] bg-white'}`}
                  >
                    <span className="text-[15px] font-extrabold leading-tight" style={{ color: active ? '#1F6FB2' : '#17212B' }}>{group.label}</span>
                    <span className="text-[12px] font-semibold" style={{ color: '#7B8794' }}>
                      {group.key === 'other' ? 'Not sure' : group.records.length === 0 ? 'None listed' : `${group.records.length} item${group.records.length === 1 ? '' : 's'}`}
                    </span>
                    {active ? <Check size={16} className="text-[#1F6FB2]" aria-hidden /> : null}
                  </button>
                );
              })}
            </div>

            {activeGroup && activeGroup.records.length > 0 ? (
              <div className="mt-4">
                <p className="text-[13px] font-bold" style={{ color: '#52606D' }}>Pick the one that is broken</p>
                <ul className="mt-2 overflow-hidden rounded-xl border-2 border-[#E2E6EC]">
                  {activeGroup.records.map((record) => (
                    <li key={record.id} className="border-b border-[#EDF1F5] last:border-b-0">
                      <button
                        type="button"
                        onClick={() => { setChosen(record); setNotSure(false); setStep(2); }}
                        className="flex min-h-12 w-full items-center justify-between gap-3 px-3 py-2 text-left hover:bg-[#F4F7FA]"
                      >
                        <span className="min-w-0">
                          <span className="block truncate text-[15px] font-extrabold" style={{ color: '#17212B' }}>{record.name}</span>
                          <span className="block truncate text-[12px] font-semibold" style={{ color: '#7B8794' }}>{record.side || record.category}</span>
                        </span>
                        <ArrowRight size={18} className="shrink-0 text-[#1F6FB2]" aria-hidden />
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => { setNotSure(true); setChosen(null); setStep(2); }}
              aria-pressed={notSure}
              className={`mt-4 flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border-2 px-4 text-[16px] font-extrabold active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/25 ${notSure ? 'border-[#1F6FB2] bg-[#EAF2FA] text-[#1F6FB2]' : 'border-[#C9D2DC] bg-white text-[#17212B]'}`}
            >
              {notSure ? <Check size={19} /> : null}
              Not Sure
            </button>
            <p className="mt-2 text-center text-[13px] font-semibold" style={{ color: '#52606D' }}>
              You do not need to know the name. &ldquo;Not Sure&rdquo; is fine.
            </p>
          </section>
        )}

        {step === 2 && (
          <section aria-labelledby="step-photo">
            <h2 id="step-photo" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
              Show us the problem
            </h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>
              A photo helps a lot. You can send the report without one.
            </p>
            <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <button type="button" onClick={pick(cameraInput)} className="flex min-h-16 items-center justify-center gap-2 rounded-2xl bg-[#1F6FB2] text-[16px] font-extrabold text-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/30">
                <Camera size={22} />Take a Photo
              </button>
              <button type="button" onClick={pick(libraryInput)} className="flex min-h-16 items-center justify-center gap-2 rounded-2xl border-2 border-[#C9D2DC] bg-white text-[16px] font-extrabold text-[#17212B] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/20">
                <Images size={22} />Choose a Photo
              </button>
            </div>
            <input ref={cameraInput} type="file" accept="image/*" capture="environment" className="photofield" onChange={take} />
            <input ref={libraryInput} type="file" accept="image/*" multiple className="photofield" onChange={take} />

            {photos.length > 0 ? (
              <ul className="mt-4 grid grid-cols-3 gap-2">
                {photos.map((photo) => (
                  <li key={photo.key} className="relative overflow-hidden rounded-xl border-2 border-[#E2E6EC]">
                    <img src={photo.url} alt={photo.name} className="h-24 w-full object-cover" />
                    <button
                      type="button"
                      onClick={() => onRemovePhoto(photo.key)}
                      aria-label={`Remove ${photo.name}`}
                      className="absolute right-1 top-1 flex h-8 w-8 items-center justify-center rounded-full bg-black/65 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
                    >
                      <Trash2 size={15} />
                    </button>
                    {photo.status === 'failed' ? (
                      <span className="absolute inset-x-0 bottom-0 bg-red-600/90 px-1 py-0.5 text-center text-[10px] font-bold text-white">Not uploaded</span>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-4 rounded-xl bg-[#F4F7FA] px-3 py-3 text-[14px] font-semibold" style={{ color: '#52606D' }}>
                No photos yet.
              </p>
            )}
          </section>
        )}

        {step === 3 && (
          <section aria-labelledby="step-words">
            <h2 id="step-words" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
              Tell us what&apos;s wrong
            </h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>
              Plain words are best. Tap the microphone on your keyboard to talk instead of typing.
            </p>
            <label htmlFor="report-issue" className="sr-only">Describe the problem</label>
            <textarea
              id="report-issue"
              value={issue}
              onChange={(event) => setIssue(event.target.value)}
              rows={6}
              placeholder="Describe the problem in your own words"
              autoFocus
              className="mt-4 w-full rounded-2xl border-2 border-[#C9D2DC] px-4 py-4 text-[17px] leading-snug text-[#17212B] outline-none focus:border-[#1F6FB2]"
            />
          </section>
        )}

        {step === 4 && (
          <section aria-labelledby="step-urgency">
            <h2 id="step-urgency" className="text-[22px] font-extrabold leading-tight" style={{ color: MAINTENANCE_NAVY }}>
              How urgent is it?
            </h2>
            <p className="mt-1 text-[15px]" style={{ color: '#52606D' }}>
              Pick one.
            </p>
            <div className="mt-4 space-y-3">
              {REPORT_PRIORITIES.map((option) => {
                const active = priority === option.id;
                const palette = option.tone === 'red'
                  ? { border: '#DC2626', bg: '#FDECEC', text: '#B42318', dot: '#DC2626' }
                  : option.tone === 'orange'
                    ? { border: '#EA580C', bg: '#FEF2E8', text: '#B4450A', dot: '#EA580C' }
                    : { border: '#1F6FB2', bg: '#EAF2FA', text: '#1A5C93', dot: '#1F6FB2' };
                return (
                  <button
                    key={option.id}
                    type="button"
                    onClick={() => setPriority(option.id)}
                    aria-pressed={active}
                    className="flex min-h-[76px] w-full items-center gap-4 rounded-2xl border-2 px-4 text-left active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/25"
                    style={{ borderColor: active ? palette.border : '#E2E6EC', background: active ? palette.bg : '#FFFFFF' }}
                  >
                    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full" style={{ background: active ? palette.bg : '#F4F7FA', border: `3px solid ${palette.dot}` }}>
                      {active ? (
                        <Check size={22} style={{ color: palette.dot }} aria-hidden />
                      ) : option.tone === 'red' ? (
                        <span className="text-[16px] font-extrabold" style={{ color: palette.text }} aria-hidden>!</span>
                      ) : null}
                    </span>
                    <span className="min-w-0">
                      <span className="block text-[17px] font-extrabold leading-tight" style={{ color: active ? palette.text : '#17212B' }}>{option.label}</span>
                      <span className="block text-[13px] font-semibold" style={{ color: '#52606D' }}>
                        {option.tone === 'red' ? 'Tell the captain right now' : option.tone === 'orange' ? 'Fix it soon' : 'Fix it when there is time'}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>

            {priority === 'critical' ? (
              <div role="alert" className="mt-4 rounded-2xl border-2 border-[#DC2626] bg-[#FDECEC] p-4">
                <p className="text-[16px] font-extrabold" style={{ color: '#B42318' }}>
                  Tell the captain or manager right now.
                </p>
                <p className="mt-1 text-[14px] font-semibold" style={{ color: '#8C1D18' }}>
                  A safety concern needs a person told immediately. Sending this report does not replace that.
                </p>
              </div>
            ) : null}
          </section>
        )}

        {error ? (
          <div role="alert" className="mt-4 rounded-xl bg-red-50 px-3 py-3">
            <p className="text-[15px] font-semibold text-red-700">{error}</p>
            {step === 4 && photos.length > 0 ? (
              <ul className="mt-2 space-y-2">
                {photos.map((photo) => (
                  <li key={photo.key} className="flex items-center gap-2">
                    <img src={photo.url} alt={photo.name} className="h-10 w-10 shrink-0 rounded-lg object-cover" />
                    <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-red-700">{photo.name}</span>
                    <button
                      type="button"
                      onClick={() => onRemovePhoto(photo.key)}
                      className="flex min-h-11 shrink-0 items-center gap-1 rounded-xl border-2 border-red-300 bg-white px-3 text-[14px] font-extrabold text-red-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-red-400"
                    >
                      <Trash2 size={16} aria-hidden />Remove
                    </button>
                  </li>
                ))}
              </ul>
            ) : null}
            {step === 4 && /photo/i.test(error) ? (
              <p className="mt-2 text-[13px] font-semibold text-red-700">
                Your words, equipment and priority are kept. Remove the photo, then press Submit Problem again.
              </p>
            ) : null}
          </div>
        ) : null}
      </div>

      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-[#E2E6EC] bg-white px-4 pb-[max(env(safe-area-inset-bottom,0px),12px)] pt-3">
        <div className="mx-auto w-full max-w-[430px] md:max-w-[640px]">
          {step === 1 ? (
            <div className="flex gap-3">
              <button type="button" onClick={onCancel} className="flex min-h-14 flex-1 items-center justify-center rounded-2xl border-2 border-[#C9D2DC] bg-white text-[16px] font-extrabold text-[#17212B] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/20">
                Cancel
              </button>
              <button type="button" onClick={goNext} className="flex min-h-14 flex-[2] items-center justify-center gap-2 rounded-2xl bg-[#1F6FB2] text-[17px] font-extrabold text-white active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/30">
                Next<ArrowRight size={19} />
              </button>
            </div>
          ) : step < 4 ? (
            <div className="flex gap-3">
              <button type="button" onClick={goBack} className="flex min-h-14 flex-1 items-center justify-center gap-1 rounded-2xl border-2 border-[#C9D2DC] bg-white text-[16px] font-extrabold text-[#17212B] active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/20">
                <ChevronLeft size={19} />Back
              </button>
              <button type="button" onClick={goNext} className="flex min-h-14 flex-[2] items-center justify-center gap-2 rounded-2xl bg-[#1F6FB2] text-[17px] font-extrabold text-white active:scale-[0.99] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/30">
                Next<ArrowRight size={19} />
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!canSubmit || saving}
              className="flex min-h-16 w-full items-center justify-center rounded-2xl bg-[#1F6FB2] text-[18px] font-extrabold tracking-wide text-white active:scale-[0.99] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#1F6FB2]/30"
            >
              {saving ? 'Sending...' : 'SUBMIT PROBLEM'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

function PriorityChip({ id }: { id: ReportPriorityId }) {
  const option = REPORT_PRIORITIES.find((entry) => entry.id === id) ?? REPORT_PRIORITIES[1];
  const palette = option.tone === 'red'
    ? { bg: '#FDECEC', text: '#B42318', border: '#DC2626' }
    : option.tone === 'orange'
      ? { bg: '#FEF2E8', text: '#B4450A', border: '#EA580C' }
      : { bg: '#EAF2FA', text: '#1A5C93', border: '#1F6FB2' };
  return (
    <span className="inline-flex items-center gap-2 rounded-full border-2 px-3 py-1 text-[15px] font-extrabold" style={{ background: palette.bg, color: palette.text, borderColor: palette.border }}>
      <span aria-hidden className="h-2.5 w-2.5 rounded-full" style={{ background: palette.border }} />
      {option.label}
    </span>
  );
}
