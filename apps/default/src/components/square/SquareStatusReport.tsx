/**
 * Administrator-only Square Connection Status report and read-only capability
 * findings. Renders stored test results; never handles credentials and never
 * displays an authentication header.
 */

import type { SquareCapabilityCheck } from '@/lib/squareConnection';
import type { SquareLocationSummary } from '@/stores/squareConnectionStore';
import { SquareCard, formatHawaiiTime } from './SquareCard';

export function SquareStatusReport({
  lastSuccessAt,
  businessName,
  locations,
}: {
  lastSuccessAt: string | null;
  businessName: string | null;
  locations: SquareLocationSummary[];
}) {
  const hasLocations = locations.length > 0;

  return (
    <SquareCard title="Square Connection Status" subtitle="Administrator view">
      <dl className="space-y-2 text-xs">
        <div className="flex items-center justify-between gap-3">
          <dt className="text-white/45">State</dt>
          <dd className="font-bold text-emerald-300">Connected</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="text-white/45">Environment</dt>
          <dd className="font-semibold text-sky-200">Production</dd>
        </div>
        <div className="flex items-center justify-between gap-3">
          <dt className="shrink-0 text-white/45">Last successful test</dt>
          <dd className="text-right font-semibold text-white/75">{formatHawaiiTime(lastSuccessAt)}</dd>
        </div>
        <div className="flex items-start justify-between gap-3">
          <dt className="shrink-0 text-white/45">Square business name</dt>
          <dd className="min-w-0 truncate text-right font-semibold text-white/75">
            {businessName ?? 'Not provided by Square'}
          </dd>
        </div>
      </dl>

      <p className="mt-4 text-[10px] font-bold uppercase tracking-widest text-sky-500">
        Accessible locations ({locations.length})
      </p>

      {!hasLocations ? (
        <p className="mt-2 text-[11px] leading-relaxed text-white/40">
          The credentials authenticate, but this Production account returned no locations.
        </p>
      ) : (
        <ul className="mt-2 space-y-2">
          {locations.map(loc => (
            <li key={loc.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2">
              <div className="flex items-start justify-between gap-2">
                <p className="min-w-0 truncate text-[11.5px] font-semibold text-white/85">{loc.name}</p>
                {loc.status != null && (
                  <span className="shrink-0 text-[9.5px] font-bold uppercase tracking-widest text-emerald-400">
                    {loc.status}
                  </span>
                )}
              </div>
              <p className="mt-1 break-all font-mono text-[10px] text-white/45">{loc.id}</p>
              {loc.city != null && <p className="mt-0.5 text-[10px] text-white/35">{loc.city}</p>}
            </li>
          ))}
        </ul>
      )}
    </SquareCard>
  );
}

export function SquareCapabilityList({ checks }: { checks: SquareCapabilityCheck[] }) {
  if (checks.length === 0) return null;

  return (
    <ul className="mt-3 space-y-2">
      {checks.map(check => (
        <li key={check.id} className="rounded-xl border border-white/[0.07] bg-white/[0.02] px-3 py-2.5">
          <div className="flex items-start justify-between gap-2">
            <p className="text-[11.5px] font-semibold text-white/85">{check.label}</p>
            <span
              className={`shrink-0 text-[9.5px] font-bold uppercase tracking-widest ${
                check.ok ? 'text-emerald-400' : 'text-amber-400'
              }`}
            >
              {check.ok ? 'Available' : 'Unavailable'}
            </span>
          </div>
          <p className="mt-1 text-[10.5px] leading-relaxed text-white/45">{check.detail}</p>
          <p className="mt-1 font-mono text-[9.5px] text-white/30">{check.endpoint}</p>
        </li>
      ))}
    </ul>
  );
}
