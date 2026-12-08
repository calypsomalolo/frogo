// Fired whenever a work order is created, updated, or completed so any open
// screen (e.g. the Open Work Orders list) can refresh immediately.
import { dropMaintenanceSnapshots } from '@/lib/maintenanceInvalidation';

export const MAINTENANCE_DATA_UPDATED_EVENT = 'frogo:maintenance-data-updated';

export function notifyMaintenanceDataChanged(): void {
  dropMaintenanceSnapshots();
  if (typeof window !== 'undefined') window.dispatchEvent(new Event(MAINTENANCE_DATA_UPDATED_EVENT));
}

export type MaintenanceVisibilityRecord = {
  title?: string;
  item?: string;
  system?: string;
  status?: string;
  person?: string;
  notes?: string;
  parts?: string;
  history?: string;
  documents?: string;
  latestUpdate?: string;
  latestBy?: string;
  latestAt?: string;
};

const EMPTY_REFERENCE_TITLES = [
  'complete dated maintenance log and equipment reference',
  'historical service and repair log',
];
const GENERIC_REFERENCE_PATTERN = /^(?:maintenance|equipment|service|repair)\s+(?:log|reference|information)(?:\s+and\s+(?:equipment|repair)\s+reference)?$/i;
const HISTORICAL_IMPORT_LABEL = 'historical log import';

const normalize = (value: string | undefined) => (value ?? '').trim().toLowerCase();
const meaningful = (value: string | undefined) => normalize(value).length > 0;

/** Keeps real work, notes, updates, and documented imports visible while hiding empty reference shells. */
export function isVisibleMaintenanceRecord(record: MaintenanceVisibilityRecord): boolean {
  const title = normalize(record.title);
  const item = normalize(record.item);
  const assignment = normalize(record.person);
  const isEmptyReferenceTitle = EMPTY_REFERENCE_TITLES.some((phrase) => title === phrase || item === phrase);
  const hasDetails = [record.notes, record.parts, record.history, record.documents, record.latestUpdate, record.latestBy, record.latestAt].some(meaningful);
  const hasWorkLabel = [title, item].some((value) => meaningful(value) && !EMPTY_REFERENCE_TITLES.includes(value) && !GENERIC_REFERENCE_PATTERN.test(value));
  const substantive = hasDetails || hasWorkLabel;
  const genericReference = isEmptyReferenceTitle || GENERIC_REFERENCE_PATTERN.test(title) || GENERIC_REFERENCE_PATTERN.test(item);
  if (genericReference && !hasDetails && !hasWorkLabel) return false;
  if (assignment === HISTORICAL_IMPORT_LABEL && !substantive) return false;
  return substantive;
}

export function isHistoricalImportPlaceholder(record: MaintenanceVisibilityRecord): boolean {
  const title = normalize(record.title);
  const item = normalize(record.item);
  const assignment = normalize(record.person);
  const matchesLabel = assignment === HISTORICAL_IMPORT_LABEL;
  const matchesTitle = EMPTY_REFERENCE_TITLES.some((phrase) => title === phrase || item === phrase) || GENERIC_REFERENCE_PATTERN.test(title) || GENERIC_REFERENCE_PATTERN.test(item);
  const hasDetails = [record.notes, record.parts, record.history, record.documents, record.latestUpdate, record.latestBy, record.latestAt].some(meaningful);
  const hasWorkLabel = [title, item].some((value) => meaningful(value) && !EMPTY_REFERENCE_TITLES.includes(value) && !GENERIC_REFERENCE_PATTERN.test(value));
  return (matchesLabel || matchesTitle) && !hasDetails && !hasWorkLabel;
}

type MaintenanceValues = Record<string, string | number | undefined>;

const DATE_FIELDS = new Set(['/attributes/@due01', '/attributes/@lsdte']);
const NUMBER_FIELDS = new Set(['/attributes/@hours', '/attributes/@pcomp', '/attributes/@lshrs']);

function toCloudDate(value: string): string {
  if (!value) return '';
  return value.length === 10 ? `${value}T12:00:00.000Z` : value;
}

export function maintenanceWrite(values: MaintenanceValues): Record<string, string | number> {
  return Object.entries(values).reduce<Record<string, string | number>>((result, [key, value]) => {
    if (value == null || value === '') return result;
    if (DATE_FIELDS.has(key) && typeof value === 'string') {
      result[key] = toCloudDate(value);
      return result;
    }
    if (NUMBER_FIELDS.has(key) && typeof value === 'string') {
      const numericValue = Number(value);
      if (Number.isFinite(numericValue)) result[key] = numericValue;
      return result;
    }
    result[key] = value;
    return result;
  }, {});
}
