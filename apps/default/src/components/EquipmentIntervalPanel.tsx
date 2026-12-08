import { useEffect, useMemo, useState } from 'react';
import { CalendarCheck, Check, Repeat } from 'lucide-react';
import { createNode } from '@/lib/genesis-data';
import {
  EQUIPMENT_CATEGORIES,
  LIBRARY_VESSELS,
  loadEquipmentLibrary,
  type EquipmentCategory,
  type EquipmentRecord,
} from '@/lib/equipmentLibrary';
import { SERVICE_SETTINGS_PROJECT_ID, type ServiceSetting } from '@/lib/serviceSettings';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';

type Props = {
  /** The boat the library was opened on. Every new interval starts on it. */
  defaultVessel: string;
  /** Intervals already saved, so a duplicate is called out before it is written. */
  settings: ServiceSetting[];
  onSaved?: () => void;
};

const input =
  'mt-1 min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 outline-none focus:border-gray-900';

/** Spelling-insensitive vessel token, so QuickSilver, Quicksilver and quicksilver agree. */
const vesselToken = (name: string) => (name || '').toLowerCase().replace(/[^a-z]/g, '');

/** Casing the maintenance records use for each library vessel. */
const boatLabel = (vessel: string) => {
  const match = LIBRARY_VESSELS.find((name) => vesselToken(name) === vesselToken(vessel));
  return match === 'QuickSilver' ? 'Quicksilver' : match ?? vessel;
};

/**
 * One interval, written to the same service settings every vessel already reads, so the
 * new equipment starts producing due dates and forecasts the first time it is saved.
 * Nothing here is copied from another boat: the component starts from the chosen vessel's
 * own equipment list.
 */
