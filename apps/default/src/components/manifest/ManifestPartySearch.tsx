import { useRef, useState } from 'react';
import type { ManifestParty } from '@/lib/manifestCheckins';

export function manifestPartyKey(party: ManifestParty): string {
  return party.nodeId ?? `party-${party.partyNumber}`;
}

export function ManifestPartySearch({ parties, onSelect, partyNumberFor }: { parties: ManifestParty[]; onSelect: (party: ManifestParty) => void; partyNumberFor?: (party: ManifestParty) => number | null }) {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const term = query.trim().toLocaleLowerCase();
  const matches = term ? parties.filter((party) =>
    party.partyName.toLocaleLowerCase().includes(term) ||
    party.passengerNames.some((guest) => guest.fullName.toLocaleLowerCase().includes(term)),
  ) : [];

  return (
    <section aria-label="Find a party" className="rounded-xl border border-[#D1D5DB] bg-white p-3 shadow-sm">
      <label htmlFor="manifest-party-search" className="mb-2 block text-sm font-black text-[#111111]">Find a party or guest</label>
      <div className="flex items-center gap-2">
        <input
          ref={inputRef}
          id="manifest-party-search"
          type="search"
          inputMode="search"
          autoComplete="off"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Type a guest or party name"
          className="min-h-14 min-w-0 flex-1 rounded-xl border border-[#6B7280] bg-white px-4 text-base text-[#111111] placeholder:text-[#4B5563] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
        />
        <button
          type="button"
          onClick={() => { setQuery(''); inputRef.current?.focus(); }}
          aria-label="Clear party search"
          className="min-h-14 shrink-0 rounded-xl border border-[#6B7280] bg-white px-4 text-sm font-bold text-[#111111] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
        >Clear</button>
      </div>
      {term && (
        <div role="status" aria-live="polite" className="mt-2">
          {matches.length ? (
            <ul aria-label="Matching parties" className="max-h-64 space-y-1 overflow-y-auto overscroll-contain">
              {matches.map((party) => (
                <li key={manifestPartyKey(party)}>
                  <button
                    type="button"
                    onClick={() => { onSelect(party); setQuery(''); inputRef.current?.blur(); }}
                    className="min-h-14 w-full rounded-lg border border-[#E5E5E5] bg-[#FBF7EF] px-3 py-2 text-left text-sm font-bold text-[#111111] focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2 focus-visible:outline-[#111111]"
                  >
                    {(partyNumberFor ? partyNumberFor(party) : party.partyNumber) ? `Party ${partyNumberFor ? partyNumberFor(party) : party.partyNumber} · ` : ''}{party.partyName} · {party.passengerCount} {party.passengerCount === 1 ? 'guest' : 'guests'}
                  </button>
                </li>
              ))}
            </ul>
          ) : <p className="px-2 py-3 text-sm text-[#4B5563]">No matching parties on this manifest.</p>}
        </div>
      )}
    </section>
  );
}
