import { useEffect, useState } from 'react';
import { BOATS, todayStr, formatDateDisplay, type BoatId } from '@/stores/logbookStore';
import {
  loadTripOptionsForLog,
  listAllManifestCheckIns,
  listCombinedManifestSessions,
  listOpenManifestCheckIns,
  TRIP_LABELS,
  type CombinedManifestSession,
  type TripOption,
  type ManifestCheckIn,
} from '@/lib/manifestCheckins';

const INK = '#111111';
const INK_SOFT = '#4B5563';
const BORDER = '#E5E5E5';

const BOAT_CARD_STYLES: Record<BoatId, { background: string; border: string }> = {
  calypso: { background: '#DDF7FA', border: '#008A9E' },
  malolo: { background: '#FFF0DC', border: '#F97316' },
  quicksilver: { background: '#F1E8FF', border: '#7C3AED' },
};

const PENDING_TRIP_KEYS: TripOption['tripKey'][] = [
  'am_snorkel',
  'pm_snorkel',
  'dinner_cruise',
  'sunset_cocktail',
];

const PENDING_TRIPS: TripOption[] = PENDING_TRIP_KEYS.map((tripKey) => ({
  tripKey,
  label: TRIP_LABELS[tripKey],
  destinations: [],
  captain: '',
  pax: '',
}));

export interface TripContext {
  boatId: BoatId;
  tripDate: string;
  captainsLogId: string;
  tripOption: TripOption;
}

