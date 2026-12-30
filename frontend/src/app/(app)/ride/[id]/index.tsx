import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Image,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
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
import { FloatingRouteCard } from '../../../../components/booking/FloatingRouteCard';
import { MapFadeOverlay } from '../../../../components/booking/MapFadeOverlay';
import { Button, StateView, useToast } from '../../../../components/ui';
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

const DRIVER_AVATAR = require('../../../../../assets/figma/booking/driver-avatar.png');
const ICON_PHONE = require('../../../../../assets/figma/booking/icon-phone.png');
const ICON_CHAT = require('../../../../../assets/figma/booking/icon-chat.png');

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

function formatCountdown(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

function BackArrowIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19L5 12L12 5"
        stroke="#000000"
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function FigmaStarIcon({ filled }: { filled: boolean }) {
  return (
    <Svg width={48} height={48} viewBox="0 0 48 48" fill="none">
      <Path
        d="M24 4.5L29.66 15.96L42.31 17.8L33.15 26.73L35.31 39.32L24 33.37L12.69 39.32L14.85 26.73L5.69 17.8L18.34 15.96L24 4.5Z"
        fill={filled ? '#C2DFAD' : '#CBCBCB'}
        stroke={filled ? '#C2DFAD' : '#CBCBCB'}
        strokeWidth={2.5}
        strokeLinejoin="round"
        strokeLinecap="round"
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

function DriverRow({
  driver,
  onCall,
  onChat,
}: {
  driver: NonNullable<RideDto['driver']>;
  onCall: () => void;
  onChat: () => void;
}) {
  return (
    <View testID="driver-card" style={styles.driverRow}>
      <View style={styles.driverIdentity}>
        <Image
          source={DRIVER_AVATAR}
          style={styles.driverAvatar}
          resizeMode="cover"
        />
        <View style={styles.driverTextCol}>
          <Text style={styles.driverName} numberOfLines={1}>
            {driver.full_name}
          </Text>
          <Text style={styles.driverMeta} numberOfLines={1}>
            {driver.vehicle_make_model} · {driver.vehicle_color}
          </Text>
          <Text style={styles.driverMeta} numberOfLines={1}>
            {driver.plate_number}
          </Text>
        </View>
      </View>

      <View style={styles.contactRow}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Call ${driver.full_name}`}
          onPress={onCall}
          hitSlop={8}
          style={({ pressed }) => [styles.contactBtn, pressed && styles.pressed]}
        >
          <Image
            source={ICON_PHONE}
            style={styles.contactIcon}
            resizeMode="contain"
          />
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Message ${driver.full_name}`}
          onPress={onChat}
          hitSlop={8}
          style={({ pressed }) => [styles.contactBtn, pressed && styles.pressed]}
        >
          <Image
            source={ICON_CHAT}
            style={styles.contactIcon}
            resizeMode="contain"
          />
        </Pressable>
      </View>
    </View>
  );
}

export default function ActiveRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{
    id?: string | string[];
    from?: string | string[];
  }>();
  const currentUser = useAuthStore((state) => state.user);

  const rideId = Array.isArray(params.id) ? params.id[0] : params.id;
  const fromParam = Array.isArray(params.from) ? params.from[0] : params.from;
  const openedFromMyRides = fromParam === 'my-rides';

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
  const [dismissedSharePrompt, setDismissedSharePrompt] = useState(false);
  const [selectedShare, setSelectedShare] =
    useState<IncomingSharePreviewDto | null>(null);
  const [shareActionLoading, setShareActionLoading] = useState(false);
  const [selectedRating, setSelectedRating] = useState<number>(0);
  const [ratingComment, setRatingComment] = useState('');
  const [isSubmittingRating, setIsSubmittingRating] = useState(false);
  const [ratingError, setRatingError] = useState<string | null>(null);
  const [paymentSheetVisible, setPaymentSheetVisible] = useState(false);
  const [paidPayment, setPaidPayment] = useState<PaymentDto | null>(null);
  const [countdownSeconds, setCountdownSeconds] = useState<number>(296);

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
    setDismissedSharePrompt(false);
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

  useEffect(() => {
    if (!ride) return;
    if (ride.status === 'driver_on_the_way') {
      setCountdownSeconds(296); // 4:56 matching Figma 36:10645
    } else if (ride.status === 'on_trip') {
      setCountdownSeconds(776); // 12:56 matching Figma 36:13953
    } else {
      return;
    }

    const timer = setInterval(() => {
      setCountdownSeconds((prev) => (prev > 0 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [ride?.status, ride?.id]);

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

  const handleBackToMyRides = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/my-rides' as never);
    }
  };

  const handleCallDriver = () => {
    toast.show('Calling driver is unavailable in demo mode.', 'info');
  };

  const handleChatDriver = () => {
    toast.show('Driver chat coming soon', 'info');
  };

  const handleOpenCancelModal = () => {
    setCancelError(null);
    if (cancelOpenTimerRef.current) {
      clearTimeout(cancelOpenTimerRef.current);
    }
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
    if (!ride || isCancelling) return;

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
    if (!ride || isAdvancing) return;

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

  const handleSubmitRating = async (silent = false) => {
    if (
      !ride ||
      selectedRating < 1 ||
      ride.rating != null ||
      ratingInFlightRef.current ||
      isSubmittingRating
    ) {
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
      if (!silent) {
        toast.show('Thanks for rating your trip!', 'success');
      }
    } catch (err) {
      if (!silent) {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Could not submit rating. Please try again.';
        setRatingError(message);
      }
    } finally {
      ratingInFlightRef.current = false;
      setIsSubmittingRating(false);
    }
  };

  const handleProceedToPayment = () => {
    if (ride && ride.rating == null && selectedRating > 0) {
      void handleSubmitRating(true);
    }
    setPaymentSheetVisible(true);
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

  const canCancel = isOwner && CANCELLABLE_STATUSES.has(ride.status);
  const isTerminal =
    ride.status === 'finished' || ride.status === 'cancelled';
  const isPaid = ride.payment_status === 'paid';
  const etaMinutesDisplay = Math.max(1, Math.ceil(countdownSeconds / 60));

  // TRIP FINISHED — Full-screen white layout matching Figma 36:1569
  if (ride.status === 'finished') {
    const activeStarValue = ride.rating ?? selectedRating;

    return (
      <SafeAreaView style={styles.finishedSafeArea} testID="ride-finished-summary">
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={styles.flex}
        >
          {openedFromMyRides ? (
            <View style={styles.finishedTopBar}>
              <Pressable
                testID="finished-back-to-rides-top"
                accessibilityRole="button"
                accessibilityLabel="Back to My Rides"
                onPress={handleBackToMyRides}
                hitSlop={10}
                style={({ pressed }) => [
                  styles.finishedBackRow,
                  pressed && styles.pressed,
                ]}
              >
                <BackArrowIcon />
                <Text style={styles.finishedBackText}>Back to My Rides</Text>
              </Pressable>
              <Text style={styles.finishedEyebrow}>Ride Details</Text>
            </View>
          ) : null}

          <ScrollView
            contentContainerStyle={[
              styles.finishedScrollContent,
              openedFromMyRides && styles.finishedScrollContentFromList,
            ]}
            showsVerticalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
          >
            {ride.driver ? (
              <DriverRow
                driver={ride.driver}
                onCall={handleCallDriver}
                onChat={handleChatDriver}
              />
            ) : null}

            <Text testID="finished-arrival-title" style={styles.finishedHeroTitle}>
              {`You have arrived\n${ride.destination_address}.`}
            </Text>

            <View style={styles.finishedDetailsList}>
              <View style={styles.detailBlock}>
                <Text style={styles.detailLabel}>Pick up Location:</Text>
                <Text style={styles.detailValue}>{ride.pickup_address}</Text>
              </View>

              <View style={styles.detailBlock}>
                <Text style={styles.detailLabel}>Destination:</Text>
                <Text style={styles.detailValue}>{ride.destination_address}</Text>
              </View>

              <View style={styles.detailBlock}>
                <Text style={styles.detailLabel}>Fee:</Text>
                <Text testID="finished-fare-value" style={styles.detailValue}>
                  {formatNaira(ride.final_fare_kobo)}
                </Text>
                {ride.discount_kobo > 0 ? (
                  <Text style={styles.discountNote}>
                    25% share discount applied (−{formatNaira(ride.discount_kobo)})
                  </Text>
                ) : null}
              </View>
            </View>

            {isOwner ? (
              <View style={styles.ratingSection}>
                <Text style={styles.ratingPrompt}>
                  {ride.rating != null
                    ? 'Thanks for rating your trip'
                    : 'How was your trip?'}
                </Text>

                <View
                  testID={
                    ride.rating != null
                      ? 'rating-submitted-view'
                      : 'rating-form-view'
                  }
                  style={styles.starsRow}
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const active = star <= activeStarValue;
                    return (
                      <Pressable
                        key={star}
                        testID={`rating-star-${star}`}
                        accessibilityRole="button"
                        accessibilityLabel={`Rate ${star} ${star === 1 ? 'star' : 'stars'}`}
                        accessibilityState={{ selected: active }}
                        disabled={ride.rating != null || isSubmittingRating}
                        onPress={() => {
                          setSelectedRating(star);
                          if (ratingError) setRatingError(null);
                        }}
                        hitSlop={4}
                        style={({ pressed }) => [
                          pressed && ride.rating == null && styles.pressed,
                        ]}
                      >
                        <FigmaStarIcon filled={active} />
                      </Pressable>
                    );
                  })}
                </View>

                {ride.rating == null && selectedRating > 0 ? (
                  <View style={styles.ratingExtraWrap}>
                    <TextInput
                      testID="rating-comment-input"
                      value={ratingComment}
                      onChangeText={setRatingComment}
                      placeholder="Add a comment (optional)"
                      placeholderTextColor="#9B9B9B"
                      editable={!isSubmittingRating}
                      maxLength={300}
                      style={styles.commentInput}
                    />
                    {ratingError ? (
                      <Text
                        testID="rating-error-banner"
                        accessibilityRole="alert"
                        style={styles.ratingErrorText}
                      >
                        {ratingError}
                      </Text>
                    ) : null}
                    <Pressable
                      testID="submit-rating-button"
                      accessibilityRole="button"
                      disabled={isSubmittingRating}
                      onPress={() => void handleSubmitRating(false)}
                      style={({ pressed }) => [
                        styles.submitRatingBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text style={styles.submitRatingText}>
                        {isSubmittingRating ? 'Submitting...' : 'Submit Rating'}
                      </Text>
                    </Pressable>
                  </View>
                ) : ride.rating_comment ? (
                  <Text style={styles.savedComment}>
                    &ldquo;{ride.rating_comment}&rdquo;
                  </Text>
                ) : null}
              </View>
            ) : null}

            {isPaid ? (
              <View testID="ride-paid-receipt" style={styles.paidReceiptBox}>
                <View style={styles.paidReceiptRow}>
                  <Text style={styles.paidReceiptTitle}>Payment Complete</Text>
                  <View style={styles.paidPill}>
                    <Text style={styles.paidPillText}>Paid</Text>
                  </View>
                </View>
                <View style={styles.paidReceiptRow}>
                  <Text style={styles.paidReceiptMeta}>Amount paid</Text>
                  <Text style={styles.paidReceiptValue}>
                    {formatNaira(
                      paidPayment?.amount_kobo ?? ride.final_fare_kobo,
                    )}
                  </Text>
                </View>
                {paidPayment ? (
                  <>
                    <View style={styles.paidReceiptRow}>
                      <Text style={styles.paidReceiptMeta}>Method</Text>
                      <Text style={styles.paidReceiptValue}>
                        {getPaymentMethodLabel(paidPayment.method)}
                      </Text>
                    </View>
                    <View style={styles.paidReceiptRow}>
                      <Text style={styles.paidReceiptMeta}>Reference</Text>
                      <Text style={styles.paidReceiptValue}>
                        {paidPayment.reference}
                      </Text>
                    </View>
                  </>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View
            style={[
              styles.finishedFooter,
              { paddingBottom: Math.max(insets.bottom + 20, 28) },
            ]}
          >
            {openedFromMyRides ? (
              !isPaid && isOwner ? (
                <>
                  <Pressable
                    testID="proceed-to-payment-button"
                    accessibilityRole="button"
                    accessibilityLabel="Proceed to Payment"
                    onPress={handleProceedToPayment}
                    style={({ pressed }) => [
                      styles.blackPillBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.blackPillText}>Proceed to Payment</Text>
                  </Pressable>
                  <Pressable
                    testID="finished-back-to-rides-button"
                    accessibilityRole="button"
                    onPress={handleBackToMyRides}
                    style={({ pressed }) => [
                      styles.backHomeLinkWrap,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.backHomeLinkText}>Back to My Rides</Text>
                  </Pressable>
                </>
              ) : (
                <>
                  <Pressable
                    testID="finished-back-to-rides-button"
                    accessibilityRole="button"
                    onPress={handleBackToMyRides}
                    style={({ pressed }) => [
                      styles.blackPillBtn,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.blackPillText}>Back to My Rides</Text>
                  </Pressable>
                  <Pressable
                    testID="finished-back-home-button"
                    accessibilityRole="button"
                    onPress={handleGoHome}
                    style={({ pressed }) => [
                      styles.backHomeLinkWrap,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text style={styles.backHomeLinkText}>Back to Home</Text>
                  </Pressable>
                </>
              )
            ) : !isPaid && isOwner ? (
              <>
                <Pressable
                  testID="proceed-to-payment-button"
                  accessibilityRole="button"
                  accessibilityLabel="Proceed to Payment"
                  onPress={handleProceedToPayment}
                  style={({ pressed }) => [
                    styles.blackPillBtn,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.blackPillText}>Proceed to Payment</Text>
                </Pressable>
                <Pressable
                  testID="finished-back-home-button"
                  accessibilityRole="button"
                  onPress={handleGoHome}
                  style={({ pressed }) => [
                    styles.backHomeLinkWrap,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.backHomeLinkText}>Back to Home</Text>
                </Pressable>
              </>
            ) : (
              <Pressable
                testID="finished-back-home-button"
                accessibilityRole="button"
                onPress={handleGoHome}
                style={({ pressed }) => [
                  styles.blackPillBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.blackPillText}>Back to Home</Text>
              </Pressable>
            )}
          </View>
        </KeyboardAvoidingView>

        <PaymentMethodSheet
          visible={paymentSheetVisible}
          onClose={() => setPaymentSheetVisible(false)}
          ride={ride}
          onPaymentSuccess={handlePaymentSuccess}
          onAlreadyPaid={() => void refetch()}
        />
      </SafeAreaView>
    );
  }

  // CANCELLED STATE
  if (ride.status === 'cancelled') {
    return (
      <SafeAreaView style={styles.finishedSafeArea} testID="ride-cancelled-summary">
        <View style={styles.cancelledContent}>
          <Text style={styles.cancelledTitle}>Ride Cancelled.</Text>
          <Text style={styles.cancelledSubtitle}>
            This ride was cancelled. Ready for another trip whenever you are.
          </Text>

          <View style={styles.finishedDetailsList}>
            <View style={styles.detailBlock}>
              <Text style={styles.detailLabel}>Pick up Location:</Text>
              <Text style={styles.detailValue}>{ride.pickup_address}</Text>
            </View>
            <View style={styles.detailBlock}>
              <Text style={styles.detailLabel}>Destination:</Text>
              <Text style={styles.detailValue}>{ride.destination_address}</Text>
            </View>
          </View>
        </View>

        <View
          style={[
            styles.finishedFooter,
            { paddingBottom: Math.max(insets.bottom + 20, 28) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => router.replace('/(app)/book/pickup' as never)}
            style={({ pressed }) => [
              styles.blackPillBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.blackPillText}>Book Another Ride</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            onPress={handleGoHome}
            style={({ pressed }) => [
              styles.whitePillBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.whitePillText}>Back to Home</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  // ACTIVE STAGES — Full-screen map with white fade gradient (Figma 36:7177 / 36:10645 / 36:12657 / 36:13953)
  const topOffset = Math.max(insets.top + 12, 24);
  const showDriverDetails =
    Boolean(ride.driver) &&
    (ride.status === 'driver_on_the_way' ||
      ride.status === 'arrived' ||
      ride.status === 'on_trip');

  return (
    <View style={styles.screen}>
      <View style={StyleSheet.absoluteFill}>
        <RideMap
          pickup={pickup}
          destination={destination}
          driverLocation={driverLocation}
          status={ride.status}
          hideLegend
        />
        <MapFadeOverlay fadeStart="48%" fadeEnd="62%" topOpacity={0.2} endOpacity={1} />
      </View>

      <View
        pointerEvents="box-none"
        style={[styles.topOverlay, { top: topOffset }]}
      >
        <FloatingRouteCard
          pickupAddress={ride.pickup_address}
          destinationAddress={ride.destination_address}
          onBackPress={handleGoHome}
          backTestID="ride-back-home-button"
        />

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
              <ActivityIndicator size="small" color="#FFFFFF" />
            ) : (
              <Text style={styles.devPillText}>Advance Stage</Text>
            )}
          </Pressable>
        ) : null}
      </View>

      {ride.status === 'driver_on_the_way' ? (
        <View pointerEvents="none" style={styles.etaPillBadge}>
          <Text style={styles.etaPillText}>{etaMinutesDisplay} min</Text>
        </View>
      ) : ride.status === 'on_trip' ? (
        <View pointerEvents="none" style={styles.etaCircleBadge}>
          <Text style={styles.etaCircleNum}>{etaMinutesDisplay}</Text>
          <Text style={styles.etaCircleUnit}>min</Text>
        </View>
      ) : null}

      <View
        style={[
          styles.activeBottomSection,
          { paddingBottom: Math.max(insets.bottom + 18, 24) },
        ]}
      >
        {ride.status === 'searching' ? (
          <>
            <Text testID="ride-status-title" style={styles.searchingHeadline}>
              {'Searching for\na nearby car...'}
            </Text>

            <Pressable
              testID="cancel-request-button"
              accessibilityRole="button"
              accessibilityLabel="Cancel Request"
              disabled={isCancelling}
              onPress={() => {
                setCancelError(null);
                setCancelModalVisible(true);
              }}
              style={({ pressed }) => [
                styles.whitePillBtn,
                styles.searchingBtnSpacing,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.whitePillText}>Cancel Request</Text>
            </Pressable>
          </>
        ) : ride.status === 'scheduled' ? (
          <>
            <Text testID="ride-status-title" style={styles.searchingHeadline}>
              {'Your ride is\nscheduled.'}
            </Text>
            <Pressable
              testID="view-ride-options-button"
              accessibilityRole="button"
              disabled={isCancelling}
              onPress={() => setOptionsVisible(true)}
              style={({ pressed }) => [
                styles.whitePillBtn,
                styles.optionsBtnSpacing,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.whitePillText}>View Ride Options</Text>
            </Pressable>
          </>
        ) : (
          <>
            {isShareRide && incomingForThisRide ? (
              <View style={styles.shareBannerWrap}>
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
              </View>
            ) : isShareRide && acceptedShare ? (
              <View testID="accepted-corider-card" style={styles.acceptedSharePill}>
                <Text style={styles.acceptedShareText}>
                  Sharing with {acceptedShare.other_rider_first_name} ★{' '}
                  {acceptedShare.other_rider_rating.toFixed(1)} · 25% off
                </Text>
              </View>
            ) : isShareRide && isOwner && !dismissedSharePrompt ? (
              <View style={styles.sharePromptBanner}>
                <Pressable
                  testID="invite-corider-button"
                  accessibilityRole="button"
                  onPress={() => setInviteModalVisible(true)}
                  style={styles.sharePromptTap}
                >
                  <Text style={styles.sharePromptText}>
                    Would you like to share this ride?
                  </Text>
                </Pressable>
                {__DEV__ ? (
                  <Pressable
                    testID="simulate-corider-button"
                    accessibilityRole="button"
                    disabled={isSimulatingCorider}
                    onPress={() => void handleSimulateCorider()}
                    style={styles.simulateChip}
                  >
                    <Text style={styles.simulateChipText}>
                      {isSimulatingCorider ? '...' : 'Simulate'}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Dismiss share prompt"
                  onPress={() => setDismissedSharePrompt(true)}
                  hitSlop={10}
                >
                  <Text style={styles.sharePromptClose}>×</Text>
                </Pressable>
              </View>
            ) : null}

            {showDriverDetails && ride.driver ? (
              <DriverRow
                driver={ride.driver}
                onCall={handleCallDriver}
                onChat={handleChatDriver}
              />
            ) : null}

            {ride.status === 'driver_on_the_way' ? (
              <Text testID="ride-status-title" style={styles.statusHeadline}>
                {'Your driver will be\nhere in '}
                <Text style={styles.statusTimerBold}>
                  {formatCountdown(countdownSeconds)}.
                </Text>
              </Text>
            ) : ride.status === 'arrived' ? (
              <Text testID="ride-status-title" style={styles.statusHeadline}>
                {'Your driver has\narrived.'}
              </Text>
            ) : (
              <Text testID="ride-status-title" style={styles.statusHeadline}>
                {'You will arrive at your\ndestination in '}
                <Text style={styles.statusTimerBold}>
                  {formatCountdown(countdownSeconds)}
                </Text>
                {'.'}
              </Text>
            )}

            <Pressable
              testID="view-ride-options-button"
              accessibilityRole="button"
              accessibilityLabel="View Ride Options"
              disabled={isCancelling}
              onPress={() => setOptionsVisible(true)}
              style={({ pressed }) => [
                styles.whitePillBtn,
                styles.optionsBtnSpacing,
                pressed && styles.pressed,
              ]}
            >
              <Text style={styles.whitePillText}>View Ride Options</Text>
            </Pressable>
          </>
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
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  flex: {
    flex: 1,
  },
  stateSafeArea: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 24,
    gap: 16,
  },
  stateButton: {
    minWidth: 180,
  },
  pressed: {
    opacity: 0.65,
  },
  topOverlay: {
    position: 'absolute',
    left: 24,
    right: 24,
  },
  devPill: {
    alignSelf: 'flex-end',
    marginTop: 8,
    minHeight: 32,
    paddingHorizontal: 14,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  devPillDisabled: {
    opacity: 0.6,
  },
  devPillText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  etaPillBadge: {
    position: 'absolute',
    right: 36,
    top: '30%',
    backgroundColor: '#000000',
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 48,
  },
  etaPillText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 13,
    lineHeight: 17,
    color: '#FFFFFF',
  },
  etaCircleBadge: {
    position: 'absolute',
    right: 32,
    top: '21%',
    width: 50,
    height: 50,
    borderRadius: 25,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  etaCircleNum: {
    fontFamily: tokens.fonts.bold,
    fontSize: 14,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  etaCircleUnit: {
    fontFamily: tokens.fonts.regular,
    fontSize: 10,
    lineHeight: 12,
    color: '#FFFFFF',
  },
  activeBottomSection: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 24,
  },
  searchingHeadline: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#000000',
  },
  searchingBtnSpacing: {
    marginTop: 32,
  },
  shareBannerWrap: {
    marginBottom: 16,
  },
  acceptedSharePill: {
    marginBottom: 16,
    backgroundColor: '#000000',
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  acceptedShareText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  sharePromptBanner: {
    marginBottom: 18,
    backgroundColor: '#000000',
    borderRadius: 12,
    paddingHorizontal: 18,
    paddingVertical: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  sharePromptTap: {
    flex: 1,
  },
  sharePromptText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#FFFFFF',
  },
  simulateChip: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 20,
    backgroundColor: '#2B2B2B',
  },
  simulateChipText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 11,
    lineHeight: 14,
    color: '#FFFFFF',
  },
  sharePromptClose: {
    fontFamily: tokens.fonts.regular,
    fontSize: 22,
    lineHeight: 22,
    color: '#FFFFFF',
    paddingHorizontal: 2,
  },
  driverRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  driverIdentity: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  driverAvatar: {
    width: 62,
    height: 62,
    borderRadius: 31,
    backgroundColor: '#EEEEEE',
  },
  driverTextCol: {
    flex: 1,
    gap: 4,
  },
  driverName: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  driverMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#8E8E8E',
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
  },
  contactBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactIcon: {
    width: 32,
    height: 32,
  },
  statusHeadline: {
    marginTop: 26,
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#5A5A5A',
  },
  statusTimerBold: {
    fontFamily: tokens.fonts.bold,
    color: '#000000',
  },
  optionsBtnSpacing: {
    marginTop: 28,
  },
  whitePillBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFEFEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  whitePillText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#161616',
  },
  blackPillBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  blackPillText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  finishedSafeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  finishedTopBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 14,
  },
  finishedBackRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  finishedBackText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  finishedEyebrow: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  finishedScrollContent: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 24,
  },
  finishedScrollContentFromList: {
    paddingTop: 8,
  },
  finishedHeroTitle: {
    marginTop: 38,
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#000000',
  },
  finishedDetailsList: {
    marginTop: 32,
    gap: 24,
  },
  detailBlock: {
    gap: 8,
  },
  detailLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  detailValue: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#000000',
  },
  discountNote: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.success,
  },
  ratingSection: {
    marginTop: 36,
  },
  ratingPrompt: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#8E8E8E',
  },
  starsRow: {
    marginTop: 18,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  ratingExtraWrap: {
    marginTop: 18,
    gap: 10,
  },
  commentInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: '#EAEAEA',
    paddingHorizontal: 14,
    paddingVertical: 10,
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#000000',
  },
  ratingErrorText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.error,
  },
  submitRatingBtn: {
    alignSelf: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 42,
    borderWidth: 1,
    borderColor: '#EFEFEF',
  },
  submitRatingText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#161616',
  },
  savedComment: {
    marginTop: 12,
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#636363',
  },
  paidReceiptBox: {
    marginTop: 28,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.success,
    backgroundColor: tokens.colors.successSurface,
    padding: 16,
    gap: 10,
  },
  paidReceiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  paidReceiptTitle: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 15,
    lineHeight: 20,
    color: '#000000',
  },
  paidPill: {
    paddingHorizontal: 10,
    paddingVertical: 3,
    borderRadius: 20,
    backgroundColor: tokens.colors.success,
  },
  paidPillText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  paidReceiptMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: '#636363',
  },
  paidReceiptValue: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
    color: '#000000',
  },
  finishedFooter: {
    paddingHorizontal: 24,
    paddingTop: 12,
    gap: 10,
  },
  backHomeLinkWrap: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  backHomeLinkText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#636363',
    textDecorationLine: 'underline',
  },
  cancelledContent: {
    flex: 1,
    paddingHorizontal: 24,
    paddingTop: 64,
  },
  cancelledTitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#000000',
  },
  cancelledSubtitle: {
    marginTop: 12,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#636363',
  },
});
