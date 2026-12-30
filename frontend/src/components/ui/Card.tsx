import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from 'react-native';
import { tokens } from '../../theme/tokens';

export type CardVariant = 'elevated' | 'outlined' | 'surface';

export interface CardProps {
  children: React.ReactNode;
  variant?: CardVariant;
  padding?: number;
  onPress?: () => void;
  style?: StyleProp<ViewStyle>;
  testID?: string;
  accessibilityLabel?: string;
}

const VARIANT_STYLES: Record<CardVariant, ViewStyle> = {
  elevated: {
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2,
  },
  outlined: {
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  surface: {
    backgroundColor: tokens.colors.surface,
    borderWidth: 0,
  },
};

export function Card({
  children,
  variant = 'outlined',
  padding = tokens.spacing.lg,
  onPress,
  style,
  testID,
  accessibilityLabel,
}: CardProps) {
  const cardStyle = [styles.base, VARIANT_STYLES[variant], { padding }, style];

  if (onPress) {
    return (
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        onPress={onPress}
        style={({ pressed }) => [cardStyle, pressed && styles.pressed]}
      >
        {children}
      </Pressable>
    );
  }

  return (
    <View testID={testID} style={cardStyle}>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  base: {
    borderRadius: tokens.radii.card,
  },
  pressed: {
    opacity: 0.9,
  },
});
