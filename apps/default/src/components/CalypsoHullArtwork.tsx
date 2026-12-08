import { useRef, useState } from 'react';
import type { FormEvent, PointerEvent } from 'react';
import { Check, Lock, Minus, Pencil, Plus, RefreshCw, Save, Trash2, X } from '@/lib/icons';
import { verifyManagerPasscode } from '@/lib/managerPasscode';

const VIEWBOX_WIDTH = 1000;
const VIEWBOX_HEIGHT = 448.3837;
const FALLBACK_ARTWORK = 'https://files.taskade.com/space-files/8c4e7741-157a-4a93-a8ea-203a2b077290/original/17031879-CB7C-4991-9BFD-A385CD863D1E.png';
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

export type NormalizedRegionPoint = { x: number; y: number };
type Space = { id: string; title: string; normalizedRegion: string; reviewNote: string };
type Gesture =
  | { kind: 'pan'; pointerId: number; clientX: number; clientY: number; panX: number; panY: number }
  | { kind: 'draw'; pointerId: number; start: NormalizedRegionPoint }
  | { kind: 'vertex'; pointerId: number; index: number };

type Props = {
  artworkUrl?: string;
  spaces: Space[];
  selectedSpaceId: string;
  showManagerTools?: boolean;
  busy?: boolean;
  onSelectSpace: (spaceId: string) => void;
  onSaveRegion: (spaceId: string, points: NormalizedRegionPoint[], name: string) => Promise<void>;
  onRemoveRegion: (spaceId: string) => Promise<void>;
};

export function parseNormalizedRegion(value: string): NormalizedRegionPoint[] {
  try {
    const parsed: unknown = JSON.parse(value);
    if (!Array.isArray(parsed) || parsed.length < 3) return [];
    return parsed.flatMap((point): NormalizedRegionPoint[] => {
      if (!Array.isArray(point) || point.length !== 2) return [];
      const x = Number(point[0]);
      const y = Number(point[1]);
      return Number.isFinite(x) && Number.isFinite(y) && x >= 0 && x <= 1 && y >= 0 && y <= 1 ? [{ x, y }] : [];
    });
  } catch {
    return [];
  }
}

const rectPoints = (start: NormalizedRegionPoint, end: NormalizedRegionPoint): NormalizedRegionPoint[] => [
  { x: start.x, y: start.y },
  { x: end.x, y: start.y },
  { x: end.x, y: end.y },
  { x: start.x, y: end.y },
];

