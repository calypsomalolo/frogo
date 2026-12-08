// Recording work that was not scheduled and was not reported.
//
// This is the one writer for "other completed work". It writes the SAME Fleet
// Maintenance row shape the app already uses for completed work (status, history,
// last-service, hours, parts, notes, photos), so history, counts and the service
// forecast read it exactly as they read any other completion.
//
// What it deliberately does NOT do:
//   - it never writes the interval (@interval). A free-text description is not a
//     schedule, so completing work can never silently reset a recurring reminder.
//     A match with an existing recurring service is only ever a suggestion the crew
//     member confirms, and confirmation does not rewrite the interval either.
//   - it stores engine hours as the reading at this service (@lshrs), never as the
//     boat's current meter (@hours), so the forecast's baseline stays truthful.
//   - it refuses a second identical record for the same boat, equipment, work, date
//     and crew member.
import { getNodes, type GenesisNode } from '@/lib/genesis-data';
import { createMaintenancePhotoRecord as createNode, resolveMaintenancePhotoRecord } from '@/lib/maintenancePhotoRecord';
import { maintenanceWrite, notifyMaintenanceDataChanged } from '@/lib/maintenanceRecord';
import { invalidateCachedNodes } from '@/lib/rowCache';
import { readField } from '@/lib/maintenanceSelects';
import { serviceHistoryLine } from '@/lib/serviceHistory';
import { linkPhotosToWorkOrder } from '@/lib/workOrderPhotos';
import { hawaiiToday, loadVesselMeterReadings, type MeterReadings } from '@/lib/serviceForecast';
import type { MeterKey } from '@/lib/maintenance/scheduledMaintenance';
import { FLEET_PROJECT_ID, hawaiiStamp } from '@/lib/maintenance/completeScheduled';
import type { EquipmentRecord } from '@/lib/equipmentLibrary';

/** Stable id used by the screen, so a re-render never re-picks a work type. */
export const WORK_TYPE_IDS = [
  'oil-change',
  'filter-replacement',
  'fluid-check',
  'cleaning',
  'inspection',
  'lubrication',
  'repair',
  'parts-replacement',
  'other',
] as const;
export type WorkTypeId = (typeof WORK_TYPE_IDS)[number];

/** The plain words a crew member picks. Each one is a label, never a schedule. */
export const WORK_TYPES: { id: WorkTypeId; label: string; short: string }[] = [
  { id: 'oil-change', label: 'Oil Change', short: 'Changed the oil' },
  { id: 'filter-replacement', label: 'Filter Replacement', short: 'Changed filters' },
  { id: 'fluid-check', label: 'Fluid Check', short: 'Checked fluids' },
  { id: 'cleaning', label: 'Cleaning', short: 'Cleaned' },
  { id: 'inspection', label: 'Inspection', short: 'Inspected' },
  { id: 'lubrication', label: 'Lubrication', short: 'Lubricated' },
  { id: 'repair', label: 'Repair', short: 'Repaired' },
  { id: 'parts-replacement', label: 'Parts Replacement', short: 'Replaced a part' },
  { id: 'other', label: 'Other', short: 'Other work' },
];

export const workTypeLabel = (id: WorkTypeId | ''): string =>
  WORK_TYPES.find((type) => type.id === id)?.label ?? '';

/** The meter whose hours belong to one piece of equipment, when the boat has one. */
export function meterForEquipment(record: EquipmentRecord | null): MeterKey | null {
  if (!record) return null;
  const words = `${record.name} ${record.category} ${record.side}`.toLowerCase();
  if (words.includes('generator')) return /2|second/.test(words) ? 'generator2' : 'generator1';
  if (words.includes('engine') || words.includes('motor')) {
    if (words.includes('starboard')) return 'starboard';
    if (words.includes('port') || words.includes('left')) return 'port';
  }
  return null;
}

export type LatestHours = {
  value: number | null;
  date: string;
  meterLabel: string;
  source: string;
};

/**
 * The newest meter reading for this equipment, read with the app's existing
 * Captain's Log reader. When the equipment has no meter of its own, the boat's main
 * engines are used and the label says so. Nothing is invented: no readings means null.
 */
