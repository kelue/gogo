import React from 'react';
import {
  ActivityIndicator,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { tokens } from '../theme/tokens';

export interface CancelRideModalProps {
  visible: boolean;
  onClose: () => void;
  onConfirm: () => void;
  loading?: boolean;
  error?: string | null;
}

/**
 * Clean rounded Cancel Ride confirmation modal matching Figma 36:1555.
 */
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
          <Text style={styles.title}>Cancel Ride</Text>
          <Text style={styles.description}>
            Are you sure you would like to cancel this ride?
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
            <Pressable
              testID="confirm-cancel-ride-button"
              accessibilityRole="button"
              accessibilityLabel="Confirm"
              disabled={loading}
              onPress={onConfirm}
              style={({ pressed }) => [
                styles.confirmBtn,
                (loading || pressed) && styles.pressed,
              ]}
            >
              {loading ? (
                <ActivityIndicator size="small" color="#FFFFFF" />
              ) : (
                <Text style={styles.confirmText}>Confirm</Text>
              )}
            </Pressable>

            <Pressable
              testID="keep-ride-button"
              accessibilityRole="button"
              accessibilityLabel="Cancel"
              disabled={loading}
              onPress={handleDismiss}
              style={({ pressed }) => [
                styles.cancelBtn,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.cancelText}>Cancel</Text>
            </Pressable>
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
    paddingHorizontal: 24,
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
  },
  card: {
    width: 301,
    maxWidth: '100%',
    borderRadius: 27,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 40,
    paddingTop: 46,
    paddingBottom: 30,
    alignItems: 'center',
  },
  title: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 38,
    color: '#000000',
    textAlign: 'center',
  },
  description: {
    marginTop: 16,
    maxWidth: 196,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#636363',
    textAlign: 'center',
  },
  errorBanner: {
    width: '100%',
    marginTop: 14,
    paddingHorizontal: 12,
    paddingVertical: 8,
    borderRadius: 10,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.error,
    textAlign: 'center',
  },
  actions: {
    width: '100%',
    marginTop: 28,
    gap: 8,
  },
  confirmBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  cancelBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFEFEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#161616',
  },
  pressed: {
    opacity: 0.72,
  },
});
