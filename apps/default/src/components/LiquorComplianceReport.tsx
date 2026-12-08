import * as React from 'react';
import { useCallback, useEffect, useState } from 'react';
import {
  computeLiquorReport,
  type LiquorComplianceReport,
  type ReportPeriod,
} from '@/lib/inventoryCompliance';

/* Maui County DLC-028(h) Liquor Compliance Reports — a review and print surface within
   Inventory. This screen only computes and previews; it never certifies or submits. */

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const WARN_BG = '#fdf1e0';
const WARN = '#a45a06';
const BAD = '#8a2c22';

const PERIODS: { key: string; label: string }[] = [
  { key: 'current', label: 'Current fiscal year' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'annual', label: 'Annual (Jul–Jun)' },
  { key: 'custom', label: 'Custom range' },
  { key: 'historical', label: 'Historical' },
];

function money(value: number | null): string {
  if (value == null) return '—';
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function fieldDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-US', {
    month: '2-digit',
    day: '2-digit',
    year: 'numeric',
    timeZone: 'Pacific/Honolulu',
  }).format(date);
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-2 text-[11px] font-bold uppercase tracking-[0.16em]" style={{ color: SUB }}>
      {children}
    </h2>
  );
}

function Field({ number, lines, value }: { number: number; lines: string[]; value: number | null }) {
  return (
    <div className="rounded-[14px] border p-3.5" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.8)' }}>
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-bold" style={{ background: 'rgba(0,168,198,0.12)', color: A }}>
          {number}
        </span>
        <span className="min-w-0 flex-1">
          {lines.map((line) => (
            <span key={line} className="block text-[12.5px] font-semibold leading-snug" style={{ color: INK }}>{line}</span>
          ))}
        </span>
      </div>
      <p className="mt-2 text-right text-[17px] font-bold tabular-nums" style={{ color: INK }}>
        {value == null ? <span style={{ color: '#8aa4b5' }}>—</span> : money(value)}
      </p>
    </div>
  );
}

function GapList({ report }: { report: LiquorComplianceReport }) {
  if (report.gaps.length === 0) return null;
  return (
    <div className="space-y-2">
      <SectionTitle>Needs review before you certify</SectionTitle>
      {report.gaps.map((gap) => (
        <div
          key={gap.message}
          className="flex items-start gap-2 rounded-[14px] border px-3.5 py-2.5"
          style={{ borderColor: gap.severity === 'warning' ? '#f1cfa4' : HAIRLINE, background: gap.severity === 'warning' ? WARN_BG : '#eef3f7' }}
        >
          <span
            className="mt-0.5 h-2 w-2 shrink-0 rounded-full"
            style={{ background: gap.severity === 'warning' ? '#d97706' : '#8aa4b5' }}
          />
          <p className="text-[12px] leading-relaxed" style={{ color: gap.severity === 'warning' ? WARN : SUB }}>{gap.message}</p>
        </div>
      ))}
    </div>
  );
}

function SignatureBlock() {
  return (
    <div className="rounded-[14px] border p-3.5" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.6)' }}>
      <p className="text-[9.5px] leading-relaxed" style={{ color: SUB }}>
        Under the penalties outlined in Chapter 281, Hawaii Revised Statutes, I declare that I have examined this report,
        and it is a true, correct and complete report under Chapter 281 and the Rules of the Liquor Commission of the County of Maui.
      </p>
      <div className="mt-3 grid grid-cols-2 gap-3 text-[11px]" style={{ color: SUB }}>
        <div><span className="font-semibold" style={{ color: INK }}>Date</span><div className="mt-1 h-6 border-b" style={{ borderColor: HAIRLINE }} /></div>
        <div><span className="font-semibold" style={{ color: INK }}>Signature of Licensee</span><div className="mt-1 h-6 border-b" style={{ borderColor: HAIRLINE }} /></div>
        <div><span className="font-semibold" style={{ color: INK }}>Print Name / Title</span><div className="mt-1 h-6 border-b" style={{ borderColor: HAIRLINE }} /></div>
        <div><span className="font-semibold" style={{ color: INK }}>Phone / Email</span><div className="mt-1 h-6 border-b" style={{ borderColor: HAIRLINE }} /></div>
      </div>
    </div>
  );
}

