import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type BoatId = 'calypso' | 'malolo' | 'quicksilver';

export interface BoatInfo {
  id: BoatId;
  name: string;
  color: string;
  hexColor: string;
}

export const BOATS: BoatInfo[] = [
  { id: 'calypso', name: 'Calypso', color: 'cyan', hexColor: '#00A8C6' },
  { id: 'malolo', name: 'Malolo', color: 'emerald', hexColor: '#34d399' },
  { id: 'quicksilver', name: 'Quicksilver', color: 'violet', hexColor: '#a78bfa' },
];

export type LogStatus = 'complete' | 'in_progress' | 'missing' | 'no_trips';
export type SyncStatus = 'live' | 'offline' | 'synced';

export interface DailyLog {
  id: string;
  boatId: BoatId;
  date: string;
  status: LogStatus;
  captain: string;
  crew: string;
  trips: number;
  pax: number;
  openIssues: number;
  lastUpdated: string;
  syncStatus: SyncStatus;
  htmlContent?: string;
  /** Permanent cloud record id (`captainsLog:<vessel>:<date>`); empty for unsynced local Logs. */
  recordId?: string;
  /** Canonical record type label (`Captain's Log`, …). */
  recordType?: string;
  /** The record's complete form data, kept as the versioned envelope string so historical
     form fields survive any future form change. Optional on legacy records. */
  completeFormData?: string;
  sections: {
    crewTrips: string;
    engineRoom: string;
    safetyChecks: string;
    snorkelTripLog: string;
    cleaningEndOfDay: string;
    notesProjects: string;
    captainReview: string;
  };
}

export type LogbookView = 'boats' | 'daily_log' | 'calendar' | 'archive';

export interface MonthlyArchive {
  key: string;
  boatId: BoatId;
  month: number;
  year: number;
  logCount: number;
  archivedAt: string | null;
}

interface LogbookState {
  view: LogbookView;
  selectedBoat: BoatId | null;
  selectedDate: string;
  logs: DailyLog[];
  archivedMonths: string[];
  _hydrated: boolean;

  setView: (v: LogbookView) => void;
  selectBoat: (boatId: BoatId) => void;
  resetNavigation: () => void;
  selectDate: (date: string) => void;
  setLogs: (logs: DailyLog[]) => void;
  upsertLog: (log: DailyLog) => void;
  updateLogSection: (logId: string, section: keyof DailyLog['sections'], value: string) => void;
  getLogForBoatDate: (boatId: BoatId, date: string) => DailyLog | undefined;
  archiveMonth: (key: string) => void;
  unarchiveMonth: (key: string) => void;
  isMonthArchived: (key: string) => boolean;
}

export function todayStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function formatDateDisplay(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });
}

export function monthKey(year: number, month: number): string {
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function parseMonthKey(key: string): { year: number; month: number } {
  const [y, m] = key.split('-').map(Number);
  return { year: y, month: m };
}

export function monthLabel(year: number, month: number): string {
  const d = new Date(year, month - 1, 1);
  return d.toLocaleDateString('en-US', { month: 'long', year: 'numeric' });
}

export function buildArchives(logs: DailyLog[]): MonthlyArchive[] {
  const grouped: Record<string, { boatId: BoatId; count: number }> = {};
  for (const l of logs) {
    const d = new Date(l.date + 'T12:00:00');
    const key = monthKey(d.getFullYear(), d.getMonth() + 1);
    if (!grouped[key]) grouped[key] = { boatId: l.boatId, count: 0 };
    grouped[key].count++;
  }
  return Object.entries(grouped).map(([key, v]) => {
    const { year, month } = parseMonthKey(key);
    return { key, boatId: v.boatId, month, year, logCount: v.count, archivedAt: null };
  });
}

export const useLogbookStore = create<LogbookState>()(
  persist(
    (set, get) => ({
      view: 'boats',
      selectedBoat: null,
      selectedDate: todayStr(),
      logs: [],
      archivedMonths: [],
      _hydrated: false,

      setView: (v) => set({ view: v }),
      selectBoat: (boatId) => set({ selectedBoat: boatId, view: 'daily_log' }),
      resetNavigation: () => set({ view: 'boats', selectedBoat: null, selectedDate: todayStr() }),
      selectDate: (date) => set({ selectedDate: date }),
      setLogs: (logs) => set({ logs }),
      upsertLog: (log) => set((s) => {
        // Dedupe by the permanent record id first (when the log carries one), then by the
        // store key `id`. A cloud record whose vessel/date spelling differs from an already
        // shelved copy still resolves to the same permanent record, so it updates in place
        // instead of writing a duplicate; and a record's original id is never overwritten.
        // A sparse incoming record with an empty recordId must also never blank a real id.
        const existingById = s.logs.findIndex((l) => l.id === log.id);
        if (existingById >= 0) {
          const updated = [...s.logs];
          const prev = s.logs[existingById];
          updated[existingById] = {
            ...prev,
            ...log,
            recordId: log.recordId || prev.recordId,
            recordType: log.recordType || prev.recordType,
            completeFormData: log.completeFormData || prev.completeFormData,
          };
          return { logs: updated };
        }
        if (log.recordId) {
          const existingByRecord = s.logs.findIndex((l) => l.recordId && l.recordId === log.recordId);
          if (existingByRecord >= 0) {
            const updated = [...s.logs];
            const prev = s.logs[existingByRecord];
            updated[existingByRecord] = {
              ...prev,
              ...log,
              recordId: log.recordId || prev.recordId,
              recordType: log.recordType || prev.recordType,
              completeFormData: log.completeFormData || prev.completeFormData,
            };
            return { logs: updated };
          }
        }
        return { logs: [...s.logs, log] };
      }),
      updateLogSection: (logId, section, value) => set((s) => ({
        logs: s.logs.map((l) =>
          l.id === logId
            ? { ...l, sections: { ...l.sections, [section]: value }, lastUpdated: new Date().toISOString() }
            : l,
        ),
      })),
      getLogForBoatDate: (boatId, date) => {
        return get().logs.find((l) => l.boatId === boatId && l.date === date);
      },
      archiveMonth: (key) => set((s) => ({
        archivedMonths: s.archivedMonths.includes(key) ? s.archivedMonths : [...s.archivedMonths, key],
      })),
      unarchiveMonth: (key) => set((s) => ({
        archivedMonths: s.archivedMonths.filter((k) => k !== key),
      })),
      isMonthArchived: (key) => get().archivedMonths.includes(key),
    }),
    {
      name: 'frogo:logbook',
      onRehydrateStorage: () => (state) => {
        if (state) {
          useLogbookStore.setState({ _hydrated: true });
        } else {
          useLogbookStore.setState({ _hydrated: true, logs: [] });
        }
      },
    },
  ),
);
