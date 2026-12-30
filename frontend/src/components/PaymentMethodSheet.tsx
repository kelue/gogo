import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { TripCompleteArt } from '../../assets/figma';
import { ApiClientError, apiFetch, idempotencyKeys } from '../lib/apiClient';
import { formatNaira } from '../lib/currency';
import { getPaymentMethodLabel } from '../lib/rideHistory';
import type {
  PayRidePayload,
  PayRideResponse,
  PaymentDto,
  PaymentMethod,
  RideDto,
} from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, Card, useToast } from './ui';

const ICON_CASH = require('../../assets/figma/booking/icon-cash.png');
const ICON_BANK = require('../../assets/figma/booking/icon-bank.png');
const ICON_USSD = require('../../assets/figma/booking/icon-ussd.png');
const ICON_CARD = require('../../assets/figma/booking/icon-card.png');

export interface PaymentMethodSheetProps {
  visible: boolean;
  onClose: () => void;
  ride: RideDto;
  onPaymentSuccess: (response: PayRideResponse) => void;
  onAlreadyPaid?: () => void;
}

const PAYMENT_OPTIONS: Array<{
  method: PaymentMethod;
  label: string;
  icon: ReturnType<typeof require>;
  testID: string;
}> = [
  {
    method: 'cash',
    label: 'Cash',
    icon: ICON_CASH,
    testID: 'payment-method-cash',
  },
  {
    method: 'bank_transfer',
    label: 'Bank Transfer',
    icon: ICON_BANK,
    testID: 'payment-method-bank_transfer',
  },
  {
    method: 'ussd',
    label: 'USSD',
    icon: ICON_USSD,
    testID: 'payment-method-ussd',
  },
  {
    method: 'card',
    label: 'Credit/Debit Card',
    icon: ICON_CARD,
    testID: 'payment-method-card',
  },
];

/**
 * Minimalist 4-row Payment Method sheet matching Figma 36:1449,
 * with a clean receipt confirmation view once paid.
 */
