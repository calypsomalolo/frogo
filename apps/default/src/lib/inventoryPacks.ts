/**
 * Case / pack / unit quantities.
 *
 * The invoice prints a quantity in whatever unit the supplier bills in: 3 CS, 2 EA,
 * 24 PK. On-hand stock is kept in one unit per item, so a billed quantity sometimes has
 * to be turned into the stocked unit before it can be added.
 *
 * The catalog carries the pack structure as text in two columns: "Pack" (how many
 * inner packs a case holds) and "Size" (what one of those packs contains, e.g. 3.2Z,
 * 1000 CT). A conversion is only offered when that structure reads unambiguously; a
 * size like 5# or a bare count is left alone, so nothing is ever multiplied by a number
 * that was guessed.
 */

export type PackInfo = {
  /** Units in one case, when the catalog states it plainly. */
  perCase: number | null;
  /** Units in one inner pack, when the catalog states it plainly. */
  perPack: number | null;
};

const EMPTY: PackInfo = { perCase: null, perPack: null };

/** A count followed by a countable word: 1000 CT, 500 EA, 24 BTL. */
function countableSize(size: string): number | null {
  const match = size.trim().match(/^(\d{1,5})\s*(CT|COUNT|EA|EA\.|BTL|BG|PK|CS|PC|PCS|CAN|JAR|BAG|CUP|SHT)\b/i);
  if (!match) return null;
  const value = Number(match[1]);
  return Number.isFinite(value) && value > 0 ? value : null;
}

function positive(value: string): number | null {
  const parsed = Number(value.trim());
  return Number.isFinite(parsed) && parsed > 0 ? Math.round(parsed) : null;
}

/**
 * Reads the pack structure off the two catalog columns. Both counts are null unless the
 * catalog gives them without guessing: the size has to be a plain count with a unit word.
 */
export function readPackInfo(pack: string, size: string): PackInfo {
  const inner = positive(pack);
  const perInner = countableSize(size);
  if (inner === null || perInner === null) return EMPTY;
  return { perPack: perInner, perCase: inner * perInner };
}

/** The phrase to show beside a catalog product, e.g. "24 × 500 EA per case". */
export function packLabel(pack: string, size: string): string {
  const parts = [pack.trim(), size.trim()].filter(Boolean);
  return parts.length > 0 ? parts.join(' × ') : '';
}

export type QuantityUnit = 'case' | 'pack' | 'each';

export const UNIT_WORD: Record<QuantityUnit, string> = {
  case: 'case',
  pack: 'pack',
  each: 'unit',
};

/** The units a catalog row can be counted in. A size the catalog does not state is not offered. */
export function availableUnits(info: PackInfo): QuantityUnit[] {
  const units: QuantityUnit[] = ['case'];
  if (info.perPack !== null) units.push('pack');
  return units;
}

/**
 * Turns a quantity entered in the chosen unit into units of the stocked item.
 * Returns null when the conversion cannot be stated exactly, so the caller asks for
 * units instead of writing a number it made up.
 */
export function unitsFromQuantity(quantity: number, unit: QuantityUnit, info: PackInfo): number | null {
  if (!Number.isFinite(quantity) || quantity <= 0) return null;
  if (unit === 'case') return info.perCase === null ? null : quantity * info.perCase;
  if (unit === 'pack') return info.perPack === null ? null : quantity * info.perPack;
  return quantity;
}

/**
 * What the line bills in, read from the invoice's own unit-of-measure text. Only an
 * unambiguous case token converts; every other unit is billed per unit.
 */
export function billedUnit(uom: string): QuantityUnit {
  return /^(cs|case|cases|ctn|carton)$/i.test(uom.trim()) ? 'case' : 'each';
}
