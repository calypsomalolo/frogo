/**
 * Shared Snorkel Destination list — one list of destination names shared by every
 * boat (Calypso, Malolo, Quicksilver) and every Captain's Log. A destination a
 * captain adds on any boat immediately appears in the picker for every future log,
 * on every boat.
 *
 * Storage: project LakJuc3axQgbsY3u ("Snorkel Destinations"), one row per
 * destination, name held in the row's node text (`/text`) — same convention used
 * throughout this app (see workOrderStatusUpdates.ts, maintenanceCalendar.ts).
 */
import { createNode, getNodes, type GenesisNode } from '@/lib/genesis-data';

const DESTINATIONS_PROJECT_ID = 'LakJuc3axQgbsY3u';

export interface SnorkelDestination {
  id: string;
  name: string;
}

const readName = (node: GenesisNode): string => String(node.fieldValues['/text'] ?? '').trim();

const dedupeSorted = (nodes: GenesisNode[]): SnorkelDestination[] => {
  const seen = new Set<string>();
  const out: SnorkelDestination[] = [];
  for (const node of nodes) {
    const name = readName(node);
    if (!name) continue;
    const key = name.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: node.id, name });
  }
  out.sort((a, b) => a.name.localeCompare(b.name));
  return out;
};

/** Every destination in the shared list, deduped and sorted A-Z. */
export async function listDestinations(): Promise<SnorkelDestination[]> {
  const nodes = await getNodes(DESTINATIONS_PROJECT_ID);
  return dedupeSorted(nodes);
}

/**
 * Adds a new destination to the shared list so it shows up in the picker for every
 * future Captain's Log, on every boat. Returns the existing entry instead of a
 * duplicate when a destination with the same name (case-insensitive) already exists.
 */
export async function addDestination(name: string): Promise<SnorkelDestination> {
  const trimmed = name.trim();
  if (!trimmed) throw new Error('Destination name cannot be empty');

  const existing = await listDestinations();
  const match = existing.find((d) => d.name.toLowerCase() === trimmed.toLowerCase());
  if (match) return match;

  await createNode(DESTINATIONS_PROJECT_ID, { '/text': trimmed });

  const refreshed = await listDestinations();
  const created = refreshed.find((d) => d.name.toLowerCase() === trimmed.toLowerCase());
  return created ?? { id: trimmed, name: trimmed };
}
