// FLEET EQUIPMENT LIBRARY reader/writer.
//
// The library is its own project (EQUIPMENT_LIBRARY_PROJECT_ID). It holds one row
// per physical piece of equipment; Fleet Maintenance work orders are never copied
// into it. A row's permanent identity is the EQUIPMENT ID it stores, and the
// maintenance records that belong to it are the work orders whose own equipment id
// (or, where none is recorded, vessel + side + equipment name) matches. Nothing is
// inferred beyond that, so port and starboard stay separate and an ambiguous
// record is attached to no equipment.
//
// Photos, documents, parts and fluid capacities live on this row, never on a work
// order, so they stay with the equipment when work orders are completed or archived.
import { createNode, updateNode, getFieldValue, getTitle, type GenesisNode } from '@/lib/genesis-data';
import { getCachedNodes, invalidateCachedNodes } from '@/lib/rowCache';

export const EQUIPMENT_LIBRARY_PROJECT_ID = 'ABUK46gfQzedgAEd';

export const LIBRARY_VESSELS = ['Calypso', 'Malolo', 'QuickSilver'] as const;
export type LibraryVessel = (typeof LIBRARY_VESSELS)[number];

/** Vessel order used by the library screen. */
export const VESSEL_ORDER: LibraryVessel[] = ['Calypso', 'Malolo', 'QuickSilver'];

/** Equipment categories, in the order the library lists them. */
export const EQUIPMENT_CATEGORIES = [
  'Main Engines',
  'Generators',
  'Transmissions',
  'Fuel Systems',
  'Cooling Systems',
  'Electrical & Batteries',
  'Steering & Hydraulics',
  'Pumps & Plumbing',
  'Navigation Electronics',
  'HVAC & Refrigeration',
  'Deck Equipment',
  'Safety Equipment',
  'Other Equipment',
] as const;
export type EquipmentCategory = (typeof EQUIPMENT_CATEGORIES)[number];

export const EQUIPMENT_STATUSES = ['Active', 'Out of service', 'Inactive', 'Replaced'] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

export const SIDE_LABELS = ['Port', 'Starboard', 'Generator', 'Vessel-wide'] as const;
export type EquipmentSideLabel = (typeof SIDE_LABELS)[number];

/** One common replacement part, with where it is bought. Nothing here orders anything. */
export type EquipmentPart = {
  id: string;
  name: string;
  manufacturer: string;
  partNumber: string;
  quantity: string;
  supplier: string;
  supplierUrl: string;
  orderUrl: string;
  notes: string;
};

export const DOCUMENT_KINDS = [
  "Owner's manual",
  'Service manual',
  'Parts diagram',
  'Wiring diagram',
  'Installation instructions',
  'Other document',
] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** One uploaded file kept on the equipment record. */
export type EquipmentDocument = {
  id: string;
  kind: DocumentKind;
  label: string;
  url: string;
  fileName: string;
};

export type EquipmentRecord = {
  id: string;
  /** Permanent equipment id entered on the record itself. */
  equipmentId: string;
  name: string;
  vessel: string;
  category: string;
  side: EquipmentSideLabel | '';
  location: string;
  manufacturer: string;
  model: string;
  serial: string;
  partNumber: string;
  installationDate: string;
  status: string;
  ratedPower: string;
  rpm: string;
  voltage: string;
  oilCapacity: string;
  coolantCapacity: string;
  transmissionFluid: string;
  fluidCapacities: string;
  operatingHours: string;
  /** Numeric hours on the gauge (Captain's Log reading kept on the card). */
  currentHours: number | null;
  otherSpecs: string;
  mainPhoto: string;
  photos: string[];
  manual: string;
  documents: string[];
  wiring: string[];
  partsDiagrams: string[];
  /** Structured parts. `parts` keeps the older free-text entry, still shown read-only. */
  partsList: EquipmentPart[];
  parts: string;
  /** Structured uploaded documents. The URL fields above are older entries, still shown. */
  documentsList: EquipmentDocument[];
  notes: string;
  /** True when this row carries the maintenance-record identity it was linked to. */
  linkedKey: string;
};

