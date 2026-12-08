/**
 * Shared presentational pieces for Commission Reports. Paper-white + black
 * to match Maintenance Work Orders interface.
 */

import * as React from 'react';

export function SectionCard({
  step,
  title,
  subtitle,
  children,
  accent = 'emerald',
}: {
  step?: number;
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  accent?: 'emerald' | 'sky' | 'amber' | 'slate';
}) {
  const accentText =
    accent === 'sky'
      ? 'text-sky-600'
      : accent === 'amber'
        ? 'text-amber-700'
        : accent === 'slate'
          ? 'text-slate-700'
          : 'text-emerald-700';
  const accentBadge =
    accent === 'sky'
      ? 'bg-sky-100 text-sky-700 ring-sky-300'
      : accent === 'amber'
        ? 'bg-amber-100 text-amber-800 ring-amber-300'
        : accent === 'slate'
          ? 'bg-slate-100 text-slate-700 ring-slate-300'
          : 'bg-emerald-100 text-emerald-700 ring-emerald-300';

  return (
    <section className="rounded-2xl border border-black/20 bg-white p-4">
      <header className="mb-3 flex items-start gap-2.5">
        {step != null && (
          <span
            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-[11px] font-bold ring-1 tabular-nums ${accentBadge}`}
          >
            {step}
          </span>
        )}
        <div className="min-w-0">
          <h3 className={`text-[13px] font-bold uppercase tracking-wider ${accentText}`}>{title}</h3>
          {subtitle != null && <p className="mt-0.5 text-xs text-black/60">{subtitle}</p>}
        </div>
      </header>
      {children}
    </section>
  );
}

export function StatTile({
  label,
  value,
  tone = 'neutral',
}: {
  label: string;
  value: string;
  tone?: 'neutral' | 'positive' | 'sky' | 'amber' | 'muted';
}) {
  const valueTone =
    tone === 'positive'
      ? 'text-emerald-700'
      : tone === 'sky'
        ? 'text-sky-600'
        : tone === 'amber'
          ? 'text-amber-700'
          : tone === 'muted'
            ? 'text-black/45'
            : 'text-black';
  return (
    <div className="rounded-xl border border-black/20 bg-white px-3 py-2.5">
      <p className="text-[10px] font-semibold uppercase tracking-wider text-black/45">{label}</p>
      <p className={`mt-1 text-base font-bold tabular-nums ${valueTone}`}>{value}</p>
    </div>
  );
}

export function StatusPill({ status }: { status: string }) {
  const tone =
    status === 'Approved'
      ? 'bg-emerald-100 text-emerald-700 ring-emerald-300'
      : status === 'Draft'
        ? 'bg-amber-100 text-amber-800 ring-amber-300'
        : 'bg-slate-100 text-slate-700 ring-slate-300';
  return (
    <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${tone}`}>
      {status}
    </span>
  );
}

export function Notice({
  tone,
  children,
}: {
  tone: 'info' | 'warn' | 'error' | 'ok';
  children: React.ReactNode;
}) {
  const style =
    tone === 'warn'
      ? 'border-amber-300 bg-amber-50 text-amber-800'
      : tone === 'error'
        ? 'border-red-300 bg-red-50 text-red-800'
        : tone === 'ok'
          ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
          : 'border-sky-300 bg-sky-50 text-sky-800';
  return <p className={`rounded-xl border px-3 py-2.5 text-xs leading-relaxed ${style}`}>{children}</p>;
}

export function PrimaryButton({
  onClick,
  disabled,
  busy,
  children,
  variant = 'emerald',
}: {
  onClick: () => void;
  disabled?: boolean;
  busy?: boolean;
  children: React.ReactNode;
  variant?: 'emerald' | 'outline';
}) {
  const base =
    'inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl px-4 text-sm font-bold transition-colors disabled:cursor-not-allowed disabled:opacity-45';
  const skin =
    variant === 'outline'
      ? 'border border-black/20 bg-white text-black hover:bg-black/5'
      : 'bg-emerald-600 text-white hover:bg-emerald-700';
  return (
    <button type="button" onClick={onClick} disabled={disabled === true || busy === true} className={`${base} ${skin}`}>
      {busy === true && (
        <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-current border-t-transparent" />
      )}
      {children}
    </button>
  );
}

export function SkeletonRows({ count = 4 }: { count?: number }) {
  return (
    <div className="space-y-2.5">
      {Array.from({ length: count }).map((_, index) => (
        <div key={index} className="h-20 animate-pulse rounded-2xl border border-black/20 bg-black/5" />
      ))}
    </div>
  );
}
