import * as React from 'react';
import { useState, useEffect, useRef, useCallback } from 'react';
import { DragDropContext, Droppable, Draggable, type DropResult } from '@hello-pangea/dnd';
import { ChevronDown } from 'lucide-react';

/* ── Types ── */
export interface QATile {
  id: string;
  label: string;
  sub: string;
  accent: string;
  bg: string;
  icon: React.ReactNode;
  action: () => void;
  bgImage?: string;
}

interface Props {
  tiles: QATile[];
}

/* ── Persist order ── */
const STORAGE_KEY = 'frogo:qa-order';

function loadOrder(): string[] | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
function saveOrder(ids: string[]) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(ids)); } catch {}
}

function reorderByIds(tiles: QATile[], order: string[]): QATile[] {
  const map = new Map(tiles.map(t => [t.id, t]));
  const ordered: QATile[] = [];
  for (const id of order) {
    const t = map.get(id);
    if (t) { ordered.push(t); map.delete(id); }
  }
  map.forEach(t => ordered.push(t));
  return ordered;
}

/** Darken a hex color for light-mode readability */
function darken(hex: string, factor: number): string {
  const h = hex.replace('#', '');
  const r = Math.round(parseInt(h.substring(0, 2), 16) * factor);
  const g = Math.round(parseInt(h.substring(2, 4), 16) * factor);
  const b = Math.round(parseInt(h.substring(4, 6), 16) * factor);
  return `rgb(${r},${g},${b})`;
}