/** The parts of a record that identify one physical unit. */
export type EquipmentIdentityInput = {
  equipmentId: string;
  name: string;
  vessel: string;
  category: string;
  side: EquipmentSideLabel | '';
};

/** Every editable value of a record, as text. Blank means "not recorded". */
export type EquipmentEditable = {
  name: string;
  vessel: string;
  category: string;
  side: EquipmentSideLabel | '';
  status: string;
  location: string;
  manufacturer: string;
  model: string;
  serial: string;
  partNumber: string;
  installationDate: string;
  ratedPower: string;
  rpm: string;
  voltage: string;
  oilCapacity: string;
  coolantCapacity: string;
  transmissionFluid: string;
  fluidCapacities: string;
  operatingHours: string;
  otherSpecs: string;
  notes: string;
};

const FIELD = {
  equipmentId: '@eqpid',
  vessel: '@eqves',
  category: '@eqcat',
  side: '@eqside',
  location: '@eqloc',
  manufacturer: '@eqmake',
  model: '@eqmodel',
  serial: '@eqserial',
  partNumber: '@eqmpn',
  installationDate: '@eqinst',
  status: '@eqstat',
  ratedPower: '@eqpower',
  rpm: '@eqrpm',
  voltage: '@eqvolt',
  oil: '@eqoil',
  coolant: '@eqcool',
  transmission: '@eqtrans',
  fluid: '@eqfluid',
  hours: '@eqhrs',
  currentHours: '@eqcurhrs',
  otherSpecs: '@eqspecs',
  mainPhoto: '@eqphoto',
  photos: '@eqphotos',
  manual: '@eqmanual',
  documents: '@eqdocs',
  wiring: '@eqwiring',
  partsDiagrams: '@eqpartsd',
  parts: '@eqparts',
  partsList: '@eqpartsj',
  documentsList: '@eqdocsj',
  linkedKey: '@eqitems',
  notes: '@eqnotes',
} as const;

const read = (node: GenesisNode, key: string) => getFieldValue(node, key) ?? '';

/** Option ids the Select fields on this project store, mapped to the label they show. */
const SELECT_OPTIONS: Record<string, Record<string, string>> = {
  [FIELD.vessel]: {
    'opt-calypso': 'Calypso',
    'opt-malolo': 'Malolo',
    'opt-quicksilver': 'QuickSilver',
  },
  [FIELD.category]: {
    'opt-cat-me': 'Main Engines',
    'opt-cat-gen': 'Generators',
    'opt-cat-trans': 'Transmissions',
    'opt-cat-fuel': 'Fuel Systems',
    'opt-cat-cool': 'Cooling Systems',
    'opt-cat-elec': 'Electrical & Batteries',
    'opt-cat-steer': 'Steering & Hydraulics',
    'opt-cat-pump': 'Pumps & Plumbing',
    'opt-cat-nav': 'Navigation Electronics',
    'opt-cat-hvac': 'HVAC & Refrigeration',
    'opt-cat-deck': 'Deck Equipment',
    'opt-cat-safety': 'Safety Equipment',
    'opt-cat-other': 'Other Equipment',
  },
  [FIELD.side]: {
    'opt-side-port': 'Port',
    'opt-side-stbd': 'Starboard',
    'opt-side-gen': 'Generator',
    'opt-side-other': 'Vessel-wide',
  },
  [FIELD.status]: {
    'opt-stat-active': 'Active',
    'opt-stat-shop': 'Out of service',
    'opt-stat-inactive': 'Inactive',
    'opt-stat-replaced': 'Replaced',
  },
};

/** Category option ids, in the same order as EQUIPMENT_CATEGORIES. */
const CATEGORY_CODES = [
  'me', 'gen', 'trans', 'fuel', 'cool', 'elec', 'steer',
  'pump', 'nav', 'hvac', 'deck', 'safety', 'other',
] as const;

