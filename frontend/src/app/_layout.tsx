import React, { useEffect, useRef } from 'react';
import { ActivityIndicator, StyleSheet, View } from 'react-native';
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
import { GogoLogo } from '../../assets/figma';
import { ToastProvider } from '../components/ui/Toast';
import { idempotencyKeys, setUnauthorizedHandler } from '../lib/apiClient';
import { queryClient, resetQueryCache } from '../lib/queryClient';
import { useAuthStore } from '../store/authStore';
import { tokens } from '../theme/tokens';

function RootNavigator() {
  const router = useRouter();
  const segments = useSegments();
  const token = useAuthStore((state) => state.token);
  const isHydrated = useAuthStore((state) => state.isHydrated);
  const hydrate = useAuthStore((state) => state.hydrate);
  const clearLocalSession = useAuthStore((state) => state.clearLocalSession);

  const [fontsLoaded, fontError] = useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
  });

  const fontsReady = fontsLoaded || Boolean(fontError);
  const isNavigatorReady = fontsReady && isHydrated;
  const isNavigatorReadyRef = useRef(false);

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

    const inAuthGroup = segments[0] === '(auth)';

    if (!token && !inAuthGroup) {
      router.replace('/(auth)/login');
    } else if (token && inAuthGroup) {
      router.replace('/(app)');
    }
  }, [isNavigatorReady, token, segments, router]);

  if (!isNavigatorReady) {
    return (
      <View style={styles.splash}>
        <GogoLogo width={56} height={56} />
        <ActivityIndicator
          size="small"
          color={tokens.colors.black}
          style={styles.spinner}
        />
      </View>
    );
  }

  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.colors.white },
      }}
    />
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
  splash: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.colors.white,
  },
  spinner: {
    marginTop: tokens.spacing.lg,
  },
});