/* ── Component ── */
export function QuickActionsGrid({ tiles }: Props) {
  const [ordered, setOrdered] = useState<QATile[]>(() => {
    const saved = loadOrder();
    return saved ? reorderByIds(tiles, saved) : tiles;
  });

  useEffect(() => {
    setOrdered(prev => {
      const ids = prev.map(t => t.id);
      return reorderByIds(tiles, ids);
    });
  }, [tiles]);

  const [editing, setEditing] = useState(false);
  // Starts minimized on first open; independent from the Maintenance screen's Quick Actions section.
  const [sectionOpen, setSectionOpen] = useState(false);
  const longPressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  /* ── Theme detection ── */
  const [isLight, setIsLight] = useState(() => !document.documentElement.classList.contains('dark'));
  useEffect(() => {
    const obs = new MutationObserver(() => {
      setIsLight(!document.documentElement.classList.contains('dark'));
    });
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const textColor = (accent: string) => isLight ? darken(accent, 0.5) : accent;
  const iconBg = (accent: string) => isLight ? accent + '10' : accent + '15';

  const startLongPress = useCallback(() => {
    longPressTimer.current = setTimeout(() => {
      setEditing(true);
      if (navigator.vibrate) navigator.vibrate(30);
    }, 500);
  }, []);

  const cancelLongPress = useCallback(() => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  }, []);

  const onDragEnd = useCallback((result: DropResult) => {
    if (!result.destination) return;
    const from = result.source.index;
    const to = result.destination.index;
    if (from === to) return;
    setOrdered(prev => {
      const next = [...prev];
      const [moved] = next.splice(from, 1);
      next.splice(to, 0, moved);
      saveOrder(next.map(t => t.id));
      return next;
    });
  }, []);

  const exitEdit = useCallback(() => setEditing(false), []);

  useEffect(() => {
    const styleId = 'qa-wiggle-style';
    if (document.getElementById(styleId)) return;
    const style = document.createElement('style');
    style.id = styleId;
    style.textContent = `
      @keyframes qa-wiggle {
        0%, 100% { transform: rotate(-1.2deg) scale(1.02); }
        50% { transform: rotate(1.2deg) scale(1.02); }
      }
      .qa-wiggle { animation: qa-wiggle 0.28s ease-in-out infinite; }
    `;
    document.head.appendChild(style);
  }, []);

  const renderTile = (tile: QATile, index: number, isDragging?: boolean) => {
    const isWiggling = editing && !isDragging;
    return (
      <div
        className={`relative flex h-[74px] w-full items-center justify-center rounded-2xl bg-card transition-all duration-200 border border-border overflow-hidden ${isWiggling ? 'qa-wiggle' : ''} ${isDragging ? 'ring-2 ring-primary/30 shadow-2xl scale-105' : ''}`}
        style={{
          backgroundImage: tile.bgImage ? undefined : tile.bg,
          boxShadow: isDragging ? '0 12px 40px rgba(0,0,0,0.3)' : undefined,
          animationDelay: isWiggling ? `${index * 60}ms` : undefined,
        }}
      >
        {editing && (
          <button onClick={(e) => { e.stopPropagation(); }} className="absolute -left-1.5 -top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-red-500 text-white shadow-lg" style={{ boxShadow: '0 2px 8px rgba(239,68,68,0.5)' }}>
            <svg width="8" height="8" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round"><line x1="5" y1="5" x2="19" y2="19"/><line x1="5" y1="19" x2="19" y2="5"/></svg>
          </button>
        )}
        {editing && (
          <div className="absolute right-1.5 top-1.5 z-10 flex h-5 w-5 items-center justify-center rounded-full bg-muted">
            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" className="text-muted-foreground" strokeWidth="2.5" strokeLinecap="round"><circle cx="9" cy="5" r="1.5"/><circle cx="15" cy="5" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="19" r="1.5"/><circle cx="15" cy="19" r="1.5"/></svg>
          </div>
        )}
        {tile.bgImage ? (
          <>
            <img
              src={tile.bgImage}
              alt={tile.label}
              className="absolute inset-0 h-full w-full object-cover object-center"
            />
            <div className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-black/75 to-transparent" />
            <span className="absolute inset-x-0 bottom-0 px-2.5 pb-1.5 text-left">
              <span className="block truncate text-[12px] font-bold leading-tight text-white drop-shadow">{tile.label}</span>
              <span className="block truncate text-[9px] leading-tight text-white/75">{tile.sub}</span>
            </span>
          </>
        ) : (
          <div className="flex w-full items-center gap-2.5 px-3">
            <span
              className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-xl [&>svg]:h-[19px] [&>svg]:w-[19px]"
              style={{ background: iconBg(tile.accent) }}
            >
              {tile.icon}
            </span>
            <span className="min-w-0 flex-1 text-left">
              <span className="block truncate text-[12.5px] font-bold leading-tight" style={{ color: textColor(tile.accent) }}>{tile.label}</span>
              <span className="mt-0.5 block truncate text-[9.5px] leading-tight text-muted-foreground">{tile.sub}</span>
            </span>
          </div>
        )}
      </div>
    );
  };

  return (
    <section>
      {/* Header — matches High Priority Alerts pattern */}
      <div className={`flex items-center justify-between ${sectionOpen ? 'mb-3' : 'mb-0'}`}>
        <button
          type="button"
          onClick={() => { if (!editing) setSectionOpen((current) => !current); }}
          aria-expanded={sectionOpen}
          aria-controls="home-quick-actions-panel"
          className="flex min-h-11 flex-1 items-center gap-1.5 py-1 text-left"
        >
          <h2 className="text-[15px] font-bold text-foreground">Quick Actions</h2>
          <ChevronDown size={16} className={`shrink-0 text-muted-foreground transition-transform duration-300 ${sectionOpen ? 'rotate-180' : ''}`} />
        </button>
        {editing ? (
          <button onClick={exitEdit} className="text-[11px] font-bold px-3 py-1 rounded-full text-primary bg-primary/10 border border-primary/30">Done</button>
        ) : null}
      </div>

      <div id="home-quick-actions-panel" className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${sectionOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}>
        <div className="overflow-hidden">
          {/* Edit mode: full drag grid */}
          {editing ? (
            <>
              <div className="fixed inset-0 z-[50]" onClick={exitEdit} />
              <div className="relative z-[51]">
                <DragDropContext onDragEnd={onDragEnd}>
                  <Droppable droppableId="qa-grid" direction="horizontal">
                    {(provided) => (
                      <div ref={provided.innerRef} {...provided.droppableProps} className="grid grid-cols-2 gap-2.5">
                        {ordered.map((tile, i) => (
                          <Draggable key={tile.id} draggableId={tile.id} index={i}>
                            {(prov, snap) => (
                              <div ref={prov.innerRef} {...prov.draggableProps} {...prov.dragHandleProps} style={{ ...prov.draggableProps.style }}>
                                {renderTile(tile, i, snap.isDragging)}
                              </div>
                            )}
                          </Draggable>
                        ))}
                        {provided.placeholder}
                      </div>
                    )}
                  </Droppable>
                </DragDropContext>
              </div>
            </>
          ) : (
            <>
              {/* All six tiles at once — 2 columns x 3 rows */}
              <div className="grid grid-cols-2 gap-2.5">
                {ordered.map((tile, i) => (
                  <button
                    key={tile.id}
                    onClick={tile.action}
                    onPointerDown={startLongPress}
                    onPointerUp={cancelLongPress}
                    onPointerLeave={cancelLongPress}
                    onContextMenu={(e) => { e.preventDefault(); setEditing(true); if (navigator.vibrate) navigator.vibrate(30); }}
                    className="active:scale-[0.93] transition-transform duration-150"
                  >
                    {renderTile(tile, i)}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      </div>
    </section>
  );
}
