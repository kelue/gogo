import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GogoLogo } from '../../../assets/figma';
import { Button } from '../../components/ui';
import { formatE164ForDisplay } from '../../lib/phone';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

export default function AppHomePlaceholder() {
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.container}>
        <GogoLogo width={56} height={56} />
        <Text style={styles.title}>GoGo Rides</Text>
        <Text style={styles.subtitle}>
          {user?.phone
            ? `Signed in as ${formatE164ForDisplay(user.phone)}`
            : user?.email
              ? `Signed in as ${user.email}`
              : 'Signed in'}
        </Text>
        <Button
          testID="sign-out-button"
          title="Sign out"
          variant="secondary"
          onPress={() => void logout()}
          style={styles.button}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
    gap: tokens.spacing.md,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
  },
  subtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
    textAlign: 'center',
  },
  button: {
    marginTop: tokens.spacing.md,
    minWidth: 160,
  },
});
