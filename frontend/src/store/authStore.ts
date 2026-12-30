import { create } from 'zustand';
import { ApiClientError, apiFetch, idempotencyKeys } from '../lib/apiClient';
import {
  clearStoredToken,
  getOnboardingCompleted,
  getStoredToken,
  setOnboardingCompleted,
  setStoredToken,
} from '../lib/authStorage';
import { resetQueryCache } from '../lib/queryClient';
import type { UserDto } from '../lib/types';

interface AuthState {
  token: string | null;
  user: UserDto | null;
  isHydrated: boolean;
  onboardingCompleted: boolean;
  pendingAccountSetup: boolean;
  hydrate: () => Promise<void>;
  setSession: (token: string, user: UserDto) => Promise<void>;
  setUser: (user: UserDto) => void;
  setPendingAccountSetup: (pending: boolean) => void;
  completeOnboarding: () => Promise<void>;
  clearLocalSession: () => void;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set) => ({
  token: null,
  user: null,
  isHydrated: false,
  onboardingCompleted: false,
  pendingAccountSetup: false,

  hydrate: async () => {
    try {
      const [token, onboardingCompleted] = await Promise.all([
        getStoredToken(),
        getOnboardingCompleted(),
      ]);
      if (!token) {
        set({
          token: null,
          user: null,
          // In dev/Expo Go, start signed-out cold launches on Onboarding so it can be replayed anytime.
          onboardingCompleted: __DEV__ ? false : onboardingCompleted,
          isHydrated: true,
        });
        return;
      }

      try {
        const user = await apiFetch<UserDto>('/api/v1/me');
        set({ token, user, onboardingCompleted, isHydrated: true });
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          // apiClient's onUnauthorized handler clears storage, cache, and store.
          set({ token: null, user: null, onboardingCompleted, isHydrated: true });
          return;
        }
        // Keep the stored token on transient network/server errors so the user is not forcibly signed out.
        set({ token, user: null, onboardingCompleted, isHydrated: true });
      }
    } catch {
      set({ token: null, user: null, onboardingCompleted: false, isHydrated: true });
    }
  },

  setSession: async (token: string, user: UserDto) => {
    await setStoredToken(token);
    set({ token, user, isHydrated: true });
  },

  setUser: (user: UserDto) => {
    set({ user });
  },

  setPendingAccountSetup: (pending: boolean) => {
    set({ pendingAccountSetup: pending });
  },

  completeOnboarding: async () => {
    await setOnboardingCompleted(true);
    set({ onboardingCompleted: true });
  },

  clearLocalSession: () => {
    set({ token: null, user: null, pendingAccountSetup: false, isHydrated: true });
  },

  logout: async () => {
    await clearStoredToken();
    await setOnboardingCompleted(false);
    await resetQueryCache();
    idempotencyKeys.clearAll();
    set({
      token: null,
      user: null,
      onboardingCompleted: false,
      pendingAccountSetup: false,
      isHydrated: true,
    });
  },
}));
