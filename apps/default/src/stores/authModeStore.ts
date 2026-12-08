/**
 * Authentication Mode Store
 *
 * Controls whether the application runs in Development Mode or Production Mode.
 *
 * Development Mode (default during development):
 *   - Sign-in screen is bypassed
 *   - Profile creation is optional
 *   - All users enter the app immediately
 *   - Home dashboard is the first screen
 *   - Dev mode banner is displayed
 *
 * Production Mode (for live deployment):
 *   - Requires sign-in
 *   - Requires employee profile
 *   - Verifies Homebase employee status
 *   - Applies role-based permissions
 *   - Hides guest access
 *
 * IMPORTANT: All authentication, profile, permissions, Homebase integration,
 * and security logic is PRESERVED. This store only controls whether those
 * gates are enforced or bypassed.
 */

import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export type AuthMode = 'development' | 'production';

interface AuthModeState {
  /** Current authentication mode */
  authMode: AuthMode;
  /** Switch between development and production mode */
  setAuthMode: (mode: AuthMode) => void;
  /** Whether authentication gates are currently enforced */
  isAuthRequired: () => boolean;
}

export const useAuthModeStore = create<AuthModeState>()(
  persist(
    (set, get) => ({
      authMode: 'development' as AuthMode,

      setAuthMode: (mode: AuthMode) => set({ authMode: mode }),

      isAuthRequired: () => get().authMode === 'production',
    }),
    { name: 'frogo-os:auth-mode' }
  )
);