/**
 * The option id a label is stored as. This project stores Select columns as option ids,
 * so a write that sent the label would leave the column impossible to read back.
 */
const LABEL_TO_OPTION: Record<string, Record<string, string>> = {
  [FIELD.vessel]: {
    calypso: 'opt-calypso',
    malolo: 'opt-malolo',
    quicksilver: 'opt-quicksilver',
  },
  [FIELD.category]: Object.fromEntries(
    EQUIPMENT_CATEGORIES.map((category, index) => [category.toLowerCase(), `opt-cat-${CATEGORY_CODES[index]}`]),
  ),
  [FIELD.side]: {
    port: 'opt-side-port',
    starboard: 'opt-side-stbd',
    generator: 'opt-side-gen',
    'vessel-wide': 'opt-side-other',
    'vessel wide': 'opt-side-other',
  },
  [FIELD.status]: {
    active: 'opt-stat-active',
    'out of service': 'opt-stat-shop',
    inactive: 'opt-stat-inactive',
    replaced: 'opt-stat-replaced',
  },
};

/**
 * The value to store in a Select column for the label the form shows. Blank clears the
 * column; a label this project has no option for is refused instead of being written as
 * text no reader can resolve.
 */
function selectValue(field: string, label: string): string {
  const clean = (label || '').trim();
  if (!clean) return '';
  const table = LABEL_TO_OPTION[field];
  if (!table) return clean;
  const option = (SELECT_OPTIONS[field] ?? {})[clean] ? clean : table[clean.toLowerCase()];
  if (!option) {
    throw new Error(`"${clean}" is not a choice this equipment library offers. Pick one from the list and save again.`);
  }
  return option;
}

const OPTION_ID = /opt-[a-z0-9-]+/i;

/**
 * A Select field is stored as an option id, and the read helper stringifies the whole
 * stored value. Reading it straight through would group `opt-calypso` under no vessel
 * at all, so every Select value is resolved to the label the project shows.
 */
const readSelect = (node: GenesisNode, key: string) => {
  const table = SELECT_OPTIONS[key] ?? {};
  // The raw stored value first: a Select arrives as `{ type: 'Select', optionId }`, and
  // the read helper would flatten that to "[object Object]" and lose the option id.
  const stored: unknown = node.fieldValues[key] ?? node.fieldValues[`/attributes/${key}`];
  const candidate =
    stored && typeof stored === 'object'
      ? String((stored as { optionId?: unknown; id?: unknown }).optionId ?? (stored as { id?: unknown }).id ?? '')
      : read(node, key);
  const raw = candidate.trim();
  if (!raw) return '';
  if (table[raw]) return table[raw];
  const id = raw.match(OPTION_ID)?.[0];
  return id && table[id] ? table[id] : raw;
};

const lines = (value: string, separator = /[\n,]+/) =>
  (value || '')
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);

/** The row's name, read from the row title: this library stores the equipment name as `/text`. */
const titleOf = (node: GenesisNode) => getTitle(node, '/text') ?? '';

/**
 * The permanent equipment id an operator actually typed. A record that has none is
 * still listed (it is real equipment), but it cannot link a maintenance record.
 */
export const permanentIdOf = (record: EquipmentRecord) => (record.equipmentId || '').trim();

/** Structured values are stored as JSON in their own field. A damaged value never hides the record. */
function readJsonArray<T>(raw: string, shape: (value: Record<string, unknown>, index: number) => T | null): T[] {
  if (!raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((entry, index) => (entry && typeof entry === 'object' ? shape(entry as Record<string, unknown>, index) : null))
      .filter((entry): entry is T => entry != null);
  } catch {
    return [];
  }
}

const text = (value: unknown) => (typeof value === 'string' ? value : value == null ? '' : String(value));

const toPart = (value: Record<string, unknown>, index: number): EquipmentPart => ({
  id: text(value.id) || `p${index + 1}`,
  name: text(value.name),
  manufacturer: text(value.manufacturer),
  partNumber: text(value.partNumber),
  quantity: text(value.quantity),
  supplier: text(value.supplier),
  supplierUrl: text(value.supplierUrl),
  orderUrl: text(value.orderUrl),
  notes: text(value.notes),
});

