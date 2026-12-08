// Edit Equipment Information: the information sheet of one library record.
//
// Every value here is written to the FLEET EQUIPMENT LIBRARY row it came from, on the
// record's permanent id. A blank field is saved as blank (so a wrong figure can be
// corrected away); nothing is generated, and no work order, schedule or hour reading
// is touched.
import { useMemo, useState } from 'react';
import { Check, Loader2, Plus, Trash2, X } from 'lucide-react';
import {
  EQUIPMENT_CATEGORIES,
  EQUIPMENT_STATUSES,
  LIBRARY_VESSELS,
  SIDE_LABELS,
  saveEquipmentDetails,
  type EquipmentCategory,
  type EquipmentEditable,
  type EquipmentRecord,
  type EquipmentSideLabel,
} from '@/lib/equipmentLibrary';

const vesselLabel = (value: string) => (value || '').replace(/\bquicksilver\b/gi, 'QuickSilver');

const fromRecord = (record: EquipmentRecord): EquipmentEditable => ({
  name: record.name,
  vessel: record.vessel,
  category: record.category,
  side: record.side,
  status: record.status || 'Active',
  location: record.location,
  manufacturer: record.manufacturer,
  model: record.model,
  serial: record.serial,
  partNumber: record.partNumber,
  installationDate: record.installationDate,
  ratedPower: record.ratedPower,
  rpm: record.rpm,
  voltage: record.voltage,
  oilCapacity: record.oilCapacity,
  coolantCapacity: record.coolantCapacity,
  transmissionFluid: record.transmissionFluid,
  fluidCapacities: record.fluidCapacities,
  operatingHours: record.operatingHours,
  otherSpecs: record.otherSpecs,
  notes: record.notes,
});

type FieldKey = keyof EquipmentEditable;

const TEXT_FIELDS: { key: FieldKey; label: string; placeholder?: string; hint?: string; wide?: boolean }[] = [
  { key: 'manufacturer', label: 'Manufacturer', placeholder: 'Only if known' },
  { key: 'model', label: 'Model' },
  { key: 'serial', label: 'Serial number' },
  { key: 'partNumber', label: 'Manufacturer part number' },
  { key: 'location', label: 'Equipment location aboard', placeholder: 'Engine room, starboard side', wide: true },
  { key: 'ratedPower', label: 'Rated power / horsepower', placeholder: 'e.g. 315 hp' },
  { key: 'rpm', label: 'Rated RPM', placeholder: 'e.g. 2800' },
  { key: 'voltage', label: 'Voltage', placeholder: 'e.g. 12 V' },
  { key: 'oilCapacity', label: 'Oil capacity', placeholder: 'e.g. 12 qt' },
  { key: 'coolantCapacity', label: 'Coolant capacity', placeholder: 'e.g. 18 qt' },
  { key: 'transmissionFluid', label: 'Transmission fluid capacity', placeholder: 'e.g. 6 qt' },
  { key: 'operatingHours', label: 'Operating hours on record', hint: 'A reading typed here is a note on the record. Live hour tracking is unchanged.' },
];

/**
 * Only the specification groups that fit this equipment are offered, so a pump is
 * never given engine fluid capacities by default. Any group can still be opened.
 */
const SPEC_GROUPS: { id: string; label: string; matches: (record: EquipmentRecord) => boolean; keys: FieldKey[] }[] = [
  {
    id: 'engine',
    label: 'Engine / power figures',
    matches: (record) => /Main Engines|Generators|Transmissions/i.test(record.category),
    keys: ['ratedPower', 'rpm', 'voltage', 'oilCapacity', 'coolantCapacity', 'transmissionFluid'],
  },
];

/** Extra specifications are kept as "Label | Value" lines in the record's own spec field. */
type CustomSpec = { label: string; value: string };

const splitSpecLine = (line: string): CustomSpec => {
  const [head, ...rest] = line.split('|').map((part) => part.trim());
  return rest.length ? { label: head, value: rest.join(' | ') } : { label: line.trim(), value: '' };
};

