import React, { useEffect, useRef } from 'react';
import {
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { formatNaira } from '../lib/currency';
import type { RideDto } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, useToast } from './ui';

export interface RideOptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  ride: RideDto;
  canCancel: boolean;
  onCancelPress: () => void;
  onReportPress: () => void;
}

function ShareIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx={18} cy={5} r={3} stroke={tokens.colors.textPrimary} strokeWidth={2} />
      <Circle cx={6} cy={12} r={3} stroke={tokens.colors.textPrimary} strokeWidth={2} />
      <Circle cx={18} cy={19} r={3} stroke={tokens.colors.textPrimary} strokeWidth={2} />
      <Path
        d="M8.59 13.51L15.42 17.49M15.41 6.51L8.59 10.49"
        stroke={tokens.colors.textPrimary}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function CancelIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9} stroke={tokens.colors.error} strokeWidth={2} />
      <Path
        d="M9 9L15 15M15 9L9 15"
        stroke={tokens.colors.error}
        strokeWidth={2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function ReportIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M4 15S5 14 8 14 13 16 16 16 20 15 20 15V3S19 4 16 4 11 2 8 2 4 3 4 3V15ZM4 22V15"
        stroke={tokens.colors.textPrimary}
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function buildShareMessage(ride: RideDto): string {
  const lines = [
    'GoGo Ride Details',
    `From: ${ride.pickup_address}`,
    `To: ${ride.destination_address}`,
    `Fare: ${formatNaira(ride.final_fare_kobo)}`,
    `Status: ${ride.status.replace(/_/g, ' ')}`,
  ];

  if (ride.driver) {
    lines.push(
      `Driver: ${ride.driver.full_name} (${ride.driver.vehicle_color} ${ride.driver.vehicle_make_model} · ${ride.driver.plate_number})`,
    );
  }

  return lines.join('\n');
}

export function RideOptionsSheet({
  visible,
  onClose,
  ride,
  canCancel,
  onCancelPress,
  onReportPress,
}: RideOptionsSheetProps) {
  const toast = useToast();
  const shareTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (shareTimerRef.current) {
        clearTimeout(shareTimerRef.current);
      }
    };
  }, []);

  const handleShare = () => {
    const message = buildShareMessage(ride);
    onClose();
    if (shareTimerRef.current) {
      clearTimeout(shareTimerRef.current);
    }
    // Wait briefly so the Modal finishes dismissing on iOS before opening the native share sheet.
    shareTimerRef.current = setTimeout(() => {
      shareTimerRef.current = null;
      void Share.share({
        title: 'GoGo Ride Info',
        message,
      }).catch(() => {
        toast.show('Could not share ride details right now.', 'error');
      });
    }, 220);
  };

  const handleCancel = () => {
    onClose();
    onCancelPress();
  };

  const handleReport = () => {
    onClose();
    onReportPress();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Ride Options"
      testID="ride-options-sheet"
    >
      <View style={styles.list}>
        <Pressable
          testID="ride-option-share"
          accessibilityRole="button"
          accessibilityLabel="Share Ride Info"
          onPress={handleShare}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <View style={styles.iconWrap}>
            <ShareIcon />
          </View>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Share Ride Info</Text>
            <Text style={styles.rowSubtitle}>
              Send trip route, fare, and driver details
            </Text>
          </View>
        </Pressable>

        <View style={styles.divider} />

        <Pressable
          testID="ride-option-report"
          accessibilityRole="button"
          accessibilityLabel="Report Ride"
          onPress={handleReport}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <View style={styles.iconWrap}>
            <ReportIcon />
          </View>
          <View style={styles.textWrap}>
            <Text style={styles.rowTitle}>Report Ride</Text>
            <Text style={styles.rowSubtitle}>
              Flag a safety, route, or vehicle issue
            </Text>
          </View>
        </Pressable>

        {canCancel ? (
          <>
            <View style={styles.divider} />
            <Pressable
              testID="ride-option-cancel"
              accessibilityRole="button"
              accessibilityLabel="Cancel Ride"
              onPress={handleCancel}
              style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
            >
              <View style={[styles.iconWrap, styles.dangerIconWrap]}>
                <CancelIcon />
              </View>
              <View style={styles.textWrap}>
                <Text style={[styles.rowTitle, styles.dangerText]}>
                  Cancel Ride
                </Text>
                <Text style={styles.rowSubtitle}>
                  End this trip request now
                </Text>
              </View>
            </Pressable>
          </>
        ) : null}
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingBottom: tokens.spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
    paddingVertical: tokens.spacing.md,
    borderRadius: tokens.radii.md,
  },
  rowPressed: {
    backgroundColor: tokens.colors.surface,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dangerIconWrap: {
    backgroundColor: tokens.colors.errorSurface,
  },
  textWrap: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  dangerText: {
    color: tokens.colors.error,
  },
  rowSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: tokens.colors.border,
  },
});
