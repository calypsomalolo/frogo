import { create } from 'zustand';
import { persist } from 'zustand/middleware';

/* ── Types ── */
export type ShiftStatus = 'Published' | 'Unpublished' | 'Time Off' | 'Open Shift' | 'Cancelled';
export type SyncStatus = 'Synced' | 'Pending' | 'Conflict' | 'Removed';
export type CalendarView = 'day' | 'week' | 'month' | 'crew' | 'vessel';

export interface Shift {
  id: string;
  homebaseShiftId: string;
  employeeId: string;
  employeeName: string;
  role: string;
  department: string;     // Homebase department (trip type: "3 Calypso Dinner Cruise", "5 Malolo PM Snorkel", etc.)
  date: string;          // YYYY-MM-DD
  startTime: string;     // eg "7:00 AM"
  endTime: string;
  location: string;
  vessel: string;
  shiftStatus: ShiftStatus;
  syncStatus: SyncStatus;
  lastSyncTime: string;  // ISO
  breaks: string;
  notes: string;
}

export type AlertKind = 'new_shift' | 'shift_changed' | 'crew_removed' | 'open_shift' | 'conflict' | 'sync_failed';
export interface CalendarAlert {
  id: string;
  kind: AlertKind;
  message: string;
  timestamp: string;
  read: boolean;
  shiftId?: string;
}

export interface FilterState {
  employee: string;
  role: string;
  vessel: string;
  location: string;
  date: string;
  shiftStatus: string;
}

type SyncSource = 'project' | 'homebase_api' | 'offline' | null;

/** Details about the last sync — surfaced in the UI for debugging. */
export interface SyncDetail {
  rawCount: number;
  parsedCount: number;
  error: string | null;
  connected: boolean;
}

/** Minimum seconds between auto-sync attempts. Manual syncs (force:true) bypass this. */
const SYNC_COOLDOWN_SEC = 30;

interface CalendarState {
  shifts: Shift[];
  alerts: CalendarAlert[];
  lastSyncTime: string | null;
  lastSyncSource: SyncSource;
  lastSyncAttempt: string | null;
  isSyncing: boolean;
  syncError: string | null;
  syncDetail: SyncDetail | null;
  view: CalendarView;
  selectedDate: string;  // YYYY-MM-DD
  filters: FilterState;

  setShifts: (s: Shift[]) => void;
  addShift: (s: Shift) => void;
  removeShift: (id: string) => void;
  updateShift: (id: string, partial: Partial<Shift>) => void;
  setView: (v: CalendarView) => void;
  setSelectedDate: (d: string) => void;
  setFilters: (f: Partial<FilterState>) => void;
  clearFilters: () => void;
  addAlert: (a: CalendarAlert) => void;
  markAlertRead: (id: string) => void;
  clearAlerts: () => void;
  setIsSyncing: (b: boolean) => void;
  setLastSyncTime: (t: string) => void;
  runSync: (opts?: { force?: boolean }) => void;
}

/* ── Helpers ── */
const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Pacific/Honolulu' });

const emptyFilters: FilterState = { employee: '', role: '', vessel: '', location: '', date: '', shiftStatus: '' };

/**
 * Diff two shift arrays and produce alerts for new, changed, or removed shifts.
 */
function diffShifts(oldShifts: Shift[], newShifts: Shift[]): CalendarAlert[] {
  const now = new Date().toISOString();
  const alerts: CalendarAlert[] = [];
  const oldMap = new Map(oldShifts.map(s => [s.homebaseShiftId, s]));
  const newMap = new Map(newShifts.map(s => [s.homebaseShiftId, s]));

  for (const [hbId, shift] of newMap) {
    const old = oldMap.get(hbId);
    if (!old) {
      const desc = shift.employeeName
        ? `${shift.employeeName} — ${shift.role} (${shift.startTime}–${shift.endTime})`
        : `Open ${shift.role} shift (${shift.startTime}–${shift.endTime})`;
      alerts.push({
        id: `a-new-${Date.now()}-${hbId}`,
        kind: shift.shiftStatus === 'Open Shift' ? 'open_shift' : 'new_shift',
        message: `New: ${desc}`,
        timestamp: now,
        read: false,
        shiftId: shift.id,
      });
    } else if (
      old.startTime !== shift.startTime ||
      old.endTime !== shift.endTime ||
      old.role !== shift.role ||
      old.vessel !== shift.vessel ||
      old.shiftStatus !== shift.shiftStatus
    ) {
      alerts.push({
        id: `a-chg-${Date.now()}-${hbId}`,
        kind: 'shift_changed',
        message: `Changed: ${shift.employeeName || 'Open Shift'} — ${shift.role}`,
        timestamp: now,
        read: false,
        shiftId: shift.id,
      });
    }
  }

  for (const [hbId, old] of oldMap) {
    if (!newMap.has(hbId)) {
      alerts.push({
        id: `a-rm-${Date.now()}-${hbId}`,
        kind: 'crew_removed',
        message: `Removed: ${old.employeeName || 'Open Shift'} — ${old.role}`,
        timestamp: now,
        read: false,
        shiftId: old.id,
      });
    }
  }

  return alerts;
}

