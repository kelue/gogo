import React, { useState } from 'react';
import {
  KeyboardAvoidingView,
  Linking,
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
import { Button, useToast } from '../../../../components/ui';
import { ApiClientError, apiFetch } from '../../../../lib/apiClient';
import type {
  ReportCategory,
  ReportRidePayload,
  RideReportDto,
} from '../../../../lib/types';
import { tokens } from '../../../../theme/tokens';

const CATEGORIES: Array<{ id: ReportCategory; label: string }> = [
  { id: 'unsafe_driver_behaviour', label: 'Unsafe Driver Behaviour' },
  { id: 'incorrect_fare', label: 'Incorrect Fare' },
  { id: 'vehicle_problems', label: 'Vehicle Problems' },
  { id: 'other', label: 'Other' },
];

function BackArrow() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path
        d="M19 12H5M12 19L5 12L12 5"
        stroke={tokens.colors.black}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function ChevronDown({ open }: { open: boolean }) {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path
        d={open ? 'M6 15L12 9L18 15' : 'M6 9L12 15L18 9'}
        stroke={tokens.colors.black}
        strokeWidth={2.2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export default function ReportRideScreen() {
  const router = useRouter();
  const toast = useToast();
  const params = useLocalSearchParams<{ id?: string | string[] }>();
  const rideId = Array.isArray(params.id) ? params.id[0] : params.id;

  const [dropdownOpen, setDropdownOpen] = useState(true);
  const [selectedCategory, setSelectedCategory] =
    useState<ReportCategory | null>(null);
  const [details, setDetails] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const selectedLabel =
    CATEGORIES.find((c) => c.id === selectedCategory)?.label ??
    'Select an Issue';

  const handleEmergencyCall = async () => {
    try {
      await Linking.openURL('tel:112');
    } catch {
      toast.show('Unable to open dialer. Call 112 for emergencies.', 'error');
    }
  };

  const handleSubmit = async () => {
    if (!rideId || !selectedCategory || submitting) {
      return;
    }
    setSubmitting(true);
    setErrorMessage(null);
    try {
      const payload: ReportRidePayload = {
        category: selectedCategory,
        ...(details.trim() ? { details: details.trim() } : {}),
      };
      await apiFetch<RideReportDto>(
        `/api/v1/rides/${encodeURIComponent(rideId)}/report`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        },
      );
      toast.show('Ride Report submitted.', 'success');
      router.back();
    } catch (err) {
      setErrorMessage(
        err instanceof ApiClientError
          ? err.message
          : 'Could not submit report. Please try again.',
      );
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
        <View style={styles.topRow}>
          <Text style={styles.eyebrow}>Report Ride</Text>
          <Pressable
            testID="report-back-button"
            accessibilityRole="button"
            onPress={() => router.back()}
            style={({ pressed }) => [styles.backRow, pressed && styles.pressed]}
          >
            <BackArrow />
            <Text style={styles.backText}>Back</Text>
          </Pressable>
        </View>

        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.fieldGroup}>
            <Text style={styles.label}>What&apos;s wrong?</Text>
            <Pressable
              testID="report-category-trigger"
              accessibilityRole="button"
              onPress={() => setDropdownOpen((prev) => !prev)}
              style={styles.selectTrigger}
            >
              <Text style={styles.selectText}>{selectedLabel}</Text>
              <ChevronDown open={dropdownOpen} />
            </Pressable>
          </View>

          {dropdownOpen ? (
            <View style={styles.optionsCard}>
              {CATEGORIES.map((cat, idx) => {
                const active = selectedCategory === cat.id;
                return (
                  <React.Fragment key={cat.id}>
                    {idx > 0 ? <View style={styles.divider} /> : null}
                    <Pressable
                      testID={`report-category-${cat.id}`}
                      accessibilityRole="button"
                      accessibilityState={{ selected: active }}
                      onPress={() => {
                        setSelectedCategory(cat.id);
                        setDropdownOpen(false);
                        setErrorMessage(null);
                      }}
                      style={({ pressed }) => [
                        styles.optionRow,
                        pressed && styles.pressed,
                      ]}
                    >
                      <Text
                        style={[
                          styles.optionText,
                          active && styles.optionTextActive,
                        ]}
                      >
                        {cat.label}
                      </Text>
                      {active ? <View style={styles.activeDot} /> : null}
                    </Pressable>
                  </React.Fragment>
                );
              })}
            </View>
          ) : null}

          <View style={styles.fieldGroup}>
            <Text style={styles.label}>Additional details (optional)</Text>
            <TextInput
              testID="report-details-input"
              value={details}
              onChangeText={setDetails}
              placeholder="Tell us what happened..."
              placeholderTextColor="#A0A0A0"
              multiline
              numberOfLines={4}
              maxLength={500}
              editable={!submitting}
              textAlignVertical="top"
              style={styles.detailsInput}
            />
          </View>

          {errorMessage ? (
            <Text
              testID="report-error"
              accessibilityRole="alert"
              style={styles.errorText}
            >
              {errorMessage}
            </Text>
          ) : null}
        </ScrollView>

        <View style={styles.footer}>
          <Pressable
            testID="emergency-call-button"
            accessibilityRole="button"
            onPress={() => void handleEmergencyCall()}
            style={({ pressed }) => [
              styles.emergencyButton,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.emergencyText}>Call Emergency Services</Text>
          </Pressable>

          <Button
            testID="submit-report-button"
            title="Report this Ride"
            loading={submitting}
            disabled={!selectedCategory || submitting}
            onPress={() => void handleSubmit()}
            style={[
              styles.submitButton,
              !selectedCategory && styles.submitDisabled,
            ]}
          />
        </View>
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
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.md,
  },
  eyebrow: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: '#636363',
  },
  backRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  backText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.black,
  },
  pressed: {
    opacity: 0.72,
  },
  scrollContent: {
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xl,
    gap: 18,
  },
  fieldGroup: {
    gap: 10,
  },
  label: {
    fontFamily: tokens.fonts.medium,
    fontSize: 14,
    color: tokens.colors.black,
  },
  selectTrigger: {
    height: 50,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: 22,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  selectText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: tokens.colors.black,
  },
  optionsCard: {
    backgroundColor: '#F7F7F7',
    borderRadius: 16,
    paddingHorizontal: 20,
    paddingVertical: 6,
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 16,
  },
  optionText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    color: tokens.colors.black,
  },
  optionTextActive: {
    fontFamily: tokens.fonts.semibold,
  },
  activeDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.colors.black,
  },
  divider: {
    height: 1,
    backgroundColor: '#E5E5E5',
  },
  detailsInput: {
    minHeight: 112,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    paddingHorizontal: 18,
    paddingVertical: 14,
    fontFamily: tokens.fonts.regular,
    fontSize: 15,
    color: tokens.colors.black,
  },
  errorText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.error,
  },
  footer: {
    paddingHorizontal: tokens.spacing.xl,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.xl,
    gap: 12,
  },
  emergencyButton: {
    height: 48,
    borderRadius: 42,
    backgroundColor: '#9F0000',
    alignItems: 'center',
    justifyContent: 'center',
  },
  emergencyText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 16,
    color: tokens.colors.white,
  },
  submitButton: {
    width: '100%',
    height: 48,
  },
  submitDisabled: {
    opacity: 0.35,
  },
});
