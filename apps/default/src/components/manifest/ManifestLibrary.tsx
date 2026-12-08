import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { ErrorBoundary } from 'react-error-boundary';
import { reportGenesisError } from '@/lib/genesis';
import { ManifestPassengerSearch } from './ManifestPassengerSearch';
import type { PassengerSearchMatch } from '@/lib/manifestPassengerArchive';

const ManifestPassengerSummaryPage = lazy(() => import('@/pages/ManifestPassengerSummaryPage'));
import { formatDateDisplay, type BoatId } from '@/stores/logbookStore';
import {
  listAllManifestCheckIns,
  listCombinedManifestSessions,
  listTrashedCombinedManifestSessions,
  listTrashedManifestCheckIns,
  loadManifestCheckIn,
  restoreCombinedManifestSession,
  restoreManifestCheckIn,
  trashCombinedManifestSession,
  trashManifestCheckIn,
  TRIP_LABELS,
  formatHawaiiTime,
  type CombinedManifestSession,
  type ManifestCheckIn,
  type ManifestParty,
} from '@/lib/manifestCheckins';
import { ManifestFilePreview } from './ManifestFilePreview';
import { CombineManifestDialog, CombinedManifestCheckIn } from './CombinedManifestCheckIn';
import { ManifestDeleteDialog, ManifestTrashDialog } from './ManifestTrash';
import { PartyTabControl, usePartyTabRows } from './PartyTab';
import { CaptainsTabsScreen } from './CaptainsTabsScreen';
import { tabFromRows } from '@/lib/manifestTabs';
import { FrogoLibraryTheme } from '@/components/FrogoLibraryTheme';
import { loadManifestArchiveState } from '@/lib/manifestArchive';
import { ManifestArchivedReport } from './ManifestArchivedReport';

/*
 * Manifest Library — same shell, colors, boat selection, and monthly book
 * design as the Boat Log Library, applied to saved manifests instead of
 * Captain's Logs. A manifest's own boatId/tripDate (set the moment it is
 * uploaded) is what sorts it into the right boat and month here - there is
 * nothing extra to save, and every previously saved manifest and check-in
 * record is read exactly as it already is.
 */

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

/* Same mobile library palette as the Boat Log Library, reused so both read as one system. */
const PAPER = '#FBF7EF';
const SURFACE = '#FFFDF9';
const INK = '#22201D';
const INK_SOFT = '#5F594F';
const INK_FAINT = 'rgba(95,89,79,0.85)';
const HAIRLINE = 'rgba(34,32,29,0.10)';
const GOLD = '#B58A3C';
const GREEN = '#1B4D3E';
const RUST = '#8F4526';
const GOOD = '#16A34A';
const MISSING = '#DC2626';

interface LibraryBoat {
  boatId: BoatId;
  name: string;
  label: string;
  logo: string;
}

/* Same full boat-logo photos as the Boat Log Library's boat selector. */
const BOATS: LibraryBoat[] = [
  { boatId: 'calypso', name: 'CALYPSO', label: 'Calypso', logo: 'https://files.taskade.com/space-files/b7d19bda-987c-4e2f-89ec-59a9def04a67/original/IMG_4944.jpeg' },
  { boatId: 'malolo', name: 'MALOLO', label: 'Malolo', logo: 'https://files.taskade.com/space-files/14ee10d4-bc23-4d3b-b4f3-ea2a5fc54a53/original/IMG_4944.jpeg' },
  { boatId: 'quicksilver', name: 'QUICKSILVER', label: 'Quicksilver', logo: 'https://files.taskade.com/space-files/1b125e3b-19be-40ec-ae91-5c2e81407c65/original/IMG_4944.jpeg' },
];

function tripLabelFor(checkIn: ManifestCheckIn): string {
  return checkIn.tripKey === 'charter' ? checkIn.charterName || TRIP_LABELS.charter : TRIP_LABELS[checkIn.tripKey];
}

function partyNumberLabel(party: ManifestParty): string {
  return party.partyNumber > 0 ? `Party ${party.partyNumber}` : 'Group';
}

