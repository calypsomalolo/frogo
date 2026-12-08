/**
 * Frog OS - Native Bridge
 *
 * Minimal runtime bridge to Capacitor plugins injected by the iOS shell.
 * This module has no npm dependency; it reads the globals the native runtime
 * provides. In a browser or Taskade preview it returns safe no-ops.
 */

export interface CapacitorGlobal {
  isNativePlatform: () => boolean;
  getPlatform: () => string;
  Plugins: Record<string, unknown>;
}

declare global {
  interface Window {
    Capacitor?: CapacitorGlobal;
  }
}

export function isNativeApp(): boolean {
  return typeof window !== 'undefined' && window.Capacitor?.isNativePlatform() === true;
}

export function getNativePlatform(): 'ios' | 'android' | 'web' {
  if (typeof window === 'undefined' || !window.Capacitor) return 'web';
  const platform = window.Capacitor.getPlatform();
  if (platform === 'ios') return 'ios';
  if (platform === 'android') return 'android';
  return 'web';
}

export function getPlugin<T = unknown>(name: string): T | undefined {
  if (typeof window === 'undefined' || !window.Capacitor) return undefined;
  return (window.Capacitor.Plugins[name] as T) ?? undefined;
}

/**
 * Safe wrapper for plugin methods. Returns undefined and logs when the plugin
 * is unavailable so the app degrades gracefully.
 */
export async function callPlugin<T>(
  pluginName: string,
  method: string,
  args?: Record<string, unknown>
): Promise<T | undefined> {
  const plugin = getPlugin<Record<string, (opts: unknown) => Promise<T>>>(pluginName);
  if (!plugin) {
    console.warn(`[FrogOS Native] Plugin '${pluginName}' is not available.`);
    return undefined;
  }
  const fn = plugin[method];
  if (typeof fn !== 'function') {
    console.warn(`[FrogOS Native] Method '${method}' not found on plugin '${pluginName}'.`);
    return undefined;
  }
  try {
    return await fn(args ?? {});
  } catch (err) {
    console.error(`[FrogOS Native] ${pluginName}.${method} failed:`, err);
    throw err;
  }
}
