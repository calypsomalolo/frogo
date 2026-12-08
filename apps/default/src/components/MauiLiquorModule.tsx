import * as React from 'react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  computeOfficialLiquorReport,
  buildOfficialFormPage,
  buildOfficialFormPdfPages,
  type OfficialLiquorReport,
  type OfficialFormValues,
} from '@/lib/liquorOfficialReport';
import {
  VESSELS,
  getLiquorLicense,
  licenseNeedsReview,
  type VesselKey,
} from '@/lib/liquorLicenseRegistry';
import {
  listLiquorReports,
  saveLiquorReport,
  buildLiquorReportKey,
  type StoredLiquorReport,
  type LiquorReportStatus,
} from '@/lib/liquorReportPersistence';
import { htmlPagesToPdfBase64 } from '@/lib/pdfGenerator';
import type { ReportPeriod } from '@/lib/inventoryCompliance';
import { useAuth } from 'react-oidc-context';

const A = '#00A8C6';
const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const WARN_BG = '#fdf1e0';
const WARN = '#a45a06';
const GOOD = '#0b6e4f';
const GOOD_BG = '#eefaf4';

type View =
  | { name: 'editor' }
  | { name: 'history' }
  | { name: 'open'; report: StoredLiquorReport };

const PERIODS: { key: string; label: string }[] = [
  { key: 'current', label: 'Current fiscal year' },
  { key: 'annual', label: 'Annual (Jul–Jun)' },
  { key: 'monthly', label: 'Monthly' },
  { key: 'custom', label: 'Custom range' },
];

function money(value: number | null): string {
  if (value == null) return '—';
  return value.toLocaleString('en-US', { style: 'currency', currency: 'USD' });
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mb-2 text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
      {children}
    </h3>
  );
}

function Notice({ kind, children }: { kind: 'warn' | 'good' | 'info'; children: React.ReactNode }) {
  const bg = kind === 'warn' ? WARN_BG : kind === 'good' ? GOOD_BG : '#eef3f7';
  const color = kind === 'warn' ? WARN : kind === 'good' ? GOOD : SUB;
  const border = kind === 'warn' ? '#f1cfa4' : kind === 'good' ? '#b7e2cd' : HAIRLINE;
  return (
    <div className="rounded-[14px] border px-3.5 py-2.5 text-[12px] leading-relaxed" style={{ borderColor: border, background: bg, color }}>
      {children}
    </div>
  );
}