const parseCustomSpecs = (raw: string): CustomSpec[] =>
  (raw || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map(splitSpecLine);

const joinCustomSpecs = (specs: CustomSpec[]): string =>
  specs
    .filter((spec) => spec.label.trim() || spec.value.trim())
    .map((spec) => (spec.label.trim() ? `${spec.label.trim()} | ${spec.value.trim()}` : spec.value.trim()))
    .join('\n');

const blankSpec = (): CustomSpec => ({ label: '', value: '' });

export type EquipmentEditSheetProps = {
  record: EquipmentRecord;
  onClose: () => void;
  onSaved: (record: EquipmentRecord) => void;
};

export function EquipmentEditSheet({ record, onClose, onSaved }: EquipmentEditSheetProps) {
  const [form, setForm] = useState<EquipmentEditable>(fromRecord(record));
  const [customSpecs, setCustomSpecs] = useState<CustomSpec[]>(() => parseCustomSpecs(record.otherSpecs));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const set = (changes: Partial<EquipmentEditable>) => setForm((current) => ({ ...current, ...changes }));
  const input =
    'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 outline-none focus:border-gray-900';

  const relevant = useMemo(() => {
    const groups = SPEC_GROUPS.filter((group) => group.matches(record));
    return new Set(groups.flatMap((group) => group.keys));
  }, [record]);

  const shown = TEXT_FIELDS.filter((field) => relevant.has(field.key) || Boolean(form[field.key]));

  const save = async () => {
    if (!form.name.trim()) {
      setError('The equipment name cannot be empty.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await saveEquipmentDetails(record, { ...form, otherSpecs: joinCustomSpecs(customSpecs) });
      onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The changes were not saved. Check the connection and try again.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fleet-paper fixed inset-0 z-[10000] bg-black/45 p-2 backdrop-blur-sm sm:p-4">
      <form
        onSubmit={(event) => { event.preventDefault(); void save(); }}
        className="mx-auto flex h-full max-w-xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
          <div className="min-w-0">
            <p className="text-[10px] font-black uppercase tracking-[0.2em] text-gray-500">Edit equipment information</p>
            <h2 className="truncate text-lg font-black text-black">{record.equipmentId || 'No equipment ID'}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="flex min-h-12 min-w-12 items-center justify-center rounded-xl border border-gray-300 text-gray-700 active:bg-gray-50">
            <X size={20} />
          </button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-4 text-gray-900">
          <p className="rounded-xl bg-[#F7F8FA] p-3 text-xs font-semibold text-gray-600">
            Leave a field blank when it is not known. Nothing is filled in for you, and only this equipment record changes.
          </p>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Equipment name</span>
            <input className={input} value={form.name} onChange={(event) => set({ name: event.target.value })} autoComplete="off" />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Vessel</span>
              <select className={input} value={form.vessel} onChange={(event) => set({ vessel: event.target.value })}>
                {LIBRARY_VESSELS.map((name) => <option key={name} value={name}>{vesselLabel(name)}</option>)}
                {!LIBRARY_VESSELS.includes(form.vessel as (typeof LIBRARY_VESSELS)[number]) && form.vessel && (
                  <option value={form.vessel}>{vesselLabel(form.vessel)}</option>
                )}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Category</span>
              <select className={input} value={form.category} onChange={(event) => set({ category: event.target.value })}>
                {EQUIPMENT_CATEGORIES.map((category: EquipmentCategory) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Port / starboard</span>
              <select className={input} value={form.side} onChange={(event) => set({ side: event.target.value as EquipmentSideLabel | '' })}>
                <option value="">Not specified</option>
                {SIDE_LABELS.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Equipment status</span>
              <select className={input} value={form.status} onChange={(event) => set({ status: event.target.value })}>
                {EQUIPMENT_STATUSES.map((status) => <option key={status} value={status}>{status}</option>)}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Installation date</span>
            <input type="date" className={input} value={form.installationDate} onChange={(event) => set({ installationDate: event.target.value })} />
          </label>

          <div className="grid gap-3 sm:grid-cols-2">
            {shown.map((field) => (
              <label key={field.key} className={`block ${field.wide ? 'sm:col-span-2' : ''}`}>
                <span className="mb-1.5 block text-xs font-extrabold text-gray-700">{field.label}</span>
                <input
                  className={input}
                  value={form[field.key]}
                  placeholder={field.placeholder}
                  autoComplete="off"
                  onChange={(event) => set({ [field.key]: event.target.value } as Partial<EquipmentEditable>)}
                />
                {field.hint && <span className="mt-1 block text-[11px] font-semibold text-gray-500">{field.hint}</span>}
              </label>
            ))}
          </div>

          {form.fluidCapacities && (
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Fluid capacities (earlier note)</span>
              <input className={input} value={form.fluidCapacities} onChange={(event) => set({ fluidCapacities: event.target.value })} />
            </label>
          )}

          <div>
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Other equipment-specific specifications</span>
            <div className="space-y-2">
              {customSpecs.map((spec, index) => (
                <div key={index} className="flex items-start gap-2">
                  <input
                    className={input}
                    value={spec.label}
                    placeholder="Name, e.g. Impeller part number"
                    autoComplete="off"
                    aria-label={`Specification ${index + 1} name`}
                    onChange={(event) => setCustomSpecs((current) => current.map((entry, position) => (position === index ? { ...entry, label: event.target.value } : entry)))}
                  />
                  <input
                    className={input}
                    value={spec.value}
                    placeholder="Value"
                    autoComplete="off"
                    aria-label={`Specification ${index + 1} value`}
                    onChange={(event) => setCustomSpecs((current) => current.map((entry, position) => (position === index ? { ...entry, value: event.target.value } : entry)))}
                  />
                  <button
                    type="button"
                    onClick={() => setCustomSpecs((current) => current.filter((_, position) => position !== index))}
                    aria-label={`Remove specification ${index + 1}`}
                    className="flex min-h-12 min-w-11 shrink-0 items-center justify-center rounded-xl border border-gray-300 text-gray-600 active:bg-gray-50"
                  >
                    <Trash2 size={16} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setCustomSpecs((current) => [...current, blankSpec()])}
                className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-dashed border-gray-400 bg-white text-sm font-black text-gray-800 active:bg-gray-50"
              >
                <Plus size={16} />Add a specification field
              </button>
            </div>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Notes</span>
            <textarea className={`${input} min-h-20 py-3`} value={form.notes} onChange={(event) => set({ notes: event.target.value })} />
          </label>

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
        </div>

        <footer className="border-t border-gray-200 p-3">
          <button
            type="submit"
            disabled={saving}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-black text-[#17212B] disabled:opacity-70"
          >
            {saving ? <Loader2 size={18} className="animate-spin motion-reduce:animate-none" /> : <Check size={18} />}
            {saving ? 'Saving...' : 'Save equipment information'}
          </button>
        </footer>
      </form>
    </div>
  );
}