function formatLogDate(date: string) {
  if (!date) return '';
  return new Date(date + 'T12:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function monthKeyFromTripDate(tripDate: string): { year: number; month: number } | null {
  if (!tripDate || tripDate.length < 7) return null;
  const d = new Date(tripDate + 'T12:00:00');
  if (Number.isNaN(d.getTime())) return null;
  return { year: d.getFullYear(), month: d.getMonth() };
}

/* ── Shared card shell — same shape as the Boat Log Library's month cards ── */

function CardTile({ color, children }: { color: string; children: React.ReactNode }) {
  return (
    <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl" style={{ background: `${color}14`, border: `1px solid ${color}33`, color }}>
      {children}
    </span>
  );
}

function SectionLabel({ text }: { text: string }) {
  return (
    <p className="mb-2.5 px-1 text-[12px] font-bold uppercase" style={{ color: INK_SOFT, letterSpacing: '0.04em' }}>
      {text}
    </p>
  );
}

function LibraryCard({ tile, title, line1, line2, logo, ariaLabel, onOpen }: {
  tile: React.ReactNode; title: string; line1: string; line2?: string; logo: string; ariaLabel: string; onOpen: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={ariaLabel}
      className="flex min-h-[84px] w-full items-center gap-3.5 rounded-2xl px-4 py-3 text-left transition-transform active:scale-[0.99]"
      style={{ background: SURFACE, border: `1px solid ${HAIRLINE}`, boxShadow: '0 1px 2px rgba(34,32,29,0.06)' }}
    >
      {tile}
      <span className="min-w-0 flex-1">
        <span className="block truncate text-[16px] font-bold leading-tight" style={{ color: INK }}>{title}</span>
        <span className="mt-1 block truncate text-[13px] font-semibold" style={{ color: INK_SOFT }}>{line1}</span>
        {line2 ? <span className="mt-0.5 block truncate text-[12px]" style={{ color: INK_FAINT }}>{line2}</span> : null}
      </span>
      <img src={logo} alt="" className="h-8 w-8 shrink-0 rounded-full object-cover" style={{ border: `1px solid ${GOLD}59` }} />
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={INK_SOFT} strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="shrink-0">
        <polyline points="9 18 15 12 9 6" />
      </svg>
    </button>
  );
}

/* ── One manifest inside a month's book — same dark row shape as a daily log ── */

function ManifestRow({ checkIn, onOpen, onTrash }: { checkIn: ManifestCheckIn; onOpen: () => void; onTrash: () => void }) {
  const isComplete = checkIn.status === 'completed';
  const dateLabel = checkIn.tripDate
    ? new Date(checkIn.tripDate + 'T12:00:00').toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })
    : 'Undated manifest';

  return (
    <div
      className="w-full overflow-hidden rounded-xl"
      style={{
        background: 'linear-gradient(180deg, #1a0f08 0%, #120a04 100%)',
        border: `1px solid ${isComplete ? '#3d2b18' : '#5a3420'}`,
        boxShadow: '0 4px 16px rgba(0,0,0,0.5)',
      }}
    >
      <button onClick={onOpen} className="w-full text-left transition-all active:scale-[0.98]">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="h-2 w-2 shrink-0 rounded-full" style={{ background: isComplete ? '#34d399' : '#f59e0b', boxShadow: `0 0 6px ${isComplete ? 'rgba(52,211,153,0.5)' : 'rgba(245,158,11,0.5)'}` }} />
            <span className="min-w-0">
              <span className="block truncate text-sm font-bold" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>{dateLabel}</span>
              <span className="block truncate text-[11px]" style={{ color: '#8B7355' }}>
                {tripLabelFor(checkIn)} · {checkIn.totalParties} part{checkIn.totalParties === 1 ? 'y' : 'ies'} · {checkIn.totalPassengers} passengers
              </span>
            </span>
          </div>
          <div className="flex shrink-0 items-center gap-3">
            <span className="rounded-full px-2 py-0.5 text-[10px] font-semibold" style={{ background: isComplete ? 'rgba(52,211,153,0.12)' : 'rgba(245,158,11,0.12)', color: isComplete ? '#34d399' : '#f59e0b' }}>
              {isComplete ? checkIn.hasFinalReport ? 'Archived HTML' : 'Final report pending' : 'Checking In'}
            </span>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#8B7355" strokeWidth="2" strokeLinecap="round"><polyline points="9 18 15 12 9 6" /></svg>
          </div>
        </div>
      </button>
      <div className="border-t px-3 py-2" style={{ borderColor: 'rgba(180,150,100,0.14)' }}>
        <button type="button" onClick={onTrash} className="min-h-10 w-full rounded-lg text-xs font-black" style={{ color: '#FCA5A5', background: 'rgba(143,69,38,0.14)' }}>Delete manifest</button>
      </div>
    </div>
  );
}

/* ── Manifest Record Viewer — the uploaded PDF, party list, and all check-in stages, read-only ── */

