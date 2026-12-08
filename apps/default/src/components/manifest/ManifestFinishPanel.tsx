import { useEffect, useState } from 'react';
import { loadManifestCheckIn, type LoadedManifestCheckIn } from '@/lib/manifestCheckins';
import { CaptainsTabsScreen } from './CaptainsTabsScreen';

export function ManifestFinishPanel({ checkInKey, finalizedBy, onBack, onFinished }: { checkInKey: string; finalizedBy: string; onBack: () => void; onFinished: () => void }) {
  const [loaded, setLoaded] = useState<LoadedManifestCheckIn | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    let cancelled = false;
    setLoading(true); setError('');
    loadManifestCheckIn(checkInKey).then((result) => { if (!result) throw new Error('This Manifest could not be loaded. Retry before finishing.'); if (!cancelled) setLoaded(result); }).catch((reason) => { if (!cancelled) setError(reason instanceof Error ? reason.message : 'The session could not load.'); }).finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [checkInKey, retry]);
  if (loading) return <div className="flex min-h-0 flex-1 items-center justify-center p-6"><div className="h-32 w-full max-w-md animate-pulse rounded-2xl bg-stone-100" aria-label="Loading guest tabs" /></div>;
  if (error && !loaded) return <div role="alert" className="m-6 rounded-xl border-2 border-red-700 bg-white p-5 font-bold text-red-700"><p>{error}</p><button type="button" onClick={() => setRetry((value) => value + 1)} className="mt-4 min-h-11 rounded-lg border-2 border-black px-4 text-black">Retry loading</button></div>;
  if (!loaded) return null;
  return <CaptainsTabsScreen checkIn={{ ...loaded.checkIn, startedBy: finalizedBy.trim() || loaded.checkIn.startedBy }} parties={loaded.parties} onFinishTrip={async () => onFinished()} onBack={onBack} />;
}
