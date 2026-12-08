import { useEffect, useMemo, useState } from 'react';
import {
  ALCOHOL_CATEGORIES,
  LIQUOR_AUDIT_KINDS,
  LIQUOR_COMPANY_NAME,
  buildLiquorAuditReport,
  listLiquorAuditLocations,
  listLiquorAuditSuppliers,
  money,
  type AlcoholCategory,
  type BuiltLiquorAuditReport,
  type LiquorAuditFilters,
  type LiquorAuditKind,
  type LiquorAuditPeriod,
} from '@/lib/inventoryLiquorAudit';
import { htmlPagesToPdfBase64 } from '@/lib/pdfGenerator';

/* Liquor Audit Reports — read-only reporting for Maui County DLC audit preparation.
   Reads current records exactly as recorded. Missing values render "Unavailable".
   Alcohol category is derived from product names; license info shows "Unavailable". */

const INK = '#0f2233';
const SUB = '#5c7386';
const HAIRLINE = '#cfe3ef';
const A = '#00A8C6';
const WARN = '#a45a06';
const UNPRICED = '#b42318';

const KIND_LABEL: Record<LiquorAuditKind, string> = Object.fromEntries(
  LIQUOR_AUDIT_KINDS.map((k) => [k.id, k.label]),
) as Record<LiquorAuditKind, string>;

function periodLabel(period: LiquorAuditPeriod): string {
  const from = period.from || '';
  const to = period.to || '';
  if (!from && !to) return 'All time';
  if (from && to) return `${from} through ${to}`;
  if (from) return `From ${from}`;
  return `Through ${to}`;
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

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  URL.revokeObjectURL(url);
}