function ManifestRecordViewer(props: { checkIn: ManifestCheckIn; boat: LibraryBoat; onClose: () => void; onTrash: (checkIn: ManifestCheckIn) => void }) {
  const [completed, setCompleted] = useState<boolean | null>(null);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setCompleted(null);
    setError('');
    loadManifestArchiveState(props.checkIn.checkInKey).then((state) => { if (!cancelled) setCompleted(state.completed); }).catch((err: unknown) => { if (!cancelled) setError(err instanceof Error ? err.message : 'Could not open this Manifest. Retry.'); });
    return () => { cancelled = true; };
  }, [props.checkIn.checkInKey, retry]);
  if (completed === true) return <ManifestArchivedReport checkInKey={props.checkIn.checkInKey} onClose={props.onClose} />;
  if (completed === false) return <LiveManifestRecordViewer {...props} />;
  return <div className="fixed inset-0 z-[10600] flex flex-col p-6" style={{ background: '#FFFFFF', color: '#111111' }}><button type="button" onClick={props.onClose} className="min-h-12 self-start rounded-xl border-2 border-black px-4 font-black">Close</button>{error ? <div role="alert" className="mt-6 text-sm font-bold text-red-700"><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="min-h-12 px-4 underline">Retry</button></div> : <div className="mt-6 h-64 animate-pulse rounded-xl bg-stone-100" aria-label="Loading saved Manifest" />}</div>;
}

