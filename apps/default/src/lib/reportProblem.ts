import type { EquipmentRecord } from '@/lib/equipmentLibrary';

/**
 * The priority choices a crew member actually sees. Each one maps onto an existing
 * option of the Priority field (`critical`, `high`, `low`), so a report never
 * introduces a second classification.
 */
export const REPORT_PRIORITIES = [
  { id: 'critical', label: 'Urgent / Safety Concern', tone: 'red' as const },
  { id: 'high', label: 'Needs Attention', tone: 'orange' as const },
  { id: 'low', label: 'Routine Repair', tone: 'blue' as const },
];

export type ReportPriorityId = (typeof REPORT_PRIORITIES)[number]['id'];
export type ReportPriorityTone = (typeof REPORT_PRIORITIES)[number]['tone'];

/** The plain words a crew member can pick without knowing the boat's vocabulary. */
export const REPORT_CATEGORIES = [
  { key: 'engines', label: 'Engines', match: ['main engines', 'engines'] },
  { key: 'generators', label: 'Generators', match: ['generators'] },
  { key: 'electrical', label: 'Electrical', match: ['electrical & batteries', 'electrical'] },
  { key: 'plumbing', label: 'Plumbing', match: ['pumps & plumbing', 'plumbing'] },
  { key: 'safety', label: 'Safety Equipment', match: ['safety equipment', 'safety'] },
  { key: 'hull', label: 'Hull and Deck', match: ['deck equipment', 'hull and deck', 'deck'] },
  { key: 'other', label: 'Other', match: [] },
] as const;

export type ReportCategoryKey = (typeof REPORT_CATEGORIES)[number]['key'];

const normalise = (value: string) => value.trim().toLowerCase().replace(/[^a-z0-9 &]/g, '');

/** The library category a plain-word button stands for, or '' for "Other". */
function categoryMatches(category: string, match: readonly string[]): boolean {
  const target = normalise(category);
  return match.some((candidate) => target === normalise(candidate));
}

const belongsToCategory = (record: EquipmentRecord, match: readonly string[]) => categoryMatches(record.category, match);

/**
 * The equipment records this vessel already has, grouped under the plain-word buttons.
 * Nothing is created: a record that no button covers is listed under Other so it can
 * still be reported.
 */
export function groupByReportCategory(records: EquipmentRecord[], vessel: string) {
  const mine = records.filter((record) => normalise(record.vessel) === normalise(vessel));
  const covered = REPORT_CATEGORIES.filter((category) => category.key !== 'other');
  return REPORT_CATEGORIES.map((category) => ({
    key: category.key,
    label: category.label,
    records: category.key === 'other'
      ? mine.filter((record) => !covered.some((other) => belongsToCategory(record, other.match)))
      : mine.filter((record) => belongsToCategory(record, category.match)),
  }));
}

/** Every record for the vessel, so the name search can reach equipment in any group. */
export function vesselEquipment(records: EquipmentRecord[], vessel: string): EquipmentRecord[] {
  return records.filter((record) => normalise(record.vessel) === normalise(vessel));
}

/** The work-order system a report carries, taken from the equipment's own category. */
export function systemForReport(record: EquipmentRecord | null): string {
  const category = record?.category.trim();
  return category ? category : 'General Maintenance';
}
