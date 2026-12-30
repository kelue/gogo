import React from 'react';
import {
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { tokens } from '../../theme/tokens';

export interface FloatingRouteCardProps {
  pickupAddress: string;
  destinationAddress: string;
  onBackPress?: () => void;
  backTestID?: string;
  onPickupPress?: () => void;
  onDestinationPress?: () => void;
  style?: StyleProp<ViewStyle>;
}

function ChevronLeftIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke="#000000"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/**
 * Floating white route summary card matching Figma nodes 36:4158, 36:10680,
 * 36:12689, and 36:13968.
 */
export function FloatingRouteCard({
  pickupAddress,
  destinationAddress,
  onBackPress,
  backTestID,
  onPickupPress,
  onDestinationPress,
  style,
}: FloatingRouteCardProps) {
  return (
    <View style={[styles.card, style]}>
      {onBackPress ? (
        <Pressable
          testID={backTestID}
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={onBackPress}
          hitSlop={10}
          style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
        >
          <ChevronLeftIcon />
        </Pressable>
      ) : null}

      <View style={styles.stopsCol}>
        <Pressable
          disabled={!onPickupPress}
          accessibilityRole={onPickupPress ? 'button' : undefined}
          accessibilityLabel={
            onPickupPress ? `Pickup: ${pickupAddress}. Tap to change.` : undefined
          }
          onPress={onPickupPress}
          style={({ pressed }) => [
            styles.stopRow,
            pressed && onPickupPress && styles.pressed,
          ]}
        >
          <View style={styles.pickupDot} />
          <Text style={styles.pickupText} numberOfLines={1}>
            {pickupAddress}
          </Text>
        </Pressable>

        <View style={styles.connectorWrap}>
          <View style={styles.connectorLine} />
        </View>

        <Pressable
          disabled={!onDestinationPress}
          accessibilityRole={onDestinationPress ? 'button' : undefined}
          accessibilityLabel={
            onDestinationPress
              ? `Destination: ${destinationAddress}. Tap to change.`
              : undefined
          }
          onPress={onDestinationPress}
          style={({ pressed }) => [
            styles.stopRow,
            pressed && onDestinationPress && styles.pressed,
          ]}
        >
          <View style={styles.destinationDot} />
          <Text style={styles.destinationText} numberOfLines={1}>
            {destinationAddress}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 18,
    gap: 12,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.07,
    shadowRadius: 16,
    elevation: 4,
  },
  backBtn: {
    width: 28,
    height: 28,
    marginLeft: -6,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 14,
  },
  pressed: {
    opacity: 0.65,
  },
  stopsCol: {
    flex: 1,
  },
  stopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: '#A8A8A8',
    backgroundColor: '#FFFFFF',
  },
  pickupText: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#A8A8A8',
  },
  connectorWrap: {
    height: 14,
    justifyContent: 'center',
    marginLeft: 4.5,
  },
  connectorLine: {
    width: 1,
    height: 12,
    borderLeftWidth: 1,
    borderStyle: 'dashed',
    borderColor: '#BDBDBD',
  },
  destinationDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: '#000000',
  },
  destinationText: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
});
