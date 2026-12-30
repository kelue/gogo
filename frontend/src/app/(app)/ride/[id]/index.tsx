import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { DriverAvatarArt, TripCompleteArt } from '../../../../../assets/figma';
import { CancelRideModal } from '../../../../components/CancelRideModal';
import {
  RideMap,
  interpolateDriverPosition,
} from '../../../../components/RideMap';
import { RideOptionsSheet } from '../../../../components/RideOptionsSheet';
import { Button, Card, StateView, useToast } from '../../../../components/ui';
import { ApiClientError, apiFetch } from '../../../../lib/apiClient';
import { formatNaira } from '../../../../lib/currency';
import type { Coords, RideDto, RideStatus } from '../../../../lib/types';
import { tokens } from '../../../../theme/tokens';

const ACTIVE_POLLING_STATUSES: ReadonlySet<RideStatus> = new Set([
  'searching',
  'driver_on_the_way',
  'arrived',
  'on_trip',
]);

const CANCELLABLE_STATUSES: ReadonlySet<RideStatus> = new Set([
  'scheduled',
  'searching',
  'driver_on_the_way',
  'arrived',
  'on_trip',
]);

const STATUS_COPY: Record<RideStatus, { title: string; subtitle: string }> = {
  scheduled: {
    title: 'Your ride is scheduled.',
    subtitle: 'We will match you with a nearby driver shortly before pickup.',
  },
  searching: {
    title: 'Searching for a nearby driver...',
    subtitle: 'Matching you with the closest GoGo driver in Lagos.',
  },
  driver_on_the_way: {
    title: 'Driver is on the way.',
    subtitle: 'Your driver is heading toward your pickup point.',
  },
  arrived: {
    title: 'Your driver has arrived.',
    subtitle: 'Meet your driver at the pickup location.',
  },
  on_trip: {
    title: 'On the way to your destination.',
    subtitle: 'Sit back and enjoy a safe ride with GoGo.',
  },
  finished: {
    title: 'Trip complete',
    subtitle: 'You have arrived at your destination.',
  },
  cancelled: {
    title: 'Ride Cancelled.',
    subtitle: 'This ride was cancelled. Ready for another trip whenever you are.',
  },
};

const STAGE_STEPS: RideStatus[] = [
  'searching',
  'driver_on_the_way',
  'arrived',
  'on_trip',
];

function getStageProgressIndex(status: RideStatus): number {
  if (status === 'finished') {
    return STAGE_STEPS.length;
  }
  const idx = STAGE_STEPS.indexOf(status);
  return idx >= 0 ? idx : 0;
}

function BackArrowIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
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

function resolveMapDriverLocation(
  ride: RideDto,
  pickup: Coords,
  destination: Coords,
): Coords | undefined {
  if (
    ride.status === 'searching' ||
    ride.status === 'scheduled' ||
    ride.status === 'cancelled'
  ) {
    return undefined;
  }

  if (
    ride.status === 'driver_on_the_way' &&
    ride.driver?.current_lat != null &&
    ride.driver?.current_lng != null
  ) {
    return {
      lat: ride.driver.current_lat,
      lng: ride.driver.current_lng,
    };
  }

  return interpolateDriverPosition(pickup, destination, ride.status);
}

