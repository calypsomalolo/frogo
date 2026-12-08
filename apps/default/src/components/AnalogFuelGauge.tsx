import { useState, useRef, useCallback, useEffect } from 'react';
import { Fuel, X } from 'lucide-react';

interface AnalogFuelGaugeProps {
  boatId: string;
  tankCapacity: number | null;
  initialPercent: number;
  onSave: (percent: number, gallons: number) => void;
  onCancel: () => void;
}

const ARC_START = 220;
const ARC_END = 320;
const ARC_RANGE = ARC_END - ARC_START;

function angleToPercent(angle: number): number {
  const clamped = Math.max(ARC_START, Math.min(ARC_END, angle));
  return Math.round(((clamped - ARC_START) / ARC_RANGE) * 100);
}

function percentToAngle(pct: number): number {
  return ARC_START + (pct / 100) * ARC_RANGE;
}

export function AnalogFuelGauge({ boatId, tankCapacity, initialPercent, onSave, onCancel }: AnalogFuelGaugeProps) {
  const [percent, setPercent] = useState(initialPercent);
  const svgRef = useRef<SVGSVGElement>(null);
  const dragging = useRef(false);

  const gallons = tankCapacity != null ? Math.round(tankCapacity * percent / 100) : null;

  const getAngleFromEvent = useCallback((e: MouseEvent | TouchEvent | React.MouseEvent | React.TouchEvent) => {
    const svg = svgRef.current;
    if (!svg) return null;
    const rect = svg.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let clientX: number, clientY: number;
    if ('touches' in e) {
      clientX = e.touches[0]?.clientX ?? (e as any).changedTouches[0]?.clientX ?? 0;
      clientY = e.touches[0]?.clientY ?? (e as any).changedTouches[0]?.clientY ?? 0;
    } else {
      clientX = e.clientX;
      clientY = e.clientY;
    }
    const dx = clientX - cx;
    const dy = clientY - cy;
    let angle = Math.atan2(dy, dx) * (180 / Math.PI);
    if (angle < 0) angle += 360;
    return angle;
  }, []);

  const updateFromEvent = useCallback((e: React.MouseEvent | React.TouchEvent | MouseEvent | TouchEvent) => {
    const angle = getAngleFromEvent(e);
    if (angle == null) return;
    if (angle >= ARC_START && angle <= ARC_END) {
      setPercent(angleToPercent(angle));
    }
  }, [getAngleFromEvent]);

  const handlePointerDown = useCallback((e: React.MouseEvent | React.TouchEvent) => {
    e.preventDefault();
    dragging.current = true;
    updateFromEvent(e);
    const onUp = () => { dragging.current = false; document.removeEventListener('mouseup', onUp); document.removeEventListener('touchend', onUp); };
    const onMove = (ev: MouseEvent | TouchEvent) => { if (dragging.current) updateFromEvent(ev); };
    document.addEventListener('mousemove', onMove);
    document.addEventListener('mouseup', onUp);
    document.addEventListener('touchmove', onMove);
    document.addEventListener('touchend', onUp);
  }, [updateFromEvent]);

  // For quick tap to snap
  const handleClick = useCallback((e: React.MouseEvent) => {
    if (dragging.current) return;
    updateFromEvent(e);
  }, [updateFromEvent]);

  const needleAngle = percentToAngle(percent);
  const needleRad = (needleAngle * Math.PI) / 180;

  const radius = 120;
  const cx = 160;
  const cy = 160;
  const innerR = 72;
  const outerR = 105;

  const arcPath = (startA: number, endA: number) => {
    const sr = (startA * Math.PI) / 180;
    const er = (endA * Math.PI) / 180;
    const x1o = cx + outerR * Math.cos(sr);
    const y1o = cy + outerR * Math.sin(sr);
    const x2o = cx + outerR * Math.cos(er);
    const y2o = cy + outerR * Math.sin(er);
    const x2i = cx + innerR * Math.cos(er);
    const y2i = cy + innerR * Math.sin(er);
    const x1i = cx + innerR * Math.cos(sr);
    const y1i = cy + innerR * Math.sin(sr);
    const la = endA - startA > 180 ? 1 : 0;
    return `M ${x1o} ${y1o} A ${outerR} ${outerR} 0 ${la} 1 ${x2o} ${y2o} L ${x2i} ${y2i} A ${innerR} ${innerR} 0 ${la} 0 ${x1i} ${y1i} Z`;
  };

  const segments = [
    { start: ARC_START, end: ARC_START + ARC_RANGE * 0.2, color: '#e53e3e' },
    { start: ARC_START + ARC_RANGE * 0.2, end: ARC_START + ARC_RANGE * 0.45, color: '#ecc94b' },
    { start: ARC_START + ARC_RANGE * 0.45, end: ARC_END, color: '#38a169' },
  ];

  const needleLen = outerR - 10;
  const nX = cx + needleLen * Math.cos(needleRad);
  const nY = cy + needleLen * Math.sin(needleRad);
  const baseR = 8;

  const tickAngles = [0, 25, 50, 75, 100];
  const tickLabels = ['E', '1/4', '1/2', '3/4', 'F'];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" onClick={onCancel}>
      <div
        className="bg-[#f8f6f2] rounded-2xl shadow-2xl border border-[#d4c9b0] max-w-[400px] w-full"
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-5 pt-4 pb-2">
          <div className="flex items-center gap-2 text-[#8b7355]">
            <Fuel className="w-5 h-5" />
            <span className="font-black text-sm uppercase tracking-wide">Fuel Gauge</span>
          </div>
          <button onClick={onCancel} className="text-[#8b7355] hover:text-[#5c4a33]">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* SVG Gauge */}
        <div className="flex justify-center px-2">
          <svg
            ref={svgRef}
            viewBox="0 0 320 320"
            className="w-full max-w-[340px] touch-none select-none"
            onMouseDown={handlePointerDown}
            onTouchStart={handlePointerDown}
            onClick={handleClick}
          >
            {/* Colored arc segments */}
            {segments.map((s) => (
              <path key={s.color} d={arcPath(s.start, s.end)} fill={s.color} opacity={0.85} />
            ))}

            {/* Tick marks */}
            {tickAngles.map((pct) => {
              const a = percentToAngle(pct);
              const rad = (a * Math.PI) / 180;
              const isMajor = pct % 25 === 0;
              const tickLen = isMajor ? 14 : 8;
              const t1r = outerR - 2;
              const t2r = outerR - tickLen;
              const x1 = cx + t1r * Math.cos(rad);
              const y1 = cy + t1r * Math.sin(rad);
              const x2 = cx + t2r * Math.cos(rad);
              const y2 = cy + t2r * Math.sin(rad);
              return <line key={`t-${pct}`} x1={x1} y1={y1} x2={x2} y2={y2} stroke="#111" strokeWidth={1.5} />;
            })}

            {/* Labels */}
            {tickAngles.map((pct) => {
              const a = percentToAngle(pct);
              const rad = (a * Math.PI) / 180;
              const lr = outerR + 16;
              const lx = cx + lr * Math.cos(rad);
              const ly = cy + lr * Math.sin(rad);
              return (
                <text key={`l-${pct}`} x={lx} y={ly} textAnchor="middle" dominantBaseline="middle"
                  className="fill-[#222] font-black" style={{ fontSize: 11 }}>
                  {tickLabels[tickAngles.indexOf(pct)]}
                </text>
              );
            })}

            {/* Needle */}
            <circle cx={cx} cy={cy} r={baseR} fill="#222" />
            <line x1={cx} y1={cy} x2={nX} y2={nY} stroke="#c53030" strokeWidth={2.5} strokeLinecap="round" />
            <circle cx={cx} cy={cy} r={4.5} fill="#c53030" />
          </svg>
        </div>

        {/* Center display */}
        <div className="text-center px-5 py-1">
          <div className="text-3xl font-black text-[#333]">
            {percent}%
          </div>
          {tankCapacity != null ? (
            <div className="text-sm font-semibold text-[#666]">
              ≈ {gallons} gallons
            </div>
          ) : (
            <div className="text-xs font-medium text-red-600 mt-0.5">
              Fuel tank capacity must be configured before gallons can be calculated.
            </div>
          )}
        </div>

        {/* Buttons */}
        <div className="flex gap-3 px-5 pb-5 pt-2">
          <button
            onClick={onCancel}
            className="flex-1 py-2.5 rounded-xl border-2 border-[#ccc] text-[#666] font-bold text-sm hover:bg-[#f0ece4] transition-colors"
          >
            Cancel
          </button>
          <button
            onClick={() => onSave(percent, gallons ?? 0)}
            className="flex-1 py-2.5 rounded-xl bg-[#2d5016] text-white font-bold text-sm hover:bg-[#3a6a1e] transition-colors"
          >
            Save
          </button>
        </div>
      </div>
    </div>
  );
}
