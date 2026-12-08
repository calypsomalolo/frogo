// Recurring maintenance grouping for the Fleet Maintenance screens.
//
// Display only: this module reads through the existing maintenance services and
// never writes, reschedules, or invents a date, an hour reading or a threshold.
//   - completed history            readMaintenanceHistory()   (existing)
//   - open / overdue / scheduled   readOpenMaintenance()      (existing)
//   - next service forecast        loadServiceForecasts()     (existing)
//
// Completed and open rows share one identity: the record's equipment id when it
// has one, otherwise vessel + side + item. A forecast is only attached to the
// record it belongs to, and a next due date is only shown when a forecast or a
// work order actually supplies one.
import {
  HOURS_NOT_RECORDED,
  readMaintenanceHistory,
  readMaintenanceHistoryForRows,
  readOpenMaintenance,
  type MaintenanceHistoryEntry,
  type OpenMaintenanceEntry,
} from '@/lib/maintenanceHistory';
import { loadServiceForecasts, type ServiceForecast } from '@/lib/serviceForecast';
import { loadWorkOrders } from '@/lib/maintenanceCalendar';
import { loadServiceSettings } from '@/lib/serviceSettings';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export const RECURRING_CATEGORIES = [
  'Main Engine Oil Changes',
  'Generator Oil Changes',
  'Fuel Filter Replacements',
  'Transmission Oil Changes',
  'Zinc Replacements',
  'Other Recurring Services',
] as const;

export type RecurringCategory = (typeof RECURRING_CATEGORIES)[number];

/** Short machine key for the same six categories. */
export type RecurringKind = 'main-engine' | 'generator' | 'fuel-filter' | 'transmission' | 'zinc' | 'other';

export type EquipmentSide = 'Port' | 'Starboard' | 'Generator' | 'Other';

export type RecurringStatus = 'Current' | 'Coming Due' | 'Overdue';

export type RecurringItem = {
  /** Row id when the item has a record behind it, otherwise a vessel + item key. */
  key: string;
  boat: string;
  category: RecurringCategory;
  kind: RecurringKind;
  equipment: string;
  side: EquipmentSide;
  serviceType: string;
  system: string;
  lastService: MaintenanceHistoryEntry | null;
  /** Recorded hours at the last service, or the reader's not-recorded wording. */
  hoursAtService: string;
  /** Existing scheduled date, or '' when nothing schedules this item. */
  nextDueDate: string;
  nextDueHours: number | null;
  nextThresholdText: string;
  /** Existing computed status from the alert service and forecast. */
  status: RecurringStatus;
  history: MaintenanceHistoryEntry[];
  /** The maintenance records this item is made of, used to scope it to one piece of equipment. */
  rowIds: string[];
};

export type RecurringGroup = {
  side: EquipmentSide;
  label: string;
  items: RecurringItem[];
};

export type RecurringSection = {
  category: RecurringCategory;
  items: RecurringItem[];
  groups: RecurringGroup[];
};