/* ── Sync engine ── */
/*
 * ╔═════════════════════════════════════════════════════════════╗
 * ║  PROTECTED HOMEBASE SYNC — DO NOT MODIFY              ║
 * ║  STABLE VERSION: HOMEBASE_SYNC_STABLE_V1              ║
 * ║                                                        ║
 * ║  Protected: triggerAndFetch, runSync, cooldown logic,  ║
 * ║  auto-sync on rehydrate, SYNC_COOLDOWN_SEC.            ║
 * ║  Unlock: UNLOCK HOMEBASE RETRIEVAL                     ║
 * ╚═════════════════════════════════════════════════════════════╝
 */

/**
 * Fetch today's shifts in a single call with 30s timeout + one retry.
 * Requesting only today (not a full week) keeps the payload small and
 * avoids 504 timeouts. Vessel filtering happens client-side after parsing.
 */
async function triggerBatchedSync(): Promise<{
  shifts: Shift[];
  rawCount: number;
  parsedCount: number;
  error: string | null;
  connected: boolean;
}> {
  const { fetchTodayShifts } = await import('@/lib/homebaseProxy');
  const todayStr = today();

  const result = await fetchTodayShifts(todayStr);

  return {
    shifts: result.shifts,
    rawCount: result.rawCount,
    parsedCount: result.parsedCount,
    error: result.error,
    connected: result.connected,
  };
}

/**
 * Legacy single-call sync — kept for RosterSync backward compatibility.
 * Use triggerBatchedSync for new calendar store syncs.
 */
async function triggerAndFetch() {
  try {
    const { fetchHomebaseShifts } = await import('@/lib/homebaseProxy');
    const todayStr = today();
    const endDate = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 6);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    return await fetchHomebaseShifts(todayStr, endDate);
  } catch (err) {
    console.warn('[CalendarStore] triggerAndFetch threw:', err);
    return {
      shifts: [] as Shift[],
      rawShifts: [] as any[],
      rawCount: 0,
      parsedCount: 0,
      error: err instanceof Error ? err.message : 'Unknown sync error',
      connected: false,
    };
  }
}

