import React from 'react';
import { Stack } from 'expo-router';
import { tokens } from '../../theme/tokens';

export const unstable_settings = {
  anchor: 'login',
};

export default function AuthLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.colors.white },
      }}
    >
      <Stack.Screen name="onboarding" />
      <Stack.Screen name="login" />
      <Stack.Screen name="email-login" />
      <Stack.Screen name="otp" />
      <Stack.Screen name="complete-profile" />
      <Stack.Screen name="profile-photo" />
      <Stack.Screen name="payment-setup" />
    </Stack>
  );
}
