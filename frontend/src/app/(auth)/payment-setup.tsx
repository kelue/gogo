import React, { useState } from 'react';
import {
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { Button, useToast } from '../../components/ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import type { PatchMePayload, PaymentMethod, UserDto } from '../../lib/types';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

const MOCK_CARD_LABELS = ['Mock Visa •••• 4242', 'Mock Mastercard •••• 5555'];

interface MethodRow {
  id: PaymentMethod;
  label: string;
}

const METHODS: MethodRow[] = [
  { id: 'cash', label: 'Cash' },
  { id: 'bank_transfer', label: 'Bank Transfer' },
  { id: 'ussd', label: 'USSD' },
  { id: 'card', label: 'Credit/Debit Card' },
];

function MethodIcon({ id, active }: { id: PaymentMethod; active: boolean }) {
  const color = active ? tokens.colors.black : '#404040';
  if (id === 'cash') {
    return (
      <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
        <Rect x={2.5} y={6} width={19} height={12} rx={2} stroke={color} strokeWidth={1.8} />
        <Circle cx={12} cy={12} r={2.6} stroke={color} strokeWidth={1.8} />
      </Svg>
    );
  }
  if (id === 'bank_transfer') {
    return (
      <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
        <Path d="M3 10L12 4L21 10H3Z" stroke={color} strokeWidth={1.8} strokeLinejoin="round" />
        <Path
          d="M6 10V18M10 10V18M14 10V18M18 10V18M3 18H21"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  if (id === 'ussd') {
    return (
      <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
        <Path
          d="M5 9H19M5 15H19M10 4L8 20M16 4L14 20"
          stroke={color}
          strokeWidth={1.8}
          strokeLinecap="round"
        />
      </Svg>
    );
  }
  return (
    <Svg width={28} height={28} viewBox="0 0 24 24" fill="none">
      <Rect x={2.5} y={5.5} width={19} height={13} rx={2.5} stroke={color} strokeWidth={1.8} />
      <Path d="M2.5 10H21.5" stroke={color} strokeWidth={1.8} />
    </Svg>
  );
}

function SelectedCheck() {
  return (
    <Svg width={24} height={24} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={12} r={9.5} stroke={tokens.colors.black} strokeWidth={1.8} />
      <Path
        d="M8.5 12.2L10.8 14.5L15.8 9.2"
        stroke={tokens.colors.black}
        strokeWidth={1.9}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function PaymentSetupScreen() {
  const router = useRouter();
  const toast = useToast();
  const setUser = useAuthStore((state) => state.setUser);
  const setPendingAccountSetup = useAuthStore(
    (state) => state.setPendingAccountSetup,
  );

  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('cash');
  const [selectedCardLabel, setSelectedCardLabel] = useState<string>(
    MOCK_CARD_LABELS[0],
  );
  const [saving, setSaving] = useState(false);

  const finishSetup = () => {
    setPendingAccountSetup(false);
    toast.show('Account Created Successfully.', 'success');
    router.replace('/(app)');
  };

  const handleProceed = async () => {
    if (saving) {
      return;
    }
    setSaving(true);
    try {
      const payload: PatchMePayload = {
        default_payment_method: selectedMethod,
      };
      if (selectedMethod === 'card') {
        payload.card_display_label = selectedCardLabel;
      }
      const updated = await apiFetch<UserDto>('/api/v1/me', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      setUser(updated);
      finishSetup();
    } catch (err) {
      const msg =
        err instanceof ApiClientError
          ? err.message
          : 'Could not save payment preference.';
      toast.show(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <ScrollView contentContainerStyle={styles.scrollContent}>
        <View>
          <View style={styles.headerRow}>
            <Text style={styles.title}>{'Add payment\nmethod'}</Text>
            <Pressable
              testID="payment-setup-skip"
              accessibilityRole="button"
              onPress={finishSetup}
              hitSlop={10}
              style={({ pressed }) => [pressed && styles.pressed]}
            >
              <Text style={styles.skipText}>Skip</Text>
            </Pressable>
          </View>
          <Text style={styles.subtitle}>
            Choose your preferred method. You can change this later in settings.
          </Text>

          <View style={styles.methodsList}>
            {METHODS.map((method) => {
              const active = selectedMethod === method.id;
              return (
                <Pressable
                  key={method.id}
                  testID={`payment-method-${method.id}`}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  onPress={() => setSelectedMethod(method.id)}
                  style={({ pressed }) => [
                    styles.methodRow,
                    pressed && styles.pressed,
                  ]}
                >
                  <View style={styles.methodLeft}>
                    <MethodIcon id={method.id} active={active} />
                    <Text
                      style={[
                        styles.methodLabel,
                        active && styles.methodLabelActive,
                      ]}
                    >
                      {method.label}
                    </Text>
                  </View>
                  {active ? <SelectedCheck /> : null}
                </Pressable>
              );
            })}
          </View>

          {selectedMethod === 'card' ? (
            <View style={styles.mockCardBox}>
              <Text style={styles.mockCardTitle}>
                Select a mock card label (demo only — no card numbers stored)
              </Text>
              <View style={styles.mockCardChips}>
                {MOCK_CARD_LABELS.map((label) => {
                  const chosen = selectedCardLabel === label;
                  return (
                    <Pressable
                      key={label}
                      testID={`mock-card-${label}`}
                      accessibilityRole="button"
                      onPress={() => setSelectedCardLabel(label)}
                      style={[
                        styles.mockChip,
                        chosen && styles.mockChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.mockChipText,
                          chosen && styles.mockChipTextActive,
                        ]}
                      >
                        {label}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ) : null}
        </View>

        <View style={styles.bottomSection}>
          <Button
            testID="payment-setup-proceed-button"
            title="Proceed"
            loading={saving}
            disabled={saving}
            onPress={() => void handleProceed()}
            style={styles.proceedButton}
          />
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  scrollContent: {
    flexGrow: 1,
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: 48,
    paddingBottom: tokens.spacing.xl,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  title: {
    fontFamily: tokens.fonts.bold,
    fontSize: 32,
    lineHeight: 36,
    color: tokens.colors.black,
    letterSpacing: -0.5,
  },
  skipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 16,
    color: tokens.colors.black,
    marginTop: 4,
  },
  subtitle: {
    marginTop: 12,
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#707070',
    maxWidth: 300,
  },
  methodsList: {
    marginTop: 40,
    gap: 32,
  },
  methodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  methodLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  methodLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 28,
    lineHeight: 34,
    color: '#404040',
    letterSpacing: -0.5,
  },
  methodLabelActive: {
    color: tokens.colors.black,
    fontFamily: tokens.fonts.medium,
  },
  pressed: {
    opacity: 0.65,
  },
  mockCardBox: {
    marginTop: 28,
    padding: tokens.spacing.md,
    borderRadius: tokens.radii.md,
    backgroundColor: tokens.colors.surface,
    gap: tokens.spacing.sm,
  },
  mockCardTitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 18,
    color: tokens.colors.textSecondary,
  },
  mockCardChips: {
    gap: tokens.spacing.sm,
  },
  mockChip: {
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: tokens.radii.pill,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.white,
  },
  mockChipActive: {
    borderColor: tokens.colors.black,
    backgroundColor: tokens.colors.black,
  },
  mockChipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 14,
    color: tokens.colors.textPrimary,
  },
  mockChipTextActive: {
    color: tokens.colors.white,
  },
  bottomSection: {
    paddingTop: tokens.spacing.xl,
  },
  proceedButton: {
    width: '100%',
    height: 48,
  },
});