/* ── Store ── */
export const useCalendarStore = create<CalendarState>()(
  persist(
    (set, get) => ({
      shifts: [],
      alerts: [],
      lastSyncTime: null,
      lastSyncSource: null as SyncSource,
      lastSyncAttempt: null as string | null,
      isSyncing: false,
      syncError: null as string | null,
      syncDetail: null as SyncDetail | null,
      view: 'day' as CalendarView,
      selectedDate: today(),
      filters: { ...emptyFilters },

      setShifts: (s) => set({ shifts: s }),
      addShift: (s) => set((st) => ({ shifts: [...st.shifts, s] })),
      removeShift: (id) => set((st) => ({ shifts: st.shifts.filter(s => s.id !== id) })),
      updateShift: (id, partial) => set((st) => ({ shifts: st.shifts.map(s => s.id === id ? { ...s, ...partial } : s) })),
      setView: (v) => set({ view: v }),
      setSelectedDate: (d) => set({ selectedDate: d }),
      setFilters: (f) => set((st) => ({ filters: { ...st.filters, ...f } })),
      clearFilters: () => set({ filters: { ...emptyFilters } }),
      addAlert: (a) => set((st) => ({ alerts: [a, ...st.alerts] })),
      markAlertRead: (id) => set((st) => ({ alerts: st.alerts.map(a => a.id === id ? { ...a, read: true } : a) })),
      clearAlerts: () => set((st) => ({ alerts: st.alerts.map(a => ({ ...a, read: true })) })),
      setIsSyncing: (b) => set({ isSyncing: b }),
      setLastSyncTime: (t) => set({ lastSyncTime: t }),

      runSync: async (opts) => {
        const state = get();
        // Strict guard: retries bypass cooldown, never an active request.
        if (state.isSyncing) return;

        const now = new Date();
        const nowIso = now.toISOString();

        // Cooldown: skip if last attempt was within SYNC_COOLDOWN_SEC (unless forced)
        if (!opts?.force && state.lastSyncAttempt) {
          const elapsed = (now.getTime() - new Date(state.lastSyncAttempt).getTime()) / 1000;
          if (elapsed < SYNC_COOLDOWN_SEC) {
            return;
          }
        }

        set({ isSyncing: true, syncError: null, lastSyncAttempt: nowIso });

        const oldShifts = [...state.shifts];

        try {
          const result = await triggerBatchedSync();

          // Build sync detail for UI debugging
          const detail: SyncDetail = {
            rawCount: result.rawCount,
            parsedCount: result.parsedCount,
            error: result.error,
            connected: result.connected,
          };

          const hasShifts = result.shifts.length > 0;
          const source: SyncSource = hasShifts ? 'homebase_api' : (result.connected ? 'homebase_api' : null);

          // Connection failure or all boats timed out
          if (!result.connected && !hasShifts) {
            if (oldShifts.length > 0) {
              set({
                isSyncing: false,
                syncError: 'Homebase is taking too long to respond. Showing the last synced schedule.',
                lastSyncSource: 'offline',
                syncDetail: detail,
                alerts: [
                  {
                    id: `a-fail-${Date.now()}`,
                    kind: 'sync_failed' as AlertKind,
                    message: 'Homebase is taking too long — showing cached schedule.',
                    timestamp: nowIso,
                    read: false,
                  },
                  ...state.alerts,
                ],
              });
              return;
            }
            set({
              isSyncing: false,
              syncError: 'Homebase is taking too long to respond. No schedule data available.',
              lastSyncSource: null,
              syncDetail: detail,
            });
            return;
          }

          // Connected but zero shifts parsed (could be genuine empty schedule or parse failure)
          if (!hasShifts) {
            const msg = result.rawCount > 0
              ? `Received ${result.rawCount} raw shifts but 0 parsed — check console for parsing errors`
              : 'Homebase sync completed — no shifts for today';

            set({
              shifts: result.rawCount > 0 ? oldShifts : [],
              isSyncing: false,
              lastSyncTime: result.rawCount > 0 ? state.lastSyncTime : nowIso,
              lastSyncSource: result.rawCount > 0 ? 'offline' : source,
              syncError: result.rawCount > 0 ? msg : null,
              syncDetail: detail,
              alerts: result.rawCount > 0
                ? [{
                    id: `a-sync-${Date.now()}`,
                    kind: 'sync_failed' as AlertKind,
                    message: msg,
                    timestamp: nowIso,
                    read: false,
                  }, ...state.alerts].slice(0, 50)
                : state.alerts,
            });
            return;
          }

          // Partial success: some boats connected, some timed out
          if (result.connected && result.error) {
            console.info('[CalendarStore] Partial sync — some boats timed out, using available data');
            const newAlerts = diffShifts(oldShifts, result.shifts);
            const syncAlert: CalendarAlert = {
              id: `a-sync-${Date.now()}`,
              kind: 'new_shift',
              message: `Homebase sync partial — ${result.parsedCount} shifts loaded (some boats timed out)`,
              timestamp: nowIso,
              read: false,
            };

            set({
              shifts: result.shifts,
              isSyncing: false,
              lastSyncTime: nowIso,
              lastSyncSource: source,
              syncError: 'Homebase is taking too long to respond. Showing the last synced schedule.',
              syncDetail: detail,
              alerts: [syncAlert, ...newAlerts, ...state.alerts].slice(0, 50),
            });
            return;
          }

          // Full success — we have parsed shifts from all boats
          const newAlerts = diffShifts(oldShifts, result.shifts);
          const syncAlert: CalendarAlert = {
            id: `a-sync-${Date.now()}`,
            kind: 'new_shift',
            message: `Homebase sync completed — ${result.parsedCount} shifts loaded (${result.rawCount} raw)`,
            timestamp: nowIso,
            read: false,
          };

          set({
            shifts: result.shifts,
            isSyncing: false,
            lastSyncTime: nowIso,
            lastSyncSource: source,
            syncError: null,
            syncDetail: detail,
            alerts: [syncAlert, ...newAlerts, ...state.alerts].slice(0, 50),
          });

          // Health check after every successful sync
          import('@/lib/homebaseHealthCheck').then(({ runHomebaseHealthCheck, logHealthCheck }) => {
            runHomebaseHealthCheck(today(), result.shifts, null).then(logHealthCheck);
          });
        } catch (err) {
          // Top-level catch: something went wrong in the batched sync itself
          console.warn('[CalendarStore] runSync threw:', err);
          if (oldShifts.length > 0) {
            set({
              isSyncing: false,
              syncError: 'Homebase is taking too long to respond. Showing the last synced schedule.',
              lastSyncSource: 'offline',
              syncDetail: { rawCount: 0, parsedCount: 0, error: err instanceof Error ? err.message : String(err), connected: false },
            });
          } else {
            set({
              isSyncing: false,
              syncError: 'Homebase is taking too long to respond. No schedule data available.',
              lastSyncSource: null,
              syncDetail: { rawCount: 0, parsedCount: 0, error: err instanceof Error ? err.message : String(err), connected: false },
            });
          }
        }
      },
    }),
    {
      name: 'frogo:calendar-sync',
      onRehydrateStorage: () => (state) => {
        if (state) {
          // Always reset isSyncing on rehydrate — a previous tab crash
          // could have left it stuck at true, which blocks future syncs.
          state.setIsSyncing(false);

          const now = Date.now();
          const lastAttempt = state.lastSyncAttempt ? new Date(state.lastSyncAttempt).getTime() : 0;
          const elapsed = (now - lastAttempt) / 1000;

          // Auto-sync on app open unless a sync was attempted very recently
          if (elapsed >= SYNC_COOLDOWN_SEC) {
            // Brief delay so cached UI renders first, then background refresh
            setTimeout(() => {
              state.runSync();
            }, 1200);
          }
        }
      },
    },
  ),
);

