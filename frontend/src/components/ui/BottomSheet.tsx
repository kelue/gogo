import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { tokens } from '../../theme/tokens';

export interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  onDismiss?: () => void;
  title?: string;
  children: React.ReactNode;
  footer?: React.ReactNode;
  dismissible?: boolean;
  contentStyle?: StyleProp<ViewStyle>;
  testID?: string;
}

export function BottomSheet({
  visible,
  onClose,
  onDismiss,
  title,
  children,
  footer,
  dismissible = true,
  contentStyle,
  testID,
}: BottomSheetProps) {
  const insets = useSafeAreaInsets();

  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      onRequestClose={dismissible ? onClose : undefined}
      onDismiss={onDismiss}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.wrapper}
      >
        <Pressable
          accessibilityLabel="Close sheet"
          disabled={!dismissible}
          onPress={dismissible ? onClose : undefined}
          style={styles.backdrop}
        />
        <View
          testID={testID}
          style={[
            styles.sheet,
            { paddingBottom: Math.max(insets.bottom + tokens.spacing.lg, tokens.spacing.xl) },
          ]}
        >
          <View style={styles.handle} />
          {title ? (
            <View style={styles.header}>
              <Text style={styles.title}>{title}</Text>
              {dismissible ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close"
                  hitSlop={12}
                  onPress={onClose}
                  style={styles.closeButton}
                >
                  <Text style={styles.closeText}>✕</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
          <View style={[styles.body, contentStyle]}>{children}</View>
          {footer ? <View style={styles.footer}>{footer}</View> : null}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  backdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: tokens.colors.overlay,
  },
  sheet: {
    backgroundColor: tokens.colors.white,
    borderTopLeftRadius: 27,
    borderTopRightRadius: 27,
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: 13,
    maxHeight: '88%',
  },
  handle: {
    alignSelf: 'center',
    width: 62,
    height: 4,
    borderRadius: 32,
    backgroundColor: tokens.colors.black,
    marginTop: 6,
    marginBottom: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: tokens.spacing.md,
  },
  title: {
    flex: 1,
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.textPrimary,
  },
  closeButton: {
    padding: tokens.spacing.xs,
    marginLeft: tokens.spacing.sm,
  },
  closeText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.textSecondary,
  },
  body: {
    flexShrink: 1,
  },
  footer: {
    marginTop: tokens.spacing.lg,
  },
});
