import React, { useEffect, useRef, useState } from 'react';
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Path } from 'react-native-svg';
import { Button, useToast } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import { formatE164ForDisplay } from '../../lib/phone';
import type {
  OtpRequestPayload,
  OtpRequestResponse,
  OtpVerifyPayload,
  OtpVerifyResponse,
} from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

const OTP_LENGTH = 4;
const RESEND_COOLDOWN_SECONDS = 30;

function BackChevron() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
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

function mapVerifyError(err: unknown): string {
  if (err instanceof ApiClientError) {
    switch (err.code) {
      case 'OTP_INVALID':
        return 'Incorrect OTP. Kindly check and try again.';
      case 'OTP_LOCKED':
        return 'Too many incorrect attempts. Please request a new code.';
      case 'OTP_EXPIRED':
        return 'Verification code has expired. Please request a new code.';
      default:
        return err.message;
    }
  }
  return 'Could not verify code. Please try again.';
}

export default function OtpScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ phone?: string }>();
  const phone = typeof params.phone === 'string' ? params.phone : '';
  const setSession = useAuthStore((state) => state.setSession);

  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const [code, setCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [cooldown, setCooldown] = useState(RESEND_COOLDOWN_SECONDS);

  const isCoolingDown = cooldown > 0;

  useEffect(() => {
    if (!isCoolingDown) {
      return;
    }
    const timer = setInterval(() => {
      setCooldown((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isCoolingDown]);

  const handleCodeChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setCode(cleaned);
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const handleVerify = async () => {
    if (verifying || !phone) {
      return;
    }
    if (code.length !== OTP_LENGTH) {
      setErrorMessage('Enter the 4-digit verification code.');
      return;
    }

    setVerifying(true);
    setErrorMessage(null);

    try {
      const payload: OtpVerifyPayload = {
        channel: 'phone',
        identifier: phone,
        code,
      };
      const response = await apiFetch<OtpVerifyResponse>(
        '/api/v1/auth/otp/verify',
        {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(payload),
        },
      );
      await setSession(response.token, response.user);
    } catch (err) {
      setErrorMessage(mapVerifyError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resending || cooldown > 0 || !phone) {
      return;
    }

    setResending(true);
    setErrorMessage(null);

    try {
      const payload: OtpRequestPayload = {
        channel: 'phone',
        identifier: phone,
      };
      await apiFetch<OtpRequestResponse>('/api/v1/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(payload),
      });
      setCode('');
      setCooldown(RESEND_COOLDOWN_SECONDS);
      toast.show('A new verification code has been sent.', 'success');
      inputRef.current?.focus();
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not resend verification code. Please try again.');
      }
    } finally {
      setResending(false);
    }
  };

  const formattedPhone = phone ? formatE164ForDisplay(phone) : '';
  const hasError = Boolean(errorMessage);

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.topSection}>
            <Pressable
              testID="otp-back-button"
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() => router.back()}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.pressed,
              ]}
            >
              <BackChevron />
            </Pressable>

            <Text style={styles.title}>Enter OTP</Text>
            <Text style={styles.subtitle}>
              {formattedPhone ? (
                <>
                  We sent a 4-digit code to{' '}
                  <Text style={styles.phoneHighlight}>{formattedPhone}</Text>.
                </>
              ) : (
                'Return to the previous screen to enter your phone number.'
              )}
            </Text>

            <Pressable
              onPress={() => inputRef.current?.focus()}
              style={styles.otpContainer}
            >
              <View style={styles.boxesRow}>
                {Array.from({ length: OTP_LENGTH }).map((_, index) => {
                  const digit = code[index] ?? '';
                  const isActive =
                    !hasError &&
                    (index === code.length ||
                      (code.length === OTP_LENGTH && index === OTP_LENGTH - 1));
                  return (
                    <View
                      key={index}
                      style={[
                        styles.box,
                        isActive && styles.boxActive,
                        digit !== '' && !hasError && styles.boxFilled,
                        hasError && styles.boxError,
                      ]}
                    >
                      <Text
                        style={[
                          styles.boxText,
                          hasError && styles.boxTextError,
                        ]}
                      >
                        {digit}
                      </Text>
                    </View>
                  );
                })}
              </View>

              <TextInput
                ref={inputRef}
                testID="otp-input"
                accessibilityLabel="4-digit verification code"
                value={code}
                onChangeText={handleCodeChange}
                onSubmitEditing={handleVerify}
                keyboardType="number-pad"
                textContentType="oneTimeCode"
                autoComplete="one-time-code"
                autoFocus
                caretHidden
                editable={!verifying && Boolean(phone)}
                maxLength={OTP_LENGTH}
                style={styles.hiddenInput}
              />
            </Pressable>

            {errorMessage ? (
              <View
                testID="otp-error"
                accessibilityRole="alert"
                style={styles.errorBanner}
              >
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <View style={styles.resendRow}>
              {cooldown > 0 ? (
                <Text testID="resend-countdown" style={styles.resendMuted}>
                  Resend code in {cooldown}s
                </Text>
              ) : (
                <Pressable
                  testID="resend-button"
                  accessibilityRole="button"
                  disabled={resending || !phone}
                  onPress={handleResend}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <Text style={styles.resendLink}>
                    {resending ? 'Sending...' : 'Resend code'}
                  </Text>
                </Pressable>
              )}
            </View>
          </View>

          <View style={styles.bottomSection}>
            <Button
              testID="verify-button"
              title="Verify"
              loading={verifying}
              disabled={verifying || code.length !== OTP_LENGTH || !phone}
              onPress={handleVerify}
              style={styles.verifyButton}
            />
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
  },
  topSection: {
    flex: 1,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: tokens.spacing.xl,
  },
  pressed: {
    opacity: 0.65,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h1.fontSize,
    lineHeight: tokens.typography.h1.lineHeight,
    color: tokens.colors.textPrimary,
    letterSpacing: -0.4,
  },
  subtitle: {
    marginTop: tokens.spacing.sm,
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textSecondary,
  },
  phoneHighlight: {
    fontFamily: tokens.fonts.semibold,
    color: tokens.colors.textPrimary,
  },
  otpContainer: {
    marginTop: tokens.spacing.xxl,
    position: 'relative',
  },
  boxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: tokens.spacing.md,
  },
  box: {
    flex: 1,
    height: 64,
    borderRadius: tokens.radii.md,
    borderWidth: 1.5,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: {
    borderColor: tokens.colors.black,
    backgroundColor: tokens.colors.white,
  },
  boxFilled: {
    borderColor: tokens.colors.textPrimary,
    backgroundColor: tokens.colors.white,
  },
  boxError: {
    borderColor: tokens.colors.error,
    backgroundColor: tokens.colors.errorSurface,
  },
  boxText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 26,
    lineHeight: 32,
    color: tokens.colors.textPrimary,
  },
  boxTextError: {
    color: tokens.colors.error,
  },
  hiddenInput: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    opacity: 0.01,
    color: 'transparent',
    backgroundColor: 'transparent',
  },
  errorBanner: {
    marginTop: tokens.spacing.md,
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
    textAlign: 'center',
  },
  resendRow: {
    marginTop: tokens.spacing.xl,
    alignItems: 'center',
  },
  resendMuted: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textMuted,
  },
  resendLink: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
    textDecorationLine: 'underline',
  },
  bottomSection: {
    paddingTop: tokens.spacing.xxl,
  },
  verifyButton: {
    width: '100%',
    height: 52,
  },
});
