import React, { useState } from 'react';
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
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { GogoLogo, NigeriaFlagIcon } from '../../../assets/figma';
import { Button, useToast } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import {
  formatNigerianNationalPhone,
  toE164Nigeria,
} from '../../lib/phone';
import type { OtpRequestPayload, OtpRequestResponse } from '../../lib/types';
import { tokens } from '../../theme/tokens';

export default function LoginScreen() {
  const router = useRouter();
  const toast = useToast();
  const [phoneInput, setPhoneInput] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const handlePhoneChange = (text: string) => {
    setPhoneInput(formatNigerianNationalPhone(text));
    if (errorMessage) {
      setErrorMessage(null);
    }
  };

  const handleProceed = async () => {
    if (submitting) {
      return;
    }
    const e164 = toE164Nigeria(phoneInput);
    if (!e164) {
      setErrorMessage('Enter a valid 10-digit Nigerian phone number.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const payload: OtpRequestPayload = {
        channel: 'phone',
        identifier: e164,
      };
      await apiFetch<OtpRequestResponse>('/api/v1/auth/otp/request', {
        method: 'POST',
        skipAuth: true,
        body: JSON.stringify(payload),
      });

      router.push({
        pathname: '/(auth)/otp',
        params: { phone: e164 },
      });
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not send verification code. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleEmailPlaceholder = () => {
    toast.show('Email login is coming in Wave 2.', 'info');
  };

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
            <View style={styles.logoWrap}>
              <GogoLogo width={52} height={52} />
            </View>

            <Text style={styles.title}>Welcome to GoGo.</Text>
            <Text style={styles.subtitle}>
              Enter your phone number to sign in or create an account.
            </Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Phone number</Text>
              <View
                style={[
                  styles.phoneRow,
                  isFocused && styles.phoneRowFocused,
                  errorMessage ? styles.phoneRowError : null,
                ]}
              >
                <View style={styles.countryPrefix}>
                  <NigeriaFlagIcon width={24} height={18} />
                  <Text style={styles.countryCode}>+234</Text>
                </View>

                <View style={styles.divider} />

                <TextInput
                  testID="phone-input"
                  accessibilityLabel="Nigerian phone number"
                  value={phoneInput}
                  onChangeText={handlePhoneChange}
                  onFocus={() => setIsFocused(true)}
                  onBlur={() => setIsFocused(false)}
                  onSubmitEditing={handleProceed}
                  placeholder="801 234 5678"
                  placeholderTextColor={tokens.colors.textMuted}
                  keyboardType="phone-pad"
                  textContentType="telephoneNumber"
                  autoComplete="tel"
                  returnKeyType="done"
                  editable={!submitting}
                  style={styles.input}
                />
              </View>

              {errorMessage ? (
                <Text
                  testID="login-error"
                  accessibilityRole="alert"
                  style={styles.errorText}
                >
                  {errorMessage}
                </Text>
              ) : null}
            </View>
          </View>

          <View style={styles.bottomSection}>
            <Button
              testID="proceed-button"
              title="Proceed"
              loading={submitting}
              disabled={submitting}
              onPress={handleProceed}
              style={styles.proceedButton}
            />

            <Pressable
              testID="email-login-link"
              accessibilityRole="button"
              onPress={handleEmailPlaceholder}
              style={({ pressed }) => [
                styles.emailLinkWrap,
                pressed && styles.emailLinkPressed,
              ]}
            >
              <Text style={styles.emailLinkText}>Log in with E-mail instead</Text>
            </Pressable>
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
    paddingTop: tokens.spacing.xxl,
    paddingBottom: tokens.spacing.xl,
  },
  topSection: {
    flex: 1,
  },
  logoWrap: {
    marginBottom: tokens.spacing.xl,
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
  fieldGroup: {
    marginTop: tokens.spacing.xxl,
  },
  label: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textPrimary,
    marginBottom: tokens.spacing.sm,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 56,
    borderRadius: tokens.radii.md,
    borderWidth: 1.5,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: tokens.spacing.md,
  },
  phoneRowFocused: {
    borderColor: tokens.colors.black,
    backgroundColor: tokens.colors.white,
  },
  phoneRowError: {
    borderColor: tokens.colors.error,
    backgroundColor: tokens.colors.errorSurface,
  },
  countryPrefix: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.sm,
  },
  countryCode: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
  },
  divider: {
    width: 1,
    height: 24,
    backgroundColor: tokens.colors.border,
    marginHorizontal: tokens.spacing.md,
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.body.fontSize + 1,
    color: tokens.colors.textPrimary,
    paddingVertical: 0,
  },
  errorText: {
    marginTop: tokens.spacing.sm,
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.error,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xxl,
    gap: tokens.spacing.lg,
  },
  proceedButton: {
    width: '100%',
    height: 52,
  },
  emailLinkWrap: {
    alignSelf: 'center',
    paddingVertical: tokens.spacing.xs,
    paddingHorizontal: tokens.spacing.sm,
  },
  emailLinkPressed: {
    opacity: 0.65,
  },
  emailLinkText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
    textDecorationLine: 'underline',
  },
});
