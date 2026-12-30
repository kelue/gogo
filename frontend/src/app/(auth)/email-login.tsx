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
import { Button } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import type {
  EmailLoginPayload,
  EmailLoginResponse,
  OtpRequestPayload,
  OtpRequestResponse,
} from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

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

function EyeIcon({ visible }: { visible: boolean }) {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M2 12S5.6 6 12 6C18.4 6 22 12 22 12C22 12 18.4 18 12 18C5.6 18 2 12 2 12Z"
        stroke="#808080"
        strokeWidth={1.8}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <Path
        d="M12 15C13.6569 15 15 13.6569 15 12C15 10.3431 13.6569 9 12 9C10.3431 9 9 10.3431 9 12C9 13.6569 10.3431 15 12 15Z"
        stroke="#808080"
        strokeWidth={1.8}
      />
      {!visible ? (
        <Path
          d="M3 3L21 21"
          stroke="#808080"
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      ) : null}
    </Svg>
  );
}

export default function EmailLoginScreen() {
  const router = useRouter();
  const setSession = useAuthStore((state) => state.setSession);
  const setPendingAccountSetup = useAuthStore(
    (state) => state.setPendingAccountSetup,
  );

  const [mode, setMode] = useState<'password' | 'otp'>('password');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const handleProceed = async () => {
    if (submitting) {
      return;
    }
    const normalizedEmail = email.trim().toLowerCase();
    if (!normalizedEmail || !normalizedEmail.includes('@')) {
      setErrorMessage('Enter a valid email address.');
      return;
    }

    if (mode === 'password' && !password) {
      setErrorMessage('Enter your password.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      if (mode === 'password') {
        const payload: EmailLoginPayload = {
          email: normalizedEmail,
          password,
        };
        const res = await apiFetch<EmailLoginResponse>('/api/v1/auth/login/email', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(payload),
        });
        setPendingAccountSetup(false);
        await setSession(res.token, res.user);
        router.replace('/(app)');
      } else {
        const payload: OtpRequestPayload = {
          channel: 'email',
          identifier: normalizedEmail,
        };
        await apiFetch<OtpRequestResponse>('/api/v1/auth/otp/request', {
          method: 'POST',
          skipAuth: true,
          body: JSON.stringify(payload),
        });
        router.push({
          pathname: '/(auth)/otp',
          params: { channel: 'email', identifier: normalizedEmail },
        });
      }
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Unable to sign in right now. Please try again.');
      }
    } finally {
      setSubmitting(false);
    }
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
            <Pressable
              testID="email-login-back-button"
              accessibilityRole="button"
              accessibilityLabel="Go back"
              onPress={() =>
                router.canGoBack() ? router.back() : router.replace('/(auth)/login')
              }
              style={({ pressed }) => [styles.backButton, pressed && styles.pressed]}
            >
              <BackChevron />
            </Pressable>

            <Text style={styles.title}>{'Sign in to\nGogo.'}</Text>

            <View style={styles.modeToggle}>
              <Pressable
                testID="email-mode-password"
                accessibilityRole="button"
                onPress={() => {
                  setMode('password');
                  setErrorMessage(null);
                }}
                style={[
                  styles.modePill,
                  mode === 'password' && styles.modePillActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeText,
                    mode === 'password' && styles.modeTextActive,
                  ]}
                >
                  Password
                </Text>
              </Pressable>
              <Pressable
                testID="email-mode-otp"
                accessibilityRole="button"
                onPress={() => {
                  setMode('otp');
                  setErrorMessage(null);
                }}
                style={[
                  styles.modePill,
                  mode === 'otp' && styles.modePillActive,
                ]}
              >
                <Text
                  style={[
                    styles.modeText,
                    mode === 'otp' && styles.modeTextActive,
                  ]}
                >
                  E-mail OTP
                </Text>
              </Pressable>
            </View>

            <View style={styles.form}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>E-mail Address</Text>
                <TextInput
                  testID="email-input"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Enter E-mail Address"
                  placeholderTextColor="#A0A0A0"
                  autoCapitalize="none"
                  autoComplete="email"
                  keyboardType="email-address"
                  editable={!submitting}
                  style={styles.pillInput}
                />
              </View>

              {mode === 'password' ? (
                <View style={styles.fieldGroup}>
                  <Text style={styles.label}>Password</Text>
                  <View style={styles.passwordWrap}>
                    <TextInput
                      testID="password-input"
                      value={password}
                      onChangeText={(text) => {
                        setPassword(text);
                        if (errorMessage) setErrorMessage(null);
                      }}
                      placeholder="aSuperCoolPassword"
                      placeholderTextColor="#A0A0A0"
                      secureTextEntry={!showPassword}
                      autoCapitalize="none"
                      autoComplete="password"
                      editable={!submitting}
                      onSubmitEditing={() => void handleProceed()}
                      style={styles.passwordInput}
                    />
                    <Pressable
                      testID="toggle-password-visibility"
                      accessibilityRole="button"
                      accessibilityLabel="Toggle password visibility"
                      hitSlop={8}
                      onPress={() => setShowPassword((prev) => !prev)}
                    >
                      <EyeIcon visible={showPassword} />
                    </Pressable>
                  </View>
                </View>
              ) : (
                <Text style={styles.helperText}>
                  We&apos;ll send a 4-digit verification code to your email address.
                </Text>
              )}

              {errorMessage ? (
                <Text
                  testID="email-login-error"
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
              testID="new-user-signup-link"
              accessibilityRole="button"
              onPress={() => router.replace('/(auth)/login')}
              style={({ pressed }) => [styles.switchLinkWrap, pressed && styles.pressed]}
            >
              <Text style={styles.switchLinkText}>New User? Sign Up instead</Text>
            </Pressable>

            <Button
              testID="email-login-proceed-button"
              title="Proceed"
              loading={submitting}
              disabled={submitting}
              onPress={() => void handleProceed()}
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
    lineHeight: 36,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  modeToggle: {
    flexDirection: 'row',
    backgroundColor: tokens.colors.surface,
    borderRadius: 49,
    padding: 4,
    marginTop: 24,
    gap: 4,
  },
  modePill: {
    flex: 1,
    paddingVertical: 10,
    borderRadius: 49,
    alignItems: 'center',
  },
  modePillActive: {
    backgroundColor: tokens.colors.black,
  },
  modeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.textSecondary,
  },
  modeTextActive: {
    color: tokens.colors.white,
  },
  form: {
    marginTop: 28,
    gap: 20,
  },
  fieldGroup: {
    gap: 10,
  },
  label: {
    fontFamily: tokens.fonts.medium,
    fontSize: 14,
    color: tokens.colors.black,
  },
  pillInput: {
    height: 50,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: 22,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: tokens.colors.black,
  },
  passwordWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: 22,
    gap: 12,
  },
  passwordInput: {
    flex: 1,
    height: '100%',
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: tokens.colors.black,
    paddingVertical: 0,
  },
  helperText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#707070',
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.error,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xxl,
    gap: 18,
  },
  switchLinkWrap: {
    alignSelf: 'center',
    paddingVertical: 4,
    paddingHorizontal: tokens.spacing.sm,
  },
  switchLinkText: {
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
