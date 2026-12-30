import React from 'react';
import {
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { tokens } from '../theme/tokens';
import { Button } from './ui';

export interface CancelRideModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
  error?: string | null;
}

export function CancelRideModal({
  visible,
  onClose,
  onConfirm,
  loading = false,
  error = null,
}: CancelRideModalProps) {
  const handleDismiss = () => {
    if (!loading) {
      onClose();
    }
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={handleDismiss}
    >
      <View style={styles.wrapper}>
        <Pressable
          accessibilityLabel="Close cancel confirmation"
          disabled={loading}
          onPress={handleDismiss}
          style={styles.backdrop}
        />
        <View
          testID="cancel-ride-modal"
          accessibilityRole="alert"
          style={styles.card}
        >
          <View style={styles.badge}>
            <Text style={styles.badgeText}>!</Text>
          </View>

          <Text style={styles.title}>Cancel this ride?</Text>
          <Text style={styles.description}>
            Your driver may already be heading to your pickup point. Are you sure
            you want to cancel this trip?
          </Text>

          {error ? (
            <View
              testID="cancel-ride-error"
              accessibilityRole="alert"
              style={styles.errorBanner}
            >
              <Text style={styles.errorText}>{error}</Text>
            </View>
          ) : null}

          <View style={styles.actions}>
            <Button
              testID="confirm-cancel-ride-button"
              title="Yes, Cancel Ride"
              variant="danger"
              loading={loading}
              disabled={loading}
              onPress={onConfirm}
              style={styles.fullButton}
            />
            <Button
              testID="keep-ride-button"
              title="Keep Ride"
              variant="secondary"
              disabled={loading}
              onPress={handleDismiss}
              style={styles.fullButton}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: tokens.colors.overlay,
  },
  card: {
    width: '100%',
    maxWidth: 380,
    borderRadius: tokens.radii.sheet,
    backgroundColor: tokens.colors.white,
    padding: tokens.spacing.xl,
    alignItems: 'center',
    gap: tokens.spacing.md,
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 20,
    elevation: 10,
  },
  badge: {
    width: 48,
    height: 48,
    borderRadius: 24,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 22,
    color: tokens.colors.error,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
    textAlign: 'center',
  },
  description: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
    textAlign: 'center',
  },
  errorBanner: {
    width: '100%',
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.error,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    marginTop: tokens.spacing.xs,
    gap: tokens.spacing.sm,
  },
  fullButton: {
    width: '100%',
  },
});
