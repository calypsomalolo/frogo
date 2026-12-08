import { AlertTriangle, ChevronRight, ClipboardList } from 'lucide-react';
import { BOAT_COLORS } from '@/lib/maintenanceCalendar';
import type { ReportItem } from '@/lib/maintenanceBriefingReport';

const STATUS_STYLE: Record<string, string> = {
  Overdue: 'border-red-300 bg-red-50 text-red-900',
  'Due soon': 'border-orange-300 bg-orange-50 text-orange-900',
  Scheduled: 'border-sky-300 bg-sky-50 text-sky-900',
};

function statusClass(status: string): string {
  return STATUS_STYLE[status] ?? 'border-gray-300 bg-gray-100 text-gray-700';
}

const PRIORITY_STYLE: Record<string, string> = {
  Critical: 'border-red-300 bg-red-50 text-red-900',
  High: 'border-orange-300 bg-orange-50 text-orange-900',
  Medium: 'border-amber-300 bg-amber-50 text-amber-900',
  Low: 'border-gray-300 bg-gray-100 text-gray-700',
};

function priorityClass(priority: string): string {
  return PRIORITY_STYLE[priority] ?? 'border-gray-300 bg-gray-100 text-gray-700';
}

export function ReportItemCard({ item, onOpen }: { item: ReportItem; onOpen: () => void }) {
  const boatColor = BOAT_COLORS[item.boat] || '#64748b';
  const hasWorkOrder = item.raw.source === 'workorder';
  return (
    <button type="button" onClick={onOpen} aria-label={`View the maintenance record for ${item.title}`} className="w-full rounded-xl border border-gray-200 bg-white p-4 text-left shadow-sm active:bg-gray-50">
      <div className="flex items-start gap-3">
        <span className="mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: boatColor }} aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="text-base font-black leading-tight text-black">{item.title}</p>
          <p className="mt-0.5 text-sm text-gray-600">{item.boat} · {item.category}</p>
        </div>
        <ChevronRight size={18} className="mt-1 shrink-0 text-gray-400" />
      </div>
      {item.explanation && <p className="mt-2 text-sm leading-6 text-gray-700">{item.explanation}</p>}
      <div className="mt-3 flex flex-wrap gap-2">
        <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${statusClass(item.status)}`}>{item.status}</span>
        <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${priorityClass(item.priority)}`}>{item.priority}</span>
        <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">Due {item.dateLabel}{item.timeLabel ? ` · ${item.timeLabel}` : ''}</span>
        <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">{item.employee}</span>
        {hasWorkOrder && <span className="rounded-md border border-violet-300 bg-violet-50 px-2.5 py-1 text-xs font-bold text-violet-900">Work order</span>}
        {item.isSafetyCritical && <span className="flex items-center gap-1 rounded-md border border-red-300 bg-red-50 px-2.5 py-1 text-xs font-bold text-red-900"><AlertTriangle size={12} />Safety critical</span>}
        {item.isMajorRepair && <span className="rounded-md border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-900">Major repair</span>}
      </div>
      {item.relatedWorkOrder && <p className="mt-2 flex items-center gap-1.5 text-xs font-bold text-gray-600"><ClipboardList size={13} />Related work order: {item.relatedWorkOrder.item || item.relatedWorkOrder.title}</p>}
      {item.operationalNote && <p className="mt-2 rounded-lg border border-amber-200 bg-amber-50 p-2 text-xs leading-5 text-amber-900">{item.operationalNote}</p>}
    </button>
  );
}
