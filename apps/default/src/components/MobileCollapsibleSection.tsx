import type { ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';

/**
 * Mobile-only collapsible card: a tappable header (title + optional badge + arrow)
 * above a body that smoothly grows/shrinks. Collapsed state leaves no empty space
 * because the row-height itself animates via CSS grid rather than a max-height hack.
 * Used across Fleet Maintenance sections that need independent, persistent open state.
 */
export function MobileCollapsibleSection({
  open,
  onToggle,
  title,
  badge,
  children,
  ariaLabel,
  className = 'mb-4 overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm',
  bodyClassName = '',
}: {
  open: boolean;
  onToggle: () => void;
  title: ReactNode;
  badge?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
  className?: string;
  bodyClassName?: string;
}) {
  return (
    <section className={className}>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        aria-label={ariaLabel}
        className="flex min-h-14 w-full items-center gap-2 px-5 py-4 text-left"
      >
        <span className="flex min-w-0 flex-1 items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-base font-black tracking-wide text-black">{title}</span>
          {badge}
        </span>
        <ChevronDown size={20} className={`shrink-0 text-gray-500 transition-transform duration-300 ${open ? 'rotate-180' : ''}`} />
      </button>
      <div className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden">
          <div className={bodyClassName}>{children}</div>
        </div>
      </div>
    </section>
  );
}
