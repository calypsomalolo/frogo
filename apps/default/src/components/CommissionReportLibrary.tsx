/**
 * Commission Report Library — read-only payroll reporting over saved commission reports.
 *
 * Reads every saved report through `loadSavedReports()` (the canonical commission
 * cloud reader) and never writes. Every dollar shown is the frozen amount already
 * saved on each report row: retail pool, wetsuit pool, credit-card tips and the
 * eligible-staff count, divided back out per employee without touching current
 * rates, formulas, approval, crew assignment or the Square integration.
 *
 * The operational Commission Reports screen and this library are separate surfaces;
 * this file only reads.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  ChevronRight,
  Download,
  FileText,
  Printer,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { loadSavedReports, loadSavedReportTotals, type SavedReportTotals } from '@/lib/commissionCloud';
import {
  eligibleMembers,
  money,
  formatMoney,
  type CommissionReport,
} from '@/lib/commissionCore';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import { KAHIKOLU_COMPANY_NAME } from '@/lib/complianceFinalization';


/* ── Palette, matched to the Maintenance section ── */
const INK = '#17212B';
const MUTED = '#52606D';
const HAIRLINE = '#DDE3EA';
const FILL = '#F5F8FB';
const GREEN = '#2E7D4F';
const GREEN_SHADE = '#21603B';
const BLUE = '#1F6FB2';
const ORANGE = '#DE7C10';
const SLATE = '#3F5C7A';

type ApprovalFilter = 'approved' | 'all';

interface Filters {
  selectedEmployees: string[];
  allEmployees: boolean;
  vessels: string[];
  tripTypes: string[];
  approval: ApprovalFilter;
  fromDate: string;
  toDate: string;
}

interface EmployeeAgg {
  employeeKey: string;
  employeeName: string;
  positionTitles: string[];
  trips: number;
  retailCommission: number;
  wetsuitCommission: number;
  otherCommission: number;
  totalCommission: number;
  creditCardTips: number;
  combined: number;
  lines: EarningsLine[];
}

interface EarningsLine {
  reportKey: string;
  date: string;
  boat: string;
  trip: string;
  status: string;
  retailCommission: number;
  wetsuitCommission: number;
  otherCommission: number;
  totalCommission: number;
  creditCardTips: number;
  combined: number;
}

type ReportFormat =
  | 'consolidated'
  | 'individual'
  | 'vessel'
  | 'tripType'
  | 'daily';

const FORMAT_LABELS: Record<ReportFormat, string> = {
  consolidated: 'Consolidated Employee Payroll Summary',
  individual: 'Individual Employee Earnings Report',
  vessel: 'Vessel Commission Report',
  tripType: 'Trip Type Commission Report',
  daily: 'Detailed Daily Earnings Report',
};

const QUICK_RANGES: Array<{ id: string; label: string }> = [
  { id: 'today', label: 'Today' },
  { id: 'yesterday', label: 'Yesterday' },
  { id: 'this-week', label: 'This Week' },
  { id: 'last-week', label: 'Last Week' },
  { id: 'current-pay', label: 'Current Pay Period' },
  { id: 'previous-pay', label: 'Previous Pay Period' },
  { id: 'this-month', label: 'This Month' },
  { id: 'last-month', label: 'Last Month' },
  { id: 'ytd', label: 'Year to Date' },
  { id: 'custom', label: 'Custom Date Range' },
];

/* ── Hawaii-local date helpers ── */

function hstNow(): Date {
  // Pacific/Honolulu has no DST, so a fixed -10:00 offset is exact year-round.
  return new Date(Date.now() - 10 * 60 * 60 * 1000);
}

/** `YYYY-MM-DD` for a given moment shifted into HST. */
function hstDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function shiftDays(base: Date, days: number): Date {
  const next = new Date(base.getTime());
  next.setUTCDate(next.getUTCDate() + days);
  return next;
}

function mondayOf(base: Date): Date {
  const d = new Date(base.getTime());
  const day = d.getUTCDay(); // 0 Sun .. 6 Sat
  const offset = day === 0 ? -6 : 1 - day;
  d.setUTCDate(d.getUTCDate() + offset);
  return d;
}

/** Two-week payroll cycle anchored to the owner's Nov 21-Dec 4, 2026 HST period. */
function currentPayPeriod(base: Date): { from: string; to: string } {
  const anchor = new Date(Date.UTC(2026, 10, 21));
  const today = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate()));
  const elapsedDays = Math.floor((today.getTime() - anchor.getTime()) / 86400000);
  const from = shiftDays(anchor, Math.floor(elapsedDays / 14) * 14);
  return { from: hstDate(from), to: hstDate(shiftDays(from, 13)) };
}

function previousPayPeriod(base: Date): { from: string; to: string } {
  const current = currentPayPeriod(base);
  const from = shiftDays(new Date(`${current.from}T00:00:00Z`), -14);
  return { from: hstDate(from), to: hstDate(shiftDays(from, 13)) };
}

function monthRange(base: Date, offsetMonths: number): { from: string; to: string } {
  const first = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offsetMonths, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + offsetMonths + 1, 0));
  return { from: hstDate(first), to: hstDate(last) };
}

function yearToDate(base: Date): { from: string; to: string } {
  const first = new Date(Date.UTC(base.getUTCFullYear(), 0, 1));
  return { from: hstDate(first), to: hstDate(base) };
}

/* ── Money formatting for CSV (bare numbers) ── */

