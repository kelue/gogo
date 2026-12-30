import React from 'react';
import { StyleSheet, View } from 'react-native';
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
      fieldLabel="Destination"
      searchPlaceholder="Enter your destination."
      searchTestID="destination-search-input"
      selectedPickupDisplay={pickup.name || pickup.address}
      onBack={() => router.back()}
      onSelectLocation={handleSelectDestination}
      selectedLocationId={destination?.id ?? null}
      disabledLocationId={pickup.id}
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
});
