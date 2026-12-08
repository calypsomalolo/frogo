/**
 * The approved visual for the Frog OS Maintenance home screen.
 *
 * Real vessel photographs and the real Frog OS mark are reused from Frogo's
 * existing media. Each action button is filled with its own colour, and also
 * carries a distinct icon and a plain-English label, so colour is never the
 * only thing carrying meaning.
 */

export const FROGO_MARK = 'https://files.taskade.com/space-files/d2d76b64-9f58-4b7b-9126-f06e8373ab8a/original/IMG_5080.jpeg';

export const MAINTENANCE_NAVY = '#12294A';

export type MaintenanceActionId = 'fixing' | 'due' | 'report' | 'record' | 'information' | 'library';

/**
 * Real photographs of each vessel, keyed by the stored vessel name. The literals keep the
 * image file names readable; there is no auto-composition of paths.
 */
const PHOTOS: Record<string, string> = {
  Calypso: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg',
  Malolo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg',
  Quicksilver: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg',
};

/** Case-insensitive lookup, so the stored spelling of a vessel never hides its photo. */
export const vesselPhoto = (name: string): string | undefined =>
  Object.entries(PHOTOS).find(([key]) => key.toLowerCase() === name.toLowerCase())?.[1];

export interface MaintenanceAction {
  id: MaintenanceActionId;
  label: string;
  detail: string;
  /** Solid button fill, as the approved design shows. */
  color: string;
  /** Darker edge for the same hue, used for the button's depth and focus ring. */
  shade: string;
}

export const MAINTENANCE_ACTIONS: MaintenanceAction[] = [
  { id: 'fixing', label: 'What Needs Fixing?', detail: 'Open repairs and reported problems', color: '#C4392B', shade: '#9B2A20' },
  { id: 'due', label: "What's Due?", detail: 'Upcoming and overdue maintenance', color: '#DE7C10', shade: '#B3610A' },
  { id: 'report', label: 'Report a Problem', detail: "Take a photo and tell us what's wrong", color: '#1F6FB2', shade: '#16568B' },
  { id: 'record', label: 'Record Completed Work', detail: 'Log a repair, service or routine maintenance', color: '#2E7D4F', shade: '#21603B' },
  { id: 'information', label: 'Find Information', detail: 'Manuals, specs, parts and service history', color: '#6B4CA0', shade: '#52377D' },
  // The same Equipment Library Calypso uses, opened on the boat chosen above, so a unit is
  // registered for that boat without hunting for it under Advanced settings.
  { id: 'library', label: 'Equipment Library', detail: "Add and update this boat's equipment records", color: '#3F5C7A', shade: '#2C4359' },
];
