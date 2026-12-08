import { useState, useCallback, useEffect } from 'react';
import { RotateCcw, CheckCircle2, Circle, ClipboardList, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import { loadCoiChecklist, saveCoiChecklist } from '@/lib/coiChecklistCloud';
import { MAINTENANCE_NAVY } from '@/config/maintenanceHome';
import {
  CREW_INK,
  CREW_MUTED,
  CrewQuietButton,
  CrewScreenShell,
  CrewSectionNote,
  CrewSectionTitle,
} from '@/components/crew/crewSurface';

export type CoiVessel = 'Calypso' | 'Malolo' | 'Quicksilver';

interface ChecklistItem {
  id: string;
  category: string;
  label: string;
  note?: string;
}

const COI_CHECKLIST: Record<CoiVessel, ChecklistItem[]> = {
  Calypso: [
    { id: 'c-id-1', category: 'Vessel Identity', label: 'COI document onboard and accessible', note: 'Expires 12 Apr 2027' },
    { id: 'c-id-2', category: 'Vessel Identity', label: 'Official number (1254243) matches hull marking' },
    { id: 'c-id-3', category: 'Vessel Identity', label: 'Call sign WDJ3970 posted in wheelhouse' },
    { id: 'c-mn-1', category: 'Manning', label: '1 licensed Master onboard' },
    { id: 'c-mn-2', category: 'Manning', label: 'Minimum 5 Deckhands present (standard ops)' },
    { id: 'c-mn-3', category: 'Manning', label: 'Whale Watch / Dinner Cruise: min 3 deckhands if reduced manning — NO in-water passenger activities' },
    { id: 'c-mn-4', category: 'Manning', label: 'Alternate Master & crew arranged if voyage exceeds 12 hrs in 24-hr period' },
    { id: 'c-px-1', category: 'Passenger Limits', label: 'Total persons 163 or fewer (149 passengers + 8 crew + others)' },
    { id: 'c-px-2', category: 'Passenger Limits', label: '2nd deck: 80 passengers max' },
    { id: 'c-px-3', category: 'Passenger Limits', label: '3rd deck: 30 passengers max' },
    { id: 'c-px-4', category: 'Passenger Limits', label: 'Underwater viewing compartment closed while underway or after dark' },
    { id: 'c-ls-1', category: 'Lifesaving Equipment', label: '163 adult life preservers accounted for and serviceable' },
    { id: 'c-ls-2', category: 'Lifesaving Equipment', label: '17 child PFDs (one per person under 90 lbs) accounted for' },
    { id: 'c-ls-3', category: 'Lifesaving Equipment', label: '3 ring buoys in place' },
    { id: 'c-ls-4', category: 'Lifesaving Equipment', label: '4 life floats (88-person capacity) inspected and ready' },
    { id: 'c-ls-5', category: 'Lifesaving Equipment', label: 'EPIRB inspected, battery current, registered' },
    { id: 'c-fs-1', category: 'Fire Safety', label: 'Fire pump operational — test run completed' },
    { id: 'c-fs-2', category: 'Fire Safety', label: 'Halocarbon fixed systems armed (port & stbd machinery spaces)' },
    { id: 'c-fs-3', category: 'Fire Safety', label: '1 x 10-B:C extinguisher in place and tagged' },
    { id: 'c-fs-4', category: 'Fire Safety', label: '2 x 2-A extinguishers in place and tagged' },
    { id: 'c-fs-5', category: 'Fire Safety', label: '2 x 40-B:C extinguishers in place and tagged' },
    { id: 'c-sr-1', category: 'Speed & Route', label: 'Route confirmed: Pacific Ocean, HI — within 20 miles of safe harbor' },
    { id: 'c-sr-2', category: 'Speed & Route', label: 'Wave height checked and speed limits confirmed' },
    { id: 'c-hs-1', category: 'Hull & Stability', label: 'Stability Letter (09 Jul 2025) onboard' },
    { id: 'c-hs-2', category: 'Hull & Stability', label: 'Last hull exam 04 Jun 2025 — next due 30 Jun 2027' },
  ],
  Malolo: [
    { id: 'm-id-1', category: 'Vessel Identity', label: 'COI document onboard and accessible', note: 'Expires 31 Aug 2026' },
    { id: 'm-id-2', category: 'Vessel Identity', label: 'Official number (592928) matches hull marking' },
    { id: 'm-id-3', category: 'Vessel Identity', label: 'Call sign WCP9808 posted in wheelhouse' },
    { id: 'm-mn-1', category: 'Manning', label: '1 licensed Master onboard' },
    { id: 'm-mn-2', category: 'Manning', label: 'Minimum 1 Deckhand present' },
    { id: 'm-mn-3', category: 'Manning', label: 'Alternate Master & crew arranged if voyage exceeds 12 hrs in 24-hr period' },
    { id: 'm-px-1', category: 'Passenger Limits', label: 'Total persons 72 or fewer (66 passengers + 4 crew)' },
    { id: 'm-ls-1', category: 'Lifesaving Equipment', label: '72 adult life preservers accounted for and serviceable' },
    { id: 'm-ls-2', category: 'Lifesaving Equipment', label: '8 child PFDs (one per person under 90 lbs) accounted for' },
    { id: 'm-ls-3', category: 'Lifesaving Equipment', label: '1 ring buoy with light & line in place' },
    { id: 'm-ls-4', category: 'Lifesaving Equipment', label: '2 life floats (36-person capacity) inspected and ready' },
    { id: 'm-ls-5', category: 'Lifesaving Equipment', label: 'EPIRB inspected, battery current, registered' },
    { id: 'm-fs-1', category: 'Fire Safety', label: 'Fire pump operational — test run completed' },
    { id: 'm-fs-2', category: 'Fire Safety', label: 'Halocarbon fixed systems armed (port & stbd engine rooms, 275 cu ft each)' },
    { id: 'm-fs-3', category: 'Fire Safety', label: '1 x 10-B:C extinguisher in place and tagged' },
    { id: 'm-fs-4', category: 'Fire Safety', label: '1 x 40-B:C extinguisher in place and tagged' },
    { id: 'm-hs-1', category: 'Hull & Stability', label: 'Stability Letter (06 Mar 2023) onboard' },
    { id: 'm-hs-2', category: 'Hull & Stability', label: 'Last drydock 22 Oct 2024 — next due 31 Oct 2026' },
    { id: 'm-sr-1', category: 'Route', label: 'Route confirmed: Maui/Lanai/Molokai coasts — within 20 miles of safe harbor' },
  ],
  Quicksilver: [
    { id: 'q-id-1', category: 'Vessel Identity', label: 'COI document onboard and accessible', note: 'Expires 13 Dec 2028' },
    { id: 'q-id-2', category: 'Vessel Identity', label: 'Official number (1144887) matches hull marking' },
    { id: 'q-id-3', category: 'Vessel Identity', label: 'Call sign WDH2369 posted in wheelhouse' },
    { id: 'q-mn-1', category: 'Manning', label: '1 licensed Master onboard' },
    { id: 'q-mn-2', category: 'Manning', label: 'Minimum 2 Deckhands present' },
    { id: 'q-mn-3', category: 'Manning', label: 'In-water activities: only 1 required deckhand may enter water (moored or at anchor)' },
    { id: 'q-mn-4', category: 'Manning', label: 'Alternate Master & crew arranged if voyage exceeds 12 hrs in 24-hr period' },
    { id: 'q-px-1', category: 'Passenger Limits', label: 'Total persons 152 or fewer (149 passengers)' },
    { id: 'q-px-2', category: 'Passenger Limits', label: 'Dinner Cruise: 86 total max (80 passengers) with tables; 72 passengers on upper deck max' },
    { id: 'q-ls-1', category: 'Lifesaving Equipment', label: '152 adult life preservers accounted for and serviceable' },
    { id: 'q-ls-2', category: 'Lifesaving Equipment', label: '16 child PFDs (one per person under 90 lbs) accounted for' },
    { id: 'q-ls-3', category: 'Lifesaving Equipment', label: '1 ring buoy with light & line in place' },
    { id: 'q-ls-4', category: 'Lifesaving Equipment', label: '4 life floats (76-person capacity) inspected and ready' },
    { id: 'q-ls-5', category: 'Lifesaving Equipment', label: 'EPIRB inspected, battery current, registered' },
    { id: 'q-fs-1', category: 'Fire Safety', label: 'Fire pump operational — test run completed' },
    { id: 'q-fs-2', category: 'Fire Safety', label: 'Halocarbon fixed systems armed (port & stbd engine rooms, 500 cu ft each)' },
    { id: 'q-fs-3', category: 'Fire Safety', label: '4 x 40-B:C extinguishers in place and tagged' },
    { id: 'q-fs-4', category: 'Fire Safety', label: 'Main Deck fire hose: 1 x 1.5 in dia, 50 ft — connected and accessible' },
    { id: 'q-hs-1', category: 'Hull & Stability', label: 'Stability Letter (27 May 2011) onboard' },
    { id: 'q-hs-2', category: 'Hull & Stability', label: 'Last drydock 05 Dec 2023 — next due 31 Dec 2025' },
    { id: 'q-hs-3', category: 'Hull & Stability', label: 'Annual internal structural exam completed per 46 CFR 176.600' },
    { id: 'q-sr-1', category: 'Route', label: 'Route confirmed: Hawaiian Islands — within 20 nautical miles of safe harbor' },
  ],
};


const CATEGORY_ORDER = [
  'Vessel Identity', 'Manning', 'Passenger Limits',
  'Lifesaving Equipment', 'Fire Safety', 'Speed & Route', 'Route', 'Hull & Stability',
];

interface CoiChecklistProps {
  vessel: CoiVessel;
  onClose: () => void;
}

export function CoiChecklist({ vessel, onClose }: CoiChecklistProps) {
  const items = COI_CHECKLIST[vessel];
  const [checked, setChecked] = useState<Set<string>>(new Set());
  const [version, setVersion] = useState(0);
  const [syncState, setSyncState] = useState<'loading' | 'syncing' | 'synced' | 'error' | 'conflict'>('loading');
  const [syncMessage, setSyncMessage] = useState('Loading cloud progress…');
  const [collapsedCats, setCollapsedCats] = useState<Set<string>>(new Set());

  useEffect(() => {
    let active = true;
    setSyncState('loading');
    setSyncMessage('Loading cloud progress…');
    loadCoiChecklist(vessel)
      .then((saved) => {
        if (!active) return;
        setChecked(new Set(saved?.checkedIds ?? []));
        setVersion(saved?.version ?? 0);
        setSyncState('synced');
        setSyncMessage(saved ? 'Cloud progress loaded' : 'Ready to save to Frogo cloud');
      })
      .catch(() => {
        if (!active) return;
        setSyncState('error');
        setSyncMessage('Could not load cloud progress');
      });
    return () => { active = false; };
  }, [vessel]);

  const persist = useCallback(async (next: Set<string>) => {
    setSyncState('syncing');
    setSyncMessage('Syncing checklist…');
    try {
      const result = await saveCoiChecklist(vessel, [...next], version, 'bossfrogoperations@gmail.com');
      if (!result.success && result.conflict) {
        setChecked(new Set(result.state.checkedIds));
        setVersion(result.state.version);
        setSyncState('conflict');
        setSyncMessage(`Newer progress found from ${result.conflict.lastEditedBy}`);
        return;
      }
      setVersion(result.state.version);
      setSyncState('synced');
      setSyncMessage('COI checklist synced');
    } catch {
      setSyncState('error');
      setSyncMessage('Sync failed - your change is not confirmed in the cloud');
    }
  }, [vessel, version]);

  const toggle = useCallback((id: string) => {
    const next = new Set(checked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setChecked(next);
    void persist(next);
  }, [checked, persist]);

  const reset = useCallback(() => {
    const next = new Set<string>();
    setChecked(next);
    void persist(next);
  }, [persist]);

  const toggleCategory = useCallback((cat: string) => {
    setCollapsedCats(prev => {
      const next = new Set(prev);
      if (next.has(cat)) next.delete(cat); else next.add(cat);
      return next;
    });
  }, []);

  const grouped = CATEGORY_ORDER.reduce<Array<{ category: string; items: ChecklistItem[] }>>(
    (acc, cat) => {
      const catItems = items.filter(i => i.category === cat);
      if (catItems.length > 0) acc.push({ category: cat, items: catItems });
      return acc;
    }, [],
  );

  const total = items.length;
  const done = checked.size;
  const allDone = done === total;
  const pct = total > 0 ? Math.round((done / total) * 100) : 0;

  return (
    <CrewScreenShell
      title={`COI Checklist · ${vessel}`}
      backLabel="the certificate"
      onBack={onClose}
      documentTitle={`Frog OS · COI Checklist · ${vessel}`}
    >
      <div className="flex items-center gap-2">
        <ClipboardList size={20} style={{ color: MAINTENANCE_NAVY }} aria-hidden />
        <CrewSectionTitle>Inspection Checklist</CrewSectionTitle>
      </div>
      <CrewSectionNote>Every item the inspector will ask to see.</CrewSectionNote>

      <div className="mt-3 flex items-center gap-1.5 text-[12px] font-semibold" aria-live="polite">
        <RefreshCw
          size={13}
          className={
            syncState === 'syncing' || syncState === 'loading'
              ? 'animate-spin motion-reduce:animate-none'
              : undefined
          }
          style={{ color: syncState === 'synced' ? '#1F5C36' : syncState === 'error' || syncState === 'conflict' ? '#8A5A0B' : CREW_MUTED }}
          aria-hidden
        />
        <span style={{ color: syncState === 'synced' ? '#1F5C36' : syncState === 'error' || syncState === 'conflict' ? '#8A5A0B' : CREW_MUTED }}>
          {syncMessage}
        </span>
      </div>

      <div className="mt-3 rounded-2xl border border-[#DDE3EA] bg-white px-4 py-3.5">
        <div className="mb-2 flex items-baseline justify-between gap-2">
          <span className="text-[13px] font-semibold" style={{ color: CREW_MUTED }}>
            {allDone ? 'All items complete' : `${done} of ${total} items checked`}
          </span>
          <span className="text-[15px] font-black tabular-nums" style={{ color: MAINTENANCE_NAVY }}>
            {pct}%
          </span>
        </div>
        <div className="h-2 w-full overflow-hidden rounded-full bg-[#EDF0F4]" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Checklist progress">
          <div
            className="h-full rounded-full transition-all duration-500 motion-reduce:transition-none"
            style={{ width: `${pct}%`, background: allDone ? '#2E7D4F' : MAINTENANCE_NAVY }}
          />
        </div>
      </div>

      {allDone && (
        <div className="mt-3 flex items-center gap-2 rounded-2xl border border-[#C9E2CF] bg-[#EEF6EF] px-4 py-3">
          <CheckCircle2 size={18} style={{ color: '#1F5C36' }} aria-hidden />
          <p className="text-[13px] font-semibold" style={{ color: '#1F5C36' }}>
            COI inspection complete — {vessel} is cleared for departure.
          </p>
        </div>
      )}

      <div className="mt-4 space-y-3">
        {grouped.map(({ category, items: catItems }) => {
          const catDone = catItems.filter((i) => checked.has(i.id)).length;
          const catAll = catDone === catItems.length;
          const isCollapsed = collapsedCats.has(category);

          return (
            <div key={category} className="overflow-hidden rounded-2xl border border-[#DDE3EA] bg-white">
              <button
                type="button"
                onClick={() => toggleCategory(category)}
                aria-expanded={!isCollapsed}
                className="flex min-h-12 w-full items-center justify-between gap-2 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#12294A]/25"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span className="min-w-0 truncate text-[13px] font-black uppercase tracking-[0.1em]" style={{ color: MAINTENANCE_NAVY }}>
                    {category}
                  </span>
                  {catAll && <CheckCircle2 size={15} className="shrink-0" style={{ color: '#1F5C36' }} aria-hidden />}
                </span>
                <span className="flex shrink-0 items-center gap-2">
                  <span className="text-[12px] font-bold tabular-nums" style={{ color: CREW_MUTED }}>
                    {catDone}/{catItems.length}
                  </span>
                  {isCollapsed ? (
                    <ChevronDown size={16} style={{ color: CREW_MUTED }} aria-hidden />
                  ) : (
                    <ChevronUp size={16} style={{ color: CREW_MUTED }} aria-hidden />
                  )}
                </span>
              </button>

              {!isCollapsed && (
                <ul className="divide-y divide-[#EDF0F4] border-t border-[#DDE3EA]" role="list">
                  {catItems.map((item) => {
                    const isChecked = checked.has(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggle(item.id)}
                          aria-pressed={isChecked}
                          className="flex min-h-12 w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-[#F4F6F9] active:bg-[#EDF0F4] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-inset focus-visible:ring-[#12294A]/25"
                        >
                          {isChecked ? (
                            <CheckCircle2 size={20} className="mt-0.5 shrink-0" style={{ color: '#2E7D4F' }} aria-hidden />
                          ) : (
                            <Circle size={20} className="mt-0.5 shrink-0" style={{ color: '#C3CBD5' }} aria-hidden />
                          )}
                          <span className="min-w-0 flex-1">
                            <span
                              className="block text-[14px] font-semibold leading-snug"
                              style={{ color: isChecked ? CREW_MUTED : CREW_INK, textDecoration: isChecked ? 'line-through' : undefined }}
                            >
                              {item.label}
                            </span>
                            {item.note && (
                              <span className="mt-0.5 block text-[12px] font-semibold" style={{ color: '#8A5A0B' }}>
                                {item.note}
                              </span>
                            )}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-5">
        <CrewQuietButton label="Reset checklist" icon={<RotateCcw size={17} aria-hidden />} onClick={reset} />
      </div>
    </CrewScreenShell>
  );
}
