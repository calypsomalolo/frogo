/**
 * The navigation hub: the ONE place a Frog OS screen asks for a way out.
 *
 * A screen never decides for itself where "back" goes, whether it should ask
 * about unsaved work, or what the parent of a deep screen is. It calls one of
 * the three intents below and the hub works it out from the recorded trail,
 * then falls back to the registered parent chain.
 *
 *   1. the screen the crew actually came FROM (recorded in navigationHistory)
 *   2. the logical PARENT registered for the screen (deep link, reload, cold start)
 *   3. the module dashboard, then the Frog OS dashboard
 *
 * Screens that may hold unsaved work register a guard once; every Back, Exit,
 * browser Back and hardware Back then asks the same question, so no workflow can
 * be left by one path that discards work the other path protects.
 */

import { confirmUnsavedChanges, type GuardChoice, type GuardSaveHandler } from '@/components/UnsavedChangesGuard';
import { getReturnTrail } from '@/lib/navigationHistory';

export type NavIntent = 'back' | 'close' | 'exit';

export type NavigationHub = {
  /** Show a screen by key. Returns false when the key is unknown. */
  go: (key: string) => boolean;
  /** The current screen key. */
  current: () => string;
  /** Leave a screen without asking anything (used after a guard resolved). */
  leave: (key: string) => void;
  /** Close a screen/overlay in place, staying on the view underneath it. */
  dismiss: (key: string) => void;
  /** Show the process dashboard. */
  dashboard: () => void;
  /** True when the app is showing the dashboard (nothing to go back from). */
  atDashboard: () => boolean;
  /** Back, Exit and Close with the unsaved-work question already asked. */
  request: (intent: NavIntent, key: string, moduleTarget?: string) => Promise<boolean>;
};

const ROOT_KEYS = new Set(['dashboard', 'home', 'manager', '']);

let hub: NavigationHub | null = null;

/** Registered once by the app shell. */
export function registerNavigationHub(next: NavigationHub | null) {
  hub = next;
}

export function getNavigationHub() {
  return hub;
}

/* ── Unsaved-work guards ─────────────────────────────────────────────── */

type GuardEntry = { save?: GuardSaveHandler };
const guards = new Map<string, GuardEntry>();

/**
 * Register (or clear) the saved-work guard for a screen. Call it with a
 * `save` function while the screen is open with anything unsaved, and with
 * `null` when there is nothing to lose. The hub then offers
 * Save & Exit / Discard Changes / Continue Editing on every way out.
 */
export function setNavigationGuard(key: string, guard: GuardEntry | null) {
  if (!guard) guards.delete(key);
  else guards.set(key, guard);
}

export function hasNavigationGuard(key: string) {
  return guards.has(key);
}

/**
 * A screen with an open question of its own (a confirmation, a form mid-typing)
 * claims the next Back/Close so the shell does not navigate out from under the
 * dialog. The screen calls this while the question is on screen and passes
 * `null` when it goes away.
 */
export function setNavigationBlocked(key: string, blocked: boolean) {
  if (blocked) blockedKeys.add(key);
  else blockedKeys.delete(key);
}
const blockedKeys = new Set<string>();
export function isNavigationBlocked(key: string) {
  return blockedKeys.has(key);
}

/* ── Where a screen's way out points ─────────────────────────────────── */

/**
 * The parent screen for a key, from the app's registered parent map. Screens
 * not in the map fall back to their own module dashboard by convention: the
 * part before the first dash ("maintenance-work-order" lives under
 * "maintenance"), and finally the dashboard.
 */
export function resolveParent(key: string, parents: Record<string, string>): string {
  if (!key) return 'dashboard';
  const direct = parents[key];
  if (direct) return direct;

  const withoutScreen = key.includes(':') ? key.split(':')[0] : '';
  if (withoutScreen && parents[withoutScreen]) return parents[withoutScreen];

  const prefix = key.split('-')[0];
  if (prefix && prefix !== key && (parents[prefix] || ROOT_KEYS.has(prefix))) return prefix;
  return 'dashboard';
}

/** The screen a Back from `key` should show, before any guard runs. */
export function resolveBackTarget(key: string, parents: Record<string, string>): string {
  const trail = getReturnTrail(key);
  if (trail?.key && trail.key !== key) return trail.key;
  return resolveParent(key, parents);
}

/* ── The three intents ───────────────────────────────────────────────── */

