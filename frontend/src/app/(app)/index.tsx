import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Image,
  Modal,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { IncomingShareBanner } from '../../components/IncomingShareBanner';
import { RideMap } from '../../components/RideMap';
import { ShareRequestCard } from '../../components/ShareRequestCard';
import { MapFadeOverlay } from '../../components/booking/MapFadeOverlay';
import { useToast } from '../../components/ui';
import { ApiClientError, apiFetch, resolveApiBaseUrl } from '../../lib/apiClient';
import { getUserInitials } from '../../lib/avatarUpload';
import { formatE164ForDisplay } from '../../lib/phone';
import type {
  AcceptShareResponse,
  IncomingSharePreviewDto,
  ListIncomingSharesResponse,
  ListRidesResponse,
  RideStatus,
} from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import {
  CURRENT_LOCATION_LAGOS,
  useBookingStore,
} from '../../store/bookingStore';
import { tokens } from '../../theme/tokens';

const ICON_CAR = require('../../../assets/figma/booking/icon-car.png');
const ICON_PACKAGE = require('../../../assets/figma/booking/icon-package.png');
const ICON_TRUCK = require('../../../assets/figma/booking/icon-truck.png');
const ICON_HISTORY = require('../../../assets/figma/booking/icon-history.png');

const STATUS_LABELS: Record<RideStatus, string> = {
  scheduled: 'Scheduled Ride',
  searching: 'Searching for driver',
  driver_on_the_way: 'Driver on the way',
  arrived: 'Driver arrived',
  on_trip: 'On trip',
  finished: 'Trip finished',
  cancelled: 'Cancelled',
};

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Morning';
  if (hour < 17) return 'Afternoon';
  return 'Evening';
}