export default function LiquorAuditReports(_props: { onBack: () => void }) {
  const [kind, setKind] = useState<LiquorAuditKind>('liquor-summary');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [supplier, setSupplier] = useState('');
  const [category, setCategory] = useState<'all' | AlcoholCategory>('all');
  const [location, setLocation] = useState('');
  const [supplierOptions, setSupplierOptions] = useState<string[]>([]);
  const [report, setReport] = useState<BuiltLiquorAuditReport | null>(null);
  const [loading, setLoading] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const locations = useMemo(() => listLiquorAuditLocations(), []);

  useEffect(() => {
    listLiquorAuditSuppliers().then(setSupplierOptions).catch(() => setSupplierOptions([]));
  }, []);

  const period = useMemo<LiquorAuditPeriod>(
    () => ({ from: from || null, to: to || null }),
    [from, to],
  );

  const filters = useMemo<LiquorAuditFilters>(
    () => ({
      supplier: supplier || null,
      category: category === 'all' ? null : category,
      location: location || null,
    }),
    [supplier, category, location],
  );

  const generate = async () => {
    setLoading(true);
    setError(null);
    try {
      const built = await buildLiquorAuditReport(kind, period, filters);
      setReport(built);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not generate the report');
    } finally {
      setLoading(false);
    }
  };

  const exportCsv = () => {
    if (!report) return;
    const headers = auditColumnHeaders(report);
    const rows = auditColumnRows(report);
    const blob = new Blob([`\uFEFF${toCsv([headers, ...rows])}`], { type: 'text/csv;charset=utf-8' });
    downloadBlob(blob, `${auditFileName(report)}.csv`);
  };

  const exportPdf = async () => {
    if (!report || pdfBusy) return;
    setPdfBusy(true);
    setError(null);
    try {
      const pages = auditPdfPages(report);
      const base64 = await htmlPagesToPdfBase64(pages);
      const binary = atob(base64);
      const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
      const blob = new Blob([bytes], { type: 'application/pdf' });
      downloadBlob(blob, `${auditFileName(report)}.pdf`);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'The PDF could not be generated.');
    } finally {
      setPdfBusy(false);
    }
  };

  const doShare = async () => {
    if (!report) return;
    try {
      if (navigator.share) {
        await navigator.share({
          title: `${KIND_LABEL[report.kind]} — ${LIQUOR_COMPANY_NAME}`,
          text: `${KIND_LABEL[report.kind]} report, ${periodLabel(report.header.period)}.`,
          url: window.location.href,
        });
      } else {
        await navigator.clipboard.writeText(window.location.href);
        alert('Report link copied.');
      }
    } catch {
      /* Share cancelled or unavailable. */
    }
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <div className="space-y-4">
      {/* Selector and filters */}
      <section
        className="rounded-2xl border p-4"
        style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.72)' }}
      >
        <label className="block text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: SUB }}>
          Liquor audit report
        </label>
        <select
          value={kind}
          onChange={(e) => setKind(e.target.value as LiquorAuditKind)}
          className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[15px] font-semibold"
          style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
        >
          {LIQUOR_AUDIT_KINDS.map((k) => (
            <option key={k.id} value={k.id}>
              {k.label}
            </option>
          ))}
        </select>
        <p className="mt-1 text-[11px]" style={{ color: SUB }}>
          {LIQUOR_AUDIT_KINDS.find((k) => k.id === kind)?.hint}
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
            Vessel / storage location
          </label>
          <select
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
            style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
          >
            <option value="">All locations</option>
            {locations.map((l) => (
              <option key={l.id} value={l.id}>
                {l.name}
              </option>
            ))}
          </select>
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
            Alcohol category
          </label>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as 'all' | AlcoholCategory)}
            className="mt-1 w-full rounded-xl border px-3 py-2.5 text-[14px]"
            style={{ borderColor: HAIRLINE, color: INK, background: '#fff' }}
          >
            <option value="all">All categories</option>
            {ALCOHOL_CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <p className="mt-1 text-[11px]" style={{ color: SUB }}>
            Category is derived from product names for audit reporting; it is not a recorded catalog field.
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

      {/* Preview */}
      {report && (
        <section
          className="rounded-2xl border p-4"
          style={{ borderColor: HAIRLINE, background: 'rgba(255,255,255,0.9)' }}
        >
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-[0.2em]" style={{ color: A }}>
                {LIQUOR_COMPANY_NAME}
              </p>
              <h2 className="text-[18px] font-bold leading-tight" style={{ color: INK }}>
                {KIND_LABEL[report.kind]}
              </h2>
              <p className="mt-0.5 text-[11px]" style={{ color: SUB }}>
                Period: {periodLabel(report.header.period)}
              </p>
              <p className="text-[11px]" style={{ color: SUB }}>
                Generated {report.header.generatedAtHst}
              </p>
              {report.incomplete && (
                <p className="mt-1 text-[11px] font-semibold" style={{ color: WARN }}>
                  Some values are unavailable or unpriced — totals shown are partial.
                </p>
              )}
            </div>
          </div>

          {/* Buttons */}
          <div className="mt-3 flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void generate()}
              disabled={loading}
              className="min-h-11 rounded-xl text-[12px] font-bold disabled:opacity-50"
              style={{ background: A, color: '#fff' }}
            >
              Generate Report
            </button>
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
              onClick={handlePrint}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              Print Report
            </button>
            <button
              type="button"
              onClick={() => void doShare()}
              className="min-h-11 rounded-xl border px-4 text-[12px] font-bold"
              style={{ borderColor: HAIRLINE, background: '#fff', color: INK }}
            >
              Share Report
            </button>
          </div>

          {/* Prompt for blank prepared-by / signature on consolidated */}
          {report.data.type === 'consolidated' && (
            <p className="mt-2 text-[11px]" style={{ color: SUB }}>
              Prepared-by and signature lines are provided blank on the printed report for manual completion.
            </p>
          )}

          <div className="mt-4 overflow-x-auto">
            <AuditPreview report={report} />
          </div>
        </section>
      )}
    </div>
  );
}

/* ── On-screen preview tables ── */