const csvMoney = (value: number): string => value.toFixed(2);
const csvText = (value: string): string =>
  /[",\n]/.test(value) ? `"${value.replace(/"/g, '""')}"` : value;

/* ── Component ── */

export interface CommissionReportLibraryProps {
  onClose: () => void;
  onBack?: () => void;
}

export function CommissionReportLibrary({ onClose, onBack }: CommissionReportLibraryProps): React.ReactElement {
  const [reports, setReports] = useState<CommissionReport[]>([]);
  const [savedTotals, setSavedTotals] = useState<Map<string, SavedReportTotals>>(new Map());
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({
    selectedEmployees: [],
    allEmployees: true,
    vessels: [],
    tripTypes: [],
    approval: 'approved',
    fromDate: currentPayPeriod(hstNow()).from,
    toDate: currentPayPeriod(hstNow()).to,
  });
  const [format, setFormat] = useState<ReportFormat>('consolidated');
  const [sortKey, setSortKey] = useState<'employee' | 'vessel' | 'trip' | 'date' | 'total'>('total');
  const [sortAsc, setSortAsc] = useState(false);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [generatedAt, setGeneratedAt] = useState<string | null>(null);
  // Column controls: which optional columns the on-screen table and CSV include.
  const [showColumns, setShowColumns] = useState({
    trips: true,
    retail: true,
    wetsuit: true,
    other: false,
    commission: true,
    tips: true,
    combined: true,
  });

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setLoadError(null);
    Promise.all([loadSavedReports(), loadSavedReportTotals()])
      .then(([reportMap, totalsMap]) => {
        if (!alive) return;
        const list = Array.from(reportMap.values()).sort((a, b) =>
          a.date === b.date ? a.boat.localeCompare(b.boat) : b.date.localeCompare(a.date),
        );
        setReports(list);
        setSavedTotals(totalsMap);
      })
      .catch((error: unknown) => {
        if (!alive) return;
        setLoadError(error instanceof Error ? error.message : 'Could not load commission reports.');
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, []);

  const allEmployees = useMemo(() => {
    const names = new Map<string, string>();
    for (const report of reports) {
      for (const member of eligibleMembers(report.roster)) {
        if (!names.has(member.employeeKey)) names.set(member.employeeKey, member.employeeName);
      }
    }
    return Array.from(names.entries()).map(([employeeKey, employeeName]) => ({ employeeKey, employeeName })).sort((a, b) => a.employeeName.localeCompare(b.employeeName));
  }, [reports]);

  const allVessels = useMemo(() => {
    const set = new Set<string>();
    for (const report of reports) if (report.boat) set.add(report.boat);
    return Array.from(set).sort();
  }, [reports]);

  const allTripTypes = useMemo(() => {
    const set = new Set<string>();
    for (const report of reports) if (report.trip) set.add(report.trip);
    return Array.from(set).sort();
  }, [reports]);

  const toggle = (list: string[], value: string): string[] =>
    list.includes(value) ? list.filter((item) => item !== value) : [...list, value];

  const applyQuickRange = useCallback((id: string) => {
    const base = hstNow();
    let range: { from: string; to: string } | null = null;
    switch (id) {
      case 'today':
        range = { from: hstDate(base), to: hstDate(base) };
        break;
      case 'yesterday': {
        const y = shiftDays(base, -1);
        range = { from: hstDate(y), to: hstDate(y) };
        break;
      }
      case 'this-week': {
        const mon = mondayOf(base);
        range = { from: hstDate(mon), to: hstDate(shiftDays(mon, 6)) };
        break;
      }
      case 'last-week': {
        const mon = mondayOf(base);
        const prevMon = shiftDays(mon, -7);
        range = { from: hstDate(prevMon), to: hstDate(shiftDays(prevMon, 6)) };
        break;
      }
      case 'current-pay':
        range = currentPayPeriod(base);
        break;
      case 'previous-pay':
        range = previousPayPeriod(base);
        break;
      case 'this-month':
        range = monthRange(base, 0);
        break;
      case 'last-month':
        range = monthRange(base, -1);
        break;
      case 'ytd':
        range = yearToDate(base);
        break;
      default:
        break;
    }
    if (range != null) {
      setFilters((prev) => ({ ...prev, fromDate: range!.from, toDate: range!.to }));
    }
  }, []);

  const resetFilters = () => {
    setSearch('');
    setFilters({
      selectedEmployees: [],
      allEmployees: true,
      vessels: [],
      tripTypes: [],
      approval: 'approved',
      fromDate: '',
      toDate: '',
    });
  };

  /** Branded name given a raw employee name from the roster. */
  const employeeDisplayName = (name: string): string =>
    name.split('—')[0].trim() || name;

  const baseFilteredReports = useMemo(() => {
    const q = search.trim().toLowerCase();
    const selectedSet = new Set(filters.selectedEmployees);
    const vesselSet = new Set(filters.vessels);
    const tripSet = new Set(filters.tripTypes);

    return reports.filter((report) => {
      const date = report.date.slice(0, 10);
      if (filters.fromDate && date < filters.fromDate) return false;
      if (filters.toDate && date > filters.toDate) return false;

      const rosterNames = report.roster.map((m) => m.employeeName.trim().toLowerCase());
      const titleText = `${report.boat} ${report.trip} ${rosterNames.join(' ')}`.toLowerCase();

      if (q && !titleText.includes(q)) return false;

      if (!filters.allEmployees || selectedSet.size > 0) {
        if (report.roster.every((m) => !selectedSet.has(m.employeeKey))) return false;
      }

      if (vesselSet.size > 0 && !vesselSet.has(report.boat)) return false;
      if (tripSet.size > 0 && !tripSet.has(report.trip)) return false;

      return true;
    });
  }, [reports, search, filters]);

  const filteredReports = useMemo(
    () =>
      filters.approval === 'approved'
        ? baseFilteredReports.filter((r) => r.status === 'Approved')
        : baseFilteredReports,
    [baseFilteredReports, filters.approval],
  );

  const unapprovedCount = useMemo(
    () => baseFilteredReports.filter((r) => r.status !== 'Approved').length,
    [baseFilteredReports],
  );

  const employeeAggregates = useMemo(() => {
    const map = new Map<string, EmployeeAgg>();
    const selectedSet = new Set(filters.selectedEmployees);
    const restrictingEmployees = !filters.allEmployees || selectedSet.size > 0;

    for (const report of filteredReports) {
      // Restrict to the selected identities only; in "all employees" mode every
      // eligible member on a matching report contributes.
      const eligible = eligibleMembers(report.roster).filter(
        (m) => !restrictingEmployees || selectedSet.has(m.employeeKey),
      );
      if (eligible.length === 0) continue;

      const totals = savedTotals.get(report.reportKey);
      // The fallback divisor must be the FULL eligible roster, never the selected
      // subset: a saved report's pool/tip split happens once across everyone who
      // worked the trip, so filtering to a few employees must not inflate their
      // per-person share by dividing the whole pool over fewer people.
      const fullEligibleCount = eligibleMembers(report.roster).length;
      const creditCardTips = money(report.sales.creditCardTips);

      // Frozen saved amounts take precedence over any rate-based reconstruction.
      // Report rows that never saved pools fall back to the saved tip share and a
      // zero commission rather than inventing a number from current rates.
      let retailPer: number;
      let wetsuitPer: number;
      if (totals && (totals.retailPool !== 0 || totals.wetsuitPool !== 0)) {
        const retailPool = totals.retailPool;
        const wetsuitPool = totals.wetsuitPool;
        const savedCommissionPer = totals.commissionPerEligible ?? money((retailPool + wetsuitPool) / fullEligibleCount);
        const poolTotal = retailPool + wetsuitPool;
        const retailRatio = poolTotal > 0 ? retailPool / poolTotal : 0;
        retailPer = money(savedCommissionPer * retailRatio);
        wetsuitPer = money(savedCommissionPer - retailPer);
      } else if (totals?.commissionPerEligible != null) {
        retailPer = money(totals.commissionPerEligible);
        wetsuitPer = 0;
      } else {
        retailPer = 0;
        wetsuitPer = 0;
      }
      const tipPer = totals?.tipSharePerEligible != null
        ? money(totals.tipSharePerEligible)
        : money(fullEligibleCount > 0 ? creditCardTips / fullEligibleCount : 0);
      const commPer = money(retailPer + wetsuitPer);
      const combinedPer = money(commPer + tipPer);

      for (const member of eligible) {
        let agg = map.get(member.employeeKey);
        if (agg == null) {
          agg = {
            employeeKey: member.employeeKey,
            employeeName: employeeDisplayName(member.employeeName),
            positionTitles: [],
            trips: 0,
            retailCommission: 0,
            wetsuitCommission: 0,
            otherCommission: 0,
            totalCommission: 0,
            creditCardTips: 0,
            combined: 0,
            lines: [],
          };
          map.set(member.employeeKey, agg);
        }
        if (!agg.positionTitles.includes(member.positionTitle)) agg.positionTitles.push(member.positionTitle);
        agg.trips += 1;
        agg.retailCommission = money(agg.retailCommission + retailPer);
        agg.wetsuitCommission = money(agg.wetsuitCommission + wetsuitPer);
        agg.otherCommission = money(agg.otherCommission);
        agg.totalCommission = money(agg.totalCommission + commPer);
        agg.creditCardTips = money(agg.creditCardTips + tipPer);
        agg.combined = money(agg.combined + combinedPer);

        agg.lines.push({
          reportKey: report.reportKey,
          date: report.date,
          boat: report.boat,
          trip: report.trip,
          status: report.status,
          retailCommission: retailPer,
          wetsuitCommission: wetsuitPer,
          otherCommission: 0,
          totalCommission: commPer,
          creditCardTips: tipPer,
          combined: combinedPer,
        });
      }
    }

    const list = Array.from(map.values());
    for (const agg of list) {
      agg.lines.sort((a, b) => (a.date === b.date ? a.trip.localeCompare(b.trip) : a.date.localeCompare(b.date)));
    }
    return list;
  }, [filteredReports, savedTotals, filters.selectedEmployees, filters.allEmployees]);

  const sortedAggregates = useMemo(() => {
    const list = [...employeeAggregates];
    const dir = sortAsc ? 1 : -1;
    const primaryVessel = (agg: EmployeeAgg): string => {
      const counts = new Map<string, number>();
      for (const line of agg.lines) counts.set(line.boat, (counts.get(line.boat) ?? 0) + 1);
      return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'ZZZ';
    };
    const primaryTrip = (agg: EmployeeAgg): string => {
      const counts = new Map<string, number>();
      for (const line of agg.lines) counts.set(line.trip, (counts.get(line.trip) ?? 0) + 1);
      return Array.from(counts.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'ZZZ';
    };
    const primaryDate = (agg: EmployeeAgg): string =>
      agg.lines.length > 0 ? agg.lines[agg.lines.length - 1].date : '9999-12-31';

    list.sort((a, b) => {
      switch (sortKey) {
        case 'employee':
          return a.employeeName.localeCompare(b.employeeName) * dir;
        case 'vessel':
          return primaryVessel(a).localeCompare(primaryVessel(b)) * dir;
        case 'trip':
          return primaryTrip(a).localeCompare(primaryTrip(b)) * dir;
        case 'date':
          return primaryDate(a).localeCompare(primaryDate(b)) * dir;
        case 'total':
          return (a.combined - b.combined) * dir;
        default:
          return a.employeeName.localeCompare(b.employeeName) * dir;
      }
    });
    return list;
  }, [employeeAggregates, sortKey, sortAsc]);

  const grandTotals = useMemo(() => {
    let commissions = 0;
    let tips = 0;
    let combined = 0;
    for (const agg of employeeAggregates) {
      commissions = money(commissions + agg.totalCommission);
      tips = money(tips + agg.creditCardTips);
      combined = money(combined + agg.combined);
    }
    return {
      employees: employeeAggregates.length,
      commissions,
      tips,
      combined,
    };
  }, [employeeAggregates]);

  const periodLabel = useMemo(() => {
    const from = filters.fromDate;
    const to = filters.toDate;
    if (from && to) return from === to ? from : `${from} to ${to}`;
    if (from) return `From ${from}`;
    if (to) return `Through ${to}`;
    return 'All dates';
  }, [filters.fromDate, filters.toDate]);

  const filterSummary = useMemo(() => {
    const parts: string[] = [];
    if (!filters.allEmployees || filters.selectedEmployees.length > 0) {
      parts.push(filters.selectedEmployees.length > 0 ? `${filters.selectedEmployees.length} employee(s)` : 'Selected employees');
    } else {
      parts.push('All employees');
    }
    parts.push(filters.vessels.length > 0 ? `Vessels: ${filters.vessels.join(', ')}` : 'All vessels');
    parts.push(filters.tripTypes.length > 0 ? `Trips: ${filters.tripTypes.join(', ')}` : 'All trip types');
    parts.push(filters.approval === 'approved' ? 'Approved only' : 'All statuses');
    return parts.join(' · ');
  }, [filters]);

  const generatedDate = generatedAt ?? hstDate(hstNow());

  const generateReport = () => {
    setGeneratedAt(hstDate(hstNow()));
  };

  const downloadCsv = () => {
    const rows: string[][] = [];
    rows.push(['Kahikolu LTD — Commission Payroll Report']);
    rows.push(['Report Format', FORMAT_LABELS[format]]);
    rows.push(['Period', periodLabel]);
    rows.push(['Filters', filterSummary]);
    rows.push(['Generated', generatedDate]);
    rows.push([]);

    // Column list shared by the table and the export, in display order.
    // Each entry: [enabled flag, header, value getter].
    const columns: Array<[boolean, string, (agg: EmployeeAgg) => string]> = [
      [showColumns.trips, 'Trips', (a) => String(a.trips)],
      [showColumns.retail, 'Retail Commission', (a) => csvMoney(a.retailCommission)],
      [showColumns.wetsuit, 'Wetsuit Commission', (a) => csvMoney(a.wetsuitCommission)],
      [showColumns.other, 'Other Commission', (a) => csvMoney(a.otherCommission)],
      [showColumns.commission, 'Total Commission', (a) => csvMoney(a.totalCommission)],
      [showColumns.tips, 'Credit Card Tips', (a) => csvMoney(a.creditCardTips)],
      [showColumns.combined, 'Combined Earnings', (a) => csvMoney(a.combined)],
    ];
    const enabledColumns = columns.filter(([on]) => on);

    const detailColumns: Array<[string, (l: EarningsLine) => string]> = [
      ['Date', (l) => l.date],
      ['Vessel', (l) => l.boat],
      ['Trip Type', (l) => l.trip],
      ['Status', (l) => l.status],
      ['Retail Commission', (l) => csvMoney(l.retailCommission)],
      ['Wetsuit Commission', (l) => csvMoney(l.wetsuitCommission)],
      ['Other Commission', (l) => csvMoney(l.otherCommission)],
      ['Total Commission', (l) => csvMoney(l.totalCommission)],
      ['Credit Card Tips', (l) => csvMoney(l.creditCardTips)],
      ['Combined Earnings', (l) => csvMoney(l.combined)],
    ];

    if (format === 'daily') {
      rows.push(['Employee', ...detailColumns.map(([h]) => h)]);
      for (const agg of sortedAggregates) {
        for (const line of agg.lines) {
          rows.push([agg.employeeName, ...detailColumns.map(([, get]) => get(line))]);
        }
      }
    } else if (format === 'vessel' || format === 'tripType') {
      const groups = new Map<string, EmployeeAgg[]>();
      for (const agg of sortedAggregates) {
        // Group by the employee's dominant vessel (or trip) across their lines.
        const keyOf = (a: EmployeeAgg): string => {
          const counts = new Map<string, number>();
          for (const l of a.lines) {
            const k = format === 'vessel' ? l.boat : l.trip;
            counts.set(k, (counts.get(k) ?? 0) + 1);
          }
          return Array.from(counts.entries()).sort((x, y) => y[1] - x[1])[0]?.[0] ?? 'Other';
        };
        const key = keyOf(agg);
        const bucket = groups.get(key) ?? [];
        bucket.push(agg);
        groups.set(key, bucket);
      }
      const groupHeader = format === 'vessel' ? 'Vessel' : 'Trip Type';
      for (const [groupName, members] of Array.from(groups.entries()).sort(([a], [b]) => a.localeCompare(b))) {
        rows.push([`${groupHeader}: ${groupName}`]);
        rows.push(['Employee', ...enabledColumns.map(([, h]) => h)]);
        for (const agg of members) {
          rows.push([agg.employeeName, ...enabledColumns.map(([, get]) => get(agg))]);
        }
        const gComm = members.reduce((s, m) => money(s + m.totalCommission), 0);
        const gTips = members.reduce((s, m) => money(s + m.creditCardTips), 0);
        rows.push([`${groupName} subtotal`, '', '', '', '', csvMoney(gComm), csvMoney(gTips), csvMoney(money(gComm + gTips))]);
        rows.push([]);
      }
    } else {
      rows.push(['Employee', ...enabledColumns.map(([, h]) => h)]);
      for (const agg of sortedAggregates) {
        rows.push([agg.employeeName, ...enabledColumns.map(([, get]) => get(agg))]);
      }
    }

    rows.push([]);
    rows.push(['Grand Totals', `Employees: ${grandTotals.employees}`, 'Commissions:', csvMoney(grandTotals.commissions), 'Tips:', csvMoney(grandTotals.tips), 'Combined:', csvMoney(grandTotals.combined)]);

    const csv = rows.map((row) => row.map(csvText).join(',')).join('\n');
    const blob = new Blob([`\uFEFF${csv}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `commission-${FORMAT_LABELS[format].toLowerCase().replace(/[^a-z0-9]+/g, '-')}-${generatedDate}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const printReport = () => {
    const before = window.document.title;
    window.document.title = 'Kahikolu LTD Commission Report';
    window.print();
    window.document.title = before;
  };

  return (
    <div className="commission-library fixed inset-0 z-[9990] flex flex-col bg-white" style={{ color: INK, colorScheme: 'light' }}>
      {/* Print-only Kahikolu letterhead */}
      <header className="print-only hidden">
        <p style={{ fontSize: 20, fontWeight: 800, color: INK }}>{KAHIKOLU_COMPANY_NAME}</p>
        <p style={{ fontSize: 12, fontWeight: 600, color: MUTED }}>Commission Payroll Report · {FORMAT_LABELS[format]}</p>
        <p style={{ fontSize: 11, fontWeight: 600, color: MUTED }}>
          Period: {periodLabel} · {filterSummary} · Generated {generatedDate}
        </p>
      </header>
      <header className="no-print flex shrink-0 items-center justify-between border-b px-4 py-3.5" style={{ background: MAINTENANCE_NAVY, borderColor: HAIRLINE }}>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={onBack ?? onClose}
            aria-label="Back"
            className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
          >
            <ArrowLeft size={20} aria-hidden />
          </button>
          <div className="flex items-center gap-2">
            <FileText size={18} className="text-white/90" aria-hidden />
            <div>
              <p className="text-[15px] font-black tracking-tight text-white">Commission Report Library</p>
              <p className="text-[11px] font-semibold text-white/70">Payroll reporting · read-only</p>
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex min-h-11 min-w-11 items-center justify-center rounded-xl text-white/85 transition-colors hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/60"
        >
          <X size={20} aria-hidden />
        </button>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <main className="mx-auto w-full max-w-[430px] px-4 pb-16 pt-4 md:max-w-[960px]">
          {loading ? (
            <div className="space-y-3 py-6">
              <div className="h-24 animate-pulse rounded-2xl" style={{ background: FILL }} />
              <div className="h-40 animate-pulse rounded-2xl" style={{ background: FILL }} />
            </div>
          ) : loadError ? (
            <div className="rounded-2xl border border-red-200 bg-red-50 px-4 py-5 text-center">
              <p className="text-[15px] font-black text-red-800">Couldn't load reports</p>
              <p className="mt-1 text-[13px] font-semibold text-red-700">{loadError}</p>
              <button
                type="button"
                onClick={onClose}
                className="mt-4 min-h-11 rounded-xl px-5 text-[14px] font-black text-white"
                style={{ background: MAINTENANCE_NAVY }}
              >
                Back
              </button>
            </div>
          ) : (
            <>
              {/* Search + filters */}
              <section aria-label="Search and filters" className="no-print rounded-2xl border p-3.5" style={{ background: '#FFFFFF', borderColor: HAIRLINE }}>
                <div className="relative">
                  <Search size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2" style={{ color: MUTED }} aria-hidden />
                  <input
                    type="search"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    placeholder="Search employee, vessel or trip"
                    className="min-h-11 w-full rounded-xl border pl-9 pr-3 text-[14px] font-semibold focus:outline-none focus:ring-2"
                    style={{ borderColor: HAIRLINE, color: INK, background: FILL }}
                  />
                </div>

                {/* Quick date ranges */}
                <div className="mt-3 flex flex-wrap gap-1.5">
                  {QUICK_RANGES.map((range) => (
                    <button
                      key={range.id}
                      type="button"
                      onClick={() => applyQuickRange(range.id)}
                      className="min-h-9 rounded-full border px-3 text-[12px] font-bold transition-colors"
                      style={{ borderColor: HAIRLINE, color: INK, background: '#FFFFFF' }}
                    >
                      {range.label}
                    </button>
                  ))}
                </div>

                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <label className="block">
                    <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>From date</span>
                    <input
                      type="date"
                      value={filters.fromDate}
                      onChange={(e) => setFilters((prev) => ({ ...prev, fromDate: e.target.value }))}
                      className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] font-semibold"
                      style={{ borderColor: HAIRLINE, color: INK, background: '#FFFFFF' }}
                    />
                  </label>
                  <label className="block">
                    <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>To date</span>
                    <input
                      type="date"
                      value={filters.toDate}
                      onChange={(e) => setFilters((prev) => ({ ...prev, toDate: e.target.value }))}
                      className="mt-1 min-h-11 w-full rounded-xl border px-3 text-[14px] font-semibold"
                      style={{ borderColor: HAIRLINE, color: INK, background: '#FFFFFF' }}
                    />
                  </label>
                </div>

                <details className="mt-3 rounded-xl border" style={{ borderColor: HAIRLINE }}>
                  <summary className="flex min-h-11 cursor-pointer list-none items-center gap-2 px-3 text-[13px] font-extrabold" style={{ color: INK }}>
                    <SlidersHorizontal size={15} aria-hidden /> More filters
                  </summary>
                  <div className="space-y-3 border-t px-3 pb-3 pt-2.5" style={{ borderColor: FILL }}>
                    {/* Approval status */}
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>Approval status</span>
                      <div className="mt-1.5 flex gap-1.5">
                        {([
                          { id: 'approved', label: 'Approved only' },
                          { id: 'all', label: 'Include unapproved' },
                        ] as const).map((opt) => (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setFilters((prev) => ({ ...prev, approval: opt.id }))}
                            className="min-h-10 rounded-lg border px-3 text-[12px] font-bold"
                            style={{
                              borderColor: filters.approval === opt.id ? GREEN : HAIRLINE,
                              background: filters.approval === opt.id ? '#E8F4EC' : '#FFFFFF',
                              color: filters.approval === opt.id ? GREEN_SHADE : MUTED,
                            }}
                          >
                            {opt.label}
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Employees */}
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>Employees</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => setFilters((prev) => ({ ...prev, allEmployees: true, selectedEmployees: [] }))}
                          className="min-h-9 rounded-lg border px-3 text-[12px] font-bold"
                          style={{ borderColor: filters.allEmployees ? GREEN : HAIRLINE, background: filters.allEmployees ? '#E8F4EC' : '#FFFFFF', color: filters.allEmployees ? GREEN_SHADE : MUTED }}
                        >
                          All employees
                        </button>
                        {allEmployees.map((emp) => {
                          const active = !filters.allEmployees && filters.selectedEmployees.includes(emp.employeeKey);
                          return (
                            <button
                              key={emp.employeeKey}
                              type="button"
                              onClick={() => setFilters((prev) => ({ ...prev, allEmployees: false, selectedEmployees: toggle(prev.selectedEmployees, emp.employeeKey) }))}
                              className="min-h-9 rounded-lg border px-3 text-[12px] font-bold"
                              style={{ borderColor: active ? GREEN : HAIRLINE, background: active ? '#E8F4EC' : '#FFFFFF', color: active ? GREEN_SHADE : MUTED }}
                            >
                              {emp.employeeName}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Vessels */}
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>Vessels</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {allVessels.map((vessel) => {
                          const active = filters.vessels.includes(vessel);
                          return (
                            <button
                              key={vessel}
                              type="button"
                              onClick={() => setFilters((prev) => ({ ...prev, vessels: toggle(prev.vessels, vessel) }))}
                              className="min-h-9 rounded-lg border px-3 text-[12px] font-bold"
                              style={{ borderColor: active ? BLUE : HAIRLINE, background: active ? '#E8F1FA' : '#FFFFFF', color: active ? '#16568B' : MUTED }}
                            >
                              {vessel}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Trip types */}
                    <div>
                      <span className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>Trip types</span>
                      <div className="mt-1.5 flex flex-wrap gap-1.5">
                        {allTripTypes.map((trip) => {
                          const active = filters.tripTypes.includes(trip);
                          return (
                            <button
                              key={trip}
                              type="button"
                              onClick={() => setFilters((prev) => ({ ...prev, tripTypes: toggle(prev.tripTypes, trip) }))}
                              className="min-h-9 rounded-lg border px-3 text-[12px] font-bold"
                              style={{ borderColor: active ? ORANGE : HAIRLINE, background: active ? '#FDF0DE' : '#FFFFFF', color: active ? '#B3610A' : MUTED }}
                            >
                              {trip}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={resetFilters}
                      className="min-h-11 w-full rounded-xl text-[13px] font-black text-white"
                      style={{ background: SLATE }}
                    >
                      Reset filters
                    </button>
                  </div>
                </details>
              </section>

              {/* Report controls */}
              <section aria-label="Report actions" className="no-print mt-4 flex flex-wrap items-center gap-2">
                <label className="min-w-0 flex-1">
                  <span className="sr-only">Report format</span>
                  <select
                    value={format}
                    onChange={(e) => setFormat(e.target.value as ReportFormat)}
                    className="min-h-11 w-full rounded-xl border px-3 text-[13px] font-bold"
                    style={{ borderColor: HAIRLINE, color: INK, background: '#FFFFFF' }}
                  >
                    {(Object.keys(FORMAT_LABELS) as ReportFormat[]).map((key) => (
                      <option key={key} value={key}>{FORMAT_LABELS[key]}</option>
                    ))}
                  </select>
                </label>
                <button
                  type="button"
                  onClick={generateReport}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-[13px] font-black text-white"
                  style={{ background: BLUE }}
                >
                  <FileText size={16} aria-hidden /> Generate Report
                </button>
                <button
                  type="button"
                  onClick={printReport}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-[13px] font-black text-white"
                  style={{ background: MAINTENANCE_NAVY }}
                >
                  <Printer size={16} aria-hidden /> <span className="hidden sm:inline">Print / </span>Export PDF
                </button>
                <button
                  type="button"
                  onClick={downloadCsv}
                  className="flex min-h-11 items-center gap-1.5 rounded-xl px-4 text-[13px] font-black text-white"
                  style={{ background: GREEN }}
                >
                  <Download size={16} aria-hidden /> Export CSV
                </button>
              </section>

              {/* Generate status + column controls */}
              <section aria-label="Report status" className="no-print mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3.5 py-2.5" style={{ borderColor: HAIRLINE, background: '#FFFFFF' }}>
                <p className="text-[12px] font-semibold" style={{ color: MUTED }}>
                  {generatedAt
                    ? <span><span className="font-extrabold" style={{ color: GREEN_SHADE }}>Report ready</span> · generated {generatedAt}</span>
                    : 'Live preview updates as filters change.'}
                </p>
                <details className="relative">
                  <summary className="flex min-h-9 cursor-pointer list-none items-center gap-1.5 rounded-lg border px-3 text-[12px] font-bold" style={{ borderColor: HAIRLINE, color: INK }}>
                    <SlidersHorizontal size={13} aria-hidden /> Columns
                  </summary>
                  <div className="absolute right-0 top-full z-10 mt-1 w-48 rounded-xl border bg-white p-2 shadow-lg" style={{ borderColor: HAIRLINE }}>
                    {([
                      ['trips', 'Trips'],
                      ['retail', 'Retail commission'],
                      ['wetsuit', 'Wetsuit commission'],
                      ['other', 'Other commission'],
                      ['commission', 'Total commission'],
                      ['tips', 'Credit-card tips'],
                      ['combined', 'Combined earnings'],
                    ] as const).map(([key, label]) => (
                      <label key={key} className="flex min-h-8 cursor-pointer items-center gap-2 rounded-lg px-2 text-[12px] font-semibold hover:bg-[#F5F8FB]" style={{ color: INK }}>
                        <input
                          type="checkbox"
                          checked={showColumns[key]}
                          onChange={(e) => setShowColumns((prev) => ({ ...prev, [key]: e.target.checked }))}
                          className="h-4 w-4 accent-[#2E7D4F]"
                        />
                        {label}
                      </label>
                    ))}
                  </div>
                </details>
              </section>

              {/* Grand totals */}
              <section aria-label="Payroll totals" className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                {[
                  { label: 'Total employees', value: String(grandTotals.employees) },
                  { label: 'Commissions payable', value: formatMoney(grandTotals.commissions) },
                  { label: 'Credit-card tips payable', value: formatMoney(grandTotals.tips) },
                  { label: 'Combined payable', value: formatMoney(grandTotals.combined) },
                ].map((stat) => (
                  <div key={stat.label} className="rounded-2xl border p-3" style={{ background: '#FFFFFF', borderColor: HAIRLINE }}>
                    <p className="text-[11px] font-bold uppercase tracking-wider" style={{ color: MUTED }}>{stat.label}</p>
                    <p className="mt-1 text-[20px] font-black tabular-nums" style={{ color: stat.label === 'Combined payable' ? GREEN : INK }}>{stat.value}</p>
                  </div>
                ))}
              </section>

              {/* Scope + unapproved notice */}
              <div className="mt-3 rounded-xl px-3.5 py-2.5 text-[12px] font-semibold" style={{ background: FILL, color: MUTED }}>
                <span className="font-extrabold" style={{ color: INK }}>Period:</span> {periodLabel}
                <span className="mx-1.5">·</span>
                {filterSummary}
                {filters.approval === 'approved' && unapprovedCount > 0 ? (
                  <span className="mt-1 block font-bold" style={{ color: ORANGE }}>
                    {unapprovedCount} unapproved report{unapprovedCount === 1 ? '' : 's'} excluded from payroll totals.
                  </span>
                ) : null}
              </div>

              {/* Employee table */}
              <section aria-label="Employee earnings" className="mt-4 overflow-hidden rounded-2xl border" style={{ borderColor: HAIRLINE, background: '#FFFFFF' }}>
                <div className="flex items-center justify-between gap-2 border-b px-3.5 py-2.5" style={{ borderColor: FILL }}>
                  <h2 className="text-[15px] font-black tracking-tight" style={{ color: MAINTENANCE_NAVY }}>Employee Earnings</h2>
                  <div className="flex items-center gap-1.5">
                    <label className="sr-only">Group and sort by</label>
                    <select
                      value={sortKey}
                      onChange={(e) => setSortKey(e.target.value as typeof sortKey)}
                      className="min-h-9 rounded-lg border px-2 text-[11px] font-bold"
                      style={{ borderColor: HAIRLINE, color: INK, background: '#FFFFFF' }}
                    >
                      <option value="employee">Sort by employee</option>
                      <option value="vessel">Sort by vessel</option>
                      <option value="trip">Sort by trip type</option>
                      <option value="date">Sort by operating date</option>
                      <option value="total">Sort by total earnings</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => setSortAsc((v) => !v)}
                      aria-label={sortAsc ? 'Sort ascending' : 'Sort descending'}
                      className="flex min-h-9 min-w-9 items-center justify-center gap-1 rounded-lg border px-2 text-[11px] font-bold"
                      style={{ borderColor: HAIRLINE, color: MUTED }}
                    >
                      <ArrowUpDown size={13} aria-hidden />
                    </button>
                  </div>
                </div>

                {sortedAggregates.length === 0 ? (
                  <p className="px-4 py-8 text-center text-[13px] font-semibold" style={{ color: MUTED }}>
                    No reports match these filters.
                  </p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[720px] text-left text-[13px]">
                      <thead>
                        <tr className="text-[10px] uppercase tracking-wider" style={{ color: MUTED }}>
                          <th className="px-3.5 py-2 font-extrabold">Employee</th>
                          {showColumns.trips && <th className="px-2 py-2 text-right font-extrabold">Trips</th>}
                          {showColumns.retail && <th className="px-2 py-2 text-right font-extrabold">Retail comm.</th>}
                          {showColumns.wetsuit && <th className="px-2 py-2 text-right font-extrabold">Wetsuit comm.</th>}
                          {showColumns.other && <th className="px-2 py-2 text-right font-extrabold">Other comm.</th>}
                          {showColumns.commission && <th className="px-2 py-2 text-right font-extrabold">Total comm.</th>}
                          {showColumns.tips && <th className="px-2 py-2 text-right font-extrabold">CC tips</th>}
                          {showColumns.combined && <th className="px-3.5 py-2 text-right font-extrabold">Combined</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedAggregates.map((agg) => {
                          const open = expanded === agg.employeeKey;
                          return (
                            <FragmentRow key={agg.employeeKey} agg={agg} open={open} onToggle={() => setExpanded(open ? null : agg.employeeKey)} showColumns={showColumns} />
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </section>

              {/* Print-only Kahikolu header is rendered by the browser print; the screen shows the below footnote */}
              <p className="mt-4 text-[11px] font-semibold" style={{ color: MUTED }}>
                Report reflects the saved, approved amounts shown above. Printed and exported files carry the Kahikolu LTD header, period, applied filters and generation date.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}

/* ── Expandable table row ── */

function FragmentRow({ agg, open, onToggle, showColumns }: { agg: EmployeeAgg; open: boolean; onToggle: () => void; showColumns: Record<'trips' | 'retail' | 'wetsuit' | 'other' | 'commission' | 'tips' | 'combined', boolean> }): React.ReactElement {
  const enabledCount =
    (showColumns.trips ? 1 : 0) +
    (showColumns.retail ? 1 : 0) +
    (showColumns.wetsuit ? 1 : 0) +
    (showColumns.other ? 1 : 0) +
    (showColumns.commission ? 1 : 0) +
    (showColumns.tips ? 1 : 0) +
    (showColumns.combined ? 1 : 0);
  const colSpan = 1 + enabledCount;

  return (
    <>
      <tr className="border-t" style={{ borderColor: FILL }}>
        <td className="px-3.5 py-2.5">
          <button type="button" onClick={onToggle} className="flex min-w-0 items-center gap-1.5 text-left">
            {open ? <ChevronDown size={14} style={{ color: MUTED }} aria-hidden /> : <ChevronRight size={14} style={{ color: MUTED }} aria-hidden />}
            <span className="min-w-0">
              <span className="block truncate font-bold" style={{ color: INK }}>{agg.employeeName}</span>
              <span className="block truncate text-[10px] font-semibold" style={{ color: MUTED }}>{agg.positionTitles.join(', ')}</span>
            </span>
          </button>
        </td>
        {showColumns.trips && <td className="px-2 py-2.5 text-right tabular-nums font-semibold" style={{ color: INK }}>{agg.trips}</td>}
        {showColumns.retail && <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: INK }}>{formatMoney(agg.retailCommission)}</td>}
        {showColumns.wetsuit && <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: INK }}>{formatMoney(agg.wetsuitCommission)}</td>}
        {showColumns.other && <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: MUTED }}>{agg.otherCommission === 0 ? '—' : formatMoney(agg.otherCommission)}</td>}
        {showColumns.commission && <td className="px-2 py-2.5 text-right font-bold tabular-nums" style={{ color: INK }}>{formatMoney(agg.totalCommission)}</td>}
        {showColumns.tips && <td className="px-2 py-2.5 text-right tabular-nums" style={{ color: INK }}>{formatMoney(agg.creditCardTips)}</td>}
        {showColumns.combined && <td className="px-3.5 py-2.5 text-right font-black tabular-nums" style={{ color: GREEN }}>{formatMoney(agg.combined)}</td>}
      </tr>
      {open ? (
        <tr className="border-t" style={{ borderColor: FILL, background: FILL }}>
          <td colSpan={colSpan} className="px-3.5 py-2">
            <div className="space-y-1.5 py-1">
              {agg.lines.map((line) => (
                <div key={`${line.reportKey}-${line.date}`} className="flex items-center justify-between gap-2 rounded-lg border px-2.5 py-1.5 text-[11px]" style={{ borderColor: HAIRLINE, background: '#FFFFFF' }}>
                  <span className="min-w-0">
                    <span className="block truncate font-bold" style={{ color: INK }}>{line.date} · {line.boat} · {line.trip}</span>
                    <span className="block truncate font-semibold" style={{ color: MUTED }}>
                      Comm {formatMoney(line.totalCommission)} + Tips {formatMoney(line.creditCardTips)} = {formatMoney(line.combined)}
                    </span>
                  </span>
                  <span
                    className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-black uppercase tracking-wider"
                    style={line.status === 'Approved' ? { background: '#E8F4EC', color: GREEN_SHADE } : { background: '#FDF0DE', color: '#B3610A' }}
                  >
                    {line.status}
                  </span>
                </div>
              ))}
            </div>
          </td>
        </tr>
      ) : null}
    </>
  );
}
