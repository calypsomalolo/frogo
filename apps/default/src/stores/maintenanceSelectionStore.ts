import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/**
 * The vessel a crew member picked on the Frog OS Maintenance home screen.
 * Persisted so the choice survives a reload and carries into every maintenance
 * screen opened afterwards (work orders, completed work, calendar, library).
 */
export type VesselName = 'Calypso' | 'Malolo' | 'Quicksilver';

interface MaintenanceSelectionState {
  vessel: VesselName;
  setVessel: (vessel: VesselName) => void;
}

export const useMaintenanceSelection = create<MaintenanceSelectionState>()(
  persist(
    (set) => ({
      vessel: 'Calypso',
      setVessel: (vessel) => set({ vessel }),
    }),
    { name: 'frogos:maintenance-vessel' },
  ),
);

export const VESSEL_NAMES: VesselName[] = ['Calypso', 'Malolo', 'Quicksilver'];
