// Turns a plain conversational maintenance request typed into Frogo into a
// structured draft the crew confirms before anything is written. Nothing here
// touches the cloud: parsing only, so the assistant can never create a record
// from a guess.
import { hawaiiToday, shiftDay } from '@/lib/maintenanceBriefingRules';
import { CATEGORIES, type RecurrenceType } from '@/lib/maintenanceCalendar';

export type CreationKind = 'event' | 'workorder' | 'linked';

export const BOAT_NAMES = ['Calypso', 'Malolo', 'Quicksilver'] as const;
export const SYSTEM_NAMES = ['General Maintenance', 'Main Engines', 'Generators', 'Cooling System', 'Fuel System', 'Transmissions', 'Impellers & Zincs', 'Batteries & Electrical', 'Plumbing', 'Rudders & Steering', 'EPIRB & Safety', 'Equipment Details'] as const;
export const PRIORITY_NAMES = ['Critical', 'High', 'Medium', 'Low'] as const;

export type MaintenanceDraft = {
  kind: CreationKind;
  boat: string;
  title: string;
  description: string;
  dateISO: string;
  startTime: string;
  endTime: string;
  allDay: boolean;
  category: string;
  system: string;
  priority: string;
  employee: string;
  recurrence: RecurrenceType;
  recurrenceInterval: number;
  recurrenceEnd: string;
  engineHoursAtSetup: number;
};

export type DraftField = 'kind' | 'boat' | 'title' | 'dateISO' | 'priority' | 'employee' | 'startTime' | 'category' | 'system' | 'recurrence' | 'description';

export type FollowUp = {
  field: DraftField;
  question: string;
  options: { label: string; value: string }[];
  freeText: boolean;
  placeholder: string;
};

