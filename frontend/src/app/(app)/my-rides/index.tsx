import React, { useCallback, useMemo, useState } from 'react';
import {
  Image,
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
import Svg, { Circle, Path } from 'react-native-svg';
import { EmptyRidesArt } from '../../../../assets/figma';
import { Button, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch } from '../../../lib/apiClient';
import { formatNaira } from '../../../lib/currency';
import {
  groupRidesByMonth,
  type RideMonthSection,
} from '../../../lib/rideHistory';
import type { ListRidesResponse, RideDto } from '../../../lib/types';
import { useBookingStore } from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

const CAR_FRONT_SCHEDULED = require('../../../../assets/figma/booking/car-front-scheduled.png');

function formatCompactWindow(startIso: string, endIso?: string | null): string {
  const start = new Date(startIso);
  if (Number.isNaN(start.getTime())) return '';
  const day = start.getDate();
  const month = start.toLocaleDateString('en-GB', { month: 'short' });
  const pad = (n: number) => String(n).padStart(2, '0');
  const startTime = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  const candidateEnd = endIso
    ? new Date(endIso)
    : new Date(start.getTime() + 10 * 60 * 1000);
  const resolvedEnd =
    Number.isNaN(candidateEnd.getTime()) ||
    candidateEnd.getTime() <= start.getTime()
      ? new Date(start.getTime() + 10 * 60 * 1000)
      : candidateEnd;
  const endTime = `${pad(resolvedEnd.getHours())}:${pad(resolvedEnd.getMinutes())}`;
  return `${day} ${month}, ${startTime}-${endTime}`;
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

/** Matches Figma `ri:history-fill` (25×25) */
function HistoryIcon() {
  return (
    <Svg width={25} height={25} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 4C16.4183 4 20 7.58172 20 12C20 16.4183 16.4183 20 12 20C8.4043 20 5.36275 17.6285 4.35474 14.3636"
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path
        d="M4.2 10C4.95 6.8 7.5 4.5 11 4.07"
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
      />
      <Path
        d="M4 6.5V10.5H8"
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 8V12.2L15 14"
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

/** Matches Figma `line-md:cancel` (25×25) */
function CancelIcon() {
  return (
    <Svg width={25} height={25} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={8.5} stroke="#000000" strokeWidth={1.8} />
      <Path
        d="M6.2 6.2L17.8 17.8"
        stroke="#000000"
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

/**
 * My Rides screen aligned pixel-for-pixel with Figma 36:2587 & 36:2842.
 */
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
      router.push(`/ride/${ride.id}?from=my-rides` as never);
    }
  };

  const renderRideItem = ({ item: ride }: { item: RideDto }) => {
    const isCancelled = ride.status === 'cancelled';
    const displayFare = isCancelled
      ? formatNaira(0)
      : formatNaira(ride.final_fare_kobo);
    const windowLabel = formatCompactWindow(
      ride.created_at,
      ride.stage_updated_at,
    );

    return (
      <Pressable
        testID={`history-ride-card-${ride.id}`}
        accessibilityRole={isCancelled ? undefined : 'button'}
        accessibilityLabel={
          isCancelled
            ? `${ride.destination_address}, Ride Cancelled, ${displayFare}`
            : `${ride.destination_address}, ${displayFare}`
        }
        disabled={isCancelled}
        onPress={isCancelled ? undefined : () => handleOpenRide(ride)}
        style={({ pressed }) => [
          styles.rideRow,
          pressed && !isCancelled && styles.pressed,
        ]}
      >
        <View style={styles.rideIconWrap}>
          {isCancelled ? <CancelIcon /> : <HistoryIcon />}
        </View>

        <View style={styles.rideTextCol}>
          <Text style={styles.rideDest} numberOfLines={1}>
            {ride.destination_address}
          </Text>
          {isCancelled ? (
            <Text
              testID={`ride-cancelled-label-${ride.id}`}
              style={styles.rideSub}
              numberOfLines={1}
            >
              Ride Cancelled
            </Text>
          ) : (
            <Text style={styles.rideSub} numberOfLines={1}>
              {windowLabel}
            </Text>
          )}
        </View>

        <Text
          testID={`history-ride-fare-${ride.id}`}
          style={styles.rideFare}
        >
          {displayFare}
        </Text>
      </Pressable>
    );
  };

  const errorMessage =
    error instanceof ApiClientError
      ? error.message
      : 'Unable to load your ride history right now.';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Text style={styles.headerLabel}>My Rides</Text>
        <Pressable
          testID="my-rides-back-button"
          accessibilityRole="button"
          accessibilityLabel="Back"
          onPress={() => router.back()}
          hitSlop={10}
          style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
        >
          <BackArrowIcon />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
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
            <Text style={styles.monthHeading}>{section.title}</Text>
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
                    <Image
                      source={CAR_FRONT_SCHEDULED}
                      style={styles.scheduledCarImg}
                      resizeMode="contain"
                    />
                    <View style={styles.scheduledTextCol}>
                      <Text style={styles.scheduledDest} numberOfLines={1}>
                        {ride.destination_address}
                      </Text>
                      <Text style={styles.scheduledTime} numberOfLines={1}>
                        {formatCompactWindow(
                          ride.scheduled_for ?? ride.created_at,
                        )}
                      </Text>
                    </View>
                  </Pressable>
                ))}
              </View>
            ) : undefined
          }
          contentContainerStyle={styles.listContent}
          ItemSeparatorComponent={() => <View style={styles.itemSpacer} />}
          refreshControl={
            <RefreshControl
              refreshing={isManualRefreshing}
              onRefresh={() => void handleManualRefresh()}
              tintColor="#000000"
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
    backgroundColor: '#FFFFFF',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingTop: 18,
    paddingBottom: 16,
  },
  headerLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  pressed: {
    opacity: 0.65,
  },
  centeredState: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 24,
  },
  emptyActionButton: {
    minWidth: 180,
  },
  listContent: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 40,
  },
  scheduledSection: {
    marginBottom: 8,
    gap: 12,
  },
  scheduledHeading: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
    marginBottom: 4,
  },
  scheduledCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 18,
    backgroundColor: '#000000',
    borderRadius: 6,
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  scheduledCarImg: {
    width: 36,
    height: 31,
  },
  scheduledTextCol: {
    flex: 1,
    gap: 6,
  },
  scheduledDest: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  scheduledTime: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#9B9B9B',
  },
  monthHeading: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
    marginTop: 28,
    marginBottom: 20,
  },
  itemSpacer: {
    height: 28,
  },
  rideRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 19,
  },
  rideIconWrap: {
    width: 25,
    height: 25,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rideTextCol: {
    flex: 1,
    gap: 8,
  },
  rideDest: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#000000',
  },
  rideSub: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#636363',
  },
  rideFare: {
    fontFamily: tokens.fonts.medium,
    fontSize: 17,
    lineHeight: 22,
    color: '#000000',
    flexShrink: 0,
  },
});
