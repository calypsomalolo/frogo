/**
 * Phase 6 — the shared read layer behind the Maintenance Information Center.
 *
 * Everything here composes records that already exist: the Equipment Library, the
 * Fleet Maintenance work orders, the Captain's Log meter readings (through the existing
 * forecast engine) and the vessel layout project. Nothing here writes, and nothing here
 * invents a value: a blank field stays blank and the screens say it is not recorded.
 */
import { loadEquipmentLibrary, type EquipmentRecord } from '@/lib/equipmentLibrary';
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { loadServiceSettings } from '@/lib/serviceSettings';
import { loadServiceForecasts, type ServiceForecast } from '@/lib/serviceForecast';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export type InfoCategory =
  | 'Equipment'
  | 'Manuals & Documents'
  | 'Parts & Specifications'
  | 'Maintenance History'
  | 'Engine Hours'
  | 'Vessel Layout';

export const INFO_CATEGORY_ORDER: InfoCategory[] = [
  'Equipment',
  'Manuals & Documents',
  'Parts & Specifications',
  'Maintenance History',
  'Engine Hours',
  'Vessel Layout',
];

/** One search hit. It always carries the real record it came from. */
export type InfoSearchHit =
  | {
      kind: 'equipment';
      category: 'Equipment';
      record: EquipmentRecord;
      /** The field the query matched, for the result line. */
      matched: string;
      /** The matched field's value, when the row has one. */
      value?: string;
    }
  | {
      kind: 'document';
      category: 'Manuals & Documents';
      record: EquipmentRecord;
      title: string;
      url: string;
      matched: string;
    }
  | {
      kind: 'part';
      category: 'Parts & Specifications';
      record: EquipmentRecord;
      title: string;
      detail: string;
      matched: string;
    }
  | {
      kind: 'history';
      category: 'Maintenance History';
      row: MaintenanceRow;
      matched: string;
    };

export type InfoSnapshot = {
  equipment: EquipmentRecord[];
  workOrders: MaintenanceRow[];
  forecasts: Map<string, ServiceForecast>;
};

const fold = (value: string | undefined | null) =>
  (value ?? '')
    .toString()
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');

/** A vessel name folded to one token, so "Quick Silver" and "Quicksilver" both match. */
const vesselToken = (value: string) => fold(value).replace(/\s+/g, '');

export const sameVessel = (a: string, b: string) => {
  const left = vesselToken(a);
  return left.length > 0 && left === vesselToken(b);
};

/** Every record the center reads, fetched once per screen visit. */
export async function loadInfoSnapshot(): Promise<InfoSnapshot> {
  const [equipment, workOrders, settings] = await Promise.all([
    loadEquipmentLibrary(),
    loadWorkOrders(),
    // The existing forecast engine needs the service settings; a settings read failure
    // must not take the whole center down, so it degrades to the default settings.
    loadServiceSettings().catch(() => []),
  ]);
  const forecasts = await loadServiceForecasts(workOrders, settings).catch(
    () => new Map<string, ServiceForecast>(),
  );
  return { equipment, workOrders, forecasts };
}

/** The equipment that belongs to one vessel, in the library's own category order. */
export function equipmentForVessel(snapshot: InfoSnapshot, vessel: string): EquipmentRecord[] {
  return snapshot.equipment.filter((record) => sameVessel(record.vessel, vessel));
}

/** Work orders for one vessel. Records store the vessel in a select or in the text. */
export function workOrdersForVessel(snapshot: InfoSnapshot, vessel: string): MaintenanceRow[] {
  // A record with no stated vessel is not attributed to any boat: guessing from the title
  // would put another vessel's job on this boat's history.
  return snapshot.workOrders.filter((row) => Boolean(row.boat.trim()) && sameVessel(row.boat, vessel));
}

/** The forecast for a work order, when the existing engine produced one. */
export const forecastFor = (snapshot: InfoSnapshot, rowId: string) =>
  snapshot.forecasts.get(rowId) ?? null;

export type EquipmentWithForecast = {
  record: EquipmentRecord;
  /** Maintenance records the library links to this unit by its permanent equipment id. */
  rows: MaintenanceRow[];
};

/**
 * Pairs each equipment card with the maintenance rows that carry the same equipment id.
 * The Equipment Library already stores that id on both sides, so this is the same
 * identity rule the existing cards use, not a new matching scheme.
 */
export function equipmentWithRecords(
  snapshot: InfoSnapshot,
  vessel: string,
): EquipmentWithForecast[] {
  const rows = workOrdersForVessel(snapshot, vessel);
  return equipmentForVessel(snapshot, vessel).map((record) => {
    const id = fold(record.equipmentId);
    // Only the permanent equipment id pairs a unit with its history. A name match would put
    // another unit's job on this card, so a unit without an id simply has no linked rows.
    const linked = id ? rows.filter((row) => fold(row.equipmentId) === id) : [];
    return { record, rows: linked };
  });
}

