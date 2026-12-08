import { ArrowRight, Eye, Gauge, Grid, Layers, MapPin, type LucideIcon } from '@/lib/icons';

export type CalypsoMapLayer = 'Hull / Machinery' | 'Main Deck' | 'Upper Deck / Bridge' | 'Observation Deck';

type Props = {
  onOpenLayer: (layer: CalypsoMapLayer) => void;
  onViewComponentList: () => void;
};

const layers: Array<{ name: CalypsoMapLayer; label: string; hint: string; accent: string; icon: LucideIcon }> = [
  { name: 'Hull / Machinery', label: 'Hull & Machinery', hint: 'Below-deck systems, tanks and machinery spaces.', accent: '#0f766e', icon: Gauge },
  { name: 'Main Deck', label: 'Main Deck', hint: 'Passenger spaces, bar, restrooms and swim platform.', accent: '#2563eb', icon: Grid },
  { name: 'Upper Deck / Bridge', label: 'Upper Deck & Bridge', hint: 'Wheelhouse, control station and upper seating.', accent: '#d97706', icon: Layers },
  { name: 'Observation Deck', label: 'Observation Deck', hint: 'Open-air seating and a clear view forward.', accent: '#7c3aed', icon: Eye },
];

export function CalypsoVesselMapTiles({ onOpenLayer, onViewComponentList }: Props) {
  return (
    <section id="vessel-map-section" aria-labelledby="calypso-map-heading" className="w-full min-w-0 space-y-4 overflow-x-hidden">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0">
          <p className="text-xs font-black uppercase tracking-[0.22em] text-gray-500">Calypso · space finder</p>
          <h2 id="calypso-map-heading" className="mt-1 text-2xl font-black tracking-tight text-black md:text-3xl">Explore Calypso</h2>
          <p className="mt-1 max-w-2xl text-sm leading-6 text-gray-600">Choose a deck to find a space, then open its equipment and maintenance history.</p>
        </div>
        <button type="button" onClick={onViewComponentList} className="flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 text-sm font-black text-gray-900 transition hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-gray-200">
          View equipment list <ArrowRight size={17} aria-hidden="true" />
        </button>
      </header>
      <div className="space-y-4">
        {layers.map((layer) => {
          const Icon = layer.icon;
          return (
            <button key={layer.name} type="button" onClick={() => onOpenLayer(layer.name)} aria-label={`Explore ${layer.label}`} className="group block w-full min-w-0 overflow-hidden rounded-2xl border border-gray-200 border-l-[5px] bg-white p-3 text-left shadow-sm transition duration-200 hover:border-gray-300 hover:shadow-md active:scale-[0.995] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-emerald-200 sm:p-4" style={{ borderLeftColor: layer.accent }}>
              <div className="flex min-w-0 items-start gap-3">
                <span className="mt-0.5 flex h-10 w-10 min-h-10 min-w-10 shrink-0 items-center justify-center rounded-xl bg-gray-50" style={{ color: layer.accent }}>
                  <Icon size={22} strokeWidth={2.2} aria-hidden="true" />
                </span>
                <div className="min-w-0 flex-1">
                  <h3 className="text-lg font-black leading-tight tracking-tight text-black sm:text-xl">{layer.label}</h3>
                  <p className="mt-1 text-sm leading-5 text-gray-600">{layer.hint}</p>
                </div>
              </div>
              <div className="mt-2 w-full min-w-0 sm:mt-3"><DeckDiagram layer={layer.name} accent={layer.accent} /></div>
              <div className="mt-1 flex min-h-12 items-center justify-between gap-3 rounded-xl bg-emerald-950 px-4 text-sm font-black text-white transition group-hover:bg-emerald-900 sm:min-h-14 sm:px-5 sm:text-base">
                <span className="flex items-center gap-2">Explore Deck <ArrowRight size={18} aria-hidden="true" /></span>
              </div>
            </button>
          );
        })}
      </div>
      <div className="flex items-start gap-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-950"><MapPin size={16} className="mt-0.5 shrink-0" aria-hidden="true" /><p>These simplified plans help with navigation. The supplied schematic includes proposed red revisions; they are not treated as installed. Unclear boundaries remain flagged for review.</p></div>
    </section>
  );
}

