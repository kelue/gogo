import React, { useMemo, useRef, useState } from 'react';
import {
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import {
  VehicleBasicArt,
  VehicleLuxuryArt,
  VehicleShareArt,
} from '../../../../assets/figma';
import { ShareHowItWorksModal } from '../../../components/ShareHowItWorksModal';
import { Button, Card, StateView, useToast } from '../../../components/ui';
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

const CARD_GAP = tokens.spacing.md;

const TIER_DESCRIPTIONS: Record<RideType, string> = {
  gogo_basic: 'Affordable everyday rides across Lagos',
  gogo_luxury: 'Executive sedans with premium comfort',
  gogo_share: 'Share the route and save up to 25%',
};

function renderVehicleArt(rideType: RideType) {
  switch (rideType) {
    case 'gogo_luxury':
      return <VehicleLuxuryArt width={160} height={82} />;
    case 'gogo_share':
      return <VehicleShareArt width={160} height={82} />;
    case 'gogo_basic':
    default:
      return <VehicleBasicArt width={160} height={82} />;
  }
}

function BackArrowIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke={tokens.colors.textPrimary}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function SelectRideScreen() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const { width: windowWidth } = useWindowDimensions();

  const pickup = useBookingStore((state) => state.pickup);
  const destination = useBookingStore((state) => state.destination);
  const rideType = useBookingStore((state) => state.rideType);
  const setRideType = useBookingStore((state) => state.setRideType);

  const carouselRef = useRef<React.ComponentRef<typeof ScrollView> | null>(null);
  const submitInFlightRef = useRef(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [shareModalVisible, setShareModalVisible] = useState(false);
  const hasSeenShareModalRef = useRef(false);

  const horizontalPadding = tokens.spacing.lg;
  const cardWidth = Math.max(260, Math.min(340, windowWidth - horizontalPadding * 2 - 24));
  const snapInterval = cardWidth + CARD_GAP;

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

  const selectedEstimate: TierFareEstimate | null = useMemo(() => {
    if (estimates.length === 0) {
      return null;
    }
    return estimates.find((item) => item.ride_type === rideType) ?? estimates[0];
  }, [estimates, rideType]);

  if (!pickup || !destination) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.guardContainer}>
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
      </SafeAreaView>
    );
  }

  const handleSelectTier = (tier: TierFareEstimate, index: number) => {
    setRideType(tier.ride_type);
    if (submitError) {
      setSubmitError(null);
    }
    if (tier.ride_type === 'gogo_share' && !hasSeenShareModalRef.current) {
      hasSeenShareModalRef.current = true;
      setShareModalVisible(true);
    }
    carouselRef.current?.scrollTo({
      x: index * snapInterval,
      animated: true,
    });
  };

  const handleCarouselScrollEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    if (estimates.length === 0) {
      return;
    }
    const offsetX = event.nativeEvent.contentOffset.x;
    const rawIndex = Math.round(offsetX / snapInterval);
    const clampedIndex = Math.max(0, Math.min(estimates.length - 1, rawIndex));
    const swipedTier = estimates[clampedIndex];
    if (swipedTier && swipedTier.ride_type !== rideType) {
      setRideType(swipedTier.ride_type);
      if (submitError) {
        setSubmitError(null);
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

      // Keep the idempotency key intact on failure so retries stay idempotent.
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

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          testID="select-ride-back-button"
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <BackArrowIcon />
        </Pressable>
        <Text style={styles.headerTitle}>Choose a ride</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <Card variant="surface" padding={tokens.spacing.md} style={styles.routeCard}>
          <View style={styles.routeRow}>
            <View style={styles.routeLineColumn}>
              <View style={styles.pickupDot} />
              <View style={styles.routeConnector} />
              <View style={styles.destinationSquare} />
            </View>
            <View style={styles.routeTextColumn}>
              <Pressable
                onPress={() => router.replace('/(app)/book/pickup' as never)}
                style={styles.routeStop}
              >
                <Text style={styles.routeStopLabel}>Pickup</Text>
                <Text style={styles.routeStopAddress} numberOfLines={1}>
                  {pickup.address}
                </Text>
              </Pressable>
              <View style={styles.routeDivider} />
              <Pressable
                onPress={() => router.back()}
                style={styles.routeStop}
              >
                <Text style={styles.routeStopLabel}>Destination</Text>
                <Text style={styles.routeStopAddress} numberOfLines={1}>
                  {destination.address}
                </Text>
              </Pressable>
            </View>
          </View>

          {estimateData ? (
            <View style={styles.distanceRow}>
              <Text style={styles.distanceText}>
                Estimated distance: {estimateData.distance_km.toFixed(1)} km
              </Text>
            </View>
          ) : null}
        </Card>

        {isLoading ? (
          <StateView
            testID="fares-loading"
            mode="loading"
            title="Calculating fares..."
            description="Fetching live Lagos fare estimates for all GoGo tiers."
          />
        ) : isError ? (
          <StateView
            testID="fares-error"
            mode="error"
            title="Could not load fares"
            description={fareErrorMessage}
            onRetry={() => void refetch()}
          />
        ) : estimates.length === 0 ? (
          <StateView
            testID="fares-empty"
            mode="empty"
            title="No rides available"
            description="No GoGo ride options are available for this route right now."
          />
        ) : (
          <View style={styles.tiersSection}>
            <View style={styles.tabsRow}>
              {estimates.map((tier, index) => {
                const isSelected = tier.ride_type === selectedEstimate?.ride_type;
                return (
                  <Pressable
                    key={tier.ride_type}
                    testID={`tier-tab-${tier.ride_type}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    onPress={() => handleSelectTier(tier, index)}
                    style={[styles.tierTab, isSelected && styles.tierTabSelected]}
                  >
                    <Text
                      style={[
                        styles.tierTabText,
                        isSelected && styles.tierTabTextSelected,
                      ]}
                      numberOfLines={1}
                    >
                      {tier.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>

            <ScrollView
              ref={carouselRef}
              horizontal
              showsHorizontalScrollIndicator={false}
              decelerationRate="fast"
              snapToInterval={snapInterval}
              snapToAlignment="start"
              contentContainerStyle={styles.carouselContent}
              onMomentumScrollEnd={handleCarouselScrollEnd}
            >
              {estimates.map((tier, index) => {
                const isSelected = tier.ride_type === selectedEstimate?.ride_type;
                const seatsLabel =
                  tier.seats === 1 ? '1 seat' : `${tier.seats} seats`;

                return (
                  <Pressable
                    key={tier.ride_type}
                    testID={`tier-card-${tier.ride_type}`}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    accessibilityLabel={`${tier.label}, ${formatNaira(tier.final_fare_kobo)}, ${tier.eta_minutes} minutes away, ${seatsLabel}`}
                    onPress={() => handleSelectTier(tier, index)}
                    style={({ pressed }) => [
                      styles.tierCard,
                      { width: cardWidth },
                      isSelected && styles.tierCardSelected,
                      pressed && styles.tierCardPressed,
                    ]}
                  >
                    <View style={styles.tierCardTop}>
                      <View style={styles.tierMetaRow}>
                        <Text style={styles.tierName}>{tier.label}</Text>
                        {isSelected ? (
                          <View style={styles.selectedBadge}>
                            <Text style={styles.selectedBadgeText}>Selected</Text>
                          </View>
                        ) : null}
                      </View>
                      <Text style={styles.tierDescription}>
                        {TIER_DESCRIPTIONS[tier.ride_type]}
                      </Text>
                      {tier.ride_type === 'gogo_share' ? (
                        <Pressable
                          testID="gogo-share-how-it-works-link"
                          accessibilityRole="button"
                          onPress={() => setShareModalVisible(true)}
                          hitSlop={6}
                        >
                          <Text style={styles.howItWorksLink}>How it works</Text>
                        </Pressable>
                      ) : null}
                    </View>

                    <View style={styles.vehicleArtWrap}>
                      {renderVehicleArt(tier.ride_type)}
                    </View>

                    <View style={styles.tierCardFooter}>
                      <View style={styles.chipsRow}>
                        <View style={styles.infoChip}>
                          <Text style={styles.infoChipText}>
                            {tier.eta_minutes} min away
                          </Text>
                        </View>
                        <View style={styles.infoChip}>
                          <Text style={styles.infoChipText}>{seatsLabel}</Text>
                        </View>
                      </View>
                      <Text
                        testID={`tier-fare-${tier.ride_type}`}
                        style={styles.tierFare}
                      >
                        {formatNaira(tier.final_fare_kobo)}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </ScrollView>

            <View style={styles.dotsRow}>
              {estimates.map((tier, index) => {
                const isSelected = tier.ride_type === selectedEstimate?.ride_type;
                return (
                  <Pressable
                    key={tier.ride_type}
                    accessibilityRole="button"
                    accessibilityLabel={`Select ${tier.label}`}
                    onPress={() => handleSelectTier(tier, index)}
                    hitSlop={8}
                    style={[styles.dot, isSelected && styles.dotActive]}
                  />
                );
              })}
            </View>
          </View>
        )}
      </ScrollView>

      <View style={styles.footer}>
        {submitError ? (
          <View
            testID="request-pickup-error"
            accessibilityRole="alert"
            style={styles.errorBanner}
          >
            <Text style={styles.errorText}>{submitError}</Text>
          </View>
        ) : null}

        {selectedEstimate ? (
          <View style={styles.summaryStrip}>
            <Text style={styles.summaryLabel}>{selectedEstimate.label}</Text>
            <Text style={styles.summaryFare}>
              {formatNaira(selectedEstimate.final_fare_kobo)}
            </Text>
          </View>
        ) : null}

        <View style={styles.actionsRow}>
          <Button
            testID="schedule-ride-button"
            title="Schedule"
            variant="secondary"
            disabled={submitting}
            onPress={handleSchedule}
            style={styles.scheduleButton}
          />
          <Button
            testID="request-pickup-button"
            title="Request Pickup"
            loading={submitting}
            disabled={submitting || isLoading || isError || !selectedEstimate}
            onPress={() => void handleRequestPickup()}
            style={styles.requestButton}
          />
        </View>
      </View>
      <ShareHowItWorksModal
        visible={shareModalVisible}
        onClose={() => setShareModalVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  headerTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.textPrimary,
  },
  headerSpacer: {
    width: 40,
  },
  guardContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  fullButton: {
    width: '100%',
  },
  scrollContent: {
    paddingBottom: tokens.spacing.xl,
    gap: tokens.spacing.lg,
  },
  routeCard: {
    marginHorizontal: tokens.spacing.lg,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'stretch',
    gap: tokens.spacing.md,
  },
  routeLineColumn: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  pickupDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.black,
  },
  routeConnector: {
    width: 1.5,
    flex: 1,
    backgroundColor: tokens.colors.border,
    marginVertical: 4,
  },
  destinationSquare: {
    width: 10,
    height: 10,
    borderRadius: 2,
    backgroundColor: tokens.colors.textPrimary,
  },
  routeTextColumn: {
    flex: 1,
  },
  routeStop: {
    paddingVertical: 2,
  },
  routeStopLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.small.fontSize,
    lineHeight: tokens.typography.small.lineHeight,
    color: tokens.colors.textSecondary,
  },
  routeStopAddress: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  routeDivider: {
    height: 1,
    backgroundColor: tokens.colors.border,
    marginVertical: tokens.spacing.sm,
  },
  distanceRow: {
    marginTop: tokens.spacing.sm,
    paddingTop: tokens.spacing.sm,
    borderTopWidth: 1,
    borderTopColor: tokens.colors.border,
  },
  distanceText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
  },
  tiersSection: {
    gap: tokens.spacing.md,
  },
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: tokens.spacing.lg,
    gap: tokens.spacing.sm,
  },
  tierTab: {
    flex: 1,
    paddingVertical: tokens.spacing.sm,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    alignItems: 'center',
  },
  tierTabSelected: {
    backgroundColor: tokens.colors.black,
    borderColor: tokens.colors.black,
  },
  tierTabText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
  },
  tierTabTextSelected: {
    color: tokens.colors.white,
  },
  carouselContent: {
    paddingHorizontal: tokens.spacing.lg,
    gap: CARD_GAP,
  },
  tierCard: {
    borderRadius: tokens.radii.card,
    borderWidth: 1.5,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    padding: tokens.spacing.lg,
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  tierCardSelected: {
    borderColor: tokens.colors.black,
    backgroundColor: tokens.colors.surface,
  },
  tierCardPressed: {
    opacity: 0.9,
  },
  tierCardTop: {
    gap: tokens.spacing.xs,
  },
  tierMetaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.sm,
  },
  tierName: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
  },
  selectedBadge: {
    backgroundColor: tokens.colors.black,
    borderRadius: tokens.radii.pill,
    paddingHorizontal: tokens.spacing.sm + 2,
    paddingVertical: 3,
  },
  selectedBadgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.white,
  },
  tierDescription: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  howItWorksLink: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    color: tokens.colors.black,
    textDecorationLine: 'underline',
    marginTop: 2,
  },
  vehicleArtWrap: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: tokens.spacing.md,
  },
  tierCardFooter: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
    gap: tokens.spacing.sm,
  },
  chipsRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.spacing.xs,
    flex: 1,
  },
  infoChip: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: 4,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  infoChipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textPrimary,
  },
  tierFare: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
  },
  dotsRow: {
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: tokens.spacing.sm,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.colors.border,
  },
  dotActive: {
    width: 20,
    backgroundColor: tokens.colors.black,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.lg,
    gap: tokens.spacing.md,
  },
  errorBanner: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.error,
  },
  summaryStrip: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textSecondary,
  },
  summaryFare: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    color: tokens.colors.textPrimary,
  },
  actionsRow: {
    flexDirection: 'row',
    gap: tokens.spacing.md,
  },
  scheduleButton: {
    flex: 1,
    paddingHorizontal: tokens.spacing.md,
  },
  requestButton: {
    flex: 2,
    paddingHorizontal: tokens.spacing.md,
  },
});