export function latestHoursFor(readings: MeterReadings, record: EquipmentRecord | null): LatestHours {
  const direct = meterForEquipment(record);
  const order: MeterKey[] = direct ? [direct] : ['port', 'starboard'];
  for (const meter of order) {
    const list = readings[meter];
    const newest = list[list.length - 1];
    if (newest) {
      return {
        value: newest.hours,
        date: newest.date,
        meterLabel: direct ? 'hours on this equipment' : 'hours on the main engines',
        source: newest.sourceUrl,
      };
    }
  }
  return { value: null, date: '', meterLabel: '', source: '' };
}

/** A Captain's Log reading the completion form offers, so the crew never types blind. */
export async function loadLatestHours(vessel: string, record: EquipmentRecord | null): Promise<LatestHours> {
  try {
    return latestHoursFor(await loadVesselMeterReadings(vessel), record);
  } catch {
    return { value: null, date: '', meterLabel: '', source: '' };
  }
}

export type OtherWorkDraft = {
  submissionKey?: string;
  vessel: string;
  equipmentName: string;
  equipmentId: string;
  /** The work-order system the record is grouped under. */
  system: string;
  side: string;
  workType: WorkTypeId;
  workPerformed: string;
  hours: string;
  parts: string;
  notes: string;
  photos: string[];
  person: string;
  /** ISO date (YYYY-MM-DD). */
  date: string;
};

export type OtherWorkResult = {
  /** The new Fleet Maintenance row. Empty only when a duplicate was recognised. */
  rowId: string;
  duplicate: boolean;
  stamp: string;
  /** Supporting writes that did not save, in the crew's words. */
  warnings: string[];
};

/** A comparable form of the work words, so case and spacing never hide a duplicate. */
const fingerprint = (value: string) => value.trim().toLowerCase().replace(/\s+/g, ' ');

const text = (node: GenesisNode, key: string) => readField(node, key);

/**
 * The existing completed-work record for exactly this answer, if one is already there.
 *
 * It is the one duplicate rule for this writer, shared by the save and by the screen's
 * check before a save, so a second press or a double tap cannot add the same work twice.
 */
export function findExistingRecord(
  nodes: GenesisNode[],
  draft: Pick<OtherWorkDraft, 'vessel' | 'equipmentName' | 'workType' | 'workPerformed' | 'person'>,
  date: string,
): string {
  const vessel = draft.vessel.trim().toLowerCase();
  const equipment = fingerprint(draft.equipmentName || workTypeLabel(draft.workType) || 'Vessel');
  const workWords = fingerprint(draft.workPerformed);
  const person = draft.person.trim().toLowerCase();
  const found = nodes.find((node) => {
    const sameBoat = text(node, '@boat1').trim().toLowerCase() === vessel;
    const sameDate = (text(node, '@lsdte').slice(0, 10) || text(node, '@due01').slice(0, 10)) === date;
    const sameEquipment = fingerprint(text(node, '@item')) === equipment;
    const sameWork = fingerprint(text(node, '@lswrk')) === workWords;
    const samePerson = !person || text(node, '@assigned').trim().toLowerCase() === person;
    return sameBoat && sameDate && sameEquipment && sameWork && samePerson;
  });
  return found?.id ?? '';
}

/**
 * Saves one completed-work record.
 *
 * Until the window reloads on a small device, `createNode` does not hand back the new
 * id, so the row is also written with a unique stamp that identifies it afterwards.
 */
