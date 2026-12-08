// Key that ties a maintenance record to one piece of equipment.
//
// It is the same identity rule the recurring-maintenance sections and the equipment
// cards already use: vessel + side + equipment id (or equipment name when no id is
// recorded). It is stored on an equipment library row so that card can find its own
// records without re-deriving identity from free text.
import type { EquipmentSide } from '@/lib/recurringMaintenance';

const normalize = (value: string) => (value || '').trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export function registerKey(boat: string, side: EquipmentSide, equipmentId: string, item: string): string {
  const id = (equipmentId || '').trim();
  const name = (item || '').trim();
  if (!side || !normalize(name)) return '';
  return id
    ? `eq:${normalize(boat)}:${side}:${normalize(id)}:${normalize(name)}`
    : `nm:${normalize(boat)}:${side}:${normalize(name)}`;
}

/** The library's side wording, mapped onto the side the maintenance records use. */
export function sideFromLabel(label: string): EquipmentSide | null {
  const value = normalize(label);
  if (value === 'port') return 'Port';
  if (value === 'starboard') return 'Starboard';
  if (value === 'generator') return 'Generator';
  if (value === 'vessel wide') return 'Other';
  return null;
}
