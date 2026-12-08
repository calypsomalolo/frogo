import { callPlugin, isNativeApp } from './native-bridge';

/**
 * Keychain-backed token storage for Frog OS auth.
 *
 * The existing Frog OS auth uses `oidc-client-ts` with its default
 * `WebStorageStateStore` (localStorage / sessionStorage). That store has a
 * synchronous interface, while Capacitor secure storage is async, so this
 * module is NOT a direct drop-in replacement.
 *
 * Before using it in production you must:
 *  1. Confirm your `oidc-client-ts` version accepts an async `StateStore`
 *     implementation for `userStore` / `stateStore`.
 *  2. OR implement a small async wrapper around UserManager that loads tokens
 *     from secure storage before sign-in and saves them on the
 *     `userLoaded` / `userSignedOut` events.
 *  3. Configure the OIDC redirect to return to the native app via a custom
 *     URL scheme (e.g. `frogos://auth/callback`) or universal link.
 *
 * The synchronous `Storage`-like object exported below is intentionally a
 * browser-only fallback. It avoids crashing the web app in Taskade preview.
 * Do not pass it to `UserManager` in the native app and expect Keychain
 * persistence to work.
 */

export const secureStorage: Storage = {
  get length() {
    if (typeof window === 'undefined') return 0;
    return window.localStorage.length;
  },

  key(index: number): string | null {
    if (typeof window === 'undefined') return null;
    return window.localStorage.key(index);
  },

  getItem(key: string): string | null {
    if (typeof window === 'undefined') return null;
    return window.localStorage.getItem(key);
  },

  setItem(key: string, value: string): void {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(key, value);
  },

  removeItem(key: string): void {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(key);
  },

  clear(): void {
    if (typeof window === 'undefined') return;
    window.localStorage.clear();
  },
};

/** Read a value from iOS secure storage. Returns null in a browser. */
export async function loadSecureItem(key: string): Promise<string | null> {
  if (!isNativeApp() || typeof window === 'undefined') {
    return window?.localStorage.getItem(key) ?? null;
  }
  const result = await callPlugin<{ value: string | null }>('SecureStorage', 'get', {
    key,
  });
  return result?.value ?? null;
}

/** Write a value to iOS secure storage. No-op in a browser. */
export async function saveSecureItem(key: string, value: string): Promise<void> {
  if (!isNativeApp()) {
    window?.localStorage.setItem(key, value);
    return;
  }
  await callPlugin<unknown>('SecureStorage', 'set', { key, value });
}

/** Remove a value from iOS secure storage. */
export async function removeSecureItem(key: string): Promise<void> {
  if (!isNativeApp()) {
    window?.localStorage.removeItem(key);
    return;
  }
  await callPlugin<unknown>('SecureStorage', 'remove', { key });
}

/** Clear all Frog OS values from secure storage. Use with care. */
export async function clearSecureStorage(): Promise<void> {
  if (!isNativeApp()) {
    window?.localStorage.clear();
    return;
  }
  await callPlugin<unknown>('SecureStorage', 'clear');
}

/**
 * Example async state-store shape for `oidc-client-ts` if your version accepts
 * an async StateStore. The exact method names/signatures must match the
 * library's `StateStore` interface.
 */
export const asyncSecureStateStore = {
  async get(key: string): Promise<string | null> {
    return loadSecureItem(key);
  },
  async set(key: string, value: string): Promise<void> {
    await saveSecureItem(key, value);
  },
  async remove(key: string): Promise<void> {
    await removeSecureItem(key);
  },
  async getAllKeys(): Promise<string[]> {
    // The secure-storage plugin does not expose enumeration.
    return [];
  },
};
