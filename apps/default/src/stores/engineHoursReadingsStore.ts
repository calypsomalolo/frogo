import { createPersistentStore } from '@/lib/createPersistentStore';

/**
 * The last engine-hour reading this device saw, per boat and engine, so an equipment
 * card paints its hours on the first frame instead of waiting for the Captain's Log
 * reader. It is only ever a starting point: the card re-reads the logs straight away
 * and replaces this value the moment the real one arrives, and the card says which
 * date the displayed reading belongs to. Nothing here is written back to Taskade.
 */
export type RememberedReading = {
  hours: string;
  logDate: string;
  updatedAt: string;
};

type ReadingsState = {
  readings: Record<string, RememberedReading>;
  remember: (key: string, reading: RememberedReading) => void;
};

export const useEngineHoursReadings = createPersistentStore<ReadingsState>(
  'frogo:engine-hours-readings',
  (set) => ({
    readings: {},
    remember: (key, reading) =>
      set((state) => {
        const held = state.readings[key];
        if (held && held.hours === reading.hours && held.updatedAt === reading.updatedAt) return state;
        return { readings: { ...state.readings, [key]: reading } };
      }),
  }),
);

export function readingKey(boat: string, side: string): string {
  return `${boat.trim().toLowerCase()}:${side.trim().toLowerCase()}`;
}

export function peekRememberedReading(boat: string | undefined, side: string | undefined): RememberedReading | null {
  if (!boat || !side) return null;
  return useEngineHoursReadings.getState().readings[readingKey(boat, side)] ?? null;
}

export function rememberReading(boat: string, side: string, reading: RememberedReading): void {
  if (!reading.hours) return;
  useEngineHoursReadings.getState().remember(readingKey(boat, side), reading);
}
