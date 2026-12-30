import React, { useEffect, useState } from 'react';
import {
  FlatList,
  KeyboardAvoidingView,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import Svg, { Circle, Path } from 'react-native-svg';
import { StateView } from '../ui';
import { ApiClientError, apiFetch } from '../../lib/apiClient';
import type { ListLocationsResponse, LocationDto } from '../../lib/types';
import { tokens } from '../../theme/tokens';

const SEARCH_DEBOUNCE_MS = 250;

export interface LocationPickerProps {
  /** Small muted label directly above the giant borderless input. */
  fieldLabel: string;
  /** Large borderless placeholder (e.g. "Enter your location."). */
  searchPlaceholder: string;
  searchTestID: string;
  onBack: () => void;
  onSelectLocation: (location: LocationDto) => void;
  /** Optional selected pickup display rendered above the Destination input (Figma 36:3536). */
  selectedPickupDisplay?: string;
  /** Optional row rendered at the top of the suggestions list (e.g. Current Location). */
  topSlot?: React.ReactNode;
  selectedLocationId?: string | null;
  disabledLocationId?: string | null;
}

function BackArrowIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none">
      <Path
        d="M15 18L9 12L15 6"
        stroke="#000000"
        strokeWidth={2}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function PlaceIcon() {
  return (
    <Svg width={17} height={17} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 21C15.5 17.4 19 14.176 19 10.2C19 6.224 15.866 3 12 3C8.134 3 5 6.224 5 10.2C5 14.176 8.5 17.4 12 21Z"
        stroke="#000000"
        strokeWidth={1.7}
        strokeLinejoin="round"
      />
      <Circle cx={12} cy={10} r={2.3} stroke="#000000" strokeWidth={1.7} />
    </Svg>
  );
}

/**
 * Minimalist open-typography Lagos location picker matching Figma 36:3153,
 * 36:3157, and 36:3536.
 */
export function LocationPicker({
  fieldLabel,
  searchPlaceholder,
  searchTestID,
  onBack,
  onSelectLocation,
  selectedPickupDisplay,
  topSlot,
  selectedLocationId,
  disabledLocationId,
}: LocationPickerProps) {
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');

  useEffect(() => {
    const timer = setTimeout(() => {
      setDebouncedQuery(query.trim());
    }, SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [query]);

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
  } = useQuery({
    queryKey: ['locations', debouncedQuery],
    queryFn: () => {
      const search = debouncedQuery
        ? `?q=${encodeURIComponent(debouncedQuery)}`
        : '';
      return apiFetch<ListLocationsResponse>(`/api/v1/locations${search}`);
    },
  });

  const locations = data?.locations ?? [];
  const errorMessage =
    error instanceof ApiClientError
      ? error.message
      : 'Unable to load Lagos locations. Check your connection and try again.';

  return (
    <SafeAreaView style={styles.safeArea}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.topRow}>
          <Pressable
            testID="picker-back-button"
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={onBack}
            hitSlop={12}
            style={({ pressed }) => [styles.backBtn, pressed && styles.pressed]}
          >
            <BackArrowIcon />
          </Pressable>
        </View>

        {selectedPickupDisplay ? (
          <Pressable
            testID="selected-pickup-summary"
            accessibilityRole="button"
            accessibilityLabel={`Selected pickup: ${selectedPickupDisplay}. Tap to change.`}
            onPress={onBack}
            style={({ pressed }) => [
              styles.pickupDisplayBlock,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.fieldLabel}>Pick up location</Text>
            <Text style={styles.pickupDisplayText} numberOfLines={2}>
              {selectedPickupDisplay}
            </Text>
          </Pressable>
        ) : null}

        <View
          style={[
            styles.activeFieldBlock,
            selectedPickupDisplay && styles.activeFieldSpaced,
          ]}
        >
          <Text style={styles.fieldLabel}>{fieldLabel}</Text>
          <View style={styles.inputRow}>
            <TextInput
              testID={searchTestID}
              accessibilityLabel={searchPlaceholder}
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              placeholderTextColor="#9B9B9B"
              returnKeyType="search"
              autoCorrect={false}
              autoFocus
              multiline
              style={styles.giantInput}
            />
            {query.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                hitSlop={10}
                style={styles.clearButton}
              >
                <Text style={styles.clearText}>×</Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {isLoading ? (
          <StateView
            testID="locations-loading"
            mode="loading"
            title="Searching Lagos locations..."
            style={styles.stateContainer}
          />
        ) : isError ? (
          <StateView
            testID="locations-error"
            mode="error"
            title="Could not load locations"
            description={errorMessage}
            onRetry={() => void refetch()}
            style={styles.stateContainer}
          />
        ) : locations.length === 0 ? (
          <StateView
            testID="locations-empty"
            mode="empty"
            title="No locations found"
            description={
              debouncedQuery
                ? `No results matched "${debouncedQuery}". Try another Lagos street or landmark.`
                : 'No Lagos locations are currently available.'
            }
            style={styles.stateContainer}
          />
        ) : (
          <FlatList
            data={locations}
            keyExtractor={(item) => item.id}
            keyboardShouldPersistTaps="handled"
            contentContainerStyle={styles.listContent}
            showsVerticalScrollIndicator={false}
            ListHeaderComponent={topSlot ? <>{topSlot}</> : undefined}
            renderItem={({ item, index }) => {
              const isSelected = item.id === selectedLocationId;
              const isMarkedDisabled = item.id === disabledLocationId;
              const isLast = index === locations.length - 1;

              return (
                <Pressable
                  testID={`location-item-${item.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.name}, ${item.address}`}
                  accessibilityState={{
                    disabled: isMarkedDisabled,
                    selected: isSelected,
                  }}
                  disabled={isMarkedDisabled}
                  onPress={() => {
                    if (isMarkedDisabled) return;
                    onSelectLocation(item);
                  }}
                  style={({ pressed }) => [
                    styles.suggestionRow,
                    !isLast && styles.rowHairline,
                    isMarkedDisabled && styles.rowDisabled,
                    pressed && !isMarkedDisabled && styles.pressed,
                  ]}
                >
                  <View style={styles.suggestionIcon}>
                    <PlaceIcon />
                  </View>
                  <View style={styles.suggestionTextCol}>
                    <Text style={styles.suggestionName} numberOfLines={1}>
                      {item.name}
                    </Text>
                    <Text style={styles.suggestionAddress} numberOfLines={1}>
                      {item.address}
                    </Text>
                  </View>
                </Pressable>
              );
            }}
          />
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: '#FFFFFF',
  },
  flex: {
    flex: 1,
  },
  topRow: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 4,
  },
  backBtn: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.65,
  },
  pickupDisplayBlock: {
    marginHorizontal: 24,
    marginTop: 12,
  },
  pickupDisplayText: {
    marginTop: 8,
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.64,
    color: '#000000',
  },
  activeFieldBlock: {
    marginHorizontal: 24,
    marginTop: 20,
  },
  activeFieldSpaced: {
    marginTop: 28,
  },
  fieldLabel: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 20,
    color: '#636363',
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    marginTop: 10,
  },
  giantInput: {
    flex: 1,
    fontFamily: tokens.fonts.regular,
    fontSize: 32,
    lineHeight: 38,
    letterSpacing: -0.64,
    color: '#000000',
    padding: 0,
    margin: 0,
    textAlignVertical: 'top',
  },
  clearButton: {
    paddingHorizontal: 6,
    paddingTop: 4,
  },
  clearText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 24,
    lineHeight: 28,
    color: '#9B9B9B',
  },
  stateContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 24,
    paddingTop: 24,
    paddingBottom: 40,
  },
  suggestionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 16,
    gap: 17,
  },
  rowHairline: {
    borderBottomWidth: 1,
    borderBottomColor: '#EAEAEA',
  },
  rowDisabled: {
    opacity: 0.38,
  },
  suggestionIcon: {
    width: 17,
    height: 17,
  },
  suggestionTextCol: {
    flex: 1,
    gap: 6,
  },
  suggestionName: {
    fontFamily: tokens.fonts.regular,
    fontSize: 17,
    lineHeight: 21,
    color: '#424242',
  },
  suggestionAddress: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    lineHeight: 17,
    color: '#9A9A9A',
  },
});
