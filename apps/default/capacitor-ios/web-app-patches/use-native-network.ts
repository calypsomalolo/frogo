import { useEffect, useState } from 'react';
import { callPlugin, isNativeApp } from './native-bridge';

export type NetworkStatus = {
  connected: boolean;
  connectionType?: 'wifi' | 'cellular' | 'none' | 'unknown';
};

/**
 * React hook that reports native network status on iOS and falls back to the
 * browser's `navigator.onLine` in Taskade preview / mobile Safari.
 */
export function useNativeNetwork(): NetworkStatus {
  const [status, setStatus] = useState<NetworkStatus>(() => ({
    connected: typeof navigator !== 'undefined' ? navigator.onLine : true,
    connectionType: 'unknown',
  }));

  useEffect(() => {
    let removeListener: (() => void) | undefined;

    const updateFromNative = async () => {
      const result = await callPlugin<{ connected: boolean; connectionType?: string }>(
        'Network',
        'getStatus'
      );
      if (result) {
        setStatus({
          connected: result.connected,
          connectionType: normalizeConnectionType(result.connectionType),
        });
      }
    };

    const handleOnline = () => setStatus((s) => ({ ...s, connected: true }));
    const handleOffline = () => setStatus((s) => ({ ...s, connected: false }));

    if (isNativeApp()) {
      updateFromNative();
      callPlugin<{ remove: () => void }>('Network', 'addListener', {
        eventName: 'networkStatusChange',
      }).then((listener) => {
        if (listener) {
          removeListener = () => {
            try {
              listener.remove();
            } catch {
              /* noop */
            }
          };
        }
      });
    } else {
      window.addEventListener('online', handleOnline);
      window.addEventListener('offline', handleOffline);
    }

    return () => {
      removeListener?.();
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, []);

  return status;
}

function normalizeConnectionType(
  value?: string
): 'wifi' | 'cellular' | 'none' | 'unknown' {
  if (!value) return 'unknown';
  if (value === 'wifi' || value === 'cellular' || value === 'none') return value;
  return 'unknown';
}
