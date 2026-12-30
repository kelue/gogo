import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Circle, Path } from 'react-native-svg';
import { ShareHowItWorksModal } from '../../../components/ShareHowItWorksModal';
import { RideMap } from '../../../components/RideMap';
import { FloatingRouteCard } from '../../../components/booking/FloatingRouteCard';
import { MapFadeOverlay } from '../../../components/booking/MapFadeOverlay';
import { Button, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch, idempotencyKeys } from '../../../lib/apiClient';
import { formatNaira } from '../../../lib/currency';
import type {
  CreateRidePayload,
  FareEstimatePayload,
  FareEstimateResponse,
  RideDto,
  RideType,
  TierFareEstimate,
} from '../../../lib/types';
import {
  BOOK_RIDE_IDEMPOTENCY_SCOPE,
  useBookingStore,
} from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

const CAR_BASIC = require('../../../../assets/figma/booking/car-basic.png');
const CAR_LUXURY = require('../../../../assets/figma/booking/car-luxury.png');

function PersonIcon() {
  return (
    <Svg width={13} height={13} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={4} stroke="#7B7B7B" strokeWidth={2} />
      <Path
        d="M4.5 20C4.5 16.4 7.858 13.5 12 13.5C16.142 13.5 19.5 16.4 19.5 20"
        stroke="#7B7B7B"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function ChevronIcon({ direction }: { direction: 'left' | 'right' }) {
  return (
    <Svg width={12} height={22} viewBox="0 0 12 22" fill="none">
      <Path
        d={direction === 'left' ? 'M10 2L2 11L10 20' : 'M2 2L10 11L2 20'}
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function getVehicleAsset(rideType: RideType) {
  if (rideType === 'gogo_luxury') {
    return { source: CAR_LUXURY, width: 214, height: 66 };
  }
  return { source: CAR_BASIC, width: 192, height: 84 };
}

export default function SelectRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width: windowWidth } = useWindowDimensions();

  const pickup = useBookingStore((state) => state.pickup);
  const destination = useBookingStore((state) => state.destination);
  const rideType = useBookingStore((state) => state.rideType);
  const setRideType = useBookingStore((state) => state.setRideType);

  const carouselRef = useRef<FlatList<TierFareEstimate> | null>(null);
  const submitInFlightRef = useRef(false);
  const hasSeenShareModalRef = useRef(false);
  const programmaticScrollRef = useRef(false);
  const scrollTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [shareModalVisible, setShareModalVisible] = useState(false);

  const {
    data: estimateData,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: [
      'fares',
      'estimate',
      pickup?.lat ?? null,
      pickup?.lng ?? null,
      destination?.lat ?? null,
      destination?.lng ?? null,
    ],
    enabled: Boolean(pickup && destination),
    queryFn: () => {
      if (!pickup || !destination) {
        throw new Error('Missing pickup or destination');
      }
      const payload: FareEstimatePayload = {
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        destination_lat: destination.lat,
        destination_lng: destination.lng,
      };
      return apiFetch<FareEstimateResponse>('/api/v1/fares/estimate', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  });

  const estimates = estimateData?.estimates ?? [];

  const selectedIndex = useMemo(() => {
    if (estimates.length === 0) return 0;
    const idx = estimates.findIndex((item) => item.ride_type === rideType);
    return idx >= 0 ? idx : 0;
  }, [estimates, rideType]);

  const selectedEstimate: TierFareEstimate | null =
    estimates[selectedIndex] ?? null;

  useEffect(() => {
    return () => {
      if (scrollTimerRef.current) {
        clearTimeout(scrollTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    if (estimates.length > 0 && carouselRef.current) {
      carouselRef.current.scrollToIndex({
        index: selectedIndex,
        animated: false,
      });
    }
  }, [estimates.length]);

  if (!pickup || !destination) {
    return (
      <View style={styles.guardScreen}>
        <StateView
          mode="empty"
          title="Route not complete"
          description="Select both a pickup and destination to compare GoGo ride tiers."
        />
        <Button
          testID="restart-booking-button"
          title="Select Pickup"
          onPress={() => router.replace('/(app)/book/pickup' as never)}
          style={styles.fullButton}
        />
      </View>
    );
  }

  const selectTierAtIndex = (index: number) => {
    if (estimates.length === 0) return;
    const wrapped = (index + estimates.length) % estimates.length;
    const tier = estimates[wrapped];
    if (!tier) return;
    programmaticScrollRef.current = true;
    if (scrollTimerRef.current) {
      clearTimeout(scrollTimerRef.current);
    }
    scrollTimerRef.current = setTimeout(() => {
      programmaticScrollRef.current = false;
    }, 450);
    setRideType(tier.ride_type);
    if (submitError) {
      setSubmitError(null);
    }
    if (tier.ride_type === 'gogo_share' && !hasSeenShareModalRef.current) {
      hasSeenShareModalRef.current = true;
      setShareModalVisible(true);
    }
    carouselRef.current?.scrollToIndex({
      index: wrapped,
      animated: true,
    });
  };

  const handleMomentumScrollEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    if (programmaticScrollRef.current || estimates.length === 0) return;
    const rawIndex = Math.round(
      event.nativeEvent.contentOffset.x / windowWidth,
    );
    const clampedIndex = Math.max(0, Math.min(estimates.length - 1, rawIndex));
    const swipedTier = estimates[clampedIndex];
    if (swipedTier && swipedTier.ride_type !== rideType) {
      setRideType(swipedTier.ride_type);
      if (submitError) {
        setSubmitError(null);
      }
      if (
        swipedTier.ride_type === 'gogo_share' &&
        !hasSeenShareModalRef.current
      ) {
        hasSeenShareModalRef.current = true;
        setShareModalVisible(true);
      }
    }
  };

  const handleRequestPickup = async () => {
    if (submitInFlightRef.current || submitting || !selectedEstimate) {
      return;
    }

    submitInFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    const idempotencyKey = idempotencyKeys.getOrCreate(
      BOOK_RIDE_IDEMPOTENCY_SCOPE,
    );

    try {
      const payload: CreateRidePayload = {
        ride_type: selectedEstimate.ride_type,
        pickup_address: pickup.address,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        destination_address: destination.address,
        destination_lat: destination.lat,
        destination_lng: destination.lng,
      };

      const ride = await apiFetch<RideDto>('/api/v1/rides', {
        method: 'POST',
        idempotencyKey,
        body: JSON.stringify(payload),
      });

      idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      router.replace(`/ride/${ride.id}` as never);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        const activeRideId = err.data?.active_ride_id;
        if (typeof activeRideId === 'string' && activeRideId.length > 0) {
          idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
          toast.show('You already have an active ride. Resuming it now.', 'info');
          router.replace(`/ride/${activeRideId}` as never);
          return;
        }
      }

      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not request pickup. Please try again.';
      setSubmitError(message);
    } finally {
      submitInFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const handleSchedule = () => {
    router.push('/(app)/book/schedule' as never);
  };

  const fareErrorMessage =
    error instanceof ApiClientError
      ? error.message
      : 'Unable to fetch fare estimates right now.';

  const showScheduleButton =
    selectedEstimate != null && selectedEstimate.ride_type !== 'gogo_share';

  return (
    <View style={styles.screen}>
      <View style={StyleSheet.absoluteFill}>
        <RideMap
          pickup={{ lat: pickup.lat, lng: pickup.lng }}
          destination={{ lat: destination.lat, lng: destination.lng }}
          hideLegend
        />
        <MapFadeOverlay fadeStart="54%" fadeEnd="68%" topOpacity={0.22} endOpacity={1} />
      </View>

      <FloatingRouteCard
        pickupAddress={pickup.name || pickup.address}
        destinationAddress={destination.name || destination.address}
        onBackPress={() => router.back()}
        backTestID="select-ride-back-button"
        onPickupPress={() => router.replace('/(app)/book/pickup' as never)}
        onDestinationPress={() => router.back()}
        style={[
          styles.floatingCard,
          { top: Math.max(insets.top + 12, 24) },
        ]}
      />

      <View
        style={[
          styles.bottomPanel,
          { paddingBottom: Math.max(insets.bottom + 16, 24) },
        ]}
      >
        {isLoading ? (
          <View style={styles.stateBox}>
            <StateView
              testID="fares-loading"
              mode="loading"
              title="Calculating fares..."
              description="Fetching live Lagos fare estimates."
            />
          </View>
        ) : isError ? (
          <View style={styles.stateBox}>
            <StateView
              testID="fares-error"
              mode="error"
              title="Could not load fares"
              description={fareErrorMessage}
              onRetry={() => void refetch()}
            />
          </View>
        ) : !selectedEstimate ? (
          <View style={styles.stateBox}>
            <StateView
              testID="fares-empty"
              mode="empty"
              title="No rides available"
              description="No GoGo ride options are available for this route right now."
            />
          </View>
        ) : (
          <>
            <View style={styles.dotsRow}>
              {estimates.map((tier, index) => {
                const isActive = index === selectedIndex;
                return (
                  <Pressable
                    key={tier.ride_type}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${tier.label}`}
                    onPress={() => selectTierAtIndex(index)}
                    hitSlop={10}
                    style={[styles.dot, isActive && styles.dotActive]}
                  />
                );
              })}
            </View>

            <View style={styles.carouselWrap}>
              <FlatList
                ref={carouselRef}
                data={estimates}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                keyExtractor={(item) => item.ride_type}
                onMomentumScrollEnd={handleMomentumScrollEnd}
                getItemLayout={(_, index) => ({
                  length: windowWidth,
                  offset: windowWidth * index,
                  index,
                })}
                renderItem={({ item }) => {
                  const asset = getVehicleAsset(item.ride_type);
                  return (
                    <View
                      testID={`tier-card-${item.ride_type}`}
                      style={[styles.carSlide, { width: windowWidth }]}
                    >
                      <Image
                        source={asset.source}
                        style={{ width: asset.width, height: asset.height }}
                        resizeMode="contain"
                      />
                    </View>
                  );
                }}
              />

              <Pressable
                testID="tier-prev-button"
                accessibilityRole="button"
                accessibilityLabel="Previous ride tier"
                onPress={() => selectTierAtIndex(selectedIndex - 1)}
                hitSlop={16}
                style={({ pressed }) => [
                  styles.chevronBtn,
                  styles.chevronLeft,
                  pressed && styles.pressed,
                ]}
              >
                <ChevronIcon direction="left" />
              </Pressable>

              <Pressable
                testID="tier-next-button"
                accessibilityRole="button"
                accessibilityLabel="Next ride tier"
                onPress={() => selectTierAtIndex(selectedIndex + 1)}
                hitSlop={16}
                style={({ pressed }) => [
                  styles.chevronBtn,
                  styles.chevronRight,
                  pressed && styles.pressed,
                ]}
              >
                <ChevronIcon direction="right" />
              </Pressable>
            </View>

            <View style={styles.metaFareRow}>
              <View style={styles.metaCol}>
                <View style={styles.tierNameRow}>
                  <Text style={styles.tierName}>{selectedEstimate.label}</Text>
                  {selectedEstimate.ride_type === 'gogo_share' ? (
                    <Pressable
                      testID="gogo-share-how-it-works-link"
                      accessibilityRole="button"
                      onPress={() => setShareModalVisible(true)}
                      hitSlop={8}
                    >
                      <Text style={styles.howItWorksLink}>How it works</Text>
                    </Pressable>
                  ) : null}
                </View>

                <View style={styles.statsRow}>
                  <Text style={styles.statsText}>
                    {selectedEstimate.eta_minutes} mins
                  </Text>
                  <View style={styles.seatsWrap}>
                    <PersonIcon />
                    <Text style={styles.seatsText}>
                      {selectedEstimate.seats}
                    </Text>
                  </View>
                </View>
              </View>

              <Text
                testID={`tier-fare-${selectedEstimate.ride_type}`}
                style={styles.fareText}
                numberOfLines={1}
                adjustsFontSizeToFit
              >
                {formatNaira(selectedEstimate.final_fare_kobo)}
              </Text>
            </View>

            {submitError ? (
              <View
                testID="request-pickup-error"
                accessibilityRole="alert"
                style={styles.errorBanner}
              >
                <Text style={styles.errorText}>{submitError}</Text>
              </View>
            ) : null}

            <View style={styles.actionsRow}>
              <Pressable
                testID="request-pickup-button"
                accessibilityRole="button"
                accessibilityLabel="Request Pickup"
                disabled={submitting}
                onPress={() => void handleRequestPickup()}
                style={({ pressed }) => [
                  styles.requestBtn,
                  (submitting || pressed) && styles.btnPressed,
                ]}
              >
                <Text style={styles.requestBtnText}>
                  {submitting ? 'Requesting...' : 'Request Pickup'}
                </Text>
              </Pressable>

              {showScheduleButton ? (
                <Pressable
                  testID="schedule-ride-button"
                  accessibilityRole="button"
                  accessibilityLabel="Schedule"
                  disabled={submitting}
                  onPress={handleSchedule}
                  style={({ pressed }) => [
                    styles.scheduleBtn,
                    pressed && styles.btnPressed,
                  ]}
                >
                  <Text style={styles.scheduleBtnText}>Schedule</Text>
                </Pressable>
              ) : null}
            </View>
          </>
        )}
      </View>

      <ShareHowItWorksModal
        visible={shareModalVisible}
        onClose={() => setShareModalVisible(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  guardScreen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 16,
  },
  fullButton: {
    width: '100%',
  },
  floatingCard: {
    position: 'absolute',
    left: 24,
    right: 24,
  },
  bottomPanel: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
  },
  stateBox: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  dot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: '#D9D9D9',
  },
  dotActive: {
    backgroundColor: '#000000',
  },
  carouselWrap: {
    marginTop: 18,
    height: 92,
    justifyContent: 'center',
  },
  carSlide: {
    height: 92,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronBtn: {
    position: 'absolute',
    top: 26,
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chevronLeft: {
    left: 16,
  },
  chevronRight: {
    right: 16,
  },
  pressed: {
    opacity: 0.6,
  },
  metaFareRow: {
    marginTop: 22,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  metaCol: {
    flexShrink: 1,
    gap: 8,
  },
  tierNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    flexWrap: 'wrap',
  },
  tierName: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  howItWorksLink: {
    fontFamily: tokens.fonts.regular,
    fontSize: 12,
    lineHeight: 16,
    color: '#636363',
    textDecorationLine: 'underline',
  },
  statsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  statsText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#7B7B7B',
  },
  seatsWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  personIcon: {
    width: 13,
    height: 13,
  },
  seatsText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 17,
    color: '#7B7B7B',
  },
  fareText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 26,
    lineHeight: 31,
    color: '#000000',
    flexShrink: 0,
  },
  errorBanner: {
    marginHorizontal: 24,
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.error,
  },
  actionsRow: {
    marginTop: 24,
    paddingHorizontal: 24,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  requestBtn: {
    flex: 1,
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  requestBtnText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  scheduleBtn: {
    width: 123,
    height: 48,
    borderRadius: 42,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleBtnText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#161616',
  },
  btnPressed: {
    opacity: 0.78,
  },
});
