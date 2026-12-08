/**
 * Captain's Log completion validation — defines required fields per vessel,
 * computes completion percentage, and validates before marking Complete.
 */

import type { BoatId } from '@/components/CaptainDailyLog';

// ── Field metadata ──

export interface RequiredField {
  key: string;
  label: string;
  /** Section grouping for the error summary */
  section: string;
  /** For CheckVal fields, any non-empty value counts as filled */
  type: 'check' | 'text';
  /** Malolo-only fields */
  maloloOnly?: boolean;
}

// ── Required field definitions ──

const ALL_REQUIRED_FIELDS: RequiredField[] = [
  // Crew
  { key: 'captain', label: 'Captain', section: 'Crew', type: 'text' },
  { key: 'pax', label: 'PAX (Passengers)', section: 'Crew', type: 'text' },
  // Trips
  { key: 't1depart', label: 'Trip 1 Depart Harbor', section: 'Trips', type: 'text' },
  { key: 't1return', label: 'Trip 1 Return Harbor', section: 'Trips', type: 'text' },
  // Port Engine
  { key: 'oilLevel', label: 'Port Engine Oil Level', section: 'Engine Room', type: 'check' },
  { key: 'coolant', label: 'Port Engine Coolant', section: 'Engine Room', type: 'check' },
  { key: 'temp', label: 'Port Engine Temperature', section: 'Engine Room', type: 'text' },
  { key: 'rudder', label: 'Port Engine Rudder', section: 'Engine Room', type: 'check' },
  { key: 'rpm', label: 'Port Engine RPM', section: 'Engine Room', type: 'text' },
  { key: 'vdc', label: 'Port Engine VDC', section: 'Engine Room', type: 'text' },
  { key: 'dripless', label: 'Port Engine Dripless LipSeal', section: 'Engine Room', type: 'check' },
  // STBD Engine
  { key: 'stbdOilLevel', label: 'STBD Engine Oil Level', section: 'Engine Room', type: 'check' },
  { key: 'stbdCoolant', label: 'STBD Engine Coolant', section: 'Engine Room', type: 'check' },
  { key: 'stbdTemp', label: 'STBD Engine Temperature', section: 'Engine Room', type: 'text' },
  { key: 'stbdRudder', label: 'STBD Engine Rudder', section: 'Engine Room', type: 'check' },
  { key: 'stbdRpm', label: 'STBD Engine RPM', section: 'Engine Room', type: 'text' },
  { key: 'stbdVdc', label: 'STBD Engine VDC', section: 'Engine Room', type: 'text' },
  { key: 'stbdDripless', label: 'STBD Engine Dripless LipSeal', section: 'Engine Room', type: 'check' },
  // Generator
  { key: 'genOil', label: 'Generator 1 Oil Level', section: 'Engine Room', type: 'check' },
  { key: 'genPSI', label: 'Generator 1 PSI', section: 'Engine Room', type: 'text' },
  { key: 'genCoolant', label: 'Generator 1 Coolant', section: 'Engine Room', type: 'check' },
  // Safety equipment
  { key: 'bilgePumps', label: 'Bilge Pumps', section: 'Safety Equipment', type: 'check' },
  { key: 'seaFire', label: 'Sea Fire', section: 'Safety Equipment', type: 'check' },
  { key: 'radar', label: 'Radar', section: 'Safety Equipment', type: 'check' },
  { key: 'gps', label: 'GPS', section: 'Safety Equipment', type: 'check' },
  { key: 'navLights', label: 'Nav Lights', section: 'Safety Equipment', type: 'check' },
  { key: 'ais', label: 'AIS', section: 'Safety Equipment', type: 'check' },
  // Safety briefings
  { key: 'crewBriefing', label: 'Crew Safety Briefing', section: 'Safety Briefings', type: 'check' },
  { key: 'paxBriefing', label: 'PAX Safety Briefing', section: 'Safety Briefings', type: 'check' },
  // Service
  { key: 'trash', label: 'Trash', section: 'Service', type: 'check' },
  { key: 'cbm', label: 'CBM', section: 'Service', type: 'check' },
  // EPIRB
  { key: 'epirbTest', label: 'EPIRB Test', section: 'Safety Equipment', type: 'check' },
  { key: 'epirbDate', label: 'EPIRB Date', section: 'Safety Equipment', type: 'text' },
  // Signature
  { key: 'initials', label: "Captain's Initials", section: 'Signature', type: 'text' },
  // Weather
  { key: 'weather', label: 'Weather', section: 'Conditions', type: 'text' },
  { key: 'seaState', label: 'Sea State', section: 'Conditions', type: 'text' },
  { key: 'wind', label: 'Wind', section: 'Conditions', type: 'text' },
  // Malolo-specific
  { key: 'pmCaptain', label: 'PM Snorkel Captain', section: 'Crew', type: 'text', maloloOnly: true },
  { key: 'ssCaptain', label: 'Sunset Cruise Captain', section: 'Crew', type: 'text', maloloOnly: true },
  { key: 'pmDest', label: 'PM Snorkel Destination', section: 'Trips', type: 'text', maloloOnly: true },
  { key: 'pmTimeIn', label: 'PM Snorkel Time In', section: 'Trips', type: 'text', maloloOnly: true },
  { key: 'pmTimeOut', label: 'PM Snorkel Time Out', section: 'Trips', type: 'text', maloloOnly: true },
  { key: 'ssDest', label: 'Sunset Cruise Destination', section: 'Trips', type: 'text', maloloOnly: true },
  { key: 'ssTimeIn', label: 'Sunset Cruise Time In', section: 'Trips', type: 'text', maloloOnly: true },
  { key: 'ssTimeOut', label: 'Sunset Cruise Time Out', section: 'Trips', type: 'text', maloloOnly: true },
];

