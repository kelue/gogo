import React, { useEffect, useRef } from 'react';
import {
  Image,
  Platform,
  Pressable,
  Share,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { formatNaira } from '../lib/currency';
import type { RideDto } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, useToast } from './ui';

const ICON_SHARE = require('../../assets/figma/booking/icon-share.png');
const ICON_CANCEL = require('../../assets/figma/booking/icon-cancel.png');
const ICON_REPORT = require('../../assets/figma/booking/icon-report.png');

export interface RideOptionsSheetProps {
  visible: boolean;
  onClose: () => void;
  ride: RideDto;
  canCancel: boolean;
  onCancelPress: () => void;
  onReportPress: () => void;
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

/**
 * Minimalist 3-row Ride Options sheet matching Figma 36:1347.
 */
export function RideOptionsSheet({
  visible,
  onClose,
  ride,
  canCancel,
  onCancelPress,
  onReportPress,
}: RideOptionsSheetProps) {
  const toast = useToast();
  const pendingActionRef = useRef<(() => void) | null>(null);
  const fallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (fallbackTimerRef.current) {
        clearTimeout(fallbackTimerRef.current);
      }
      pendingActionRef.current = null;
    };
  }, []);

  const flushPendingAction = () => {
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    const action = pendingActionRef.current;
    pendingActionRef.current = null;
    action?.();
  };

  const runAfterClose = (action: () => void) => {
    if (fallbackTimerRef.current) {
      clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
    pendingActionRef.current = action;
    onClose();

    // iOS fires Modal `onDismiss` once UIKit finishes dismissing; keep a 550ms
    // fallback in case Fabric omits it. Android Modal does not fire `onDismiss`.
    const delayMs = Platform.OS === 'ios' ? 550 : 180;
    fallbackTimerRef.current = setTimeout(() => {
      flushPendingAction();
    }, delayMs);
  };

  const handleShare = () => {
    const message = buildShareMessage(ride);
    runAfterClose(() => {
      void Share.share(
        {
          title: 'GoGo Ride Info',
          message,
        },
        {
          subject: 'GoGo Ride Info',
        },
      ).catch(() => {
        toast.show('Could not share ride details right now.', 'error');
      });
    });
  };

  const handleCancel = () => {
    runAfterClose(onCancelPress);
  };

  const handleReport = () => {
    onClose();
    onReportPress();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      onDismiss={flushPendingAction}
      testID="ride-options-sheet"
    >
      <View style={styles.list}>
        <Pressable
          testID="ride-option-share"
          accessibilityRole="button"
          accessibilityLabel="Share Ride Info"
          onPress={handleShare}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Image source={ICON_SHARE} style={styles.icon} resizeMode="contain" />
          <Text style={styles.label}>Share Ride Info</Text>
        </Pressable>

        {canCancel ? (
          <Pressable
            testID="ride-option-cancel"
            accessibilityRole="button"
            accessibilityLabel="Cancel Ride"
            onPress={handleCancel}
            style={({ pressed }) => [styles.row, pressed && styles.pressed]}
          >
            <Image
              source={ICON_CANCEL}
              style={styles.icon}
              resizeMode="contain"
            />
            <Text style={styles.label}>Cancel Ride</Text>
          </Pressable>
        ) : null}

        <Pressable
          testID="ride-option-report"
          accessibilityRole="button"
          accessibilityLabel="Report Ride"
          onPress={handleReport}
          style={({ pressed }) => [styles.row, pressed && styles.pressed]}
        >
          <Image source={ICON_REPORT} style={styles.icon} resizeMode="contain" />
          <Text style={styles.label}>Report Ride</Text>
        </Pressable>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: {
    paddingHorizontal: 15,
    paddingTop: 28,
    paddingBottom: 24,
    gap: 36,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  pressed: {
    opacity: 0.65,
  },
  icon: {
    width: 32,
    height: 32,
  },
  label: {
    fontFamily: tokens.fonts.regular,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
    color: '#000000',
  },
});
