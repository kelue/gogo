import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  GogoLogo,
  HubHistoryArt,
  HubPackageArt,
  HubRideArt,
  HubTruckArt,
} from '../../../assets/figma';
import { IncomingShareBanner } from '../../components/IncomingShareBanner';
import { ShareRequestCard } from '../../components/ShareRequestCard';
import { Card, useToast } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import { formatE164ForDisplay } from '../../lib/phone';
import type {
  AcceptShareResponse,
  IncomingSharePreviewDto,
  ListIncomingSharesResponse,
  ListRidesResponse,
  RideStatus,
} from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { useBookingStore } from '../../store/bookingStore';
import { tokens } from '../../theme/tokens';

const STATUS_LABELS: Record<RideStatus, string> = {
  scheduled: 'Scheduled Ride',
  searching: 'Searching for driver',
  driver_on_the_way: 'Driver on the way',
  arrived: 'Driver arrived',
  on_trip: 'On trip',
  finished: 'Trip finished',
  cancelled: 'Cancelled',
};

export default function HomeHubScreen() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const resetBooking = useBookingStore((state) => state.reset);

  const [selectedShare, setSelectedShare] =
    useState<IncomingSharePreviewDto | null>(null);
  const [shareActionLoading, setShareActionLoading] = useState(false);

  const {
    data: activeRidesData,
    isLoading: isCheckingActiveRide,
    isError: isActiveRideError,
    refetch: refetchActiveRides,
  } = useQuery({
    queryKey: ['rides', 'active'],
    queryFn: () => apiFetch<ListRidesResponse>('/api/v1/rides?scope=active'),
  });

  const { data: incomingSharesData, refetch: refetchIncomingShares } = useQuery({
    queryKey: ['shares', 'incoming'],
    queryFn: () =>
      apiFetch<ListIncomingSharesResponse>('/api/v1/shares/incoming'),
    refetchInterval: 5000,
  });

  useFocusEffect(
    useCallback(() => {
      void refetchActiveRides();
      void refetchIncomingShares();
    }, [refetchActiveRides, refetchIncomingShares]),
  );

  const activeRide = activeRidesData?.rides[0] ?? null;
  const incomingShare = incomingSharesData?.shares[0] ?? null;

  const handleAcceptShare = async (shareId: string) => {
    if (shareActionLoading) return;
    setShareActionLoading(true);
    try {
      const res = await apiFetch<AcceptShareResponse>(
        `/api/v1/shares/${encodeURIComponent(shareId)}/accept`,
        { method: 'POST' },
      );
      setSelectedShare(null);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      void queryClient.invalidateQueries({ queryKey: ['shares'] });
      toast.show('Ride share accepted! 25% discount applied.', 'success');
      router.push(`/ride/${res.ride.id}` as never);
    } catch (err) {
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

  const userSubtitle = user?.full_name
    ? `Hi, ${user.full_name}`
    : user?.phone
      ? formatE164ForDisplay(user.phone)
      : user?.email ?? 'Lagos, Nigeria';

  const handleBookRide = () => {
    resetBooking();
    router.push('/(app)/book/pickup' as never);
  };

  const handleViewMyRides = () => {
    router.push('/my-rides' as never);
  };

  const handleComingSoon = () => {
    toast.show('Coming soon', 'info');
  };

  const handleSignOut = async () => {
    resetBooking();
    await logout();
  };

  const hubActions = [
    {
      id: 'book-ride',
      testID: 'hub-book-ride',
      title: 'Book a Ride',
      subtitle: 'Go anywhere in Lagos',
      art: <HubRideArt width={48} height={48} />,
      onPress: handleBookRide,
      comingSoon: false,
    },
    {
      id: 'my-rides',
      testID: 'hub-my-rides',
      title: 'View My Rides',
      subtitle: 'Trips & receipts',
      art: <HubHistoryArt width={48} height={48} />,
      onPress: handleViewMyRides,
      comingSoon: false,
    },
    {
      id: 'send-package',
      testID: 'hub-send-package',
      title: 'Send a Package',
      subtitle: 'Express delivery',
      art: <HubPackageArt width={48} height={48} />,
      onPress: handleComingSoon,
      comingSoon: true,
    },
    {
      id: 'moving-truck',
      testID: 'hub-moving-truck',
      title: 'Get a Moving Truck',
      subtitle: 'Large item haulage',
      art: <HubTruckArt width={48} height={48} />,
      onPress: handleComingSoon,
      comingSoon: true,
    },
  ] as const;

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <View style={styles.brandRow}>
            <GogoLogo width={40} height={40} />
            <View style={styles.brandTextCol}>
              <Text style={styles.brandTitle}>GoGo</Text>
              <Text style={styles.userLabel} numberOfLines={1}>
                {userSubtitle}
              </Text>
            </View>
          </View>

          <Pressable
            testID="sign-out-button"
            accessibilityRole="button"
            accessibilityLabel="Sign out"
            onPress={() => void handleSignOut()}
            style={({ pressed }) => [
              styles.signOutPill,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.signOutText}>Sign out</Text>
          </Pressable>
        </View>

        <View style={styles.heroSection}>
          <Text style={styles.heroTitle}>What would you like to do today?</Text>
          <Text style={styles.heroSubtitle}>
            Choose a service below to get moving across Lagos.
          </Text>
        </View>

        {isCheckingActiveRide && !activeRidesData ? (
          <View style={styles.activeCheckRow} testID="active-ride-loading">
            <ActivityIndicator size="small" color={tokens.colors.textSecondary} />
            <Text style={styles.activeCheckText}>Checking active trips...</Text>
          </View>
        ) : isActiveRideError ? (
          <Card variant="surface" padding={tokens.spacing.md} style={styles.activeErrorCard}>
            <View style={styles.activeErrorRow}>
              <Text style={styles.activeErrorText}>
                Could not check for active rides.
              </Text>
              <Pressable
                testID="active-ride-retry"
                accessibilityRole="button"
                onPress={() => void refetchActiveRides()}
              >
                <Text style={styles.retryLink}>Retry</Text>
              </Pressable>
            </View>
          </Card>
        ) : activeRide ? (
          <Pressable
            testID="active-ride-banner"
            accessibilityRole="button"
            accessibilityLabel={`Resume active ride to ${activeRide.destination_address}`}
            onPress={() => router.push(`/ride/${activeRide.id}` as never)}
            style={({ pressed }) => [
              styles.activeBanner,
              pressed && styles.activeBannerPressed,
            ]}
          >
            <View style={styles.activeBannerBadgeRow}>
              <View style={styles.liveDot} />
              <Text style={styles.activeBannerStatus}>
                {STATUS_LABELS[activeRide.status]}
              </Text>
            </View>
            <Text style={styles.activeBannerRoute} numberOfLines={1}>
              To {activeRide.destination_address}
            </Text>
            <Text style={styles.activeBannerCta}>Tap to resume ride →</Text>
          </Pressable>
        ) : null}

        {incomingShare ? (
          <IncomingShareBanner
            share={incomingShare}
            disabled={shareActionLoading}
            onViewMore={() => setSelectedShare(incomingShare)}
            onAccept={() => void handleAcceptShare(incomingShare.share_id)}
            onDecline={() => void handleDeclineShare(incomingShare.share_id)}
          />
        ) : null}

        <View style={styles.grid}>
          {hubActions.map((action) => (
            <Card
              key={action.id}
              testID={action.testID}
              accessibilityLabel={action.title}
              variant="outlined"
              padding={tokens.spacing.lg}
              onPress={action.onPress}
              style={styles.hubCard}
            >
              <View style={styles.cardTopRow}>
                {action.art}
                {action.comingSoon ? (
                  <View style={styles.soonBadge}>
                    <Text style={styles.soonBadgeText}>Soon</Text>
                  </View>
                ) : null}
              </View>
              <View style={styles.cardTextWrap}>
                <Text style={styles.cardTitle}>{action.title}</Text>
                <Text style={styles.cardSubtitle}>{action.subtitle}</Text>
              </View>
            </Card>
          ))}
        </View>
      </ScrollView>

      <ShareRequestCard
        visible={Boolean(selectedShare)}
        share={selectedShare}
        loading={shareActionLoading}
        onClose={() => setSelectedShare(null)}
        onAccept={(sid) => void handleAcceptShare(sid)}
        onDecline={(sid) => void handleDeclineShare(sid)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xxl,
    gap: tokens.spacing.xl,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  brandRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
  },
  brandTextCol: {
    flex: 1,
  },
  brandTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.textPrimary,
  },
  userLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  signOutPill: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
  },
  pressed: {
    opacity: 0.7,
  },
  signOutText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textPrimary,
  },
  heroSection: {
    gap: tokens.spacing.xs,
  },
  heroTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h1.fontSize,
    lineHeight: tokens.typography.h1.lineHeight,
    color: tokens.colors.textPrimary,
    letterSpacing: -0.4,
  },
  heroSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
  },
  activeCheckRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
    paddingVertical: tokens.spacing.xs,
  },
  activeCheckText: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
  },
  activeErrorCard: {
    borderRadius: tokens.radii.md,
  },
  activeErrorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  activeErrorText: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
  },
  retryLink: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
    textDecorationLine: 'underline',
  },
  activeBanner: {
    backgroundColor: tokens.colors.black,
    borderRadius: tokens.radii.card,
    padding: tokens.spacing.lg,
    gap: tokens.spacing.xs,
  },
  activeBannerPressed: {
    opacity: 0.9,
  },
  activeBannerBadgeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
  },
  liveDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
  },
  activeBannerStatus: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.white,
    opacity: 0.9,
  },
  activeBannerRoute: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.white,
  },
  activeBannerCta: {
    marginTop: tokens.spacing.xs,
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.white,
    textDecorationLine: 'underline',
  },
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: tokens.spacing.md,
  },
  hubCard: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 156,
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  cardTopRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  soonBadge: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: 2,
    borderRadius: tokens.radii.pill,
    backgroundColor: tokens.colors.surface,
  },
  soonBadgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    lineHeight: tokens.typography.small.lineHeight,
    color: tokens.colors.textSecondary,
  },
  cardTextWrap: {
    gap: 2,
  },
  cardTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  cardSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
});