export default function ActiveRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id?: string | string[] }>();

  const rideId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [isAppActive, setIsAppActive] = useState(
    () => AppState.currentState === 'active',
  );
  const [optionsVisible, setOptionsVisible] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const cancelOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      setIsAppActive(nextState === 'active');
    });
    return () => {
      subscription.remove();
      if (cancelOpenTimerRef.current) {
        clearTimeout(cancelOpenTimerRef.current);
      }
    };
  }, []);

  const {
    data: ride,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['rides', rideId],
    enabled: Boolean(rideId),
    queryFn: () => {
      if (!rideId) {
        throw new Error('Missing ride ID');
      }
      return apiFetch<RideDto>(`/api/v1/rides/${encodeURIComponent(rideId)}`);
    },
    refetchInterval: (query) => {
      if (!isAppActive) {
        return false;
      }
      const currentStatus = query.state.data?.status;
      if (currentStatus && ACTIVE_POLLING_STATUSES.has(currentStatus)) {
        return 2000;
      }
      return false;
    },
  });

  const pickup = useMemo<Coords | null>(
    () => (ride ? { lat: ride.pickup_lat, lng: ride.pickup_lng } : null),
    [ride?.pickup_lat, ride?.pickup_lng],
  );
  const destination = useMemo<Coords | null>(
    () =>
      ride ? { lat: ride.destination_lat, lng: ride.destination_lng } : null,
    [ride?.destination_lat, ride?.destination_lng],
  );
  const driverLocation = useMemo<Coords | undefined>(() => {
    if (!ride || !pickup || !destination) {
      return undefined;
    }
    return resolveMapDriverLocation(ride, pickup, destination);
  }, [ride, pickup, destination]);

  const handleGoHome = () => {
    router.replace('/(app)' as never);
  };

  const handleOpenCancelModal = () => {
    setCancelError(null);
    if (cancelOpenTimerRef.current) {
      clearTimeout(cancelOpenTimerRef.current);
    }
    // Wait briefly so RideOptionsSheet Modal finishes dismissing on iOS before opening the next Modal.
    cancelOpenTimerRef.current = setTimeout(() => {
      cancelOpenTimerRef.current = null;
      setCancelModalVisible(true);
    }, 220);
  };

  const handleCloseCancelModal = () => {
    if (!isCancelling) {
      setCancelError(null);
      setCancelModalVisible(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!ride || isCancelling) {
      return;
    }

    setIsCancelling(true);
    setCancelError(null);

    try {
      const updated = await apiFetch<RideDto>(
        `/api/v1/rides/${encodeURIComponent(ride.id)}/cancel`,
        { method: 'POST' },
      );

      queryClient.setQueryData(['rides', rideId], updated);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      setCancelModalVisible(false);
      toast.show('Ride Cancelled.', 'info');
      router.replace('/(app)' as never);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not cancel ride. Please try again.';
      setCancelError(message);
      if (err instanceof ApiClientError && err.status === 409) {
        void refetch();
      }
    } finally {
      setIsCancelling(false);
    }
  };

  const handleReportRide = () => {
    toast.show('Ride reporting is coming in Wave 2.', 'info');
  };

  const handleAdvanceStage = async () => {
    if (!ride || isAdvancing) {
      return;
    }

    setIsAdvancing(true);
    try {
      const updated = await apiFetch<RideDto>(
        `/api/v1/dev/rides/${encodeURIComponent(ride.id)}/advance`,
        { method: 'POST' },
      );
      queryClient.setQueryData(['rides', rideId], updated);
      void queryClient.invalidateQueries({ queryKey: ['rides', 'active'] });
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not advance ride stage.';
      toast.show(message, 'error');
    } finally {
      setIsAdvancing(false);
    }
  };

  if (!rideId) {
    return (
      <SafeAreaView style={styles.stateSafeArea}>
        <StateView
          mode="error"
          title="Ride not found"
          description="No ride ID was provided."
        />
        <Button
          title="Back to Home"
          variant="secondary"
          onPress={handleGoHome}
          style={styles.stateButton}
        />
      </SafeAreaView>
    );
  }

  if (isLoading && !ride) {
    return (
      <SafeAreaView style={styles.stateSafeArea}>
        <StateView
          testID="ride-loading-state"
          mode="loading"
          title="Loading your ride..."
          description="Fetching live trip status and driver details."
        />
      </SafeAreaView>
    );
  }

  if (isError && !ride) {
    const message =
      error instanceof ApiClientError
        ? error.message
        : 'Unable to load this ride right now.';
    return (
      <SafeAreaView style={styles.stateSafeArea}>
        <StateView
          testID="ride-error-state"
          mode="error"
          title="Could not load ride"
          description={message}
          onRetry={() => void refetch()}
        />
        <Button
          title="Back to Home"
          variant="ghost"
          onPress={handleGoHome}
          style={styles.stateButton}
        />
      </SafeAreaView>
    );
  }

  if (!ride || !pickup || !destination) {
    return null;
  }

  const copy = STATUS_COPY[ride.status];
  const canCancel = CANCELLABLE_STATUSES.has(ride.status);
  const isTerminal =
    ride.status === 'finished' || ride.status === 'cancelled';
  const progressIndex = getStageProgressIndex(ride.status);
  const showDriverCard =
    Boolean(ride.driver) &&
    (ride.status === 'driver_on_the_way' ||
      ride.status === 'arrived' ||
      ride.status === 'on_trip');

  return (
    <View style={styles.screen}>
      <View style={styles.mapContainer}>
        <RideMap
          pickup={pickup}
          destination={destination}
          driverLocation={driverLocation}
          status={ride.status}
        />

        <View
          pointerEvents="box-none"
          style={[
            styles.floatingTopBar,
            { top: Math.max(insets.top + tokens.spacing.sm, tokens.spacing.lg) },
          ]}
        >
          <Pressable
            testID="ride-back-home-button"
            accessibilityRole="button"
            accessibilityLabel="Back to home"
            onPress={handleGoHome}
            style={({ pressed }) => [
              styles.floatingBackButton,
              pressed && styles.pressed,
            ]}
          >
            <BackArrowIcon />
          </Pressable>

          {__DEV__ && !isTerminal ? (
            <Pressable
              testID="dev-advance-stage-button"
              accessibilityRole="button"
              accessibilityLabel="Advance Stage"
              disabled={isAdvancing || isCancelling}
              onPress={() => void handleAdvanceStage()}
              style={({ pressed }) => [
                styles.devPill,
                (isAdvancing || isCancelling) && styles.devPillDisabled,
                pressed && !(isAdvancing || isCancelling) && styles.pressed,
              ]}
            >
              {isAdvancing ? (
                <ActivityIndicator size="small" color={tokens.colors.white} />
              ) : (
                <Text style={styles.devPillText}>Advance Stage</Text>
              )}
            </Pressable>
          ) : null}
        </View>
      </View>

      <View
        style={[
          styles.sheetCard,
          { paddingBottom: Math.max(insets.bottom + tokens.spacing.md, tokens.spacing.xl) },
        ]}
      >
        <View style={styles.sheetHandle} />

        {ride.status === 'finished' ? (
          // Task 10 upgrades this branch with the 5-star rating form & PaymentMethodSheet.
          <View testID="ride-finished-summary" style={styles.finishedContainer}>
            <TripCompleteArt width={56} height={56} />
            <Text style={styles.statusTitle}>{copy.title}</Text>
            <Text style={styles.statusSubtitleCenter}>{copy.subtitle}</Text>

            <Card
              variant="surface"
              padding={tokens.spacing.md}
              style={styles.summaryCard}
            >
              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Total fare</Text>
                <Text style={styles.summaryFare}>
                  {formatNaira(ride.final_fare_kobo)}
                </Text>
              </View>
              <View style={styles.summaryDivider} />
              <View style={styles.summaryRow}>
                <Text style={styles.summaryMeta}>
                  {ride.distance_km.toFixed(1)} km trip
                </Text>
                <View style={styles.statusPill}>
                  <Text style={styles.statusPillText}>
                    {ride.payment_status === 'paid' ? 'Paid' : 'Payment pending'}
                  </Text>
                </View>
              </View>
              {ride.driver ? (
                <>
                  <View style={styles.summaryDivider} />
                  <View style={styles.finishedDriverRow}>
                    <DriverAvatarArt width={36} height={36} />
                    <View style={styles.driverTextCol}>
                      <Text style={styles.finishedDriverName}>
                        {ride.driver.full_name}
                      </Text>
                      <Text style={styles.driverVehicle}>
                        {ride.driver.vehicle_color}{' '}
                        {ride.driver.vehicle_make_model} ·{' '}
                        {ride.driver.plate_number}
                      </Text>
                    </View>
                  </View>
                </>
              ) : null}
            </Card>

            <Button
              testID="finished-back-home-button"
              title="Back to Home"
              onPress={handleGoHome}
              style={styles.fullButton}
            />
          </View>
        ) : ride.status === 'cancelled' ? (
          <View testID="ride-cancelled-summary" style={styles.cancelledContainer}>
            <Text style={styles.statusTitle}>{copy.title}</Text>
            <Text style={styles.statusSubtitle}>{copy.subtitle}</Text>

            <View style={styles.routeBox}>
              <Text style={styles.routeLabel}>Route</Text>
              <Text style={styles.routeAddress} numberOfLines={1}>
                {ride.pickup_address}
              </Text>
              <Text style={styles.routeArrow}>↓</Text>
              <Text style={styles.routeAddress} numberOfLines={1}>
                {ride.destination_address}
              </Text>
            </View>

            <View style={styles.cancelledActions}>
              <Button
                title="Book Another Ride"
                onPress={() => router.replace('/(app)/book/pickup' as never)}
                style={styles.fullButton}
              />
              <Button
                title="Back to Home"
                variant="secondary"
                onPress={handleGoHome}
                style={styles.fullButton}
              />
            </View>
          </View>
        ) : (
          <View style={styles.activeContainer}>
            <View style={styles.progressBarRow}>
              {STAGE_STEPS.map((step, index) => (
                <View
                  key={step}
                  style={[
                    styles.progressSegment,
                    index <= progressIndex && styles.progressSegmentActive,
                  ]}
                />
              ))}
            </View>

            <View style={styles.statusHeader}>
              {ride.status === 'searching' ? (
                <ActivityIndicator
                  size="small"
                  color={tokens.colors.black}
                  style={styles.searchingSpinner}
                />
              ) : (
                <View
                  style={[
                    styles.liveDot,
                    ride.status === 'arrived' && styles.arrivedDot,
                  ]}
                />
              )}
              <View style={styles.statusTextCol}>
                <Text testID="ride-status-title" style={styles.statusTitle}>
                  {copy.title}
                </Text>
                <Text style={styles.statusSubtitle}>{copy.subtitle}</Text>
              </View>
            </View>

            {showDriverCard && ride.driver ? (
              <Card
                testID="driver-card"
                variant="outlined"
                padding={tokens.spacing.md}
                style={styles.driverCard}
              >
                <View style={styles.driverRow}>
                  <DriverAvatarArt width={48} height={48} />
                  <View style={styles.driverTextCol}>
                    <View style={styles.driverNameRow}>
                      <Text style={styles.driverName} numberOfLines={1}>
                        {ride.driver.full_name}
                      </Text>
                      <View style={styles.ratingChip}>
                        <Text style={styles.ratingText}>
                          ★ {ride.driver.rating.toFixed(1)}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.driverVehicle} numberOfLines={1}>
                      {ride.driver.vehicle_make_model} · {ride.driver.vehicle_color}
                    </Text>
                  </View>
                  <View style={styles.plateBadge}>
                    <Text style={styles.plateText}>
                      {ride.driver.plate_number}
                    </Text>
                  </View>
                </View>
              </Card>
            ) : null}

            <Card
              variant="surface"
              padding={tokens.spacing.md}
              style={styles.routeCard}
            >
              <View style={styles.routeRow}>
                <View style={styles.routePins}>
                  <View style={styles.pickupDot} />
                  <View style={styles.routeConnector} />
                  <View style={styles.destinationSquare} />
                </View>
                <View style={styles.routeAddresses}>
                  <Text style={styles.routeAddress} numberOfLines={1}>
                    {ride.pickup_address}
                  </Text>
                  <Text style={styles.routeAddress} numberOfLines={1}>
                    {ride.destination_address}
                  </Text>
                </View>
                <View style={styles.fareColumn}>
                  <Text style={styles.fareValue}>
                    {formatNaira(ride.final_fare_kobo)}
                  </Text>
                  <Text style={styles.fareMeta}>
                    {ride.distance_km.toFixed(1)} km
                  </Text>
                </View>
              </View>
            </Card>

            <Button
              testID="view-ride-options-button"
              title="View Ride Options"
              variant="secondary"
              disabled={isCancelling}
              onPress={() => setOptionsVisible(true)}
              style={styles.fullButton}
            />
          </View>
        )}
      </View>

      <RideOptionsSheet
        visible={optionsVisible}
        onClose={() => setOptionsVisible(false)}
        ride={ride}
        canCancel={canCancel}
        onCancelPress={handleOpenCancelModal}
        onReportPress={handleReportRide}
      />

      <CancelRideModal
        visible={cancelModalVisible}
        onClose={handleCloseCancelModal}
        onConfirm={() => void handleConfirmCancel()}
        loading={isCancelling}
        error={cancelError}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  stateSafeArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: tokens.colors.white,
    paddingHorizontal: tokens.spacing.xl,
    gap: tokens.spacing.md,
  },
  stateButton: {
    minWidth: 180,
  },
  mapContainer: {
    flex: 1,
    position: 'relative',
  },
  floatingTopBar: {
    position: 'absolute',
    left: tokens.spacing.lg,
    right: tokens.spacing.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  floatingBackButton: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: tokens.colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderColor: tokens.colors.border,
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.12,
    shadowRadius: 6,
    elevation: 4,
  },
  devPill: {
    minHeight: 34,
    paddingHorizontal: tokens.spacing.md,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.black,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 4,
  },
  devPillDisabled: {
    opacity: 0.6,
  },
  devPillText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.white,
  },
  pressed: {
    opacity: 0.78,
  },
  sheetCard: {
    backgroundColor: tokens.colors.white,
    borderTopLeftRadius: tokens.radii.sheet,
    borderTopRightRadius: tokens.radii.sheet,
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    borderTopWidth: 1,
    borderColor: tokens.colors.border,
    shadowColor: tokens.colors.black,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.08,
    shadowRadius: 12,
    elevation: 8,
  },
  sheetHandle: {
    alignSelf: 'center',
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.colors.border,
    marginBottom: tokens.spacing.md,
  },
  activeContainer: {
    gap: tokens.spacing.md,
  },
  progressBarRow: {
    flexDirection: 'row',
    gap: 6,
  },
  progressSegment: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    backgroundColor: tokens.colors.border,
  },
  progressSegmentActive: {
    backgroundColor: tokens.colors.black,
  },
  statusHeader: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: tokens.spacing.md,
  },
  searchingSpinner: {
    marginTop: 4,
  },
  liveDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.black,
    marginTop: 7,
  },
  arrivedDot: {
    backgroundColor: tokens.colors.success,
  },
  statusTextCol: {
    flex: 1,
    gap: 2,
  },
  statusTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
  },
  statusSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  statusSubtitleCenter: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
    textAlign: 'center',
  },
  driverCard: {
    backgroundColor: tokens.colors.white,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
  },
  driverTextCol: {
    flex: 1,
    gap: 2,
  },
  driverNameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
  },
  driverName: {
    flexShrink: 1,
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  ratingChip: {
    paddingHorizontal: 6,
    paddingVertical: 1,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.surface,
  },
  ratingText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textPrimary,
  },
  driverVehicle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  plateBadge: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: 6,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  plateText: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textPrimary,
    letterSpacing: 0.4,
  },
  routeCard: {
    borderRadius: tokens.radii.md,
  },
  routeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
  },
  routePins: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'space-between',
    paddingVertical: 3,
  },
  pickupDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.colors.black,
  },
  routeConnector: {
    width: 1.5,
    flex: 1,
    backgroundColor: tokens.colors.border,
    marginVertical: 2,
  },
  destinationSquare: {
    width: 8,
    height: 8,
    borderRadius: 2,
    backgroundColor: tokens.colors.textPrimary,
  },
  routeAddresses: {
    flex: 1,
    gap: tokens.spacing.sm,
  },
  routeAddress: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textPrimary,
  },
  fareColumn: {
    alignItems: 'flex-end',
    gap: 2,
  },
  fareValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  fareMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textSecondary,
  },
  finishedContainer: {
    alignItems: 'center',
    gap: tokens.spacing.md,
  },
  summaryCard: {
    width: '100%',
    gap: tokens.spacing.sm,
  },
  summaryRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  summaryLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textSecondary,
  },
  summaryFare: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    color: tokens.colors.textPrimary,
  },
  summaryMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
  },
  summaryDivider: {
    height: 1,
    backgroundColor: tokens.colors.border,
  },
  statusPill: {
    paddingHorizontal: tokens.spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  statusPillText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textPrimary,
  },
  finishedDriverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
  },
  finishedDriverName: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  cancelledContainer: {
    gap: tokens.spacing.md,
  },
  routeBox: {
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radii.md,
    padding: tokens.spacing.md,
    gap: 2,
  },
  routeLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textSecondary,
    marginBottom: 2,
  },
  routeArrow: {
    fontFamily: tokens.fonts.regular,
    fontSize: 12,
    color: tokens.colors.textMuted,
  },
  cancelledActions: {
    gap: tokens.spacing.sm,
  },
  fullButton: {
    width: '100%',
  },
});