function AuditPreview({ report }: { report: BuiltLiquorAuditReport }) {
  const d = report.data;
  if (d.type === 'liquor-summary') {
    const r = d.report;
    return (
      <div className="space-y-2">
        <Table
          headers={['Product', 'SKU', 'Category', 'Location', 'Qty', 'UOM', 'Unit cost', 'Ext. value']}
          rows={r.lines.map((l) => [
            l.name, l.sku, l.category, l.location, String(l.quantity), l.uom,
            money(l.unitCost) + (l.unpriced ? ' *' : ''),
            l.extendedValue == null ? '—' : money(l.extendedValue),
          ])}
          footer={[`${r.lines.length} items`, '', '', '', '', '', 'Total', money(r.totalExtendedValue)]}
        />
        {r.unpricedCount > 0 && (
          <p className="text-[11px]" style={{ color: UNPRICED }}>
            * {r.unpricedCount} item(s) have no recorded unit cost and are excluded from the total.
          </p>
        )}
      </div>
    );
  }
  if (d.type === 'purchase-history') {
    const r = d.report;
    return (
      <Table
        headers={['Invoice', 'Date', 'Supplier', 'Product', 'SKU', 'Category', 'Qty', 'UOM', 'Unit cost', 'Line total']}
        rows={r.lines.map((l) => [
          l.invoiceNumber, l.invoiceDate, l.supplier, l.product, l.sku, l.category,
          String(l.quantity), l.uom, money(l.unitCost), money(l.lineTotal),
        ])}
        footer={[`${r.lines.length} lines`, '', '', '', '', '', '', '', 'Total', money(r.total)]}
      />
    );
  }
  if (d.type === 'supplier-summary') {
    const r = d.report;
    return (
      <Table
        headers={['Supplier', 'Invoices', 'Lines', 'Categories', 'Total']}
        rows={r.rows.map((s) => [
          s.supplier, String(s.invoiceCount), String(s.lineCount), s.categories.join(', '),
          s.total == null ? '—' : money(s.total),
        ])}
        footer={['Total', '', '', '', money(r.grandTotal)]}
      />
    );
  }
  if (d.type === 'physical-count') {
    const r = d.report;
    return (
      <Table
        headers={['Product', 'SKU', 'Category', 'Location', 'Counted qty', 'Count date', 'Counted by']}
        rows={r.lines.map((l) => [
          l.name, l.sku, l.category, l.location, String(l.countedQuantity), l.countDate, l.countedBy,
        ])}
        footer={['', '', '', '', `${r.lines.length} counts`, '', '']}
      />
    );
  }
  if (d.type === 'liquor-movement') {
    const r = d.report;
    return (
      <Table
        headers={['Date/Time', 'Type', 'Item', 'SKU', 'Location', 'Qty', 'UOM', 'Unit cost', 'Ext. cost', 'Direction', 'Reference']}
        rows={r.lines.map((l) => [
          l.transactedAt, l.type, l.itemName, l.sku, l.location, String(l.quantity), l.uom,
          money(l.unitCost), money(l.extendedCost), l.direction, l.reference,
        ])}
        footer={['', '', '', '', '', '', '', '', `In ${money(r.grossIn)}   Out ${money(r.grossOut)}`, '', '']}
      />
    );
  }

  // Consolidated
  const r = d.report;
  return (
    <div className="space-y-4">
      <ConsolidatedMeta report={report} />
      <SubTable
        title="Liquor inventory summary"
        headers={['Product', 'SKU', 'Category', 'Location', 'Qty', 'UOM', 'Ext. value']}
        rows={r.summary.lines.map((l) => [
          l.name, l.sku, l.category, l.location, String(l.quantity), l.uom,
          l.extendedValue == null ? '—' : money(l.extendedValue),
        ])}
      />
      <SubTable
        title="Alcohol purchases by supplier"
        headers={['Supplier', 'Invoices', 'Lines', 'Total']}
        rows={r.suppliers.rows.map((s) => [
          s.supplier, String(s.invoiceCount), String(s.lineCount),
          s.total == null ? '—' : money(s.total),
        ])}
      />
      <SubTable
        title="Purchase detail"
        headers={['Invoice', 'Date', 'Supplier', 'Product', 'Qty', 'UOM', 'Cost']}
        rows={r.purchases.lines.map((l) => [
          l.invoiceNumber, l.invoiceDate, l.supplier, l.product, String(l.quantity), l.uom, money(l.lineTotal),
        ])}
      />
      <SubTable
        title="Physical counts"
        headers={['Product', 'Location', 'Counted qty', 'Count date', 'Counted by']}
        rows={r.counts.lines.map((l) => [
          l.name, l.location, String(l.countedQuantity), l.countDate, l.countedBy,
        ])}
      />
      <SubTable
        title="Recorded movements"
        headers={['Date/Time', 'Type', 'Item', 'Location', 'Qty', 'Ext. cost']}
        rows={r.movement.lines.map((l) => [
          l.transactedAt, l.type, l.itemName, l.location, String(l.quantity), money(l.extendedCost),
        ])}
      />
      <div className="grid grid-cols-2 gap-2 text-[12px]" style={{ color: INK }}>
        <div>Beginning inventory: <b>{money(r.beginningInventory)}</b></div>
        <div>Ending inventory: <b>{money(r.endingInventory)}</b></div>
        <div>Purchases total: <b>{money(r.purchases.total)}</b></div>
        <div>License: <b>{r.licenseInfo}</b></div>
      </div>
    </div>
  );
}

