import React from 'react';
import { Stack } from 'expo-router';
import { tokens } from '../../theme/tokens';

export const unstable_settings = {
  anchor: 'index',
};

export default function AppLayout() {
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: tokens.colors.white },
      }}
    />
  );
}
