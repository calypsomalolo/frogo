import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { EQUIPMENT_CATEGORIES, type EquipmentRecord } from '@/lib/equipmentLibrary';
import {
  equipmentForVessel,
  equipmentWithRecords,
  loadInfoSnapshot,
  recordedDate,
  type InfoSnapshot,
} from '@/lib/informationCenter';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import { InfoEmpty, InfoError, InfoLoading, InfoShell, vesselLabel } from './InfoShell';

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenEquipment: (recordId: string) => void | Promise<void>;
  /** Opens the shared Equipment Library on this boat, straight into its Add Equipment form. */
  onAddEquipment?: () => void;
};

/** Where an equipment record's photograph is, if the record has one. */
export const equipmentPhoto = (record: EquipmentRecord) =>
  (record.mainPhoto || record.photos[0] || '').trim();

/** The library's own category order, limited to the categories this boat actually has. */
function categoriesOnBoat(records: EquipmentRecord[]) {
  const present = new Set(records.map((record) => record.category).filter(Boolean));
  const known = EQUIPMENT_CATEGORIES.filter((category) => present.has(category));
  const extra = [...present]
    .filter((category) => !(EQUIPMENT_CATEGORIES as readonly string[]).includes(category))
    .sort();
  return [...known, ...extra];
}

/** Equipment for the chosen boat, grouped into the library's real categories. */
export function EquipmentInfoScreen({ vessel, onBack, onOpenEquipment, onAddEquipment }: Props) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');

  // A refresh after a save keeps the records already on screen instead of flashing the
  // loading state over the whole list.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setSnapshot(await loadInfoSnapshot());
    } catch {
      setError('Equipment records could not be loaded. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // A record edited in the Equipment Library shows here without leaving the screen.
    const refresh = () => void load();
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const records = useMemo(() => (snapshot ? equipmentForVessel(snapshot, vessel) : []), [snapshot, vessel]);
  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return records;
    return records.filter((record) =>
      [record.name, record.manufacturer, record.model, record.serial, record.equipmentId, record.location]
        .join(' ')
        .toLowerCase()
        .includes(needle),
    );
  }, [records, query]);
  // The library rows for this boat, already paired with this boat's own maintenance records.
  const matches = useMemo(
    () => new Map((snapshot ? equipmentWithRecords(snapshot, vessel) : []).map((item) => [item.record.id, item])),
    [snapshot, vessel],
  );
  const grouped = useMemo(
    () =>
      categoriesOnBoat(filtered).map((category) => ({
        category,
        items: filtered.filter((record) => record.category === category),
      })),
    [filtered],
  );

  return (
    <InfoShell title="Equipment Information" vessel={vessel} onBack={onBack} backLabel="Find Information">
      <div className="flex items-center gap-2 rounded-2xl border-2 border-[#C3CBD5] bg-white px-3 focus-within:border-[#12294A]">
        <Search size={19} className="shrink-0 text-[#52606D]" aria-hidden />
        <label htmlFor="equipment-search" className="sr-only">
          Search equipment on this boat
        </label>
        <input
          id="equipment-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search equipment"
          className="min-h-12 w-full min-w-0 bg-transparent text-[16px] font-semibold text-[#17212B] placeholder:text-[#8A94A3] focus:outline-none"
        />
      </div>

      <div className="mt-3 flex items-center justify-between gap-3 rounded-2xl border border-[#DDE3EA] bg-white px-3 py-2">
        <p className="min-w-0 text-[12px] font-semibold leading-snug text-[#52606D]">
          Every unit aboard {vesselLabel(vessel)} lives in one shared equipment library.
        </p>
        {onAddEquipment ? (
          <button
            type="button"
            onClick={onAddEquipment}
            className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-xl border-2 border-[#12294A] bg-[#12294A] px-3 text-[14px] font-bold text-white active:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
          >
            <Plus size={17} aria-hidden />Add Equipment
          </button>
        ) : null}
      </div>

      {error ? (
        <div className="mt-3">
          <InfoError message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="mt-3">
          <InfoLoading label="Loading this boat's equipment…" />
        </div>
      ) : records.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty
            title="No equipment recorded for this boat yet"
            detail={
              onAddEquipment
                ? 'Add this boat’s first unit, or open the Equipment Library to add and edit records for all three vessels.'
                : 'Equipment records are added to the Equipment Library by an administrator. Nothing is invented here.'
            }
          />
        </div>
      ) : grouped.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty title="No equipment matched" detail={`Nothing on this boat matches "${query.trim()}".`} />
        </div>
      ) : (
        <div className="mt-4 space-y-4">
          {grouped.map((group) => (
            <section key={group.category} aria-label={group.category}>
              <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
                {group.category}
              </h2>
              <ul className="mt-2 space-y-2">
                {group.items.map((record) => {
                  const photo = equipmentPhoto(record);
                  // Only this boat's own records can date this unit's last service.
                  const rows = matches.get(record.id)?.rows ?? [];
                  const lastDate = rows
                    .map((row) => recordedDate(row.lastServiced || row.history))
                    .filter(Boolean)
                    .sort()
                    .pop();
                  return (
                    <li key={record.id}>
                      <button
                        type="button"
                        onClick={() => void onOpenEquipment(record.id)}
                        className="flex w-full min-h-[72px] items-center gap-3 rounded-xl border border-[#DDE3EA] bg-white px-3 py-2.5 text-left transition-colors active:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                      >
                        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg bg-[#EDF0F4]">
                          {photo ? (
                            <img src={photo} alt="" className="h-full w-full object-cover" loading="lazy" />
                          ) : (
                            <span className="text-[10px] font-bold text-[#8A94A3]">No photo</span>
                          )}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[16px] font-extrabold text-[#17212B]">
                            {record.name || 'Unnamed equipment'}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">
                            {[record.manufacturer, record.model].filter(Boolean).join(' ') || 'Make and model not recorded'}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">
                            {record.location || 'Location not recorded'}
                            {lastDate ? ` · Last service ${lastDate}` : ''}
                          </span>
                        </span>
                        <ChevronRight size={18} className="shrink-0 text-[#8A94A3]" aria-hidden />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
      {onAddEquipment && records.length > 0 ? (
        <div className="mt-5 pb-2">
          <button
            type="button"
            onClick={onAddEquipment}
            className="flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border-2 border-[#12294A] bg-white text-[15px] font-bold text-[#12294A] active:bg-[#F4F6F9] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
          >
            <Plus size={18} aria-hidden />Add Equipment
          </button>
        </div>
      ) : null}
    </InfoShell>
  );
}

/**
 * The existing EquipmentDetailCard expects the maintenance-side identity key. The library
 * row id is stable, so the card is opened by record id and the key only names it.
 */
export function equipmentKeyFor(record: EquipmentRecord, vessel: string) {
  return {
    boat: record.vessel || vessel,
    key: record.linkedKey || `lib:${record.id}`,
    recordId: record.id,
  };
}