export function EquipmentIntervalPanel({ defaultVessel, settings, onSaved }: Props) {
  const [equipment, setEquipment] = useState<EquipmentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [equipmentId, setEquipmentId] = useState('');
  // The schedule matches a work order by its system, so the interval carries the equipment's
  // own category and is editable when the crew files work under a broader system.
  const [component, setComponent] = useState('');
  const [serviceType, setServiceType] = useState('Oil change');
  const [inspection, setInspection] = useState(false);
  const [hourInterval, setHourInterval] = useState('');
  const [calendarIntervalDays, setCalendarIntervalDays] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState('');
  const [savedMessage, setSavedMessage] = useState('');

  const boat = useMemo(() => boatLabel(defaultVessel), [defaultVessel]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setLoadError('');
    void loadEquipmentLibrary()
      .then((records) => {
        if (!live) return;
        const target = vesselToken(defaultVessel);
        setEquipment(records.filter((record) => vesselToken(record.vessel) === target));
      })
      .catch(() => {
        if (live) setLoadError('This boat’s equipment could not be loaded. Check the connection and try again.');
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [defaultVessel]);

  // A record chosen on the card, or the first unit aboard, so one tap is enough after
  // entering the interval itself.
  const chosen = equipment.find((record) => record.id === equipmentId) ?? equipment[0] ?? null;
  const categoryOf = chosen?.category ?? '';
  // Following the unit's own category unless the crew typed their own term for it.
  const componentValue = component || categoryOf;
  // The interval belongs to the unit itself, not only to its category, so the register row's
  // own ID is what a work order on that unit finds again.
  const unitKey = (chosen?.equipmentId || chosen?.name || '').trim();
  const setChosen = (id: string) => {
    setEquipmentId(id);
    setComponent('');
  };

  const save = async () => {
    if (!chosen) {
      setMessage('Add a piece of equipment to this boat before setting an interval.');
      return;
    }
    if (!serviceType.trim()) {
      setMessage('Name the service or inspection this interval covers.');
      return;
    }
    if (!componentValue.trim()) {
      setMessage('Say which system or component this interval belongs to.');
      return;
    }
    if (!hourInterval && !calendarIntervalDays) {
      setMessage('Give the interval in engine hours, in days, or both.');
      return;
    }
    const duplicate = settings.find(
      (setting) =>
        setting.boat.trim().toLowerCase() === boat.toLowerCase() &&
        (setting.equipmentId || '').trim().toLowerCase() === unitKey.toLowerCase() &&
        setting.serviceType.trim().toLowerCase() === serviceType.trim().toLowerCase(),
    );
    setSaving(true);
    setMessage('');
    setSavedMessage('');
    try {
      const fields: Record<string, string> = {
        '/text': `${boat} - ${componentValue.trim()} - ${serviceType.trim()}`,
        '/attributes/@boatcf': boat,
        '/attributes/@compcf': componentValue.trim(),
        '/attributes/@svcfcf': serviceType.trim(),
      };
      if (unitKey) fields['/attributes/@eqidcf'] = unitKey;
      if (hourInterval) fields['/attributes/@hrint'] = hourInterval;
      if (calendarIntervalDays) fields['/attributes/@dayint'] = calendarIntervalDays;
      if (chosen.side === 'Port' || chosen.side === 'Starboard') {
        fields['/attributes/@metercf'] = chosen.side.toLowerCase();
      }
      const noteParts = [inspection ? 'Inspection requirement' : '', notes.trim()].filter(Boolean);
      if (noteParts.length) fields['/attributes/@notecf'] = noteParts.join(' · ');
      await createNode(SERVICE_SETTINGS_PROJECT_ID, fields);
      setSavedMessage(
        duplicate
          ? `Saved. ${boat} already had this interval, so the most recent one is used.`
          : `Saved for ${chosen.name} on ${boat}. It now sets the due date and forecast on that unit's ${componentValue} work.`,
      );
      setHourInterval('');
      setCalendarIntervalDays('');
      setNotes('');
      onSaved?.();
    } catch {
      setMessage('This interval was not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  const fieldset = 'rounded-2xl border border-gray-200 bg-white p-4';

  return (
    <section aria-labelledby="equipment-intervals-title" className={fieldset}>
      <h3 id="equipment-intervals-title" className="flex items-center gap-2 text-sm font-black" style={{ color: MAINTENANCE_NAVY }}>
        <Repeat size={17} aria-hidden /> Service intervals and inspections
      </h3>
      <p className="mt-1 text-xs font-semibold leading-snug text-gray-600">
        Set a recurring interval on one unit aboard {boat}. It is saved against that unit, so due dates and
        forecasts start on the next refresh and other units are left alone.
      </p>

      {loadError ? (
        <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-xs font-bold text-red-700">{loadError}</p>
      ) : loading ? (
        <div className="mt-3 space-y-2">
          <div className="h-12 animate-pulse rounded-xl bg-gray-200 motion-reduce:animate-none" />
          <div className="h-12 animate-pulse rounded-xl bg-gray-200 motion-reduce:animate-none" />
        </div>
      ) : equipment.length === 0 ? (
        <p className="mt-3 rounded-xl bg-[#F7F8FA] p-3 text-xs font-semibold text-gray-600">
          No equipment is registered for {boat} yet. Add a unit first, then its interval can be set here.
        </p>
      ) : (
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-xs font-extrabold text-gray-700">Equipment</span>
            <select
              className={input}
              value={chosen?.id ?? ''}
              onChange={(event) => setChosen(event.target.value)}
            >
              {equipment.map((record) => (
                <option key={record.id} value={record.id}>
                  {record.name}
                  {record.category ? ` · ${record.category}` : ''}
                </option>
              ))}
            </select>
          </label>

          <label className="block">
            <span className="text-xs font-extrabold text-gray-700">Service type</span>
            <input
              className={input}
              value={serviceType}
              onChange={(event) => setServiceType(event.target.value)}
              placeholder="Oil change"
              autoComplete="off"
            />
          </label>

          <label className="block">
            <span className="text-xs font-extrabold text-gray-700">System on the work order</span>
            <input
              className={input}
              list="equipment-interval-systems"
              value={componentValue}
              onChange={(event) => setComponent(event.target.value)}
              placeholder={EQUIPMENT_CATEGORIES[0] as EquipmentCategory}
              autoComplete="off"
            />
            <datalist id="equipment-interval-systems">
              {EQUIPMENT_CATEGORIES.map((category) => (
                <option key={category} value={category} />
              ))}
            </datalist>
          </label>

          <label className="block">
            <span className="text-xs font-extrabold text-gray-700">Every how many engine hours</span>
            <input
              className={input}
              type="number"
              inputMode="numeric"
              min="0"
              value={hourInterval}
              onChange={(event) => setHourInterval(event.target.value)}
              placeholder="250"
            />
          </label>

          <label className="block">
            <span className="text-xs font-extrabold text-gray-700">Or every how many days</span>
            <input
              className={input}
              type="number"
              inputMode="numeric"
              min="0"
              value={calendarIntervalDays}
              onChange={(event) => setCalendarIntervalDays(event.target.value)}
              placeholder="180"
            />
          </label>

          <label className="flex min-h-12 items-center gap-3 rounded-xl border border-gray-300 bg-white px-3 sm:col-span-2">
            <input
              type="checkbox"
              className="h-5 w-5 shrink-0 accent-[#12294A]"
              checked={inspection}
              onChange={(event) => setInspection(event.target.checked)}
            />
            <span className="flex items-center gap-2 text-xs font-extrabold text-gray-700">
              <CalendarCheck size={16} aria-hidden />This interval is an inspection requirement
            </span>
          </label>

          <label className="block sm:col-span-2">
            <span className="text-xs font-extrabold text-gray-700">Notes</span>
            <textarea
              className={`${input} min-h-20 py-2`}
              rows={2}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Part numbers, filter spec, who signs it off"
            />
          </label>

          <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
            <button
              type="button"
              onClick={() => void save()}
              disabled={saving}
              className="flex min-h-12 items-center gap-2 rounded-xl px-4 text-sm font-black text-white disabled:opacity-60"
              style={{ background: MAINTENANCE_NAVY }}
            >
              <Check size={16} aria-hidden />{saving ? 'Saving' : 'Save interval'}
            </button>
            {message ? <p role="alert" className="text-xs font-bold text-red-700">{message}</p> : null}
            {savedMessage ? <p className="text-xs font-bold text-gray-700">{savedMessage}</p> : null}
          </div>
        </div>
      )}
    </section>
  );
}
