import { useMemo, useRef, useState } from 'react';
import { useAuth } from 'react-oidc-context';
import { useMaintenancePhotoDrafts } from '@/hooks/use-maintenance-photo-drafts';
import { AlertTriangle, LifeBuoy, Loader2, Minus, ShieldCheck, Wrench } from 'lucide-react';
import {
  CHECKLIST_ITEMS,
  EPIRB_TITLE,
  EPIRB_VESSELS,
  checklistComplete,
  emptyChecklist,
  ensureEpirbRequirement,
  monthEndIso,
  raiseCorrectiveWorkOrder,
  recordEpirbInspection,
  registeredEpirbs,
  unansweredChecklistItems,
  type ChecklistVerdict,
  type EpirbUnit,
  type EpirbVessel,
} from '@/lib/maintenance/epirb';
import type { ComplianceRegistration } from '@/lib/complianceEquipment';
import { safeHref } from '@/lib/genesis-links';
import { FileText, ExternalLink } from 'lucide-react';
import { SafetyVerdictButtons } from '@/components/safety/SafetyVerdictButtons';

const input =
  'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm text-gray-900 outline-none focus:border-gray-900';

function hstParts(): { year: number; month: number; day: number } {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Pacific/Honolulu',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value ?? 0);
  return { year: get('year'), month: get('month'), day: get('day') };
}

/** Current inspection month in HST as YYYY-MM, so month boundaries never use the device clock. */
function hstMonth(): string {
  const { year, month } = hstParts();
  return `${year}-${String(month).padStart(2, '0')}`;
}

