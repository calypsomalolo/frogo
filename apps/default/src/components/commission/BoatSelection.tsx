/**
 * Boat Selection — first screen for starting a new commission report.
 * 
 * Three large selectable boat buttons displaying each boat's logo.
 * Uses paper-white background, black lettering, and button styling matching
 * Maintenance Work Orders for consistency across Frogo.
 * Logos sourced from Frogo's existing boat image assets.
 */

const BOAT_LOGOS: Record<string, string> = {
  Calypso: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg',
  Malolo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg',
  Quicksilver: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg',
};

const BOATS = [
  { name: 'Calypso' },
  { name: 'Malolo' },
  { name: 'Quicksilver' },
];

interface Props {
  onSelectBoat: (boat: string) => void;
}

export function BoatSelection({ onSelectBoat }: Props) {
  return (
    <div className="space-y-4 p-4 pb-10">
      <section className="rounded-3xl border border-gray-200 bg-white p-5 shadow-sm">
        <p className="text-xs font-bold uppercase tracking-widest text-gray-500">Start a new report</p>
        <h2 className="mt-1 text-2xl font-black text-black">Choose a Boat</h2>
        <p className="mt-2 text-sm text-gray-600">Select a vessel to begin the commission report workflow.</p>
      </section>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        {BOATS.map((boat) => (
          <button
            key={boat.name}
            type="button"
            onClick={() => onSelectBoat(boat.name)}
            aria-label={boat.name}
            className="group relative flex min-h-40 items-center justify-center overflow-hidden rounded-2xl border-2 border-gray-400 bg-white p-4 shadow-sm transition-all hover:shadow-md active:scale-[0.98]"
          >
            <img
              src={BOAT_LOGOS[boat.name]}
              alt=""
              className="max-h-32 max-w-full object-contain"
            />
          </button>
        ))}
      </div>
    </div>
  );
}
