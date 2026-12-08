/**
 * Navigation history for Frog OS.
 *
 * The app is a single shell that shows one screen at a time through view state,
 * so there is no browser history to lean on. This module keeps our own stack of
 * screen keys so a Back control can always answer two questions:
 *   1. where did the crew come FROM, and
 *   2. what is the logical PARENT of this screen when there is no history
 *      (a deep link, a reload, a notification, or a cold start).
 *
 * It also remembers where the crew was inside a screen (scroll offset, chosen
 * vessel, active filters) so returning to a screen restores it instead of
 * dumping them at the top of a reset list.
 */

export type NavTrail = {
  /** Screen key of the entry the user should return to. */
  key: string;
  /** Scroll offset at the moment the crew left, restored on return. */
  scrollY?: number;
  /** Chosen vessel, active tab, filters... anything the screen wants resumed. */
  state?: Record<string, unknown>;
};

const KEY_PREFIX = 'frogos:nav:';
const MAX_PER_KEY = 8;

/** Screen keys are plain strings so a caller never has to register anything. */
const memory = new Map<string, NavTrail[]>();

function readStorage(): Record<string, NavTrail[]> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.sessionStorage.getItem(`${KEY_PREFIX}trails`);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, NavTrail[]>) : {};
  } catch {
    return {};
  }
}

function writeStorage(trails: Record<string, NavTrail[]>) {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(`${KEY_PREFIX}trails`, JSON.stringify(trails));
  } catch {
    // A full or blocked storage must never break navigation; memory still works.
  }
}

function readTrail(key: string): NavTrail[] {
  const cached = memory.get(key);
  if (cached) return cached;
  const stored = readStorage()[key];
  const trail = Array.isArray(stored) ? stored : [];
  memory.set(key, trail);
  return trail;
}

function putTrail(key: string, trail: NavTrail[]) {
  memory.set(key, trail);
  const all = readStorage();
  all[key] = trail;
  writeStorage(all);
}

/**
 * Remember that the crew left `fromKey` to open `toKey`.
 * Call this in the same handler that opens the next screen.
 */
export function rememberTrail(fromKey: string, toKey: string, state?: Record<string, unknown>) {
  const scrollY = typeof window !== 'undefined' ? window.scrollY : 0;
  const trail = readTrail(fromKey).filter(entry => entry.key !== toKey);
  trail.push({ key: toKey, scrollY, state });
  putTrail(fromKey, trail.slice(-MAX_PER_KEY));
}

/**
 * The screen a Back control should return to, or null when this screen was
 * opened without going through the app (deep link, reload, cold start).
 */
export function getReturnTrail(key: string): NavTrail | null {
  const trail = readTrail(key);
  return trail.length ? trail[trail.length - 1] : null;
}

/** Drop the return trail once a Back has consumed it, so Back never ping-pongs. */
export function consumeReturnTrail(key: string): NavTrail | null {
  const trail = readTrail(key);
  if (!trail.length) return null;
  const entry = trail.pop() ?? null;
  putTrail(key, trail);
  return entry;
}

/** Forget a screen's history entirely (fresh start, sign-out, vessel reset). */
export function clearTrail(key: string) {
  putTrail(key, []);
}

export function clearAllTrails() {
  memory.clear();
  writeStorage({});
}

/** Resolve a screen key to the screen that owns it when history is missing. */
export function parentOf(key: string, parents: Record<string, string>): string {
  return parents[key] ?? 'title';
}

/**
 * Scroll position for a screen the crew is about to reopen. Read before the
 * screen mounts so it can jump straight to where they were.
 */
export function restoreScrollFor(key: string): number {
  const entry = getReturnTrail(key);
  return entry?.scrollY ?? 0;
}