function ConsolidatedMeta({ report }: { report: BuiltLiquorAuditReport }) {
  if (report.data.type !== 'consolidated') return null;
  const r = report.data.report;
  return (
    <div className="rounded-xl border p-3 text-[12px]" style={{ borderColor: HAIRLINE, color: INK }}>
      <p><b>{LIQUOR_COMPANY_NAME}</b></p>
      <p>Reporting period: {periodLabel(report.header.period)}</p>
      <p>Liquor license: {r.licenseInfo}</p>
      <p>Generated {report.header.generatedAtHst}</p>
      <p className="mt-2 text-[11px]" style={{ color: SUB }}>
        This report is compiled from current inventory records for audit preparation and is not a
        certified government form.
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
              <td key={ci} className="whitespace-nowrap p-2 align-top">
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
              <td key={i} className="whitespace-nowrap border-t p-2 font-bold" style={{ borderColor: HAIRLINE, color: INK }}>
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
      <h3 className="mb-1 text-[12px] font-bold uppercase tracking-[0.08em]" style={{ color: SUB }}>
        {title}
      </h3>
      <Table headers={headers} rows={rows} />
    </div>
  );
}

/* ── Export helpers ── */

function auditColumnHeaders(report: BuiltLiquorAuditReport): string[] {
  const d = report.data;
  if (d.type === 'liquor-summary')
    return ['Product', 'SKU', 'Category', 'Location', 'Quantity', 'UOM', 'Unit cost', 'Extended value'];
  if (d.type === 'purchase-history')
    return ['Invoice', 'Date', 'Supplier', 'Product', 'SKU', 'Category', 'Quantity', 'UOM', 'Unit cost', 'Line total'];
  if (d.type === 'supplier-summary')
    return ['Supplier', 'Invoices', 'Lines', 'Categories', 'Total'];
  if (d.type === 'physical-count')
    return ['Product', 'SKU', 'Category', 'Location', 'Counted quantity', 'Count date', 'Counted by'];
  if (d.type === 'liquor-movement')
    return ['Date/Time', 'Type', 'Item', 'SKU', 'Location', 'Quantity', 'UOM', 'Unit cost', 'Extended cost', 'Direction', 'Reference'];
  return [
    'Section', 'Supplier', 'Invoice', 'Date', 'Product', 'SKU', 'Category', 'Quantity', 'UOM', 'Cost',
  ];
}

