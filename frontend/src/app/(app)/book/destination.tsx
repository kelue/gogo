import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LocationPicker } from '../../../components/booking/LocationPicker';
import { Button, StateView } from '../../../components/ui';
import type { LocationDto } from '../../../lib/types';
import { useBookingStore } from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

export default function DestinationPickerScreen() {
  const router = useRouter();
  const pickup = useBookingStore((state) => state.pickup);
  const destination = useBookingStore((state) => state.destination);
  const setDestination = useBookingStore((state) => state.setDestination);

  if (!pickup) {
    return (
      <SafeAreaView style={styles.guardSafeArea}>
        <View style={styles.guardWrap}>
          <StateView
            mode="empty"
            title="Select a pickup first"
            description="Choose where your driver should meet you before picking a destination."
          />
          <Button
            testID="go-to-pickup-button"
            title="Choose Pickup"
            onPress={() => router.replace('/(app)/book/pickup' as never)}
            style={styles.guardButton}
          />
        </View>
      </SafeAreaView>
    );
  }

  const handleSelectDestination = (location: LocationDto) => {
    setDestination(location);
    router.push('/(app)/book/select-ride' as never);
  };

  return (
    <LocationPicker
      title="Where to?"
      searchPlaceholder="Search destination in Lagos"
      searchTestID="destination-search-input"
      onBack={() => router.back()}
      onSelectLocation={handleSelectDestination}
      selectedLocationId={destination?.id ?? null}
      disabledLocationId={pickup.id}
      disabledLocationLabel="Pickup"
      topSlot={
        <Pressable
          testID="selected-pickup-summary"
          accessibilityRole="button"
          accessibilityLabel={`Selected pickup: ${pickup.address}. Tap to change.`}
          onPress={() => router.back()}
          style={({ pressed }) => [
            styles.pickupSummaryCard,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.pickupDot} />
          <View style={styles.pickupTextCol}>
            <Text style={styles.pickupLabel}>Pickup</Text>
            <Text style={styles.pickupAddress} numberOfLines={1}>
              {pickup.address}
            </Text>
          </View>
          <Text style={styles.changeLink}>Change</Text>
        </Pressable>
      }
    />
  );
}

const styles = StyleSheet.create({
  guardSafeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  guardWrap: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  guardButton: {
    width: '100%',
  },
  pickupSummaryCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radii.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm + 2,
    gap: tokens.spacing.md,
  },
  pressed: {
    opacity: 0.8,
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.black,
  },
  pickupTextCol: {
    flex: 1,
    gap: 1,
  },
  pickupLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    lineHeight: tokens.typography.small.lineHeight,
    color: tokens.colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  pickupAddress: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  changeLink: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
    textDecorationLine: 'underline',
  },
});
