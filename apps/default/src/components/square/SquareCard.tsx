/**
 * Shared card shell + Hawaii time formatting for the administrator-only
 * Square connection screens. Presentation only; handles no credentials.
 */

import type { ReactNode } from 'react';

export function SquareCard({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
}) {
  return (
    <section className="overflow-hidden rounded-2xl border border-sky-700/40 bg-[#07111f]/90 backdrop-blur-sm">
      <div className="border-b border-sky-800/40 px-4 py-3">
        <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">{title}</p>
        {subtitle != null && <p className="mt-1 text-xs text-white/50">{subtitle}</p>}
      </div>
      <div className="px-4 py-3">{children}</div>
    </section>
  );
}

export function formatHawaiiTime(iso: string | null): string {
  if (iso == null) return 'No successful test yet';
  try {
    const stamp = new Date(iso).toLocaleString('en-US', {
      timeZone: 'Pacific/Honolulu',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
    return `${stamp} HST`;
  } catch {
    return 'No successful test yet';
  }
}