/* ── Helpers ── */
export function getUniqueValues(shifts: Shift[], key: keyof Shift): string[] {
  return [...new Set(shifts.map(s => s[key] as string).filter(Boolean))].sort();
}

export function filterShifts(shifts: Shift[], filters: FilterState): Shift[] {
  return shifts.filter(s => {
    if (filters.employee && !s.employeeName.toLowerCase().includes(filters.employee.toLowerCase())) return false;
    if (filters.role && s.role !== filters.role) return false;
    if (filters.vessel && s.vessel !== filters.vessel) return false;
    if (filters.location && s.location !== filters.location) return false;
    if (filters.date && s.date !== filters.date) return false;
    if (filters.shiftStatus && s.shiftStatus !== filters.shiftStatus) return false;
    return true;
  });
}

export function formatDate(dateStr: string): string {
  const d = new Date(dateStr + 'T12:00:00');
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

export function isToday(dateStr: string): boolean {
  return dateStr === today();
}

export function getWeekDates(dateStr: string): string[] {
  const d = new Date(dateStr + 'T12:00:00');
  const day = d.getDay();
  const start = new Date(d);
  start.setDate(d.getDate() - day);
  return Array.from({ length: 7 }, (_, i) => {
    const dd = new Date(start);
    dd.setDate(start.getDate() + i);
    return `${dd.getFullYear()}-${String(dd.getMonth() + 1).padStart(2, '0')}-${String(dd.getDate()).padStart(2, '0')}`;
  });
}

export function getMonthDates(dateStr: string): string[] {
  const d = new Date(dateStr + 'T12:00:00');
  const year = d.getFullYear();
  const month = d.getMonth();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  return Array.from({ length: daysInMonth }, (_, i) => {
    const dd = i + 1;
    return `${year}-${String(month + 1).padStart(2, '0')}-${String(dd).padStart(2, '0')}`;
  });
}
