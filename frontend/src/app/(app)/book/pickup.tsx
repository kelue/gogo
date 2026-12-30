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

function GpsFixedIcon() {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={7} stroke="#000000" strokeWidth={1.8} />
      <Circle cx={12} cy={12} r={2.5} fill="#000000" />
      <Path
        d="M12 2V5M12 19V22M2 12H5M19 12H22"
        stroke="#000000"
        strokeWidth={1.8}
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
      fieldLabel="Pick up location"
      searchPlaceholder="Enter your location."
      searchTestID="pickup-search-input"
      onBack={() => router.back()}
      onSelectLocation={handleSelectPickup}
      selectedLocationId={pickup?.id ?? null}
      topSlot={
        <Pressable
          testID="current-location-button"
          accessibilityRole="button"
          accessibilityLabel={`Use current location, ${CURRENT_LOCATION_LAGOS.address}`}
          onPress={() => handleSelectPickup(CURRENT_LOCATION_LAGOS)}
          style={({ pressed }) => [
            styles.currentRow,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.currentIcon}>
            <GpsFixedIcon />
          </View>
          <View style={styles.currentTextCol}>
            <Text style={styles.currentTitle}>Current Location</Text>
            <Text style={styles.currentAddress} numberOfLines={1}>
              4 Adeola Odeku St, Victoria Island 106104
            </Text>
          </View>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  currentRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    gap: 17,
    borderBottomWidth: 1,
    borderBottomColor: '#EAEAEA',
  },
  pressed: {
    opacity: 0.65,
  },
  currentIcon: {
    width: 17,
    height: 17,
  },
  currentTextCol: {
    flex: 1,
    gap: 6,
  },
  currentTitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 17,
    lineHeight: 21,
    color: '#424242',
  },
  currentAddress: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 17,
    color: '#9A9A9A',
  },
});