/** Today's date in HST as YYYY-MM-DD, independent of the device's local midnight. */
function hstDate(): string {
  const { year, month, day } = hstParts();
  return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

/** The signed-in operator is the inspector; the crew name saved at sign-in is the fallback. */
function useInspectorName(): string {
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

/**
 * Registration details per unit. Shows the authoritative document reference and its
 * expiry, a View Registration Document button that opens the original document, and an
 * explicit flag when the registration is missing, expired, or unverified. A missing or
 * expired registration never blocks the inspection and never auto-passes a physical
 * check; it only draws the employee's attention to the discrepancy.
 */
function RegistrationBlock({
  registration,
  vessel,
  initialDiscrepancy,
  onDiscrepancy,
}: {
  registration: ComplianceRegistration | null;
  vessel: string;
  initialDiscrepancy?: string;
  onDiscrepancy: (note: string) => void;
}) {
  const [discrepancy, setDiscrepancy] = useState(initialDiscrepancy ?? '');
  const href = registration ? safeHref(registration.documentUrl) : undefined;

  if (!registration) {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-3">
        <p className="flex items-center gap-2 text-xs font-black text-amber-900">
          <ShieldCheck size={14} className="shrink-0" />
          No registration on record
        </p>
        <p className="mt-1 text-xs leading-5 text-amber-800">
          No EPIRB registration document was found for {vessel}. Record the beacon HEX ID
          and serial above, and add the registration to the Compliance Library.
        </p>
      </div>
    );
  }

  const expired = registration.expirationDate && registration.expirationDate < hstDate();
  const expiring = registration.expirationDate
    ? daysUntil(registration.expirationDate) <= 90
    : false;
  // A registration with no recorded expiry is unverified, never silently "current".
  const unverified = !registration.expirationDate;

  const statusTone = expired
    ? 'bg-red-100 text-red-800'
    : expiring
      ? 'bg-amber-100 text-amber-800'
      : unverified
        ? 'bg-gray-200 text-gray-700'
        : 'bg-emerald-100 text-emerald-800';
  const statusLabel = expired ? 'EXPIRED' : expiring ? 'EXPIRING' : unverified ? 'UNVERIFIED' : 'CURRENT';

  return (
    <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-wide text-gray-500">Registration &amp; compliance</p>
          {registration.documentRef && <p className="mt-1 truncate text-sm font-semibold text-gray-900">{registration.documentRef}</p>}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black ${statusTone}`}>
          {statusLabel}
        </span>
      </div>
      {registration.expirationDate && (
        <p className="mt-1 text-xs text-gray-600">Expires {registration.expirationDate}</p>
      )}
      {unverified && (
        <p className="mt-1 text-xs text-gray-500">No expiration date is recorded on this registration.</p>
      )}
      <p className="mt-1 text-xs leading-5 text-gray-500">
        Verify the beacon identification matches the document and the registration remains current.
      </p>
      {href && (
        <a
          href={href}
          target="_blank"
          rel="noreferrer"
          className="mt-2 inline-flex min-h-11 items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-sm font-bold text-gray-900"
        >
          <FileText size={16} className="shrink-0" />
          View Registration Document
          <ExternalLink size={14} className="shrink-0" />
        </a>
      )}
      <div className="mt-2">
        <label className="text-[11px] font-bold text-gray-600" htmlFor={`epirb-discrepancy-${vessel}`}>
          Discrepancy (beacon vs document)
        </label>
        <input
          id={`epirb-discrepancy-${vessel}`}
          className={`${input} mt-1 min-h-11`}
          value={discrepancy}
          onChange={(event) => { setDiscrepancy(event.target.value); onDiscrepancy(event.target.value); }}
          placeholder="Note any mismatch between the beacon and its registration"
        />
      </div>
    </div>
  );
}

function daysUntil(iso: string): number {
  const end = new Date(`${iso}T00:00:00Z`).getTime();
  if (Number.isNaN(end)) return 99999;
  return Math.ceil((end - Date.now()) / 86400000);
}

/**
 * The EPIRB monthly inspection screen. One form records every registered unit aboard the
 * chosen vessel for the chosen month, each with its own independent checklist, so a
 * second or third EPIRB can never ride along on the first unit's "pass". A failed unit
 * raises a corrective work order and keeps the monthly row open until the unit is
 * documented as corrected and reinspected successfully.
 */
export function EpirbInspectionForm({ onDone }: { onDone: () => void }) {
  const inspector = useInspectorName();
  const [vessel, setVessel] = useState<EpirbVessel>('Calypso');
  const [month, setMonth] = useState<string>(() => hstMonth());
  const [date, setDate] = useState<string>(() => hstDate());
  const [units, setUnits] = useState<EpirbUnit[]>([{
    equipmentId: '', serial: '', model: '', manufacturer: '', hexId: '', categoryI: false, registration: null, discrepancy: '', checklist: emptyChecklist(),
  }]);
  const [notes, setNotes] = useState('');
  const { photos, setPhotos, capture, stage, commit } = useMaintenancePhotoDrafts(vessel, inspector, 'after');
  const photoInput = useRef<HTMLInputElement>(null);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [loadedLibrary, setLoadedLibrary] = useState(false);
  const addPhotos = async (files: File[]) => {
    setPhotoBusy(true);
    for (const file of files) {
      try { const uploaded = await capture(file); setPhotos((current) => [...current, uploaded]); }
      catch (cause) { setError(cause instanceof Error ? cause.message : 'Photo retained for synchronization.'); }
    }
    setPhotoBusy(false);
  };
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ passed: boolean; message: string } | null>(null);

  const monthEnd = useMemo(() => monthEndIso(month), [month]);

  const hydrateFromLibrary = async () => {
    if (loadedLibrary) return;
    const registered = await registeredEpirbs(vessel);
    setLoadedLibrary(true);
    if (registered.length > 0) {
      setUnits(registered);
    }
  };

  const addUnit = () =>
    setUnits((current) => [...current, { equipmentId: '', serial: '', model: '', manufacturer: '', hexId: '', categoryI: false, registration: null, discrepancy: '', checklist: emptyChecklist() }]);
  const removeUnit = (index: number) =>
    setUnits((current) => (current.length === 1 ? current : current.filter((_, i) => i !== index)));

  const setUnitField = (index: number, patch: Partial<EpirbUnit>) =>
    setUnits((current) => current.map((unit, i) => (i === index ? { ...unit, ...patch } : unit)));

  const setUnitCheck = (index: number, key: keyof EpirbUnit['checklist'], value: ChecklistVerdict) =>
    setUnits((current) =>
      current.map((unit, i) => (i === index ? { ...unit, checklist: { ...unit.checklist, [key]: value } } : unit)),
    );

  const unitPasses = (unit: EpirbUnit) => checklistComplete(unit) && !CHECKLIST_ITEMS.some((item) => unit.checklist[item.key] === 'fail');
  const allPass = units.every((unit) => unitPasses(unit));

  const submit = async () => {
    if (saving) return;
    setError('');
    setResult(null);
    // Reject any blank unit row up front: a half-added EPIRB must never be silently dropped.
    if (units.some((unit) => !unit.equipmentId.trim() && !unit.serial.trim())) {
      setError('Every unit needs an equipment ID or serial. Remove any blank row before saving.');
      return;
    }
    if (!inspector.trim()) {
      setError('You are not identified as the inspector. Sign in to record inspections.');
      return;
    }
    // No unit may be saved with an untouched checklist: "not answered" is different from
    // "pass", and a half-finished unit must never be recorded as complete.
    for (let index = 0; index < units.length; index += 1) {
      const unit = units[index];
      const unanswered = unansweredChecklistItems(unit);
      if (unanswered.length > 0) {
        const labels = unanswered
          .map((key) => CHECKLIST_ITEMS.find((item) => item.key === key)?.label ?? key)
          .join(', ');
        setError(`Unit ${index + 1} is incomplete: answer Pass or Fail for ${labels}.`);
        return;
      }
    }
    setSaving(true);
    try {
      // Ensure each unit's monthly row exists before recording.
      for (const unit of units) {
        const id = unit.equipmentId.trim() || unit.serial.trim();
        await ensureEpirbRequirement(vessel, id, month);
      }
      // Persist the primary inspection record FIRST. Photo attachment is a best-effort
      // follow-up and must never block the primary save.
      const inspection = await recordEpirbInspection({
        vessel,
        month,
        units,
        employee: inspector,
        date,
        notes,
        photos: photos.map((photo) => photo.url).join('\n'),
      });

      // The inspection record is now safely persisted; everything below is best-effort
      // follow-up and must never overwrite the primary result with a generic save error.
      const followUps: string[] = [];

      // Raise one corrective work order per failed unit (deduplicated per deficiency).
      for (const unit of units) {
        if (!unitPasses(unit)) {
          const failedLabels = CHECKLIST_ITEMS.filter((item) => unit.checklist[item.key] === 'fail')
            .map((item) => item.label)
            .join('; ');
          const id = unit.equipmentId.trim() || unit.serial.trim();
          try {
            await raiseCorrectiveWorkOrder(vessel, month, id, `Failed checklist items: ${failedLabels}.`, inspector);
          } catch {
            followUps.push(`The deficiency was recorded, but the corrective work order was not created. Please create one manually.`);
          }
        }
      }

      // Photos attach after the primary record is safely on the row.
      try { await stage(inspection.rowId); await commit(inspection.rowId); } catch { followUps.push('The inspection saved, but photos are not attached yet - they will retry automatically.'); }

      const followUpNote = followUps.length > 0 ? ` ${followUps.join(' ')}` : '';
      setResult({
        passed: allPass,
        message: allPass
          ? `EPIRB inspection marked complete for ${vessel} ${month}.${followUpNote}`
          : `Failed inspection recorded for ${vessel}. The inspection stays open until the unit is corrected and reinspected successfully.${followUps.length > 0 ? ' ' + followUps.join(' ') : ''}`,
      });
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'The inspection could not be saved. Check your connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const reset = () => {
    setUnits([{ equipmentId: '', serial: '', model: '', manufacturer: '', hexId: '', categoryI: false, registration: null, discrepancy: '', checklist: emptyChecklist() }]);
    setPhotos([]);
    setNotes('');
    setResult(null);
    setError('');
    setLoadedLibrary(false);
    setDate(hstDate());
  };

  return (
    <div className="fleet-paper mx-auto flex h-full max-w-2xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl">
      <header className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
        <div className="flex items-center gap-3">
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-50 text-emerald-700">
            <LifeBuoy size={20} />
          </span>
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-gray-500">Fleet Maintenance</p>
            <h2 className="text-xl font-black text-black">{EPIRB_TITLE}</h2>
          </div>
        </div>
        <button type="button" onClick={onDone} className="min-h-11 rounded-xl px-3 text-sm font-bold text-gray-600">
          Close
        </button>
      </header>

      <div className="flex-1 overflow-y-auto overscroll-contain p-5 text-gray-900">
        {result ? (
          <div className="space-y-4">
            <div
              className={`flex items-start gap-3 rounded-2xl border p-4 ${
                result.passed ? 'border-emerald-200 bg-emerald-50' : 'border-red-200 bg-red-50'
              }`}
            >
              {result.passed ? (
                <ShieldCheck size={22} className="mt-0.5 shrink-0 text-emerald-700" />
              ) : (
                <AlertTriangle size={22} className="mt-0.5 shrink-0 text-red-700" />
              )}
              <div>
                <p className={`text-sm font-bold ${result.passed ? 'text-emerald-800' : 'text-red-800'}`}>
                  {result.passed ? 'Inspection passed' : 'Inspection completed with deficiencies'}
                </p>
                <p className="mt-1 text-sm text-gray-700">{result.message}</p>
              </div>
            </div>
            <button
              type="button"
              onClick={reset}
              className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-extrabold text-[#17212B]"
            >
              Record another inspection
            </button>
          </div>
        ) : (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              void submit();
            }}
            className="space-y-4"
          >
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">Vessel</label>
                <select
                  className={input}
                  value={vessel}
                  onChange={(event) => {
                    setVessel(event.target.value as EpirbVessel);
                    setLoadedLibrary(false);
                  }}
                >
                  {EPIRB_VESSELS.map((item) => (
                    <option key={item}>{item}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">Month</label>
                <input className={input} type="month" value={month} onChange={(event) => setMonth(event.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">
                  Inspection date
                </label>
                <input className={input} type="date" value={date} onChange={(event) => setDate(event.target.value)} />
              </div>
              <div>
                <label className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">Inspector</label>
                <input className={input} value={inspector} readOnly placeholder="Signed-in operator" />
              </div>
            </div>

            <p className="text-xs text-gray-500">
              Due by <span className="font-bold text-gray-700">{monthEnd || 'month end'}</span> (Hawaii time). Never
              perform an actual distress activation during routine testing; follow the manufacturer&apos;s approved
              self-test procedure and frequency limits.
            </p>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-black uppercase tracking-wide text-gray-700">Registered EPIRBs</h3>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => void hydrateFromLibrary()}
                    className="min-h-11 rounded-xl border border-gray-200 px-3 text-xs font-bold text-gray-600"
                  >
                    Load registered
                  </button>
                  <button
                    type="button"
                    onClick={addUnit}
                    className="min-h-11 rounded-xl border border-emerald-200 bg-emerald-50 px-3 text-sm font-bold text-emerald-700"
                  >
                    + Add EPIRB
                  </button>
                </div>
              </div>

              {units.map((unit, index) => {
                const passed = unitPasses(unit);
                const hasFail = CHECKLIST_ITEMS.some((item) => unit.checklist[item.key] === 'fail');
                return (
                  <div key={index} className="rounded-2xl border border-gray-200 p-4">
                    <div className="mb-3 flex items-center gap-2">
                      <span className="text-xs font-black uppercase tracking-wide text-gray-500">Unit {index + 1}</span>
                      {(unit.equipmentId.trim() || unit.serial.trim()) && (
                        <span
                          className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-black ${
                            hasFail ? 'bg-red-100 text-red-800' : passed ? 'bg-emerald-100 text-emerald-800' : 'bg-gray-100 text-gray-700'
                          }`}
                        >
                          {hasFail ? 'FAIL' : passed ? 'PASS' : 'INCOMPLETE'}
                        </span>
                      )}
                      {units.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeUnit(index)}
                          className="ml-auto min-h-11 rounded-md px-2 text-xs font-bold text-gray-400 hover:text-red-600"
                        >
                          Remove
                        </button>
                      )}
                    </div>

                    <div className="space-y-2">
                      <input
                        className={input}
                        value={unit.equipmentId}
                        onChange={(event) => setUnitField(index, { equipmentId: event.target.value })}
                        placeholder="Equipment ID"
                      />
                      <div className="grid grid-cols-2 gap-2">
                        <input
                          className={input}
                          value={unit.serial}
                          onChange={(event) => setUnitField(index, { serial: event.target.value })}
                          placeholder="Serial number"
                        />
                        <input
                          className={input}
                          value={unit.model}
                          onChange={(event) => setUnitField(index, { model: event.target.value })}
                          placeholder="Model"
                        />
                      </div>
                      <input
                        className={input}
                        value={unit.manufacturer}
                        onChange={(event) => setUnitField(index, { manufacturer: event.target.value })}
                        placeholder="Manufacturer"
                      />
                      <input
                        className={input}
                        value={unit.hexId}
                        onChange={(event) => setUnitField(index, { hexId: event.target.value })}
                        placeholder="Beacon HEX ID / UIN"
                      />
                      <RegistrationBlock
                        registration={unit.registration}
                        vessel={vessel}
                        initialDiscrepancy={unit.discrepancy}
                        onDiscrepancy={(note) => setUnitField(index, { discrepancy: note })}
                      />
                      <label className="flex min-h-12 items-center gap-3 rounded-xl border border-gray-200 bg-gray-50 px-3 text-sm">
                        <input
                          type="checkbox"
                          checked={unit.categoryI}
                          onChange={(event) => setUnitField(index, { categoryI: event.target.checked })}
                          className="h-4 w-4"
                        />
                        Category I (float-free / HRU equipped)
                      </label>
                    </div>

                    <div className="mt-3 space-y-2">
                      {CHECKLIST_ITEMS.map((item) => {
                        const verdict = unit.checklist[item.key];
                        const applicable = !item.categoryIOnly || unit.categoryI;
                        return (
                          <div key={item.key} className={`rounded-xl border p-3 ${applicable ? 'border-gray-200 bg-white' : 'border-gray-100 bg-gray-50 opacity-60'}`}>
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="text-sm font-semibold text-gray-900">{item.label}</p>
                                {applicable && (
                                  <p className="mt-0.5 text-xs text-gray-500">{item.hint}</p>
                                )}
                              </div>
                              {applicable ? (
                                <VerdictSwitch
                                  verdict={verdict}
                                  onChange={(value) => setUnitCheck(index, item.key, value)}
                                />
                              ) : (
                                <span className="shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-bold text-gray-500">N/A</span>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            <div>
              <label className="mb-1 block text-xs font-black uppercase tracking-wide text-gray-500">Notes</label>
              <textarea
                className={`${input} min-h-20 py-3`}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Anything the operator or reviewer should know"
              />
            </div>

            <section aria-label="Inspection photos">
              <p className="mb-2 text-xs font-black uppercase text-gray-500">Inspection photos</p>
              <div className="grid grid-cols-2 gap-3">
                <button type="button" disabled={saving || photoBusy} onClick={() => { if (photoInput.current) { photoInput.current.setAttribute('capture', 'environment'); photoInput.current.click(); } }} className="min-h-12 rounded-xl border border-gray-300 px-3 font-bold">Take Photo</button>
                <button type="button" disabled={saving || photoBusy} onClick={() => { if (photoInput.current) { photoInput.current.removeAttribute('capture'); photoInput.current.click(); } }} className="min-h-12 rounded-xl border border-gray-300 px-3 font-bold">Photo Library</button>
              </div>
              <input ref={photoInput} type="file" accept="image/*" multiple className="photofield" aria-label="Choose inspection photos" onChange={(event) => { const files = Array.from(event.target.files || []); event.target.value = ''; void addPhotos(files); }} />
              {photos.map((photo) => <p key={photo.url} className="mt-2 truncate text-sm">{photo.fileName} - ready to attach</p>)}
              {photoBusy && <p role="status" className="mt-2 text-sm">Preparing inspection photos...</p>}
            </section>
            {error && (
              <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">
                {error}
              </p>
            )}

            <footer className="border-t border-gray-200 pt-4">
              {!allPass && units.some((unit) => unit.equipmentId.trim() || unit.serial.trim()) && (
                <p className="mb-2 flex items-center gap-2 rounded-xl bg-amber-50 p-3 text-xs font-bold text-amber-800">
                  <Wrench size={16} className="shrink-0" />
                  One or more items fail: a corrective work order will be raised and this inspection stays open until
                  corrected and reinspected.
                </p>
              )}
              <button
                disabled={saving}
                type="submit"
                className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-extrabold text-[#17212B] disabled:opacity-70"
              >
                {saving ? (
                  <>
                    <Loader2 size={16} className="animate-spin" /> Saving inspection…
                  </>
                ) : (
                  'SAVE & COMPLETE INSPECTION'
                )}
              </button>
            </footer>
          </form>
        )}
      </div>
    </div>
  );
}

/**
 * The EPIRB checklist verdict: the shared Pass / Fail control plus the N/A
 * option this checklist needs. `pass` and `fail` map straight onto the shared
 * control's labels, and the stored `ChecklistVerdict` values are unchanged.
 */
function VerdictSwitch({ verdict, onChange }: { verdict: ChecklistVerdict; onChange: (value: ChecklistVerdict) => void }) {
  return (
    <div className="flex shrink-0 flex-wrap items-stretch justify-end gap-2">
      <div className="w-[13rem]">
        <SafetyVerdictButtons
          label="Checklist item"
          value={verdict === 'pass' ? 'Pass' : verdict === 'fail' ? 'Fail' : ''}
          onChange={(next) => onChange(next === 'Pass' ? 'pass' : 'fail')}
        />
      </div>
      <button
        type="button"
        aria-pressed={verdict === 'na'}
        onClick={() => onChange('na')}
        className={`flex min-h-14 min-w-14 flex-col items-center justify-center gap-0.5 rounded-xl border-2 px-2 text-[11px] font-bold ${
          verdict === 'na' ? 'border-gray-400 bg-gray-200 text-gray-700' : 'border-slate-300 bg-slate-100 text-slate-500'
        }`}
      >
        <Minus size={18} />
        <span>N/A</span>
      </button>
    </div>
  );
}