function LiveManifestRecordViewer({ checkIn, boat, onClose, onTrash }: { checkIn: ManifestCheckIn; boat: LibraryBoat; onClose: () => void; onTrash: (checkIn: ManifestCheckIn) => void }) {
  const { rows: tabRows, error: tabSyncError, refresh: refreshTabs } = usePartyTabRows();
  const [parties, setParties] = useState<ManifestParty[] | null>(null);
  const [showCaptainsTabs, setShowCaptainsTabs] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    loadManifestCheckIn(checkIn.checkInKey)
      .then((result) => {
        if (cancelled) return;
        if (!result) { setError(true); setLoading(false); return; }
        setParties(result.parties);
        setLoading(false);
      })
      .catch(() => { if (!cancelled) { setError(true); setLoading(false); } });
    return () => { cancelled = true; };
  }, [checkIn.checkInKey]);

  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.body.style.overflow = prev; };
  }, []);

  const isCharter = checkIn.tripKey === 'charter';
  const dateLabel = checkIn.tripDate ? formatDateDisplay(checkIn.tripDate) : 'Undated';
  const visibleStages = checkIn.status === 'completed'
    ? checkIn.destinations.filter((stage) => checkIn.destinationCompletion[stage])
    : checkIn.destinations;
  const tripPlanLabel = checkIn.destinationPlan === 'one_destination'
    ? 'One destination today'
    : checkIn.destinationPlan === 'two_destinations'
      ? 'Two destinations'
      : '';
  const groupChangesNewestFirst = [...checkIn.groupChanges].reverse();

  return (
    <div className="fixed inset-0 z-[10600] flex flex-col" style={{ background: 'rgba(8,4,2,0.98)' }}>
      <div
        className="flex shrink-0 items-center justify-between px-4 py-3"
        style={{ borderBottom: '1px solid rgba(180,150,100,0.12)', background: 'linear-gradient(180deg, rgba(20,10,5,0.98) 0%, rgba(15,8,3,0.94) 100%)' }}
      >
        <div className="flex items-center gap-1">
          <button onClick={() => onTrash(checkIn)} className="min-h-11 rounded-lg px-3 text-xs font-bold" style={{ color: '#FCA5A5' }}>Delete</button>
          <button onClick={onClose} className="flex min-h-11 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-amber-400/50 transition-all hover:text-amber-300 active:bg-amber-900/20">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            Close
          </button>
        </div>
        <span className="mx-2 truncate text-sm font-bold uppercase tracking-[0.12em]" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
          {boat.name} — {dateLabel}
        </span>
        <span className="shrink-0 truncate text-[10px] font-semibold text-[#8B7355]">{tripLabelFor(checkIn)}</span>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-5" style={{ background: PAPER }}>
        <div className="mx-auto flex max-w-2xl flex-col gap-6">
          {checkIn.sourceFileUrl && (
            <div>
              <SectionLabel text={isCharter ? 'Charter document' : 'Uploaded manifest'} />
              <ManifestFilePreview fileUrl={checkIn.sourceFileUrl} fileName={checkIn.sourceFileName} />
            </div>
          )}

          {isCharter && checkIn.reviewedPassengers.length > 0 && (
            <div>
              <SectionLabel text={`Reviewed passengers (${checkIn.reviewedPassengers.length})`} />
              <div className="rounded-xl border px-3.5 py-2.5" style={{ borderColor: HAIRLINE, background: SURFACE }}>
                {checkIn.reviewedPassengers.map((passenger) => (
                  <p key={passenger.passengerId} className="py-0.5 text-sm font-semibold" style={{ color: INK }}>{passenger.fullName}</p>
                ))}
              </div>
            </div>
          )}

          {isCharter && groupChangesNewestFirst.length > 0 && (
            <div>
              <SectionLabel text="Group changes" />
              <div className="flex flex-col gap-2">
                {groupChangesNewestFirst.map((change, index) => (
                  <div key={`${change.at}-${index}`} className="rounded-xl border px-3.5 py-2" style={{ borderColor: HAIRLINE, background: SURFACE }}>
                    <p className="text-xs font-bold" style={{ color: INK }}>{change.detail}</p>
                    <p className="mt-0.5 text-[11px]" style={{ color: INK_SOFT }}>
                      {formatHawaiiTime(change.at)}{change.by ? ` by ${change.by}` : ''}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          )}

          {tripPlanLabel ? (
            <div className="rounded-xl border px-3.5 py-2.5" style={{ borderColor: GOOD, background: `${GOOD}08` }}>
              <p className="text-xs font-black" style={{ color: GOOD }}>Trip destination plan</p>
              <p className="mt-0.5 text-sm font-bold" style={{ color: INK }}>{tripPlanLabel}</p>
            </div>
          ) : null}

          {loading ? (
            <div className="flex items-center justify-center py-10">
              <div className="flex flex-col items-center gap-3">
                <div className="h-8 w-8 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(95,89,79,0.2)', borderTopColor: INK_SOFT }} />
                <span className="text-xs" style={{ color: INK_SOFT }}>Loading manifest…</span>
              </div>
            </div>
          ) : error || !parties ? (
            <p className="py-6 text-center text-sm font-semibold" style={{ color: RUST }}>This manifest could not be opened.</p>
          ) : (
            <>
              <button type="button" onClick={() => setShowCaptainsTabs(true)} className="min-h-16 w-full rounded-xl border-2 px-4 text-left text-lg font-black focus-visible:outline focus-visible:outline-4 focus-visible:outline-offset-2" style={{ borderColor: '#B45309', background: '#FFFBEB', color: INK }}>Captain's Tabs →</button>
              <div>
                <SectionLabel text={`Parties (${parties.length})`} />
                <div className="flex flex-col gap-2">
                  {parties.map((party) => (
                    <div key={party.nodeId ?? party.partyNumber} className="rounded-xl border px-3.5 py-2.5" style={{ borderColor: party.noShow ? '#FCD34D' : HAIRLINE, background: party.noShow ? '#FFFBEB' : SURFACE, boxShadow: tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid ? '0 0 0 3px #0F766E' : undefined }}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="truncate text-sm font-bold" style={{ color: INK }}>{partyNumberLabel(party)} · {party.partyName}</span>
                        <span className="shrink-0 text-xs font-semibold" style={{ color: INK_SOFT }}>
                          {party.passengerCount} {party.passengerCount === 1 ? 'passenger' : 'passengers'}
                        </span>
                      </div>
                      {tabRows && party.nodeId && tabFromRows(tabRows, party.nodeId, checkIn.checkInKey).paid && <span className="mt-1 inline-block rounded px-2 py-0.5 text-xs font-black text-white" style={{ background: '#0F766E' }}>PAID</span>}
                      <PartyTabControl checkIn={checkIn} party={party} rows={tabRows} syncError={tabSyncError} refresh={refreshTabs} />
                      {isCharter && party.passengerNames.length > 0 ? (
                        <p className="mt-1 text-[11px] font-semibold" style={{ color: INK_SOFT }}>
                          {party.passengerNames.map((passenger) => passenger.fullName).join(' · ')}
                        </p>
                      ) : null}
                      {party.noShow ? (
                        <div className="mt-1" style={{ color: '#92400E' }}>
                          <p className="text-[11px] font-bold">No Show · {party.noShow.outcome} · {formatHawaiiTime(party.noShow.recordedAt)}{party.noShow.recordedBy ? ` by ${party.noShow.recordedBy}` : ''}</p>
                          {party.noShow.otherReason ? <p className="mt-0.5 text-[11px] font-semibold">Reason: {party.noShow.otherReason}</p> : null}
                        </div>
                      ) : null}
                    </div>
                  ))}
                </div>
              </div>

              {visibleStages.map((stage) => (
                <div key={stage}>
                  <SectionLabel text={stage} />
                  <div className="flex flex-col gap-2">
                    {parties.map((party) => {
                      const record = party.destinationCheckIns[stage];
                      const checkedIn = !!record && party.passengerCount > 0 && record.returned >= party.passengerCount;
                      return (
                        <div
                          key={party.nodeId ?? party.partyNumber}
                          className="flex items-center justify-between rounded-xl border px-3.5 py-2.5"
                          style={{ borderColor: checkedIn ? GOOD : HAIRLINE, background: checkedIn ? `${GOOD}08` : SURFACE }}
                        >
                          <span className="truncate text-sm font-bold" style={{ color: INK }}>
                            {partyNumberLabel(party)} · {party.partyName} · {party.passengerCount} {party.passengerCount === 1 ? 'passenger' : 'passengers'}
                          </span>
                          <span className="shrink-0 text-xs font-semibold" style={{ color: checkedIn ? GOOD : MISSING }}>
                            {checkedIn ? `✓ ${formatHawaiiTime(record!.checkedInAt)}` : 'Not checked in'}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </>
          )}
        </div>
      </div>
      {showCaptainsTabs && parties && <CaptainsTabsScreen checkIn={checkIn} parties={parties} onFinishTrip={async () => { setShowCaptainsTabs(false); onClose(); }} onBack={() => setShowCaptainsTabs(false)} />}
    </div>
  );
}

/* ── Monthly Book View — one boat, one month, every manifest in it, listed by trip date and trip name ── */

function MonthlyManifestView({ boat, year, month, checkIns, onClose, onTrash }: {
  boat: LibraryBoat; year: number; month: number; checkIns: ManifestCheckIn[]; onClose: () => void; onTrash: (checkIn: ManifestCheckIn) => void;
}) {
  const [viewerCheckIn, setViewerCheckIn] = useState<ManifestCheckIn | null>(null);

  const monthCheckIns = useMemo(() => {
    return checkIns
      .filter((c) => {
        const key = monthKeyFromTripDate(c.tripDate);
        return key !== null && key.year === year && key.month === month;
      })
      .sort((a, b) => a.tripDate.localeCompare(b.tripDate));
  }, [checkIns, year, month]);

  return (
    <>
      <div className="fixed inset-0 z-[10500] flex flex-col" style={{ background: 'rgba(8,4,2,0.95)' }}>
        <div
          className="flex shrink-0 items-center justify-between px-5 py-4"
          style={{ borderBottom: '1px solid rgba(180,150,100,0.12)', background: 'linear-gradient(180deg, rgba(20,10,5,0.98) 0%, rgba(15,8,3,0.94) 100%)' }}
        >
          <button onClick={onClose} className="flex items-center gap-1.5 rounded-lg px-3 py-2 text-xs font-semibold text-amber-400/50 transition-all hover:text-amber-300 active:bg-amber-900/20">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round"><polyline points="15 18 9 12 15 6" /></svg>
            Back to Library
          </button>
          <div className="text-center">
            <span className="text-sm font-bold uppercase tracking-[0.2em]" style={{ color: '#D4C5A0', fontFamily: 'Georgia, serif' }}>
              {boat.name} — {MONTH_NAMES[month]} {year}
            </span>
            <p className="mt-0.5 text-[10px] text-[#8B7355]">
              {monthCheckIns.length} manifest{monthCheckIns.length !== 1 ? 's' : ''}
            </p>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto px-4 py-6" style={{ scrollbarWidth: 'thin', scrollbarColor: '#3d2b18 transparent' }}>
          {monthCheckIns.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center text-center">
              <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke="#8B7355" strokeWidth="1" strokeLinecap="round" className="mb-4 opacity-30">
                <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" /><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
              </svg>
              <p className="text-sm text-[#8B7355]">No manifests found for {MONTH_NAMES[month]} {year}</p>
            </div>
          ) : (
            <div className="mx-auto flex max-w-2xl flex-col gap-3">
              {monthCheckIns.map((checkIn) => (
                <ManifestRow
                  key={checkIn.checkInKey}
                  checkIn={checkIn}
                  onOpen={() => setViewerCheckIn(checkIn)}
                  onTrash={() => onTrash(checkIn)}
                />
              ))}
            </div>
          )}
        </div>
      </div>

      {viewerCheckIn && (
        <ManifestRecordViewer
          checkIn={viewerCheckIn}
          boat={boat}
          onClose={() => setViewerCheckIn(null)}
          onTrash={(checkIn) => { setViewerCheckIn(null); onTrash(checkIn); }}
        />
      )}
    </>
  );
}

/* ── Month cards for one boat — same shape as the Boat Log Library's bookshelf ── */

function ManifestShelf({ boat, checkIns, onBookTap }: { boat: LibraryBoat; checkIns: ManifestCheckIn[]; onBookTap: (year: number, month: number) => void }) {
  const boatCheckIns = useMemo(() => checkIns.filter((c) => c.boatId === boat.boatId), [checkIns, boat.boatId]);

  /* One card per month that actually holds a saved manifest — most recent month first */
  const months = useMemo(() => {
    const map = new Map<string, { year: number; month: number; count: number; latest: string }>();
    for (const c of boatCheckIns) {
      const key = monthKeyFromTripDate(c.tripDate);
      if (!key) continue;
      const mapKey = `${key.year}-${key.month}`;
      const entry = map.get(mapKey);
      if (entry) {
        entry.count += 1;
        if (c.tripDate > entry.latest) entry.latest = c.tripDate;
      } else {
        map.set(mapKey, { year: key.year, month: key.month, count: 1, latest: c.tripDate });
      }
    }
    return Array.from(map.values()).sort((a, b) => (b.year - a.year) || (b.month - a.month));
  }, [boatCheckIns]);

  const hasMonths = months.length > 0;

  return (
    <div>
      <SectionLabel text="Manifests by month" />
      {hasMonths ? (
        <div className="flex flex-col gap-2.5">
          {months.map((m) => (
            <LibraryCard
              key={`${m.year}-${m.month}`}
              onOpen={() => onBookTap(m.year, m.month)}
              logo={boat.logo}
              ariaLabel={`Open ${MONTH_NAMES[m.month]} ${m.year} manifests for ${boat.label}`}
              tile={<CardTile color={GOLD}><span className="text-[13px] font-bold">{MONTHS[m.month]}</span></CardTile>}
              title={`${MONTH_NAMES[m.month]} ${m.year}`}
              line1={`${m.count} manifest${m.count !== 1 ? 's' : ''}`}
              line2={`Latest ${formatLogDate(m.latest)}`}
            />
          ))}
        </div>
      ) : (
        <div className="rounded-2xl px-4 py-7 text-center" style={{ background: SURFACE, border: `1px dashed ${HAIRLINE}` }}>
          <p className="text-[15px] font-bold" style={{ color: INK }}>No saved manifests yet for {boat.label}</p>
          <p className="mt-1.5 text-[13px]" style={{ color: INK_SOFT }}>Upload a manifest during check-in and its month appears here.</p>
        </div>
      )}
    </div>
  );
}

/* ── Main Component ── */

export function ManifestLibrary({ onBack }: { onBack: () => void }) {
  const [selectedBoatId, setSelectedBoatId] = useState<BoatId>('calypso');
  const [monthlyView, setMonthlyView] = useState<{ boat: LibraryBoat; year: number; month: number } | null>(null);
  const [checkIns, setCheckIns] = useState<ManifestCheckIn[]>([]);
  const [combinedSessions, setCombinedSessions] = useState<CombinedManifestSession[]>([]);
  const [trashedCheckIns, setTrashedCheckIns] = useState<ManifestCheckIn[]>([]);
  const [trashedSessions, setTrashedSessions] = useState<CombinedManifestSession[]>([]);
  const [combineOpen, setCombineOpen] = useState(false);
  const [activeCombinedSession, setActiveCombinedSession] = useState<CombinedManifestSession | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ kind: 'manifest'; value: ManifestCheckIn } | { kind: 'combined'; value: CombinedManifestSession } | null>(null);
  const [trashOpen, setTrashOpen] = useState(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [passengerMatch, setPassengerMatch] = useState<PassengerSearchMatch | null>(null);
  const [passengerSearchRevision, setPassengerSearchRevision] = useState(0);
  const returnToPassengerSearch = () => {
    setPassengerMatch(null);
    document.getElementById('manifest-passenger-search')?.focus();
  };

  const refresh = useCallback(() => {
    setPassengerSearchRevision((value) => value + 1);
    setLoading(true);
    setLoadError(false);
    Promise.all([listAllManifestCheckIns(), listCombinedManifestSessions(), listTrashedManifestCheckIns(), listTrashedCombinedManifestSessions()])
      .then(([manifests, sessions, trashedManifests, trashedCombined]) => {
        setCheckIns(manifests);
        setCombinedSessions(sessions);
        setTrashedCheckIns(trashedManifests);
        setTrashedSessions(trashedCombined);
        setLoading(false);
      })
      .catch(() => { setLoadError(true); setLoading(false); });
  }, []);

  useEffect(() => { refresh(); }, [refresh]);

  const selectedBoat = BOATS.find((b) => b.boatId === selectedBoatId) || BOATS[0];

  return (
    <FrogoLibraryTheme>
      <div className="fixed inset-0 z-[9900] flex flex-col overflow-hidden" style={{ background: PAPER }}>
      {/* Header — back, centered title, refresh */}
      <div className="relative shrink-0" style={{ background: SURFACE, borderBottom: `1px solid ${HAIRLINE}` }}>
        <div className="flex items-center gap-2 px-2 pt-2 pb-1.5">
          <button
            onClick={onBack}
            aria-label="Back to dashboard"
            className="flex min-h-11 min-w-11 items-center gap-1 rounded-xl px-2 text-[14px] font-bold active:scale-95"
            style={{ color: INK_SOFT }}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
              <polyline points="15 18 9 12 15 6" />
            </svg>
            Back
          </button>

          <h1 className="min-w-0 flex-1 truncate text-center text-[17px] font-bold" style={{ color: INK }}>
            Manifest Library
          </h1>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              onClick={() => setTrashOpen(true)}
              aria-label="Open Manifest Trash"
              className="flex min-h-11 min-w-11 items-center justify-center rounded-full text-xs font-black active:scale-95"
              style={{ background: `${RUST}12`, border: `1px solid ${RUST}44`, color: RUST }}
            >
              Trash
            </button>
            <button
              onClick={() => setCombineOpen(true)}
              aria-label="Combine two or three manifests"
              className="min-h-11 rounded-full px-3 text-[12px] font-bold active:scale-95"
              style={{ background: `${GOLD}16`, border: `1px solid ${GOLD}55`, color: '#6B4C15' }}
            >
              Combine
            </button>
            <button
              onClick={refresh}
              disabled={loading}
              aria-label={loading ? 'Loading manifests' : 'Refresh manifests'}
              className="flex min-h-11 shrink-0 items-center gap-1.5 rounded-full px-3 text-[12px] font-bold active:scale-95 disabled:opacity-80"
              style={{ background: `${GREEN}12`, border: `1px solid ${GREEN}3D`, color: GREEN }}
            >
              {loading ? (
                <span className="h-3 w-3 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(27,77,62,0.25)', borderTopColor: GREEN }} />
              ) : (
                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
                  <polyline points="23 4 23 10 17 10" /><path d="M20.49 15a9 9 0 1 1-2.12-9.36L23 10" />
                </svg>
              )}
              {loading ? 'Loading' : 'Refresh'}
            </button>
          </div>
        </div>

        {/* Small distressed wood accent — same as the Boat Log Library */}
        <div
          className="h-[3px] w-full"
          style={{
            background: 'linear-gradient(90deg, #7A5433, #A9793F 45%, #7A5433)',
            backgroundImage: 'repeating-linear-gradient(90deg, rgba(255,255,255,0.10) 0 6px, rgba(0,0,0,0.10) 6px 11px), linear-gradient(90deg, #7A5433, #A9793F 45%, #7A5433)',
          }}
        />
      </div>

      {loadError && (
        <div className="shrink-0 px-4 py-2.5" style={{ background: `${RUST}10`, borderBottom: `1px solid ${HAIRLINE}` }}>
          <p className="text-[12px] font-semibold" style={{ color: RUST }}>Manifests could not be loaded. Tap Refresh to try again.</p>
        </div>
      )}

      <div className="max-h-[55vh] shrink-0 overflow-y-auto overscroll-contain">
        <ManifestPassengerSearch refreshToken={passengerSearchRevision} onSelect={setPassengerMatch} />
      </div>

      {/* Boat selector */}
      <div className="shrink-0 px-3 pt-3">
        <div className="grid grid-cols-3 gap-2.5">
          {BOATS.map((b) => {
            const isActive = b.boatId === selectedBoatId;
            return (
              <button
                key={b.boatId}
                onClick={() => setSelectedBoatId(b.boatId)}
                aria-pressed={isActive}
                aria-label={`Show ${b.label} manifests`}
                className="flex h-[88px] items-center justify-center overflow-hidden rounded-2xl p-1.5 active:scale-[0.98]"
                style={{
                  background: SURFACE,
                  border: isActive ? `2px solid ${GOLD}` : `1px solid ${HAIRLINE}`,
                  boxShadow: isActive ? `0 0 0 3px ${GOLD}1F` : '0 1px 2px rgba(34,32,29,0.06)',
                }}
              >
                <img src={b.logo} alt="" className="h-full w-full object-contain" />
              </button>
            );
          })}
        </div>
      </div>

      {/* Scrollable content */}
      <div className="flex-1 overflow-y-auto px-3 pt-5 pb-16" style={{ scrollbarWidth: 'thin', scrollbarColor: 'rgba(95,89,79,0.3) transparent' }}>
        {loading && checkIns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-16">
            <div className="h-8 w-8 animate-spin rounded-full border-2" style={{ borderColor: 'rgba(95,89,79,0.2)', borderTopColor: INK_SOFT }} />
            <span className="text-xs" style={{ color: INK_SOFT }}>Loading manifests…</span>
          </div>
        ) : (
          <ManifestShelf
            key={selectedBoat.boatId}
            boat={selectedBoat}
            checkIns={checkIns}
            onBookTap={(year, month) => setMonthlyView({ boat: selectedBoat, year, month })}
          />
        )}

        {combinedSessions.length > 0 && (
          <section className="mt-7">
            <SectionLabel text="Combined check-ins" />
            <div className="space-y-2">
              {combinedSessions.map((session) => (
                <article key={session.combinedKey} className="rounded-2xl border p-2" style={{ background: `${GOLD}10`, borderColor: `${GOLD}55` }}>
                  <button
                    type="button"
                    onClick={() => setActiveCombinedSession(session)}
                    className="flex min-h-[64px] w-full items-center justify-between px-2 text-left"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-black" style={{ color: INK }}>Combined · {formatDateDisplay(session.tripDate)}</span>
                      <span className="mt-1 block truncate text-xs font-semibold" style={{ color: INK_SOFT }}>{TRIP_LABELS[session.tripKey]} · {session.sourceCheckInKeys.length} boats · {session.createdBy || 'Crew member not recorded'}</span>
                    </span>
                    <span className="rounded-full px-3 py-1 text-xs font-black text-white" style={{ background: GOLD }}>Open</span>
                  </button>
                  <button type="button" onClick={() => setDeleteTarget({ kind: 'combined', value: session })} className="min-h-10 w-full rounded-xl border text-xs font-black" style={{ borderColor: `${RUST}44`, color: RUST, background: SURFACE }}>Delete combined manifest</button>
                </article>
              ))}
            </div>
          </section>
        )}

        <p className="mb-2 mt-8 text-center text-[12px] font-semibold" style={{ color: INK_FAINT }}>
          Manifest Library
        </p>
      </div>

      {passengerMatch && (
        <ErrorBoundary
          key={passengerMatch.key}
          onError={(error, info) => reportGenesisError('error.boundary', error, info.componentStack)}
          fallbackRender={({ resetErrorBoundary }) => (
            <div className="fixed inset-0 z-[10500] overflow-y-auto p-6" style={{ background: PAPER, color: '#111111', colorScheme: 'light' }} role="alert">
              <h2 className="text-xl font-black">Passenger Summary could not open</h2>
              <p className="mt-3 text-sm">The rest of the Manifest Library is still available. Retry or return to passenger search.</p>
              <div className="mt-5 flex flex-wrap gap-3">
                <button type="button" onClick={resetErrorBoundary} className="min-h-14 rounded-xl border border-black px-5 font-black" style={{ background: SURFACE, color: '#111111' }}>Retry summary</button>
                <button type="button" onClick={returnToPassengerSearch} className="min-h-14 rounded-xl border border-black px-5 font-black" style={{ background: SURFACE, color: '#111111' }}>BACK</button>
                <button type="button" onClick={onBack} className="min-h-14 rounded-xl border border-black px-5 font-black" style={{ background: SURFACE, color: '#111111' }}>CLOSE</button>
              </div>
            </div>
          )}
        >
          <Suspense fallback={<div className="fixed inset-0 z-[10500] flex flex-col gap-4 p-5" style={{ background: PAPER, color: '#111111', colorScheme: 'light' }}><div className="flex gap-3"><button type="button" onClick={returnToPassengerSearch} className="min-h-14 rounded-xl border border-black px-5 font-black" style={{ background: SURFACE, color: '#111111' }}>BACK</button><button type="button" onClick={onBack} className="min-h-14 rounded-xl border border-black px-5 font-black" style={{ background: SURFACE, color: '#111111' }}>CLOSE</button></div><p role="status">Opening Passenger Summary...</p><div className="h-64 animate-pulse rounded-xl" style={{ background: '#EEEAE2' }} /></div>}>
            <ManifestPassengerSummaryPage match={passengerMatch} onBack={returnToPassengerSearch} onClose={onBack} />
          </Suspense>
        </ErrorBoundary>
      )}

      {/* Monthly Book View */}
      {monthlyView && (
        <MonthlyManifestView
          boat={monthlyView.boat}
          year={monthlyView.year}
          month={monthlyView.month}
          checkIns={checkIns.filter((c) => c.boatId === monthlyView.boat.boatId)}
          onClose={() => setMonthlyView(null)}
          onTrash={(checkIn) => setDeleteTarget({ kind: 'manifest', value: checkIn })}
        />
      )}

      {combineOpen && (
        <CombineManifestDialog
          checkIns={checkIns}
          onClose={() => setCombineOpen(false)}
          onCreated={(session) => {
            setCombinedSessions((current) => [session, ...current]);
            setCombineOpen(false);
            setActiveCombinedSession(session);
          }}
        />
      )}

      {activeCombinedSession && (
        <CombinedManifestCheckIn
          session={activeCombinedSession}
          onClose={() => {
            setActiveCombinedSession(null);
            refresh();
          }}
        />
      )}

      {deleteTarget && (
        <ManifestDeleteDialog
          target={deleteTarget}
          onClose={() => setDeleteTarget(null)}
          onConfirm={async (managerName) => {
            if (deleteTarget.kind === 'manifest') await trashManifestCheckIn(deleteTarget.value, managerName);
            else await trashCombinedManifestSession(deleteTarget.value, managerName);
            setMonthlyView(null);
            setActiveCombinedSession(null);
            await refresh();
          }}
        />
      )}

      {trashOpen && (
        <ManifestTrashDialog
          manifests={trashedCheckIns}
          combinedSessions={trashedSessions}
          onClose={() => setTrashOpen(false)}
          onRestoreManifest={async (checkIn) => {
            await restoreManifestCheckIn(checkIn);
            await refresh();
          }}
          onRestoreCombined={async (session) => {
            await restoreCombinedManifestSession(session);
            await refresh();
          }}
        />
      )}
      </div>
    </FrogoLibraryTheme>
  );
}