export function PaymentMethodSheet({
  visible,
  onClose,
  ride,
  onPaymentSuccess,
  onAlreadyPaid,
}: PaymentMethodSheetProps) {
  const toast = useToast();

  const inFlightRef = useRef(false);
  const [submittingMethod, setSubmittingMethod] =
    useState<PaymentMethod | null>(null);
  const [payError, setPayError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<PaymentDto | null>(null);

  useEffect(() => {
    if (visible) {
      setPayError(null);
      if (ride.payment_status !== 'paid') {
        setReceipt(null);
      }
    }
  }, [visible, ride.id, ride.payment_status]);

  const isPaying = submittingMethod !== null;

  const handlePay = async (method: PaymentMethod) => {
    if (inFlightRef.current || isPaying || receipt) {
      return;
    }

    inFlightRef.current = true;
    setSubmittingMethod(method);
    setPayError(null);

    const scope = `pay-${ride.id}`;
    const idempotencyKey = idempotencyKeys.getOrCreate(scope);

    try {
      const payload: PayRidePayload = { method };
      const response = await apiFetch<PayRideResponse>(
        `/api/v1/rides/${encodeURIComponent(ride.id)}/pay`,
        {
          method: 'POST',
          idempotencyKey,
          body: JSON.stringify(payload),
        },
      );

      idempotencyKeys.clear(scope);
      setReceipt(response.payment);
      onPaymentSuccess(response);
      toast.show('Payment confirmed', 'success');
    } catch (err) {
      if (err instanceof ApiClientError && err.code === 'ALREADY_PAID') {
        idempotencyKeys.clear(scope);
        setPayError(err.message);
        onAlreadyPaid?.();
      } else {
        const message =
          err instanceof ApiClientError
            ? err.message
            : 'Could not process payment. Please try again.';
        setPayError(message);
      }
    } finally {
      inFlightRef.current = false;
      setSubmittingMethod(null);
    }
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      dismissible={!isPaying}
      title={receipt ? 'Payment Receipt' : undefined}
      testID="payment-method-sheet"
    >
      {receipt ? (
        <View testID="payment-receipt-view" style={styles.receiptContainer}>
          <TripCompleteArt width={56} height={56} />
          <Text style={styles.receiptTitle}>Payment Successful</Text>
          <Text testID="payment-receipt-amount" style={styles.receiptAmount}>
            {formatNaira(receipt.amount_kobo)}
          </Text>

          <Card
            variant="surface"
            padding={tokens.spacing.md}
            style={styles.receiptCard}
          >
            <View style={styles.receiptRow}>
              <Text style={styles.receiptLabel}>Reference</Text>
              <Text
                testID="payment-receipt-reference"
                style={styles.receiptValue}
              >
                {receipt.reference}
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.receiptRow}>
              <Text style={styles.receiptLabel}>Method</Text>
              <Text style={styles.receiptValue}>
                {getPaymentMethodLabel(receipt.method)}
              </Text>
            </View>
            <View style={styles.divider} />
            <View style={styles.receiptRow}>
              <Text style={styles.receiptLabel}>Status</Text>
              <Text style={styles.receiptSuccessValue}>Paid</Text>
            </View>
          </Card>

          <Pressable
            testID="payment-receipt-done-button"
            accessibilityRole="button"
            onPress={onClose}
            style={({ pressed }) => [
              styles.doneBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.doneBtnText}>Done</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.list}>
          {payError ? (
            <View
              testID="payment-error-banner"
              accessibilityRole="alert"
              style={styles.errorBanner}
            >
              <Text style={styles.errorText}>{payError}</Text>
            </View>
          ) : null}

          {PAYMENT_OPTIONS.map((option) => {
            const isSelectedSubmitting = submittingMethod === option.method;
            return (
              <Pressable
                key={option.method}
                testID={option.testID}
                accessibilityRole="button"
                accessibilityLabel={option.label}
                accessibilityState={{
                  disabled: isPaying,
                  busy: isSelectedSubmitting,
                }}
                disabled={isPaying}
                onPress={() => void handlePay(option.method)}
                style={({ pressed }) => [
                  styles.methodRow,
                  isPaying && !isSelectedSubmitting && styles.disabled,
                  pressed && !isPaying && styles.pressed,
                ]}
              >
                <Image
                  source={option.icon}
                  style={styles.icon}
                  resizeMode="contain"
                />
                <Text style={styles.label}>{option.label}</Text>
                {isSelectedSubmitting ? (
                  <ActivityIndicator
                    size="small"
                    color="#000000"
                    style={styles.spinner}
                  />
                ) : null}
              </Pressable>
            );
          })}
        </View>
      )}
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
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  icon: {
    width: 32,
    height: 32,
  },
  label: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 30,
    lineHeight: 36,
    letterSpacing: -0.6,
    color: '#000000',
  },
  spinner: {
    marginLeft: 8,
  },
  pressed: {
    opacity: 0.65,
  },
  disabled: {
    opacity: 0.4,
  },
  errorBanner: {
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
  receiptContainer: {
    alignItems: 'center',
    gap: 14,
    paddingTop: 8,
    paddingBottom: 8,
  },
  receiptTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: 18,
    lineHeight: 24,
    color: '#000000',
  },
  receiptAmount: {
    fontFamily: tokens.fonts.bold,
    fontSize: 28,
    lineHeight: 34,
    color: '#000000',
  },
  receiptCard: {
    width: '100%',
    gap: 10,
    borderRadius: 12,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  receiptLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    lineHeight: 18,
    color: '#636363',
  },
  receiptValue: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 13,
    lineHeight: 18,
    color: '#000000',
  },
  receiptSuccessValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.success,
  },
  divider: {
    height: 1,
    backgroundColor: tokens.colors.border,
  },
  doneBtn: {
    width: '100%',
    height: 48,
    borderRadius: 42,
    backgroundColor: '#000000',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 6,
  },
  doneBtnText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#FFFFFF',
  },
});