export default function LiquorComplianceReport({ onBack }: { onBack: () => void }) {
  const [periodKey, setPeriodKey] = useState('current');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [monthYear, setMonthYear] = useState(() => new Date().getFullYear());
  const [report, setReport] = useState<LiquorComplianceReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const buildPeriod = useCallback((): ReportPeriod | null => {
    if (periodKey === 'current') return { kind: 'current' };
    if (periodKey === 'annual') return { kind: 'annual' };
    if (periodKey === 'monthly') {
      return { kind: 'monthly', year: monthYear, month };
    }
    if (periodKey === 'custom' || periodKey === 'historical') {
      if (!from || !to) return null;
      return { kind: periodKey === 'historical' ? 'historical' : 'custom', from, to };
    }
    return null;
  }, [periodKey, from, to, month, monthYear]);

  const run = useCallback(async () => {
    const period = buildPeriod();
    if (!period) {
      setError('Choose a start and end date first.');
      return;
    }
    setError('');
    setLoading(true);
    try {
      const result = await computeLiquorReport(period);
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build the report.');
    } finally {
      setLoading(false);
    }
  }, [buildPeriod]);

  useEffect(() => {
    setReport(null);
  }, [periodKey, from, to, month, monthYear]);

  const needsRange = periodKey === 'custom' || periodKey === 'historical';

  return (
    <div className="space-y-4">
      <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
        <SectionTitle>Reporting period</SectionTitle>
        <div className="flex flex-wrap gap-2">
          {PERIODS.map((period) => (
            <button
              key={period.key}
              type="button"
              onClick={() => setPeriodKey(period.key)}
              className="flex min-h-11 items-center justify-center rounded-xl border px-3.5 text-[12.5px] font-semibold transition-transform active:scale-[0.97]"
              style={periodKey === period.key
                ? { borderColor: A, background: 'rgba(0,168,198,0.12)', color: '#0b6e86' }
                : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
            >
              {period.label}
            </button>
          ))}
        </div>

        {periodKey === 'monthly' && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <select
              value={month}
              onChange={(e) => setMonth(Number(e.target.value))}
              className="w-full min-h-11 rounded-xl border px-3 text-[13px]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
              aria-label="Month"
            >
              {Array.from({ length: 12 }, (_, i) => (
                <option key={i} value={i}>
                  {new Intl.DateTimeFormat('en-US', { month: 'long', timeZone: 'UTC' }).format(new Date(Date.UTC(2020, i, 1)))}
                </option>
              ))}
            </select>
            <select
              value={monthYear}
              onChange={(e) => setMonthYear(Number(e.target.value))}
              className="w-full min-h-11 rounded-xl border px-3 text-[13px]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
              aria-label="Year"
            >
              {Array.from({ length: 8 }, (_, i) => {
                const year = new Date().getFullYear() - 3 + i;
                return <option key={year} value={year}>{year}</option>;
              })}
            </select>
          </div>
        )}

        {needsRange && (
          <div className="mt-3 grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[11px] font-semibold" style={{ color: SUB }}>From</span>
              <input
                type="date"
                value={from}
                onChange={(e) => setFrom(e.target.value)}
                className="mt-1 w-full min-h-11 rounded-xl border px-3 text-[13px]"
                style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
              />
            </label>
            <label className="block">
              <span className="text-[11px] font-semibold" style={{ color: SUB }}>To</span>
              <input
                type="date"
                value={to}
                onChange={(e) => setTo(e.target.value)}
                className="mt-1 w-full min-h-11 rounded-xl border px-3 text-[13px]"
                style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
              />
            </label>
          </div>
        )}

        <button
          type="button"
          onClick={run}
          disabled={loading}
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-xl text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-60"
          style={{ background: A, color: '#ffffff' }}
        >
          {loading ? 'Building report…' : 'Build report'}
        </button>

        {error && <p className="mt-2 text-[12px]" style={{ color: BAD }}>{error}</p>}
      </div>

      {report && (
        <>
          <GapList report={report} />

          <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
            <div className="mb-3 border-b pb-2" style={{ borderColor: HAIRLINE }}>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>DLC-028(h) · Tour or Cruise</p>
              <p className="mt-0.5 text-[13px] font-bold" style={{ color: INK }}>{report.period.label}</p>
            </div>

            <div className="space-y-2.5">
              <Field number={1} lines={['Total Gross Liquor Sales']} value={report.grossLiquorSales} />
              <Field number={2} lines={['Beginning Inventory (wholesale)', fieldDate(report.period.from)]} value={report.openingInventory} />
              <Field number={3} lines={['Liquor Purchased (wholesale)']} value={report.liquorPurchases} />
              <Field number={4} lines={['Ending Inventory (wholesale)', fieldDate(report.period.to)]} value={report.closingInventory} />
              <Field number={5} lines={['Total Cost of Liquor Sold', '(#2 + #3 − #4)']} value={report.costOfLiquorSold} />
            </div>

            <div className="mt-4">
              <SignatureBlock />
            </div>
          </div>

          <div className="flex gap-3">
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-12 flex-1 items-center justify-center rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Print
            </button>
            <button
              type="button"
              onClick={onBack}
              className="flex min-h-12 flex-1 items-center justify-center rounded-xl border text-[13px] font-bold transition-transform active:scale-[0.98]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
            >
              Back
            </button>
          </div>

          {!report.complete && (
            <p className="text-center text-[11px] leading-relaxed" style={{ color: WARN }}>
              This report is not production-ready: it needs the reviewed items above resolved, and the official form, opening balances, valuation method, and license assignments verified.
            </p>
          )}
        </>
      )}
    </div>
  );
}
