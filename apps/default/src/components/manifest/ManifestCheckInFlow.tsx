import { useState } from 'react';
import { ManifestTripPicker, type TripContext } from './ManifestTripPicker';
import { ManifestUploadReview } from './ManifestUploadReview';
import { CombinedManifestUploadReview, type CombinedInitialManifest } from './CombinedManifestUploadReview';
import { CombinedManifestCheckIn } from './CombinedManifestCheckIn';
import { ManifestDestinationCheckIn } from './ManifestDestinationCheckIn';
import { CharterManifestSetup } from './CharterManifestSetup';
import { CharterManifestCheckIn } from './CharterManifestCheckIn';
import { loadManifestCheckIn, type CombinedManifestSession, type ManifestCheckIn } from '@/lib/manifestCheckins';
import { ManifestFinishPanel } from './ManifestFinishPanel';

const INK = '#111111';
const INK_SOFT = '#4B5563';
const SURFACE = '#FFFFFF';
const BORDER = '#E5E5E5';
const BG = '#FFFFFF';
const STARTED_BY_KEY = 'frogo:manifest:startedBy';

type Step =
  | { name: 'pick' }
  | { name: 'upload'; tripContext: TripContext }
  | { name: 'charterSetup'; tripContext: TripContext }
  | { name: 'checkin'; checkInKey: string; title: string }
  | { name: 'charterCheckin'; checkInKey: string; title: string }
  | { name: 'combined'; session: CombinedManifestSession }
  | { name: 'done'; checkInKey: string; title: string };

function readStartedBy(): string {
  try {
    return window.localStorage.getItem(STARTED_BY_KEY) ?? '';
  } catch {
    return '';
  }
}

