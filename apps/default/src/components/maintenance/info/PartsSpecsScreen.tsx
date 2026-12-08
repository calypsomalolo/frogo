import { useEffect, useMemo, useState } from 'react';
import { ChevronRight, ExternalLink, Package, Search } from 'lucide-react';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  equipmentForVessel,
  loadInfoSnapshot,
  type InfoSnapshot,
} from '@/lib/informationCenter';
import { safeHref } from '@/lib/genesis-links';
import { MAINTENANCE_DATA_UPDATED_EVENT } from '@/lib/maintenanceRecord';
import type { EquipmentRecord } from '@/lib/equipmentLibrary';
import { InfoEmpty, InfoError, InfoFact, InfoLoading, InfoShell, InfoSection } from './InfoShell';

type Props = {
  vessel: string;
  onBack: () => void;
  onOpenEquipment: (recordId: string) => void | Promise<void>;
};

/** The specification values the library actually stores, in a stable reading order. */
const SPEC_FIELDS: Array<[string, keyof EquipmentRecord]> = [
  ['Oil capacity', 'oilCapacity'],
  ['Coolant capacity', 'coolantCapacity'],
  ['Transmission fluid', 'transmissionFluid'],
  ['Other fluid capacities', 'fluidCapacities'],
  ['Rated power', 'ratedPower'],
  ['RPM', 'rpm'],
  ['Voltage', 'voltage'],
  ['Part number', 'partNumber'],
  ['Other specifications', 'otherSpecs'],
];

type PartRow = {
  key: string;
  name: string;
  manufacturer: string;
  partNumber: string;
  quantity: string;
  supplier: string;
  supplierUrl?: string;
  notes: string;
  equipmentId: string;
  equipment: string;
};

/**
 * Parts and specifications. Every value comes from an existing equipment record or a
 * saved part; a blank field is shown as not recorded and is never inferred.
 */
