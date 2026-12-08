/**
 * Trip Selection — the commission-eligible trips for one boat, shown as large
 * buttons. No filters, no browsing of other trips: each boat's list is fixed
 * (see ELIGIBLE_TRIPS_BY_BOAT in commissionCore.ts) so a Calypso trip can
 * never appear under Malolo or vice versa.
 */

import { ELIGIBLE_TRIPS_BY_BOAT } from '@/lib/commissionCore';

interface Props {
  boat: string;
  onSelectTrip: (trip: string) => void;
  onBack: () => void;
}

export function TripSelection({ boat, onSelectTrip, onBack }: Props) {
  const trips = ELIGIBLE_TRIPS_BY_BOAT[boat] ?? [];

  return (
    <div className="space-y-4">
      <button
        type="button"
        onClick={onBack}
        className="flex min-h-11 items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-slate-600 hover:text-slate-900 active:bg-slate-100 transition-all"
      >
        <span>‹</span>
        <span>Back to boat selection</span>
      </button>

      <section className="rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-widest text-gray-500">{boat}</p>
        <h2 className="mt-1 text-2xl font-black text-black">Choose a Trip</h2>
        <p className="mt-2 text-sm text-gray-600">Select today's trip to start the commission report.</p>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {trips.map((trip) => (
          <button
            key={trip}
            type="button"
            onClick={() => onSelectTrip(trip)}
            className="min-h-20 rounded-2xl border-2 border-gray-400 bg-white px-5 text-center text-lg font-extrabold text-black shadow-sm transition-all hover:shadow-md active:scale-[0.98]"
          >
            {trip}
          </button>
        ))}
      </div>
    </div>
  );
}
