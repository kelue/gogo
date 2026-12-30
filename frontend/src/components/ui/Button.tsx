import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextStyle,
  View,
  ViewStyle,
} from 'react-native';
import { tokens } from '../../theme/tokens';

export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export interface ButtonProps {
  title?: string;
  children?: React.ReactNode;
  variant?: ButtonVariant;
  loading?: boolean;
  disabled?: boolean;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
  leftIcon?: React.ReactNode;
  testID?: string;
  accessibilityLabel?: string;
}

const VARIANT_STYLES: Record<
  ButtonVariant,
  { container: ViewStyle; text: TextStyle; spinnerColor: string }
> = {
  primary: {
    container: {
      backgroundColor: tokens.colors.black,
      borderColor: tokens.colors.black,
      borderWidth: 1,
    },
    text: { color: tokens.colors.white },
    spinnerColor: tokens.colors.white,
  },
  secondary: {
    container: {
      backgroundColor: tokens.colors.white,
      borderColor: tokens.colors.border,
      borderWidth: 1,
    },
    text: { color: tokens.colors.textPrimary },
    spinnerColor: tokens.colors.textPrimary,
  },
  ghost: {
    container: {
      backgroundColor: 'transparent',
      borderColor: 'transparent',
      borderWidth: 1,
    },
    text: { color: tokens.colors.textPrimary },
    spinnerColor: tokens.colors.textPrimary,
  },
  danger: {
    container: {
      backgroundColor: tokens.colors.error,
      borderColor: tokens.colors.error,
      borderWidth: 1,
    },
    text: { color: tokens.colors.white },
    spinnerColor: tokens.colors.white,
  },
};

export function Button({
  title,
  children,
  variant = 'primary',
  loading = false,
  disabled = false,
  onPress,
  style,
  textStyle,
  leftIcon,
  testID,
  accessibilityLabel,
}: ButtonProps) {
  const isDisabled = disabled || loading;
  const variantStyle = VARIANT_STYLES[variant];

  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title}
      accessibilityState={{ disabled: isDisabled, busy: loading }}
      disabled={isDisabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.base,
        variantStyle.container,
        isDisabled && styles.disabled,
        pressed && !isDisabled && styles.pressed,
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variantStyle.spinnerColor} />
      ) : (
        <View style={styles.content}>
          {leftIcon ? <View style={styles.icon}>{leftIcon}</View> : null}
          {title ? (
            <Text style={[styles.label, variantStyle.text, textStyle]}>{title}</Text>
          ) : (
            children
          )}
        </View>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  base: {
    height: 48,
    borderRadius: tokens.radii.pill,
    paddingHorizontal: tokens.spacing.xl,
    alignItems: 'center',
    justifyContent: 'center',
    flexDirection: 'row',
  },
  content: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  icon: {
    marginRight: tokens.spacing.sm,
  },
  label: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
  },
  disabled: {
    opacity: 0.45,
  },
  pressed: {
    opacity: 0.85,
  },
});