const toDocument = (value: Record<string, unknown>, index: number): EquipmentDocument => {
  const kind = text(value.kind);
  return {
    id: text(value.id) || `d${index + 1}`,
    kind: (DOCUMENT_KINDS as readonly string[]).includes(kind) ? (kind as DocumentKind) : 'Other document',
    label: text(value.label),
    url: text(value.url),
    fileName: text(value.fileName),
  };
};

const toRecord = (node: GenesisNode): EquipmentRecord => ({
  id: node.id,
  equipmentId: read(node, FIELD.equipmentId),
  name: titleOf(node),
  vessel: readSelect(node, FIELD.vessel),
  category: readSelect(node, FIELD.category),
  side: readSelect(node, FIELD.side) as EquipmentSideLabel | '',
  location: read(node, FIELD.location),
  manufacturer: read(node, FIELD.manufacturer),
  model: read(node, FIELD.model),
  serial: read(node, FIELD.serial),
  partNumber: read(node, FIELD.partNumber),
  installationDate: read(node, FIELD.installationDate).slice(0, 10),
  status: readSelect(node, FIELD.status) || 'Active',
  ratedPower: read(node, FIELD.ratedPower),
  rpm: read(node, FIELD.rpm),
  voltage: read(node, FIELD.voltage),
  oilCapacity: read(node, FIELD.oil),
  coolantCapacity: read(node, FIELD.coolant),
  transmissionFluid: read(node, FIELD.transmission),
  fluidCapacities: read(node, FIELD.fluid),
  operatingHours: read(node, FIELD.hours),
  currentHours: (() => {
    const raw = getFieldValue(node, FIELD.currentHours);
    if (raw == null || raw === '') return null;
    const parsed = Number(raw);
    return Number.isFinite(parsed) ? parsed : null;
  })(),
  otherSpecs: read(node, FIELD.otherSpecs),
  mainPhoto: read(node, FIELD.mainPhoto),
  photos: lines(read(node, FIELD.photos)),
  manual: read(node, FIELD.manual),
  documents: lines(read(node, FIELD.documents)),
  wiring: lines(read(node, FIELD.wiring)),
  partsDiagrams: lines(read(node, FIELD.partsDiagrams)),
  partsList: readJsonArray(read(node, FIELD.partsList), toPart).filter((part) => part.name || part.partNumber),
  parts: read(node, FIELD.parts),
  documentsList: readJsonArray(read(node, FIELD.documentsList), toDocument).filter((document) => document.url),
  notes: read(node, FIELD.notes),
  linkedKey: read(node, FIELD.linkedKey),
});

/** One row's record, or null when that row cannot be read. A damaged row never hides the library. */
function toRecordSafe(node: GenesisNode): EquipmentRecord | null {
  try {
    const record = toRecord(node);
    return record.name ? record : null;
  } catch {
    return null;
  }
}

/**
 * Records already read this session, keyed by row id. A card opened from the library
 * starts from the record the list already holds, so it paints without waiting for the
 * project to be downloaded again. Every refresh replaces the entry, so a newer row
 * always wins over the copy held here.
 */
const recordIndex = new Map<string, EquipmentRecord>();
let librarySnapshot: { records: EquipmentRecord[]; at: number } | null = null;

/**
 * A card opened from the library paints from this copy. It is held far longer than a
 * project snapshot because it is only paint: the card reads the server behind it, so a
 * row edited elsewhere still corrects itself. Expiring it in 30 seconds would only make
 * the next tap wait for the whole project again for no gain in accuracy.
 */
const LIBRARY_SNAPSHOT_MS = 30 * 60_000;

/** The record already read this session, if the library has one. Read only. */
export function peekEquipmentRecord(id: string | undefined): EquipmentRecord | null {
  if (!id) return null;
  return recordIndex.get(id) ?? null;
}

