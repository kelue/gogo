import React, { useMemo, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { ScheduleConfirmSheet } from '../../../components/ScheduleConfirmSheet';
import { Button, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch, idempotencyKeys } from '../../../lib/apiClient';
import { formatNaira } from '../../../lib/currency';
import { getRideTypeLabel } from '../../../lib/rideHistory';
import type {
  CreateRidePayload,
  FareEstimatePayload,
  FareEstimateResponse,
  RideDto,
} from '../../../lib/types';
import { useBookingStore } from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

const SCHEDULE_IDEMPOTENCY_SCOPE = 'schedule_ride';
const MIN_LEAD_MINUTES = 5;

function BackChevron() {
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

function buildUpcomingDays(count = 14): Date[] {
  const days: Date[] = [];
  const base = new Date();
  base.setHours(0, 0, 0, 0);
  for (let i = 0; i < count; i += 1) {
    const d = new Date(base);
    d.setDate(base.getDate() + i);
    days.push(d);
  }
  return days;
}

function defaultScheduleDate(): Date {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const mins = d.getMinutes();
  const rounded = Math.ceil(mins / 15) * 15;
  d.setMinutes(rounded, 0, 0);
  return d;
}

export default function ScheduleRideScreen() {
  const router = useRouter();
  const toast = useToast();
  const queryClient = useQueryClient();

  const pickup = useBookingStore((state) => state.pickup);
  const destination = useBookingStore((state) => state.destination);
  const rideType = useBookingStore((state) => state.rideType);

  const upcomingDays = useMemo(() => buildUpcomingDays(14), []);
  const initialDate = useMemo(() => defaultScheduleDate(), []);

  const [selectedDayIndex, setSelectedDayIndex] = useState<number>(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const target = new Date(initialDate);
    target.setHours(0, 0, 0, 0);
    const diff = Math.round(
      (target.getTime() - today.getTime()) / (24 * 60 * 60 * 1000),
    );
    return Math.max(0, Math.min(13, diff));
  });
  const [hour24, setHour24] = useState<number>(initialDate.getHours());
  const [minute, setMinute] = useState<number>(initialDate.getMinutes());
  const [sheetVisible, setSheetVisible] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const { data: estimateData } = useQuery({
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

  const selectedFareKobo = useMemo(() => {
    const match = estimateData?.estimates.find((e) => e.ride_type === rideType);
    return match?.final_fare_kobo ?? null;
  }, [estimateData, rideType]);

  const scheduledAt = useMemo(() => {
    const base = upcomingDays[selectedDayIndex] ?? upcomingDays[0];
    const dt = new Date(base);
    dt.setHours(hour24, minute, 0, 0);
    return dt;
  }, [upcomingDays, selectedDayIndex, hour24, minute]);

  if (!pickup || !destination) {
    return (
      <SafeAreaView style={styles.safeArea}>
        <View style={styles.guardContainer}>
          <StateView
            mode="empty"
            title="Route not complete"
            description="Pick a pickup and destination before scheduling a ride."
          />
          <Button
            title="Select Pickup"
            onPress={() => router.replace('/(app)/book/pickup' as never)}
            style={styles.fullWidth}
          />
        </View>
      </SafeAreaView>
    );
  }

  const displayHour12 = hour24 % 12 === 0 ? 12 : hour24 % 12;
  const isPm = hour24 >= 12;

  const adjustHour = (delta: number) => {
    setHour24((prev) => (prev + delta + 24) % 24);
    setValidationError(null);
  };

  const adjustMinute = (delta: number) => {
    setMinute((prev) => (prev + delta + 60) % 60);
    setValidationError(null);
  };

  const togglePeriod = (period: 'AM' | 'PM') => {
    setHour24((prev) => {
      if (period === 'AM' && prev >= 12) return prev - 12;
      if (period === 'PM' && prev < 12) return prev + 12;
      return prev;
    });
    setValidationError(null);
  };

  const handleOpenConfirm = () => {
    const minValidTime = Date.now() + MIN_LEAD_MINUTES * 60 * 1000;
    if (scheduledAt.getTime() < minValidTime) {
      setValidationError(
        'Choose a pickup time at least 5 minutes in the future.',
      );
      return;
    }
    setValidationError(null);
    setSubmitError(null);
    setSheetVisible(true);
  };

  const handleConfirmSchedule = async () => {
    if (inFlightRef.current || submitting) {
      return;
    }
    inFlightRef.current = true;
    setSubmitting(true);
    setSubmitError(null);

    const idemKey = idempotencyKeys.getOrCreate(SCHEDULE_IDEMPOTENCY_SCOPE);
    try {
      const payload: CreateRidePayload = {
        ride_type: rideType,
        pickup_address: pickup.address,
        pickup_lat: pickup.lat,
        pickup_lng: pickup.lng,
        destination_address: destination.address,
        destination_lat: destination.lat,
        destination_lng: destination.lng,
        scheduled_for: scheduledAt.toISOString(),
      };
      await apiFetch<RideDto>('/api/v1/rides', {
        method: 'POST',
        idempotencyKey: idemKey,
        body: JSON.stringify(payload),
      });
      idempotencyKeys.clear(SCHEDULE_IDEMPOTENCY_SCOPE);
      void queryClient.invalidateQueries({ queryKey: ['rides'] });
      setSheetVisible(false);
      toast.show('Ride Scheduled.', 'success');
      router.replace('/my-rides' as never);
    } catch (err) {
      const message =
        err instanceof ApiClientError
          ? err.message
          : 'Could not schedule ride. Please try again.';
      setSubmitError(message);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  };

  const monthLabel = scheduledAt.toLocaleDateString('en-US', {
    month: 'long',
    year: 'numeric',
  });

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.header}>
        <Pressable
          testID="schedule-back-button"
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
        >
          <BackChevron />
        </Pressable>
        <Text style={styles.headerTitle}>Select Pickup Details</Text>
        <View style={styles.headerSpacer} />
      </View>

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.summaryCard}>
          <Text style={styles.summaryRoute} numberOfLines={1}>
            {pickup.address} → {destination.address}
          </Text>
          <View style={styles.summaryMetaRow}>
            <Text style={styles.summaryMeta}>{getRideTypeLabel(rideType)}</Text>
            {selectedFareKobo != null ? (
              <Text style={styles.summaryFare}>
                {formatNaira(selectedFareKobo)}
              </Text>
            ) : null}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.monthHeading}>{monthLabel}</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.daysRow}
          >
            {upcomingDays.map((day, idx) => {
              const selected = idx === selectedDayIndex;
              const weekday =
                idx === 0
                  ? 'Today'
                  : idx === 1
                    ? 'Tmrw'
                    : day.toLocaleDateString('en-US', { weekday: 'short' });
              return (
                <Pressable
                  key={day.toISOString()}
                  testID={`schedule-day-${idx}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected }}
                  onPress={() => {
                    setSelectedDayIndex(idx);
                    setValidationError(null);
                  }}
                  style={[styles.dayPill, selected && styles.dayPillSelected]}
                >
                  <Text
                    style={[
                      styles.dayWeekday,
                      selected && styles.dayTextSelected,
                    ]}
                  >
                    {weekday}
                  </Text>
                  <Text
                    style={[
                      styles.dayNumber,
                      selected && styles.dayTextSelected,
                    ]}
                  >
                    {day.getDate()}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionLabel}>Pickup Time</Text>
          <View style={styles.timePickerBox}>
            <View style={styles.stepperCol}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase hour"
                onPress={() => adjustHour(1)}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </Pressable>
              <Text testID="schedule-hour-value" style={styles.timeValue}>
                {String(displayHour12).padStart(2, '0')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease hour"
                onPress={() => adjustHour(-1)}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>−</Text>
              </Pressable>
            </View>

            <Text style={styles.colon}>:</Text>

            <View style={styles.stepperCol}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Increase minutes"
                onPress={() => adjustMinute(15)}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>+</Text>
              </Pressable>
              <Text testID="schedule-minute-value" style={styles.timeValue}>
                {String(minute).padStart(2, '0')}
              </Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Decrease minutes"
                onPress={() => adjustMinute(-15)}
                style={styles.stepBtn}
              >
                <Text style={styles.stepBtnText}>−</Text>
              </Pressable>
            </View>

            <View style={styles.periodCol}>
              <Pressable
                accessibilityRole="button"
                onPress={() => togglePeriod('AM')}
                style={[styles.periodBtn, !isPm && styles.periodBtnActive]}
              >
                <Text
                  style={[styles.periodText, !isPm && styles.periodTextActive]}
                >
                  AM
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => togglePeriod('PM')}
                style={[styles.periodBtn, isPm && styles.periodBtnActive]}
              >
                <Text
                  style={[styles.periodText, isPm && styles.periodTextActive]}
                >
                  PM
                </Text>
              </Pressable>
            </View>
          </View>

          {validationError ? (
            <Text style={styles.errorText} accessibilityRole="alert">
              {validationError}
            </Text>
          ) : null}
        </View>
      </ScrollView>

      <View style={styles.footer}>
        <Button
          testID="schedule-proceed-button"
          title="Proceed"
          onPress={handleOpenConfirm}
          style={styles.fullWidth}
        />
      </View>

      <ScheduleConfirmSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        pickupAddress={pickup.address}
        destinationAddress={destination.address}
        rideType={rideType}
        fareKobo={selectedFareKobo}
        scheduledAt={scheduledAt}
        submitting={submitting}
        errorMessage={submitError}
        onConfirm={() => void handleConfirmSchedule()}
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
    opacity: 0.65,
  },
  headerTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: 17,
    color: tokens.colors.black,
  },
  headerSpacer: {
    width: 40,
  },
  guardContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: tokens.spacing.xl,
  },
  scrollContent: {
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xxl,
    gap: 28,
  },
  summaryCard: {
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.md,
    backgroundColor: tokens.colors.surface,
    gap: 6,
  },
  summaryRoute: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.black,
  },
  summaryMetaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryMeta: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    color: tokens.colors.textSecondary,
  },
  summaryFare: {
    fontFamily: tokens.fonts.bold,
    fontSize: 15,
    color: tokens.colors.black,
  },
  section: {
    gap: 14,
  },
  monthHeading: {
    fontFamily: tokens.fonts.bold,
    fontSize: 28,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  sectionLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 15,
    color: '#636363',
  },
  daysRow: {
    gap: 10,
    paddingVertical: 4,
  },
  dayPill: {
    width: 66,
    paddingVertical: 14,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    gap: 4,
  },
  dayPillSelected: {
    backgroundColor: tokens.colors.black,
  },
  dayWeekday: {
    fontFamily: tokens.fonts.medium,
    fontSize: 12,
    color: tokens.colors.textSecondary,
  },
  dayNumber: {
    fontFamily: tokens.fonts.bold,
    fontSize: 20,
    color: tokens.colors.black,
  },
  dayTextSelected: {
    color: tokens.colors.white,
  },
  timePickerBox: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 14,
    paddingVertical: 20,
    paddingHorizontal: 16,
    borderRadius: 24,
    backgroundColor: tokens.colors.surface,
  },
  stepperCol: {
    alignItems: 'center',
    gap: 10,
  },
  stepBtn: {
    width: 52,
    height: 36,
    borderRadius: 18,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepBtnText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 20,
    color: tokens.colors.black,
  },
  timeValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: 34,
    color: tokens.colors.black,
    minWidth: 58,
    textAlign: 'center',
  },
  colon: {
    fontFamily: tokens.fonts.bold,
    fontSize: 30,
    color: tokens.colors.black,
  },
  periodCol: {
    gap: 8,
    marginLeft: 6,
  },
  periodBtn: {
    paddingVertical: 8,
    paddingHorizontal: 14,
    borderRadius: 14,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  periodBtnActive: {
    backgroundColor: tokens.colors.black,
    borderColor: tokens.colors.black,
  },
  periodText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.textSecondary,
  },
  periodTextActive: {
    color: tokens.colors.white,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.error,
  },
  footer: {
    borderTopWidth: 1,
    borderTopColor: tokens.colors.border,
    paddingHorizontal: tokens.spacing.xl,
    paddingVertical: tokens.spacing.md,
    backgroundColor: tokens.colors.white,
  },
  fullWidth: {
    width: '100%',
    height: 48,
  },
});
