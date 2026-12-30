import React, { useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { Stack, useRouter, useSegments } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { QueryClientProvider } from '@tanstack/react-query';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  useFonts,
} from '@expo-google-fonts/plus-jakarta-sans';
import { SplashScreen } from '../components/SplashScreen';
import { ToastProvider } from '../components/ui/Toast';
import { idempotencyKeys, setUnauthorizedHandler } from '../lib/apiClient';
import { queryClient, resetQueryCache } from '../lib/queryClient';
import { useAuthStore } from '../store/authStore';
import { tokens } from '../theme/tokens';

export const unstable_settings = {
  anchor: '(auth)',
};

const MIN_SPLASH_MS = 1600;
const SETUP_ROUTES = new Set([
  'complete-profile',
  'profile-photo',
  'payment-setup',
]);

function RootNavigator() {
  const router = useRouter();
  const segments = useSegments();
  const token = useAuthStore((state) => state.token);
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const onboardingCompleted = useAuthStore(
    (state) => state.onboardingCompleted,
  );
  const pendingAccountSetup = useAuthStore(
    (state) => state.pendingAccountSetup,
  );
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearLocalSession = useAuthStore((state) => state.clearLocalSession);

  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });
  const [minSplashElapsed, setMinSplashElapsed] = useState(false);

  const fontsReady = fontsLoaded || Boolean(fontError);
  const isNavigatorReady = fontsReady && isHydrated;
  const isNavigatorReadyRef = useRef(false);

  useEffect(() => {
    const timer = setTimeout(() => {
      setMinSplashElapsed(true);
    }, MIN_SPLASH_MS);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    isNavigatorReadyRef.current = isNavigatorReady;
    return () => {
      isNavigatorReadyRef.current = false;
    };
  }, [isNavigatorReady]);

  useEffect(() => {
    setUnauthorizedHandler(async () => {
      await resetQueryCache();
      idempotencyKeys.clearAll();
      clearLocalSession();
      if (isNavigatorReadyRef.current) {
        router.replace('/(auth)/login');
      }
    });

    return () => {
      setUnauthorizedHandler(null);
    };
  }, [clearLocalSession, router]);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  useEffect(() => {
    if (!isNavigatorReady) {
      return;
    }

    const segmentList: string[] = [...segments];
    const inAuthGroup = segmentList[0] === '(auth)';
    const authLeaf = segmentList[1] ?? '';

    if (!token) {
      if (!inAuthGroup) {
        router.replace(
          onboardingCompleted ? '/(auth)/login' : '/(auth)/onboarding',
        );
      } else if (!onboardingCompleted && authLeaf === 'login') {
        router.replace('/(auth)/onboarding');
      }
    } else if (
      inAuthGroup &&
      !pendingAccountSetup &&
      !SETUP_ROUTES.has(authLeaf)
    ) {
      router.replace('/(app)');
    }
  }, [
    isNavigatorReady,
    token,
    onboardingCompleted,
    pendingAccountSetup,
    segments,
    router,
  ]);

  const showSplash = !isNavigatorReady || !minSplashElapsed;

  return (
    <View style={styles.root}>
      {fontsReady ? (
        <Stack
          screenOptions={{
            headerShown: false,
            contentStyle: { backgroundColor: tokens.colors.white },
          }}
        >
          <Stack.Screen name="(auth)" />
          <Stack.Screen name="(app)" />
        </Stack>
      ) : null}

      {showSplash ? (
        <View style={styles.splashOverlay}>
          <SplashScreen />
        </View>
      ) : null}
    </View>
  );
}

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ToastProvider>
          <StatusBar style="dark" />
          <RootNavigator />
        </ToastProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  splashOverlay: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    zIndex: 999,
    elevation: 20,
  },
});
