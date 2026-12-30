import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { DriverAvatarArt, TripCompleteArt } from '../../../../../assets/figma';
import { CancelRideModal } from '../../../../components/CancelRideModal';
import { IncomingShareBanner } from '../../../../components/IncomingShareBanner';
import { PaymentMethodSheet } from '../../../../components/PaymentMethodSheet';
import {
  RideMap,
  interpolateDriverPosition,
} from '../../../../components/RideMap';
import { RideOptionsSheet } from '../../../../components/RideOptionsSheet';
import { ShareInviteModal } from '../../../../components/ShareInviteModal';
import { ShareRequestCard } from '../../../../components/ShareRequestCard';
import { Button, Card, StateView, useToast } from '../../../../components/ui';
import { ApiClientError, apiFetch } from '../../../../lib/apiClient';
import { formatNaira } from '../../../../lib/currency';
import { getPaymentMethodLabel } from '../../../../lib/rideHistory';
import type {
  AcceptShareResponse,
  Coords,
  IncomingSharePreviewDto,
  ListIncomingSharesResponse,
  ListRideSharesResponse,
  PayRideResponse,
  PaymentDto,
  RateRidePayload,
  RideDto,
  RideShareDto,
  RideStatus,
} from '../../../../lib/types';
import { useAuthStore } from '../../../../store/authStore';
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