export function ManifestCheckInFlow({ onBack }: { onBack: () => void }) {
  const [step, setStep] = useState<Step>({ name: 'pick' });
  const [startedBy, setStartedBy] = useState(readStartedBy());
  const [combinedUpload, setCombinedUpload] = useState(false);
  const [initialCombinedManifest, setInitialCombinedManifest] = useState<CombinedInitialManifest | undefined>();

  const saveStartedBy = (name: string) => {
    setStartedBy(name);
    try {
      window.localStorage.setItem(STARTED_BY_KEY, name);
    } catch {
      /* a name that doesn't persist just has to be typed again next time */
    }
  };

  const titleFor = (checkIn: ManifestCheckIn) => `${checkIn.boatId} · ${checkIn.tripDate}`;
  const openExisting = async (checkInKey: string) => {
    const existing = await loadManifestCheckIn(checkInKey);
    if (!existing) return;
    const title = titleFor(existing.checkIn);
    if (existing.checkIn.status === 'completed') setStep({ name: 'done', checkInKey, title });
    else if (existing.checkIn.tripKey === 'charter') setStep({ name: 'charterCheckin', checkInKey, title });
    else setStep({ name: 'checkin', checkInKey, title });
  };

  let title = 'Manifest Check-In';
  let showBack = true;
  let onHeaderBack = onBack;
  if (step.name === 'upload') {
    title = 'Upload Manifest';
    onHeaderBack = () => setStep({ name: 'pick' });
  } else if (step.name === 'charterSetup') {
    title = 'Private Charter';
    onHeaderBack = () => setStep({ name: 'pick' });
  } else if (step.name === 'checkin' || step.name === 'charterCheckin' || step.name === 'done') {
    title = step.title;
    onHeaderBack = () => setStep({ name: 'pick' });
  }

  return (
    <div className="fixed inset-0 z-[9900] flex flex-col overflow-hidden" style={{ background: BG }}>
      <div className="relative shrink-0" style={{ background: SURFACE, borderBottom: `1px solid ${BORDER}` }}>
        <div className="flex items-center gap-2 px-2 pt-2 pb-1.5">
          {showBack && (
            <button
              onClick={onHeaderBack}
              aria-label={onHeaderBack === onBack ? 'Back to the Frog OS home screen' : 'Back'}
              className="flex min-h-12 min-w-12 shrink-0 items-center gap-1 rounded-xl border border-[#E5E5E5] bg-white px-2.5 text-[14px] font-bold transition-colors active:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-500"
              style={{ color: INK_SOFT }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <polyline points="15 18 9 12 15 6" />
              </svg>
              Back
            </button>
          )}
          <h1 className="min-w-0 flex-1 truncate text-center text-[17px] font-bold" style={{ color: INK }}>
            Manifest Check-In
          </h1>
          <span className="min-h-12 min-w-12 shrink-0" aria-hidden="true" />
        </div>
        {step.name === 'pick' && (
          <div className="px-4 pb-3">
            <label className="block">
              <span className="mb-1 block text-xs font-bold" style={{ color: INK_SOFT }}>
                Your name
              </span>
              <input
                type="text"
                value={startedBy}
                onChange={(e) => saveStartedBy(e.target.value)}
                placeholder="Crew member checking passengers in"
                className="min-h-10 w-full rounded-xl border bg-white px-3 text-sm"
                style={{ borderColor: BORDER, color: INK }}
              />
            </label>
          </div>
        )}
      </div>

      {step.name === 'pick' && (
        <ManifestTripPicker
          onSelectTrip={(tripContext) => {
            setCombinedUpload(false);
            setInitialCombinedManifest(undefined);
            if (tripContext.tripOption.tripKey === 'charter') {
              setStep({ name: 'charterSetup', tripContext });
            } else {
              setStep({ name: 'upload', tripContext });
            }
          }}
          onResume={(checkIn) => {
            if (checkIn.status === 'completed') {
              setStep({ name: 'done', checkInKey: checkIn.checkInKey, title: titleFor(checkIn) });
              return;
            }
            if (checkIn.tripKey === 'charter') {
              setStep({ name: 'charterCheckin', checkInKey: checkIn.checkInKey, title: titleFor(checkIn) });
              return;
            }
            setStep({ name: 'checkin', checkInKey: checkIn.checkInKey, title: titleFor(checkIn) });
          }}
          onResumeCombined={(session) => setStep({ name: 'combined', session })}
        />
      )}

      {step.name === 'upload' && (
        <>
          <div className="shrink-0 border-b px-4 py-2" style={{ borderColor: BORDER, background: '#FAFAFA' }}>
            <button
              type="button"
              onClick={() => setCombinedUpload((value) => !value)}
              aria-pressed={combinedUpload}
              className="frogo-combined-button min-h-11 w-full rounded-xl px-3 text-xs font-black"
            >
              {combinedUpload ? 'Using combined manifest intake' : 'Create Combined Manifest from 2 or more PDFs'}
            </button>
          </div>
          {combinedUpload ? (
            <CombinedManifestUploadReview tripContext={step.tripContext} startedBy={startedBy} initialManifest={initialCombinedManifest} onCreated={(checkInKey) => setStep({ name: 'checkin', checkInKey, title })} onOpenExisting={(checkInKey) => void openExisting(checkInKey)} onCancel={() => setStep({ name: 'pick' })} />
          ) : (
            <ManifestUploadReview tripContext={step.tripContext} startedBy={startedBy} onCreated={(checkInKey) => setStep({ name: 'checkin', checkInKey, title })} onOpenExisting={(checkInKey) => void openExisting(checkInKey)} onCancel={() => setStep({ name: 'pick' })} onAddAnother={(initialManifest) => { setInitialCombinedManifest(initialManifest); setCombinedUpload(true); }} />
          )}
        </>
      )}

      {step.name === 'charterSetup' && (
        <CharterManifestSetup
          tripContext={step.tripContext}
          startedBy={startedBy}
          onCreated={(checkInKey) => setStep({ name: 'charterCheckin', checkInKey, title })}
          onOpenExisting={(checkInKey) => void openExisting(checkInKey)}
          onCancel={() => setStep({ name: 'pick' })}
        />
      )}

      {step.name === 'checkin' && (
        <ManifestDestinationCheckIn
          checkInKey={step.checkInKey}
          onDone={() => setStep({ name: 'done', checkInKey: step.checkInKey, title: step.title })}
          onBack={() => setStep({ name: 'pick' })}
        />
      )}

      {step.name === 'charterCheckin' && (
        <CharterManifestCheckIn
          checkInKey={step.checkInKey}
          onDone={() => setStep({ name: 'done', checkInKey: step.checkInKey, title: step.title })}
          onBack={() => setStep({ name: 'pick' })}
        />
      )}

      {step.name === 'combined' && (
        <CombinedManifestCheckIn session={step.session} onClose={() => setStep({ name: 'pick' })} />
      )}

      {step.name === 'done' && (
        <ManifestFinishPanel
          checkInKey={step.checkInKey}
          finalizedBy={startedBy}
          onBack={() => setStep({ name: 'pick' })}
          onFinished={onBack}
        />
      )}
    </div>
  );
}
