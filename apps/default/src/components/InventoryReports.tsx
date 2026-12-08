import { useEffect, useMemo, useState } from 'react';
import { htmlToPdfBase64 } from '@/lib/pdfGenerator';
import LiquorAuditReports from './LiquorAuditReports';
import {
  buildReport,
  COMPANY_NAME,
  REPORT_KINDS,
  money,
  listSupplierOptions,
  listLocationOptions,
  type BuiltReport,
  type DateRange,
  type ReportKind,
} from '@/lib/inventoryReports';

/* Inventory Reports — read-only reporting over stock, receiving, ledger and catalog.
   Nothing here writes or corrects data; totals over incomplete records are flagged. */

const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const A = '#00A8C6';

const KIND_LABEL: Record<ReportKind, string> = Object.fromEntries(
  REPORT_KINDS.map((k) => [k.id, k.label]),
) as Record<ReportKind, string>;

function rangeLabel(range: DateRange): string {
  if (!range.from && !range.to) return 'All time';
  if (range.from && range.to) return `${range.from} to ${range.to}`;
  if (range.from) return `From ${range.from}`;
  return `Through ${range.to}`;
}

function esc(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function csvEscape(value: string): string {
  return `"${value.replace(/"/g, '""')}"`;
}

function toCsv(rows: string[][]): string {
  return rows.map((r) => r.map(csvEscape).join(',')).join('\r\n');
}

export default function InventoryReports(_props: { onBack: () => void }) {
  const [mode, setMode] = useState<'general' | 'liquor-audit'>('general');
  const [kind, setKind] = useState<ReportKind>('current-inventory');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplier, setSupplier] = useState('');
  const [category, setCategory] = useState('');
  const [location, setLocation] = useState('');
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [locationOptions, setLocationOptions] = useState<{ id: string; name: string }[]>([]);
  const [report, setReport] = useState<BuiltReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    listSupplierOptions().then(setSupplierOptions).catch(() => setSupplierOptions([]));
    listLocationOptions().then(setLocationOptions).catch(() => setLocationOptions([]));
  }, []);

  const range = useMemo<DateRange>(
    () => ({ from: from || null, to: to || null }),
    [from, to],
  );

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const built = await buildReport(
        kind,
        range,
        {
          supplier: supplier || null,
          category: category || null,
          location: location || null,
        },
      );
      setReport(built);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate the report');
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = () => {
    if (!report) return;
    const headers = reportColumnHeaders(report);
    const rows = reportColumnRows(report);
    const blob = new Blob([toCsv([headers, ...rows])], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = csvFileName(report);
    a.click();
    URL.revokeObjectURL(url);
  };

  const exportPdf = async () => {
    if (!report || pdfBusy) return;
    setPdfBusy(true);
    setError(null);
    try {
      const html = reportHtml(report);
      const base64 = await htmlToPdfBase64(html);
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${reportFileName(report)}.pdf`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be generated.');
    } finally {
      setPdfBusy(false);
    }
  };

  if (mode === 'liquor-audit') {
    return <LiquorAuditReports onBack={() => setMode('general')} />;
  }

  return (
    <div className="space-y-4">
      {/* Liquor audit entry point */}
      <button
        type="button"
        onClick={() => setMode('liquor-audit')}
        className="flex w-full items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left transition-transform active:scale-[0.98]"
        style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.9)' }}
      >
        <span>
          <span className="block text-[14px] font-bold" style={{ color: INK }}>
            Liquor Audit Reports
          </span>
          <span className="block text-[11px]" style={{ color: SUB }}>
            Beer, wine, spirits and consolidated reports for Maui County audit preparation
          </span>
        </span>
        <span className="text-[16px] font-bold" style={{ color: A }}>
          →
        </span>
      </button>

      {/* Selector and filters */}
      <section
        className="rounded-2xl border p-4"
        style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}
      >
        <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
          Report type
        </label>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as ReportKind)}
          className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[15px] font-semibold"
          style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
        >
          {REPORT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px]" style={{ color: SUB }}>
          {REPORT_KINDS.find((k) => k.id === kind)?.hint}
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3">
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
              From
            </label>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
              style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
            />
          </div>
          <div>
            <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
              To
            </label>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
              style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
            />
          </div>
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
            Supplier
          </label>
          <select
            value={supplier}
            onChange={(e) => setSupplier(e.target.value)}
            className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
            style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
          >
            <option value="">All suppliers</option>
            {supplierOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
            Storage location
          </label>
          <select
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
            style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
          >
            <option value="">All locations</option>
            {locationOptions.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
        </div>

        <div className="mt-3">
          <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
            Product category
          </label>
          <input
            type="text"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            placeholder="No catalog categories available"
            disabled
            className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px] opacity-70"
            style={{ borderColor: HAIRLINE, color: SUB, background: '#f5f7fa' }}
          />
          <p className="mt-1 text-[11px]" style={{ color: SUB }}>
            The catalog has no category field, so category filtering is unavailable.
          </p>
        </div>

        <button
          type="button"
          onClick={generate}
          disabled={loading}
          className="mt-4 flex min-h-11 w-full items-center justify-center rounded-xl text-[14px] font-bold transition-transform active:scale-[0.98] disabled:opacity-60"
          style={{ background: A, color: '#ffffff' }}
        >
          {loading ? 'Generating…' : 'Generate Report'}
        </button>

        {error && (
          <p className="mt-2 text-[12px]" style={{ color: '#b42318' }}>
            {error}
          </p>
        )}
      </section>

      {report && (
        <section
          className="rounded-2xl border p-4"
          style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.9)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>
                {COMPANY_NAME}
              </p>
              <h2 className="text-[18px] font-bold leading-tight" style={{ color: INK }}>
                {KIND_LABEL[report.kind]}
              </h2>
              <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                Period: {rangeLabel(report.range)}
              </p>
              <p className="text-[11px]" style={{ color: SUB }}>
                Generated {report.generatedAtHst}
              </p>
              {report.incomplete && (
                <p className="mt-1 text-[11px] font-semibold" style={{ color: '#a45a06' }}>
                  Some totals are incomplete — unavailable values are shown as “Unavailable”.
                </p>
              )}
            </div>
          </div>

          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={exportCsv}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              Export CSV
            </button>
            <button
              type="button"
              onClick={() => void exportPdf()}
              disabled={pdfBusy}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold disabled:opacity-50"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              {pdfBusy ? 'Building PDF…' : 'Export PDF'}
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              Print
            </button>
            <button
              type="button"
              onClick={async () => {
                try {
                  if (navigator.share) {
                    await navigator.share({
                      title: `${KIND_LABEL[report.kind]} — ${COMPANY_NAME}`,
                      text: `${KIND_LABEL[report.kind]} report, ${rangeLabel(report.range)}.`,
                      url: window.location.href,
                    });
                  } else {
                    await navigator.clipboard.writeText(window.location.href);
                    alert('Report link copied.');
                  }
                } catch {
                  /* Share cancelled or unavailable. */
                }
              }}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              Share
            </button>
          </div>

          <div className="mt-4 overflow-x-auto">
            <ReportTable report={report} />
          </div>
        </section>
      )}
    </div>
  );
}

function ReportTable({ report }: { report: BuiltReport }) {
  const d = report.data;
  if (d.type === 'current-inventory') {
    const r = d.report;
    const rows = r.lines.map((l) => [
      l.name,
      l.sku,
      l.category,
      l.supplier,
      l.location,
      String(l.quantity),
      l.uom,
      money(l.unitCost),
      money(l.extendedValue),
    ]);
    return (
      <Table
        headers={['Product', 'SKU', 'Category', 'Supplier', 'Location', 'Qty', 'UOM', 'Unit cost', 'Ext. value']}
        rows={rows}
        footer={[`${r.lines.length} items`, '', '', '', '', '', '', 'Total', money(r.totalValuation)]}
      />
    );
  }
  if (d.type === 'receiving') {
    const r = d.report;
    const rows = r.lines.map((l) => [
      l.supplier,
      l.invoiceNumber,
      l.invoiceDate,
      l.itemName,
      l.sku,
      String(l.quantity),
      l.uom,
      money(l.unitCost),
      money(l.extendedValue),
    ]);
    return (
      <Table
        headers={['Supplier', 'Invoice', 'Date', 'Product', 'SKU', 'Qty', 'UOM', 'Unit cost', 'Ext. value']}
        rows={rows}
        footer={[`${r.lines.length} lines`, '', '', '', '', '', '', 'Total spend', money(r.totalSpend)]}
      />
    );
  }
  if (d.type === 'physical-count') {
    const r = d.report;
    const rows = r.lines.map((l) => [
      l.name,
      l.sku,
      l.location,
      l.latestCount == null ? '—' : String(l.latestCount),
      l.countDate,
      l.countedBy,
      money(l.recordedValue),
    ]);
    return (
      <Table
        headers={['Product', 'SKU', 'Location', 'Latest count', 'Count date', 'Counted by', 'Recorded value']}
        rows={rows}
      />
    );
  }
  if (d.type === 'movement') {
    const r = d.report;
    const rows = r.lines.map((l) => [
      l.name,
      l.sku,
      l.location,
      l.uom,
      l.openingQuantity == null ? '—' : String(l.openingQuantity),
      String(l.receiptsIn),
      String(l.deductionsOut),
      String(l.adjustments),
      l.closingQuantity == null ? '—' : String(l.closingQuantity),
    ]);
    return (
      <Table
        headers={['Product', 'SKU', 'Location', 'UOM', 'Opening', 'Received', 'Deductions', 'Adjustments', 'Closing']}
        rows={rows}
      />
    );
  }
  const r = d.report;
  return (
    <div className="space-y-4">
      <SubTable
        title="Purchasing by supplier"
        headers={['Supplier', 'Spend']}
        rows={r.bySupplier.map((s) => [s.supplier, money(s.spend) + (s.incomplete ? ' *' : '')])}
      />
      <SubTable
        title="Purchasing by product"
        headers={['Product', 'SKU', 'Spend']}
        rows={r.byProduct.map((s) => [s.name, s.sku, money(s.spend) + (s.incomplete ? ' *' : '')])}
      />
      <SubTable
        title="Monthly totals"
        headers={['Month', 'Spend']}
        rows={r.monthly.map((s) => [s.month, money(s.spend) + (s.incomplete ? ' *' : '')])}
      />
      <p className="text-[12px] font-semibold" style={{ color: INK }}>
        Total purchasing expenditure: {money(r.totalSpend)}
        {r.incomplete ? ' (partial — some lines unpriced)' : ''}
      </p>
    </div>
  );
}

function Table({ headers, rows, footer }: { headers: string[]; rows: string[][]; footer?: string[] }) {
  return (
    <table className="w-full border-collapse text-[11px]" style={{ color: INK }}>
      <thead>
        <tr>
          {headers.map((h, i) => (
            <th
              key={i}
              className="whitespace-nowrap border-b p-2 text-left font-bold uppercase tracking-[0.06em]"
              style={{ borderColor: HAIRLINE, color: SUB }}
            >
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map((row, ri) => (
          <tr key={ri} style={{ borderBottom: `1px solid ${HAIRLINE}` }}>
            {row.map((cell, ci) => (
              <td key={ci} className="whitespace-nowrap p-2 align-top" style={{ color: CELL_TONE(row[0], ci, row) }}>
                {cell}
              </td>
            ))}
          </tr>
        ))}
        {rows.length === 0 && (
          <tr>
            <td colSpan={headers.length} className="p-3 text-center" style={{ color: SUB }}>
              No records match these filters.
            </td>
          </tr>
        )}
      </tbody>
      {footer && (
        <tfoot>
          <tr>
            {footer.map((cell, i) => (
              <td
                key={i}
                className="whitespace-nowrap border-t p-2 font-bold"
                style={{ borderColor: HAIRLINE, color: INK }}
              >
                {cell}
              </td>
            ))}
          </tr>
        </tfoot>
      )}
    </table>
  );
}

function SubTable({ title, headers, rows }: { title: string; headers: string[]; rows: string[][] }) {
  return (
    <div>
      <h3 className="text-[12px] font-bold uppercase tracking-[0.08em]" style={{ color: SUB }}>
        {title}
      </h3>
      <Table headers={headers} rows={rows} />
    </div>
  );
}

function CELL_TONE(_name: string, _ci: number, _row: string[]): string {
  return '#0f2233';
}

/* ── Export helpers ── */

function reportColumnHeaders(report: BuiltReport): string[] {
  const d = report.data;
  if (d.type === 'current-inventory')
    return ['Product', 'SKU', 'Category', 'Supplier', 'Location', 'Quantity', 'UOM', 'Unit cost', 'Extended value'];
  if (d.type === 'receiving')
    return ['Supplier', 'Invoice', 'Date', 'Product', 'SKU', 'Quantity', 'UOM', 'Unit cost', 'Extended value'];
  if (d.type === 'physical-count')
    return ['Product', 'SKU', 'Location', 'Latest count', 'Count date', 'Counted by', 'Recorded value'];
  if (d.type === 'movement')
    return ['Product', 'SKU', 'Location', 'UOM', 'Opening', 'Received', 'Deductions', 'Adjustments', 'Closing'];
  return ['Section', 'Group', 'SKU', 'Spend'];
}

function reportColumnRows(report: BuiltReport): string[][] {
  const d = report.data;
  if (d.type === 'current-inventory')
    return d.report.lines.map((l) => [
      l.name, l.sku, l.category, l.supplier, l.location,
      String(l.quantity), l.uom,
      l.unitCost == null ? '' : String(l.unitCost),
      l.extendedValue == null ? '' : String(l.extendedValue),
    ]);
  if (d.type === 'receiving')
    return d.report.lines.map((l) => [
      l.supplier, l.invoiceNumber, l.invoiceDate, l.itemName, l.sku,
      String(l.quantity), l.uom,
      l.unitCost == null ? '' : String(l.unitCost),
      l.extendedValue == null ? '' : String(l.extendedValue),
    ]);
  if (d.type === 'physical-count')
    return d.report.lines.map((l) => [
      l.name, l.sku, l.location,
      l.latestCount == null ? '' : String(l.latestCount),
      l.countDate, l.countedBy,
      l.recordedValue == null ? '' : String(l.recordedValue),
    ]);
  if (d.type === 'movement')
    return d.report.lines.map((l) => [
      l.name, l.sku, l.location, l.uom,
      l.openingQuantity == null ? '' : String(l.openingQuantity),
      String(l.receiptsIn), String(l.deductionsOut), String(l.adjustments),
      l.closingQuantity == null ? '' : String(l.closingQuantity),
    ]);
  const r = d.report;
  return [
    ...r.bySupplier.map((s) => ['Supplier', s.supplier, '', String(s.spend)]),
    ...r.byProduct.map((s) => ['Product', s.name, s.sku, String(s.spend)]),
    ...r.monthly.map((s) => ['Month', s.month, '', String(s.spend)]),
  ];
}

function reportFileName(report: BuiltReport): string {
  const date = new Date().toISOString().slice(0, 10);
  return `${report.kind}-${date}`;
}

function csvFileName(report: BuiltReport): string {
  return `${reportFileName(report)}.csv`;
}

function reportHtml(report: BuiltReport): string {
  const d = report.data;
  const title = KIND_LABEL[report.kind];
  let body = `<h1>${title}</h1><p>${COMPANY_NAME}</p><p>Period: ${rangeLabel(report.range)}</p><p>Generated ${report.generatedAtHst}</p>`;
  const render = (headers: string[], rows: string[][], footer?: string[]): string => {
    const thead = `<tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>`;
    const tbody = rows
      .map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`)
      .join('');
    const tfoot = footer ? `<tr>${footer.map((c) => `<td><b>${esc(c)}</b></td>`).join('')}</tr>` : '';
    return `<table border="1" cellspacing="0" cellpadding="4">${thead}${tbody}${tfoot}</table>`;
  };

  if (d.type === 'current-inventory') {
    const r = d.report;
    body += render(
      reportColumnHeaders(report),
      reportColumnRows(report),
      ['', '', '', '', '', '', '', 'Total', money(r.totalValuation)],
    );
  } else if (d.type === 'receiving') {
    const r = d.report;
    body += render(
      reportColumnHeaders(report),
      reportColumnRows(report),
      ['', '', '', '', '', '', '', 'Total spend', money(r.totalSpend)],
    );
  } else if (d.type === 'movement') {
    body += render(reportColumnHeaders(report), reportColumnRows(report));
  } else if (d.type === 'physical-count') {
    body += render(reportColumnHeaders(report), reportColumnRows(report));
  } else {
    const r = d.report;
    body += `<h2>By supplier</h2>` + render(['Supplier', 'Spend'], r.bySupplier.map((s) => [s.supplier, money(s.spend)]));
    body += `<h2>By product</h2>` + render(['Product', 'SKU', 'Spend'], r.byProduct.map((s) => [s.name, s.sku, money(s.spend)]));
    body += `<h2>Monthly</h2>` + render(['Month', 'Spend'], r.monthly.map((s) => [s.month, money(s.spend)]));
    body += `<p><b>Total: ${money(r.totalSpend)}</b></p>`;
  }
  if (report.incomplete) body += `<p><i>Some totals are incomplete — unavailable values are shown as “Unavailable”.</i></p>`;

  return `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="font-family:system-ui,sans-serif">${body}</body></html>`;
}
