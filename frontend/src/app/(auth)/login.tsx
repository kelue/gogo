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
import Svg, { Path } from 'react-native-svg';
import { NigeriaFlagIcon } from '../../../assets/figma';
import { Button, useToast } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import {
  formatNigerianNationalPhone,
  toE164Nigeria,
} from '../../lib/phone';
import type { OtpRequestPayload, OtpRequestResponse } from '../../lib/types';
import { tokens } from '../../theme/tokens';

function ChevronDown() {
  return (
    <Svg width={14} height={14} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 9L12 15L18 9"
        stroke={tokens.colors.white}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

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
            <Text style={styles.title}>{'Welcome\nto GoGo.'}</Text>

            <View style={styles.fieldGroup}>
              <Text style={styles.label}>Phone Number</Text>
              <View
                style={[
                  styles.phoneRow,
                  isFocused && styles.phoneRowFocused,
                  errorMessage ? styles.phoneRowError : null,
                ]}
              >
                <View style={styles.countryChip}>
                  <NigeriaFlagIcon width={20} height={14} />
                  <Text style={styles.countryCode}>+234</Text>
                  <ChevronDown />
                </View>

                <TextInput
                  testID="phone-input"
                  accessibilityLabel="Nigerian phone number"
                  value={phoneInput}
                  onChangeText={handlePhoneChange}
                  onFocus={() => setIsFocused(true)}
                  onBlur={() => setIsFocused(false)}
                  onSubmitEditing={handleProceed}
                  placeholder="811-391-8452"
                  placeholderTextColor="#A0A0A0"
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

            <Button
              testID="proceed-button"
              title="Proceed"
              loading={submitting}
              disabled={submitting}
              onPress={handleProceed}
              style={styles.proceedButton}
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
    paddingTop: 56,
    paddingBottom: tokens.spacing.xl,
  },
  topSection: {
    flex: 1,
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: 32,
    lineHeight: 36,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  fieldGroup: {
    marginTop: 40,
  },
  label: {
    fontFamily: tokens.fonts.medium,
    fontSize: 14,
    lineHeight: 18,
    color: tokens.colors.black,
    marginBottom: 10,
  },
  phoneRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 52,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
    paddingLeft: 5,
    paddingRight: 18,
    gap: 16,
  },
  phoneRowFocused: {
    borderColor: tokens.colors.black,
  },
  phoneRowError: {
    borderColor: tokens.colors.error,
    backgroundColor: tokens.colors.errorSurface,
  },
  countryChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: tokens.colors.black,
    borderRadius: 52,
    paddingHorizontal: 14,
    height: 42,
  },
  countryCode: {
    fontFamily: tokens.fonts.medium,
    fontSize: 15,
    color: tokens.colors.white,
  },
  input: {
    flex: 1,
    height: '100%',
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: tokens.colors.black,
    paddingVertical: 0,
  },
  errorText: {
    marginTop: tokens.spacing.sm,
    marginLeft: tokens.spacing.xs,
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.error,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xxl,
    gap: 18,
  },
  emailLinkWrap: {
    alignSelf: 'center',
    paddingVertical: 4,
    paddingHorizontal: tokens.spacing.sm,
  },
  emailLinkPressed: {
    opacity: 0.65,
  },
  emailLinkText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 15,
    color: '#A0A0A0',
    textDecorationLine: 'underline',
  },
  proceedButton: {
    width: '100%',
    height: 48,
  },
});
