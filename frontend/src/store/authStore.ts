import { create } from 'zustand';
import { ApiClientError, apiFetch, idempotencyKeys } from '../lib/apiClient';
import { clearStoredToken, getStoredToken, setStoredToken } from '../lib/authStorage';
import { resetQueryCache } from '../lib/queryClient';
import type { UserDto } from '../lib/types';

interface AuthState {
  token: string | null;
  user: UserDto | null;
  isHydrated: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: UserDto) => Promise<void>;
  clearLocalSession: () => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  isHydrated: false,

  hydrate: async () => {
    try {
      const token = await getStoredToken();
      if (!token) {
        set({ token: null, user: null, isHydrated: true });
        return;
      }

      try {
        const user = await apiFetch<UserDto>('/api/v1/me');
        set({ token, user, isHydrated: true });
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          // apiClient's onUnauthorized handler clears storage, cache, and store.
          set({ token: null, user: null, isHydrated: true });
          return;
        }
        // Keep the stored token on transient network/server errors so the user is not forcibly signed out.
        set({ token, user: null, isHydrated: true });
      }
    } catch {
      set({ token: null, user: null, isHydrated: true });
    }
  },

  setSession: async (token: string, user: UserDto) => {
    await setStoredToken(token);
    set({ token, user, isHydrated: true });
  },

  clearLocalSession: () => {
    set({ token: null, user: null, isHydrated: true });
  },

  logout: async () => {
    await clearStoredToken();
    await resetQueryCache();
    idempotencyKeys.clearAll();
    set({ token: null, user: null, isHydrated: true });
  },
}));