export function CalypsoHullArtwork({ artworkUrl, spaces, selectedSpaceId, showManagerTools = true, busy = false, onSelectSpace, onSaveRegion, onRemoveRegion }: Props) {
  const svgRef = useRef<SVGSVGElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [managerUnlocked, setManagerUnlocked] = useState(false);
  const [editing, setEditing] = useState(false);
  const [showPasscode, setShowPasscode] = useState(false);
  const [passcode, setPasscode] = useState('');
  const [passcodeError, setPasscodeError] = useState('');
  const [drawArmed, setDrawArmed] = useState(false);
  const [pendingPoints, setPendingPoints] = useState<NormalizedRegionPoint[] | null>(null);
  const [pendingSpaceId, setPendingSpaceId] = useState('');
  const [activeEditSpaceId, setActiveEditSpaceId] = useState('');
  const [draftPoints, setDraftPoints] = useState<NormalizedRegionPoint[]>([]);
  const [draftName, setDraftName] = useState('');
  const [saveMessage, setSaveMessage] = useState('');

  const imageUrl = artworkUrl || FALLBACK_ARTWORK;
  const selectedSpace = spaces.find((space) => space.id === selectedSpaceId) ?? null;
  const activeEditSpace = spaces.find((space) => space.id === activeEditSpaceId) ?? null;

  const pointAt = (event: PointerEvent<SVGSVGElement>): NormalizedRegionPoint => {
    const svg = svgRef.current;
    if (!svg) return { x: 0, y: 0 };
    const rect = svg.getBoundingClientRect();
    const screenX = (event.clientX - rect.left) * VIEWBOX_WIDTH / rect.width;
    const screenY = (event.clientY - rect.top) * VIEWBOX_HEIGHT / rect.height;
    const centerX = VIEWBOX_WIDTH / 2;
    const centerY = VIEWBOX_HEIGHT / 2;
    return {
      x: clamp(((screenX - pan.x - centerX) / zoom + centerX) / VIEWBOX_WIDTH, 0, 1),
      y: clamp(((screenY - pan.y - centerY) / zoom + centerY) / VIEWBOX_HEIGHT, 0, 1),
    };
  };

  const armEditing = () => {
    if (managerUnlocked) {
      setEditing((current) => !current);
      setSaveMessage('');
      return;
    }
    setShowPasscode(true);
    setPasscodeError('');
  };

  const unlockEditing = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const valid = await verifyManagerPasscode(passcode);
    if (!valid) {
      setPasscodeError('That manager code was not accepted.');
      return;
    }
    setManagerUnlocked(true);
    setEditing(true);
    setShowPasscode(false);
    setPasscode('');
    setPasscodeError('');
  };

  const beginGesture = (event: PointerEvent<SVGSVGElement>) => {
    if (event.button !== 0) return;
    if (drawArmed) {
      event.preventDefault();
      const start = pointAt(event);
      gesture.current = { kind: 'draw', pointerId: event.pointerId, start };
      setPendingPoints(rectPoints(start, start));
      event.currentTarget.setPointerCapture(event.pointerId);
      return;
    }
    if (!editing) {
      gesture.current = { kind: 'pan', pointerId: event.pointerId, clientX: event.clientX, clientY: event.clientY, panX: pan.x, panY: pan.y };
      event.currentTarget.setPointerCapture(event.pointerId);
    }
  };

  const moveGesture = (event: PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.kind === 'pan') {
      const rect = event.currentTarget.getBoundingClientRect();
      setPan({
        x: current.panX + (event.clientX - current.clientX) * VIEWBOX_WIDTH / rect.width,
        y: current.panY + (event.clientY - current.clientY) * VIEWBOX_HEIGHT / rect.height,
      });
    } else if (current.kind === 'draw') {
      setPendingPoints(rectPoints(current.start, pointAt(event)));
    } else {
      const next = pointAt(event);
      setDraftPoints((points) => points.map((point, index) => index === current.index ? next : point));
    }
  };

  const endGesture = (event: PointerEvent<SVGSVGElement>) => {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    if (current.kind === 'draw') {
      const end = pointAt(event);
      const points = rectPoints(current.start, end);
      if (Math.abs(end.x - current.start.x) >= 0.012 && Math.abs(end.y - current.start.y) >= 0.012) {
        setPendingPoints(points);
        setPendingSpaceId('');
        setDrawArmed(false);
      } else {
        setPendingPoints(null);
      }
    }
    gesture.current = null;
  };

  const beginVertex = (event: PointerEvent<SVGElement>, index: number) => {
    event.preventDefault();
    event.stopPropagation();
    gesture.current = { kind: 'vertex', pointerId: event.pointerId, index };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const savePendingRegion = async () => {
    const space = spaces.find((item) => item.id === pendingSpaceId);
    if (!space || !pendingPoints) return;
    setSaveMessage('');
    try {
      await onSaveRegion(space.id, pendingPoints, space.title);
      setActiveEditSpaceId(space.id);
      setPendingPoints(null);
      setPendingSpaceId('');
      setDraftPoints(pendingPoints);
      setDraftName(space.title);
      setSaveMessage('Region saved and linked to the existing space.');
    } catch (cause) {
      setSaveMessage(cause instanceof Error ? cause.message : 'The region was not saved. Try again.');
    }
  };

  const saveEditedRegion = async () => {
    if (!activeEditSpace || draftPoints.length < 3 || !draftName.trim()) return;
    setSaveMessage('');
    try {
      await onSaveRegion(activeEditSpace.id, draftPoints, draftName.trim());
      setSaveMessage('Region and space name saved. Equipment and service links are unchanged.');
    } catch (cause) {
      setSaveMessage(cause instanceof Error ? cause.message : 'The region was not saved. Try again.');
    }
  };

  const removeEditedRegion = async () => {
    if (!activeEditSpace) return;
    const confirmed = window.confirm(`Remove only the map region for ${activeEditSpace.title}? The space, equipment, and maintenance history will remain.`);
    if (!confirmed) return;
    setSaveMessage('');
    try {
      await onRemoveRegion(activeEditSpace.id);
      setActiveEditSpaceId('');
      setDraftPoints([]);
      setDraftName('');
      setSaveMessage('Map region removed. The space, equipment, and history remain.');
    } catch (cause) {
      setSaveMessage(cause instanceof Error ? cause.message : 'The map region was not removed. Try again.');
    }
  };

  const polygonPoints = (points: NormalizedRegionPoint[]) => points.map((point) => `${point.x * VIEWBOX_WIDTH},${point.y * VIEWBOX_HEIGHT}`).join(' ');
  const transform = `translate(${pan.x} ${pan.y}) translate(${VIEWBOX_WIDTH / 2} ${VIEWBOX_HEIGHT / 2}) scale(${zoom}) translate(${-VIEWBOX_WIDTH / 2} ${-VIEWBOX_HEIGHT / 2})`;

  return (
    <section className="min-w-0 overflow-hidden rounded-2xl border border-border bg-card shadow-sm">
      <header className="flex flex-col gap-3 border-b border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0"><h3 className="font-black text-card-foreground">Calypso Hull &amp; Machinery</h3><p className="mt-1 text-xs text-muted-foreground">Select a compartment. Pan and zoom without separating the transparent regions from the artwork.</p></div>
        <div className="flex flex-wrap items-center gap-1">
          <button type="button" onClick={() => setZoom((current) => clamp(current - 0.15, 1, 3.2))} aria-label="Zoom out" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-foreground"><Minus size={17} /></button>
          <span className="min-w-12 text-center text-xs font-bold tabular-nums text-muted-foreground">{Math.round(zoom * 100)}%</span>
          <button type="button" onClick={() => setZoom((current) => clamp(current + 0.15, 1, 3.2))} aria-label="Zoom in" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-foreground"><Plus size={17} /></button>
          <button type="button" onClick={() => { setPan({ x: 0, y: 0 }); setZoom(1); }} aria-label="Reset map view" className="ml-1 flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-foreground"><RefreshCw size={17} /></button>
          {showManagerTools && <button type="button" onClick={armEditing} className="ml-1 flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-bold text-foreground">{editing ? <Check size={16} /> : managerUnlocked ? <Pencil size={16} /> : <Lock size={16} />}{editing ? 'Finish editing' : 'Edit Map'}</button>}
        </div>
      </header>

      <div className="relative bg-card">
        <svg ref={svgRef} viewBox={`0 0 ${VIEWBOX_WIDTH} ${VIEWBOX_HEIGHT}`} preserveAspectRatio="xMidYMid meet" role="group" aria-label="Calypso hull compartment map" onPointerDown={beginGesture} onPointerMove={moveGesture} onPointerUp={endGesture} onPointerCancel={endGesture} onWheel={(event) => { event.preventDefault(); setZoom((current) => clamp(current + (event.deltaY < 0 ? 0.1 : -0.1), 1, 3.2)); }} className={`block aspect-[1000/448.3837] w-full touch-none select-none ${drawArmed ? 'cursor-crosshair' : !editing ? 'cursor-grab active:cursor-grabbing' : ''}`}>
          <g transform={transform}>
            <image href={imageUrl} x="0" y="0" width={VIEWBOX_WIDTH} height={VIEWBOX_HEIGHT} preserveAspectRatio="xMidYMid meet" pointerEvents="none" />
            {spaces.map((space) => {
              const points = parseNormalizedRegion(space.normalizedRegion);
              if (points.length < 3) return null;
              const editable = editing && space.id === activeEditSpaceId;
              const selected = space.id === selectedSpaceId || editable;
              const renderPoints = editable ? draftPoints : points;
              return <g key={space.id} className="cursor-pointer" onClick={(event) => { event.stopPropagation(); if (editing) { setActiveEditSpaceId(space.id); setDraftPoints(points); setDraftName(space.title); setSaveMessage(''); } else onSelectSpace(space.id); }} onKeyDown={(event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); if (editing) { setActiveEditSpaceId(space.id); setDraftPoints(points); setDraftName(space.title); } else onSelectSpace(space.id); } }} role="button" tabIndex={0} aria-label={`Select ${space.title}${space.reviewNote ? `. Review note: ${space.reviewNote}` : ''}`}>
                <title>{space.reviewNote ? `${space.title} - ${space.reviewNote}` : space.title}</title>
                <polygon points={polygonPoints(renderPoints)} fill="var(--primary)" fillOpacity={selected ? 0.3 : editing ? 0.09 : 0.06} stroke="var(--primary)" strokeOpacity={selected ? 1 : 0.72} strokeWidth={selected ? 3 : 1.6} vectorEffect="non-scaling-stroke" />
                {selected && <text x={points.reduce((sum, point) => sum + point.x, 0) / points.length * VIEWBOX_WIDTH} y={points.reduce((sum, point) => sum + point.y, 0) / points.length * VIEWBOX_HEIGHT} textAnchor="middle" dominantBaseline="middle" fill="var(--foreground)" fontSize="16" fontWeight="800" paintOrder="stroke" stroke="var(--background)" strokeWidth="4" vectorEffect="non-scaling-stroke">{space.title}</text>}
                {editable && draftPoints.map((point, index) => <circle key={`${space.id}-${index}`} cx={point.x * VIEWBOX_WIDTH} cy={point.y * VIEWBOX_HEIGHT} r="8" fill="var(--primary)" stroke="var(--background)" strokeWidth="3" vectorEffect="non-scaling-stroke" onPointerDown={(event) => beginVertex(event, index)} aria-label={`Adjust boundary point ${index + 1}`} />)}
              </g>;
            })}
            {pendingPoints && <polygon points={polygonPoints(pendingPoints)} fill="var(--primary)" fillOpacity="0.2" stroke="var(--primary)" strokeWidth="2.5" strokeDasharray="7 5" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
            {editing && activeEditSpace && draftPoints.length >= 3 && <g pointerEvents="none">{draftPoints.map((point, index) => <circle key={`handle-${index}`} cx={point.x * VIEWBOX_WIDTH} cy={point.y * VIEWBOX_HEIGHT} r="8" fill="var(--primary)" stroke="var(--background)" strokeWidth="3" vectorEffect="non-scaling-stroke" />)}</g>}
          </g>
        </svg>
        {drawArmed && <div className="pointer-events-none absolute inset-x-0 top-3 text-center"><span className="rounded-full bg-primary px-3 py-1.5 text-xs font-black text-primary-foreground">Drag a rectangle around the compartment</span></div>}
      </div>

      <div className="space-y-3 border-t border-border p-4">
        {selectedSpace ? <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between"><div className="min-w-0"><p className="text-xs font-black uppercase tracking-wide text-muted-foreground">Selected compartment</p><p className="truncate text-base font-black text-card-foreground">{selectedSpace.title}</p>{selectedSpace.reviewNote && <p className="mt-1 line-clamp-2 text-xs text-amber-800">Review: {selectedSpace.reviewNote}</p>}</div><p className="text-xs text-muted-foreground">{spaces.find((space) => space.id === selectedSpaceId)?.title === selectedSpace.title ? 'Region stays linked to this saved space.' : ''}</p></div> : <p className="text-sm text-muted-foreground">Choose a highlighted compartment to open its equipment list.</p>}

        {showManagerTools && editing && <div className="rounded-xl border border-border bg-background p-3">
          <div className="flex flex-wrap items-center justify-between gap-2"><div><p className="font-black text-foreground">Map editing</p><p className="mt-1 text-xs text-muted-foreground">Draws and edits only the overlay. Removing a region never removes its space, equipment, or history.</p></div><button type="button" disabled={busy} onClick={() => { setDrawArmed(true); setPendingPoints(null); setSaveMessage(''); }} className="flex min-h-11 items-center gap-2 rounded-lg bg-primary px-3 text-sm font-black text-primary-foreground disabled:opacity-50"><Plus size={16} />Add region</button></div>
          {pendingPoints && <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end"><label className="block text-sm font-bold text-foreground"><span className="mb-1 block">Link to existing space</span><select value={pendingSpaceId} onChange={(event) => setPendingSpaceId(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-card px-3"><option value="">Choose a saved space</option>{spaces.map((space) => <option key={space.id} value={space.id}>{space.title}{parseNormalizedRegion(space.normalizedRegion).length ? ' · replaces its current region' : ''}</option>)}</select></label><button type="button" disabled={busy || !pendingSpaceId} onClick={() => void savePendingRegion()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-4 text-sm font-bold text-foreground disabled:opacity-50"><Save size={16} />Save region</button></div>}
          {activeEditSpace && !pendingPoints && <div className="mt-3 grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-end"><label className="block text-sm font-bold text-foreground"><span className="mb-1 block">Space name</span><input value={draftName} onChange={(event) => setDraftName(event.target.value)} className="min-h-11 w-full rounded-lg border border-border bg-card px-3" /></label><button type="button" disabled={busy || draftPoints.length < 3 || !draftName.trim()} onClick={() => void saveEditedRegion()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg bg-primary px-3 text-sm font-black text-primary-foreground disabled:opacity-50"><Save size={16} />Save</button><button type="button" disabled={busy} onClick={() => void removeEditedRegion()} className="flex min-h-11 items-center justify-center gap-2 rounded-lg border border-border px-3 text-sm font-bold text-foreground disabled:opacity-50"><Trash2 size={16} />Remove region</button></div>}
          {saveMessage && <p role="status" className="mt-3 text-sm text-muted-foreground">{saveMessage}</p>}
        </div>}

        {showPasscode && <form onSubmit={(event) => void unlockEditing(event)} className="rounded-xl border border-border bg-background p-3"><div className="flex items-center gap-2"><Lock size={17} className="shrink-0 text-muted-foreground" /><label className="min-w-0 flex-1 text-sm font-bold text-foreground"><span className="sr-only">Manager code</span><input autoFocus autoComplete="one-time-code" inputMode="numeric" maxLength={4} type="password" value={passcode} onChange={(event) => setPasscode(event.target.value.replace(/\D/g, '').slice(0, 4))} placeholder="Enter 4-digit manager code" className="min-h-11 w-full rounded-lg border border-border bg-card px-3" /></label><button type="submit" disabled={passcode.length !== 4} className="min-h-11 rounded-lg bg-primary px-3 text-sm font-black text-primary-foreground disabled:opacity-50">Unlock</button><button type="button" onClick={() => { setShowPasscode(false); setPasscode(''); setPasscodeError(''); }} aria-label="Cancel manager verification" className="flex min-h-11 min-w-11 items-center justify-center rounded-lg border border-border text-foreground"><X size={16} /></button></div>{passcodeError && <p role="alert" className="mt-2 text-sm text-destructive">{passcodeError}</p>}</form>}
      </div>
    </section>
  );
}