const BOAT_PATTERNS: { boat: string; match: RegExp }[] = [
  { boat: 'Calypso', match: /\bcalypso'?s?\b/i },
  { boat: 'Malolo', match: /\bmalolo'?s?\b/i },
  { boat: 'Quicksilver', match: /\bquick\s?silver'?s?\b/i },
];

const WEEKDAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday'];
const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const NUMBER_WORDS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, twelve: 12 };

const CREATE_VERB = /\b(add|create|schedule|set\s?up|put|book|open|start|make|assign|reschedule|arrange)\b/i;
const MAINTENANCE_NOUN = /\b(work\s?order|calendar|maintenance|service|inspection|repair|replace|replacement|oil\s?change|filter|haul\s?out|haulout|survey|zinc|impeller|epirb|generator|engine|pump|coi|drill|appointment|job|task|overhaul|greas|clean|check)\b/i;
const QUESTION_START = /^(what|when|where|who|why|how|which|is|are|does|do|did|show|list|tell|can you tell|explain|give me a|status)/i;
const READ_ONLY = /\b(show me|list all|what'?s due|whats due|how many|status of|report on)\b/i;

/** True only for a request that asks to CREATE maintenance work, never for a question about it. */
export function isMaintenanceCreationRequest(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length < 6) return false;
  if (READ_ONLY.test(trimmed)) return false;
  if (QUESTION_START.test(trimmed) && !/\bwork\s?order\b/i.test(trimmed)) return false;
  if (!CREATE_VERB.test(trimmed)) return false;
  return MAINTENANCE_NOUN.test(trimmed);
}

function detectKind(text: string): CreationKind {
  const workOrder = /\bwork\s?order\b/i.test(text);
  const calendar = /\bcalendar\b|\bschedule[ds]?\b|\bon (tomorrow'?s?|today'?s?|monday'?s?|the) calendar\b/i.test(text);
  if (workOrder && calendar) return 'linked';
  if (workOrder) return 'workorder';
  return 'event';
}

function detectBoat(text: string): string {
  return BOAT_PATTERNS.find((entry) => entry.match.test(text))?.boat ?? '';
}

function twoDigit(value: number) {
  return String(value).padStart(2, '0');
}

function isoFrom(year: number, monthIndex: number, day: number): string {
  return `${year}-${twoDigit(monthIndex + 1)}-${twoDigit(day)}`;
}

function weekdayIndexOf(iso: string): number {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

/** Resolves every supported date phrase against Hawaii's calendar day, never the device clock. */
export function detectDate(text: string, todayISO = hawaiiToday()): string {
  const lower = text.toLowerCase();

  const iso = lower.match(/\b(20\d{2})-(\d{1,2})-(\d{1,2})\b/);
  if (iso) return isoFrom(Number(iso[1]), Number(iso[2]) - 1, Number(iso[3]));

  const slash = lower.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (slash) {
    const month = Number(slash[1]) - 1;
    const day = Number(slash[2]);
    const rawYear = slash[3] ? Number(slash[3]) : Number(todayISO.slice(0, 4));
    const year = rawYear < 100 ? 2000 + rawYear : rawYear;
    if (month >= 0 && month <= 11 && day >= 1 && day <= 31) return isoFrom(year, month, day);
  }

  const monthName = lower.match(new RegExp(`\\b(${MONTHS.join('|')})\\w*\\s+(\\d{1,2})(?:st|nd|rd|th)?(?:,?\\s*(20\\d{2}))?\\b`));
  if (monthName) {
    const month = MONTHS.indexOf(monthName[1]);
    const day = Number(monthName[2]);
    const year = monthName[3] ? Number(monthName[3]) : Number(todayISO.slice(0, 4));
    const candidate = isoFrom(year, month, day);
    if (!monthName[3] && candidate < todayISO) return isoFrom(year + 1, month, day);
    return candidate;
  }

  const dayFirst = lower.match(new RegExp(`\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+of\\s+(${MONTHS.join('|')})\\w*\\b`));
  if (dayFirst) {
    const month = MONTHS.indexOf(dayFirst[2]);
    const day = Number(dayFirst[1]);
    const year = Number(todayISO.slice(0, 4));
    const candidate = isoFrom(year, month, day);
    return candidate < todayISO ? isoFrom(year + 1, month, day) : candidate;
  }

  if (/\bday after tomorrow\b/.test(lower)) return shiftDay(todayISO, 2);
  if (/\btomorrow\b/.test(lower)) return shiftDay(todayISO, 1);
  if (/\btoday\b|\bthis morning\b|\bthis afternoon\b|\btonight\b/.test(lower)) return todayISO;

  const inDays = lower.match(/\bin\s+(\d+|one|two|three|four|five|six|seven|eight|nine|ten|twelve)\s+(day|days|week|weeks|month|months)\b/);
  if (inDays) {
    const count = Number(inDays[1]) || NUMBER_WORDS[inDays[1]] || 0;
    if (count > 0) {
      if (inDays[2].startsWith('day')) return shiftDay(todayISO, count);
      if (inDays[2].startsWith('week')) return shiftDay(todayISO, count * 7);
      const base = new Date(`${todayISO}T12:00:00Z`);
      base.setUTCMonth(base.getUTCMonth() + count);
      return base.toISOString().slice(0, 10);
    }
  }

  const weekday = lower.match(new RegExp(`\\b(next|this|coming|on)?\\s*(${WEEKDAYS.join('|')})\\b`));
  if (weekday) {
    const target = WEEKDAYS.indexOf(weekday[2]);
    const current = weekdayIndexOf(todayISO);
    const ahead = (target - current + 7) % 7 || 7;
    return shiftDay(todayISO, ahead);
  }

  if (/\bnext week\b/.test(lower)) return shiftDay(todayISO, 7);
  if (/\bnext month\b/.test(lower)) {
    const base = new Date(`${todayISO}T12:00:00Z`);
    base.setUTCMonth(base.getUTCMonth() + 1);
    return base.toISOString().slice(0, 10);
  }
  return '';
}

/** "at 9am", "2:30 pm", "at 14:00" - returns 24-hour HH:MM, or '' for an all-day item. */
export function detectTime(text: string): string {
  const match = text.match(/\b(?:at\s+)?(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/i) ?? text.match(/\bat\s+(\d{1,2}):(\d{2})\b/);
  if (!match) return '';
  let hour = Number(match[1]);
  const minute = match[2] ? Number(match[2]) : 0;
  const suffix = (match[3] ?? '').toLowerCase();
  if (suffix === 'pm' && hour < 12) hour += 12;
  if (suffix === 'am' && hour === 12) hour = 0;
  if (hour > 23 || minute > 59) return '';
  return `${twoDigit(hour)}:${twoDigit(minute)}`;
}

export function detectPriority(text: string): string {
  if (/\bcritical\b|\bemergency\b|\burgent\b/i.test(text)) return 'Critical';
  if (/\bhigh[-\s]?priority\b|\bpriority high\b|\basap\b/i.test(text)) return 'High';
  if (/\blow[-\s]?priority\b|\bno rush\b/i.test(text)) return 'Low';
  if (/\bmedium[-\s]?priority\b|\bnormal priority\b/i.test(text)) return 'Medium';
  return '';
}

export function detectEmployee(text: string): string {
  const match = text.match(/\b(?:assign(?:ed)?\s+(?:it\s+|this\s+)?to|give (?:it|this) to)\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\b/)
    ?? text.match(/\bassign\b[\s\S]{0,60}?\bto\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\b/)
    ?? text.match(/\bfor\s+([A-Z][a-zA-Z]+(?:\s+[A-Z][a-zA-Z]+)?)\s*$/);
  if (!match) return '';
  const name = match[1].trim();
  if (BOAT_PATTERNS.some((entry) => entry.match.test(name))) return '';
  if (MONTHS.includes(name.toLowerCase())) return '';
  if (WEEKDAYS.includes(name.toLowerCase())) return '';
  return name;
}

export function detectRecurrence(text: string): { recurrence: RecurrenceType; interval: number } {
  const lower = text.toLowerCase();
  const hours = lower.match(/\bevery\s+(\d+)\s*(?:engine\s*)?hours?\b/);
  if (hours) return { recurrence: 'enginehours', interval: Number(hours[1]) || 250 };
  const count = lower.match(/\bevery\s+(\d+|one|two|three|four|six|twelve)\s+(day|days|week|weeks|month|months|year|years)\b/);
  if (count) {
    const value = Number(count[1]) || NUMBER_WORDS[count[1]] || 1;
    const unit = count[2];
    if (unit.startsWith('day')) return { recurrence: 'daily', interval: value };
    if (unit.startsWith('week')) return { recurrence: 'weekly', interval: value };
    if (unit.startsWith('year')) return { recurrence: 'annually', interval: value };
    if (value === 3) return { recurrence: 'quarterly', interval: 1 };
    return { recurrence: 'monthly', interval: value };
  }
  if (/\bdaily\b|\bevery day\b/.test(lower)) return { recurrence: 'daily', interval: 1 };
  if (/\bweekly\b|\bevery week\b/.test(lower)) return { recurrence: 'weekly', interval: 1 };
  if (/\bmonthly\b|\bevery month\b/.test(lower)) return { recurrence: 'monthly', interval: 1 };
  if (/\bquarterly\b|\bevery quarter\b/.test(lower)) return { recurrence: 'quarterly', interval: 1 };
  if (/\bannually\b|\byearly\b|\bevery year\b/.test(lower)) return { recurrence: 'annually', interval: 1 };
  return { recurrence: 'none', interval: 1 };
}

export function detectCategory(text: string): string {
  const lower = text.toLowerCase();
  if (/inspect|survey|coi|certificate of inspection|drill/.test(lower)) return 'Vessel Inspections';
  if (/haul\s?out|haulout|dry\s?dock|bottom paint/.test(lower)) return 'Haul-outs';
  if (/install|installation|mount|new unit/.test(lower)) return 'Parts Installation';
  if (/contractor|technician visit|vendor|diver|welder/.test(lower)) return 'Contractor Appointments';
  if (/repair|fix|leak|broken|fail|replace|rebuild/.test(lower)) return 'Repairs';
  if (/oil\s?change|filter|zinc|impeller|grease|service interval|preventive|pm\b/.test(lower)) return 'Preventive Maintenance';
  if (/radio|electronics|equipment service|calibrat/.test(lower)) return 'Equipment Service';
  return CATEGORIES[0];
}

const SYSTEM_KEYWORDS: Record<string, RegExp> = {
  'Main Engines': /main engine|engine oil|port engine|starboard engine|\bengine\b/i,
  Generators: /generator|genset/i,
  'Cooling System': /cooling|coolant|heat exchanger|raw[-\s]?water|strainer/i,
  'Fuel System': /fuel|racor|lift pump/i,
  Transmissions: /transmission|gearbox|gear oil/i,
  'Impellers & Zincs': /impeller|zinc|anode/i,
  'Batteries & Electrical': /batter|electrical|inverter|charger|wiring|alternator/i,
  Plumbing: /bilge|plumb|head\b|fresh water|water maker|ro system|pump/i,
  'Rudders & Steering': /rudder|steering|hydraulic/i,
  'EPIRB & Safety': /epirb|life ?raft|life ?jacket|flare|fire extinguisher|safety|first aid/i,
};

export function detectSystem(text: string): string {
  for (const [system, pattern] of Object.entries(SYSTEM_KEYWORDS)) {
    if (pattern.test(text)) return system;
  }
  return 'General Maintenance';
}

const STRIP_PATTERNS: RegExp[] = [
  /^(please\s+)?(can you\s+|could you\s+|i need you to\s+|i need\s+|frogo,?\s+)/i,
  /\b(add|create|schedule|set\s?up|put|book|open|start|make|arrange|reschedule)\b/gi,
  /\ba\s+new\b|\bnew\b|\ban?\b/gi,
  /\bwork\s?order\b|\bcalendar (event|entry)?\b|\bon the calendar\b|\bto the calendar\b|\bcalendar\b/gi,
  /\bfor\s+(calypso|malolo|quick\s?silver)'?s?\b/gi,
  /\b(calypso|malolo|quick\s?silver)'?s?\b/gi,
  /\b(critical|urgent|emergency|high[-\s]?priority|low[-\s]?priority|medium[-\s]?priority)\b/gi,
  /\bassign(ed)?\s+(it\s+|this\s+)?to\s+[A-Z][a-zA-Z]+(\s+[A-Z][a-zA-Z]+)?\b/g,
  /\bto\s+[A-Z][a-zA-Z]+\s*$/,
  /\bevery\s+\d+\s*(engine\s*)?hours?\b/gi,
  /\bevery\s+(\d+|one|two|three|four|six|twelve)\s+(day|days|week|weeks|month|months|year|years)\b/gi,
  /\b(daily|weekly|monthly|quarterly|annually|yearly)\b/gi,
  /\b(next|this|coming)\s+(week|month|monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
  /\bon\s+(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
  /\b(monday|tuesday|wednesday|thursday|friday|saturday|sunday)\b/gi,
  /\b(day after tomorrow|tomorrow|today|tonight)\b/gi,
  /\bin\s+\d+\s+(day|days|week|weeks|month|months)\b/gi,
  /\b(january|february|march|april|may|june|july|august|september|october|november|december)\w*\s+\d{1,2}(st|nd|rd|th)?(,?\s*20\d{2})?\b/gi,
  /\b20\d{2}-\d{1,2}-\d{1,2}\b/g,
  /\b\d{1,2}\/\d{1,2}(\/\d{2,4})?\b/g,
  /\b(?:at\s+)?\d{1,2}(:\d{2})?\s*(am|pm)\b/gi,
  /\b(?:assign(?:ed)?\s+(?:it\s+|this\s+)?to|give (?:it|this) to)\s+[A-Z][a-zA-Z]+(\s+[A-Z][a-zA-Z]+)?\b/g,
  /\band put it on\b|\band add it to\b|\band schedule it\b/gi,
  /\bfor\b\s*$/i,
  /\bon\b\s*$/i,
];

/** Pulls the maintenance item out of the sentence by removing the parts already captured as fields. */
export function detectTitle(text: string): string {
  let working = ` ${text.trim()} `;
  for (const pattern of STRIP_PATTERNS) working = working.replace(pattern, ' ');
  const cleaned = working
    .replace(/[.,;!?]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\s*(the|and|for|on|of|to|it|this)\s+/i, '')
    .replace(/\s+(the|and|for|on|of|to|it|this)\s*$/i, '')
    .trim();
  if (cleaned.length < 3) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1);
}

export function parseMaintenanceRequest(text: string, todayISO = hawaiiToday()): MaintenanceDraft {
  const kind = detectKind(text);
  const startTime = detectTime(text);
  const recurrence = detectRecurrence(text);
  return {
    kind,
    boat: detectBoat(text),
    title: detectTitle(text),
    description: text.trim(),
    dateISO: detectDate(text, todayISO),
    startTime,
    endTime: '',
    allDay: startTime === '',
    category: detectCategory(text),
    system: detectSystem(text),
    priority: detectPriority(text),
    employee: detectEmployee(text),
    recurrence: recurrence.recurrence,
    recurrenceInterval: recurrence.interval,
    recurrenceEnd: '',
    engineHoursAtSetup: 0,
  };
}

const KIND_QUESTION: FollowUp = {
  field: 'kind',
  question: 'Should this be a calendar event, a work order, or both linked together?',
  options: [
    { label: 'Calendar event only', value: 'event' },
    { label: 'Work order only', value: 'workorder' },
    { label: 'Both, linked', value: 'linked' },
  ],
  freeText: false,
  placeholder: '',
};

/** The one field still missing, so Frogo asks a single short question at a time and never assumes. */
export function nextFollowUp(draft: MaintenanceDraft): FollowUp | null {
  if (!draft.boat) {
    return {
      field: 'boat',
      question: 'Which boat is this for?',
      options: BOAT_NAMES.map((boat) => ({ label: boat, value: boat })),
      freeText: false,
      placeholder: '',
    };
  }
  if (!draft.title) {
    return {
      field: 'title',
      question: 'What is the maintenance item? Name the work in a few words.',
      options: [],
      freeText: true,
      placeholder: 'e.g. Port engine oil change',
    };
  }
  if (!draft.dateISO) {
    return {
      field: 'dateISO',
      question: draft.kind === 'workorder' ? 'What due date should the work order carry? Hawaii time.' : 'What date should this go on? Hawaii time.',
      options: [],
      freeText: true,
      placeholder: 'e.g. next Monday, September 20, 2026-09-20',
    };
  }
  if (!draft.priority) {
    return {
      field: 'priority',
      question: 'What priority should this carry?',
      options: PRIORITY_NAMES.map((value) => ({ label: value, value })),
      freeText: false,
      placeholder: '',
    };
  }
  return null;
}

export const kindQuestion = KIND_QUESTION;

export function applyFollowUp(draft: MaintenanceDraft, field: DraftField, value: string, todayISO = hawaiiToday()): MaintenanceDraft {
  const trimmed = value.trim();
  if (!trimmed) return draft;
  switch (field) {
    case 'kind':
      return { ...draft, kind: trimmed as CreationKind };
    case 'boat':
      return { ...draft, boat: detectBoat(trimmed) || trimmed };
    case 'title':
      return { ...draft, title: trimmed.charAt(0).toUpperCase() + trimmed.slice(1) };
    case 'dateISO': {
      const parsed = /^20\d{2}-\d{2}-\d{2}$/.test(trimmed) ? trimmed : detectDate(trimmed, todayISO);
      return parsed ? { ...draft, dateISO: parsed } : draft;
    }
    case 'priority': {
      const match = PRIORITY_NAMES.find((name) => name.toLowerCase() === trimmed.toLowerCase()) ?? detectPriority(trimmed);
      return match ? { ...draft, priority: match } : draft;
    }
    case 'employee':
      return { ...draft, employee: trimmed };
    case 'startTime': {
      const time = /^\d{2}:\d{2}$/.test(trimmed) ? trimmed : detectTime(trimmed);
      return time ? { ...draft, startTime: time, allDay: false } : draft;
    }
    case 'category':
      return { ...draft, category: trimmed };
    case 'system':
      return { ...draft, system: trimmed };
    case 'description':
      return { ...draft, description: trimmed };
    default:
      return draft;
  }
}

export function kindLabel(kind: CreationKind): string {
  if (kind === 'event') return 'Calendar event only';
  if (kind === 'workorder') return 'Work order only';
  return 'Linked calendar event and work order';
}

export function recurrenceSummary(draft: MaintenanceDraft): string {
  if (draft.recurrence === 'none') return 'Does not repeat';
  if (draft.recurrence === 'enginehours') return `Every ${draft.recurrenceInterval} engine hours`;
  const unit = draft.recurrence === 'daily' ? 'day' : draft.recurrence === 'weekly' ? 'week' : draft.recurrence === 'monthly' ? 'month' : draft.recurrence === 'quarterly' ? 'quarter' : 'year';
  return draft.recurrenceInterval > 1 ? `Every ${draft.recurrenceInterval} ${unit}s` : `Every ${unit}`;
}

export function timeSummary(draft: MaintenanceDraft): string {
  if (draft.allDay || !draft.startTime) return 'All day';
  const [hourText, minute] = draft.startTime.split(':');
  const hour = Number(hourText);
  const suffix = hour >= 12 ? 'PM' : 'AM';
  const display = hour % 12 === 0 ? 12 : hour % 12;
  return `${display}:${minute} ${suffix} Hawaii time`;
}

export function hawaiiLongDate(iso: string): string {
  if (!iso) return 'Not set';
  return new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' }).format(new Date(`${iso}T12:00:00Z`));
}

/** The confirmed information recorded alongside the created records, so the request is auditable. */
export function auditLine(draft: MaintenanceDraft, requestedBy: string, originalRequest: string, stamp: string): string {
  return [
    `Created from a Frogo assistant request by ${requestedBy} on ${stamp} Hawaii time.`,
    `Requested: "${originalRequest.trim()}"`,
    `Confirmed: ${kindLabel(draft.kind)} | ${draft.boat} | ${draft.title} | ${hawaiiLongDate(draft.dateISO)} | ${timeSummary(draft)} | ${draft.category} | ${draft.priority} priority | ${draft.employee || 'Unassigned'} | ${recurrenceSummary(draft)}`,
  ].join('\n');
}
