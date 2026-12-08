import { useMemo } from 'react';
import { useAuth } from 'react-oidc-context';

/**
 * The signed-in crew member's name, used to fill in "who did the work" without
 * asking. The app already stores the chosen crew name for the device, so that is
 * the fallback when a sign-in profile has no name on it.
 */
export function useCrewName(): string {
  const auth = useAuth();
  return useMemo(() => {
    let crew = '';
    try {
      const raw = sessionStorage.getItem('calypso-crew');
      crew = raw ? (JSON.parse(raw) as { name?: string }).name ?? '' : '';
    } catch {
      crew = '';
    }
    return auth.user?.profile?.name || crew || auth.user?.profile?.preferred_username || '';
  }, [auth.user]);
}
