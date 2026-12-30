import React, { useMemo, useRef, useState } from 'react';
import {
  FlatList,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQueryClient } from '@tanstack/react-query';
import Svg, { Path } from 'react-native-svg';
import { ScheduleConfirmSheet } from '../../../components/ScheduleConfirmSheet';
import { Button, StateView, useToast } from '../../../components/ui';
import { ApiClientError, apiFetch, idempotencyKeys } from '../../../lib/apiClient';
import type { CreateRidePayload, RideDto } from '../../../lib/types';
import { useBookingStore } from '../../../store/bookingStore';
import { tokens } from '../../../theme/tokens';

const SCHEDULE_IDEMPOTENCY_SCOPE = 'schedule_ride';
const MIN_LEAD_MINUTES = 5;

const ITEM_HEIGHT = 35;
const VISIBLE_ITEMS = 5;
const WHEEL_HEIGHT = ITEM_HEIGHT * VISIBLE_ITEMS; // 175
const WHEEL_PADDING = ITEM_HEIGHT * 2; // 70

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
const HOURS = Array.from({ length: 12 }, (_, i) => String(i + 1));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
const PERIODS = ['AM', 'PM'] as const;

interface MonthOption {
  year: number;
  month: number; // 0..11
  label: string;
}

interface CalendarCell {
  key: string;
  day: number;
  inCurrentMonth: boolean;
  isPast: boolean;
}

function buildUpcomingMonths(count = 12): MonthOption[] {
  const now = new Date();
  const baseYear = now.getFullYear();
  const baseMonth = now.getMonth();
  return Array.from({ length: count }, (_, offset) => {
    const d = new Date(baseYear, baseMonth + offset, 1);
    return {
      year: d.getFullYear(),
      month: d.getMonth(),
      label: d.toLocaleDateString('en-US', { month: 'long' }),
    };
  });
}