/** The library list already read this session, when it is still fresh. Read only. */
export function peekEquipmentLibrary(): EquipmentRecord[] | null {
  if (!librarySnapshot) return null;
  if (Date.now() - librarySnapshot.at > LIBRARY_SNAPSHOT_MS) return null;
  return librarySnapshot.records;
}

/**
 * Reads the library ahead of the first tap, so opening a card does not have to wait
 * for the project. Fire-and-forget: a failure leaves the next real read to report it.
 */
export function warmEquipmentLibrary(): void {
  void loadEquipmentLibrary().catch(() => undefined);
}

/**
 * After a write, the next read must come from the server instead of the shared
 * snapshot, so a card can never paint the row it just replaced.
 */
function afterWrite(): void {
  invalidateCachedNodes(EQUIPMENT_LIBRARY_PROJECT_ID);
  librarySnapshot = null;
  // A record indexed before this write must never paint again, so the index is cleared
  // with the snapshot and refilled by the read that follows the write.
  recordIndex.clear();
}

/**
 * The rows a fresh snapshot just produced. A card's own single-record read refreshes
 * only that record, so the rest of the index is dropped rather than left stale: the
 * library screen repopulates it from the same shared snapshot when it renders.
 */
function remember(records: EquipmentRecord[]): EquipmentRecord[] {
  recordIndex.clear();
  for (const record of records) recordIndex.set(record.id, record);
  librarySnapshot = { records, at: Date.now() };
  return records;
}

/** Every equipment record in the library. Shares one project read with the card. */
export async function loadEquipmentLibrary(): Promise<EquipmentRecord[]> {
  const nodes = await getCachedNodes(EQUIPMENT_LIBRARY_PROJECT_ID);
  return remember(nodes.map(toRecordSafe).filter((record): record is EquipmentRecord => record != null));
}

export async function loadEquipmentRecord(id: string): Promise<EquipmentRecord | null> {
  const nodes = await getCachedNodes(EQUIPMENT_LIBRARY_PROJECT_ID);
  const node = nodes.find((candidate) => candidate.id === id);
  if (!node) {
    recordIndex.delete(id);
    return null;
  }
  const record = toRecordSafe(node);
  if (record) recordIndex.set(id, record);
  return record;
}

export type NewEquipmentInput = {
  vessel: string;
  name: string;
  category: string;
  side?: EquipmentSideLabel | '';
  manufacturer?: string;
  model?: string;
  serial?: string;
  location?: string;
  mainPhoto?: string;
  specs?: string;
  parts?: string;
  /** Maintenance-record identity this equipment stands for, when it has one. */
  linkedKey?: string;
};

