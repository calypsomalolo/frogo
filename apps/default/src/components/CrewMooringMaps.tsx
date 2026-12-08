import { useEffect, useState } from 'react';
import { ExternalLink, Map, MapPin } from 'lucide-react';
import { listDestinations, type SnorkelDestination } from '@/lib/snorkelDestinationsDB';
import { MOORING_MAP_TITLE, MOORING_MAP_URL } from '@/lib/mooringMap';
import {
  CREW_MUTED,
  CrewButton,
  CrewEyebrow,
  CrewPanel,
  CrewScreenShell,
  CrewSectionNote,
  CrewSectionTitle,
} from '@/components/crew/crewSurface';

/** How long to wait for the map to report it loaded before offering the full-screen link instead. */
const MAP_LOAD_TIMEOUT_MS = 12000;

/**
 * Crew Resources → Mooring Maps.
 *
 * Embeds the same Mālama Kai Foundation map the Captain's Log snorkel picker uses
 * (one shared source in `@/lib/mooringMap`, no duplicated map data). The snorkel
 * destination list is shown read-only beside it so the mooring names the crew
 * logs against match the map the crew is looking at.
 *
 * The screen wears the shared Crew Resources frame: one Back control in the navy
 * header and the same reading column as every other crew page.
 */
export function CrewMooringMaps({ onClose }: { onClose: () => void }) {
  const [mapStatus, setMapStatus] = useState<'loading' | 'loaded' | 'failed'>('loading');
  const [destinations, setDestinations] = useState<SnorkelDestination[]>([]);
  const [destinationsFailed, setDestinationsFailed] = useState(false);

  useEffect(() => {
    const failTimer = window.setTimeout(() => {
      setMapStatus((prev) => (prev === 'loaded' ? prev : 'failed'));
    }, MAP_LOAD_TIMEOUT_MS);

    let cancelled = false;
    listDestinations()
      .then((list) => {
        if (!cancelled) setDestinations(list);
      })
      .catch(() => {
        if (!cancelled) setDestinationsFailed(true);
      });

    return () => {
      cancelled = true;
      window.clearTimeout(failTimer);
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const openFullScreen = () => {
    window.open(MOORING_MAP_URL, '_blank', 'noopener,noreferrer');
  };

  return (
    <CrewScreenShell
      title="Mooring Maps"
      backLabel="Crew Resources"
      onBack={onClose}
      documentTitle="Frog OS · Mooring Maps"
    >
      <CrewSectionTitle>Maui Moorings</CrewSectionTitle>
      <CrewSectionNote>{MOORING_MAP_TITLE}</CrewSectionNote>

      <div className="mt-3.5 overflow-hidden rounded-2xl border border-[#DDE3EA] bg-white">
        <div className="flex items-center justify-between gap-2 border-b border-[#DDE3EA] px-4 py-2.5">
          <span className="flex items-center gap-2">
            <Map size={18} style={{ color: '#0C7C93' }} aria-hidden />
            <span className="text-[12px] font-bold uppercase tracking-[0.14em] text-[#52606D]">Mooring buoys</span>
          </span>
          <button
            type="button"
            onClick={openFullScreen}
            className="flex min-h-11 items-center gap-1.5 rounded-xl px-3 text-[13px] font-extrabold text-white focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#0C7C93]/35"
            style={{ background: '#0C7C93' }}
          >
            <ExternalLink size={15} aria-hidden />
            Full screen
          </button>
        </div>

        {mapStatus !== 'failed' ? (
          <iframe
            src={MOORING_MAP_URL}
            title={MOORING_MAP_TITLE}
            className="h-[62vh] min-h-[380px] w-full"
            style={{ border: 0, display: 'block', touchAction: 'pan-x pan-y pinch-zoom' }}
            loading="lazy"
            allow="fullscreen; geolocation"
            allowFullScreen
            onLoad={() => setMapStatus('loaded')}
            onError={() => setMapStatus('failed')}
          />
        ) : (
          <div className="flex min-h-[240px] flex-col items-center justify-center gap-3 p-6 text-center">
            <p className="text-[14px] font-semibold" style={{ color: CREW_MUTED }}>
              The mooring map could not load inside the app.
            </p>
            <div className="w-full max-w-xs">
              <CrewButton
                label="Open Mooring Map"
                color="#0C7C93"
                shade="#075C6E"
                icon={<Map size={22} strokeWidth={2.3} aria-hidden />}
                onClick={openFullScreen}
              />
            </div>
          </div>
        )}
      </div>

      <p className="mt-2.5 px-1 text-[12px] font-semibold leading-relaxed" style={{ color: CREW_MUTED }}>
        Pan to move, pinch to zoom. Tap Full screen for the largest view, including on iPad and iPhone.
      </p>

      <div className="mt-5">
        <CrewPanel>
          <CrewEyebrow>Snorkel destinations</CrewEyebrow>
          <p className="mt-1 text-[12px] font-semibold leading-relaxed" style={{ color: CREW_MUTED }}>
            Match the mooring name you pick in a Captain&apos;s Log against the map above.
          </p>
          {destinationsFailed ? (
            <p className="mt-2.5 text-[13px] font-semibold" style={{ color: '#8A2B20' }}>
              The destination list could not load. Check your connection and reopen this screen.
            </p>
          ) : destinations.length === 0 ? (
            <p className="mt-2.5 text-[13px] font-semibold" style={{ color: CREW_MUTED }}>
              Loading destinations…
            </p>
          ) : (
            <ul className="mt-2.5 flex flex-wrap gap-2" role="list">
              {destinations.map((d) => (
                <li
                  key={d.id}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#DDE3EA] bg-[#F4F6F9] px-3 py-1.5 text-[12px] font-bold"
                  style={{ color: '#17212B' }}
                >
                  <MapPin size={12} style={{ color: '#0C7C93' }} aria-hidden />
                  {d.name}
                </li>
              ))}
            </ul>
          )}
        </CrewPanel>
      </div>
    </CrewScreenShell>
  );
}

/** Crew Resources tile that opens the mooring map viewer. */
export function MooringMapsTile({ onOpen }: { onOpen: () => void }) {
  return (
    <CrewButton
      label="Mooring Maps"
      detail="Maui mooring buoys · pan, zoom, full screen"
      color="#0C7C93"
      shade="#075C6E"
      icon={<Map size={22} strokeWidth={2.3} aria-hidden />}
      onClick={onOpen}
    />
  );
}
