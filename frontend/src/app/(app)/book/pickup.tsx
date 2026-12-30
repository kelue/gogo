import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import Svg, { Circle, Path } from 'react-native-svg';
import { LocationPicker } from '../../../components/booking/LocationPicker';
import type { LocationDto } from '../../../lib/types';
import {
  CURRENT_LOCATION_LAGOS,
  useBookingStore,
} from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

function CurrentLocationIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8} stroke={tokens.colors.white} strokeWidth={2} />
      <Circle cx={12} cy={12} r={3} fill={tokens.colors.white} />
      <Path
        d="M12 2V4M12 20V22M2 12H4M20 12H22"
        stroke={tokens.colors.white}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export default function PickupPickerScreen() {
  const router = useRouter();
  const pickup = useBookingStore((state) => state.pickup);
  const setPickup = useBookingStore((state) => state.setPickup);

  const handleSelectPickup = (location: LocationDto) => {
    setPickup(location);
    router.push('/(app)/book/destination' as never);
  };

  return (
    <LocationPicker
      title="Select pickup"
      searchPlaceholder="Search pickup location in Lagos"
      searchTestID="pickup-search-input"
      onBack={() => router.back()}
      onSelectLocation={handleSelectPickup}
      selectedLocationId={pickup?.id ?? null}
      topSlot={
        <Pressable
          testID="current-location-button"
          accessibilityRole="button"
          accessibilityLabel="Use current location, 4 Adeola Odeku St, Victoria Island"
          onPress={() => handleSelectPickup(CURRENT_LOCATION_LAGOS)}
          style={({ pressed }) => [
            styles.currentLocationCard,
            pressed && styles.currentLocationPressed,
          ]}
        >
          <View style={styles.currentIconWrap}>
            <CurrentLocationIcon />
          </View>
          <View style={styles.currentTextWrap}>
            <Text style={styles.currentTitle}>Current Location</Text>
            <Text style={styles.currentAddress} numberOfLines={1}>
              {CURRENT_LOCATION_LAGOS.address}
            </Text>
          </View>
          <Text style={styles.chevron}>→</Text>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  currentLocationCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radii.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.md,
    gap: tokens.spacing.md,
  },
  currentLocationPressed: {
    opacity: 0.8,
  },
  currentIconWrap: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: tokens.colors.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  currentTextWrap: {
    flex: 1,
    gap: 2,
  },
  currentTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  currentAddress: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  chevron: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.textPrimary,
  },
});
