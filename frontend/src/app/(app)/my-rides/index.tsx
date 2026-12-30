import React, { useCallback, useMemo, useState } from 'react';
import {
  Pressable,
  RefreshControl,
  SectionList,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { EmptyRidesArt } from '../../../../assets/figma';
import { Button, Card, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch } from '../../../lib/apiClient';
import { formatNaira } from '../../../lib/currency';
import {
  formatRideDateTime,
  getRideTypeLabel,
  groupRidesByMonth,
  type RideMonthSection,
} from '../../../lib/rideHistory';
import { formatScheduleDateTime } from '../../../components/ScheduleConfirmSheet';
import type { ListRidesResponse, RideDto } from '../../../lib/types';
import { useBookingStore } from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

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

export default function MyRidesScreen() {
  const router = useRouter();
  const toast = useToast();
  const [isManualRefreshing, setIsManualRefreshing] = useState(false);

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['rides', 'history'],
    queryFn: () => apiFetch<ListRidesResponse>('/api/v1/rides?scope=history'),
  });

  const {
    data: scheduledData,
    refetch: refetchScheduled,
  } = useQuery({
    queryKey: ['rides', 'scheduled'],
    queryFn: () => apiFetch<ListRidesResponse>('/api/v1/rides?scope=scheduled'),
  });

  useFocusEffect(
    useCallback(() => {
      void refetch();
      void refetchScheduled();
    }, [refetch, refetchScheduled]),
  );

  const handleManualRefresh = useCallback(async () => {
    setIsManualRefreshing(true);
    try {
      const [result] = await Promise.all([refetch(), refetchScheduled()]);
      if (result.isError) {
        const msg =
          result.error instanceof ApiClientError
            ? result.error.message
            : 'Could not refresh rides. Showing saved history.';
        toast.show(msg, 'error');
      }
    } finally {
      setIsManualRefreshing(false);
    }
  }, [refetch, refetchScheduled, toast]);

  const scheduledRides = scheduledData?.rides ?? [];
  const rides = data?.rides ?? [];
  const sections = useMemo<RideMonthSection[]>(
    () => groupRidesByMonth(rides),
    [rides],
  );

  const handleOpenRide = (ride: RideDto) => {
    if (ride.status === 'finished') {
      router.push(`/ride/${ride.id}` as never);
    }
  };

  const renderRideItem = ({ item: ride }: { item: RideDto }) => {
    const isCancelled = ride.status === 'cancelled';
    const isPaid = ride.payment_status === 'paid';
    const displayFare = isCancelled
      ? formatNaira(0)
      : formatNaira(ride.final_fare_kobo);
    const dateTimeLabel = formatRideDateTime(ride.created_at);

    return (
      <Card
        testID={`history-ride-card-${ride.id}`}
        variant="outlined"
        padding={tokens.spacing.md}
        onPress={isCancelled ? undefined : () => handleOpenRide(ride)}
        accessibilityLabel={
          isCancelled
            ? `Ride Cancelled, ${ride.destination_address}, ${displayFare}`
            : `${ride.destination_address}, ${displayFare}`
        }
        style={styles.rideCard}
      >
        <View style={styles.rideHeaderRow}>
          <View style={styles.rideTitleCol}>
            {isCancelled ? (
              <Text testID={`ride-cancelled-label-${ride.id}`} style={styles.cancelledTitle}>
                Ride Cancelled
              </Text>
            ) : (
              <Text style={styles.destinationTitle} numberOfLines={1}>
                {ride.destination_address}
              </Text>
            )}
            <Text style={styles.rideMeta} numberOfLines={1}>
              {dateTimeLabel} · {getRideTypeLabel(ride.ride_type)}
            </Text>
          </View>

          <View style={styles.fareCol}>
            <Text
              testID={`history-ride-fare-${ride.id}`}
              style={[styles.fareText, isCancelled && styles.cancelledFareText]}
            >
              {displayFare}
            </Text>
            {isCancelled ? (
              <View style={[styles.badge, styles.cancelledBadge]}>
                <Text style={styles.cancelledBadgeText}>Cancelled</Text>
              </View>
            ) : (
              <View
                style={[
                  styles.badge,
                  isPaid ? styles.paidBadge : styles.unpaidBadge,
                ]}
              >
                <Text
                  style={[
                    styles.badgeText,
                    isPaid ? styles.paidBadgeText : styles.unpaidBadgeText,
                  ]}
                >
                  {isPaid ? 'Paid' : 'Unpaid'}
                </Text>
              </View>
            )}
          </View>
        </View>

        <View style={styles.routeSummary}>
          <View style={styles.routePins}>
            <View style={styles.pickupDot} />
            <View style={styles.routeLine} />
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
          {!isCancelled && ride.rating != null ? (
            <Text style={styles.ratingBadge}>★ {ride.rating}</Text>
          ) : null}
        </View>
      </Card>
    );
  };

  const errorMessage =
    error instanceof ApiClientError
      ? error.message
      : 'Unable to load your ride history right now.';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          testID="my-rides-back-button"
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <BackArrowIcon />
        </Pressable>
        <Text style={styles.headerTitle}>My Rides</Text>
        <View style={styles.headerSpacer} />
      </View>

      {isLoading && !data ? (
        <View style={styles.centeredState}>
          <StateView
            testID="my-rides-loading"
            mode="loading"
            title="Loading your rides..."
            description="Fetching your completed and cancelled trips."
          />
        </View>
      ) : isError && !data ? (
        <View style={styles.centeredState}>
          <StateView
            testID="my-rides-error"
            mode="error"
            title="Could not load rides"
            description={errorMessage}
            onRetry={() => void refetch()}
          />
        </View>
      ) : sections.length === 0 && scheduledRides.length === 0 ? (
        <View style={styles.centeredState}>
          <StateView
            testID="my-rides-empty"
            mode="empty"
            title="No rides yet"
            description="Your completed and cancelled trips in Lagos will appear here."
            illustration={<EmptyRidesArt width={96} height={96} />}
          />
          <Button
            testID="my-rides-book-button"
            title="Book a Ride"
            onPress={() => {
              useBookingStore.getState().reset();
              router.push('/(app)/book/pickup' as never);
            }}
            style={styles.emptyActionButton}
          />
        </View>
      ) : (
        <SectionList
          testID="my-rides-list"
          sections={sections}
          keyExtractor={(item) => item.id}
          renderItem={renderRideItem}
          renderSectionHeader={({ section }) => (
            <Text style={styles.sectionHeader}>{section.title}</Text>
          )}
          stickySectionHeadersEnabled={false}
          ListHeaderComponent={
            scheduledRides.length > 0 ? (
              <View style={styles.scheduledSection}>
                <Text style={styles.scheduledHeading}>Scheduled Rides</Text>
                {scheduledRides.map((ride) => (
                  <Pressable
                    key={ride.id}
                    testID={`scheduled-ride-card-${ride.id}`}
                    accessibilityRole="button"
                    onPress={() => router.push(`/my-rides/${ride.id}` as never)}
                    style={({ pressed }) => [
                      styles.scheduledCard,
                      pressed && styles.pressed,
                    ]}
                  >
                    <View style={styles.scheduledTextCol}>
                      <Text style={styles.scheduledDest} numberOfLines={1}>
                        {ride.destination_address}
                      </Text>
                      <Text style={styles.scheduledTime}>
                        {ride.scheduled_for
                          ? formatScheduleDateTime(new Date(ride.scheduled_for))
                          : formatRideDateTime(ride.created_at)}
                      </Text>
                    </View>
                    <Text style={styles.scheduledFare}>
                      {formatNaira(ride.final_fare_kobo)}
                    </Text>
                  </Pressable>
                ))}
              </View>
            ) : undefined
          }
          contentContainerStyle={styles.listContent}
          SectionSeparatorComponent={() => <View style={styles.sectionSpacer} />}
          ItemSeparatorComponent={() => <View style={styles.itemSpacer} />}
          refreshControl={
            <RefreshControl
              refreshing={isManualRefreshing}
              onRefresh={() => void handleManualRefresh()}
              tintColor={tokens.colors.black}
            />
          }
          showsVerticalScrollIndicator={false}
        />
      )}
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
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.border,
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
  centeredState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  emptyActionButton: {
    minWidth: 180,
  },
  listContent: {
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.xxl,
  },
  sectionHeader: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
    marginBottom: tokens.spacing.sm,
  },
  sectionSpacer: {
    height: tokens.spacing.md,
  },
  itemSpacer: {
    height: tokens.spacing.sm,
  },
  rideCard: {
    gap: tokens.spacing.md,
  },
  rideHeaderRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  rideTitleCol: {
    flex: 1,
    gap: 2,
  },
  destinationTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  cancelledTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.error,
  },
  rideMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  fareCol: {
    alignItems: 'flex-end',
    gap: 4,
  },
  fareText: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  cancelledFareText: {
    color: tokens.colors.textSecondary,
  },
  badge: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: 2,
    borderRadius: tokens.radii.pill,
  },
  cancelledBadge: {
    backgroundColor: tokens.colors.errorSurface,
  },
  cancelledBadgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.error,
  },
  paidBadge: {
    backgroundColor: tokens.colors.successSurface,
  },
  unpaidBadge: {
    backgroundColor: tokens.colors.surface,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  badgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
  },
  paidBadgeText: {
    color: tokens.colors.success,
  },
  unpaidBadgeText: {
    color: tokens.colors.textSecondary,
  },
  routeSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
    backgroundColor: tokens.colors.surface,
    borderRadius: tokens.radii.md,
    padding: tokens.spacing.sm + 2,
  },
  routePins: {
    alignItems: 'center',
    height: 30,
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  pickupDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: tokens.colors.black,
  },
  routeLine: {
    width: 1.5,
    flex: 1,
    backgroundColor: tokens.colors.border,
    marginVertical: 2,
  },
  destinationSquare: {
    width: 7,
    height: 7,
    borderRadius: 1.5,
    backgroundColor: tokens.colors.textPrimary,
  },
  routeAddresses: {
    flex: 1,
    gap: 4,
  },
  routeAddress: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textPrimary,
  },
  ratingBadge: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
  },
  scheduledSection: {
    marginBottom: tokens.spacing.lg,
    gap: tokens.spacing.sm,
  },
  scheduledHeading: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.black,
    marginBottom: 4,
  },
  scheduledCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
    backgroundColor: tokens.colors.black,
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  scheduledTextCol: {
    flex: 1,
    gap: 3,
  },
  scheduledDest: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 15,
    color: tokens.colors.white,
  },
  scheduledTime: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    color: '#CFCFCF',
  },
  scheduledFare: {
    fontFamily: tokens.fonts.bold,
    fontSize: 15,
    color: tokens.colors.white,
  },
});