export function PartsSpecsScreen({ vessel, onBack, onOpenEquipment }: Props) {
  const [snapshot, setSnapshot] = useState<InfoSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [openSpecs, setOpenSpecs] = useState<Record<string, boolean>>({});

  // A quiet refresh keeps what is already on screen while the saved change is re-read.
  const load = async ({ quiet = false }: { quiet?: boolean } = {}) => {
    if (!quiet) setLoading(true);
    setError('');
    try {
      setSnapshot(await loadInfoSnapshot());
    } catch {
      setError('Parts and specifications could not be loaded. Check the connection and try again.');
    } finally {
      if (!quiet) setLoading(false);
    }
  };
  useEffect(() => {
    void load();
    // A saved part or specification shows here without leaving the screen.
    const refresh = () => void load({ quiet: true });
    window.addEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(MAINTENANCE_DATA_UPDATED_EVENT, refresh);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const records = useMemo(() => (snapshot ? equipmentForVessel(snapshot, vessel) : []), [snapshot, vessel]);
  const parts = useMemo<PartRow[]>(() => {
    const rows: PartRow[] = [];
    records.forEach((record) => {
      record.partsList.forEach((part) => {
        rows.push({
          key: `${record.id}:${part.id}`,
          name: part.name,
          manufacturer: part.manufacturer,
          partNumber: part.partNumber,
          quantity: part.quantity,
          supplier: part.supplier,
          supplierUrl: safeHref(part.supplierUrl) ?? safeHref(part.orderUrl),
          notes: part.notes,
          equipmentId: record.id,
          equipment: record.name,
        });
      });
    });
    return rows;
  }, [records]);

  const needle = query.trim().toLowerCase();
  const matchedParts = useMemo(
    () =>
      needle
        ? parts.filter((part) =>
            [part.name, part.manufacturer, part.partNumber, part.supplier, part.equipment]
              .join(' ')
              .toLowerCase()
              .includes(needle),
          )
        : parts,
    [parts, needle],
  );
  const matchedRecords = useMemo(
    () =>
      needle
        ? records.filter((record) =>
            [record.name, record.manufacturer, record.model, record.oilCapacity, record.coolantCapacity, record.transmissionFluid, record.fluidCapacities]
              .join(' ')
              .toLowerCase()
              .includes(needle),
          )
        : records,
    [records, needle],
  );

  return (
    <InfoShell title="Parts & Specifications" vessel={vessel} onBack={onBack} backLabel="Find Information">
      <div className="flex items-center gap-2 rounded-2xl border-2 border-[#C3CBD5] bg-white px-3 focus-within:border-[#12294A]">
        <Search size={19} className="shrink-0 text-[#52606D]" aria-hidden />
        <label htmlFor="parts-search" className="sr-only">
          Search parts and specifications
        </label>
        <input
          id="parts-search"
          type="search"
          enterKeyHint="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search part number, filter, fluid…"
          className="min-h-12 w-full min-w-0 bg-transparent text-[16px] font-semibold text-[#17212B] placeholder:text-[#8A94A3] focus:outline-none"
        />
      </div>

      {error ? (
        <div className="mt-3">
          <InfoError message={error} onRetry={() => void load()} />
        </div>
      ) : loading ? (
        <div className="mt-3">
          <InfoLoading label="Loading parts and specifications…" />
        </div>
      ) : records.length === 0 ? (
        <div className="mt-3">
          <InfoEmpty
            title="No equipment recorded for this boat yet"
            detail="Parts and specifications come from equipment records. Nothing is assumed."
          />
        </div>
      ) : (
        <>
          <section aria-label="Saved parts" className="mt-4">
            <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
              Saved parts
            </h2>
            {parts.length === 0 ? (
              <div className="mt-2">
                <InfoEmpty
                  title="No parts saved yet"
                  detail="Replacement parts appear here when they are added to an equipment record."
                />
              </div>
            ) : matchedParts.length === 0 ? (
              <p className="mt-2 rounded-xl border border-[#DDE3EA] bg-white px-3 py-3 text-[13px] font-semibold text-[#52606D]">
                No saved part matches “{query.trim()}”.
              </p>
            ) : (
              <ul className="mt-2 space-y-2">
                {matchedParts.map((part) => (
                  <li key={part.key}>
                    <div className="rounded-xl border border-[#DDE3EA] bg-white px-3 py-3">
                      <div className="flex items-start gap-3">
                        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-[#F3EEE2]">
                          <Package size={19} className="text-[#8E5C13]" aria-hidden />
                        </span>
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[15px] font-extrabold text-[#17212B]">
                            {part.name || 'Unnamed part'}
                          </p>
                          <p className="mt-0.5 truncate text-[12px] font-semibold text-[#52606D]">
                            {[part.manufacturer, part.partNumber ? `Part ${part.partNumber}` : '', part.quantity ? `Qty ${part.quantity}` : '']
                              .filter(Boolean)
                              .join(' · ') || 'No part number recorded'}
                          </p>
                          {part.supplier ? (
                            <p className="mt-0.5 truncate text-[12px] font-semibold text-[#52606D]">
                              Supplier: {part.supplier}
                            </p>
                          ) : null}
                          {part.notes ? (
                            <p className="mt-1 text-[12px] font-medium text-[#52606D]">{part.notes}</p>
                          ) : null}
                          <div className="mt-1.5 flex flex-wrap gap-2">
                            <button
                              type="button"
                              onClick={() => void onOpenEquipment(part.equipmentId)}
                              className="min-h-9 rounded-lg px-2 text-[12px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                              style={{ color: MAINTENANCE_NAVY }}
                            >
                              {part.equipment || 'Equipment'}
                            </button>
                            {part.supplierUrl ? (
                              <a
                                href={part.supplierUrl}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-9 items-center gap-1 rounded-lg px-2 text-[12px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                                style={{ color: MAINTENANCE_NAVY }}
                              >
                                Supplier page <ExternalLink size={12} aria-hidden />
                              </a>
                            ) : null}
                          </div>
                        </div>
                      </div>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-label="Specifications" className="mt-5">
            <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>
              Specifications by equipment
            </h2>
            {matchedRecords.length === 0 ? (
              <p className="mt-2 rounded-xl border border-[#DDE3EA] bg-white px-3 py-3 text-[13px] font-semibold text-[#52606D]">
                No equipment specification matches “{query.trim()}”.
              </p>
            ) : (
              <div className="mt-2 space-y-2">
                {matchedRecords.map((record) => {
                  const isOpen = openSpecs[record.id] ?? Boolean(needle);
                  return (
                    <div key={record.id} className="rounded-xl border border-[#DDE3EA] bg-white">
                      <button
                        type="button"
                        onClick={() => setOpenSpecs((current) => ({ ...current, [record.id]: !isOpen }))}
                        aria-expanded={isOpen}
                        className="flex w-full min-h-[56px] items-center gap-2 px-3 py-2.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[15px] font-extrabold text-[#17212B]">
                            {record.name || 'Unnamed equipment'}
                          </span>
                          <span className="mt-0.5 block truncate text-[12px] font-semibold text-[#52606D]">
                            {[record.category, record.location].filter(Boolean).join(' · ') || 'Category not recorded'}
                          </span>
                        </span>
                        <ChevronRight
                          size={18}
                          className={`shrink-0 text-[#8A94A3] transition-transform ${isOpen ? 'rotate-90' : ''}`}
                          aria-hidden
                        />
                      </button>
                      {isOpen ? (
                        <div className="border-t border-[#EDF0F4] px-3 pb-2">
                          <dl>
                            {SPEC_FIELDS.map(([label, key]) => (
                              <InfoFact key={label} label={label} value={String(record[key] ?? '')} />
                            ))}
                          </dl>
                          <button
                            type="button"
                            onClick={() => void onOpenEquipment(record.id)}
                            className="mb-2 min-h-11 rounded-lg text-[13px] font-extrabold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#12294A]"
                            style={{ color: MAINTENANCE_NAVY }}
                          >
                            Open full equipment record
                          </button>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          <InfoSection title="About these values">
            <p className="py-2 text-[12px] font-medium text-[#52606D]">
              Every specification shown above is read from the equipment record itself. A field with no value is
              marked not recorded and is never estimated.
            </p>
          </InfoSection>
        </>
      )}
    </InfoShell>
  );
}
