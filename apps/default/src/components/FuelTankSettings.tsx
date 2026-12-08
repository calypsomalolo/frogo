import { useState } from 'react';
import { Fuel } from 'lucide-react';
import { useTankStore } from '@/lib/useTankStore';

const BOATS = ['calypso', 'malolo', 'quicksilver'] as const;
const BOAT_LABELS: Record<string, string> = {
  calypso: 'Calypso',
  malolo: 'Malolo',
  quicksilver: 'Quicksilver',
};

export function FuelTankSettings() {
  const { tanks, setCapacity } = useTankStore();
  const [editBoat, setEditBoat] = useState<string | null>(null);
  const [editVal, setEditVal] = useState('');

  const openEdit = (boat: string) => {
    setEditBoat(boat);
    setEditVal(tanks[boat]?.capacity ? String(tanks[boat].capacity) : '');
  };

  const save = () => {
    if (editBoat) {
      const n = Number(editVal);
      if (n > 0) setCapacity(editBoat, n);
      setEditBoat(null);
    }
  };

  return (
    <div className="rounded-2xl border border-sky-700/40 bg-[#07111f]/90 backdrop-blur-sm overflow-hidden">
      <div className="flex items-center gap-2.5 border-b border-sky-800/40 px-4 py-3">
        <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sky-900/60 text-sky-400">
          <Fuel className="w-3.5 h-3.5" />
        </div>
        <div>
          <p className="text-[10px] font-bold uppercase tracking-widest text-sky-500">Fuel Tank Capacity</p>
          <p className="text-xs text-white/50">Gallons per vessel</p>
        </div>
      </div>

      <div className="p-4 space-y-3">
        {BOATS.map(boat => (
          <div key={boat} className="flex items-center justify-between rounded-xl border border-white/[0.07] bg-white/[0.02] px-3.5 py-3">
            <span className="text-sm font-semibold text-white/70">{BOAT_LABELS[boat]}</span>
            {editBoat === boat ? (
              <div className="flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  value={editVal}
                  onChange={e => setEditVal(e.target.value)}
                  onKeyDown={e => e.key === 'Enter' && save()}
                  className="w-20 rounded-lg border border-sky-500/40 bg-[#0a1628] px-2 py-1 text-sm text-white text-center font-semibold focus:outline-none focus:border-sky-400"
                  autoFocus
                />
                <button onClick={save} className="text-xs font-bold text-sky-400 hover:text-sky-300 px-1">Save</button>
                <button onClick={() => setEditBoat(null)} className="text-xs text-white/30 hover:text-white/60 px-1">Cancel</button>
              </div>
            ) : (
              <button onClick={() => openEdit(boat)} className="text-sm font-bold text-sky-400/70 hover:text-sky-300 transition-colors">
                {tanks[boat]?.capacity ? `${tanks[boat].capacity} gal` : 'Not set'}
              </button>
            )}
          </div>
        ))}

        <p className="text-[10px] leading-relaxed text-white/25 pt-1">
          Set each vessel's fuel tank capacity in gallons. The analog fuel gauge will calculate gals from the percentage you select.
        </p>
      </div>
    </div>
  );
}