export async function recordOtherWork(draft: OtherWorkDraft): Promise<OtherWorkResult> {
  const warnings: string[] = [];
  const vessel = draft.vessel.trim();
  const work = draft.workPerformed.trim();
  const person = draft.person.trim();
  const date = draft.date || hawaiiToday();
  const { stamp } = hawaiiStamp();

  const nodes = await getNodes(FLEET_PROJECT_ID);
  // The duplicate guard catches one press saved twice, nothing more: the same boat, the
  // same equipment, the same work words, the same date and the same person. Only the
  // record's own work field is compared, never its free-form history, so a similar note
  // on another job can never suppress genuinely new work.
  const duplicateId = findExistingRecord(nodes, draft, date);
  if (duplicateId) {
    return { rowId: duplicateId, duplicate: true, stamp, warnings };
  }

  const history = serviceHistoryLine({
    date,
    workPerformed: work,
    person,
    hours: draft.hours.trim(),
    notes: [draft.notes.trim(), draft.parts.trim() ? `Parts: ${draft.parts.trim()}` : ''].filter(Boolean).join(' '),
  });

  const unique = draft.submissionKey || crypto.randomUUID();
  const title = `${vessel} - ${work}`.slice(0, 160);
  // engine hours here are the reading AT this service, never the boat's current meter
  const write: Record<string, string> = {
    '/text': title,
    '/attributes/@boat1': vessel,
    '/attributes/@equip': draft.system || 'General Maintenance',
    '/attributes/@item': (draft.equipmentName || workTypeLabel(draft.workType) || 'Vessel').slice(0, 160),
    '/attributes/@status': 'complete',
    '/attributes/@prior': 'medium',
    '/attributes/@assigned': person,
    '/attributes/@due01': date,
    '/attributes/@history': history,
    '/attributes/@lsdte': date,
    '/attributes/@lswrk': work.slice(0, 400),
    '/attributes/@pcomp': '100',
    '/attributes/@approved': 'approved',
    '/attributes/@created': new Date().toISOString(),
    '/attributes/@phkey': unique,
  };
  if (draft.equipmentId) write['/attributes/@eqid1'] = draft.equipmentId;
  if (draft.side) write['/attributes/@side1'] = draft.side;
  if (draft.hours.trim()) write['/attributes/@lshrs'] = draft.hours.trim();
  if (draft.parts.trim()) write['/attributes/@parts1'] = draft.parts.trim();
  if (draft.notes.trim()) write['/attributes/@notes1'] = `${date}: ${draft.notes.trim()}`;
  if (draft.photos.length > 0) write['/attributes/@docs01'] = draft.photos.join('\n');

  let canonicalId = '';
  try {
    const result = await createNode(FLEET_PROJECT_ID, maintenanceWrite(write));
    canonicalId = result.id || '';
    if (result.ignoredKeys.length) warnings.push('The record saved, but some maintenance fields were not accepted.');
  } catch (cause) {
    // A failed call can still have written the row, so the project is asked before the
    // crew is told to try again. That check is what keeps one press to one record.
    let landed: GenesisNode | undefined;
    try {
      const id = await resolveMaintenancePhotoRecord(unique);
      landed = id ? { id, fieldValues: {}, parentId: null } : undefined;
    } catch {
      landed = undefined;
    }
    if (landed) {
      invalidateCachedNodes(FLEET_PROJECT_ID);
      notifyMaintenanceDataChanged();
      return { rowId: landed.id, duplicate: false, stamp, warnings };
    }
    throw cause instanceof Error ? cause : new Error('Save status is not confirmed yet. Do not submit a second record.');
  }

  invalidateCachedNodes(FLEET_PROJECT_ID);
  notifyMaintenanceDataChanged();

  // Reading the new row back is a supporting step: the record is saved either way, so a
  // slow read never turns a saved completion into a failure.
  let rowId = '';
  try {
    rowId = canonicalId || await resolveMaintenancePhotoRecord(unique);
  } catch {
    warnings.push('The work is saved. This screen could not re-read the new record, so refresh before recording more work.');
  }

  // Photos are also indexed in the shared work-order gallery, so they show with the rest
  // of this boat's maintenance photos. Their URLs are already on the record itself, so a
  // gallery write that fails is reported, never a reason to say the work did not save.
  if (rowId && draft.photos.length > 0) {
    try {
      await linkPhotosToWorkOrder(rowId, vessel, person, draft.photos.map((url) => ({
        url,
        attachmentId: '',
        fileName: url.split('/').pop()?.split('?')[0] || 'Photo',
        fileSize: 0,
      })));
    } catch {
      warnings.push('The photos are saved on the record but did not reach the photo list.');
    }
  }
  return { rowId, duplicate: false, stamp, warnings };
}
