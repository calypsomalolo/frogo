import type { GenesisNode } from '@/lib/genesis-data';

/**
 * A single-select field arrives from the data layer as an object (`{ type: 'Select',
 * optionId: 'open' }`). Stringifying it yields "[object Object]", which makes every
 * status, vessel or priority comparison fall through to its empty case: finished work
 * never reads as finished and a vessel filter matches nothing.
 *
 * These two readers take the raw stored id out of that object. A row stored as plain
 * text keeps working.
 */
export function readOptionId(node: GenesisNode, key: string): string {
  const raw = node.fieldValues[`/attributes/${key}`] ?? node.fieldValues[key];
  if (raw == null) return '';
  if (typeof raw === 'object') {
    const object = raw as { optionId?: unknown; name?: unknown };
    const id = object.optionId ?? object.name;
    return id == null ? '' : String(id).trim();
  }
  return String(raw).trim();
}

/**
 * Every maintenance field as a string, with a single-select object resolved to its
 * stored option id. Text, number and date fields read exactly as before.
 */
export function readField(node: GenesisNode, key: string): string {
  return readOptionId(node, key);
}

/** A select field's stored option id, lowercased so a comparison cannot miss on case. */
export function readOptionKey(node: GenesisNode, key: string): string {
  return readOptionId(node, key).toLowerCase();
}
