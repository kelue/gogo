import React from 'react';
import {
  ActivityIndicator,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { tokens } from '../../theme/tokens';
import { Button } from './Button';

export type StateViewMode = 'loading' | 'empty' | 'error';

export interface StateViewProps {
  mode: StateViewMode;
  title: string;
  description?: string;
  onRetry?: () => void;
  retryLabel?: string;
  illustration?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function StateView({
  mode,
  title,
  description,
  onRetry,
  retryLabel = 'Retry',
  illustration,
  style,
  testID,
}: StateViewProps) {
  return (
    <View testID={testID} style={[styles.container, style]}>
      {mode === 'loading' ? (
        <ActivityIndicator
          size="large"
          color={tokens.colors.black}
          style={styles.visual}
        />
      ) : illustration ? (
        <View style={styles.visual}>{illustration}</View>
      ) : mode === 'error' ? (
        <View style={[styles.badge, styles.errorBadge]}>
          <Text style={styles.errorBadgeText}>!</Text>
        </View>
      ) : null}

      <Text style={styles.title}>{title}</Text>
      {description ? <Text style={styles.description}>{description}</Text> : null}

      {mode === 'error' && onRetry ? (
        <Button
          title={retryLabel}
          variant="secondary"
          onPress={onRetry}
          style={styles.retryButton}
        />
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
    paddingVertical: tokens.spacing.xxl,
  },
  visual: {
    marginBottom: tokens.spacing.lg,
  },
  badge: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: tokens.spacing.md,
  },
  errorBadge: {
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorBadgeText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 20,
    color: tokens.colors.error,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.textPrimary,
    textAlign: 'center',
  },
  description: {
    marginTop: tokens.spacing.sm,
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
    textAlign: 'center',
  },
  retryButton: {
    marginTop: tokens.spacing.lg,
    minWidth: 140,
  },
});
