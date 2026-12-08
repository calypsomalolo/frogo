// FLEET EQUIPMENT LIBRARY screen.
//
// Lists every registered piece of equipment by vessel, then by equipment category,
// and opens the existing mobile Equipment Card for the row selected. Adding a record
// asks only for the identity needed to tell one unit from another; every other field
// is filled in later on the record itself.
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft, ChevronRight, Image as ImageIcon, Loader2, Plus, RefreshCw, Search, Ship, Wrench,
} from 'lucide-react';
import {
  EQUIPMENT_CATEGORIES,
  LIBRARY_VESSELS,
  SIDE_LABELS,
  createEquipmentRecord,
  groupLibrary,
  loadEquipmentLibrary,
  peekEquipmentLibrary,
  type EquipmentCategory,
  type EquipmentRecord,
  type EquipmentSideLabel,
} from '@/lib/equipmentLibrary';
import { uploadFile } from '@/lib/genesis-data';
import { loadServiceSettings, type ServiceSetting } from '@/lib/serviceSettings';
import { EquipmentIntervalPanel } from '@/components/EquipmentIntervalPanel';
import {
  type EngineBoat,
  type EngineSide,
  type LatestEngineHours,
} from '@/lib/engineData';
import { loadIndexedEngineHours } from '@/lib/engineHoursIndex';
import { DeferredImage } from '@/components/DeferredImage';

const vesselLabel = (value: string) => (value || '').replace(/\bquicksilver\b/gi, 'QuickSilver');

const initialsFor = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((word) => word[0]?.toUpperCase() ?? '').join('') || 'EQ';

const ENGINE_BOAT_NAMES: Record<string, EngineBoat> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

/** The side a Captain's Log reading belongs to, or null when the record names no engine side. */
const engineSideOf = (record: EquipmentRecord): 'port' | 'starboard' | null => {
  const side = (record.side || '').toLowerCase();
  if (side === 'port' || side === 'starboard') return side;
  const name = record.name.toLowerCase();
  if (/\bport\b/.test(name)) return 'port';
  if (/\bstarboard\b/.test(name)) return 'starboard';
  return null;
};

/**
 * The engine a main-engine record tracks. Anything outside the Main Engines category
 * has no Captain's Log hours column, so it is never given one engine's reading.
 */
const engineRefFor = (record: EquipmentRecord): { boat: EngineBoat; side: EngineSide } | null => {
  if ((record.category || '').trim().toLowerCase() !== 'main engines') return null;
  const side = engineSideOf(record);
  const boat = ENGINE_BOAT_NAMES[(record.vessel || '').trim().toLowerCase()];
  if (!side || !boat) return null;
  return { boat, side };
};

const formatHours = (total: number) => `${Math.round(total).toLocaleString('en-US')}`;

/** Hours for equipment that has no Captain's Log column: the hours on its own record. */
function recordHours(record: EquipmentRecord): string {
  if (record.currentHours != null && record.currentHours > 0) return `${formatHours(record.currentHours)} hrs`;
  return 'Not recorded';
}

/**
 * One engine-hour read for the whole list.
 *
 * One engine-hour read for the whole list: a library screen asks once per distinct engine
 * on it, and a search keystroke or a re-render never restarts those reads.
 */
function useLiveEngineHoursMap(keys: { key: string; boat: EngineBoat; side: EngineSide }[]): Record<string, LatestEngineHours | 'error'> {
  const [live, setLive] = useState<Record<string, LatestEngineHours | 'error'>>({});
  // The dependency is the set of engines, not the row objects, so re-rendering the list
  // never re-reads the logs.
  const signature = keys.map((entry) => entry.key).sort().join('|');
  useEffect(() => {
    let active = true;
    for (const { key, boat, side } of keys) {
      loadIndexedEngineHours(boat, side)
        .then((next) => {
          if (active) setLive((current) => ({ ...current, [key]: next }));
        })
        .catch(() => {
          if (active) setLive((current) => ({ ...current, [key]: 'error' as const }));
        });
    }
    return () => { active = false; };
  }, [signature]);
  return live;
}

const engineKeyOf = (boat: EngineBoat, side: EngineSide) => `${boat}:${side}`;

