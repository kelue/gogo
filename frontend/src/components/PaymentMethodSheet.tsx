import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import Svg, { Path, Rect } from 'react-native-svg';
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
import { useAuthStore } from '../store/authStore';
import { tokens } from '../theme/tokens';
import { BottomSheet, Button, Card, useToast } from './ui';

export interface PaymentMethodSheetProps {
  visible: boolean;
  onClose: () => void;
  ride: RideDto;
  onPaymentSuccess: (response: PayRideResponse) => void;
  onAlreadyPaid?: () => void;
}

interface PaymentMethodOption {
  method: PaymentMethod;
  label: string;
  subtitle: string;
  testID: string;
}

function PaymentIcon({ method }: { method: PaymentMethod }) {
  switch (method) {
    case 'cash':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Rect
            x={2}
            y={6}
            width={20}
            height={12}
            rx={2}
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
          />
          <Path
            d="M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z"
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
          />
        </Svg>
      );
    case 'bank_transfer':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Path
            d="M3 10L12 4L21 10M5 10V18M10 10V18M14 10V18M19 10V18M3 20H21"
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </Svg>
      );
    case 'ussd':
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Rect
            x={6}
            y={2}
            width={12}
            height={20}
            rx={2.5}
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
          />
          <Path
            d="M10 18H14"
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
            strokeLinecap="round"
          />
        </Svg>
      );
    case 'card':
    default:
      return (
        <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
          <Rect
            x={2}
            y={5}
            width={20}
            height={14}
            rx={2.5}
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
          />
          <Path
            d="M2 10H22"
            stroke={tokens.colors.textPrimary}
            strokeWidth={2}
          />
        </Svg>
      );
  }
}

export function PaymentMethodSheet({
  visible,
  onClose,
  ride,
  onPaymentSuccess,
  onAlreadyPaid,
}: PaymentMethodSheetProps) {
  const toast = useToast();
  const cardDisplayLabel = useAuthStore(
    (state) => state.user?.card_display_label,
  );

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

  const options: PaymentMethodOption[] = [
    {
      method: 'cash',
      label: 'Cash',
      subtitle: 'Pay your driver directly in Naira',
      testID: 'payment-method-cash',
    },
    {
      method: 'bank_transfer',
      label: 'Bank Transfer',
      subtitle: 'Instant Nigerian bank transfer',
      testID: 'payment-method-bank_transfer',
    },
    {
      method: 'ussd',
      label: 'USSD',
      subtitle: 'Pay with your bank USSD code',
      testID: 'payment-method-ussd',
    },
    {
      method: 'card',
      label: 'Credit/Debit Card',
      subtitle: cardDisplayLabel ?? 'Visa / Mastercard on file',
      testID: 'payment-method-card',
    },
  ];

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
        // Keep the idempotency key intact on failure so retries remain idempotent.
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
      title={receipt ? 'Payment Receipt' : 'Select Payment Method'}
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

          <Button
            testID="payment-receipt-done-button"
            title="Done"
            onPress={onClose}
            style={styles.doneButton}
          />
        </View>
      ) : (
        <View style={styles.content}>
          <Card
            variant="surface"
            padding={tokens.spacing.md}
            style={styles.amountCard}
          >
            <Text style={styles.amountLabel}>Amount due</Text>
            <Text testID="payment-sheet-fare" style={styles.amountValue}>
              {formatNaira(ride.final_fare_kobo)}
            </Text>
          </Card>

          {payError ? (
            <View
              testID="payment-error-banner"
              accessibilityRole="alert"
              style={styles.errorBanner}
            >
              <Text style={styles.errorText}>{payError}</Text>
            </View>
          ) : null}

          <View style={styles.methodList}>
            {options.map((option, index) => {
              const isSelectedSubmitting = submittingMethod === option.method;
              return (
                <React.Fragment key={option.method}>
                  {index > 0 ? <View style={styles.divider} /> : null}
                  <Pressable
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
                      isPaying && !isSelectedSubmitting && styles.methodDisabled,
                      pressed && !isPaying && styles.methodPressed,
                    ]}
                  >
                    <View style={styles.iconWrap}>
                      <PaymentIcon method={option.method} />
                    </View>
                    <View style={styles.methodTextWrap}>
                      <Text style={styles.methodTitle}>{option.label}</Text>
                      <Text style={styles.methodSubtitle} numberOfLines={1}>
                        {option.subtitle}
                      </Text>
                    </View>
                    {isSelectedSubmitting ? (
                      <ActivityIndicator
                        size="small"
                        color={tokens.colors.black}
                      />
                    ) : (
                      <Text style={styles.chevron}>→</Text>
                    )}
                  </Pressable>
                </React.Fragment>
              );
            })}
          </View>
        </View>
      )}
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: tokens.spacing.md,
  },
  amountCard: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderRadius: tokens.radii.md,
  },
  amountLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textSecondary,
  },
  amountValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h2.fontSize,
    color: tokens.colors.textPrimary,
  },
  errorBanner: {
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: tokens.spacing.sm,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.errorSurface,
    borderWidth: 1,
    borderColor: tokens.colors.error,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.error,
  },
  methodList: {
    borderWidth: 1,
    borderColor: tokens.colors.border,
    borderRadius: tokens.radii.card,
    paddingHorizontal: tokens.spacing.md,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
    paddingVertical: tokens.spacing.md,
  },
  methodPressed: {
    opacity: 0.75,
  },
  methodDisabled: {
    opacity: 0.5,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  methodTextWrap: {
    flex: 1,
    gap: 2,
  },
  methodTitle: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  methodSubtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
  chevron: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.textSecondary,
  },
  divider: {
    height: 1,
    backgroundColor: tokens.colors.border,
  },
  receiptContainer: {
    alignItems: 'center',
    gap: tokens.spacing.md,
    paddingTop: tokens.spacing.xs,
  },
  receiptTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    color: tokens.colors.textPrimary,
  },
  receiptAmount: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h1.fontSize,
    color: tokens.colors.textPrimary,
  },
  receiptCard: {
    width: '100%',
    gap: tokens.spacing.sm,
    borderRadius: tokens.radii.md,
  },
  receiptRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  receiptLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textSecondary,
  },
  receiptValue: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.textPrimary,
  },
  receiptSuccessValue: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.success,
  },
  doneButton: {
    width: '100%',
    marginTop: tokens.spacing.xs,
  },
});