export const normalize = (value: string) => (value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

/** Wording that does not state a side, so it can never separate two units of equipment. */
export const blanks = new Set(['', 'both', 'n/a', 'na', 'none', 'unknown', 'not recorded']);

const day = (value: string) => (value || '').slice(0, 10);

export const todayKey = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Pacific/Honolulu', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/** Port / starboard / generator, read from the record's own side and wording. */
export function sideOf(side: string, text: string): EquipmentSide {
  const direct = normalize(side);
  if (direct === 'port') return 'Port';
  if (direct === 'starboard' || direct === 'stbd') return 'Starboard';
  if (direct === 'generator' || direct === 'genset' || direct === 'gen set') return 'Generator';
  const lower = (text || '').toLowerCase();
  if (/\bgenerator\b|\bgen\s?set\b/.test(lower)) return 'Generator';
  if (/\bstarboard\b|\bstbd\b/.test(lower)) return 'Starboard';
  if (/\bport\b/.test(lower)) return 'Port';
  return 'Other';
}

type CategoryInput = { serviceType: string; equipment: string; component: string; workPerformed: string };

export const KIND_BY_CATEGORY: Record<RecurringCategory, RecurringKind> = {
  'Main Engine Oil Changes': 'main-engine',
  'Generator Oil Changes': 'generator',
  'Fuel Filter Replacements': 'fuel-filter',
  'Transmission Oil Changes': 'transmission',
  'Zinc Replacements': 'zinc',
  'Other Recurring Services': 'other',
};

/** Existing recurrence wording from the record itself; nothing new is derived. */
export function categoryOf(entry: CategoryInput): RecurringCategory {
  return categoryOfText(`${entry.serviceType} ${entry.component} ${entry.equipment} ${entry.workPerformed}`);
}

export function categoryOfText(text: string): RecurringCategory {
  const words = ` ${normalize(text)} `;
  const has = (pattern: RegExp) => pattern.test(words);
  const generator = has(/\bgenerator\b/) || has(/\bgen set\b/);
  const engine = has(/\bengine\b/) || has(/\bmotor\b/);
  const oil = has(/\boil\b/);
  if (has(/\bfuel filter\b/) || has(/\bracor\b/) || (has(/\bfuel\b/) && has(/\bfilter\b/))) return 'Fuel Filter Replacements';
  if (has(/\bzinc\b/) || has(/\banode\b/)) return 'Zinc Replacements';
  if (has(/\btransmission\b/)) return 'Transmission Oil Changes';
  if (generator && oil) return 'Generator Oil Changes';
  if (engine && oil) return 'Main Engine Oil Changes';
  if (has(/\boil change\b/)) return 'Main Engine Oil Changes';
  return 'Other Recurring Services';
}

const GROUP_ORDER: Record<EquipmentSide, number> = { Port: 0, Starboard: 1, Generator: 2, Other: 3 };
const GROUP_LABEL: Record<EquipmentSide, string> = {
  Port: 'Port main engine',
  Starboard: 'Starboard main engine',
  Generator: 'Generator',
  Other: 'Other equipment',
};

/**
 * Status from the existing calculations only:
 * the alert service's computed status (overdue | due-soon | scheduled), then the
 * forecast's own status. No date threshold is invented here.
 */
function statusOf(openStatus: string | undefined, forecast: ServiceForecast | undefined): RecurringStatus {
  const status = (openStatus || '').toLowerCase();
  if (status === 'overdue') return 'Overdue';
  if (status === 'due-soon' || status === 'due') return 'Coming Due';
  if (forecast?.status === 'overdue') return 'Overdue';
  if (forecast?.status === 'due-now') return 'Coming Due';
  return 'Current';
}

/**
 * Next due date, from the existing schedule only.
 * The work order's own due date field is not read here because that column also
 * carries recurrence wording; scheduled dates come from the calendar/alert service
 * and from the forecast, both existing calculations.
 */
function nextDueOf(openDue: string, forecast: ServiceForecast | undefined): string {
  return (
    day(openDue) ||
    day(forecast?.effectiveDueDate || '') ||
    day(forecast?.calendarDueDate || '') ||
    day(forecast?.estimatedDueDate || '') ||
    day(forecast?.manualDueDate || '')
  );
}

function thresholdText(forecast: ServiceForecast | undefined, row: MaintenanceRow | undefined) {
  const nextDueHours = forecast?.nextServiceHours ?? null;
  const interval = forecast?.intervalText || row?.interval || '';
  const parts = [nextDueHours != null ? `${nextDueHours} engine hrs` : '', interval].filter(Boolean);
  return { nextDueHours, nextThresholdText: parts.join(' · ') };
}

/**
 * Adds the open schedule on top of the finished records, so an interval that is
 * scheduled from the calendar rather than from a completed work order still gets
 * an item of its own. Kept separate so the recurring sections themselves are built
 * exactly as before.
 */
function withOpenSchedule(
  sections: RecurringSection[],
  open: OpenMaintenanceEntry[],
  rowIds: string[] = [],
): RecurringSection[] {
  const active = open.filter((entry) => {
    const status = (entry.status || '').toLowerCase();
    return status !== 'completed' && status !== 'cancelled';
  });
  if (!active.length) return sections;
  // With a specific piece of equipment, only open items whose own record is one of its
  // rows, or which state no record at all, are attributed to it.
  const rowSet = new Set(rowIds);
  const own = rowIds.length ? active.filter((entry) => !entry.sourceRowId || rowSet.has(entry.sourceRowId)) : active;
  const seen = new Set(sections.flatMap((section) => section.items.map((item) => item.serviceType.trim().toLowerCase())));
  const extra: RecurringItem[] = [];
  for (const entry of own) {
    const title = (entry.title || '').trim();
    const signature = title.toLowerCase();
    if (!title || seen.has(signature)) continue;
    seen.add(signature);
    const category = categoryOfText(`${title} ${entry.category}`);
    extra.push({
      key: `open:${normalize(entry.boat)}:${entry.sourceKey || signature}`,
      boat: entry.boat,
      category,
      kind: KIND_BY_CATEGORY[category],
      equipment: title,
      side: sideOf('', title),
      serviceType: title,
      system: entry.category,
      lastService: null,
      hoursAtService: HOURS_NOT_RECORDED,
      nextDueDate: (entry.dueDate || '').slice(0, 10),
      nextDueHours: null,
      nextThresholdText: entry.recurrenceLabel || '',
      status: statusOf((entry.status || '').toLowerCase(), undefined),
      history: [],
      rowIds: entry.sourceRowId ? [entry.sourceRowId] : [],
    });
  }
  if (!extra.length) return sections;
  return RECURRING_CATEGORIES.map((category) => {
    const found = sections.find((section) => section.category === category);
    const items = [...(found?.items ?? []), ...extra.filter((item) => item.category === category)];
    const groups = (['Port', 'Starboard', 'Generator', 'Other'] as EquipmentSide[])
      .map((side) => ({ side, label: GROUP_LABEL[side], items: items.filter((item) => item.side === side) }));
    return { category, items, groups };
  });
}

/**
 * Groups one vessel's completed history and open maintenance into the recurring
 * sections the Fleet Maintenance screen shows. Every value comes from an
 * existing reader; nothing is computed or invented here.
 */
export async function loadRecurringMaintenance(boat: string): Promise<RecurringSection[]> {
  const workOrders = await loadWorkOrders();
  const settings = await loadServiceSettings();
  const [history, open] = await Promise.all([
    readMaintenanceHistory({ boat }),
    readOpenMaintenance({ boat }),
  ]);
  const forecasts = await loadServiceForecasts(workOrders, settings);
  return withOpenSchedule(buildRecurringSections(boat, workOrders, history, open, forecasts), open);
}

/**
 * The recurring sections themselves, from data the caller already holds, so an
 * equipment card reuses the same grouping instead of reading the fleet again.
 */
function buildRecurringSections(
  boat: string,
  workOrders: MaintenanceRow[],
  history: MaintenanceHistoryEntry[],
  open: OpenMaintenanceEntry[],
  forecasts: Map<string, ServiceForecast>,
): RecurringSection[] {
  const rowById = new Map(workOrders.map((row) => [row.id, row]));
  const scopedRows = workOrders.filter((row) => normalize(row.boat).includes(normalize(boat)));
  const historyByRow = new Map<string, MaintenanceHistoryEntry>();
  for (const entry of history) {
    const previous = historyByRow.get(entry.sourceRowId);
    if (!previous || previous.date < entry.date) historyByRow.set(entry.sourceRowId, entry);
  }

  type Draft = {
    key: string;
    boat: string;
    category: RecurringCategory;
    kind: RecurringKind;
    equipment: string;
    side: EquipmentSide;
    serviceType: string;
    system: string;
    rowIds: string[];
    history: MaintenanceHistoryEntry[];
    openDue: string;
    openStatus: string;
  };
  const drafts = new Map<string, Draft>();

  const keyFor = (rowId: string, side: EquipmentSide, item: string) => {
    const row = rowId ? rowById.get(rowId) : undefined;
    const equipmentId = (row?.equipmentId || '').trim();
    // Port and starboard never merge, and a generator never merges with a main engine.
    if (equipmentId) return `eq:${normalize(boat)}:${side}:${normalize(equipmentId)}:${normalize(item)}`;
    return `nm:${normalize(boat)}:${side}:${normalize(item)}`;
  };

  const draftFor = (args: { rowId: string; side: EquipmentSide; item: string; serviceType: string; system: string; category: RecurringCategory }) => {
    const key = keyFor(args.rowId, args.side, args.item);
    let draft = drafts.get(key);
    if (!draft) {
      draft = {
        key,
        boat,
        category: args.category,
        kind: KIND_BY_CATEGORY[args.category],
        equipment: args.item || args.serviceType || 'Equipment',
        side: args.side,
        serviceType: args.serviceType || args.item || 'Service',
        system: args.system,
        rowIds: [],
        history: [],
        openDue: '',
        openStatus: '',
      };
      drafts.set(key, draft);
    }
    if (args.rowId && !draft.rowIds.includes(args.rowId)) draft.rowIds.push(args.rowId);
    return draft;
  };

  // Completed records: one draft per maintenance record, identified by its own row.
  for (const row of scopedRows) {
    const entry = historyByRow.get(row.id);
    if (!entry) continue;
    const item = row.item || row.title || entry.serviceType;
    const side = sideOf(row.side || '', `${row.item} ${row.title} ${row.system}`);
    draftFor({
      rowId: row.id,
      side,
      item,
      serviceType: entry.serviceType || row.title,
      system: row.system,
      category: categoryOf({ serviceType: entry.serviceType, equipment: entry.equipment, component: entry.component, workPerformed: entry.workPerformed }),
    }).history.push(entry);
  }

  // Open scheduled work merges into the record it belongs to when one exists.
  for (const entry of open) {
    const row = entry.sourceRowId ? rowById.get(entry.sourceRowId) : undefined;
    const words = `${entry.title} ${entry.category}`;
    const side = sideOf(row?.side || '', `${row?.item ?? ''} ${row?.system ?? ''} ${words}`);
    const item = row?.item || entry.title;
    const draft = draftFor({
      rowId: row?.id || '',
      side,
      item,
      serviceType: entry.title,
      system: row?.system || '',
      category: categoryOfText(words),
    });
    const candidateStatus = (entry.status || '').toLowerCase();
    if (candidateStatus === 'completed' || candidateStatus === 'cancelled') continue;
    if (!draft.openDue || entry.dueDate < draft.openDue) draft.openDue = entry.dueDate;
    if (candidateStatus === 'overdue') draft.openStatus = 'overdue';
    else if (!draft.openStatus) draft.openStatus = candidateStatus || 'scheduled';
  }

  const items: RecurringItem[] = [];
  for (const draft of drafts.values()) {
    draft.history.sort((left, right) => right.date.localeCompare(left.date));
    const lastService = draft.history[0] ?? null;
    const row = draft.rowIds.map((id) => rowById.get(id)).find(Boolean);
    const forecast = draft.rowIds.map((id) => forecasts.get(id)).find(Boolean);
    const { nextDueHours, nextThresholdText } = thresholdText(forecast, row);
    const nextDueDate = nextDueOf(draft.openDue, forecast);
    items.push({
      key: draft.key,
      boat: draft.boat,
      category: draft.category,
      kind: draft.kind,
      equipment: draft.equipment,
      side: draft.side,
      serviceType: draft.serviceType,
      system: draft.system,
      lastService,
      hoursAtService: lastService?.hours || HOURS_NOT_RECORDED,
      nextDueDate,
      nextDueHours,
      nextThresholdText,
      status: statusOf(draft.openStatus, forecast),
      history: draft.history,
      rowIds: draft.rowIds,
    });
  }

  const byRecentService = (left: RecurringItem, right: RecurringItem) =>
    (right.lastService?.date ?? '').localeCompare(left.lastService?.date ?? '') ||
    (left.nextDueDate || '9999-12-31').localeCompare(right.nextDueDate || '9999-12-31') ||
    left.equipment.localeCompare(right.equipment);

  return RECURRING_CATEGORIES.map((category) => {
    const scoped = items.filter((item) => item.category === category).sort(byRecentService);
    const groups = (['Port', 'Starboard', 'Generator', 'Other'] as EquipmentSide[])
      .map((side) => ({ side, label: GROUP_LABEL[side], items: scoped.filter((item) => item.side === side) }))
      .filter((group) => group.items.length > 0)
      .sort((left, right) => GROUP_ORDER[left.side] - GROUP_ORDER[right.side]);
    return { category, items: scoped, groups };
  });
}

/** One service interval of a piece of equipment, taken from the existing recurring result. */
export type EquipmentServiceItem = {
  key: string;
  serviceType: string;
  nextDueDate: string;
  nextThresholdText: string;
  status: RecurringStatus;
  lastServiceDate: string;
};

/** One row that belongs to a single piece of equipment (used to seed an equipment card). */
export type EquipmentScope = {
  key: string;
  boat: string;
  side: EquipmentSide;
  /** Equipment identifier recorded on the equipment's own records, '' when none is recorded. */
  equipmentId: string;
  equipment: string;
  /** The equipment name exactly as the maintenance records state it. */
  item: string;
  system: string;
  rows: MaintenanceRow[];
  forecast: ServiceForecast | undefined;
  /** Each recurring item of this equipment with its own interval, so items never merge. */
  services: EquipmentServiceItem[];
};

/**
 * Only the records of the named vessel. A card must never read another vessel's rows,
 * so this is an exact (spelling-tolerant) match rather than a contains match.
 */
const rowsOfVessel = (rows: MaintenanceRow[], boat: string) => {
  const wanted = normalize(boat);
  if (!wanted) return rows;
  return rows.filter((row) => normalize(row.boat) === wanted);
};

const rowEquipmentId = (row: MaintenanceRow) => (row.equipmentId || '').trim();
const rowItem = (row: MaintenanceRow) => (row.item || row.title || '').trim();
/** A side is only usable for identity when the record states it; a blank or "both" cannot separate two units. */
const statedSide = (row: MaintenanceRow): EquipmentSide | null => {
  const raw = (row.side || '').trim();
  if (blanks.has(normalize(raw))) return null;
  return sideOf(raw, '');
};

/**
 * Identity of the equipment a record belongs to.
 * Equipment id first; otherwise the record's own item name. The side must be
 * stated on the record: when side or name is missing the identity is unresolved,
 * and an unresolved record is shown on no card rather than guessed onto one.
 */
function equipmentIdentityOf(row: MaintenanceRow): { side: EquipmentSide; equipmentId: string; item: string } | null {
  const side = statedSide(row);
  const item = rowItem(row);
  if (!side || !normalize(item)) return null;
  return { side, equipmentId: rowEquipmentId(row), item };
}

/** Same identity rule the recurring sections use: equipment id when present, otherwise boat + side + item. */
const scopeKeyFor = (boat: string, equipmentId: string, item: string, side: EquipmentSide) =>
  equipmentId
    ? `eq:${normalize(boat)}:${side}:${normalize(equipmentId)}:${normalize(item)}`
    : `nm:${normalize(boat)}:${side}:${normalize(item)}`;

/**
 * Reads the existing records behind one piece of equipment so an equipment card
 * can show its own history. Read-only: the same rows, the same identity rule and
 * the same forecast calculation the recurring sections already use. A record is
 * only included when it resolves to this equipment's own identity, so port and
 * starboard (or engine and generator) histories never merge, and a record whose
 * equipment cannot be identified is never assigned to a card.
 */
/**
 * The library's own description of a piece of equipment, used only when it has no
 * maintenance record yet. It states what the operator typed and nothing more.
 */
export type EquipmentScopeSeed = {
  boat: string;
  side: EquipmentSide;
  item: string;
  system: string;
  equipmentId: string;
};

export async function loadEquipmentScope(boat: string, key: string, linkedKey = '', seed?: EquipmentScopeSeed | null): Promise<EquipmentScope | null> {
  const workOrders = await loadWorkOrders();
  const settings = await loadServiceSettings();
  const forecasts = await loadServiceForecasts(workOrders, settings);
  const scoped = rowsOfVessel(workOrders, boat);
  // A library record with no work order of its own still opens: the card shows the
  // recorded identity with an empty history, and no maintenance record is assigned.
  if (!linkedKey && seed && normalize(seed.item)) {
    const rows = seed.equipmentId
      ? scoped.filter((row) => statedSide(row) === seed.side && rowEquipmentId(row) === seed.equipmentId)
      : [];
    return {
      key,
      boat: seed.boat,
      side: seed.side,
      equipmentId: seed.equipmentId,
      equipment: seed.item,
      item: seed.item,
      system: seed.system,
      rows,
      forecast: undefined,
      services: await servicesFor(seed.boat, rows, await readMaintenanceHistoryForRows(rows), forecasts),
    };
  }
  // An equipment library row states which maintenance identity it stands for. That
  // one record seeds the identity, so a card works before any work order is filed
  // against it; without it the identity comes from the records themselves.
  if (linkedKey) {
    const seed = scoped.find((row) => scopeKeyFor(row.boat, rowEquipmentId(row), rowItem(row), statedSide(row) ?? 'Other') === linkedKey);
    const seedSide = seed ? statedSide(seed) : null;
    if (seed && seedSide) {
      const seedEquipmentId = rowEquipmentId(seed);
      const seedItem = rowItem(seed);
      const rows = scoped.filter((row) => {
        const identity = equipmentIdentityOf(row);
        if (!identity || identity.side !== seedSide) return false;
        return seedEquipmentId
          ? identity.equipmentId === seedEquipmentId
          : !identity.equipmentId && normalize(identity.item) === normalize(seedItem);
      });
      return {
        key: linkedKey,
        boat: seed.boat,
        side: seedSide,
        equipmentId: seedEquipmentId,
        equipment: seedItem || seed.system || 'Equipment',
        item: seedItem,
        system: seed.system,
        rows,
        forecast: rows.map((row) => forecasts.get(row.id)).find(Boolean),
        services: await servicesFor(seed.boat, rows, await readMaintenanceHistoryForRows(rows), forecasts),
      };
    }
  }
  const identified = scoped
    .map((row) => ({ row, identity: equipmentIdentityOf(row) }))
    .filter((entry): entry is { row: MaintenanceRow; identity: NonNullable<ReturnType<typeof equipmentIdentityOf>> } => Boolean(entry.identity));
  const match = identified.find(({ row, identity }) => scopeKeyFor(row.boat, identity.equipmentId, identity.item, identity.side) === key);
  if (!match) return null;
  const { side, equipmentId, item } = match.identity;
  // Same identity goes strictly one way: a card with an id only takes records with that
  // same id, and a card without one only same-name records that also have no id.
  const rows = identified
    .filter(({ identity }) => identity.side === side
      && (equipmentId
        ? identity.equipmentId === equipmentId
        : !identity.equipmentId && normalize(identity.item) === normalize(item)))
    .map(({ row }) => row);
  const forecast = rows.map((row) => forecasts.get(row.id)).find(Boolean);
  return {
    key,
    boat: match.row.boat,
    side,
    equipmentId,
    equipment: item || match.row.system || 'Equipment',
    item,
    system: match.row.system,
    rows,
    forecast,
    services: await servicesFor(match.row.boat, rows, await readMaintenanceHistoryForRows(rows), forecasts),
  };
}

/**
 * The recurring items behind one piece of equipment, each with its own interval and
 * the existing computed status. It reuses the recurring sections' own calculation on
 * this vessel and keeps only the items whose equipment identity is one of these rows,
 * so an oil change and a fuel filter stay two separate intervals.
 */
async function servicesFor(
  boat: string,
  rows: MaintenanceRow[],
  history: MaintenanceHistoryEntry[],
  forecasts: Map<string, ServiceForecast>,
): Promise<EquipmentServiceItem[]> {
  const rowIds = new Set(rows.map((row) => row.id));
  if (!rowIds.size || !normalize(boat)) return [];
  // The same recurring calculation, then this vessel's open schedule on top, so an
  // interval that is scheduled from the calendar still appears beside the finished ones.
  const open = await readOpenMaintenance({ boat });
  const sections = withOpenSchedule(
    buildRecurringSections(boat, rows, history, [], forecasts),
    open,
    [...rowIds],
  );
  const seen = new Set<string>();
  const out: EquipmentServiceItem[] = [];
  for (const section of sections) {
    for (const item of section.items) {
      if (!item.rowIds.some((id) => rowIds.has(id))) continue;
      if (seen.has(item.key)) continue;
      seen.add(item.key);
      out.push({
        key: item.key,
        serviceType: item.serviceType,
        nextDueDate: item.nextDueDate,
        nextThresholdText: item.nextThresholdText,
        status: item.status,
        lastServiceDate: item.lastService?.date ?? '',
      });
    }
  }
  return out;
}
