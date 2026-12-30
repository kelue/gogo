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
  title: string;
  searchPlaceholder: string;
  searchTestID: string;
  onBack: () => void;
  onSelectLocation: (location: LocationDto) => void;
  topSlot?: React.ReactNode;
  selectedLocationId?: string | null;
  disabledLocationId?: string | null;
  disabledLocationLabel?: string;
}

function BackArrowIcon() {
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

function SearchPinIcon({ active }: { active?: boolean }) {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 21C15.5 17.4 19 14.1764 19 10.2C19 6.22355 15.866 3 12 3C8.13401 3 5 6.22355 5 10.2C5 14.1764 8.5 17.4 12 21Z"
        stroke={active ? tokens.colors.black : tokens.colors.textSecondary}
        strokeWidth={2}
        strokeLinejoin="round"
      />
      <Circle
        cx={12}
        cy={10}
        r={2.5}
        fill={active ? tokens.colors.black : tokens.colors.textSecondary}
      />
    </Svg>
  );
}

/**
 * Shared debounced Lagos location search and selection screen body
 * used by both pickup and destination pickers.
 */
export function LocationPicker({
  title,
  searchPlaceholder,
  searchTestID,
  onBack,
  onSelectLocation,
  topSlot,
  selectedLocationId,
  disabledLocationId,
  disabledLocationLabel = 'Pickup',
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
    isFetching,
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
        <View style={styles.header}>
          <Pressable
            testID="picker-back-button"
            accessibilityRole="button"
            accessibilityLabel="Go back"
            onPress={onBack}
            style={({ pressed }) => [
              styles.backButton,
              pressed && styles.pressed,
            ]}
          >
            <BackArrowIcon />
          </Pressable>
          <Text style={styles.headerTitle}>{title}</Text>
          <View style={styles.headerSpacer} />
        </View>

        <View style={styles.controlsWrap}>
          {topSlot}

          <View style={styles.searchBox}>
            <TextInput
              testID={searchTestID}
              accessibilityLabel={searchPlaceholder}
              value={query}
              onChangeText={setQuery}
              placeholder={searchPlaceholder}
              placeholderTextColor={tokens.colors.textMuted}
              returnKeyType="search"
              autoCorrect={false}
              style={styles.searchInput}
            />
            {query.length > 0 ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Clear search"
                onPress={() => setQuery('')}
                hitSlop={10}
                style={styles.clearButton}
              >
                <Text style={styles.clearText}>✕</Text>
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
            ListHeaderComponent={
              <View style={styles.listHeaderRow}>
                <Text style={styles.listHeaderLabel}>
                  {debouncedQuery ? 'Search results' : 'Popular Lagos spots'}
                </Text>
                {isFetching ? (
                  <Text style={styles.updatingLabel}>Updating...</Text>
                ) : null}
              </View>
            }
            renderItem={({ item }) => {
              const isSelected = item.id === selectedLocationId;
              const isMarkedDisabled = item.id === disabledLocationId;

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
                    if (isMarkedDisabled) {
                      return;
                    }
                    onSelectLocation(item);
                  }}
                  style={({ pressed }) => [
                    styles.locationRow,
                    isSelected && styles.locationRowSelected,
                    isMarkedDisabled && styles.locationRowDisabled,
                    pressed && !isMarkedDisabled && styles.rowPressed,
                  ]}
                >
                  <View style={styles.pinWrap}>
                    <SearchPinIcon active={isSelected} />
                  </View>
                  <View style={styles.locationTextCol}>
                    <View style={styles.nameRow}>
                      <Text style={styles.locationName} numberOfLines={1}>
                        {item.name}
                      </Text>
                      <View style={styles.areaPill}>
                        <Text style={styles.areaPillText}>
                          {isMarkedDisabled ? disabledLocationLabel : item.area}
                        </Text>
                      </View>
                    </View>
                    <Text style={styles.locationAddress} numberOfLines={1}>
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
    backgroundColor: tokens.colors.white,
  },
  flex: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.sm,
    paddingBottom: tokens.spacing.md,
  },
  backButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  headerTitle: {
    fontFamily: tokens.fonts.bold,
    fontSize: tokens.typography.h3.fontSize,
    lineHeight: tokens.typography.h3.lineHeight,
    color: tokens.colors.textPrimary,
  },
  headerSpacer: {
    width: 40,
  },
  controlsWrap: {
    paddingHorizontal: tokens.spacing.lg,
    paddingBottom: tokens.spacing.md,
    gap: tokens.spacing.md,
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.border,
  },
  searchBox: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 50,
    borderRadius: tokens.radii.md,
    borderWidth: 1.5,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: tokens.spacing.md,
  },
  searchInput: {
    flex: 1,
    height: '100%',
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.body.fontSize,
    color: tokens.colors.textPrimary,
    paddingVertical: 0,
  },
  clearButton: {
    padding: tokens.spacing.xs,
    marginLeft: tokens.spacing.xs,
  },
  clearText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 14,
    color: tokens.colors.textSecondary,
  },
  stateContainer: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: tokens.spacing.lg,
    paddingTop: tokens.spacing.md,
    paddingBottom: tokens.spacing.xxl,
  },
  listHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: tokens.spacing.sm,
  },
  listHeaderLabel: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  updatingLabel: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textMuted,
  },
  locationRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.sm,
    borderRadius: tokens.radii.md,
    borderBottomWidth: 1,
    borderBottomColor: tokens.colors.surface,
    gap: tokens.spacing.md,
  },
  locationRowSelected: {
    backgroundColor: tokens.colors.surface,
  },
  locationRowDisabled: {
    opacity: 0.45,
  },
  rowPressed: {
    backgroundColor: tokens.colors.surface,
    opacity: 0.85,
  },
  pinWrap: {
    width: 38,
    height: 38,
    borderRadius: 19,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationTextCol: {
    flex: 1,
    gap: 2,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.sm,
  },
  locationName: {
    flex: 1,
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.body.fontSize,
    lineHeight: tokens.typography.body.lineHeight,
    color: tokens.colors.textPrimary,
  },
  areaPill: {
    paddingHorizontal: tokens.spacing.sm,
    paddingVertical: 2,
    borderRadius: tokens.radii.sm,
    backgroundColor: tokens.colors.surface,
  },
  areaPillText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.small.fontSize,
    lineHeight: tokens.typography.small.lineHeight,
    color: tokens.colors.textSecondary,
  },
  locationAddress: {
    fontFamily: tokens.fonts.regular,
    fontSize: tokens.typography.caption.fontSize,
    lineHeight: tokens.typography.caption.lineHeight,
    color: tokens.colors.textSecondary,
  },
});
