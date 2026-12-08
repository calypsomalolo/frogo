import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface TankConfig {
  capacity: number; // gallons
}

interface TankState {
  tanks: Record<string, TankConfig>;
  setCapacity: (boat: string, capacity: number) => void;
}

export const useTankStore = create<TankState>()(
  persist(
    (set) => ({
      tanks: {},
      setCapacity: (boat, capacity) =>
        set((s) => ({ tanks: { ...s.tanks, [boat]: { capacity } } })),
    }),
    { name: 'calypso:tank-capacities' },
  ),
);