// ── Get required fields for a given boat ──

export function getRequiredFields(boatId: BoatId): RequiredField[] {
  if (boatId === 'malolo') return ALL_REQUIRED_FIELDS;
  return ALL_REQUIRED_FIELDS.filter((f) => !f.maloOnly);
}

// ── Check if a single field value is filled ──

export function isFieldFilled(value: unknown, type: 'check' | 'text'): boolean {
  if (value === undefined || value === null) return false;
  const s = String(value).trim();
  if (type === 'check') {
    return s === 'pass' || s === 'fail';
  }
  return s.length > 0;
}

// ── Get value from log by key ──

function getLogValue(log: Record<string, unknown>, key: string): unknown {
  return log[key];
}

// ── Special case: crewBriefing OR paxBriefing needs at least one ──

function hasSafetyBriefing(log: Record<string, unknown>): boolean {
  const crew = String(getLogValue(log, 'crewBriefing') ?? '').trim();
  const pax = String(getLogValue(log, 'paxBriefing') ?? '').trim();
  return crew === 'pass' || crew === 'fail' || pax === 'pass' || pax === 'fail';
}

// ── Get missing required fields ──

export interface MissingField extends RequiredField {
  elementId: string;
}

export function getMissingRequiredFields(
  log: Record<string, unknown>,
  boatId: BoatId,
): MissingField[] {
  const required = getRequiredFields(boatId);
  const missing: MissingField[] = [];

  for (const field of required) {
    // Safety briefing is a special OR case - if either is filled, both are satisfied
    if (field.key === 'crewBriefing' || field.key === 'paxBriefing') {
      if (!hasSafetyBriefing(log)) {
        // Only report it once under crewBriefing
        if (field.key === 'crewBriefing') {
          missing.push({
            ...field,
            label: 'Crew OR PAX Safety Briefing',
            elementId: `field-${field.key}`,
          });
        }
      }
      continue;
    }

    const value = getLogValue(log, field.key);
    if (!isFieldFilled(value, field.type)) {
      missing.push({ ...field, elementId: `field-${field.key}` });
    }
  }

  return missing;
}

// ── Completion percentage ──

export function getCompletionPercentage(
  log: Record<string, unknown>,
  boatId: BoatId,
): number {
  const required = getRequiredFields(boatId);
  let total = 0;
  let filled = 0;

  let safetyBriefingSeen = false;
  for (const field of required) {
    total++;
    if (field.key === 'crewBriefing' || field.key === 'paxBriefing') {
      if (safetyBriefingSeen) {
        total--; // Don't double-count the OR pair
        continue;
      }
      safetyBriefingSeen = true;
      if (hasSafetyBriefing(log)) filled++;
      continue;
    }
    const value = getLogValue(log, field.key);
    if (isFieldFilled(value, field.type)) filled++;
  }

  if (total === 0) return 100;
  return Math.round((filled / total) * 100);
}

// ── Full validation result ──

export interface ValidationResult {
  valid: boolean;
  percentage: number;
  missingFields: MissingField[];
  /** Section grouping for error display */
  sections: Record<string, MissingField[]>;
}

export function validateLogCompletion(
  log: Record<string, unknown>,
  boatId: BoatId,
): ValidationResult {
  const percentage = getCompletionPercentage(log, boatId);
  const missingFields = getMissingRequiredFields(log, boatId);

  const sections: Record<string, MissingField[]> = {};
  for (const field of missingFields) {
    if (!sections[field.section]) sections[field.section] = [];
    sections[field.section].push(field);
  }

  return {
    valid: missingFields.length === 0,
    percentage,
    missingFields,
    sections,
  };
}

// ── Timed reminder logic ──

export const REMINDER_TIMES_HST = [
  { hour: 15, label: '3:00 PM' },
  { hour: 17, label: '5:00 PM' },
  { hour: 19, label: '7:00 PM' },
] as const;

export const BLOCKING_TIME_HST = { hour: 20, label: '8:00 PM' };

/**
 * Check if we're currently in HST and what reminder state we're in.
 * Returns the current reminder tier or null if before the first reminder.
 */
export function getReminderState(): {
  stage: 'none' | 'first' | 'second' | 'final' | 'blocking';
  label: string;
} | null {
  const now = new Date();
  // HST is UTC-10
  const hstHour = new Date(
    now.toLocaleString('en-US', { timeZone: 'Pacific/Honolulu' }),
  ).getHours();

  if (hstHour >= BLOCKING_TIME_HST.hour) {
    return { stage: 'blocking', label: BLOCKING_TIME_HST.label };
  }
  if (hstHour >= REMINDER_TIMES_HST[2].hour) {
    return { stage: 'final', label: REMINDER_TIMES_HST[2].label };
  }
  if (hstHour >= REMINDER_TIMES_HST[1].hour) {
    return { stage: 'second', label: REMINDER_TIMES_HST[1].label };
  }
  if (hstHour >= REMINDER_TIMES_HST[0].hour) {
    return { stage: 'first', label: REMINDER_TIMES_HST[0].label };
  }
  return null;
}

/**
 * Generate unique element ID for a field, used for scroll-to targeting.
 */
export function fieldElementId(key: string): string {
  return `field-${key}`;
}