function PlusIcon({ rotated }: { rotated?: boolean }) {
  return (
    <View style={rotated ? styles.rotated : undefined}>
      <Svg width={32} height={32} viewBox="0 0 32 32" fill="none">
        <Path
          d="M16 5V27M5 16H27"
          stroke="#FFFFFF"
          strokeWidth={2.2}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
}

export default function HomeHubScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();
  const user = useAuthStore((state) => state.user);
  const logout = useAuthStore((state) => state.logout);
  const resetBooking = useBookingStore((state) => state.reset);

  const [menuOpen, setMenuOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [avatarLoadError, setAvatarLoadError] = useState(false);
  const [selectedShare, setSelectedShare] =
    useState<IncomingSharePreviewDto | null>(null);
  const [shareActionLoading, setShareActionLoading] = useState(false);

  const { data: activeRidesData, refetch: refetchActiveRides } = useQuery({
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

  const firstName = useMemo(() => {
    const trimmed = user?.full_name?.trim();
    if (!trimmed) return 'there';
    return trimmed.split(/\s+/)[0] || 'there';
  }, [user?.full_name]);

  const avatarUri = useMemo(() => {
    const url = user?.avatar_url?.trim();
    if (!url) return null;
    if (url.startsWith('http://') || url.startsWith('https://')) {
      return url;
    }
    return `${resolveApiBaseUrl()}${url.startsWith('/') ? '' : '/'}${url}`;
  }, [user?.avatar_url]);

  useEffect(() => {
    setAvatarLoadError(false);
  }, [avatarUri]);

  const userInitials = useMemo(
    () => getUserInitials(user?.full_name),
    [user?.full_name],
  );

  const userIdentifier = user?.phone
    ? formatE164ForDisplay(user.phone)
    : user?.email ?? 'Lagos, Nigeria';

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

  const handleBookRide = () => {
    setMenuOpen(false);
    resetBooking();
    router.push('/(app)/book/pickup' as never);
  };

  const handleViewMyRides = () => {
    setMenuOpen(false);
    router.push('/my-rides' as never);
  };

  const handleComingSoon = () => {
    toast.show('Coming soon', 'info');
  };

  const handleSignOut = async () => {
    setProfileOpen(false);
    setMenuOpen(false);
    resetBooking();
    await logout();
  };

  const menuActions = [
    {
      id: 'book-ride',
      testID: 'hub-book-ride',
      title: 'Book a Ride',
      icon: ICON_CAR,
      onPress: handleBookRide,
    },
    {
      id: 'send-package',
      testID: 'hub-send-package',
      title: 'Send a Package',
      icon: ICON_PACKAGE,
      onPress: handleComingSoon,
    },
    {
      id: 'moving-truck',
      testID: 'hub-moving-truck',
      title: 'Get a Moving Truck',
      icon: ICON_TRUCK,
      onPress: handleComingSoon,
    },
    {
      id: 'my-rides',
      testID: 'hub-my-rides',
      title: 'View My Rides',
      icon: ICON_HISTORY,
      onPress: handleViewMyRides,
    },
  ] as const;

  const fabBottom = Math.max(insets.bottom + 36, 44);

  return (
    <View style={styles.screen}>
      {/* Default State — Home Map (Figma 36:3807) */}
      <View style={StyleSheet.absoluteFill}>
        <RideMap pickup={CURRENT_LOCATION_LAGOS} hideLegend />
        <MapFadeOverlay fadeStart="58%" fadeEnd="82%" topOpacity={0.18} topFade endOpacity={0.96} />
      </View>

      <View
        style={[
          styles.topOverlay,
          { paddingTop: Math.max(insets.top + 14, 24) },
        ]}
        pointerEvents="box-none"
      >
        <View style={styles.topBar}>
          <View style={styles.locationCol}>
            <Text style={styles.locationLabel}>You’re at:</Text>
            <Text style={styles.locationValue}>Adeola Odeku St.</Text>
          </View>

          <Pressable
            testID="home-avatar-button"
            accessibilityRole="button"
            accessibilityLabel="Account and sign out"
            onPress={() => setProfileOpen(true)}
            style={({ pressed }) => [
              styles.avatarBtn,
              pressed && styles.pressed,
            ]}
          >
            {avatarUri && !avatarLoadError ? (
              <Image
                source={{ uri: avatarUri }}
                style={styles.avatarImage}
                resizeMode="cover"
                onError={() => setAvatarLoadError(true)}
              />
            ) : (
              <View
                testID="home-avatar-initials"
                style={styles.avatarInitialsCircle}
              >
                <Text style={styles.avatarInitialsText}>{userInitials}</Text>
              </View>
            )}
          </Pressable>
        </View>

        {activeRide ? (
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
            <View style={styles.activeBannerTopRow}>
              <View style={styles.activeDot} />
              <Text style={styles.activeStatusText}>
                {STATUS_LABELS[activeRide.status]}
              </Text>
              <Text style={styles.activeResumeText}>Resume →</Text>
            </View>
            <Text style={styles.activeRouteText} numberOfLines={1}>
              To {activeRide.destination_address}
            </Text>
          </Pressable>
        ) : null}

        {incomingShare ? (
          <View style={styles.bannerSpacing}>
            <IncomingShareBanner
              share={incomingShare}
              disabled={shareActionLoading}
              onViewMore={() => setSelectedShare(incomingShare)}
              onAccept={() => void handleAcceptShare(incomingShare.share_id)}
              onDecline={() => void handleDeclineShare(incomingShare.share_id)}
            />
          </View>
        ) : null}
      </View>

      <View
        style={[styles.bottomRow, { bottom: fabBottom }]}
        pointerEvents="box-none"
      >
        <View style={styles.heroTextCol}>
          <Text style={styles.greetingText}>
            {getGreeting()}, {firstName}
          </Text>
          <Text style={styles.heroHeadline}>
            {'What would\nyou like to do\ntoday?'}
          </Text>
        </View>

        <Pressable
          testID="home-open-menu-button"
          accessibilityRole="button"
          accessibilityLabel="Open actions"
          onPress={() => setMenuOpen(true)}
          style={({ pressed }) => [styles.fab, pressed && styles.fabPressed]}
        >
          <PlusIcon />
        </Pressable>
      </View>

      {/* Expanded State — Action Menu (Figma 36:1907) */}
      {menuOpen ? (
        <View style={styles.menuOverlay}>
          <Text
            style={[
              styles.menuPrompt,
              { top: Math.max(insets.top + 28, 44) },
            ]}
          >
            What would you like to do today?
          </Text>

          <View style={[styles.menuList, { bottom: fabBottom + 112 }]}>
            {menuActions.map((action) => (
              <Pressable
                key={action.id}
                testID={action.testID}
                accessibilityRole="button"
                accessibilityLabel={action.title}
                onPress={action.onPress}
                style={({ pressed }) => [
                  styles.menuRow,
                  pressed && styles.pressed,
                ]}
              >
                <Image
                  source={action.icon}
                  style={styles.menuIcon}
                  resizeMode="contain"
                />
                <Text style={styles.menuLabel}>{action.title}</Text>
              </Pressable>
            ))}
          </View>

          <Pressable
            testID="home-close-menu-button"
            accessibilityRole="button"
            accessibilityLabel="Close actions"
            onPress={() => setMenuOpen(false)}
            style={({ pressed }) => [
              styles.menuCloseFab,
              { bottom: fabBottom },
              pressed && styles.fabPressed,
            ]}
          >
            <PlusIcon rotated />
          </Pressable>
        </View>
      ) : null}

      {/* Profile / Sign Out Modal */}
      <Modal
        visible={profileOpen}
        transparent
        animationType="fade"
        onRequestClose={() => setProfileOpen(false)}
      >
        <View style={styles.profileBackdropWrap}>
          <Pressable
            accessibilityLabel="Close profile modal"
            onPress={() => setProfileOpen(false)}
            style={styles.profileBackdrop}
          />
          <View style={styles.profileCard}>
            {avatarUri && !avatarLoadError ? (
              <Image
                source={{ uri: avatarUri }}
                style={styles.profileAvatarLarge}
                resizeMode="cover"
                onError={() => setAvatarLoadError(true)}
              />
            ) : (
              <View
                testID="profile-avatar-initials"
                style={styles.profileAvatarInitials}
              >
                <Text style={styles.profileAvatarInitialsText}>
                  {userInitials}
                </Text>
              </View>
            )}
            <Text style={styles.profileName}>
              {user?.full_name?.trim() || 'GoGo Rider'}
            </Text>
            <Text style={styles.profileSub}>{userIdentifier}</Text>

            <View style={styles.profileActions}>
              <Pressable
                testID="sign-out-button"
                accessibilityRole="button"
                accessibilityLabel="Sign out"
                onPress={() => void handleSignOut()}
                style={({ pressed }) => [
                  styles.profilePrimaryBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.profilePrimaryText}>Sign out</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close"
                onPress={() => setProfileOpen(false)}
                style={({ pressed }) => [
                  styles.profileSecondaryBtn,
                  pressed && styles.pressed,
                ]}
              >
                <Text style={styles.profileSecondaryText}>Close</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>

      <ShareRequestCard
        visible={Boolean(selectedShare)}
        share={selectedShare}
        loading={shareActionLoading}
        onClose={() => setSelectedShare(null)}
        onAccept={(sid) => void handleAcceptShare(sid)}
        onDecline={(sid) => void handleDeclineShare(sid)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  screen: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  topOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    paddingHorizontal: 24,
    gap: 12,
  },
  topBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  locationCol: {
    gap: 4,
  },
  locationLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  locationValue: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  avatarBtn: {
    width: 37,
    height: 37,
    borderRadius: 18.5,
    overflow: 'hidden',
    backgroundColor: '#EEEEEE',
  },
  avatarImage: {
    width: 37,
    height: 37,
  },
  avatarInitialsCircle: {
    width: 37,
    height: 37,
    borderRadius: 18.5,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitialsText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 13,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  activeBanner: {
    backgroundColor: '#000000',
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 12,
    gap: 4,
  },
  activeBannerPressed: {
    opacity: 0.9,
  },
  activeBannerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  activeDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: '#22C55E',
  },
  activeStatusText: {
    flex: 1,
    fontFamily: tokens.fonts.medium,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  activeResumeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 12,
    lineHeight: 16,
    color: '#FFFFFF',
  },
  activeRouteText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 19,
    color: '#E5E5E5',
  },
  bannerSpacing: {
    marginTop: 4,
  },
  bottomRow: {
    position: 'absolute',
    left: 24,
    right: 24,
    flexDirection: 'row',
    alignItems: 'flex-end',
    justifyContent: 'space-between',
  },
  heroTextCol: {
    flex: 1,
    paddingRight: 16,
  },
  greetingText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
    marginBottom: 10,
  },
  heroHeadline: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#000000',
  },
  fab: {
    width: 79,
    height: 79,
    borderRadius: 39.5,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  fabPressed: {
    opacity: 0.85,
  },
  rotated: {
    transform: [{ rotate: '45deg' }],
  },
  pressed: {
    opacity: 0.65,
  },
  menuOverlay: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    zIndex: 50,
    elevation: 20,
    backgroundColor: '#FFFFFF',
  },
  menuPrompt: {
    position: 'absolute',
    left: 24,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  menuList: {
    position: 'absolute',
    left: 24,
    right: 24,
    gap: 36,
  },
  menuRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  menuIcon: {
    width: 32,
    height: 32,
  },
  menuLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
    color: '#000000',
  },
  menuCloseFab: {
    position: 'absolute',
    right: 24,
    width: 79,
    height: 79,
    borderRadius: 39.5,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileBackdropWrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 24,
  },
  profileBackdrop: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: 'rgba(0, 0, 0, 0.38)',
  },
  profileCard: {
    width: '100%',
    maxWidth: 320,
    borderRadius: 27,
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 28,
    paddingTop: 32,
    paddingBottom: 24,
    alignItems: 'center',
    gap: 8,
  },
  profileAvatarLarge: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#EEEEEE',
    marginBottom: 4,
  },
  profileAvatarInitials: {
    width: 64,
    height: 64,
    borderRadius: 32,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 4,
  },
  profileAvatarInitialsText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 22,
    lineHeight: 26,
    color: '#FFFFFF',
  },
  profileName: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 20,
    lineHeight: 26,
    color: '#000000',
    textAlign: 'center',
  },
  profileSub: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#636363',
    textAlign: 'center',
  },
  profileActions: {
    width: '100%',
    marginTop: 20,
    gap: 8,
  },
  profilePrimaryBtn: {
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profilePrimaryText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  profileSecondaryBtn: {
    height: 48,
    borderRadius: 42,
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#EFEFEF',
    alignItems: 'center',
    justifyContent: 'center',
  },
  profileSecondaryText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#161616',
  },
});
