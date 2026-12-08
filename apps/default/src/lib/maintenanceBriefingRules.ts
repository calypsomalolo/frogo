import type { MaintenanceRow } from '@/components/MaintenanceRecordDetail';

export const BRIEFING_BOATS = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export type BriefingBoat = typeof BRIEFING_BOATS[number];
export type BriefingCategory = 'safety' | 'inspection' | 'corrective' | 'routine' | 'general';

export type BriefingItem = MaintenanceRow & {
  boatName: BriefingBoat;
  cost: string;
  created: string;
  completedOn: string;
  category: BriefingCategory;
  categoryLabel: string;
  headline: string;
  explanation: string;
  recordedReason: string;
  followUp: string[];
  majorRepair: boolean;
};

export type BriefingWindow = { start: string; end: string; label: string };

export type Briefing = {
  window: BriefingWindow;
  generatedAt: string;
  items: BriefingItem[];
  byBoat: { boat: BriefingBoat; items: BriefingItem[] }[];
  attention: BriefingItem[];
  totals: { jobs: number; boats: BriefingBoat[]; safety: number; major: number; routine: number; inspections: number; followUps: number };
  overview: string[];
};

const HAWAII = 'Pacific/Honolulu';
const dayFormatter = new Intl.DateTimeFormat('en-CA', { timeZone: HAWAII, year: 'numeric', month: '2-digit', day: '2-digit' });
export const stampFormatter = new Intl.DateTimeFormat('en-US', { timeZone: HAWAII, month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function hawaiiToday(now: Date = new Date()): string {
  return dayFormatter.format(now);
}

export function shiftDay(day: string, days: number): string {
  const shifted = new Date(`${day}T12:00:00Z`);
  shifted.setUTCDate(shifted.getUTCDate() + days);
  return shifted.toISOString().slice(0, 10);
}

export function longDate(day: string): string {
  if (!day) return 'Date not recorded';
  return new Intl.DateTimeFormat('en-US', { weekday: 'short', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${day}T12:00:00Z`));
}

export function briefingWindow(now: Date = new Date()): BriefingWindow {
  const end = hawaiiToday(now);
  const start = shiftDay(end, -6);
  return { start, end, label: `${longDate(start)} through ${longDate(end)}` };
}

const EXPLANATIONS: { match: RegExp; text: string }[] = [
  { match: /epirb|emergency beacon/i, text: 'The EPIRB is the emergency beacon that calls for rescue if the vessel is in distress, so its checks and registration are safety critical.' },
  { match: /life ?raft|life ?jacket|life ?ring|flare|survival|abandon ship/i, text: 'This is lifesaving equipment carried for passengers and crew, so it is checked and kept current.' },
  { match: /fire (extinguisher|pump|suppress)|extinguisher|crash pump/i, text: 'Fire equipment is required safety gear that protects the vessel and everyone aboard.' },
  { match: /bilge/i, text: 'Bilge pumps and their alarms remove and warn about water collecting in the bottom of the hull, which is a safety function.' },
  { match: /gate|railing|hand ?rail|stair|ladder|guard ?rail/i, text: 'Gates, rails and stairs keep crew and passengers from falling, so this counts as safety work.' },
  { match: /steering|rudder|helm|orbital/i, text: 'The steering gear controls where the boat goes, so work here is treated carefully because a steering failure is a safety problem.' },
  { match: /oil (and|&) filter|oil change|lube oil|engine oil/i, text: 'An oil and filter change is routine service. Fresh oil protects the engine\u2019s moving parts and helps it keep running reliably.' },
  { match: /fuel filter|racor|water separator/i, text: 'Fuel filters and Racors strain dirt and water out of the fuel before it reaches the engine, so changing them protects the engine from bad fuel.' },
  { match: /impeller/i, text: 'The impeller is the rubber pump wheel that pushes seawater through the engine\u2019s cooling system. It wears out and is replaced on a schedule so the engine does not overheat.' },
  { match: /zinc|anode/i, text: 'Zincs, also called anodes, are sacrificial metal pieces that corrode instead of the parts around them. Replacing them protects the underwater gear from saltwater corrosion.' },
  { match: /heat exchanger|after ?cooler|coolant|raw water|strainer|basket|sea ?cock|descal/i, text: 'This is part of the cooling system that carries engine heat away into the seawater. Keeping it clean and flowing is what keeps the engine at a safe temperature.' },
  { match: /transmission|gear ?box|gear oil|marine gear/i, text: 'The transmission, or gear box, passes engine power to the propeller shaft. Its oil is changed on schedule so it does not wear out early.' },
  { match: /batter(y|ies)|charger|converter|alternator|volt/i, text: 'Batteries and charging gear start the engines and run the boat\u2019s electrical systems, so weak parts are replaced to keep power dependable.' },
  { match: /generator|genset/i, text: 'The generator makes the boat\u2019s electrical power when the main engines are not running.' },
  { match: /shaft|dripless|stuffing box|packing|cutless/i, text: 'The shaft seal is where the propeller shaft passes through the hull. It is kept in good order so seawater stays out of the boat.' },
  { match: /hose|clamp|gasket|o-?ring|seal leak|leak/i, text: 'Hoses, clamps and seals hold fluids and seawater where they belong, so worn ones are replaced before they let go.' },
  { match: /haul ?out|bottom paint|dry ?dock|prop|propeller/i, text: 'This is underwater hull and running-gear work, normally done when the boat is out of the water.' },
  { match: /mooring|anchor|line|winch|chafe|dock/i, text: 'Mooring and ground tackle is what holds the boat safely to the dock or the bottom.' },
  { match: /inspect|survey|coi|annual exam|drill/i, text: 'This is an inspection or check, which records the condition of the equipment rather than changing it.' },
  { match: /plumbing|head|fresh ?water|water maker|ro system|holding tank/i, text: 'This is onboard plumbing that supplies fresh water or handles waste for passengers and crew.' },
];

const SAFETY = /safety|epirb|life ?raft|life ?jacket|life ?ring|flare|fire|extinguisher|crash pump|bilge alarm|man overboard|first aid|emergency|gate|railing|hand ?rail|stair|steering|rudder|watertight|alarm/i;
const INSPECTION = /inspect|inspection|survey|coi|annual exam|drill|test(ed|ing)?\b|check(ed|s)?\b|audit/i;
const FAILURE = /broken|busted|leak|fail|fault|seized|short(ed|ing)?\b|rebuild|rebuilt|troubleshoot|crack|worn|rotten|damage|overheat|stuck|jam|chafe|chafing|inoperative|not working/i;
const CORRECTIVE = /repair|replac|fix|trace/i;
const ROUTINE = /oil change|filter|service|zinc|anode|impeller|lubricat|grease|clean|flush|scheduled|routine|racor|maintenance interval|coolant change/i;
export const MAJOR = /rebuild|rebuilt|overhaul|haul ?out|dry ?dock|replace(d)? (the )?(engine|transmission|gear|generator|shaft|rudder|heat exchanger|pump|batter)|remove(d)? and (rebuil|replac)|major|new engine|repower/i;
const FOLLOW_UP = /needs manual review|need(s)? (to|a|new|manual|further|another)|follow.?up|revisit|re-?check|monitor|order(ed)? (new|a|replacement|parts)|recommend|pending|awaiting|unresolved|not working|still (not|leak|need)|temporar|for now|watch|tbd|\?\?/i;
const HOUR_CONCERN = /hours? (column )?(is )?blank|hours? not recorded|no hour reading|needs manual review|hour(s)? (look|appear|read)|wrong column|copied from/i;
const REVIEW_FLAG = /needs manual review/i;

export function categorize(text: string): { category: BriefingCategory; label: string } {
  if (SAFETY.test(text)) return { category: 'safety', label: 'Safety related' };
  if (FAILURE.test(text)) return { category: 'corrective', label: 'Corrective repair' };
  if (ROUTINE.test(text)) return { category: 'routine', label: 'Routine service' };
  if (CORRECTIVE.test(text)) return { category: 'corrective', label: 'Corrective repair' };
  if (INSPECTION.test(text)) return { category: 'inspection', label: 'Inspection' };
  return { category: 'general', label: 'Recorded work' };
}

export function explain(text: string): string {
  return EXPLANATIONS.find((entry) => entry.match.test(text))?.text ?? '';
}

export function completionDay(row: { history: string; due: string; created?: string }): string {
  const stated = row.history.match(/completed\s+(?:on\s+)?(\d{4}-\d{2}-\d{2})/i)?.[1];
  if (stated) return stated;
  const dates = row.history.match(/\d{4}-\d{2}-\d{2}/g);
  if (dates && dates.length > 0) return dates[dates.length - 1];
  if (row.due) return row.due.slice(0, 10);
  return (row.created ?? '').slice(0, 10);
}

export function recordedReason(row: { notes: string; history: string }): string {
  const source = `${row.notes}\n${row.history}`;
  const reason = source.match(/reason:\s*([^\n]+)/i)?.[1]?.trim();
  if (!reason) return '';
  const cleaned = reason.replace(/\s*\.\s*$/, '').trim();
  return cleaned && cleaned.toLowerCase() !== 'not recorded' ? cleaned : '';
}

function hourConcern(value: string): string {
  const raw = value.trim();
  if (!raw) return '';
  const reading = Number(raw.replace(/,/g, ''));
  if (!Number.isFinite(reading)) return 'The recorded hour reading is not a usable number, so it cannot be checked against the engine history.';
  if (reading <= 0) return 'The recorded hour reading is zero or negative, which is not a believable engine-hour figure.';
  if (reading < 100) return `The recorded hour reading of ${raw} is unusually low for a working engine and may be a typo or a partial entry.`;
  if (reading > 60000) return `The recorded hour reading of ${raw} is unusually high and may be a typo or the wrong column.`;
  return '';
}

export function followUpNotes(row: BriefingItem): string[] {
  const flags: string[] = [];
  const combined = `${row.notes} ${row.history} ${row.parts}`;
  if (REVIEW_FLAG.test(combined)) flags.push('The record is flagged for manual review by whoever imported or logged it.');
  else if (FOLLOW_UP.test(combined)) {
    const sentence = combined.replace(/\s+/g, ' ').split(/(?<=[.!?])\s+/).find((part) => FOLLOW_UP.test(part));
    flags.push(sentence ? `Recorded follow-up note: ${sentence.trim()}` : 'The record mentions further work still to do.');
  }
  if (HOUR_CONCERN.test(combined)) flags.push('Engine or generator hours on this record are missing or questioned in the notes.');
  if (!row.person || /not recorded/i.test(row.person)) flags.push('No crew member is recorded as having completed this work.');
  if (!row.notes.trim() && !row.parts.trim()) flags.push('No description, notes or parts were recorded, so the detail is thin.');
  const hours = hourConcern(row.hours);
  if (hours) flags.push(hours);
  return flags;
}
