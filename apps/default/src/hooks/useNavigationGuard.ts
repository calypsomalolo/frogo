import { useEffect, useRef } from 'react';
import { setNavigationGuard as registerGuard, setNavigationBlocked as markBlocked } from '@/lib/navigationHub';

/**
 * The one call a screen makes to join the global navigation standard.
 *
 * `useNavigationGuard('screen-key', { save })` while it holds unsaved work, and
 * `useNavigationGuard('screen-key', { blocked: true })` while one of its own
 * dialogs is open. Back, Close, Exit, the browser Back button and the phone's
 * Back gesture all then ask the screen first, so a screen built later inherits
 * the protection without wiring anything itself.
 */
export function useNavigationGuard(
  key: string,
  options: {
    /** Persist the unsaved work. Resolve true only when it really saved. */
    save?: () => Promise<boolean> | boolean;
    /** True while a dialog of this screen's own is on screen. */
    blocked?: boolean;
  } = {},
) {
  const { save, blocked = false } = options;
  /* A ref keeps the last save function without re-registering on every render
     (a screen usually passes an inline arrow). */
  const saveRef = useRef(save);
  saveRef.current = save;
  const hasSave = Boolean(save);

  useEffect(() => {
    if (!key) return;
    if (!hasSave) {
      registerGuard(key, null);
      return () => registerGuard(key, null);
    }
    registerGuard(key, { save: () => saveRef.current?.() ?? false });
    return () => registerGuard(key, null);
  }, [key, hasSave]);

  /* Depends on the boolean, not the options object an inline caller builds on
     every render: a fresh object each render would re-run this on every paint. */
  useEffect(() => {
    if (!key) return;
    markBlocked(key, blocked);
    return () => markBlocked(key, false);
  }, [key, blocked]);
}
