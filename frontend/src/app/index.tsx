import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GogoLogo } from '../../assets/figma';
import { tokens } from '../theme/tokens';

export default function PlaceholderIndex() {
  return (
    <View style={styles.container}>
      <GogoLogo width={56} height={56} />
      <Text style={styles.title}>GoGo Rides</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: tokens.colors.white,
    gap: tokens.spacing.md,
  },
  title: {
    fontSize: tokens.typography.h2.fontSize,
    fontFamily: tokens.fonts.bold,
    color: tokens.colors.textPrimary,
  },
});
