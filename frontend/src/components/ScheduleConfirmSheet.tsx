import React from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import type { RideType } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet } from './ui';

export interface ScheduleConfirmSheetProps {
  visible: boolean;
  onClose: () => void;
  pickupAddress: string;
  destinationAddress: string;
  rideType: RideType;
  fareKobo: number | null;
  scheduledAt: Date;
  submitting: boolean;
  errorMessage: string | null;
  onConfirm: () => void;
}

function getOrdinalSuffix(day: number): string {
  const mod100 = day % 100;
  if (mod100 >= 11 && mod100 <= 13) return 'th';
  switch (day % 10) {
    case 1:
      return 'st';
    case 2:
      return 'nd';
    case 3:
      return 'rd';
    default:
      return 'th';
  }
}

function formatCompactTime(date: Date): string {
  const rawHours = date.getHours();
  const hour12 = rawHours % 12 === 0 ? 12 : rawHours % 12;
  const mins = String(date.getMinutes()).padStart(2, '0');
  const period = rawHours >= 12 ? 'PM' : 'AM';
  return `${hour12}:${mins}${period}`;
}

export function formatScheduleDateTime(date: Date): string {
  const day = date.getDate();
  const month = date.toLocaleDateString('en-US', { month: 'long' });
  const year = date.getFullYear();
  return `${day}${getOrdinalSuffix(day)} ${month}, ${year}; ${formatCompactTime(date)}`;
}

export function formatReadyWindow(date: Date): string {
  const start = new Date(date.getTime() - 10 * 60 * 1000);
  const startH = start.getHours() % 12 === 0 ? 12 : start.getHours() % 12;
  const startM = String(start.getMinutes()).padStart(2, '0');
  const samePeriod = (start.getHours() >= 12) === (date.getHours() >= 12);
  const startPeriod = samePeriod ? '' : start.getHours() >= 12 ? 'PM' : 'AM';
  return `Get ready between ${startH}:${startM}${startPeriod}-${formatCompactTime(date)}.`;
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

/**
 * Confirm Ride Details bottom sheet matching Figma 36:1491.
 */
export function ScheduleConfirmSheet({
  visible,
  onClose,
  pickupAddress,
  destinationAddress,
  scheduledAt,
  submitting,
  errorMessage,
  onConfirm,
}: ScheduleConfirmSheetProps) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissible={!submitting}
      testID="schedule-confirm-sheet"
    >
      <View style={styles.content}>
        <Text style={styles.heading}>{'Confirm\nRide Details'}</Text>

        <View style={styles.detailsList}>
          <View style={styles.detailGroup}>
            <Text style={styles.label}>Pick up Location:</Text>
            <Text style={styles.value}>{pickupAddress}</Text>
          </View>

          <View style={styles.detailGroup}>
            <Text style={styles.label}>Destination:</Text>
            <Text style={styles.value}>{destinationAddress}</Text>
          </View>

          <View style={styles.detailGroup}>
            <Text style={styles.label}>Date and Time:</Text>
            <Text style={styles.value}>
              {formatScheduleDateTime(scheduledAt)}
            </Text>
          </View>
        </View>

        <View style={styles.infoRow}>
          <InfoIcon />
          <Text style={styles.infoText}>
            {formatReadyWindow(scheduledAt)}{' '}
            <Text style={styles.termsText}>See terms.</Text>
          </Text>
        </View>

        {errorMessage ? (
          <View style={styles.errorBanner} accessibilityRole="alert">
            <Text style={styles.errorText}>{errorMessage}</Text>
          </View>
        ) : null}

        <Pressable
          testID="confirm-schedule-ride-button"
          accessibilityRole="button"
          accessibilityLabel="Schedule Ride"
          disabled={submitting}
          onPress={onConfirm}
          style={({ pressed }) => [
            styles.confirmBtn,
            (submitting || pressed) && styles.pressed,
          ]}
        >
          {submitting ? (
            <ActivityIndicator size="small" color="#FFFFFF" />
          ) : (
            <Text style={styles.confirmBtnText}>Schedule Ride</Text>
          )}
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    paddingTop: 22,
    paddingBottom: 8,
  },
  heading: {
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 37,
    letterSpacing: -0.64,
    color: '#000000',
  },
  detailsList: {
    marginTop: 28,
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
  infoRow: {
    marginTop: 32,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  infoText: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 19,
    color: '#636363',
  },
  termsText: {
    color: '#000000',
  },
  errorBanner: {
    marginTop: 14,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 12,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.error,
  },
  confirmBtn: {
    marginTop: 20,
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmBtnText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
  pressed: {
    opacity: 0.78,
  },
});
