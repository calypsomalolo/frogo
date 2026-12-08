/**
 * Maui County DLC-028(h) — Vessel and Liquor License Registry.
 *
 * This module is the single source of truth for which vessels may file a Class 9
 * Tour or Cruise Vessel Annual Gross Liquor Sales Report, what Square location backs
 * each vessel's sales, and what license metadata (licensee, trade name, premises,
 * license number) is on file.
 *
 * It is deliberately HONEST about what is not yet recorded. No license number,
 * licensee name, trade name or premises address is invented: every field that has not
 * been verified by management is returned as null and surfaced to the UI as
 * "Unavailable — needs management review", never as a guess or a zero.
 *
 * Only the one Square location that has been verified in production
 * (`Calypso AM snorkel`, see squareConnection.ts) is mapped to a vessel. Malolo and
 * QuickSilver have no verified Square location here, so their sales cannot be
 * auto-populated yet and are reported as unavailable rather than guessed.
 */

import { CALYPSO_AM_SNORKEL_LOCATION } from '@/lib/squareConnection';

export type VesselKey = 'Calypso' | 'Malolo' | 'Quicksilver';

export interface LiquorLicenseRecord {
  vessel: VesselKey;
  /** The verified Class 9 liquor license number, or null when not yet recorded. */
  licenseNumber: string | null;
  /** The licensee's legal name, or null when not yet recorded. */
  licensee: string | null;
  /** The licensed trade name, or null when not yet recorded. */
  tradeName: string | null;
  /** The licensed premises address, or null when not yet recorded. */
  premisesAddress: string | null;
  /**
   * The verified Square location id that backs this vessel's liquor sales, or null
   * when none is verified. A null here means gross liquor sales cannot be read and
   * must be entered or reviewed manually.
   */
  squareLocationId: string | null;
  /** The label of the verified Square location, for the audit trail. */
  squareLocationName: string | null;
  /** True when this vessel has a fully verified license record ready to prepopulate. */
  verified: boolean;
}

const REGISTRY: LiquorLicenseRecord[] = [
  {
    vessel: 'Calypso',
    // Calypso AM Snorkel is the ONLY Square location verified in production
    // (squareConnection.ts). License metadata itself has not been verified for any
    // vessel, so it is left null.
    licenseNumber: null,
    licensee: null,
    tradeName: null,
    premisesAddress: null,
    squareLocationId: CALYPSO_AM_SNORKEL_LOCATION.expectedId,
    squareLocationName: CALYPSO_AM_SNORKEL_LOCATION.tripLabel,
    verified: false,
  },
  {
    vessel: 'Malolo',
    licenseNumber: null,
    licensee: null,
    tradeName: null,
    premisesAddress: null,
    squareLocationId: null,
    squareLocationName: null,
    verified: false,
  },
  {
    vessel: 'Quicksilver',
    licenseNumber: null,
    licensee: null,
    tradeName: null,
    premisesAddress: null,
    squareLocationId: null,
    squareLocationName: null,
    verified: false,
  },
];

export const VESSELS: VesselKey[] = ['Calypso', 'Malolo', 'Quicksilver'];

export function getLiquorLicense(vessel: VesselKey): LiquorLicenseRecord {
  return REGISTRY.find((record) => record.vessel === vessel) ?? REGISTRY[0];
}

/**
 * True when the vessel has no verified license metadata. The report module uses this
 * to ask management to review rather than silently filing a blank form.
 */
export function licenseNeedsReview(record: LiquorLicenseRecord): string[] {
  const missing: string[] = [];
  if (!record.licenseNumber) missing.push('license number');
  if (!record.licensee) missing.push('licensee');
  if (!record.tradeName) missing.push('trade name');
  if (!record.premisesAddress) missing.push('premises address');
  if (!record.squareLocationId) missing.push('verified Square location');
  return missing;
}