const key = (value: string) => (value || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

function nextEquipmentId(vessel: string, existing: EquipmentRecord[]): string {
  const vesselCode = (vessel || 'Fleet').replace(/[^a-z]/gi, '').slice(0, 4).toUpperCase() || 'FLT';
  const used = new Set(existing.map((record) => key(permanentIdOf(record))).filter(Boolean));
  let sequence = existing.filter((record) => key(record.vessel) === key(vessel)).length + 1;
  let candidate = `${vesselCode}-EQ-${String(sequence).padStart(3, '0')}`;
  while (used.has(key(candidate))) {
    sequence += 1;
    candidate = `${vesselCode}-EQ-${String(sequence).padStart(3, '0')}`;
  }
  return candidate;
}

/**
 * Saves an equipment record. Only vessel, name and category are required: the rest is
 * allowed to be filled in later from the same card.
 */
export async function createEquipmentRecord(input: NewEquipmentInput): Promise<EquipmentRecord> {
  const existing = await loadEquipmentLibrary();
  const equipmentId = nextEquipmentId(input.vessel, existing);
  const values: Record<string, string> = {
    '/text': input.name.trim(),
    [`/attributes/${FIELD.equipmentId}`]: equipmentId,
    [`/attributes/${FIELD.vessel}`]: selectValue(FIELD.vessel, input.vessel),
    [`/attributes/${FIELD.category}`]: selectValue(FIELD.category, input.category),
    [`/attributes/${FIELD.status}`]: selectValue(FIELD.status, 'Active'),
  };
  const optional: [string, string | undefined][] = [
    [FIELD.side, input.side || undefined],
    [FIELD.manufacturer, input.manufacturer],
    [FIELD.model, input.model],
    [FIELD.serial, input.serial],
    [FIELD.location, input.location],
    [FIELD.parts, input.parts],
    [FIELD.otherSpecs, input.specs],
    [FIELD.linkedKey, input.linkedKey],
  ];
  for (const [field, value] of optional) {
    if (value == null || !String(value).trim()) continue;
    const clean = String(value).trim();
    values[`/attributes/${field}`] =
      field === FIELD.side ? selectValue(FIELD.side, clean) : clean;
  }
  if (input.mainPhoto && input.mainPhoto.trim()) values[`/attributes/${FIELD.mainPhoto}`] = input.mainPhoto.trim();
  const created = await createNode(EQUIPMENT_LIBRARY_PROJECT_ID, values);
  afterWrite();
  if (created.ignoredKeys.length) {
    throw new Error(`The equipment was saved, but these values were not stored: ${created.ignoredKeys.join(', ')}.`);
  }
  const saved = await loadEquipmentLibrary();
  const match = created.id
    ? saved.find((record) => record.id === created.id)
    : saved.find((record) => record.equipmentId === equipmentId && key(record.name) === key(input.name));
  if (!match) throw new Error('The equipment record was saved but could not be read back. Reload the library to see it.');
  return match;
}

/**
 * Field key for each editable value, so an edit writes straight to the library's own
 * columns. Values are sent exactly as typed, blanks included: clearing a wrong figure
 * is an edit the operator is allowed to make, and every other column is left alone.
 */
const EDITABLE_FIELDS: Record<keyof EquipmentEditable, string> = {
  name: 'text',
  vessel: FIELD.vessel,
  category: FIELD.category,
  side: FIELD.side,
  status: FIELD.status,
  location: FIELD.location,
  manufacturer: FIELD.manufacturer,
  model: FIELD.model,
  serial: FIELD.serial,
  partNumber: FIELD.partNumber,
  installationDate: FIELD.installationDate,
  ratedPower: FIELD.ratedPower,
  rpm: FIELD.rpm,
  voltage: FIELD.voltage,
  oilCapacity: FIELD.oil,
  coolantCapacity: FIELD.coolant,
  transmissionFluid: FIELD.transmission,
  fluidCapacities: FIELD.fluid,
  operatingHours: FIELD.hours,
  otherSpecs: FIELD.otherSpecs,
  notes: FIELD.notes,
};

/**
 * Saves the information sheet of one record. Only the listed values are written, so
 * every other equipment record and every other column of this one is untouched.
 */
export async function saveEquipmentDetails(
  record: EquipmentRecord,
  values: EquipmentEditable,
): Promise<EquipmentRecord> {
  if (!values.name.trim()) throw new Error('The equipment name cannot be empty.');
  const payload: Record<string, string> = {};
  for (const [field, value] of Object.entries(values) as [keyof EquipmentEditable, string][]) {
    const target = EDITABLE_FIELDS[field];
    const trimmed = String(value ?? '').trim();
    // The four Select columns are stored as option ids; everything else is plain text.
    const stored = target === 'text' ? trimmed : target === FIELD.vessel || target === FIELD.category || target === FIELD.side || target === FIELD.status
      ? selectValue(target, trimmed)
      : trimmed;
    payload[target === 'text' ? '/text' : `/attributes/${target}`] = stored;
  }
  const result = await updateNode(EQUIPMENT_LIBRARY_PROJECT_ID, record.id, payload);
  afterWrite();
  if (result.ignoredKeys.length) {
    throw new Error(`These values were not stored: ${result.ignoredKeys.join(', ')}. Nothing else was changed.`);
  }
  const saved = await loadEquipmentRecord(record.id);
  if (!saved) throw new Error('The record was saved but could not be read back. Reload the library to see it.');
  return saved;
}

/** Writes one list-backed field (photos, parts, documents) and reads the row back. */
async function saveColumn(recordId: string, field: string, value: string): Promise<EquipmentRecord> {
  const result = await updateNode(EQUIPMENT_LIBRARY_PROJECT_ID, recordId, { [`/attributes/${field}`]: value });
  afterWrite();
  if (result.ignoredKeys.length) {
    throw new Error(`This value was not stored: ${result.ignoredKeys.join(', ')}. Nothing else was changed.`);
  }
  const saved = await loadEquipmentRecord(recordId);
  if (!saved) throw new Error('The change was saved but could not be read back. Reload the library to see it.');
  return saved;
}

/** Main photograph, plus the additional photographs kept on the same record. */
export async function saveEquipmentPhotos(
  record: EquipmentRecord,
  mainPhoto: string,
  photos: string[],
): Promise<EquipmentRecord> {
  const result = await updateNode(EQUIPMENT_LIBRARY_PROJECT_ID, record.id, {
    [`/attributes/${FIELD.mainPhoto}`]: mainPhoto.trim(),
    [`/attributes/${FIELD.photos}`]: photos.filter(Boolean).join('\n'),
  });
  afterWrite();
  if (result.ignoredKeys.length) throw new Error(`The photographs were not stored: ${result.ignoredKeys.join(', ')}.`);
  const saved = await loadEquipmentRecord(record.id);
  if (!saved) throw new Error('The photographs were saved but could not be read back. Reload the library to see them.');
  return saved;
}

export async function saveEquipmentParts(record: EquipmentRecord, parts: EquipmentPart[]): Promise<EquipmentRecord> {
  return saveColumn(record.id, FIELD.partsList, JSON.stringify(parts));
}

export async function saveEquipmentDocuments(record: EquipmentRecord, documents: EquipmentDocument[]): Promise<EquipmentRecord> {
  return saveColumn(record.id, FIELD.documentsList, JSON.stringify(documents));
}

/**
 * A part the operator removes is dropped from this reference list only. Maintenance
 * records and the older free-text parts note are separate and are never touched.
 */
export async function removeEquipmentPart(record: EquipmentRecord, partId: string): Promise<EquipmentRecord> {
  return saveEquipmentParts(record, record.partsList.filter((part) => part.id !== partId));
}

export async function removeEquipmentDocument(record: EquipmentRecord, documentId: string): Promise<EquipmentRecord> {
  return saveEquipmentDocuments(record, record.documentsList.filter((document) => document.id !== documentId));
}

export const newPartId = () =>
  `part-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

export const newDocumentId = () =>
  `doc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

/** Field keys the card edits, so the card never has to repeat them. */
export const EQUIPMENT_FIELD_KEYS = FIELD;

/** Groups records by vessel, then category, in the library's fixed order. */
export type EquipmentGroup = { category: string; records: EquipmentRecord[] };
export type EquipmentVesselGroup = { vessel: string; count: number; groups: EquipmentGroup[] };

export function groupLibrary(records: EquipmentRecord[]): EquipmentVesselGroup[] {
  return VESSEL_ORDER.map((vessel) => {
    const mine = records.filter((record) => key(record.vessel) === key(vessel));
    const groups = EQUIPMENT_CATEGORIES.map((category) => ({
      category,
      records: mine
        .filter((record) => key(record.category) === key(category))
        .sort((left, right) => left.name.localeCompare(right.name)),
    })).filter((group) => group.records.length > 0);
    const uncategorised = mine.filter((record) => !EQUIPMENT_CATEGORIES.some((category) => key(category) === key(record.category)));
    if (uncategorised.length) {
      groups.push({
        category: 'Other Equipment',
        records: uncategorised.sort((left, right) => left.name.localeCompare(right.name)),
      });
    }
    // Every vessel is kept, even with no records: the screen shows the chosen boat's own
    // empty state, never another vessel's list, and the tab counts read 0.
    return { vessel, count: mine.length, groups };
  });
}