function downloadPdf(base64: string, filename: string): void {
  const binary = atob(base64);
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  const blob = new Blob([bytes], { type: 'application/pdf' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

function reportFileName(vessel: string, from: string, to: string): string {
  const safe = (p: string) => (p || 'range').replace(/[^A-Za-z0-9._-]/g, '_');
  return `DLC-028h_${safe(vessel)}_${safe(from)}_${safe(to)}.pdf`;
}

export default function MauiLiquorModule({ onBack }: { onBack: () => void }) {
  const [view, setView] = useState<View>({ name: 'editor' });
  const auth = useAuth();

  const preparedBy = useMemo(() => {
    const profile = auth?.user?.profile as { name?: string; email?: string } | undefined;
    const name = (profile?.name ?? profile?.email ?? '').trim();
    return name.length > 0 ? name : 'Management';
  }, [auth]);

  const [vessel, setVessel] = useState<VesselKey>('Calypso');
  const [periodKey, setPeriodKey] = useState('current');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [month, setMonth] = useState(() => new Date().getMonth());
  const [monthYear, setMonthYear] = useState(() => new Date().getFullYear());
  const [generalExcludingAlcohol, setGeneralExcludingAlcohol] = useState(false);

  // Management overrides. Empty string means "use the computed/registry value".
  const [overrides, setOverrides] = useState<{
    licensee: string;
    tradeName: string;
    licenseNumber: string;
    premisesAddress: string;
    grossLiquorSales: string;
    beginningInventory: string;
    liquorPurchased: string;
    endingInventory: string;
    costOfLiquorSold: string;
    fiscalYear: string;
    printNameTitle: string;
    signaturePhone: string;
    signatureEmail: string;
    signatureDate: string;
  }>({
    licensee: '',
    tradeName: '',
    licenseNumber: '',
    premisesAddress: '',
    grossLiquorSales: '',
    beginningInventory: '',
    liquorPurchased: '',
    endingInventory: '',
    costOfLiquorSold: '',
    fiscalYear: '',
    printNameTitle: '',
    signaturePhone: '',
    signatureEmail: '',
    signatureDate: '',
  });

  const setOverride = (key: keyof typeof overrides, value: string) =>
    setOverrides((prev) => ({ ...prev, [key]: value }));

  const parseOverride = (text: string): number | null => {
    const t = text.trim();
    if (t === '') return null;
    const n = Number(t.replace(/[$,]/g, ''));
    return Number.isFinite(n) ? n : null;
  };

  const [report, setReport] = useState<OfficialLiquorReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [pdfBusy, setPdfBusy] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');

  const license = useMemo(() => getLiquorLicense(vessel), [vessel]);
  const missingLicense = useMemo(() => licenseNeedsReview(license), [license]);

  const buildPeriod = useCallback((): ReportPeriod | null => {
    if (periodKey === 'current') return { kind: 'current' };
    if (periodKey === 'annual') return { kind: 'annual' };
    if (periodKey === 'monthly') return { kind: 'monthly', year: monthYear, month };
    if (periodKey === 'custom') {
      if (!from || !to) return null;
      return { kind: 'custom', from, to };
    }
    return null;
  }, [periodKey, from, to, month, monthYear]);

  const generate = useCallback(async () => {
    const period = buildPeriod();
    if (!period) {
      setError('Choose a start and end date first.');
      return;
    }
    setError('');
    setSavedNotice('');
    setLoading(true);
    try {
      const result = await computeOfficialLiquorReport(license, period);
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not build the report.');
    } finally {
      setLoading(false);
    }
  }, [buildPeriod, license]);

  useEffect(() => {
    setReport(null);
    setSavedNotice('');
  }, [vessel, periodKey, from, to, month, monthYear]);

  const values = useMemo((): OfficialFormValues | null => {
    if (!report) return null;
    const pick = (override: string, fallback: string | null) =>
      override.trim() !== '' ? override.trim() : (fallback ?? '');
    return {
      licensee: pick(overrides.licensee, license.licensee),
      tradeName: pick(overrides.tradeName, license.tradeName),
      licenseNumber: pick(overrides.licenseNumber, license.licenseNumber),
      premisesAddress: pick(overrides.premisesAddress, license.premisesAddress),
      fiscalYear: overrides.fiscalYear.trim() !== '' ? overrides.fiscalYear.trim() : report.fiscalYear,
      generalExcludingAlcohol,
      periodFrom: report.bounds.from,
      periodTo: report.bounds.to,
      beginningInventoryDate: report.bounds.from,
      endingInventoryDate: report.bounds.to,
      grossLiquorSales: overrides.grossLiquorSales.trim() !== '' ? parseOverride(overrides.grossLiquorSales) : report.grossLiquorSales,
      beginningInventory: overrides.beginningInventory.trim() !== '' ? parseOverride(overrides.beginningInventory) : report.ledger.openingInventory,
      liquorPurchased: overrides.liquorPurchased.trim() !== '' ? parseOverride(overrides.liquorPurchased) : report.ledger.liquorPurchases,
      endingInventory: overrides.endingInventory.trim() !== '' ? parseOverride(overrides.endingInventory) : report.ledger.closingInventory,
      costOfLiquorSold: overrides.costOfLiquorSold.trim() !== '' ? parseOverride(overrides.costOfLiquorSold) : report.ledger.costOfLiquorSold,
      preparedBy,
      printNameTitle: overrides.printNameTitle.trim() !== '' ? overrides.printNameTitle.trim() : preparedBy,
      signaturePhone: overrides.signaturePhone,
      signatureEmail: overrides.signatureEmail,
      signatureDate: overrides.signatureDate.trim() !== '' ? overrides.signatureDate.trim() : '',
    };
  }, [report, license, generalExcludingAlcohol, overrides, preparedBy]);

  const reportKey = useMemo(() => {
    if (!report) return '';
    return buildLiquorReportKey(vessel, report.bounds.from, report.bounds.to);
  }, [report, vessel]);

  const save = useCallback(
    async (status: LiquorReportStatus) => {
      if (!report || !values) return;
      setPdfBusy(true);
      setError('');
      try {
        const base64 = await htmlPagesToPdfBase64(buildOfficialFormPdfPages(values));
        await saveLiquorReport({
          reportKey,
          vessel,
          licenseNumber: license.licenseNumber ?? '',
          periodLabel: report.bounds.label,
          preparedBy,
          status,
          fields: {
            licensee: values.licensee,
            tradeName: values.tradeName,
            licenseNumber: values.licenseNumber,
            premisesAddress: values.premisesAddress,
            fiscalYear: values.fiscalYear,
            periodFrom: values.periodFrom,
            periodTo: values.periodTo,
            grossLiquorSales: values.grossLiquorSales,
            beginningInventory: values.beginningInventory,
            beginningInventoryDate: values.beginningInventoryDate,
            liquorPurchased: values.liquorPurchased,
            purchaseFrom: values.periodFrom,
            purchaseTo: values.periodTo,
            endingInventory: values.endingInventory,
            endingInventoryDate: values.endingInventoryDate,
            costOfLiquorSold: values.costOfLiquorSold,
            generalExcludingAlcohol: values.generalExcludingAlcohol,
            printNameTitle: values.printNameTitle,
            signaturePhone: values.signaturePhone,
            signatureEmail: values.signatureEmail,
            signatureDate: values.signatureDate,
          },
          reconciliation: report.reconciliation,
          pdfBase64: base64,
        });
        setSavedNotice(status === 'Final' ? 'Report finalized and saved to the library.' : 'Draft saved to the library.');
        setView({ name: 'history' });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not save the report.');
      } finally {
        setPdfBusy(false);
      }
    },
    [report, values, reportKey, vessel, license, preparedBy],
  );

  const exportAndDownload = useCallback(async () => {
    if (!report || !values) return;
    setPdfBusy(true);
    setError('');
    try {
      const base64 = await htmlPagesToPdfBase64(buildOfficialFormPdfPages(values));
      downloadPdf(base64, reportFileName(vessel, values.periodFrom, values.periodTo));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'The PDF could not be generated.');
    } finally {
      setPdfBusy(false);
    }
  }, [report, values, vessel]);

  if (view.name === 'history') {
    return <ReportHistory onBack={() => setView({ name: 'editor' })} onOpen={(r) => setView({ name: 'open', report: r })} />;
  }
  if (view.name === 'open') {
    return (
      <ReportOpen
        report={view.report}
        onBack={() => setView({ name: 'history' })}
      />
    );
  }

  const needsRange = periodKey === 'custom';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <button
          type="button"
          onClick={onBack}
          className="flex min-h-12 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-bold focus-visible:outline-none focus-visible:ring-2 active:scale-[0.98]"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
        >
          <span aria-hidden="true">←</span>
          <span>Back</span>
        </button>
        <button
          type="button"
          onClick={() => setView({ name: 'history' })}
          className="flex min-h-11 items-center rounded-xl border px-3.5 text-[12.5px] font-bold active:scale-[0.98]"
          style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
        >
          Report Library
        </button>
      </div>

      <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
        <SectionTitle>Vessel and liquor license</SectionTitle>
        <div className="flex flex-wrap gap-2">
          {VESSELS.map((v) => (
            <button
              key={v}
              type="button"
              onClick={() => setVessel(v)}
              className="flex min-h-11 items-center justify-center rounded-xl border px-3.5 text-[12.5px] font-semibold transition-transform active:scale-[0.97]"
              style={vessel === v
                ? { borderColor: A, background: 'rgba(0,168,198,0.12)', color: '#0b6e86' }
                : { borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
            >
              {v}
            </button>
          ))}
        </div>

        {missingLicense.length > 0 && (
          <div className="mt-3">
            <Notice kind="warn">
              License metadata for {vessel} is not yet verified: {missingLicense.join(', ')}. These fields will be blank on the form until management records them.
            </Notice>
          </div>
        )}

        <div className="mt-3 flex items-center gap-2 text-[12.5px]" style={{ color: INK }}>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={generalExcludingAlcohol}
              onChange={(e) => setGeneralExcludingAlcohol(e.target.checked)}
              className="h-4 w-4"
            />
            GENERAL (excluding alcohol)
          </label>
        </div>
      </div>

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
          onClick={generate}
          disabled={loading}
          className="mt-3 flex min-h-12 w-full items-center justify-center rounded-xl text-[13px] font-bold transition-transform active:scale-[0.98] disabled:opacity-60"
          style={{ background: A, color: '#ffffff' }}
        >
          {loading ? 'Building report…' : 'Generate Report'}
        </button>

        {error && <p className="mt-2 text-[12px]" style={{ color: '#8a2c22' }}>{error}</p>}
      </div>

      {report && values && (
        <>
          <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
            <SectionTitle>Financial values and audit trail</SectionTitle>
            <div className="space-y-2.5">
              <ValueRow num={1} label="Total Gross Liquor Sales (Square, verified liquor items)" value={report.grossLiquorSales} />
              <ValueRow num={2} label="Beginning Inventory (wholesale)" value={report.ledger.openingInventory} />
              <ValueRow num={3} label="Liquor Purchased (wholesale)" value={report.ledger.liquorPurchases} />
              <ValueRow num={4} label="Ending Inventory (wholesale)" value={report.ledger.closingInventory} />
              <ValueRow num={5} label="Total Cost of Liquor Sold (#2 + #3 − #4)" value={report.ledger.costOfLiquorSold} />
            </div>

            {report.reconciliation.notes.map((note) => (
              <Notice key={note} kind="info">{note}</Notice>
            ))}

            {report.reconciliation.unassignedSquareItems.length > 0 && (
              <div className="mt-3">
                <SectionTitle>Unclassified Square items (needs review)</SectionTitle>
                <ul className="space-y-1">
                  {report.reconciliation.unassignedSquareItems.map((item) => (
                    <li key={item.name} className="flex justify-between text-[12px]" style={{ color: SUB }}>
                      <span>{item.name}</span>
                      <span className="tabular-nums">{money(item.amount)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {report.ledger.gaps.map((gap) => (
              <div key={gap.message} className="mt-2">
                <Notice kind={gap.severity === 'warning' ? 'warn' : 'info'}>{gap.message}</Notice>
              </div>
            ))}
          </div>

          <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
            <SectionTitle>Management entries and overrides</SectionTitle>
            <p className="mb-3 text-[12px]" style={{ color: SUB }}>
              Missing or unverified values stay blank on the official form unless you enter them here. Entered values replace the computed or registry value for this report only.
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <OverrideInput label="Licensee" value={overrides.licensee} onChange={(v) => setOverride('licensee', v)} hint={license.licensee ?? ''} />
              <OverrideInput label="Trade name" value={overrides.tradeName} onChange={(v) => setOverride('tradeName', v)} hint={license.tradeName ?? ''} />
              <OverrideInput label="License no." value={overrides.licenseNumber} onChange={(v) => setOverride('licenseNumber', v)} hint={license.licenseNumber ?? ''} />
              <OverrideInput label="Premises address" value={overrides.premisesAddress} onChange={(v) => setOverride('premisesAddress', v)} hint={license.premisesAddress ?? ''} />
              <OverrideInput label="Gross liquor sales ($)" value={overrides.grossLiquorSales} onChange={(v) => setOverride('grossLiquorSales', v)} hint={report.grossLiquorSales != null ? money(report.grossLiquorSales) : ''} numeric />
              <OverrideInput label="Beginning inventory ($)" value={overrides.beginningInventory} onChange={(v) => setOverride('beginningInventory', v)} hint={report.ledger.openingInventory != null ? money(report.ledger.openingInventory) : ''} numeric />
              <OverrideInput label="Liquor purchased ($)" value={overrides.liquorPurchased} onChange={(v) => setOverride('liquorPurchased', v)} hint={report.ledger.liquorPurchases != null ? money(report.ledger.liquorPurchases) : ''} numeric />
              <OverrideInput label="Ending inventory ($)" value={overrides.endingInventory} onChange={(v) => setOverride('endingInventory', v)} hint={report.ledger.closingInventory != null ? money(report.ledger.closingInventory) : ''} numeric />
              <OverrideInput label="Total cost of liquor sold ($)" value={overrides.costOfLiquorSold} onChange={(v) => setOverride('costOfLiquorSold', v)} hint={report.ledger.costOfLiquorSold != null ? money(report.ledger.costOfLiquorSold) : ''} numeric />
              <OverrideInput label="Fiscal year" value={overrides.fiscalYear} onChange={(v) => setOverride('fiscalYear', v)} hint={report.fiscalYear} />
              <OverrideInput label="Print full legal name / title" value={overrides.printNameTitle} onChange={(v) => setOverride('printNameTitle', v)} hint={preparedBy} />
              <OverrideInput label="Signature phone" value={overrides.signaturePhone} onChange={(v) => setOverride('signaturePhone', v)} hint="(signing agent's phone)" />
              <OverrideInput label="Signature email" value={overrides.signatureEmail} onChange={(v) => setOverride('signatureEmail', v)} hint="(signing agent's email)" />
              <OverrideInput label="Signature date" value={overrides.signatureDate} onChange={(v) => setOverride('signatureDate', v)} hint="YYYY-MM-DD (left blank if not entered)" />
            </div>
            <p className="mt-3 text-[12px]" style={{ color: SUB }}>
              The signature line itself is left blank for wet signing; only the print name/title, phone, email and date are printed.
            </p>
          </div>

          <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.6)' }}>
            <SectionTitle>Official form preview</SectionTitle>
            <div
              className="mx-auto overflow-hidden rounded border shadow-sm"
              style={{ borderColor: HAIRLINE, width: '100%', maxWidth: '680px', background: '#fff' }}
            >
              <PreviewPage values={values} />
            </div>
            <p className="mt-1 text-center text-[10.5px]" style={{ color: SUB }}>
              Preview shows the official form background with values positioned on it. The exported PDF is full US-Letter size.
            </p>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <button
              type="button"
              onClick={() => save('Draft')}
              disabled={pdfBusy}
              className="flex min-h-12 items-center justify-center rounded-xl border text-[13px] font-bold active:scale-[0.98] disabled:opacity-60"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Save Draft
            </button>
            <button
              type="button"
              onClick={() => save('Final')}
              disabled={pdfBusy}
              className="flex min-h-12 items-center justify-center rounded-xl border text-[13px] font-bold active:scale-[0.98] disabled:opacity-60"
              style={{ borderColor: '#b7e2cd', background: GOOD_BG, color: GOOD }}
            >
              Save &amp; Finalize
            </button>
            <button
              type="button"
              onClick={exportAndDownload}
              disabled={pdfBusy}
              className="flex min-h-12 items-center justify-center rounded-xl border text-[13px] font-bold active:scale-[0.98] disabled:opacity-60"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              {pdfBusy ? 'Preparing PDF…' : 'Export Official PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="flex min-h-12 items-center justify-center rounded-xl border text-[13px] font-bold active:scale-[0.98]"
              style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
            >
              Print
            </button>
          </div>

          {savedNotice && <Notice kind="good">{savedNotice}</Notice>}
        </>
      )}
    </div>
  );
}

function PreviewPage({ values }: { values: OfficialFormValues }) {
  const html = buildOfficialFormPage(values);
  return (
    <div className="relative w-full" style={{ aspectRatio: '8.5 / 11' }}>
      <div
        className="h-full w-full"
        aria-hidden
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
}

function OverrideInput({
  label,
  value,
  onChange,
  hint,
  numeric,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  hint?: string;
  numeric?: boolean;
}) {
  return (
    <label className="block">
      <span className="mb-1 flex items-baseline justify-between gap-2">
        <span className="text-[12px] font-semibold" style={{ color: INK }}>{label}</span>
        {hint && hint.trim() !== '' && (
          <span className="truncate text-[10.5px]" style={{ color: SUB }}>auto: {hint}</span>
        )}
      </span>
      <input
        type="text"
        inputMode={numeric ? 'decimal' : 'text'}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={numeric ? 'Blank unless entered' : 'Blank unless entered'}
        className="w-full min-h-11 rounded-xl border px-3 text-[13px]"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
      />
    </label>
  );
}

function ValueRow({ num, label, value }: { num: number; label: string; value: number | null }) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-[12px] border px-3 py-2" style={{ borderColor: HAIRLINE, background: '#fff' }}>
      <div className="flex items-start gap-2">
        <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-bold" style={{ background: 'rgba(0,168,198,0.12)', color: A }}>
          {num}
        </span>
        <span className="min-w-0 text-[12.5px] font-semibold leading-snug" style={{ color: INK }}>{label}</span>
      </div>
      <span className="shrink-0 text-[15px] font-bold tabular-nums" style={{ color: value == null ? '#8aa4b5' : INK }}>
        {value == null ? '—' : money(value)}
      </span>
    </div>
  );
}

function ReportHistory({ onBack, onOpen }: { onBack: () => void; onOpen: (report: StoredLiquorReport) => void }) {
  const [reports, setReports] = useState<StoredLiquorReport[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    listLiquorReports()
      .then((rows) => { if (active) setReports(rows); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-12 items-center gap-1.5 rounded-xl border px-3.5 text-[13px] font-bold focus-visible:outline-none focus-visible:ring-2 active:scale-[0.98]"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
      >
        <span aria-hidden="true">←</span>
        <span>Back</span>
      </button>

      <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
        <SectionTitle>Maui Liquor Commission Report Library</SectionTitle>
        {loading ? (
          <p className="text-[12px]" style={{ color: SUB }}>Loading…</p>
        ) : reports.length === 0 ? (
          <p className="text-[12px]" style={{ color: SUB }}>No reports saved yet. Generate and save one to see it here.</p>
        ) : (
          <ul className="space-y-2">
            {reports.map((report) => (
              <li key={report.reportKey + report.generatedAt}>
                <button
                  type="button"
                  onClick={() => onOpen(report)}
                  className="w-full rounded-[12px] border px-3.5 py-2.5 text-left transition-transform active:scale-[0.99]"
                  style={{ borderColor: HAIRLINE, background: '#fff' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="min-w-0 truncate text-[13px] font-bold" style={{ color: INK }}>
                      {report.vessel} — {report.periodLabel}
                    </span>
                    <span
                      className="shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold"
                      style={report.status === 'Final'
                        ? { background: GOOD_BG, color: GOOD }
                        : { background: WARN_BG, color: WARN }}
                    >
                      {report.status}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                    Generated {new Date(report.generatedAt).toLocaleString()} · {report.preparedBy}
                  </p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}

function ReportOpen({ report, onBack }: { report: StoredLiquorReport; onBack: () => void }) {
  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-11 items-center rounded-xl border px-3.5 text-[12.5px] font-bold active:scale-[0.98]"
        style={{ borderColor: HAIRLINE, background: '#ffffff', color: SUB }}
      >
        Back to library
      </button>

      <div className="rounded-[16px] border p-4" style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}>
        <SectionTitle>{report.vessel} — {report.periodLabel}</SectionTitle>
        <div className="space-y-1 text-[12.5px]" style={{ color: SUB }}>
          <p><span className="font-semibold" style={{ color: INK }}>Status: </span>{report.status}</p>
          <p><span className="font-semibold" style={{ color: INK }}>Generated: </span>{new Date(report.generatedAt).toLocaleString()}</p>
          <p><span className="font-semibold" style={{ color: INK }}>Prepared by: </span>{report.preparedBy}</p>
          {report.licenseNumber && <p><span className="font-semibold" style={{ color: INK }}>License: </span>{report.licenseNumber}</p>}
        </div>

        <div className="mt-3 space-y-2.5">
          <ValueRow num={1} label="Total Gross Liquor Sales" value={report.fields.grossLiquorSales} />
          <ValueRow num={2} label="Beginning Inventory (wholesale)" value={report.fields.beginningInventory} />
          <ValueRow num={3} label="Liquor Purchased (wholesale)" value={report.fields.liquorPurchased} />
          <ValueRow num={4} label="Ending Inventory (wholesale)" value={report.fields.endingInventory} />
          <ValueRow num={5} label="Total Cost of Liquor Sold" value={report.fields.costOfLiquorSold} />
        </div>

        {report.reconciliation.notes.map((note) => (
          <Notice key={note} kind="info">{note}</Notice>
        ))}

        <div className="mt-3 flex gap-3">
          {report.pdfBase64 && (
            <button
              type="button"
              onClick={() => downloadPdf(report.pdfBase64 as string, reportFileName(report.vessel, report.periodFrom, report.periodTo))}
              className="flex min-h-12 flex-1 items-center justify-center rounded-xl text-[13px] font-bold active:scale-[0.98]"
              style={{ background: A, color: '#ffffff' }}
            >
              Download PDF
            </button>
          )}
          <button
            type="button"
            onClick={() => window.print()}
            className="flex min-h-12 flex-1 items-center justify-center rounded-xl border text-[13px] font-bold active:scale-[0.98]"
            style={{ borderColor: HAIRLINE, background: '#ffffff', color: INK }}
          >
            Print
          </button>
        </div>
      </div>
    </div>
  );
}
