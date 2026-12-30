import React, { useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Circle, Path } from 'react-native-svg';
import { CancelRideModal } from '../../../components/CancelRideModal';
import {
  formatReadyWindow,
  formatScheduleDateTime,
} from '../../../components/ScheduleConfirmSheet';
import { Button, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch } from '../../../lib/apiClient';
import { formatNaira } from '../../../lib/currency';
import { getRideTypeLabel } from '../../../lib/rideHistory';
import type {
  ListLocationsResponse,
  LocationDto,
  RideDto,
  RideType,
  UpdateScheduledRidePayload,
} from '../../../lib/types';
import { tokens } from '../../../theme/tokens';

const TIER_OPTIONS: Array<{ id: RideType; label: string }> = [
  { id: 'gogo_basic', label: 'GoGo Basic' },
  { id: 'gogo_luxury', label: 'GoGo Luxury' },
  { id: 'gogo_share', label: 'GoGo Share' },
];

function BackArrow() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19L5 12L12 5"
        stroke={tokens.colors.black}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function InfoIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9.5} stroke="#636363" strokeWidth={1.8} />
      <Path
        d="M12 11V16.5M12 7.8H12.01"
        stroke="#636363"
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

export default function RideDetailsScreen() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rideId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [isEditing, setIsEditing] = useState(false);
  const [editDest, setEditDest] = useState<LocationDto | null>(null);
  const [editTier, setEditTier] = useState<RideType>('gogo_basic');
  const [editTimeOffsetHours, setEditTimeOffsetHours] = useState(0);
  const [saving, setSaving] = useState(false);
  const [editError, setEditError] = useState<string | null>(null);
  const [promotedConflict, setPromotedConflict] = useState(false);
  const [cancelModalVisible, setCancelModalVisible] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [cancelError, setCancelError] = useState<string | null>(null);

  const {
    data: ride,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['rides', rideId],
    enabled: Boolean(rideId),
    queryFn: () =>
      apiFetch<RideDto>(`/api/v1/rides/${encodeURIComponent(rideId ?? '')}`),
  });

  const { data: locationsData } = useQuery({
    queryKey: ['locations'],
    enabled: isEditing,
    queryFn: () => apiFetch<ListLocationsResponse>('/api/v1/locations'),
  });

  const scheduledDate = useMemo(() => {
    const raw = ride?.scheduled_for ?? ride?.created_at;
    return raw ? new Date(raw) : null;
  }, [ride?.scheduled_for, ride?.created_at]);

  const startEditing = () => {
    if (!ride) return;
    setEditTier(ride.ride_type);
    setEditDest(null);
    setEditTimeOffsetHours(0);
    setEditError(null);
    setPromotedConflict(false);
    setIsEditing(true);
  };

  const handleSaveEdit = async () => {
    if (!ride || saving) return;
    setSaving(true);
    setEditError(null);
    setPromotedConflict(false);

    try {
      const payload: UpdateScheduledRidePayload = {
        ride_type: editTier,
      };
      if (editDest) {
        payload.destination_address = editDest.address;
        payload.destination_lat = editDest.lat;
        payload.destination_lng = editDest.lng;
      }
      if (editTimeOffsetHours !== 0 && scheduledDate) {
        const next = new Date(
          scheduledDate.getTime() + editTimeOffsetHours * 60 * 60 * 1000,
        );
        payload.scheduled_for = next.toISOString();
      }

      const updated = await apiFetch<RideDto>(
        `/api/v1/rides/${encodeURIComponent(ride.id)}`,
        {
          method: 'PATCH',
          body: JSON.stringify(payload),
        },
      );
      queryClient.setQueryData(['rides', ride.id], updated);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      setIsEditing(false);
      toast.show('Ride details updated.', 'success');
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 409) {
        setPromotedConflict(true);
        setEditError(err.message);
      } else {
        setEditError(
          err instanceof ApiClientError
            ? err.message
            : 'Could not update ride details.',
        );
      }
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmCancel = async () => {
    if (!ride || cancelling) return;
    setCancelling(true);
    setCancelError(null);
    try {
      await apiFetch<RideDto>(
        `/api/v1/rides/${encodeURIComponent(ride.id)}/cancel`,
        { method: 'POST' },
      );
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      setCancelModalVisible(false);
      toast.show('Ride Cancelled.', 'success');
      router.replace('/my-rides' as never);
    } catch (err) {
      setCancelError(
        err instanceof ApiClientError
          ? err.message
          : 'Could not cancel ride. Please try again.',
      );
    } finally {
      setCancelling(false);
    }
  };

  const handleBackToMyRides = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/my-rides' as never);
    }
  };

  const isScheduled = ride?.status === 'scheduled';

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topRow}>
        <Text style={styles.eyebrow}>Ride Details</Text>
        <Pressable
          testID="ride-details-back"
          accessibilityRole="button"
          onPress={handleBackToMyRides}
          hitSlop={10}
          style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
        >
          <BackArrow />
          <Text style={styles.backText}>Back</Text>
        </Pressable>
      </View>

      {isLoading && !ride ? (
        <View style={styles.centerState}>
          <StateView mode="loading" title="Loading ride details..." />
        </View>
      ) : isError || !ride ? (
        <View style={styles.centerState}>
          <StateView
            mode="error"
            title="Could not load ride"
            description={
              error instanceof ApiClientError
                ? error.message
                : 'Ride details are unavailable.'
            }
            onRetry={() => void refetch()}
          />
        </View>
      ) : (
        <>
          <ScrollView contentContainerStyle={styles.scrollContent}>
            <View style={styles.detailGroup}>
              <Text style={styles.label}>Pick up Location:</Text>
              <Text style={styles.value}>{ride.pickup_address}</Text>
            </View>

            <View style={styles.detailGroup}>
              <Text style={styles.label}>Destination:</Text>
              <Text style={styles.value}>
                {isEditing && editDest
                  ? editDest.address
                  : ride.destination_address}
              </Text>
            </View>

            {scheduledDate ? (
              <View style={styles.detailGroup}>
                <Text style={styles.label}>Date and Time:</Text>
                <Text style={styles.value}>
                  {formatScheduleDateTime(
                    isEditing && editTimeOffsetHours !== 0
                      ? new Date(
                          scheduledDate.getTime() +
                            editTimeOffsetHours * 60 * 60 * 1000,
                        )
                      : scheduledDate,
                  )}
                </Text>
              </View>
            ) : null}

            {!isScheduled || isEditing ? (
              <View style={styles.metaRow}>
                <View style={styles.detailGroup}>
                  <Text style={styles.label}>Ride Type:</Text>
                  <Text style={styles.value}>
                    {getRideTypeLabel(isEditing ? editTier : ride.ride_type)}
                  </Text>
                </View>
                <View style={[styles.detailGroup, styles.rightAlign]}>
                  <Text style={styles.label}>Fare:</Text>
                  <Text style={styles.fareValue}>
                    {formatNaira(ride.final_fare_kobo)}
                  </Text>
                </View>
              </View>
            ) : null}

            {isEditing ? (
              <View style={styles.editPanel}>
                <Text style={styles.editHeading}>Edit Ride Details</Text>

                <Text style={styles.subLabel}>Change Tier</Text>
                <View style={styles.chipsWrap}>
                  {TIER_OPTIONS.map((opt) => {
                    const active = editTier === opt.id;
                    return (
                      <Pressable
                        key={opt.id}
                        testID={`edit-tier-${opt.id}`}
                        accessibilityRole="button"
                        onPress={() => setEditTier(opt.id)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            active && styles.chipTextActive,
                          ]}
                        >
                          {opt.label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.subLabel}>Shift Pickup Time</Text>
                <View style={styles.chipsWrap}>
                  {[0, 1, 2, 24].map((hrs) => {
                    const active = editTimeOffsetHours === hrs;
                    const label =
                      hrs === 0
                        ? 'Keep time'
                        : hrs === 24
                          ? '+1 day'
                          : `+${hrs} hr`;
                    return (
                      <Pressable
                        key={hrs}
                        testID={`edit-shift-${hrs}`}
                        accessibilityRole="button"
                        onPress={() => setEditTimeOffsetHours(hrs)}
                        style={[styles.chip, active && styles.chipActive]}
                      >
                        <Text
                          style={[
                            styles.chipText,
                            active && styles.chipTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </Pressable>
                    );
                  })}
                </View>

                <Text style={styles.subLabel}>Change Destination</Text>
                <View style={styles.locationsList}>
                  {(locationsData?.locations ?? [])
                    .filter((loc) => loc.address !== ride.pickup_address)
                    .map((loc) => {
                      const active = editDest?.id === loc.id;
                      return (
                        <Pressable
                          key={loc.id}
                          testID={`edit-dest-${loc.id}`}
                          accessibilityRole="button"
                          onPress={() => setEditDest(loc)}
                          style={[
                            styles.locationRow,
                            active && styles.locationRowActive,
                          ]}
                        >
                          <Text
                            style={[
                              styles.locationName,
                              active && styles.locationNameActive,
                            ]}
                          >
                            {loc.name}
                          </Text>
                          <Text
                            style={[
                              styles.locationAddr,
                              active && styles.locationNameActive,
                            ]}
                            numberOfLines={1}
                          >
                            {loc.address}
                          </Text>
                        </Pressable>
                      );
                    })}
                </View>

                {editError ? (
                  <View style={styles.errorBanner} accessibilityRole="alert">
                    <Text style={styles.errorText}>{editError}</Text>
                    {promotedConflict ? (
                      <Button
                        title="Open Live Ride"
                        variant="secondary"
                        onPress={() => router.replace(`/ride/${ride.id}` as never)}
                        style={styles.mtSm}
                      />
                    ) : null}
                  </View>
                ) : null}
              </View>
            ) : null}
          </ScrollView>

          <View style={styles.footer}>
            {scheduledDate && isScheduled ? (
              <View style={styles.infoRow}>
                <InfoIcon />
                <Text style={styles.infoText}>
                  {formatReadyWindow(scheduledDate)}{' '}
                  <Text style={styles.termsText}>See terms.</Text>
                </Text>
              </View>
            ) : null}

            {isEditing ? (
              <View style={styles.footerButtons}>
                <Button
                  testID="save-ride-edit-button"
                  title="Save Changes"
                  loading={saving}
                  disabled={saving}
                  onPress={() => void handleSaveEdit()}
                  style={styles.fullWidth}
                />
                <Button
                  title="Discard"
                  variant="secondary"
                  disabled={saving}
                  onPress={() => setIsEditing(false)}
                  style={styles.fullWidth}
                />
              </View>
            ) : isScheduled ? (
              <View style={styles.footerButtons}>
                <Button
                  testID="edit-ride-details-button"
                  title="Edit Ride Details"
                  onPress={startEditing}
                  style={styles.fullWidth}
                />
                <Button
                  testID="cancel-scheduled-ride-button"
                  title="Cancel Ride"
                  variant="secondary"
                  onPress={() => {
                    setCancelError(null);
                    setCancelModalVisible(true);
                  }}
                  style={styles.fullWidth}
                />
                <Pressable
                  testID="ride-details-back-to-list"
                  accessibilityRole="button"
                  onPress={handleBackToMyRides}
                  style={({ pressed }) => [
                    styles.backToListWrap,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.backToListText}>Back to My Rides</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.footerButtons}>
                <Button
                  title="View Live Ride"
                  onPress={() => router.push(`/ride/${ride.id}` as never)}
                  style={styles.fullWidth}
                />
                <Pressable
                  testID="ride-details-back-to-list"
                  accessibilityRole="button"
                  onPress={handleBackToMyRides}
                  style={({ pressed }) => [
                    styles.backToListWrap,
                    pressed && styles.pressed,
                  ]}
                >
                  <Text style={styles.backToListText}>Back to My Rides</Text>
                </Pressable>
              </View>
            )}
          </View>

          <CancelRideModal
            visible={cancelModalVisible}
            loading={cancelling}
            error={cancelError}
            onClose={() => setCancelModalVisible(false)}
            onConfirm={() => void handleConfirmCancel()}
          />
        </>
      )}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.md,
  },
  eyebrow: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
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
    color: tokens.colors.black,
  },
  pressed: {
    opacity: 0.65,
  },
  centerState: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  scrollContent: {
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xxl,
    gap: 24,
  },
  detailGroup: {
    gap: 8,
  },
  label: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  value: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#000000',
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  rightAlign: {
    alignItems: 'flex-end',
  },
  fareValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: 18,
    color: tokens.colors.black,
  },
  editPanel: {
    marginTop: 4,
    padding: tokens.spacing.md,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    gap: 12,
  },
  editHeading: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.black,
  },
  subLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 13,
    color: '#636363',
    marginTop: 4,
  },
  chipsWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 8,
    borderRadius: 20,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  chipActive: {
    backgroundColor: tokens.colors.black,
    borderColor: tokens.colors.black,
  },
  chipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.black,
  },
  chipTextActive: {
    color: tokens.colors.white,
  },
  locationsList: {
    gap: 8,
  },
  locationRow: {
    padding: 12,
    borderRadius: 14,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    gap: 2,
  },
  locationRowActive: {
    backgroundColor: tokens.colors.black,
    borderColor: tokens.colors.black,
  },
  locationName: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.black,
  },
  locationAddr: {
    fontFamily: tokens.fonts.regular,
    fontSize: 12,
    color: tokens.colors.textSecondary,
  },
  locationNameActive: {
    color: tokens.colors.white,
  },
  errorBanner: {
    padding: 12,
    borderRadius: 12,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.error,
  },
  mtSm: {
    marginTop: 8,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 12,
    paddingBottom: 20,
    gap: 12,
    backgroundColor: '#FFFFFF',
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  infoText: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    color: '#636363',
  },
  termsText: {
    color: tokens.colors.black,
    fontFamily: tokens.fonts.medium,
  },
  footerButtons: {
    gap: 10,
  },
  fullWidth: {
    width: '100%',
    height: 48,
  },
  backToListWrap: {
    alignItems: 'center',
    paddingVertical: 6,
  },
  backToListText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 18,
    color: '#636363',
    textDecorationLine: 'underline',
  },
});
