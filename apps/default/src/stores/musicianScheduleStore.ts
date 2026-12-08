import { createPersistentStore } from '@/lib/createPersistentStore';

export const MUSICIAN_DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
export type MusicianDay = typeof MUSICIAN_DAYS[number];
export type MusicianSchedule = Record<MusicianDay, string>;

const emptySchedule: MusicianSchedule = {
  Sunday: '', Monday: '', Tuesday: '', Wednesday: '', Thursday: '', Friday: '', Saturday: '',
};

type ArtistSwaps = Partial<Record<MusicianDay, string>>;

interface MusicianScheduleState {
  schedule: MusicianSchedule;
  artistSwaps: ArtistSwaps;
  setMusician: (day: MusicianDay, name: string) => void;
  setArtistSwap: (day: MusicianDay, name: string) => void;
}

export function musicianForDate(schedule: MusicianSchedule, date: string, artistSwaps: ArtistSwaps = {}): string {
  const weekday = new Date(`${date}T12:00:00`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'Pacific/Honolulu' }) as MusicianDay;
  return artistSwaps[weekday] || schedule[weekday] || '';
}

export const useMusicianScheduleStore = createPersistentStore<MusicianScheduleState>('frogo:dinner-cruise-musicians', (set) => ({
  schedule: emptySchedule,
  artistSwaps: {},
  setMusician: (day, name) => set((state) => ({ schedule: { ...state.schedule, [day]: name } })),
  setArtistSwap: (day, name) => set((state) => ({ artistSwaps: { ...state.artistSwaps, [day]: name || undefined } })),
}));