function auditColumnRows(report: BuiltLiquorAuditReport): string[][] {
  const d = report.data;
  if (d.type === 'liquor-summary')
    return d.report.lines.map((l) => [
      l.name, l.sku, l.category, l.location, String(l.quantity), l.uom,
      l.unitCost == null ? '' : String(l.unitCost),
      l.extendedValue == null ? '' : String(l.extendedValue),
    ]);
  if (d.type === 'purchase-history')
    return d.report.lines.map((l) => [
      l.invoiceNumber, l.invoiceDate, l.supplier, l.product, l.sku, l.category,
      String(l.quantity), l.uom,
      l.unitCost == null ? '' : String(l.unitCost),
      l.lineTotal == null ? '' : String(l.lineTotal),
    ]);
  if (d.type === 'supplier-summary')
    return d.report.rows.map((s) => [
      s.supplier, String(s.invoiceCount), String(s.lineCount), s.categories.join(', '),
      s.total == null ? '' : String(s.total),
    ]);
  if (d.type === 'physical-count')
    return d.report.lines.map((l) => [
      l.name, l.sku, l.category, l.location, String(l.countedQuantity), l.countDate, l.countedBy,
    ]);
  if (d.type === 'liquor-movement')
    return d.report.lines.map((l) => [
      l.transactedAt, l.type, l.itemName, l.sku, l.location, String(l.quantity), l.uom,
      l.unitCost == null ? '' : String(l.unitCost),
      l.extendedCost == null ? '' : String(l.extendedCost),
      l.direction, l.reference,
    ]);
  const r = d.report;
  return [
    ...r.suppliers.rows.map((s) => ['Supplier', s.supplier, '', '', '', '', '', '', '', s.total == null ? '' : String(s.total)]),
    ...r.purchases.lines.map((l) => [
      'Purchase', l.supplier, l.invoiceNumber, l.invoiceDate, l.product, l.sku, l.category,
      String(l.quantity), l.uom, l.lineTotal == null ? '' : String(l.lineTotal),
    ]),
    ...r.counts.lines.map((l) => ['Count', '', '', l.countDate, l.name, l.sku, l.category, String(l.countedQuantity), '', '']),
    ...r.movement.lines.map((l) => ['Movement', '', '', l.transactedAt, l.itemName, l.sku, l.category, String(l.quantity), l.uom, l.extendedCost == null ? '' : String(l.extendedCost)]),
  ];
}

function auditFileName(report: BuiltLiquorAuditReport): string {
  const date = new Date().toISOString().slice(0, 10);
  return `${report.kind}-${date}`;
}

/* ── PDF (US Letter, paginated) helpers ── */

const PAGE_W = 1224; // 612pt * 2 render scale
const PAGE_H = 1584; // 792pt * 2 render scale

function pdfPageShell(title: string, metaLines: string[], tableHtml: string | null, pageNo: number, pageCount: number): string {
  const meta = metaLines.map((m) => `<div class="meta">${m}</div>`).join('');
  const footer = `<div class="footer">${esc(LIQUOR_COMPANY_NAME)} — ${esc(title)} &nbsp;·&nbsp; Page ${pageNo} of ${pageCount}</div>`;
  return `<div class="page">${meta}${tableHtml ?? ''}${footer}</div>`;
}

/**
 * Build one US-Letter-sized page per table. Each page repeats the table header block,
 * carries a footer with page number, and is sized to the render canvas so that
 * `htmlPagesToPdfBase64` yields proper Letter pagination.
 */