/** A short, honest description of a date field value; blank means it was not recorded. */
export const recordedDate = (value: string | undefined | null) => {
  const iso = (value ?? '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  return new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' }).format(
    new Date(`${iso}T12:00:00`),
  );
};

// ---------------------------------------------------------------------------
// Universal search
// ---------------------------------------------------------------------------

/**
 * Searches this vessel's own records. Every hit names which field it matched, so a
 * result reads as a fact from a record rather than a guess, and each hit keeps the
 * underlying equipment record or work order so tapping it opens the real thing.
 */
export function searchInformation(
  snapshot: InfoSnapshot,
  vessel: string,
  rawQuery: string,
  limitPerCategory = 8,
): InfoSearchHit[] {
  const query = fold(rawQuery);
  if (query.length < 2) return [];
  const boat = vesselToken(vessel);
  const isMatch = (text: string | undefined | null) => {
    const value = fold(text);
    // A bare vessel name matches every row on the boat, which is noise, not a result.
    if (!value || value === boat) return false;
    return value.includes(query);
  };
  const found: InfoSearchHit[] = [];
  const perCategory = new Map<string, number>();
  const room = (category: InfoCategory) => (perCategory.get(category) ?? 0) < limitPerCategory;
  const count = (category: InfoCategory) =>
    perCategory.set(category, (perCategory.get(category) ?? 0) + 1);

  for (const record of equipmentForVessel(snapshot, vessel)) {
    const fields: Array<[string, string]> = [
      ['equipment name', record.name],
      ['manufacturer', record.manufacturer],
      ['model', record.model],
      ['serial number', record.serial],
      ['equipment ID', record.equipmentId],
      ['location', record.location],
      ['category', record.category],
    ];
    const hit = fields.find(([, value]) => isMatch(value));
    if (hit && room('Equipment')) {
      found.push({ kind: 'equipment', category: 'Equipment', record, matched: hit[0], value: hit[1] });
      count('Equipment');
    }

    for (const document of record.documentsList) {
      const matched = isMatch(document.label)
        ? 'document title'
        : isMatch(document.kind)
          ? 'document type'
          : isMatch(document.fileName)
            ? 'file name'
            : '';
      if (!matched || !document.url || !room('Manuals & Documents')) continue;
      found.push({
        kind: 'document',
        category: 'Manuals & Documents',
        record,
        title: document.label || document.fileName || document.kind,
        url: document.url,
        matched,
      });
      count('Manuals & Documents');
    }

    // Older records keep a plain saved link instead of a structured document. It is a real
    // document on the same row, so a manual's file name finds the equipment it belongs to.
    const legacyDocs = [
      ['owner\'s manual', record.manual],
      ...record.documents.map((url) => ['document link', url] as [string, string]),
      ...record.partsDiagrams.map((url) => ['parts diagram', url] as [string, string]),
      ...record.wiring.map((url) => ['wiring diagram', url] as [string, string]),
    ];
    for (const [matched, url] of legacyDocs) {
      const name = (url ?? '').split('/').pop()?.split('?')[0] ?? '';
      if (!isMatch(name) && !isMatch(url) && !isMatch(matched)) continue;
      if (!url || !room('Manuals & Documents')) continue;
      found.push({
        kind: 'document',
        category: 'Manuals & Documents',
        record,
        title: name || matched,
        url,
        matched: isMatch(name) ? 'file name' : 'linked document',
      });
      count('Manuals & Documents');
    }

    for (const part of record.partsList) {
      const matched = isMatch(part.partNumber)
        ? 'part number'
        : isMatch(part.name)
          ? 'part name'
          : isMatch(part.manufacturer)
            ? 'manufacturer'
            : isMatch(part.supplier)
              ? 'supplier'
              : '';
      if (!matched || !room('Parts & Specifications')) continue;
      const detail = [part.name, part.manufacturer].filter(Boolean).join(' · ');
      found.push({
        kind: 'part',
        category: 'Parts & Specifications',
        record,
        title: detail || 'Part',
        detail: part.partNumber,
        matched,
      });
      count('Parts & Specifications');
    }
  }

  for (const row of workOrdersForVessel(snapshot, vessel)) {
    const fields: Array<[string, string]> = [
      ['work title', row.title],
      ['maintenance activity', row.item],
      ['work performed', row.lastServiceWork],
      ['system', row.system],
      ['notes', row.notes],
      ['recorded by', row.person],
    ];
    const hit = fields.find(([, value]) => isMatch(value));
    if (!hit || !room('Maintenance History')) continue;
    found.push({ kind: 'history', category: 'Maintenance History', row, matched: hit[0] });
    count('Maintenance History');
  }

  return found;
}

export function groupHits(
  hits: InfoSearchHit[],
): Array<{ category: InfoCategory; hits: InfoSearchHit[] }> {
  return INFO_CATEGORY_ORDER.map((category) => ({
    category,
    hits: hits.filter((hit) => hit.category === category),
  })).filter((group) => group.hits.length > 0);
}
