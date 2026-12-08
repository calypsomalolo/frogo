/**
 * Administrator-only Square sync diagnostics for Commission Reports.
 *
 * Shows exactly what Square returned for the last sales read: per-endpoint HTTP
 * statuses and sanitized errors, the location id queried, the requested date
 * range in Hawaii Standard Time (and the UTC bounds sent to Square), the count
 * of orders/payments/refunds, and the raw gross/discount/refund/tax/tip amounts
 * Square returned before any commission calculation.
 *
 * No credential is ever rendered: error strings already pass through the
 * sanitizer, and this component adds no token or key anywhere.
 */

import type { SquareSalesDiagnostics } from '@/lib/commissionSquare';
import { Notice, SectionCard, StatTile } from './CommissionUi';

function dollars(cents: number | null): string {
  return cents == null ? '—' : `$${(cents / 100).toFixed(2)}`;
}

function statusLabel(status: number): string {
  if (status === 0) return 'No response';
  if (status >= 200 && status < 300) return `OK (${status})`;
  return `Error (${status})`;
}

function EndpointRow({ label, status, count, pages, error }: {
  label: string;
  status: number;
  count: number;
  pages: number;
  error: string | null;
}) {
  const ok = status >= 200 && status < 300;
  return (
    <div className="rounded-xl border border-black/20 bg-white px-3 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="text-xs font-bold text-black">{label}</p>
          <p className={`mt-0.5 text-[11px] tabular-nums ${ok ? 'text-emerald-700' : 'text-red-700'}`}>
            {statusLabel(status)}
            {ok ? ' · ' : ' · '}
            {count} record{count === 1 ? '' : 's'} · {pages} page{pages === 1 ? '' : 's'}
          </p>
        </div>
      </div>
      {!ok && error != null && (
        <p className="mt-1.5 break-words text-[11px] leading-relaxed text-red-700">{error}</p>
      )}
    </div>
  );
}

export function SquareSyncDiagnostics({ diagnostics }: { diagnostics: SquareSalesDiagnostics | null }) {
  if (diagnostics == null) {
    return (
      <SectionCard title="Square sync diagnostics" subtitle="Run a Square sync to see what Square returned." accent="sky">
        <Notice tone="info">
          No Square sync has run yet in this session. The figures here appear after the next sync, and stay empty
          when the read returns nothing, so a missing day is visible rather than silently written as zero.
        </Notice>
      </SectionCard>
    );
  }

  const { financials } = diagnostics;

  return (
    <SectionCard title="Square sync diagnostics" subtitle="Last Square read, straight from the API before commission math." accent="sky">
      {diagnostics.emptyButSuccessful && (
        <div className="mb-2.5">
          <Notice tone="warn">
            Square answered normally on every endpoint but returned no orders, payments or refunds for this window.
            No sales were saved and the Last Synchronization time was not changed.
          </Notice>
        </div>
      )}

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
        <StatTile label="Location ID queried" value={diagnostics.locationId || '—'} tone="muted" />
        <StatTile label="Reporting date (HST)" value={diagnostics.reportingDate || '—'} tone="muted" />
        <StatTile label="Range start (HST)" value={diagnostics.startHst} tone="muted" />
        <StatTile label="Range end (HST)" value={diagnostics.endHst} tone="muted" />
      </div>

      <p className="mt-2 text-[11px] text-black/45">
        UTC sent to Square: {diagnostics.startUtc || '—'} to {diagnostics.endUtc || '—'}
      </p>

      <div className="mt-3 space-y-1.5">
        <EndpointRow label="Orders" status={diagnostics.orders.status} count={diagnostics.orders.count} pages={diagnostics.orders.pages} error={diagnostics.orders.error} />
        <EndpointRow label="Payments" status={diagnostics.payments.status} count={diagnostics.payments.count} pages={diagnostics.payments.pages} error={diagnostics.payments.error} />
        <EndpointRow label="Refunds" status={diagnostics.refunds.status} count={diagnostics.refunds.count} pages={diagnostics.refunds.pages} error={diagnostics.refunds.error} />
      </div>

      <div className="mt-3">
        <p className="mb-1.5 text-[10px] font-semibold uppercase tracking-wider text-black/45">Raw amounts from Square</p>
        <p className="mb-2 text-[11px] text-black/45">
          A dash means Square did not return that figure (the endpoint failed or was never reached), never a real zero.
        </p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <StatTile label="Gross sales" value={dollars(financials.grossSalesCents)} tone={financials.grossSalesCents == null ? 'muted' : 'positive'} />
          <StatTile label="Discounts" value={dollars(financials.discountCents)} tone="muted" />
          <StatTile label="Refunds" value={dollars(financials.refundCents)} tone="muted" />
          <StatTile label="Sales tax" value={dollars(financials.taxCents)} tone="muted" />
          <StatTile label="Credit card tips" value={dollars(financials.tipsCents)} tone={financials.tipsCents == null ? 'muted' : 'positive'} />
        </div>
      </div>
    </SectionCard>
  );
}