function auditPdfPages(report: BuiltLiquorAuditReport): string[] {
  const title = KIND_LABEL[report.kind];
  const metaLines = [
    `<b>${esc(LIQUOR_COMPANY_NAME)}</b>`,
    `<b>${esc(title)}</b>`,
    `Reporting period: ${esc(periodLabel(report.header.period))}`,
    `Authorized by: Maui County DLC audit preparation`,
    `Liquor license: Unavailable`,
    `Generated: ${esc(report.header.generatedAtHst)}`,
    report.incomplete ? 'Note: some values are unavailable or unpriced.' : '',
  ].filter(Boolean);

  const htmlTable = (headers: string[], rows: string[][], footer?: string[]): string => {
    const thead = `<tr>${headers.map((h) => `<th>${esc(h)}</th>`).join('')}</tr>`;
    const tbody = rows.map((row) => `<tr>${row.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>`).join('');
    const tfoot = footer ? `<tr class="foot">${footer.map((c) => `<td>${esc(c)}</td>`).join('')}</tr>` : '';
    return `<table>${thead}${tbody}${tfoot}</table>`;
  };

  const style = `
    <style>
      * { box-sizing: border-box; }
      html, body { margin: 0; padding: 0; }
      .page { width: ${PAGE_W}px; height: ${PAGE_H}px; padding: 56px 60px 72px; position: relative;
              font-family: system-ui, -apple-system, sans-serif; color: #0f2233; background: #fff; }
      .meta { font-size: 22px; line-height: 1.5; }
      .meta b { font-size: 30px; }
      table { width: 100%; border-collapse: collapse; margin-top: 22px; font-size: 19px; }
      th { text-align: left; font-weight: 700; text-transform: uppercase; letter-spacing: 0.04em;
           border-bottom: 2px solid #0f2233; padding: 8px 10px; white-space: nowrap; color: #5c7386; }
      td { padding: 7px 10px; border-bottom: 1px solid #cfe3ef; vertical-align: top; }
      tr.foot td { border-top: 2px solid #0f2233; border-bottom: none; font-weight: 700; }
      .footer { position: absolute; left: 60px; right: 60px; bottom: 40px; font-size: 18px;
                color: #5c7386; border-top: 1px solid #cfe3ef; padding-top: 10px; }
      .sig { display: inline-block; margin-top: 20px; min-width: 420px; }
      .sig .line { border-bottom: 1px solid #0f2233; height: 40px; margin-top: 46px; }
    </style>
  `;

  const d = report.data;
  const pages: string[] = [];

  if (d.type === 'liquor-summary') {
    const r = d.report;
    const table = htmlTable(
      ['Product', 'SKU', 'Category', 'Location', 'Qty', 'UOM', 'Unit cost', 'Ext. value'],
      r.lines.map((l) => [
        l.name, l.sku, l.category, l.location, String(l.quantity), l.uom,
        money(l.unitCost) + (l.unpriced ? ' *' : ''), l.extendedValue == null ? '—' : money(l.extendedValue),
      ]),
      [`${r.lines.length} items`, '', '', '', '', '', 'Total', money(r.totalExtendedValue)],
    );
    pages.push(pdfPageShell(title, metaLines, table, 1, 1));
  } else if (d.type === 'purchase-history') {
    const r = d.report;
    const table = htmlTable(
      ['Invoice', 'Date', 'Supplier', 'Product', 'SKU', 'Category', 'Qty', 'UOM', 'Unit cost', 'Line total'],
      r.lines.map((l) => [
        l.invoiceNumber, l.invoiceDate, l.supplier, l.product, l.sku, l.category,
        String(l.quantity), l.uom, money(l.unitCost), money(l.lineTotal),
      ]),
      [`${r.lines.length} lines`, '', '', '', '', '', '', '', 'Total', money(r.total)],
    );
    pages.push(pdfPageShell(title, metaLines, table, 1, 1));
  } else if (d.type === 'supplier-summary') {
    const r = d.report;
    const table = htmlTable(
      ['Supplier', 'Invoices', 'Lines', 'Categories', 'Total'],
      r.rows.map((s) => [s.supplier, String(s.invoiceCount), String(s.lineCount), s.categories.join(', '), s.total == null ? '—' : money(s.total)]),
      ['Total', '', '', '', money(r.grandTotal)],
    );
    pages.push(pdfPageShell(title, metaLines, table, 1, 1));
  } else if (d.type === 'physical-count') {
    const r = d.report;
    const table = htmlTable(
      ['Product', 'SKU', 'Category', 'Location', 'Counted qty', 'Count date', 'Counted by'],
      r.lines.map((l) => [l.name, l.sku, l.category, l.location, String(l.countedQuantity), l.countDate, l.countedBy]),
    );
    pages.push(pdfPageShell(title, metaLines, table, 1, 1));
  } else if (d.type === 'liquor-movement') {
    const r = d.report;
    const table = htmlTable(
      ['Date/Time', 'Type', 'Item', 'SKU', 'Location', 'Qty', 'UOM', 'Unit cost', 'Ext. cost', 'Direction', 'Reference'],
      r.lines.map((l) => [
        l.transactedAt, l.type, l.itemName, l.sku, l.location, String(l.quantity), l.uom,
        money(l.unitCost), money(l.extendedCost), l.direction, l.reference,
      ]),
    );
    pages.push(pdfPageShell(title, metaLines, table, 1, 1));
  } else {
    const r = d.report;
    const sections: { heading: string; table: string }[] = [];
    sections.push({
      heading: 'Liquor inventory summary',
      table: htmlTable(
        ['Product', 'SKU', 'Category', 'Location', 'Qty', 'UOM', 'Ext. value'],
        r.summary.lines.map((l) => [l.name, l.sku, l.category, l.location, String(l.quantity), l.uom, l.extendedValue == null ? '—' : money(l.extendedValue)]),
      ),
    });
    sections.push({
      heading: 'Alcohol purchases by supplier',
      table: htmlTable(
        ['Supplier', 'Invoices', 'Lines', 'Total'],
        r.suppliers.rows.map((s) => [s.supplier, String(s.invoiceCount), String(s.lineCount), s.total == null ? '—' : money(s.total)]),
      ),
    });
    sections.push({
      heading: 'Purchase detail',
      table: htmlTable(
        ['Invoice', 'Date', 'Supplier', 'Product', 'Qty', 'UOM', 'Cost'],
        r.purchases.lines.map((l) => [l.invoiceNumber, l.invoiceDate, l.supplier, l.product, String(l.quantity), l.uom, money(l.lineTotal)]),
      ),
    });
    sections.push({
      heading: 'Physical counts',
      table: htmlTable(
        ['Product', 'Location', 'Counted qty', 'Count date', 'Counted by'],
        r.counts.lines.map((l) => [l.name, l.location, String(l.countedQuantity), l.countDate, l.countedBy]),
      ),
    });
    sections.push({
      heading: 'Recorded movements',
      table: htmlTable(
        ['Date/Time', 'Type', 'Item', 'Location', 'Qty', 'Ext. cost'],
        r.movement.lines.map((l) => [l.transactedAt, l.type, l.itemName, l.location, String(l.quantity), money(l.extendedCost)]),
      ),
    });

    const totalsHtml = `<div class="meta" style="margin-top:20px">
        <div>Beginning inventory: <b>${esc(money(r.beginningInventory))}</b></div>
        <div>Ending inventory: <b>${esc(money(r.endingInventory))}</b></div>
        <div>Purchases total: <b>${esc(money(r.purchases.total))}</b></div>
        <div>
          <span class="sig">Prepared by<div class="line"></div></span>
          <span class="sig">Signature<div class="line"></div></span>
        </div>
      </div>`;

    // One page per section, with page numbers.
    const allSections = sections.map((s) => `<h2>${esc(s.heading)}</h2>${s.table}`);
    const pageCount = allSections.length + 1;
    allSections.forEach((section, i) => {
      pages.push(pdfPageShell(title, metaLines, section, i + 1, pageCount));
    });
    pages.push(pdfPageShell(title, metaLines, totalsHtml, pageCount, pageCount));
  }

  const wrapped = pages.map((page) => `<!doctype html><html><head><meta charset="utf-8"><title>${esc(title)}</title>${style}</head><body>${page}</body></html>`);
  return wrapped;
}