export type FleetEquipmentLibraryProps = {
  onBack: () => void;
  onOpenEquipment: (record: EquipmentRecord) => void;
  /** Saved records return here so the list shows the new row straight away. */
  initialVessel?: string;
  /** Opens the Add Equipment form on arrival, for a door that means "add one now". */
  startAdding?: boolean;
};

export function FleetEquipmentLibrary({ onBack, onOpenEquipment, initialVessel, startAdding = false }: FleetEquipmentLibraryProps) {
  // A library already read this session paints at once, and every record in it is then
  // in hand for the card a tap opens.
  const [records, setRecords] = useState<EquipmentRecord[]>(() => peekEquipmentLibrary() ?? []);
  const [loading, setLoading] = useState(() => peekEquipmentLibrary() == null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  // The vessel that opened the library owns it: a stored backend spelling ("Quicksilver")
  // is matched to the tab that shows it, so the boat chosen on the home screen is the boat
  // whose records this screen lists and whose records Add Equipment creates.
  const vesselToken = (name: string) => name.toLowerCase().replace(/[^a-z]/g, '');
  const [vessel, setVessel] = useState<string>(() =>
    LIBRARY_VESSELS.find((name) => vesselToken(name) === vesselToken(initialVessel ?? '')) ?? 'Calypso',
  );
  const [showAdd, setShowAdd] = useState(startAdding);
  // Intervals already saved for the fleet, so the interval form can spot a duplicate before
  // it writes one. They are only read here; the form itself writes a single row.
  const [settings, setSettings] = useState<ServiceSetting[]>([]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      setRecords(await loadEquipmentLibrary());
    } catch {
      setError('The equipment library could not be loaded. Check the connection and try again.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  // A settings read never blocks the library: a failure just leaves the duplicate hint off.
  const reloadSettings = useCallback(async () => {
    try {
      setSettings(await loadServiceSettings());
    } catch {
      setSettings([]);
    }
  }, []);
  useEffect(() => { void reloadSettings(); }, [reloadSettings]);

  const groups = useMemo(() => groupLibrary(records), [records]);
  const searching = query.trim().length > 0;
  const results = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return [];
    return records.filter((record) =>
      `${record.name} ${record.vessel} ${record.category} ${record.manufacturer} ${record.model} ${record.serial} ${record.equipmentId} ${record.location}`
        .toLowerCase()
        .includes(needle),
    );
  }, [query, records]);

  // The chosen vessel always owns the list, with its own empty state when it has no
  // records yet: falling back to another boat would let a Malolo save look lost.
  const activeGroup = groups.find((group) => group.vessel === vessel) ?? groups[0];

  // One hour read per distinct main engine on this screen, shared by every row.
  const engineRows = useMemo(() => {
    const seen = new Set<string>();
    const list: { key: string; boat: EngineBoat; side: EngineSide }[] = [];
    for (const record of records) {
      const engine = engineRefFor(record);
      if (!engine) continue;
      const key = engineKeyOf(engine.boat, engine.side);
      if (seen.has(key)) continue;
      seen.add(key);
      list.push({ key, boat: engine.boat, side: engine.side });
    }
    return list;
  }, [records]);
  const liveHours = useLiveEngineHoursMap(engineRows);

  return (
    <div className="fleet-paper fixed inset-0 z-[9990] overflow-hidden bg-[#F7F8FA] text-gray-900">
      <div className="mx-auto flex h-full max-w-[1100px] flex-col">
        <header className="sticky top-0 z-20 border-b border-gray-200 bg-white px-4 py-3 shadow-sm" style={{ paddingTop: 'max(env(safe-area-inset-top, 0px), 14px)' }}>
          <div className="flex min-h-12 items-center gap-3">
            <button type="button" onClick={onBack} aria-label="Back to Fleet Maintenance" className="flex min-h-12 shrink-0 items-center justify-center gap-1.5 rounded-xl border border-gray-300 bg-white px-2.5 text-[15px] font-bold text-gray-900 active:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500">
              <ArrowLeft size={20} aria-hidden="true" />
              Back
            </button>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-black uppercase tracking-[0.24em] text-gray-500">Fleet Maintenance</p>
              <h1 className="truncate text-xl font-black tracking-tight text-black md:text-2xl">FLEET EQUIPMENT LIBRARY</h1>
            </div>
            <button
              type="button"
              onClick={() => setShowAdd(true)}
              className="flex min-h-11 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-3 text-sm font-black text-[#17212B] active:opacity-80 md:px-4"
            >
              <Plus size={18} /><span className="hidden sm:inline">Add Equipment</span><span className="sm:hidden">Add</span>
            </button>
          </div>
        </header>

        <main className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pb-10 pt-4">
          <div className="mb-4 flex items-center gap-2 rounded-xl border border-gray-300 bg-white px-3">
            <Search size={17} className="shrink-0 text-gray-400" />
            <input
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Search equipment, serial number, ID"
              aria-label="Search the equipment library"
              className="min-h-12 w-full bg-transparent text-sm font-semibold text-gray-900 outline-none placeholder:text-gray-400"
            />
          </div>

          {loading ? (
            <div className="space-y-3">
              <div className="h-12 animate-pulse rounded-xl bg-gray-200 motion-reduce:animate-none" />
              <div className="h-24 animate-pulse rounded-2xl bg-gray-200 motion-reduce:animate-none" />
              <div className="h-24 animate-pulse rounded-2xl bg-gray-200 motion-reduce:animate-none" />
            </div>
          ) : error ? (
            <div className="rounded-2xl border border-red-300 bg-red-50 p-6 text-center">
              <p className="text-sm font-semibold text-red-900">{error}</p>
              <button type="button" onClick={() => void load()} className="mt-3 inline-flex min-h-11 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-4 text-sm font-black text-[#17212B]"><RefreshCw size={16} />Try again</button>
            </div>
          ) : records.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
              <Wrench className="mx-auto text-gray-400" />
              <p className="mt-3 font-extrabold text-black">No equipment is registered yet</p>
              <p className="mt-1 text-sm text-gray-600">Add the first piece of equipment to start the registry. Existing maintenance records are not imported automatically.</p>
              <button type="button" onClick={() => setShowAdd(true)} className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 text-sm font-black text-[#17212B]"><Plus size={18} />Add Equipment</button>
            </div>
          ) : searching ? (
            <section>
              <h2 className="text-sm font-black uppercase tracking-wide text-gray-500">{results.length} matching record{results.length === 1 ? '' : 's'}</h2>
              {results.length ? (
                <ul className="mt-3 space-y-2">
                  {results.map((record) => <li key={record.id}><RecordRow record={record} onOpen={onOpenEquipment} liveHours={liveHours} /></li>)}
                </ul>
              ) : (
                <p className="mt-3 rounded-xl bg-white p-4 text-sm font-semibold text-gray-600">Nothing in the library matches that search.</p>
              )}
            </section>
          ) : (
            <div className="space-y-5">
              <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Vessel">
                {LIBRARY_VESSELS.map((name) => {
                  const count = groups.find((group) => group.vessel === name)?.count ?? 0;
                  const selected = vesselToken(activeGroup?.vessel ?? '') === vesselToken(name);
                  return (
                    <button
                      key={name}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      onClick={() => setVessel(name)}
                      className={`flex min-h-11 shrink-0 items-center gap-2 rounded-xl border px-4 text-sm font-black ${selected ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-gray-900'}`}
                    >
                      <Ship size={16} />{vesselLabel(name)}
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-black ${selected ? 'bg-white text-[#8A6B2E]' : 'bg-gray-100 text-gray-700'}`}>{count}</span>
                    </button>
                  );
                })}
              </div>

              {activeGroup ? (
                <div className="space-y-4">
                  <div className="flex items-end justify-between gap-3 border-b border-[#E6DCC0] pb-2">
                    <h2 className="flex items-center gap-2 text-lg font-black tracking-tight text-black">
                      <Ship size={18} className="text-[#8A6B2E]" />
                      {vesselLabel(activeGroup.vessel)}
                    </h2>
                    <span className="text-xs font-bold text-gray-600">
                      {activeGroup.count} equipment record{activeGroup.count === 1 ? '' : 's'}
                    </span>
                  </div>
                  {activeGroup.groups.map((group) => (
                    <section key={group.category} className="overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm">
                      <h2 className="flex items-center justify-between gap-3 border-b border-gray-200 px-4 py-3">
                        <span className="text-sm font-black uppercase tracking-wide text-gray-700">{group.category}</span>
                        <span className="text-xs font-bold text-gray-500">{group.records.length}</span>
                      </h2>
                      <ul className="divide-y divide-gray-100">
                        {group.records.map((record) => <li key={record.id}><RecordRow record={record} onOpen={onOpenEquipment} liveHours={liveHours} /></li>)}
                      </ul>
                    </section>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-gray-300 bg-white p-8 text-center">
                  <Ship className="mx-auto text-gray-400" />
                  <p className="mt-3 font-extrabold text-black">No equipment registered for {vesselLabel(vessel)}</p>
                  <p className="mt-1 text-sm text-gray-600">Add a record for each physical unit aboard this vessel.</p>
                  <button type="button" onClick={() => setShowAdd(true)} className="mt-4 inline-flex min-h-12 items-center gap-2 rounded-xl border border-[#C6A86A] bg-[#FDF8EC] px-5 text-sm font-black text-[#17212B]"><Plus size={18} />Add Equipment</button>
                </div>
              )}

              {/* Intervals belong to the boat on screen: the form starts from that boat's own
                  equipment, never another vessel's list. */}
              <EquipmentIntervalPanel
                key={vessel}
                defaultVessel={vessel}
                settings={settings}
                onSaved={() => void reloadSettings()}
              />
            </div>
          )}
        </main>
      </div>

      {showAdd && (
        <AddEquipmentSheet
          defaultVessel={activeGroup?.vessel ?? vessel}
          onClose={() => setShowAdd(false)}
          onSaved={async (saved) => {
            setShowAdd(false);
            // `vessel` is chosen from LIBRARY_VESSELS, so the saved label lines up with a
            // tab even when it arrives spelled in the backend's own casing.
            setVessel(LIBRARY_VESSELS.find((name) => vesselToken(name) === vesselToken(saved.vessel)) ?? vessel);
            await load();
            // Open the new record's card straight away, so it can be completed later.
            onOpenEquipment(saved);
          }}
        />
      )}
    </div>
  );
}

/** One line of the specification block, or "Not recorded" so a blank column is never silent. */
function SpecLine({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] font-black uppercase tracking-[0.14em] text-gray-500">{label}</dt>
      <dd className={`mt-0.5 truncate text-sm font-bold ${value ? 'text-black' : 'text-gray-500'}`}>{value || 'Not recorded'}</dd>
    </div>
  );
}

function RecordRow({
  record,
  onOpen,
  liveHours,
}: {
  record: EquipmentRecord;
  onOpen: (record: EquipmentRecord) => void;
  liveHours: Record<string, LatestEngineHours | 'error'>;
}) {
  const vessel = record.vessel ? vesselLabel(record.vessel) : '';
  const engine = engineRefFor(record);
  const live = engine ? liveHours[engineKeyOf(engine.boat, engine.side)] ?? null : null;
  // A main engine's hours come from its Captain's Log and nowhere else: with no valid
  // log reading the card says "Not recorded" rather than borrowing a stored figure.
  const hours = engine
    ? live === 'error'
      ? 'Log unavailable'
      : live?.hours
        ? `${formatHours(Number(live.hours))} hrs`
        : live
          ? 'Not recorded'
          : 'Reading log…'
    : recordHours(record);
  return (
    // A div with button semantics: the whole row is the tap target, and nothing is
    // nested inside it that would be invalid inside a real button.
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(record)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen(record);
        }
      }}
      aria-label={`Open ${record.name}${vessel ? `, ${vessel}` : ''}`}
      className="w-full cursor-pointer select-none px-3 py-3 text-left active:bg-gray-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#8A6B2E] sm:px-4"
    >
      <div className="flex items-start gap-3">
        <span className="relative flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-gray-200 bg-gray-100">
          {record.mainPhoto ? (
            <DeferredImage src={record.mainPhoto} alt={`${record.name} photograph`} />
          ) : record.name ? (
            <span className="text-sm font-black text-gray-600">{initialsFor(record.name)}</span>
          ) : (
            <ImageIcon size={20} className="text-gray-400" />
          )}
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="min-w-0 truncate text-base font-black leading-tight text-black">{record.name}</h3>
            <span className="mt-0.5 inline-flex shrink-0 items-center gap-1.5 rounded-full border border-[#D8C48E] bg-[#FDF8EC] px-2 py-0.5 text-[10px] font-black uppercase tracking-wide text-[#6B5426]">
              <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${record.status === 'Active' ? 'bg-[#2E8B57]' : record.status === 'Out of service' ? 'bg-[#B45309]' : 'bg-gray-400'}`} />
              {record.status}
            </span>
          </div>
          <p className="mt-1 truncate text-xs font-bold text-gray-600">
            {[vessel, record.side, record.category].filter(Boolean).join(' · ') || 'Vessel not recorded'}
          </p>
        </div>
      </div>

      <div className="mt-3 rounded-xl border border-[#E6DCC0] bg-[#FFFDF7] p-3">
        <p className="text-[10px] font-black uppercase tracking-[0.16em] text-[#8A6B2E]">Specifications</p>
        <dl className="mt-2 grid grid-cols-2 gap-x-3 gap-y-2 sm:grid-cols-4">
          <SpecLine label="Vessel" value={vessel} />
          <SpecLine label="Manufacturer" value={record.manufacturer} />
          <SpecLine label="Model" value={record.model} />
          <SpecLine label="Rated power" value={record.ratedPower} />
        </dl>
      </div>

      <div className="mt-2 flex items-center justify-between gap-2">
        <span className="min-w-0 truncate text-[11px] font-bold uppercase tracking-wide text-gray-500">
          {record.equipmentId || 'No equipment ID'}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs font-black text-[#6B5426]">
          <span className={`rounded-md px-2 py-1 tabular-nums ${hours === 'Not recorded' ? 'bg-gray-100 text-gray-600' : 'bg-[#FDF8EC]'}`}>Hours {hours}</span>
          <span className="flex items-center gap-0.5 text-[11px] font-black uppercase tracking-wide text-[#8A6B2E]">
            Open<ChevronRight size={16} className="text-gray-400" />
          </span>
        </span>
      </div>
    </div>
  );
}

type AddState = {
  vessel: string;
  name: string;
  category: string;
  side: EquipmentSideLabel | '';
  location: string;
  manufacturer: string;
  model: string;
  serial: string;
  specs: string;
  parts: string;
  photo: string;
};

function AddEquipmentSheet({ defaultVessel, onClose, onSaved }: { defaultVessel: string; onClose: () => void; onSaved: (record: EquipmentRecord) => Promise<void> | void }) {
  const [form, setForm] = useState<AddState>({
    vessel: defaultVessel,
    name: '',
    category: 'Main Engines',
    side: '',
    location: '',
    manufacturer: '',
    model: '',
    serial: '',
    specs: '',
    parts: '',
    photo: '',
  });
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const set = (changes: Partial<AddState>) => setForm((current) => ({ ...current, ...changes }));
  const input = 'min-h-12 w-full rounded-xl border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 outline-none focus:border-gray-900';

  const canSave = form.name.trim().length > 0 && form.vessel && form.category;
  const missing = !form.name.trim();

  const save = async () => {
    if (!canSave) {
      setError('Give the equipment a name to save it.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const saved = await createEquipmentRecord({
        vessel: form.vessel,
        name: form.name,
        category: form.category,
        side: form.side,
        location: form.location,
        manufacturer: form.manufacturer,
        model: form.model,
        serial: form.serial,
        specs: form.specs,
        parts: form.parts,
        mainPhoto: form.photo,
      });
      await onSaved(saved);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The equipment was not saved. Check the connection and try again.');
      setSaving(false);
    }
  };

  return (
    <div className="fleet-paper fixed inset-0 z-[9999] bg-black/40 p-3 backdrop-blur-sm">
      <form
        onSubmit={(event) => { event.preventDefault(); void save(); }}
        className="mx-auto flex h-full max-w-xl flex-col overflow-hidden rounded-3xl border border-gray-200 bg-white shadow-2xl"
      >
        <header className="flex items-center justify-between border-b border-gray-200 px-5 py-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-gray-500">Fleet Equipment Library</p>
            <h2 className="text-xl font-black text-black">Add Equipment</h2>
          </div>
          <button type="button" onClick={onClose} className="min-h-11 rounded-xl px-3 text-sm font-bold text-gray-600">Close</button>
        </header>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain p-5 text-gray-900">
          <p className="rounded-xl bg-[#F7F8FA] p-3 text-xs font-semibold text-gray-600">
            Only the vessel, the equipment name and its category are required. Everything else can be filled in later.
          </p>

          <div>
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Vessel</span>
            <div className="flex flex-wrap gap-2">
              {LIBRARY_VESSELS.map((name) => (
                <button
                  key={name}
                  type="button"
                  onClick={() => set({ vessel: name })}
                  aria-pressed={form.vessel === name}
                  className={`min-h-11 rounded-xl border px-4 text-sm font-black ${form.vessel === name ? 'border-[#C6A86A] bg-[#FDF8EC] text-[#17212B]' : 'border-gray-300 bg-white text-gray-900'}`}
                >
                  {vesselLabel(name)}
                </button>
              ))}
            </div>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Equipment name</span>
            <input className={input} value={form.name} onChange={(event) => set({ name: event.target.value })} placeholder="Port Main Engine" autoComplete="off" />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Category</span>
              <select className={input} value={form.category} onChange={(event) => set({ category: event.target.value })}>
                {EQUIPMENT_CATEGORIES.map((category: EquipmentCategory) => <option key={category} value={category}>{category}</option>)}
              </select>
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Side / position</span>
              <select className={input} value={form.side} onChange={(event) => set({ side: event.target.value as EquipmentSideLabel | '' })}>
                <option value="">Not specified</option>
                {SIDE_LABELS.map((label) => <option key={label} value={label}>{label}</option>)}
              </select>
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Location aboard</span>
            <input className={input} value={form.location} onChange={(event) => set({ location: event.target.value })} placeholder="Engine room, starboard side" />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Manufacturer</span>
              <input className={input} value={form.manufacturer} onChange={(event) => set({ manufacturer: event.target.value })} placeholder="Only if known" autoComplete="off" />
            </label>
            <label className="block">
              <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Model</span>
              <input className={input} value={form.model} onChange={(event) => set({ model: event.target.value })} autoComplete="off" />
            </label>
          </div>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Serial number</span>
            <input className={input} value={form.serial} onChange={(event) => set({ serial: event.target.value })} autoComplete="off" />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Technical specifications</span>
            <textarea className={`${input} min-h-20 py-3`} value={form.specs} onChange={(event) => set({ specs: event.target.value })} placeholder="Rated power, RPM, voltage, fluid capacities" />
          </label>

          <label className="block">
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Replacement parts and suppliers</span>
            <textarea className={`${input} min-h-20 py-3`} value={form.parts} onChange={(event) => set({ parts: event.target.value })} placeholder="One part per line, with its part number and supplier" />
          </label>

          <div>
            <span className="mb-1.5 block text-xs font-extrabold text-gray-700">Equipment photograph</span>
            <div className="flex items-center gap-3">
              <label className="flex min-h-11 cursor-pointer items-center gap-2 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900">
                {uploading ? <Loader2 size={16} className="animate-spin motion-reduce:animate-none" /> : <ImageIcon size={16} />}
                {uploading ? 'UPLOADING' : form.photo ? 'REPLACE' : 'UPLOAD PHOTO'}
                <input
                  type="file"
                  accept="image/*"
                  className="sr-only"
                  disabled={uploading}
                  onChange={async (event) => {
                    const file = event.target.files?.[0];
                    event.target.value = '';
                    if (!file) return;
                    setUploading(true);
                    setError('');
                    try {
                      const uploaded = await uploadFile(file);
                      set({ photo: uploaded.url });
                    } catch (cause) {
                      setError(cause instanceof Error ? cause.message : 'The photo was not uploaded. Try again.');
                    } finally {
                      setUploading(false);
                    }
                  }}
                />
              </label>
              {form.photo && <img src={form.photo} alt="Selected equipment" className="h-14 w-20 rounded-lg border border-gray-200 object-cover" />}
            </div>
          </div>

          {error && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{error}</p>}
        </div>

        <footer className="border-t border-gray-200 p-4">
          {missing && <p className="mb-2 text-center text-xs font-bold text-gray-600">The equipment name is the one required field.</p>}
          <button
            type="submit"
            disabled={saving || uploading}
            className="flex min-h-14 w-full items-center justify-center gap-2 rounded-2xl border border-[#C6A86A] bg-[#FDF8EC] text-sm font-extrabold text-[#17212B] disabled:opacity-70"
          >
            {saving ? 'Saving equipment...' : uploading ? 'UPLOADING PHOTO...' : 'SAVE EQUIPMENT'}
          </button>
        </footer>
      </form>
    </div>
  );
}
