import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { formatNaira } from '../lib/currency';
import { getRideTypeLabel } from '../lib/rideHistory';
import type { RideType } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, Button } from './ui';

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

export function formatScheduleDateTime(date: Date): string {
  const day = date.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  const time = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `${day}; ${time}`;
}

export function formatReadyWindow(date: Date): string {
  const start = new Date(date.getTime() - 10 * 60 * 1000);
  const startStr = start.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  const endStr = date.toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
  return `Get ready between ${startStr}–${endStr}.`;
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

export function ScheduleConfirmSheet({
  visible,
  onClose,
  pickupAddress,
  destinationAddress,
  rideType,
  fareKobo,
  scheduledAt,
  submitting,
  errorMessage,
  onConfirm,
}: ScheduleConfirmSheetProps) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Confirm Ride Details"
      testID="schedule-confirm-sheet"
    >
      <View style={styles.content}>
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
          <Text style={styles.value}>{formatScheduleDateTime(scheduledAt)}</Text>
        </View>

        <View style={styles.metaRow}>
          <View style={styles.detailGroup}>
            <Text style={styles.label}>Ride Type:</Text>
            <Text style={styles.value}>{getRideTypeLabel(rideType)}</Text>
          </View>
          {fareKobo != null ? (
            <View style={[styles.detailGroup, styles.fareRight]}>
              <Text style={styles.label}>Estimated Fare:</Text>
              <Text style={styles.fareValue}>{formatNaira(fareKobo)}</Text>
            </View>
          ) : null}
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

        <Button
          testID="confirm-schedule-ride-button"
          title="Schedule Ride"
          loading={submitting}
          disabled={submitting}
          onPress={onConfirm}
          style={styles.confirmButton}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 18,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
  },
  detailGroup: {
    gap: 6,
  },
  label: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    color: '#636363',
  },
  value: {
    fontFamily: tokens.fonts.medium,
    fontSize: 16,
    lineHeight: 22,
    color: tokens.colors.black,
  },
  metaRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    gap: tokens.spacing.md,
  },
  fareRight: {
    alignItems: 'flex-end',
  },
  fareValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: 18,
    color: tokens.colors.black,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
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
  errorBanner: {
    padding: tokens.spacing.sm + 2,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.error,
  },
  confirmButton: {
    width: '100%',
    height: 48,
    marginTop: 4,
  },
});
