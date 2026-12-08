/**
 * useCommissionReports — assembles the Commission Reports view state.
 *
 * Roster data is read straight from the calendarStore that the Homebase sync
 * already populates (the same store MobileDashboard reads for the Select
 * Captain step) — never a second Homebase connection. Saved reports and admin
 * item classifications come from their own Taskade projects. Square sales are
 * loaded on demand through the protected production proxy, which resolves the
 * stored token server-side and reports its own credential or location errors;
 * the sync path does not gate on a locally cached connection flag.
 */

import * as React from 'react';
import { useCommissionSquareImport } from '@/hooks/useCommissionSquareImport';
import { useCalendarStore } from '@/stores/calendarStore';
import { useSquareConnectionStore } from '@/stores/squareConnectionStore';
import {
  buildEmployeeKey,
  buildTripRosters,
  findCaptainAssignments,
  findCaptainsOnDate,
  findTripRoster,
  hawaiiToday,
  type CommissionReport,
  type CommissionReportStatus,
  type RosterChangeEntry,
  type RosterMember,
  type TripKey,
} from '@/lib/commissionCore';
import {
  loadSavedReports,
  loadSquareItemMappings,
  newReportForTrip,
  saveCommissionReport,
  saveSquareItemMapping,
  type SquareItemMapping,
} from '@/lib/commissionCloud';
import {
  fetchSquareCatalog,
  type SquareCatalogEntry,
} from '@/lib/commissionSquare';

export interface CommissionReportsState {
  loading: boolean;
  loadError: string | null;
  today: string;
  captainsToday: string[];
  reports: CommissionReport[];
  mappings: SquareItemMapping[];
  catalog: SquareCatalogEntry[];
  catalogError: string | null;
  catalogLoading: boolean;
  squareImportBusy: boolean;
  squareImportMessage: string | null;
  unassignedNotice: Array<{ catalogObjectId: string; name: string; amount: number }>;
  reload: () => Promise<void>;
  loadCatalog: () => Promise<void>;
  importSquareReport: (reportKey: string, by: string, manager: boolean) => Promise<void>;
  assignmentsForCaptain: (captainName: string, date: string) => Array<TripKey & { roster: RosterMember[] }>;
  openOrCreateReport: (captainName: string, assignment: TripKey & { roster: RosterMember[] }, by: string) => string;
  autoFillAgain: (reportKey: string, by: string) => string | null;
  setRosterEligibility: (reportKey: string, employeeKey: string, eligible: boolean, by: string) => void;
  addManualCrew: (
    reportKey: string,
    name: string,
    positionTitle: string,
    employeeId: string,
    by: string,
    reason: string,
  ) => string | null;
  removeManualCrew: (reportKey: string, employeeKey: string, by: string, reason: string) => void;
  confirmCrew: (reportKey: string, by: string) => Promise<string | null>;
  unlockConfirmedCrew: (reportKey: string, by: string, reason: string) => void;
  saveReport: (reportKey: string, status: CommissionReportStatus, by: string) => Promise<string | null>;
  classifyItem: (
    entry: SquareCatalogEntry,
    commissionClass: SquareItemMapping['commissionClass'],
  ) => Promise<string | null>;
}

/** Merges freshly-derived Homebase roster members with any admin overrides already saved for this report. */
function mergeRoster(derived: RosterMember[], saved: RosterMember[]): RosterMember[] {
  const savedByKey = new Map(saved.map((member) => [member.employeeKey, member]));
  const merged: RosterMember[] = derived.map((member) => {
    const stored = savedByKey.get(member.employeeKey);
    if (stored == null) return member;
    return {
      ...member,
      eligible: stored.overridden ? stored.eligible : member.eligible,
      overridden: stored.overridden,
      manuallyAdjusted: stored.manuallyAdjusted,
    };
  });

  const derivedKeys = new Set(derived.map((member) => member.employeeKey));
  for (const member of saved) {
    if (member.manual && !derivedKeys.has(member.employeeKey)) merged.push(member);
  }
  return merged;
}

function nowIso(): string {
  return new Date().toISOString();
}