export function ManifestTripPicker({
  onSelectTrip,
  onResume,
  onResumeCombined,
}: {
  onSelectTrip: (context: TripContext) => void;
  onResume: (checkIn: ManifestCheckIn) => void;
  onResumeCombined: (session: CombinedManifestSession) => void;
}) {
  const [boatId, setBoatId] = useState<BoatId>('calypso');
  const [tripDate, setTripDate] = useState(todayStr());
  const [loading, setLoading] = useState(false);
  const [found, setFound] = useState(true);
  const [captainsLogId, setCaptainsLogId] = useState('');
  const [trips, setTrips] = useState<TripOption[]>([]);
  const [openCheckIns, setOpenCheckIns] = useState<ManifestCheckIn[]>([]);
  const [allCheckIns, setAllCheckIns] = useState<ManifestCheckIn[]>([]);
  const [combinedSessions, setCombinedSessions] = useState<CombinedManifestSession[]>([]);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listOpenManifestCheckIns(), listAllManifestCheckIns(), listCombinedManifestSessions()])
      .then(([openRows, allRows, sessions]) => {
        if (cancelled) return;
        setOpenCheckIns(openRows);
        setAllCheckIns(allRows);
        setCombinedSessions(sessions);
      })
      .catch(() => {
        /* resuming is a convenience - a failed fetch just hides the section */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    loadTripOptionsForLog(boatId, tripDate)
      .then((result) => {
        if (cancelled) return;
        setFound(result.found);
        setCaptainsLogId(result.captainsLogId);
        setTrips(result.trips);
      })
      .catch(() => {
        if (!cancelled) {
          setFound(false);
          setTrips([]);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [boatId, tripDate]);

  const boat = BOATS.find((b) => b.id === boatId)!;
  const displayedTrips = found && trips.length > 0 ? trips : PENDING_TRIPS;
  const destinationsPending = !found || trips.length === 0;
  const combinedResumeCards = combinedSessions
    .map((session) => ({
      session,
      sources: session.sourceCheckInKeys
        .map((key) => allCheckIns.find((checkIn) => checkIn.checkInKey === key))
        .filter((checkIn): checkIn is ManifestCheckIn => Boolean(checkIn)),
    }))
    .filter(({ sources }) => sources.length > 1 && sources.some((source) => source.status !== 'completed'));
  const hasResumeCards = openCheckIns.length > 0 || combinedResumeCards.length > 0;

  return (
    <div className="flex-1 overflow-y-auto p-4">
      {hasResumeCards && (
        <section className="mb-5 rounded-2xl border p-3 sm:p-4" style={{ borderColor: BORDER, background: '#FFFBEB' }} aria-labelledby="resume-checkins-heading">
          <h2 id="resume-checkins-heading" className="text-xs font-black uppercase tracking-wide" style={{ color: INK }}>
            Resume a Check-In in Progress
          </h2>
          <div className="mt-3 space-y-3">
            {openCheckIns.map((checkIn) => {
              const b = BOATS.find((entry) => entry.id === checkIn.boatId);
              const boatName = b?.name ?? checkIn.boatId;
              const cardStyle = BOAT_CARD_STYLES[checkIn.boatId];
              const actionLabel = checkIn.status === 'reviewing' ? 'Resume Review →' : 'Resume Check-In →';
              return (
                <button
                  key={checkIn.checkInKey}
                  type="button"
                  onClick={() => onResume(checkIn)}
                  className="block min-h-[138px] w-full rounded-2xl border-4 p-4 text-left shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 active:translate-y-0 sm:min-h-[126px] sm:p-5"
                  style={{ background: cardStyle.background, borderColor: cardStyle.border, color: INK }}
                >
                  <span className="block text-xl font-black leading-tight sm:text-2xl">{boatName}</span>
                  <span className="mt-2 block text-sm font-bold leading-snug">{TRIP_LABELS[checkIn.tripKey]}</span>
                  <span className="mt-0.5 block text-sm font-semibold leading-snug">{formatDateDisplay(checkIn.tripDate)}</span>
                  <span className="mt-4 block text-base font-black leading-tight sm:text-right">{actionLabel}</span>
                </button>
              );
            })}
            {combinedResumeCards.map(({ session, sources }) => (
              <button
                key={session.combinedKey}
                type="button"
                onClick={() => onResumeCombined(session)}
                className="block min-h-[154px] w-full rounded-2xl border-4 border-[#4C1D95] bg-[#F1E8FF] p-4 text-left shadow-sm transition-transform hover:-translate-y-0.5 focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 active:translate-y-0 sm:min-h-[142px] sm:p-5"
                style={{ color: INK }}
              >
                <span className="block text-xl font-black leading-tight sm:text-2xl">Combined Manifest</span>
                <span className="mt-2 flex flex-wrap gap-2">
                  {sources.map((source) => {
                    const sourceBoat = BOATS.find((entry) => entry.id === source.boatId);
                    const sourceName = sourceBoat?.name ?? source.boatId;
                    const sourceStyle = BOAT_CARD_STYLES[source.boatId];
                    return <span key={source.checkInKey} className="rounded-full border-2 px-2.5 py-1 text-xs font-black" style={{ background: sourceStyle.background, borderColor: sourceStyle.border, color: INK }}>{sourceName}</span>;
                  })}
                </span>
                <span className="mt-3 block text-sm font-bold leading-snug">{TRIP_LABELS[session.tripKey]}</span>
                <span className="mt-0.5 block text-sm font-semibold leading-snug">{formatDateDisplay(session.tripDate)}</span>
                <span className="mt-4 block text-base font-black leading-tight sm:text-right">Resume Check-In →</span>
              </button>
            ))}
          </div>
        </section>
      )}

      <label className="block">
        <span className="mb-1 block text-xs font-bold" style={{ color: INK_SOFT }}>
          Boat
        </span>
        <div className="grid grid-cols-3 gap-2">
          {BOATS.map((b) => {
            const active = b.id === boatId;
            return (
              <button
                key={b.id}
                onClick={() => setBoatId(b.id)}
                className="min-h-11 rounded-xl border text-sm font-bold transition-all"
                style={{
                  borderColor: active ? b.hexColor : BORDER,
                  background: active ? `${b.hexColor}14` : '#fff',
                  color: active ? b.hexColor : INK_SOFT,
                }}
              >
                {b.name}
              </button>
            );
          })}
        </div>
      </label>

      <label className="mt-4 block">
        <span className="mb-1 block text-xs font-bold" style={{ color: INK_SOFT }}>
          Trip date
        </span>
        <input
          type="date"
          value={tripDate}
          onChange={(e) => setTripDate(e.target.value)}
          className="min-h-11 w-full rounded-xl border bg-white px-3"
          style={{ borderColor: BORDER, color: INK }}
        />
        <span className="mt-1 block text-[11px]" style={{ color: INK_SOFT }}>
          {formatDateDisplay(tripDate)}
        </span>
      </label>

      <div className="mt-5">
        <span className="mb-2 block text-xs font-bold" style={{ color: INK_SOFT }}>
          Trip
        </span>
        {loading && (
          <div className="space-y-2">
            {[0, 1].map((i) => (
              <div key={i} className="h-16 animate-pulse rounded-xl" style={{ background: '#F0F0F0' }} />
            ))}
          </div>
        )}
        {!loading && destinationsPending && (
          <div className="mb-3 rounded-xl border p-4" style={{ borderColor: BORDER, background: '#FFF7ED' }}>
            <p className="text-sm font-bold" style={{ color: '#9A3412' }}>
              Destinations pending for {boat.name} on {formatDateDisplay(tripDate)}.
            </p>
            <p className="mt-1 text-xs" style={{ color: INK_SOFT }}>
              Start check-in now. Boarding and both snorkel stops stay fully usable, and destination names update when the matching Captain's Log is saved.
            </p>
          </div>
        )}
        {!loading &&
          displayedTrips.map((trip) => (
            <button
              key={trip.tripKey}
              onClick={() => onSelectTrip({ boatId, tripDate, captainsLogId, tripOption: trip })}
              className="mb-2 w-full rounded-xl border bg-white p-3 text-left transition-all active:scale-[0.99]"
              style={{ borderColor: BORDER }}
            >
              <p className="text-sm font-black" style={{ color: INK }}>
                {trip.label}
              </p>
              <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>
                {trip.destinations.join(' · ')}
                {trip.pax ? ` · ${trip.pax} on log` : ''}
              </p>
            </button>
          ))}

        <span className="mb-2 mt-5 block text-xs font-bold" style={{ color: INK_SOFT }}>
          Charter
        </span>
        <button
          onClick={() => onSelectTrip({ boatId, tripDate, captainsLogId, tripOption: { tripKey: 'charter', label: 'Private Charter', destinations: [], captain: '', pax: '' } })}
          className="mb-2 w-full rounded-xl border bg-white p-3 text-left transition-all active:scale-[0.99]"
          style={{ borderColor: BORDER }}
        >
          <p className="text-sm font-black" style={{ color: INK }}>
            Private Charter Manifest
          </p>
          <p className="mt-0.5 text-xs" style={{ color: INK_SOFT }}>
            Upload the charter's passenger document. Names are read from every page, then grouped by last name for boarding.
          </p>
        </button>
      </div>
    </div>
  );
}