function DeckDiagram({ layer, accent }: { layer: CalypsoMapLayer; accent: string }) {
  if (layer === 'Hull / Machinery') return <img src="https://files.taskade.com/space-files/8c4e7741-157a-4a93-a8ea-203a2b077290/original/17031879-CB7C-4991-9BFD-A385CD863D1E.png" alt="Calypso twin-hull machinery and compartment plan" className="block h-auto w-full rounded-lg object-contain" />;
  const diagrams: Record<CalypsoMapLayer, { outline: string; spaces: string; dividers: string; fills: Array<[number, number, number, number]> }> = {
    'Hull / Machinery': {
      outline: 'M72 145 Q82 108 125 102 H803 Q896 108 958 207 L944 218 L805 196 H125 Q82 190 72 166 Z M72 354 Q82 391 125 398 H803 Q896 392 958 293 L944 282 L805 304 H125 Q82 310 72 334 Z',
      spaces: '',
      dividers: 'M125 204 H805 M125 302 H805',
      fills: [[145, 112, 220, 82], [365, 112, 110, 82], [475, 112, 235, 82], [145, 326, 220, 82], [365, 326, 110, 82], [475, 326, 235, 82]],
    },
    'Main Deck': {
      outline: 'M52 145 Q70 100 130 96 H820 Q905 100 960 206 V314 Q905 420 820 424 H130 Q70 420 52 375 Z',
      spaces: '',
      dividers: 'M120 152 H830 M120 365 H830 M275 152 V365 M625 152 V365 M825 152 V365',
      fills: [[120, 152, 155, 213], [275, 152, 350, 213], [625, 152, 200, 213], [120, 152, 710, 55], [120, 310, 710, 55]],
    },
    'Upper Deck / Bridge': {
      outline: 'M72 155 Q90 115 150 108 H820 Q903 116 960 207 V313 Q903 404 820 412 H150 Q90 405 72 365 Z',
      spaces: 'M285 150 H730 V370 H285 Z M120 182 H245 V338 H120 Z M755 165 H865 V355 H755 Z',
      dividers: 'M370 150 V370 M565 150 V370',
      fills: [[120, 182, 125, 156], [285, 150, 85, 220], [370, 150, 195, 220], [565, 150, 165, 220], [755, 165, 110, 190]],
    },
    'Observation Deck': {
      outline: 'M72 155 Q90 115 150 108 H820 Q903 116 960 207 V313 Q903 404 820 412 H150 Q90 405 72 365 Z',
      spaces: 'M225 145 H690 V375 H225 Z',
      dividers: 'M250 165 V355 M300 165 V355 M350 165 V355 M400 165 V355 M450 165 V355 M500 165 V355 M550 165 V355 M600 165 V355 M650 165 V355 M710 155 V365 M755 155 V365',
      fills: [[225, 145, 465, 230], [710, 155, 45, 210], [755, 155, 65, 210]],
    },
  };
  const diagram = diagrams[layer];
  const clipId = `deck-clip-${layer.replace(/[^a-z0-9]+/gi, '-')}`;
  return (
    <svg viewBox="0 0 1000 520" role="img" aria-label={`${layer} deck layout preview`} className="block h-auto w-full" preserveAspectRatio="xMidYMid meet">
      <defs><clipPath id={clipId}><path d={diagram.outline} /></clipPath></defs>
      <path d={diagram.outline} fill="#f8fbfa" />
      <g clipPath={`url(#${clipId})`} fill={accent} fillOpacity=".16">
        {diagram.fills.map(([x, y, width, height]) => <rect key={`${x}-${y}-${width}-${height}`} x={x} y={y} width={width} height={height} />)}
      </g>
      {diagram.spaces && <path d={diagram.spaces} fill="none" stroke="#26343a" strokeWidth="4" strokeLinejoin="round" />}
      {diagram.dividers && <path d={diagram.dividers} fill="none" stroke="#26343a" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />}
      <path d={diagram.outline} fill="none" stroke="#26343a" strokeWidth="5" strokeLinejoin="round" />
      <path d="M34 260 H62 M938 260 H966" stroke={accent} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