export type NavOutcome = 'moved' | 'cancelled' | 'no-hub';

/**
 * BACK - return to the previous screen (or its parent when history is gone).
 * Close and Back differ only in what they mean to the crew, so they share the
 * same target resolution and the same unsaved-work question.
 */
export async function requestBack(
  key: string,
  parents: Record<string, string>,
): Promise<NavOutcome> {
  if (!hub) return 'no-hub';
  if (blockedKeys.has(key)) return 'cancelled';
  const target = resolveBackTarget(key, parents);
  return requestLeaveTo(key, target);
}

/**
 * CLOSE - dismiss the current overlay and stay on the screen underneath. The
 * shell closes overlays itself; this only answers the unsaved-work question for
 * a closeable screen first.
 */
export async function requestClose(key: string): Promise<NavOutcome> {
  if (!hub) return 'no-hub';
  const asked = await askAboutUnsavedWork(key);
  if (asked === 'cancel') return 'cancelled';
  return 'moved';
}

/**
 * CLOSE AWAY - dismiss the screen that is open right now and stay on the view
 * underneath, without walking the trail. This is the overlay meaning of Close,
 * as opposed to Back, which returns one level.
 */
export async function requestDismissOverlay(key: string): Promise<NavOutcome> {
  if (!hub) return 'no-hub';
  if (blockedKeys.has(key)) return 'cancelled';
  const asked = await askAboutUnsavedWork(key);
  if (asked === 'cancel') return 'cancelled';
  hub.dismiss(key);
  return 'moved';
}

/**
 * EXIT - leave a whole workflow for its module dashboard. Unlike Back, Exit
 * never returns one level: a crew member who taps Exit from step three of a
 * wizard lands on the dashboard of the module they were working in, not on
 * step two, so Exit can never walk them deeper into the thing they quit.
 */
export async function requestExit(
  key: string,
  moduleTarget: string = 'dashboard',
): Promise<NavOutcome> {
  if (!hub) return 'no-hub';
  return requestLeaveTo(key, moduleTarget || 'dashboard');
}

/**
 * The single call every screen uses - Back, Exit or Close - so a screen built
 * later gets the trail, the parent fallback and the unsaved-work question by
 * default. Returns true only when the crew actually moved.
 */
export async function navigate(intent: NavIntent, key: string, moduleTarget?: string): Promise<boolean> {
  const outcome =
    intent === 'exit'
      ? await requestExit(key, moduleTarget)
      : intent === 'close'
        ? await requestDismissOverlay(key)
        : await requestBack(key, getParents());
  return outcome === 'moved';
}

/* The parent map lives in the shell; the hub mirrors it on registration so a
   screen that calls navigate() without one still gets a logical fallback. */
let parentMap: Record<string, string> = {};
export function setParentMap(parents: Record<string, string>) {
  parentMap = { ...parents };
}
function getParents(): Record<string, string> {
  return parentMap;
}

/**
 * The one armed exit: the shell's leave path closes the screen exactly once
 * and unwinds to the resolved target, so nothing here may also change screens.
 */
async function requestLeaveTo(key: string, target: string): Promise<NavOutcome> {
  if (!hub) return 'no-hub';
  const asked = await askAboutUnsavedWork(key);
  if (asked === 'cancel') return 'cancelled';
  pendingTargets.set(key, target);
  try {
    hub.leave(key);
  } finally {
    pendingTargets.delete(key);
  }
  return 'moved';
}

/* The target the hub already resolved, so the shell can honour a module exit
   without asking the trail a second time (the trail is consumed once). */
const pendingTargets = new Map<string, string>();

/**
 * The target the hub already resolved for a screen whose leave is running.
 * It is READ, never removed while leaving: a second look inside the same exit
 * must still see it, and the hub clears it once `leave` has returned.
 */
export function takePendingTarget(key: string): string | undefined {
  return pendingTargets.get(key);
}

/**
 * Ask the registered guard, if any. A save that fails keeps the crew on the
 * screen and reports failure - leaving is never presented as success.
 */
export async function askAboutUnsavedWork(key: string): Promise<GuardChoice> {
  const guard = guards.get(key);
  if (!guard) return 'discard';
  return confirmUnsavedChanges(guard.save);
}

/** Text the three choices are shown as, so every screen asks the same thing. */
export const UNSAVED_CHOICES = {
  save: 'Save & Exit',
  discard: 'Discard Changes',
  cancel: 'Continue Editing',
} as const;
