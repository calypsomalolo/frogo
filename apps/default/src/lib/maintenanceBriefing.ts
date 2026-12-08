import { getNodes, type GenesisNode } from '@/lib/genesis-data';
import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';
import { isVisibleMaintenanceRecord } from '@/lib/maintenanceRecord';
import {
  BRIEFING_BOATS,
  briefingWindow,
  categorize,
  completionDay,
  explain,
  followUpNotes,
  longDate,
  MAJOR,
  recordedReason,
  stampFormatter,
  type Briefing,
  type BriefingBoat,
  type BriefingItem,
} from '@/lib/maintenanceBriefingRules';

export const MAINTENANCE_PROJECT_ID = '474wkz2BmbpiHfbW';

const read = (node: GenesisNode, key: string) => {
  const raw = node.fieldValues[`/attributes/${key}`] ?? node.fieldValues[key];
  // Single-select fields store an object ({ type: 'Select', optionId }); stringifying
  // it yields "[object Object]", so the option id is read out of the object instead.
  if (raw != null && typeof raw === 'object') {
    const option = (raw as { optionId?: unknown }).optionId;
    return option == null ? '' : String(option).trim();
  }
  return String(raw ?? '');
};

type SourceRow = MaintenanceRow & { cost: string; created: string };

const toRow = (node: GenesisNode): SourceRow => ({
  id: node.id,
  boat: read(node, '@boat1'),
  title: String(node.fieldValues['/text'] ?? ''),
  system: read(node, '@equip'),
  item: read(node, '@item'),
  status: read(node, '@status'),
  priority: read(node, '@prior'),
  due: read(node, '@due01'),
  person: read(node, '@assigned'),
  notes: read(node, '@notes1'),
  parts: read(node, '@parts1'),
  hours: read(node, '@hours'),
  interval: read(node, '@interval'),
  history: read(node, '@history'),
  documents: read(node, '@docs01'),
  cost: read(node, '@cost1'),
  created: read(node, '@created'),
});

const isCompleted = (row: { status: string }) => row.status.toLowerCase().includes('complete');
const isArchivedDuplicate = (row: { title: string; item: string }) => /archived duplicate|import summary/i.test(`${row.title} ${row.item}`);
const isPdfSummary = (row: { title: string; item: string }) => /\.pdf\b/i.test(`${row.title} ${row.item}`) || /summary of|log summary/i.test(`${row.title} ${row.item}`);
const isTemplateShell = (row: { item: string; title: string; notes: string; history: string }) => /snapshot|template/i.test(`${row.item} ${row.title}`) && (/:\s*\|/.test(row.notes) || /:\s*;/.test(row.history));

const boatOf = (row: { boat: string; title: string }): BriefingBoat | null => {
  const haystack = `${row.boat} ${row.title}`.toLowerCase();
  return BRIEFING_BOATS.find((boat) => haystack.includes(boat.toLowerCase())) ?? null;
};

const dedupeKey = (item: BriefingItem) => [item.boatName, item.completedOn, (item.item || item.title).toLowerCase().replace(/\s+/g, ' ').trim(), item.person.toLowerCase().trim()].join('|');

function toItem(row: SourceRow, boatName: BriefingBoat, completedOn: string): BriefingItem {
  const searchText = `${row.item} ${row.title} ${row.system} ${row.notes} ${row.parts} ${row.history}`;
  const { category, label } = categorize(searchText);
  const base: BriefingItem = {
    ...row,
    boatName,
    completedOn,
    category,
    categoryLabel: label,
    headline: row.item || row.title || 'Maintenance recorded',
    explanation: explain(searchText),
    recordedReason: recordedReason(row),
    followUp: [],
    majorRepair: MAJOR.test(searchText),
  };
  return { ...base, followUp: followUpNotes(base) };
}

export function buildBriefing(nodes: GenesisNode[], now: Date = new Date()): Briefing {
  const window = briefingWindow(now);
  const seen = new Set<string>();
  const items: BriefingItem[] = [];

  for (const node of nodes) {
    const row = toRow(node);
    if (!isVisibleMaintenanceRecord(row) || !isCompleted(row) || isArchivedDuplicate(row) || isPdfSummary(row) || isTemplateShell(row)) continue;
    const boatName = boatOf(row);
    if (!boatName) continue;
    const completedOn = completionDay(row);
    if (!completedOn || completedOn < window.start || completedOn > window.end) continue;
    const item = toItem(row, boatName, completedOn);
    const key = dedupeKey(item);
    if (seen.has(key)) continue;
    seen.add(key);
    items.push(item);
  }

  items.sort((a, b) => b.completedOn.localeCompare(a.completedOn) || a.headline.localeCompare(b.headline));

  const byBoat = BRIEFING_BOATS.map((boat) => ({ boat, items: items.filter((item) => item.boatName === boat) }));
  const attention = items.filter((item) => item.followUp.length > 0);
  const boats = byBoat.filter((entry) => entry.items.length > 0).map((entry) => entry.boat);
  const totals = {
    jobs: items.length,
    boats,
    safety: items.filter((item) => item.category === 'safety').length,
    major: items.filter((item) => item.majorRepair).length,
    routine: items.filter((item) => item.category === 'routine').length,
    inspections: items.filter((item) => item.category === 'inspection').length,
    followUps: attention.length,
  };

  return { window, generatedAt: stampFormatter.format(now), items, byBoat, attention, totals, overview: overviewLines(items, totals) };
}

function nameList(values: string[]): string {
  if (values.length === 0) return '';
  if (values.length === 1) return values[0];
  return `${values.slice(0, -1).join(', ')} and ${values[values.length - 1]}`;
}

function overviewLines(items: BriefingItem[], totals: Briefing['totals']): string[] {
  if (items.length === 0) return [];
  const lines: string[] = [];
  const jobWord = totals.jobs === 1 ? 'job' : 'jobs';
  lines.push(`We closed out ${totals.jobs} maintenance ${jobWord} in the last seven days, covering ${nameList(totals.boats)}.`);

  const safety = items.filter((item) => item.category === 'safety');
  if (safety.length > 0) lines.push(`Safety-related work: ${nameList(safety.slice(0, 4).map((item) => `${item.boatName} - ${item.headline}`))}${safety.length > 4 ? `, plus ${safety.length - 4} more` : ''}.`);
  else lines.push('No safety-related items were logged in this window.');

  const major = items.filter((item) => item.majorRepair);
  if (major.length > 0) lines.push(`Bigger jobs: ${nameList(major.slice(0, 3).map((item) => `${item.boatName} - ${item.headline}`))}.`);
  else lines.push('Nothing in this window was a major repair or rebuild.');

  const routine = items.filter((item) => item.category === 'routine');
  if (routine.length > 0) lines.push(`Routine service came to ${routine.length} ${routine.length === 1 ? 'item' : 'items'}, the scheduled upkeep such as oil, filters and zincs.`);
  if (totals.inspections > 0) lines.push(`${totals.inspections} ${totals.inspections === 1 ? 'item was' : 'items were'} an inspection or check rather than a repair.`);

  if (totals.followUps > 0) lines.push(`${totals.followUps} completed ${totals.followUps === 1 ? 'item needs' : 'items need'} a second look, listed at the bottom of this briefing.`);
  else lines.push('Nothing in this window is waiting on follow-up.');

  return lines;
}

export async function loadBriefing(now: Date = new Date()): Promise<Briefing> {
  const nodes = await getNodes(MAINTENANCE_PROJECT_ID);
  return buildBriefing(nodes, now);
}

export const emptyBriefingMessage = 'No completed maintenance was recorded for the fleet during the last seven days.';
export { longDate };