function buildCalendarGrid(year: number, month: number, todayStartMs: number): CalendarCell[] {
  const firstDay = new Date(year, month, 1);
  // Convert JS Sun=0..Sat=6 to Mon=0..Sun=6
  const leadingCount = (firstDay.getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrevMonth = new Date(year, month, 0).getDate();

  const cells: CalendarCell[] = [];

  for (let i = leadingCount - 1; i >= 0; i -= 1) {
    const day = daysInPrevMonth - i;
    cells.push({
      key: `prev-${year}-${month}-${day}`,
      day,
      inCurrentMonth: false,
      isPast: true,
    });
  }

  for (let day = 1; day <= daysInMonth; day += 1) {
    const cellDate = new Date(year, month, day);
    cellDate.setHours(0, 0, 0, 0);
    cells.push({
      key: `cur-${year}-${month}-${day}`,
      day,
      inCurrentMonth: true,
      isPast: cellDate.getTime() < todayStartMs,
    });
  }

  const remainder = cells.length % 7;
  const trailingCount = remainder === 0 ? 0 : 7 - remainder;
  for (let day = 1; day <= trailingCount; day += 1) {
    cells.push({
      key: `next-${year}-${month}-${day}`,
      day,
      inCurrentMonth: false,
      isPast: false,
    });
  }

  return cells;
}

function defaultScheduleDate(): Date {
  const d = new Date(Date.now() + 60 * 60 * 1000);
  const mins = d.getMinutes();
  const rounded = Math.ceil(mins / 15) * 15;
  d.setMinutes(rounded, 0, 0);
  return d;
}

function BackChevron() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke="#636363"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

interface WheelColumnProps {
  data: readonly string[];
  selectedIndex: number;
  width: number;
  onSelectIndex: (index: number) => void;
  testIDPrefix?: string;
  accessibilityLabel: string;
}

function WheelColumn({
  data,
  selectedIndex,
  width,
  onSelectIndex,
  testIDPrefix,
  accessibilityLabel,
}: WheelColumnProps) {
  const listRef = useRef<FlatList<string> | null>(null);
  const [visualIndex, setVisualIndex] = useState<number>(selectedIndex);

  const clampIndex = (raw: number) =>
    Math.max(0, Math.min(data.length - 1, Math.round(raw)));

  const handleScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const next = clampIndex(offsetY / ITEM_HEIGHT);
    if (next !== visualIndex) {
      setVisualIndex(next);
    }
  };

  const handleMomentumScrollEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const next = clampIndex(offsetY / ITEM_HEIGHT);
    setVisualIndex(next);
    if (next !== selectedIndex) {
      onSelectIndex(next);
    }
  };

  const handleItemPress = (index: number) => {
    setVisualIndex(index);
    onSelectIndex(index);
    listRef.current?.scrollToOffset({
      offset: index * ITEM_HEIGHT,
      animated: true,
    });
  };

  return (
    <View style={{ width, height: WHEEL_HEIGHT }}>
      <FlatList
        ref={listRef}
        data={data as string[]}
        keyExtractor={(item, idx) => `${item}-${idx}`}
        showsVerticalScrollIndicator={false}
        snapToInterval={ITEM_HEIGHT}
        decelerationRate="fast"
        nestedScrollEnabled
        scrollEventThrottle={16}
        initialScrollIndex={selectedIndex}
        contentContainerStyle={{ paddingVertical: WHEEL_PADDING }}
        accessibilityLabel={accessibilityLabel}
        getItemLayout={(_, index) => ({
          length: ITEM_HEIGHT,
          offset: ITEM_HEIGHT * index,
          index,
        })}
        onScroll={handleScroll}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        onScrollToIndexFailed={({ index }) => {
          setTimeout(() => {
            listRef.current?.scrollToOffset({
              offset: index * ITEM_HEIGHT,
              animated: false,
            });
          }, 50);
        }}
        renderItem={({ item, index }) => {
          const dist = Math.abs(index - visualIndex);
          const itemStyle =
            dist === 0
              ? styles.wheelTextSelected
              : dist === 1
                ? styles.wheelTextNear
                : dist === 2
                  ? styles.wheelTextMid
                  : styles.wheelTextFar;

          return (
            <Pressable
              testID={testIDPrefix ? `${testIDPrefix}-${item}` : undefined}
              accessibilityRole="button"
              accessibilityState={{ selected: index === selectedIndex }}
              onPress={() => handleItemPress(index)}
              style={styles.wheelItem}
            >
              <Text style={[styles.wheelTextBase, itemStyle]}>{item}</Text>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

export default function ScheduleRideScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const toast = useToast();
  const queryClient = useQueryClient();

  const pickup = useBookingStore((state) => state.pickup);
  const destination = useBookingStore((state) => state.destination);
  const rideType = useBookingStore((state) => state.rideType);

  const months = useMemo(() => buildUpcomingMonths(12), []);
  const initialDate = useMemo(() => defaultScheduleDate(), []);
  const todayStartMs = useMemo(() => {
    const t = new Date();
    t.setHours(0, 0, 0, 0);
    return t.getTime();
  }, []);

  const [selectedMonthIndex, setSelectedMonthIndex] = useState<number>(() => {
    const idx = months.findIndex(
      (m) =>
        m.year === initialDate.getFullYear() &&
        m.month === initialDate.getMonth(),
    );
    return idx >= 0 ? idx : 0;
  });
  const [selectedDay, setSelectedDay] = useState<number>(initialDate.getDate());
  const [hourIndex, setHourIndex] = useState<number>(() => {
    const h12 = initialDate.getHours() % 12 === 0 ? 12 : initialDate.getHours() % 12;
    return h12 - 1; // 0..11 for "1".."12"
  });
  const [minuteIndex, setMinuteIndex] = useState<number>(
    initialDate.getMinutes(),
  );
  const [periodIndex, setPeriodIndex] = useState<number>(
    initialDate.getHours() >= 12 ? 1 : 0,
  );
  const [sheetVisible, setSheetVisible] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const inFlightRef = useRef(false);

  const activeMonth = months[selectedMonthIndex] ?? months[0];
  const calendarCells = useMemo(
    () => buildCalendarGrid(activeMonth.year, activeMonth.month, todayStartMs),
    [activeMonth.year, activeMonth.month, todayStartMs],
  );

  const weekRows = useMemo(() => {
    const rows: CalendarCell[][] = [];
    for (let i = 0; i < calendarCells.length; i += 7) {
      rows.push(calendarCells.slice(i, i + 7));
    }
    return rows;
  }, [calendarCells]);

  const scheduledAt = useMemo(() => {
    const h12 = hourIndex + 1; // 1..12
    const hour24 =
      periodIndex === 0 ? (h12 === 12 ? 0 : h12) : h12 === 12 ? 12 : h12 + 12;
    return new Date(
      activeMonth.year,
      activeMonth.month,
      selectedDay,
      hour24,
      minuteIndex,
      0,
      0,
    );
  }, [activeMonth.year, activeMonth.month, selectedDay, hourIndex, minuteIndex, periodIndex]);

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

  const handleSelectMonth = (index: number) => {
    if (index === selectedMonthIndex) return;
    setSelectedMonthIndex(index);
    const nextMonth = months[index];
    if (!nextMonth) return;
    const now = new Date();
    if (
      nextMonth.year === now.getFullYear() &&
      nextMonth.month === now.getMonth()
    ) {
      setSelectedDay(now.getDate());
    } else {
      setSelectedDay(1);
    }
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

  return (
    <SafeAreaView style={styles.safeArea} edges={['top', 'left', 'right']}>
      <View style={styles.contentWrap}>
        {/* Header — Figma 36:3357 */}
        <View style={styles.headerRow}>
          <Pressable
            testID="schedule-back-button"
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={() => router.back()}
            hitSlop={10}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <BackChevron />
          </Pressable>
          <Text style={styles.headerLabel}>Select Pickup Details</Text>
        </View>

        {/* Horizontal Month Strip — Figma 36:3358 */}
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.monthsStrip}
          style={styles.monthsScroll}
        >
          {months.map((m, idx) => {
            const active = idx === selectedMonthIndex;
            return (
              <Pressable
                key={`${m.year}-${m.month}`}
                testID={`schedule-month-${idx}`}
                accessibilityRole="button"
                accessibilityState={{ selected: active }}
                onPress={() => handleSelectMonth(idx)}
                hitSlop={6}
              >
                <Text
                  style={[
                    active ? styles.monthTextActive : styles.monthTextInactive,
                  ]}
                >
                  {m.label}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>

        {/* Mon–Sun Full Month Calendar Grid — Figma 36:3362..36:3403 */}
        <View style={styles.calendarWrap}>
          <View style={styles.weekdaysRow}>
            {WEEKDAYS.map((wd) => (
              <View key={wd} style={styles.dayCell}>
                <Text style={styles.weekdayText}>{wd}</Text>
              </View>
            ))}
          </View>

          <View style={styles.weeksCol}>
            {weekRows.map((row, rIdx) => (
              <View key={`week-${rIdx}`} style={styles.weekRow}>
                {row.map((cell) => {
                  const isSelected =
                    cell.inCurrentMonth && cell.day === selectedDay;
                  const disabled = !cell.inCurrentMonth || cell.isPast;

                  return (
                    <Pressable
                      key={cell.key}
                      testID={
                        cell.inCurrentMonth
                          ? `schedule-day-${cell.day}`
                          : undefined
                      }
                      accessibilityRole={disabled ? undefined : 'button'}
                      accessibilityState={
                        disabled ? { disabled: true } : { selected: isSelected }
                      }
                      disabled={disabled}
                      onPress={() => {
                        setSelectedDay(cell.day);
                        setValidationError(null);
                      }}
                      style={styles.dayCell}
                    >
                      <View style={styles.dayCircle}>
                        {isSelected ? (
                          <View style={styles.dayCircleSelectedBg} />
                        ) : null}
                        <Text
                          style={[
                            styles.dayText,
                            !cell.inCurrentMonth && styles.dayTextOverflow,
                            cell.inCurrentMonth &&
                              cell.isPast &&
                              styles.dayTextPast,
                            isSelected && styles.dayTextSelected,
                          ]}
                        >
                          {cell.day}
                        </Text>
                      </View>
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        </View>

        {/* iOS-Style 3-Column Scroll-Wheel Time Picker — Figma 36:3404 */}
        <View style={styles.wheelSection}>
          <View style={styles.wheelContainer}>
            <View pointerEvents="none" style={styles.wheelSelectionBar} />

            <WheelColumn
              data={HOURS}
              selectedIndex={hourIndex}
              width={64}
              onSelectIndex={(idx) => {
                setHourIndex(idx);
                setValidationError(null);
              }}
              testIDPrefix="schedule-hour"
              accessibilityLabel="Hour"
            />
            <WheelColumn
              data={MINUTES}
              selectedIndex={minuteIndex}
              width={72}
              onSelectIndex={(idx) => {
                setMinuteIndex(idx);
                setValidationError(null);
              }}
              testIDPrefix="schedule-minute"
              accessibilityLabel="Minute"
            />
            <WheelColumn
              data={PERIODS}
              selectedIndex={periodIndex}
              width={72}
              onSelectIndex={(idx) => {
                setPeriodIndex(idx);
                setValidationError(null);
              }}
              testIDPrefix="schedule-period"
              accessibilityLabel="AM or PM"
            />
          </View>
        </View>
      </View>

      {/* Bottom CTA — Figma 36:3410 */}
      <View
        style={[
          styles.footer,
          { paddingBottom: Math.max(insets.bottom + 18, 28) },
        ]}
      >
        {validationError ? (
          <Text style={styles.errorText} accessibilityRole="alert">
            {validationError}
          </Text>
        ) : null}

        <Pressable
          testID="schedule-proceed-button"
          accessibilityRole="button"
          accessibilityLabel="Proceed"
          onPress={handleOpenConfirm}
          style={({ pressed }) => [
            styles.proceedBtn,
            pressed && styles.pressed,
          ]}
        >
          <Text style={styles.proceedBtnText}>Proceed</Text>
        </Pressable>
      </View>

      <ScheduleConfirmSheet
        visible={sheetVisible}
        onClose={() => setSheetVisible(false)}
        pickupAddress={pickup.address}
        destinationAddress={destination.address}
        rideType={rideType}
        fareKobo={null}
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
    backgroundColor: '#FFFFFF',
    justifyContent: 'space-between',
  },
  contentWrap: {
    flex: 1,
  },
  guardContainer: {
    flex: 1,
    justifyContent: 'center',
    paddingHorizontal: 24,
    gap: 16,
  },
  fullWidth: {
    width: '100%',
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 18,
    paddingTop: 12,
    gap: 4,
  },
  backBtn: {
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  pressed: {
    opacity: 0.72,
  },
  monthsScroll: {
    flexGrow: 0,
    marginTop: 22,
  },
  monthsStrip: {
    paddingHorizontal: 24,
    gap: 35,
    alignItems: 'center',
  },
  monthTextActive: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.64,
    color: '#000000',
  },
  monthTextInactive: {
    fontFamily: tokens.fonts.regular,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.48,
    color: '#989898',
  },
  calendarWrap: {
    marginTop: 24,
    paddingHorizontal: 14,
  },
  weekdaysRow: {
    flexDirection: 'row',
    marginBottom: 10,
  },
  weeksCol: {
    gap: 4,
  },
  weekRow: {
    flexDirection: 'row',
  },
  dayCell: {
    flex: 1,
    height: 42,
    alignItems: 'center',
    justifyContent: 'center',
  },
  weekdayText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    color: '#929292',
  },
  dayCircle: {
    width: 36,
    height: 36,
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
  },
  dayCircleSelectedBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#000000',
  },
  dayText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 18.5,
    lineHeight: 24,
    color: '#000000',
    textAlign: 'center',
  },
  dayTextOverflow: {
    color: '#898989',
  },
  dayTextPast: {
    color: '#C8C8C8',
  },
  dayTextSelected: {
    color: '#FFFFFF',
  },
  wheelSection: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: WHEEL_HEIGHT,
  },
  wheelContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    width: 208,
    height: WHEEL_HEIGHT,
    position: 'relative',
  },
  wheelSelectionBar: {
    position: 'absolute',
    top: WHEEL_PADDING,
    left: -12,
    right: -12,
    height: ITEM_HEIGHT,
    borderRadius: 7,
    backgroundColor: 'rgba(116, 116, 128, 0.08)',
  },
  wheelItem: {
    height: ITEM_HEIGHT,
    alignItems: 'center',
    justifyContent: 'center',
  },
  wheelTextBase: {
    fontFamily: tokens.fonts.regular,
    textAlign: 'center',
  },
  wheelTextSelected: {
    fontSize: 22,
    lineHeight: 26,
    color: '#000000',
    opacity: 1,
  },
  wheelTextNear: {
    fontSize: 19,
    lineHeight: 24,
    color: '#8E8E8E',
    opacity: 0.72,
  },
  wheelTextMid: {
    fontSize: 16,
    lineHeight: 20,
    color: '#B2B2B2',
    opacity: 0.42,
  },
  wheelTextFar: {
    fontSize: 13,
    lineHeight: 17,
    color: '#C8C8C8',
    opacity: 0.22,
  },
  footer: {
    paddingHorizontal: 24,
    paddingTop: 8,
    gap: 10,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.error,
    textAlign: 'center',
  },
  proceedBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  proceedBtnText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
});
