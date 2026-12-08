import type { ReorderRecommendation } from '../../lib/inventoryPlanning';

export type ReorderCardPalette = {
  ink: string;
  sub: string;
  amber: string;
  red: string;
  hairline: string;
  slate: string;
  action: string;
  seen: string;
};

type Props = {
  item: ReorderRecommendation;
  palette: ReorderCardPalette;
  recording: boolean;
  onAdjust: () => void;
  onSeen: () => void;
};

export function formatMoney(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return '—';
  return `$${value.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function basisLabel(item: ReorderRecommendation): string {
  if (item.basis === 'verified-usage') return `Logged usage · ${item.consumption.entries} uses`;
  if (item.basis === 'purchasing-estimate') return 'Estimate · not usage';
  return 'Not counted';
}

export function ReorderSuggestionCard({ item, palette, recording, onAdjust, onSeen }: Props) {
  const noted = item.row.lastSuggested === item.suggestedUnits;
  const synthetic = item.rowId.indexOf('catalog:') === 0;

  return (
    <li
      className="rounded-[14px] border px-3 py-2.5"
      style={{ borderColor: palette.hairline, background: '#fffdf8' }}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <p className="truncate text-[12.5px] font-bold" style={{ color: palette.ink }}>{item.name}</p>
          <p className="mt-0.5 truncate text-[10.5px]" style={{ color: palette.sub }}>
            {item.sku || 'No SKU'} · {item.onHand === null ? 'not counted' : `${item.onHand} on hand`}
            {item.reorderPoint !== null ? ` · level ${item.reorderPoint}` : ''}
          </p>
        </div>
        <span
          className="shrink-0 rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
          style={{ background: palette.slate, color: palette.sub }}
        >
          {basisLabel(item)}
        </span>
      </div>
      <p
        className="mt-1.5 text-[13px] font-bold"
        style={{ color: item.urgency === 'order-now' ? palette.red : palette.amber }}
      >
        {item.headline}
      </p>
      <p className="mt-0.5 text-[11px] leading-relaxed" style={{ color: palette.sub }}>{item.reason}</p>
      {synthetic && (
        <p className="mt-1 text-[10.5px] font-bold" style={{ color: palette.amber }}>
          No stock row at this location yet. A count here starts its history.
        </p>
      )}
      <div className="mt-1.5 flex flex-wrap gap-1">
        {item.suggestedUnits !== null && (
          <span
            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
            style={{ background: palette.slate, color: palette.sub }}
          >
            ≈ {item.suggestedUnits} units
          </span>
        )}
        {item.suggestedCases !== null && item.packPerCase !== null && (
          <span
            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
            style={{ background: palette.slate, color: palette.sub }}
          >
            {item.suggestedCases} cases of {item.packPerCase}
          </span>
        )}
        {item.estimatedCost !== null && (
          <span
            className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
            style={{ background: palette.slate, color: palette.sub }}
          >
            ≈ {formatMoney(item.estimatedCost)} quoted
          </span>
        )}
        <span
          className="rounded-full px-1.5 py-0.5 text-[9.5px] font-bold"
          style={{ background: palette.slate, color: palette.sub }}
        >
          {item.leadTimeDays}d lead time
        </span>
      </div>
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={onAdjust}
          className="min-h-11 flex-1 rounded-lg border text-[11.5px] font-bold"
          style={{ borderColor: palette.hairline, background: '#ffffff', color: palette.action }}
        >
          {synthetic ? 'Set minimums' : 'Adjust settings'}
        </button>
        <button
          type="button"
          onClick={onSeen}
          disabled={recording || noted || item.suggestedUnits === null}
          className="min-h-11 flex-1 rounded-lg text-[11.5px] font-bold text-white transition-transform active:scale-[0.98] disabled:opacity-45"
          style={{ background: palette.seen }}
        >
          {noted ? 'Noted' : recording ? 'Saving…' : 'Note as seen'}
        </button>
      </div>
      {item.row.lastSuggested !== null && item.row.lastSuggested !== item.suggestedUnits && (
        <p className="mt-1.5 text-[10.5px]" style={{ color: palette.amber }}>
          Changed since last seen: it was {item.row.lastSuggested} units.
        </p>
      )}
    </li>
  );
}
