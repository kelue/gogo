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
import { formatCountdown } from '../../lib/countdown';
import { formatE164ForDisplay } from '../../lib/phone';
import type {
  AuthChannel,
  OtpRequestPayload,
  OtpRequestResponse,
  OtpVerifyPayload,
  OtpVerifyResponse,
} from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

const OTP_LENGTH = 4;
const PIN_EXPIRY_SECONDS = 300;
const RESEND_THROTTLE_SECONDS = 10;

function BackChevron() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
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
  const params = useLocalSearchParams<{
    phone?: string;
    channel?: string;
    identifier?: string;
  }>();
  const channel: AuthChannel =
    params.channel === 'email' ? 'email' : 'phone';
  const rawIdentifier =
    typeof params.identifier === 'string' && params.identifier.trim()
      ? params.identifier.trim()
      : typeof params.phone === 'string'
        ? params.phone.trim()
        : '';
  const identifier = rawIdentifier;
  const setSession = useAuthStore((state) => state.setSession);
  const setPendingAccountSetup = useAuthStore(
    (state) => state.setPendingAccountSetup,
  );

  const inputRef = useRef<React.ComponentRef<typeof TextInput> | null>(null);
  const [code, setCode] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [verifying, setVerifying] = useState(false);
  const [resending, setResending] = useState(false);
  const [pinExpiresIn, setPinExpiresIn] = useState(PIN_EXPIRY_SECONDS);
  const [resendThrottle, setResendThrottle] = useState(0);

  // Never strand the user on OTP without a phone or email identifier.
  useEffect(() => {
    if (!identifier) {
      router.replace('/(auth)/login');
    }
  }, [identifier, router]);

  const isPinCounting = pinExpiresIn > 0;
  useEffect(() => {
    if (!isPinCounting) {
      return;
    }
    const timer = setInterval(() => {
      setPinExpiresIn((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isPinCounting]);

  const isResendThrottled = resendThrottle > 0;
  useEffect(() => {
    if (!isResendThrottled) {
      return;
    }
    const timer = setInterval(() => {
      setResendThrottle((prev) => (prev <= 1 ? 0 : prev - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, [isResendThrottled]);

  const handleBack = () => {
    if (router.canGoBack()) {
      router.back();
    } else {
      router.replace('/(auth)/login');
    }
  };

  const handleCodeChange = (text: string) => {
    const cleaned = text.replace(/\D/g, '').slice(0, OTP_LENGTH);
    setCode(cleaned);
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const handleVerify = async () => {
    if (verifying || !identifier) {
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
        channel,
        identifier,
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
      const needsSetup = response.is_new_user || !response.user.full_name;
      setPendingAccountSetup(needsSetup);
      await setSession(response.token, response.user);
      if (needsSetup) {
        router.replace('/(auth)/complete-profile');
      } else {
        router.replace('/(app)');
      }
    } catch (err) {
      setErrorMessage(mapVerifyError(err));
    } finally {
      setVerifying(false);
    }
  };

  const handleResend = async () => {
    if (resending || resendThrottle > 0 || !identifier) {
      return;
    }

    setResending(true);
    setErrorMessage(null);

    try {
      const payload: OtpRequestPayload = {
        channel,
        identifier,
      };
      const res = await apiFetch<OtpRequestResponse>('/api/v1/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(payload),
      });
      setCode('');
      setPinExpiresIn(res.expires_in_seconds || PIN_EXPIRY_SECONDS);
      setResendThrottle(RESEND_THROTTLE_SECONDS);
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

  const displayIdentifier = identifier
    ? channel === 'phone'
      ? formatE164ForDisplay(identifier)
      : identifier
    : '';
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
              onPress={handleBack}
              style={({ pressed }) => [
                styles.backButton,
                pressed && styles.pressed,
              ]}
            >
              <BackChevron />
            </Pressable>

            <Text style={styles.title}>{'Enter\nOTP'}</Text>
            <Text style={styles.subtitle}>
              {channel === 'email'
                ? 'Enter the four digit OTP sent to your email address.'
                : 'Enter the four digit OTP sent to your phone number.'}
            </Text>
            {displayIdentifier ? (
              <Text style={styles.phoneCaption}>{displayIdentifier}</Text>
            ) : null}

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
                editable={!verifying && Boolean(identifier)}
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

            <View style={styles.metaBlock}>
              <Text testID="pin-expiry-text" style={styles.metaText}>
                {pinExpiresIn > 0 ? (
                  <>
                    The pin will expire in{' '}
                    <Text style={styles.metaBold}>
                      {formatCountdown(pinExpiresIn)}
                    </Text>
                  </>
                ) : (
                  <Text style={styles.metaExpired}>The pin has expired.</Text>
                )}
              </Text>

              <View style={styles.resendRow}>
                <Text style={styles.metaText}>Didn&apos;t receive OTP? </Text>
                <Pressable
                  testID="resend-button"
                  accessibilityRole="button"
                  disabled={resending || resendThrottle > 0 || !identifier}
                  onPress={handleResend}
                  style={({ pressed }) => [pressed && styles.pressed]}
                >
                  <Text
                    style={[
                      styles.resendLink,
                      (resending || resendThrottle > 0) && styles.resendDisabled,
                    ]}
                  >
                    {resending
                      ? 'Sending...'
                      : resendThrottle > 0
                        ? `Resend OTP (${resendThrottle}s)`
                        : 'Resend OTP'}
                  </Text>
                </Pressable>
              </View>
            </View>
          </View>

          <View style={styles.bottomSection}>
            <Button
              testID="verify-button"
              title="Proceed"
              loading={verifying}
              disabled={verifying || code.length !== OTP_LENGTH || !identifier}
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
    marginBottom: tokens.spacing.lg,
  },
  pressed: {
    opacity: 0.65,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: 32,
    lineHeight: 35,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  subtitle: {
    marginTop: 14,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#707070',
    maxWidth: 260,
  },
  phoneCaption: {
    marginTop: 4,
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.black,
  },
  otpContainer: {
    marginTop: 28,
    position: 'relative',
  },
  boxesRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: 8,
  },
  box: {
    flex: 1,
    height: 92,
    borderRadius: 48,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    alignItems: 'center',
    justifyContent: 'center',
  },
  boxActive: {
    borderColor: tokens.colors.black,
    borderWidth: 1.5,
  },
  boxFilled: {
    borderColor: tokens.colors.textPrimary,
  },
  boxError: {
    borderColor: tokens.colors.error,
    backgroundColor: tokens.colors.errorSurface,
  },
  boxText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 30,
    lineHeight: 36,
    color: tokens.colors.black,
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
  metaBlock: {
    marginTop: 24,
    gap: 4,
  },
  metaText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#707070',
  },
  metaBold: {
    fontFamily: tokens.fonts.bold,
    color: tokens.colors.black,
  },
  metaExpired: {
    fontFamily: tokens.fonts.medium,
    color: tokens.colors.error,
  },
  resendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  resendLink: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    lineHeight: 20,
    color: tokens.colors.black,
  },
  resendDisabled: {
    color: tokens.colors.textMuted,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xxl,
  },
  verifyButton: {
    width: '100%',
    height: 48,
  },
});