function StarIcon({ filled }: { filled: boolean }) {
  return (
    <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2.5L14.94 8.46L21.52 9.42L16.76 14.05L17.88 20.6L12 17.5L6.12 20.6L7.24 14.05L2.48 9.42L9.06 8.46L12 2.5Z"
        fill={filled ? tokens.colors.black : 'none'}
        stroke={filled ? tokens.colors.black : tokens.colors.textMuted}
        strokeWidth={1.8}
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
  const { height: windowHeight } = useWindowDimensions();
  const toast = useToast();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const currentUser = useAuthStore((state) => state.user);

  const rideId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [isAppActive, setIsAppActive] = useState(
    () => AppState.currentState === 'active',
  );
  const [optionsVisible, setOptionsVisible] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isAdvancing, setIsAdvancing] = useState(false);
  const [isSimulatingCorider, setIsSimulatingCorider] = useState(false);
  const [inviteModalVisible, setInviteModalVisible] = useState(false);
  const [selectedShare, setSelectedShare] =
    useState<IncomingSharePreviewDto | null>(null);
  const [shareActionLoading, setShareActionLoading] = useState(false);
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [ratingComment, setRatingComment] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [paymentSheetVisible, setPaymentSheetVisible] = useState(false);
  const [paidPayment, setPaidPayment] = useState<PaymentDto | null>(null);
  const ratingInFlightRef = useRef(false);
  const cancelOpenTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appStateRef = useRef(AppState.currentState);
  const rideStatusRef = useRef<RideStatus | undefined>(undefined);
  const refetchRef = useRef<() => Promise<unknown>>(() => Promise.resolve());

  useEffect(() => {
    setSelectedRating(0);
    setRatingComment('');
    setRatingError(null);
    setPaymentSheetVisible(false);
    setPaidPayment(null);
  }, [rideId]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      const prevState = appStateRef.current;
      appStateRef.current = nextState;
      const activeNow = nextState === 'active';
      setIsAppActive(activeNow);
      if (
        prevState !== 'active' &&
        activeNow &&
        rideStatusRef.current &&
        ACTIVE_POLLING_STATUSES.has(rideStatusRef.current)
      ) {
        void refetchRef.current();
      }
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

  rideStatusRef.current = ride?.status;
  refetchRef.current = refetch;

  const isShareRide = ride?.ride_type === 'gogo_share';
  const isRideActive = Boolean(
    ride && ACTIVE_POLLING_STATUSES.has(ride.status),
  );
  const isOwner = !currentUser || !ride || ride.rider_id === currentUser.id;

  const { data: rideSharesData, refetch: refetchRideShares } = useQuery({
    queryKey: ['rides', rideId, 'shares'],
    enabled: Boolean(rideId && isShareRide),
    queryFn: () =>
      apiFetch<ListRideSharesResponse>(
        `/api/v1/rides/${encodeURIComponent(rideId ?? '')}/shares`,
      ),
    refetchInterval: isAppActive && isRideActive ? 2500 : false,
  });

  const { data: incomingSharesData, refetch: refetchIncomingShares } = useQuery({
    queryKey: ['shares', 'incoming'],
    enabled: Boolean(rideId && isShareRide && isRideActive && isOwner),
    queryFn: () =>
      apiFetch<ListIncomingSharesResponse>('/api/v1/shares/incoming'),
    refetchInterval: isAppActive && isRideActive ? 2500 : false,
  });

  const acceptedShare: RideShareDto | null =
    rideSharesData?.shares.find((s) => s.status === 'accepted') ?? null;
  const incomingForThisRide: IncomingSharePreviewDto | null =
    incomingSharesData?.shares.find((s) => s.ride_id === rideId) ?? null;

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
    if (!ride) return;
    router.push(`/ride/${ride.id}/report` as never);
  };

  const handleSimulateCorider = async () => {
    if (!ride || isSimulatingCorider) return;
    setIsSimulatingCorider(true);
    try {
      await apiFetch<RideShareDto>(
        `/api/v1/dev/rides/${encodeURIComponent(ride.id)}/simulate-corider`,
        { method: 'POST' },
      );
      await Promise.all([refetchRideShares(), refetchIncomingShares()]);
      toast.show('Co-rider request simulated.', 'info');
    } catch (err) {
      toast.show(
        err instanceof ApiClientError
          ? err.message
          : 'Could not simulate co-rider.',
        'error',
      );
    } finally {
      setIsSimulatingCorider(false);
    }
  };

  const handleAcceptShare = async (shareId: string) => {
    if (shareActionLoading) return;
    setShareActionLoading(true);
    try {
      const res = await apiFetch<AcceptShareResponse>(
        `/api/v1/shares/${encodeURIComponent(shareId)}/accept`,
        { method: 'POST' },
      );
      setSelectedShare(null);
      queryClient.setQueryData(['rides', rideId], res.ride);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      toast.show('Co-rider accepted! 25% discount applied.', 'success');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setSelectedShare(null);
        void queryClient.invalidateQueries({ queryKey: ['shares'] });
        void refetch();
      }
      toast.show(
        err instanceof ApiClientError
          ? err.message
          : 'Could not accept share request.',
        'error',
      );
    } finally {
      setShareActionLoading(false);
    }
  };

  const handleDeclineShare = async (shareId: string) => {
    if (shareActionLoading) return;
    setShareActionLoading(true);
    try {
      await apiFetch(
        `/api/v1/shares/${encodeURIComponent(shareId)}/decline`,
        { method: 'POST' },
      );
      setSelectedShare(null);
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      void refetchRideShares();
      toast.show('Share request declined.', 'info');
    } catch (err) {
      toast.show(
        err instanceof ApiClientError
          ? err.message
          : 'Could not decline share request.',
        'error',
      );
    } finally {
      setShareActionLoading(false);
    }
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

  const handleSubmitRating = async () => {
    if (!ride || selectedRating < 1 || ratingInFlightRef.current || isSubmittingRating) {
      return;
    }

    ratingInFlightRef.current = true;
    setIsSubmittingRating(true);
    setRatingError(null);

    try {
      const trimmedComment = ratingComment.trim();
      const payload: RateRidePayload = {
        rating: selectedRating,
        ...(trimmedComment.length > 0 ? { comment: trimmedComment } : {}),
      };
      const updated = await apiFetch<RideDto>(
        `/api/v1/rides/${encodeURIComponent(ride.id)}/rate`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      queryClient.setQueryData(['rides', rideId], updated);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      toast.show('Thanks for rating your trip!', 'success');
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not submit rating. Please try again.';
      setRatingError(message);
    } finally {
      ratingInFlightRef.current = false;
      setIsSubmittingRating(false);
    }
  };

  const handlePaymentSuccess = (result: PayRideResponse) => {
    setPaidPayment(result.payment);
    queryClient.setQueryData(['rides', rideId], result.ride);
    void queryClient.invalidateQueries({ queryKey: ['rides'] });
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
  const canCancel = isOwner && CANCELLABLE_STATUSES.has(ride.status);
  const isTerminal =
    ride.status === 'finished' || ride.status === 'cancelled';
  const progressIndex = getStageProgressIndex(ride.status);
  const showDriverCard =
    Boolean(ride.driver) &&
    (ride.status === 'driver_on_the_way' ||
      ride.status === 'arrived' ||
      ride.status === 'on_trip');

  const isPaid = ride.payment_status === 'paid';
  const finishedSheetMaxHeight = Math.max(360, Math.round(windowHeight * 0.66));

  return (
    <KeyboardAvoidingView
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      style={styles.screen}
    >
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
          <ScrollView
            testID="ride-finished-summary"
            style={{ maxHeight: finishedSheetMaxHeight }}
            contentContainerStyle={styles.finishedContainer}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            <TripCompleteArt width={56} height={56} />
            <Text testID="finished-arrival-title" style={styles.finishedTitle}>
              You have arrived {ride.destination_address}.
            </Text>
            <Text style={styles.statusSubtitleCenter}>
              {ride.distance_km.toFixed(1)} km trip ·{' '}
              {formatNaira(ride.final_fare_kobo)}
            </Text>

            {isOwner ? (
              <Card
                variant="outlined"
                padding={tokens.spacing.md}
                style={styles.ratingCard}
              >
                {ride.rating != null ? (
                <View testID="rating-submitted-view" style={styles.ratingSubmitted}>
                  <Text style={styles.ratingPrompt}>Thanks for rating your trip</Text>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((star) => (
                      <View key={star} style={styles.starStatic}>
                        <StarIcon filled={star <= (ride.rating ?? 0)} />
                      </View>
                    ))}
                  </View>
                  {ride.rating_comment ? (
                    <Text style={styles.ratingCommentSaved}>
                      &ldquo;{ride.rating_comment}&rdquo;
                    </Text>
                  ) : null}
                </View>
              ) : (
                <View testID="rating-form-view" style={styles.ratingForm}>
                  <Text style={styles.ratingPrompt}>How was your trip?</Text>
                  <View style={styles.starsRow}>
                    {[1, 2, 3, 4, 5].map((star) => {
                      const active = star <= selectedRating;
                      return (
                        <Pressable
                          key={star}
                          testID={`rating-star-${star}`}
                          accessibilityRole="button"
                          accessibilityLabel={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                          accessibilityState={{ selected: active }}
                          disabled={isSubmittingRating}
                          onPress={() => {
                            setSelectedRating(star);
                            if (ratingError) {
                              setRatingError(null);
                            }
                          }}
                          hitSlop={6}
                          style={({ pressed }) => [
                            styles.starButton,
                            pressed && !isSubmittingRating && styles.pressed,
                          ]}
                        >
                          <StarIcon filled={active} />
                        </Pressable>
                      );
                    })}
                  </View>

                  <TextInput
                    testID="rating-comment-input"
                    value={ratingComment}
                    onChangeText={setRatingComment}
                    placeholder="Add a comment (optional)"
                    placeholderTextColor={tokens.colors.textMuted}
                    editable={!isSubmittingRating}
                    maxLength={300}
                    style={styles.commentInput}
                  />

                  {ratingError ? (
                    <View
                      testID="rating-error-banner"
                      accessibilityRole="alert"
                      style={styles.errorBanner}
                    >
                      <Text style={styles.errorBannerText}>{ratingError}</Text>
                    </View>
                  ) : null}

                    <Button
                      testID="submit-rating-button"
                      title="Submit Rating"
                      variant="secondary"
                      loading={isSubmittingRating}
                      disabled={selectedRating === 0 || isSubmittingRating}
                      onPress={() => void handleSubmitRating()}
                      style={styles.fullButton}
                    />
                  </View>
                )}
              </Card>
            ) : null}

            <Card
              variant="surface"
              padding={tokens.spacing.md}
              style={styles.summaryCard}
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
              </View>

              <View style={styles.summaryDivider} />

              <View style={styles.summaryRow}>
                <Text style={styles.summaryLabel}>Total fare</Text>
                <View style={styles.fareRightAlign}>
                  {ride.discount_kobo > 0 ? (
                    <Text style={styles.discountBadgeText}>
                      25% share discount (−{formatNaira(ride.discount_kobo)})
                    </Text>
                  ) : null}
                  <Text testID="finished-fare-value" style={styles.summaryFare}>
                    {formatNaira(ride.final_fare_kobo)}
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
                    <View style={styles.ratingChip}>
                      <Text style={styles.ratingText}>
                        ★ {ride.driver.rating.toFixed(1)}
                      </Text>
                    </View>
                  </View>
                </>
              ) : null}
            </Card>

            {isPaid ? (
              <Card
                testID="ride-paid-receipt"
                variant="outlined"
                padding={tokens.spacing.md}
                style={styles.paidReceiptCard}
              >
                <View style={styles.summaryRow}>
                  <Text style={styles.paidTitle}>Payment Complete</Text>
                  <View style={styles.paidPill}>
                    <Text style={styles.paidPillText}>Paid</Text>
                  </View>
                </View>
                <View style={styles.summaryRow}>
                  <Text style={styles.summaryMeta}>Amount paid</Text>
                  <Text style={styles.paidAmount}>
                    {formatNaira(paidPayment?.amount_kobo ?? ride.final_fare_kobo)}
                  </Text>
                </View>
                {paidPayment ? (
                  <>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryMeta}>Method</Text>
                      <Text style={styles.paidMetaValue}>
                        {getPaymentMethodLabel(paidPayment.method)}
                      </Text>
                    </View>
                    <View style={styles.summaryRow}>
                      <Text style={styles.summaryMeta}>Reference</Text>
                      <Text style={styles.paidMetaValue}>
                        {paidPayment.reference}
                      </Text>
                    </View>
                  </>
                ) : null}
              </Card>
            ) : isOwner ? (
              <Button
                testID="proceed-to-payment-button"
                title="Proceed to Payment"
                onPress={() => setPaymentSheetVisible(true)}
                style={styles.fullButton}
              />
            ) : null}

            <Button
              testID="finished-back-home-button"
              title="Back to Home"
              variant={isPaid ? 'primary' : 'secondary'}
              onPress={handleGoHome}
              style={styles.fullButton}
            />
          </ScrollView>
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
                  <Text testID="active-ride-fare" style={styles.fareValue}>
                    {formatNaira(ride.final_fare_kobo)}
                  </Text>
                  {ride.discount_kobo > 0 ? (
                    <Text testID="active-ride-discount" style={styles.discountText}>
                      −{formatNaira(ride.discount_kobo)}
                    </Text>
                  ) : null}
                  <Text style={styles.fareMeta}>
                    {ride.distance_km.toFixed(1)} km
                  </Text>
                </View>
              </View>
            </Card>

            {isShareRide && incomingForThisRide ? (
              <IncomingShareBanner
                share={incomingForThisRide}
                disabled={shareActionLoading}
                onViewMore={() => setSelectedShare(incomingForThisRide)}
                onAccept={() =>
                  void handleAcceptShare(incomingForThisRide.share_id)
                }
                onDecline={() =>
                  void handleDeclineShare(incomingForThisRide.share_id)
                }
              />
            ) : null}

            {isShareRide && acceptedShare ? (
              <View testID="accepted-corider-card" style={styles.coriderCard}>
                <Text style={styles.coriderTitle}>
                  Sharing with {acceptedShare.other_rider_first_name} ★{' '}
                  {acceptedShare.other_rider_rating.toFixed(1)}
                </Text>
                <Text style={styles.coriderSubtitle}>
                  25% co-rider discount applied
                </Text>
              </View>
            ) : isShareRide && isOwner && !incomingForThisRide ? (
              <View style={styles.shareActionsRow}>
                <Button
                  testID="invite-corider-button"
                  title="Invite Co-Rider"
                  variant="secondary"
                  onPress={() => setInviteModalVisible(true)}
                  style={styles.shareActionBtn}
                />
                {__DEV__ ? (
                  <Button
                    testID="simulate-corider-button"
                    title="Simulate Co-Rider"
                    loading={isSimulatingCorider}
                    disabled={isSimulatingCorider}
                    onPress={() => void handleSimulateCorider()}
                    style={styles.shareActionBtn}
                  />
                ) : null}
              </View>
            ) : null}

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

      <PaymentMethodSheet
        visible={paymentSheetVisible}
        onClose={() => setPaymentSheetVisible(false)}
        ride={ride}
        onPaymentSuccess={handlePaymentSuccess}
        onAlreadyPaid={() => void refetch()}
      />

      <ShareRequestCard
        visible={Boolean(selectedShare)}
        share={selectedShare}
        loading={shareActionLoading}
        onClose={() => setSelectedShare(null)}
        onAccept={(sid) => void handleAcceptShare(sid)}
        onDecline={(sid) => void handleDeclineShare(sid)}
      />

      <ShareInviteModal
        visible={inviteModalVisible}
        rideId={ride.id}
        onClose={() => setInviteModalVisible(false)}
        onInvited={() => {
          void refetchRideShares();
        }}
      />
    </KeyboardAvoidingView>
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
  fareRightAlign: {
    alignItems: 'flex-end',
    gap: 2,
  },
  discountBadgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    color: tokens.colors.success,
  },
  discountText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    color: tokens.colors.success,
  },
  coriderCard: {
    backgroundColor: tokens.colors.successSurface,
    borderRadius: tokens.radii.md,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm + 2,
    gap: 2,
  },
  coriderTitle: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.success,
  },
  coriderSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 12,
    color: tokens.colors.success,
  },
  shareActionsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  shareActionBtn: {
    flex: 1,
    paddingHorizontal: 10,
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
    paddingBottom: tokens.spacing.xs,
  },
  finishedTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    lineHeight: tokens.typography.h2.lineHeight,
    color: tokens.colors.textPrimary,
    textAlign: 'center',
  },
  ratingCard: {
    width: '100%',
  },
  ratingForm: {
    gap: tokens.spacing.md,
    alignItems: 'center',
  },
  ratingSubmitted: {
    gap: tokens.spacing.sm,
    alignItems: 'center',
  },
  ratingPrompt: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  starsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: tokens.spacing.sm,
  },
  starButton: {
    padding: tokens.spacing.xs,
  },
  starStatic: {
    padding: 2,
  },
  commentInput: {
    width: '100%',
    minHeight: 44,
    borderRadius: tokens.radii.md,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
  },
  ratingCommentSaved: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
    textAlign: 'center',
  },
  errorBanner: {
    width: '100%',
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorBannerText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.error,
  },
  paidReceiptCard: {
    width: '100%',
    gap: tokens.spacing.sm,
    borderColor: tokens.colors.success,
    backgroundColor: tokens.colors.successSurface,
  },
  paidTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  paidPill: {
    paddingHorizontal: tokens.spacing.sm + 2,
    paddingVertical: 3,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.success,
  },
  paidPillText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.white,
  },
  paidAmount: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  paidMetaValue: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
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
