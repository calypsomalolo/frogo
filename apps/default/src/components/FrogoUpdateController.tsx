import { useCallback, useEffect, useRef, useState } from 'react';
import {
  clearExpectedFrogoRelease,
  clearUpdatedNotice,
  deferUntil,
  getCurrentFrogoRelease,
  getExpectedFrogoRelease,
  getPendingUpdatedRelease,
  getPublishedFrogoRelease,
  hasUnsavedFrogoWork,
  isUpdateSafe,
  preserveFrogoWorkForUpdate,
  reloadIntoRelease,
  saveFrogoWorkForUpdate,
  setCurrentFrogoRelease,
  useFrogoUpdateRuntime,
  type FrogoRelease,
} from '@/lib/frogo-updates';

type UpdateState = 'idle' | 'ready' | 'saving';

export function FrogoUpdateController() {
  useFrogoUpdateRuntime();
  const [state, setState] = useState<UpdateState>('idle');
  const [showUpdated, setShowUpdated] = useState(false);
  const releaseRef = useRef<FrogoRelease | null>(null);
  const checkingRef = useRef(false);
  const initializedRef = useRef(false);
  const deferredUntilRef = useRef(0);

  const install = useCallback(async () => {
    const release = releaseRef.current;
    if (!release || !isUpdateSafe()) return;
    if (hasUnsavedFrogoWork()) {
      preserveFrogoWorkForUpdate();
      setState('ready');
      return;
    }
    reloadIntoRelease(release);
  }, []);

  const checkForUpdate = useCallback(async () => {
    if (!initializedRef.current || checkingRef.current || document.visibilityState === 'hidden') return;
    checkingRef.current = true;
    try {
      const published = await getPublishedFrogoRelease();
      const running = getCurrentFrogoRelease();
      if (!running) {
        sessionStorage.setItem('frogo:update-release', JSON.stringify(published));
        return;
      }
      if (published.fingerprint === running.fingerprint) return;
      releaseRef.current = published;
      const isDeferred = Date.now() < deferredUntilRef.current;
      if (!isDeferred || !hasUnsavedFrogoWork()) await install();
      else setState('ready');
    } catch {
      // A release check must never interrupt a working session.
    } finally {
      checkingRef.current = false;
    }
  }, [install]);

  useEffect(() => {
    let active = true;
    void getPublishedFrogoRelease().then((published) => {
      if (!active) return;
      const expected = getExpectedFrogoRelease();
      const notice = getPendingUpdatedRelease();
      const running = getCurrentFrogoRelease();
      const isConfirmedUpdate = expected === published.fingerprint && notice === published.fingerprint;
      const isNewSession = !running;
      const isSameRelease = running?.fingerprint === published.fingerprint;
      if (isConfirmedUpdate || isNewSession || isSameRelease) setCurrentFrogoRelease(published);
      initializedRef.current = true;
      if (isConfirmedUpdate) {
        clearExpectedFrogoRelease();
        clearUpdatedNotice();
        setShowUpdated(true);
        window.setTimeout(() => setShowUpdated(false), 3500);
      }
      window.setTimeout(() => void checkForUpdate(), 0);
    }).catch(() => {});
    return () => { active = false; };
  }, [checkForUpdate]);

  useEffect(() => {
    void checkForUpdate();
    const interval = window.setInterval(() => void checkForUpdate(), 60_000);
    const onFocus = () => void checkForUpdate();
    const onVisible = () => { if (document.visibilityState === 'visible') void checkForUpdate(); };
    window.addEventListener('focus', onFocus);
    window.addEventListener('pageshow', onFocus);
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('pageshow', onFocus);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [checkForUpdate]);

  useEffect(() => {
    if (state !== 'ready') return;
    const interval = window.setInterval(() => {
      if (Date.now() >= deferredUntilRef.current) void install();
    }, 10_000);
    return () => window.clearInterval(interval);
  }, [install, state]);

  const saveAndUpdate = async () => {
    if (!isUpdateSafe()) return;
    preserveFrogoWorkForUpdate();
    setState('saving');
    const saved = await saveFrogoWorkForUpdate();
    if (saved) await install();
    else setState('ready');
  };

  const hasUpdate = state === 'ready' || state === 'saving';
  return <>
    {hasUpdate && <aside className="fixed inset-x-3 top-3 z-[10050] mx-auto flex max-w-2xl items-center gap-3 rounded-2xl border border-amber-300 bg-amber-50 px-4 py-3 text-amber-950 shadow-xl" role="status" aria-live="polite">
      <div className="min-w-0 flex-1"><p className="text-sm font-extrabold">A Frogo update is ready. Save your work to update.</p><p className="mt-0.5 text-xs font-medium text-amber-800">Your unfinished form data is protected before Frogo reloads.</p></div>
      <button type="button" disabled={state === 'saving'} onClick={() => void saveAndUpdate()} className="min-h-11 shrink-0 rounded-xl bg-amber-700 px-3 text-xs font-extrabold text-white disabled:opacity-60">{state === 'saving' ? 'Saving…' : 'Save and Update'}</button>
      <button type="button" disabled={state === 'saving'} onClick={() => { deferredUntilRef.current = deferUntil(); }} className="min-h-11 shrink-0 rounded-xl px-2 text-xs font-bold text-amber-900">Later</button>
    </aside>}
    {showUpdated && <div className="fixed inset-x-3 top-3 z-[10051] mx-auto max-w-sm rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center text-sm font-extrabold text-emerald-900 shadow-xl" role="status" aria-live="polite">Frogo has been updated.</div>}
  </>;
}
