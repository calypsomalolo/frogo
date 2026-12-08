import { ChevronRight, ClipboardList } from 'lucide-react';
import { longDate, type BriefingItem } from '@/lib/maintenanceBriefingRules';

const CATEGORY_STYLE: Record<BriefingItem['category'], string> = {
  safety: 'border-red-300 bg-red-50 text-red-900',
  corrective: 'border-orange-300 bg-orange-50 text-orange-900',
  inspection: 'border-violet-300 bg-violet-50 text-violet-900',
  routine: 'border-emerald-300 bg-emerald-50 text-emerald-900',
  general: 'border-gray-300 bg-gray-100 text-gray-700',
};

export function ItemCard({ item, onOpen }: { item: BriefingItem; onOpen: () => void }) {
  const hasCost = item.cost.trim().length > 0;
  const hasParts = item.parts.trim().length > 0;
  const hasHours = item.hours.trim().length > 0;
  const hasNotes = item.notes.trim().length > 0;
  const hasReason = item.recordedReason.length > 0;
  const hasExplanation = item.explanation.length > 0;
  const hasFollowUp = item.followUp.length > 0;
  return <article className="px-5 py-5">
    <div className="flex flex-wrap items-start gap-3">
      <div className="min-w-0 flex-1">
        <p className="text-lg font-black leading-tight text-black">{item.headline}</p>
        <p className="mt-1 text-sm text-gray-600">{item.system || 'Fleet maintenance'}</p>
      </div>
      <button onClick={onOpen} aria-label={`View the maintenance record for ${item.headline}`} className="flex min-h-11 items-center gap-1 rounded-xl border border-gray-300 bg-white px-3 text-xs font-black text-gray-900">View Record<ChevronRight size={15} /></button>
    </div>
    <div className="mt-3 flex flex-wrap gap-2">
      <span className={`rounded-md border px-2.5 py-1 text-xs font-bold ${CATEGORY_STYLE[item.category]}`}>{item.categoryLabel}</span>
      <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">Completed {longDate(item.completedOn)}</span>
      <span className="rounded-md border border-gray-300 bg-gray-100 px-2.5 py-1 text-xs font-bold text-gray-700">{item.person || 'Crew not recorded'}</span>
      {item.majorRepair && <span className="rounded-md border border-orange-300 bg-orange-50 px-2.5 py-1 text-xs font-bold text-orange-900">Major repair</span>}
    </div>
    {hasReason && <p className="mt-3 text-sm leading-6 text-gray-800"><span className="font-bold">Why it was done: </span>{item.recordedReason}</p>}
    {hasExplanation && <p className="mt-2 text-sm leading-6 text-gray-700">{item.explanation}</p>}
    {hasNotes && <p className="mt-3 whitespace-pre-wrap text-sm leading-6 text-gray-700">{item.notes}</p>}
    <dl className="mt-3 grid gap-x-6 gap-y-2 sm:grid-cols-2">
      {hasHours && <Detail label="Recorded hours" value={item.hours} />}
      {hasParts && <Detail label="Parts and materials" value={item.parts} />}
      {hasCost && <Detail label="Recorded cost" value={`$${item.cost}`} />}
      {item.interval.trim().length > 0 && <Detail label="Next service recorded" value={item.interval} />}
    </dl>
    {hasFollowUp && <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3">
      <p className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wide text-amber-800"><ClipboardList size={14} />Follow-up recorded</p>
      <ul className="mt-1.5 space-y-1">{item.followUp.map((note) => <li key={note} className="text-sm leading-6 text-amber-900">{note}</li>)}</ul>
    </div>}
  </article>;
}

function Detail({ label, value }: { label: string; value: string }) {
  return <div className="min-w-0"><dt className="text-[10px] font-bold uppercase tracking-wide text-gray-500">{label}</dt><dd className="mt-0.5 whitespace-pre-wrap text-sm leading-6 text-gray-900">{value}</dd></div>;
}

export function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return <div className="rounded-xl border border-gray-200 bg-[#F7F8FA] p-4">
    <p className={`text-3xl font-black tabular-nums ${tone ?? 'text-black'}`}>{value}</p>
    <p className="mt-1 text-xs font-bold uppercase tracking-wide text-gray-500">{label}</p>
  </div>;
}
