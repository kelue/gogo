import React, { useMemo, useState } from 'react';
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
import Svg, { Circle, Path } from 'react-native-svg';
import { Button } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import type { CompleteProfilePayload, UserDto } from '../../lib/types';
import { checkPasswordRules } from '../../lib/validation';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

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

function RuleCheck({ met, label }: { met: boolean; label: string }) {
  const color = met ? tokens.colors.success : '#A0A0A0';
  return (
    <View style={styles.ruleRow}>
      <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
        <Circle cx={12} cy={12} r={9} stroke={color} strokeWidth={1.8} />
        <Path
          d="M8.5 12.5L10.8 14.8L15.8 9.5"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </Svg>
      <Text style={[styles.ruleText, met && styles.ruleTextMet]}>{label}</Text>
    </View>
  );
}

export default function CompleteProfileScreen() {
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);

  const [fullName, setFullName] = useState(user?.full_name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const rules = useMemo(() => checkPasswordRules(password), [password]);

  const handleProceed = async () => {
    if (submitting) {
      return;
    }
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim().toLowerCase();

    if (!trimmedName) {
      setErrorMessage('Enter your full name.');
      return;
    }
    if (trimmedEmail && !trimmedEmail.includes('@')) {
      setErrorMessage('Enter a valid email address.');
      return;
    }
    if (password && !rules.isValid) {
      setErrorMessage('Password must meet all requirements below.');
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const payload: CompleteProfilePayload = {
        full_name: trimmedName,
      };
      if (trimmedEmail) {
        payload.email = trimmedEmail;
      }
      if (password) {
        payload.password = password;
      }
      const updated = await apiFetch<UserDto>('/api/v1/auth/complete-profile', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      setUser(updated);
      router.push('/(auth)/profile-photo');
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMessage(err.message);
      } else {
        setErrorMessage('Could not save your account details. Please try again.');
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
            <Text style={styles.title}>{'Create an\nAccount'}</Text>
            <Text style={styles.subtitle}>
              Create your account and gain access to all the features GoGo has to offer.
            </Text>

            <View style={styles.form}>
              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Full Name</Text>
                <TextInput
                  testID="complete-name-input"
                  value={fullName}
                  onChangeText={(text) => {
                    setFullName(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Enter Full Name"
                  placeholderTextColor="#A0A0A0"
                  autoCapitalize="words"
                  editable={!submitting}
                  style={styles.pillInput}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>E-mail Address</Text>
                <TextInput
                  testID="complete-email-input"
                  value={email}
                  onChangeText={(text) => {
                    setEmail(text);
                    if (errorMessage) setErrorMessage(null);
                  }}
                  placeholder="Enter E-mail Address"
                  placeholderTextColor="#A0A0A0"
                  autoCapitalize="none"
                  keyboardType="email-address"
                  editable={!submitting}
                  style={styles.pillInput}
                />
              </View>

              <View style={styles.fieldGroup}>
                <Text style={styles.label}>Create Password</Text>
                <View style={styles.passwordWrap}>
                  <TextInput
                    testID="complete-password-input"
                    value={password}
                    onChangeText={(text) => {
                      setPassword(text);
                      if (errorMessage) setErrorMessage(null);
                    }}
                    placeholder="aSuperCoolPassword"
                    placeholderTextColor="#A0A0A0"
                    secureTextEntry={!showPassword}
                    autoCapitalize="none"
                    editable={!submitting}
                    style={styles.passwordInput}
                  />
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel="Toggle password visibility"
                    hitSlop={8}
                    onPress={() => setShowPassword((prev) => !prev)}
                  >
                    <EyeIcon visible={showPassword} />
                  </Pressable>
                </View>
              </View>

              <View style={styles.rulesList}>
                <RuleCheck met={rules.minLength} label="8 characters long" />
                <RuleCheck
                  met={rules.hasUppercase}
                  label="At least one uppercase letter"
                />
                <RuleCheck
                  met={rules.hasSpecial}
                  label="At least one special character (e.g. ! @ # $ &)"
                />
              </View>

              {errorMessage ? (
                <Text
                  testID="complete-profile-error"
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
              testID="complete-profile-proceed-button"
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
    paddingTop: 48,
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
  subtitle: {
    marginTop: 12,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#707070',
    maxWidth: 290,
  },
  form: {
    marginTop: 32,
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
  rulesList: {
    gap: 10,
    marginTop: 2,
  },
  ruleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 9,
  },
  ruleText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    color: '#A0A0A0',
  },
  ruleTextMet: {
    color: tokens.colors.success,
    fontFamily: tokens.fonts.medium,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.caption.fontSize,
    color: tokens.colors.error,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xl,
  },
  proceedButton: {
    width: '100%',
    height: 48,
  },
});