export function useCommissionReports(): CommissionReportsState {
  const [loading, setLoading] = React.useState(true);
  const [loadError, setLoadError] = React.useState<string | null>(null);
  const [reports, setReports] = React.useState<CommissionReport[]>([]);
  const [mappings, setMappings] = React.useState<SquareItemMapping[]>([]);
  const [catalog, setCatalog] = React.useState<SquareCatalogEntry[]>([]);
  const [catalogError, setCatalogError] = React.useState<string | null>(null);
  const [catalogLoading, setCatalogLoading] = React.useState(false);


  /* The exact same store MobileDashboard already reads — no second Homebase connection. */
  const shifts = useCalendarStore((s) => s.shifts);
  const connected = useSquareConnectionStore((s) => s.connected);

  const today = hawaiiToday();
  const captainsToday = React.useMemo(() => findCaptainsOnDate(shifts, today), [shifts, today]);

  const reload = React.useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [saved, storedMappings] = await Promise.all([loadSavedReports(), loadSquareItemMappings()]);

      const trips = buildTripRosters(shifts);
      const assembled: CommissionReport[] = trips.map((trip) => {
        const fresh = newReportForTrip(trip.date, trip.boat, trip.trip, trip.roster);
        const stored = saved.get(fresh.reportKey);
        if (stored == null) return fresh;
        return {
          ...stored,
          roster: stored.crewConfirmed ? stored.roster : mergeRoster(trip.roster, stored.roster),
        };
      });

      /* Saved reports whose Homebase shifts are no longer present stay visible. */
      const assembledKeys = new Set(assembled.map((report) => report.reportKey));
      for (const stored of saved.values()) {
        if (!assembledKeys.has(stored.reportKey)) assembled.push(stored);
      }

      assembled.sort((a, b) =>
        a.date === b.date ? a.boat.localeCompare(b.boat) : b.date.localeCompare(a.date),
      );

      setReports(assembled);
      setMappings(storedMappings);
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Unable to load commission reports.');
    } finally {
      setLoading(false);
    }
  }, [shifts]);

  React.useEffect(() => {
    void reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const loadCatalog = React.useCallback(async () => {
    if (!connected) {
      setCatalogError('Square catalog loads once the secure connection is complete.');
      return;
    }
    setCatalogLoading(true);
    setCatalogError(null);
    try {
      const result = await fetchSquareCatalog();
      setCatalog(result.entries);
      setCatalogError(result.error);
    } finally {
      setCatalogLoading(false);
    }
  }, [connected]);

  const squareImport = useCommissionSquareImport(reports, setReports);

  /** Every boat/trip this Captain is assigned to on this date, straight from the live schedule. */
  const assignmentsForCaptain = React.useCallback(
    (captainName: string, date: string) => findCaptainAssignments(shifts, captainName, date),
    [shifts],
  );

  /**
   * Opens the report for one confirmed boat/trip assignment, creating it (and
   * logging the initial auto-fill) if it does not exist yet. Always returns the
   * report key so the caller can navigate straight to it.
   */
  const openOrCreateReport = React.useCallback(
    (captainName: string, assignment: TripKey & { roster: RosterMember[] }, by: string): string => {
      const fresh = newReportForTrip(assignment.date, assignment.boat, assignment.trip, assignment.roster);
      let key = fresh.reportKey;

      setReports((current) => {
        const existingIndex = current.findIndex((item) => item.reportKey === fresh.reportKey);
        if (existingIndex === -1) {
          const logged: CommissionReport = {
            ...fresh,
            rosterChangeLog: [
              {
                type: 'auto_fill',
                employeeKey: '',
                employeeName: captainName,
                by,
                at: nowIso(),
                reason: "Auto-filled from today's Homebase schedule.",
              },
            ],
          };
          return [...current, logged];
        }
        key = current[existingIndex].reportKey;
        return current;
      });

      return key;
    },
    [],
  );

  /** Re-pulls the roster fresh from Homebase for one report, without discarding the change log. */
  const autoFillAgain = React.useCallback(
    (reportKey: string, by: string): string | null => {
      const report = reports.find((item) => item.reportKey === reportKey);
      if (report == null) return 'Report not found.';
      const fresh = findTripRoster(shifts, report.date, report.boat, report.trip);
      if (fresh == null || fresh.length === 0) {
        return 'No matching Homebase crew schedule was found. Select the boat and trip manually or ask an administrator for assistance.';
      }
      setReports((current) =>
        current.map((item) => {
          if (item.reportKey !== reportKey) return item;
          const merged = mergeRoster(fresh, item.roster.filter((member) => member.manual));
          const withManual = [...merged, ...item.roster.filter((member) => member.manual)];
          const entry: RosterChangeEntry = {
            type: 'auto_fill',
            employeeKey: '',
            employeeName: '',
            by,
            at: nowIso(),
            reason: "Re-pulled from today's Homebase schedule.",
          };
          return {
            ...item,
            roster: withManual,
            originalRoster: fresh,
            rosterChangeLog: [...item.rosterChangeLog, entry],
            crewConfirmed: false,
            confirmedBy: '',
            confirmedAt: '',
          };
        }),
      );
      return null;
    },
    [reports, shifts],
  );

  const setRosterEligibility = React.useCallback(
    (reportKey: string, employeeKey: string, eligible: boolean, by: string) => {
      setReports((current) =>
        current.map((report) => {
          if (report.reportKey !== reportKey) return report;
          let changedName = '';
          const roster = report.roster.map((member) => {
            if (member.employeeKey !== employeeKey) return member;
            changedName = member.employeeName;
            const derivedDefault = !member.isTrainee;
            return {
              ...member,
              eligible,
              overridden: eligible !== derivedDefault,
              manuallyAdjusted: true,
            };
          });
          const entry: RosterChangeEntry = {
            type: 'eligibility_changed',
            employeeKey,
            employeeName: changedName,
            by,
            at: nowIso(),
            reason: eligible ? 'Included in the commission split.' : 'Excluded from the commission split.',
          };
          return { ...report, roster, rosterChangeLog: [...report.rosterChangeLog, entry] };
        }),
      );
    },
    [],
  );

  const addManualCrew = React.useCallback(
    (
      reportKey: string,
      name: string,
      positionTitle: string,
      employeeId: string,
      by: string,
      reason: string,
    ): string | null => {
      const trimmed = name.trim();
      if (trimmed.length === 0) return 'Enter a name.';
      const key = buildEmployeeKey(employeeId.trim(), trimmed);

      const report = reports.find((item) => item.reportKey === reportKey);
      if (report != null && report.roster.some((member) => member.employeeKey === key)) {
        return `${trimmed} is already on this roster.`;
      }

      setReports((current) =>
        current.map((item) => {
          if (item.reportKey !== reportKey) return item;
          if (item.roster.some((member) => member.employeeKey === key)) return item;
          const member: RosterMember = {
            employeeKey: key,
            employeeId: employeeId.trim(),
            employeeName: trimmed,
            role: positionTitle.trim().length > 0 ? positionTitle.trim() : 'Crew',
            positionTitle: positionTitle.trim().length > 0 ? positionTitle.trim() : 'Crew',
            position: 'Crew',
            isCaptain: false,
            isTrainee: false,
            eligible: true,
            overridden: false,
            manual: true,
            manuallyAdjusted: true,
            startTime: '',
            endTime: '',
            homebaseShiftId: '',
          };
          const entry: RosterChangeEntry = {
            type: 'added',
            employeeKey: key,
            employeeName: trimmed,
            by,
            at: nowIso(),
            reason: reason.trim().length > 0 ? reason.trim() : 'Added by admin.',
          };
          return { ...item, roster: [...item.roster, member], rosterChangeLog: [...item.rosterChangeLog, entry] };
        }),
      );
      return null;
    },
    [reports],
  );

  const removeManualCrew = React.useCallback(
    (reportKey: string, employeeKey: string, by: string, reason: string) => {
      setReports((current) =>
        current.map((report) => {
          if (report.reportKey !== reportKey) return report;
          const removed = report.roster.find((member) => member.employeeKey === employeeKey);
          if (removed == null) return report;
          const entry: RosterChangeEntry = {
            type: 'removed',
            employeeKey,
            employeeName: removed.employeeName,
            by,
            at: nowIso(),
            reason: reason.trim().length > 0 ? reason.trim() : 'Removed by admin.',
          };
          return {
            ...report,
            roster: report.roster.filter((member) => member.employeeKey !== employeeKey),
            rosterChangeLog: [...report.rosterChangeLog, entry],
          };
        }),
      );
    },
    [],
  );

  /**
   * Confirms the roster exactly as reviewed: de-duplicates by employee key,
   * recomputes the eligible count, locks the roster, and records who confirmed
   * it and when. The confirmed roster is what commission and tip math uses from
   * this point on.
   */
  const confirmCrew = React.useCallback(
    async (reportKey: string, by: string): Promise<string | null> => {
      const report = reports.find((item) => item.reportKey === reportKey);
      if (report == null) return 'Report not found.';

      const seen = new Set<string>();
      const deduped: RosterMember[] = [];
      for (const member of report.roster) {
        if (seen.has(member.employeeKey)) continue;
        seen.add(member.employeeKey);
        deduped.push(member);
      }

      const confirmedReport: CommissionReport = {
        ...report,
        roster: deduped,
        crewConfirmed: true,
        confirmedBy: by,
        confirmedAt: nowIso(),
        rosterChangeLog: [
          ...report.rosterChangeLog,
          {
            type: 'auto_fill',
            employeeKey: '',
            employeeName: '',
            by,
            at: nowIso(),
            reason: `Crew confirmed for ${report.boat} — ${report.trip}.`,
          },
        ],
      };

      try {
        const result = await saveCommissionReport(confirmedReport, confirmedReport.status, by);
        setReports((current) =>
          current.map((item) =>
            item.reportKey === reportKey
              ? {
                  ...confirmedReport,
                  nodeId: result.nodeId,
                  lastUpdated: result.lastUpdated,
                  lastUpdatedBy: by,
                }
              : item,
          ),
        );
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Could not save the confirmed crew.';
      }
    },
    [reports],
  );

  /** Administrator-only: unlocks a confirmed roster for correction. Logged in the audit history. */
  const unlockConfirmedCrew = React.useCallback((reportKey: string, by: string, reason: string) => {
    setReports((current) =>
      current.map((report) => {
        if (report.reportKey !== reportKey) return report;
        const entry: RosterChangeEntry = {
          type: 'unlocked',
          employeeKey: '',
          employeeName: '',
          by,
          at: nowIso(),
          reason: reason.trim().length > 0 ? reason.trim() : 'Confirmed roster unlocked by administrator.',
        };
        return {
          ...report,
          crewConfirmed: false,
          rosterChangeLog: [...report.rosterChangeLog, entry],
        };
      }),
    );
  }, []);

  const saveReport = React.useCallback(
    async (reportKey: string, status: CommissionReportStatus, by: string): Promise<string | null> => {
      const report = reports.find((item) => item.reportKey === reportKey);
      if (report == null) return 'Report not found.';
      try {
        const result = await saveCommissionReport(report, status, by);
        setReports((current) =>
          current.map((item) =>
            item.reportKey === reportKey
              ? {
                  ...item,
                  nodeId: result.nodeId,
                  status: result.status,
                  lastUpdated: result.lastUpdated,
                  lastUpdatedBy: by,
                }
              : item,
          ),
        );
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Save failed.';
      }
    },
    [reports],
  );

  const classifyItem = React.useCallback(
    async (
      entry: SquareCatalogEntry,
      commissionClass: SquareItemMapping['commissionClass'],
    ): Promise<string | null> => {
      try {
        const existing = mappings.find((mapping) => mapping.squareObjectId === entry.id) ?? null;
        const next: SquareItemMapping = {
          nodeId: existing?.nodeId ?? null,
          squareObjectId: entry.id,
          objectType: entry.objectType,
          name: entry.name,
          commissionClass,
          assignedBy: existing?.assignedBy ?? '',
          assignedOn: existing?.assignedOn ?? '',
          notes: existing?.notes ?? '',
        };
        await saveSquareItemMapping(next, 'Manager View');
        setMappings((current) => {
          const others = current.filter((mapping) => mapping.squareObjectId !== entry.id);
          return [...others, { ...next, assignedBy: 'Manager View', assignedOn: nowIso() }];
        });
        return null;
      } catch (err) {
        return err instanceof Error ? err.message : 'Could not save that classification.';
      }
    },
    [mappings],
  );

  return {
    loading,
    loadError,
    today,
    captainsToday,
    reports,
    mappings,
    catalog,
    catalogError,
    catalogLoading,
    ...squareImport,
    reload,
    loadCatalog,
    assignmentsForCaptain,
    openOrCreateReport,
    autoFillAgain,
    setRosterEligibility,
    addManualCrew,
    removeManualCrew,
    confirmCrew,
    unlockConfirmedCrew,
    saveReport,
    classifyItem,
  };
}
