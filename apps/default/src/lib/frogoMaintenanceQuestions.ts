// Read-only maintenance questions typed into FROGO.
//
// Answers come from the Fleet Maintenance records through the existing
// maintenanceHistory reader. Nothing here writes, and nothing is answered from
// guesswork: an empty result says so in plain words.
import {
  HOURS_NOT_RECORDED,
  readMaintenanceHistory,
  readOpenMaintenance,
  type MaintenanceHistoryEntry,
  type OpenMaintenanceEntry,
} from '@/lib/maintenanceHistory';

const BOAT_PATTERNS: { boat: string; match: RegExp }[] = [
  { boat: 'Calypso', match: /\bcalypso'?s?\b/i },
  { boat: 'Malolo', match: /\bmalolo'?s?\b/i },
  { boat: 'Quicksilver', match: /\bquick\s?silver'?s?\b/i },
];

const BOAT_NAME = /\b(calypso|malolo|quick\s?silver)\b/i;
const MAINTENANCE_WORD = /\b(oil|service[ds]?|servicing|maintenance|work\s?order|repair[ds]?|overdue|due|upcoming|history|hours|generator|genset|impeller|zinc|filter|inspection[ds]?|inspected|performed|completed)\b/i;
const READ_VERB = /\b(show|list|tell|find|display|pull\s+up|look\s+up)\b/i;
const QUESTION_WORD = /^(when|what|which|who|how|where|is|are|was|were|did|does|do|has|have|any|show|list|tell)\b/i;

function detectBoat(text: string): string {
  return BOAT_PATTERNS.find((entry) => entry.match.test(text))?.boat ?? '';
}

/** Port / starboard, and propulsion engine vs generator, from the question's own words. */
function detectScope(text: string): string {
  const lower = text.toLowerCase();
  const side = /\bstarboard\b|\bstbd\b|\bright\s+engine\b/.test(lower)
    ? 'Starboard'
    : /\bport\b|\bleft\s+engine\b/.test(lower)
      ? 'Port'
      : '';
  const generator = /\bgenerator\b|\bgen\s?set\b/.test(lower);
  const engine = /\bengine\b|\bmotor\b/.test(lower);
  if (generator) return side ? `${side} generator` : 'generator';
  if (engine) return side ? `${side} engine` : 'engine';
  if (side) return side;
  if (/\boil\s?change\b/.test(lower)) return 'oil change';
  return '';
}

/** Narrowing term for the history lookup. An unsided "engine" stays broad on purpose. */
function detectItemQuery(text: string): string {
  const scope = detectScope(text);
  if (!scope) return '';
  if (scope === 'engine' || scope === 'generator') return '';
  return scope;
}

function isOpenQuestion(text: string): boolean {
  return /\boverdue\b|\bcoming\s+up\b|\bdue\s+soon\b|\bupcoming\b|\bwhat'?s\s+due\b|\bwhats\s+due\b|\bopen\b|\bscheduled\b|\bneeds?\s+(doing|attention)\b/i.test(text);
}

function isHoursQuestion(text: string): boolean {
  return /\bengine\s?hours?\b|\bhours?\b\s+(at|during|on)\b|\bat\s+the\s+last\b/i.test(text);
}

/**
 * True only for a read-only question about maintenance records that this
 * handler can answer. Creation requests are handled earlier in the chat and
 * never reach this test; anything without a named vessel, a maintenance word
 * and a question shape is left to the existing routing.
 */
export function isMaintenanceQuestion(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 8) return false;
  if (!QUESTION_WORD.test(trimmed) && !READ_VERB.test(trimmed)) return false;
  if (!MAINTENANCE_WORD.test(trimmed)) return false;
  if (!BOAT_NAME.test(trimmed)) return false;
  // A write intent belongs to the creation workflow, never here.
  if (/\b(add|create|open|make|start|schedule|log|record|complete|edit|delete|remove|close)\b.*\b(work\s?order|maintenance|oil\s?change|service)\b/i.test(trimmed)) return false;
  return true;
}

function longDate(iso: string): string {
  if (!iso) return 'Date not recorded';
  const [year, month, day] = iso.split('-').map(Number);
  if (!year || !month || !day) return iso;
  return new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC' })
    .format(new Date(Date.UTC(year, month - 1, day, 12)));
}

function hoursLine(entry: MaintenanceHistoryEntry): string {
  if (entry.hoursSource === 'recorded') return `Hours: ${entry.hours} (recorded on the maintenance record)`;
  if (entry.hoursSource === 'captains-log') {
    const detail = entry.logHours
      .map((reading) => `${reading.label} ${reading.value} on the ${longDate(reading.logDate)} Captain's Log`)
      .join('; ');
    return `Hours: ${entry.hours} (from the Captain's Log, not the maintenance record${detail ? `: ${detail}` : ''})`;
  }
  return `Hours: ${HOURS_NOT_RECORDED}`;
}

function historyBlock(entry: MaintenanceHistoryEntry): string[] {
  const lines = [
    `- ${longDate(entry.date)} - ${entry.component || entry.equipment || entry.serviceType}`,
    `  Work: ${entry.workPerformed}`,
  ];
  if (entry.boat) lines.push(`  Vessel: ${entry.boat}`);
  if (entry.person) lines.push(`  Completed by: ${entry.person}`);
  lines.push(`  ${hoursLine(entry)}`);
  if (entry.notes) lines.push(`  Notes: ${entry.notes}`);
  return lines;
}

function openBlock(entry: OpenMaintenanceEntry): string[] {
  const status = entry.status === 'overdue' ? 'OVERDUE' : entry.status === 'due-soon' ? 'Due soon' : 'Scheduled';
  const lines = [`- ${status} - ${entry.title}`, `  Due: ${longDate(entry.dueDate)}`];
  if (entry.boat) lines.push(`  Vessel: ${entry.boat}`);
  if (entry.category) lines.push(`  Category: ${entry.category}`);
  if (entry.priority) lines.push(`  Priority: ${entry.priority}`);
  if (entry.assignee) lines.push(`  Assigned to: ${entry.assignee}`);
  return lines;
}

const FOOTER = 'Source: Fleet Maintenance records (read-only).';

function clarify(boat: string): string {
  return `I can look that up, but I need one detail first: which piece of equipment on ${boat}? Try "the port engine", "the starboard engine" or "the generator".`;
}

/**
 * Builds the answer for a maintenance question, or null when the question is
 * outside this handler's scope so the existing routing can take it.
 */
export async function answerMaintenanceQuestion(question: string): Promise<string | null> {
  if (!isMaintenanceQuestion(question)) return null;
  const boat = detectBoat(question);
  if (!boat) return null;

  const item = detectItemQuery(question);
  const wantsOpen = isOpenQuestion(question);
  const wantsHours = isHoursQuestion(question);
  const wantsHistory = /\b(last|when|history|recent|recently|completed|performed|serviced|service|oil\s?change|how\s+many\s+times)\b/i.test(question) || !wantsOpen;

  // A named side with no equipment is genuinely ambiguous, so ask once.
  if (/\b(port|starboard|stbd)\b/i.test(question) && !/\bengine\b|\bgenerator\b|\bgen\s?set\b|\boil\s?change\b/i.test(question)) {
    return clarify(boat);
  }

  try {
    const [history, open] = await Promise.all([
      wantsHistory || wantsHours
        ? readMaintenanceHistory({ boat, item: item || undefined, limit: wantsOpen ? 25 : 12 })
        : Promise.resolve<MaintenanceHistoryEntry[]>([]),
      wantsOpen ? readOpenMaintenance({ boat }) : Promise.resolve<OpenMaintenanceEntry[]>([]),
    ]);

    const sections: string[] = [];

    if (wantsHours && !history.length) {
      const scope = item ? ` for ${item}` : '';
      sections.push(`I found no completed maintenance record${scope} on ${boat}, so I cannot report engine hours for it. Nothing is recorded, so I will not guess.`);
    } else if (wantsHours) {
      const latest = history[0];
      sections.push([
        `Last matching ${boat} service: ${longDate(latest.date)}`,
        `${latest.component || latest.equipment || latest.serviceType}`,
        `Work: ${latest.workPerformed}`,
        hoursLine(latest),
      ].join('\n'));
      if (history.length > 1) {
        sections.push(`Earlier matching records:\n${history.slice(1, 6).flatMap(historyBlock).join('\n')}`);
      }
    } else if (history.length) {
      const heading = wantsOpen ? `Most recent completed ${boat} maintenance` : `${boat} maintenance history`;
      sections.push(`${heading}\n\n${history.slice(0, 8).flatMap(historyBlock).join('\n')}`);
    } else if (!wantsOpen) {
      const scope = item ? ` for ${item}` : '';
      sections.push(`I found no completed maintenance record${scope} on ${boat}. Nothing is recorded for that request, so I will not guess.`);
    }

    if (wantsOpen) {
      const active = open.filter((entry) => entry.status !== 'completed' && entry.status !== 'cancelled');
      const overdue = active.filter((entry) => entry.status === 'overdue');
      const upNext = active.filter((entry) => entry.status !== 'overdue');
      if (!active.length) {
        sections.push(`Nothing is overdue or scheduled on ${boat} in the maintenance calendar.`);
      } else {
        if (overdue.length) sections.push(`Overdue on ${boat}\n\n${overdue.slice(0, 8).flatMap(openBlock).join('\n')}`);
        if (upNext.length) sections.push(`Coming up on ${boat}\n\n${upNext.slice(0, 8).flatMap(openBlock).join('\n')}`);
      }
    }

    if (!sections.length) return null;
    sections.push(FOOTER);
    return sections.join('\n\n');
  } catch (error) {
    const message = error instanceof Error ? error.message : 'unknown error';
    return `I could not read the maintenance records just now, so I have no answer to give rather than an invented one. Please try again, or open Fleet Maintenance directly.\n\n_Error: ${message}_`;
  }
}
