import React, { useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { NigeriaFlagIcon } from '../../assets/figma';
import {
  SUPPORTED_COUNTRIES,
  type CountryOption,
} from '../lib/phone';
import { tokens } from '../theme/tokens';
import { BottomSheet } from './ui/BottomSheet';

export interface CountryPickerSheetProps {
  visible: boolean;
  selectedCountry: CountryOption;
  onSelect: (country: CountryOption) => void;
  onClose: () => void;
}

function CheckIcon() {
  return (
    <Svg width={16} height={16} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 12.5L10 17.5L19 7"
        stroke={tokens.colors.white}
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function CountryPickerSheet({
  visible,
  selectedCountry,
  onSelect,
  onClose,
}: CountryPickerSheetProps) {
  const [query, setQuery] = useState('');

  const filteredCountries = useMemo(() => {
    const trimmed = query.trim().toLowerCase();
    if (!trimmed) {
      return SUPPORTED_COUNTRIES;
    }
    const normalizedDial = trimmed.startsWith('+') ? trimmed : `+${trimmed}`;
    return SUPPORTED_COUNTRIES.filter(
      (country) =>
        country.name.toLowerCase().includes(trimmed) ||
        country.iso.toLowerCase().includes(trimmed) ||
        country.dialCode.includes(trimmed) ||
        country.dialCode.includes(normalizedDial),
    );
  }, [query]);

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  const handleSelect = (country: CountryOption) => {
    setQuery('');
    onSelect(country);
    onClose();
  };

  return (
    <BottomSheet
      visible={visible}
      onClose={handleClose}
      title="Select Country"
      testID="country-picker-sheet"
    >
      <View style={styles.searchWrap}>
        <TextInput
          testID="country-picker-search"
          accessibilityLabel="Search country or code"
          value={query}
          onChangeText={setQuery}
          placeholder="Search country or code"
          placeholderTextColor="#A0A0A0"
          autoCorrect={false}
          autoCapitalize="none"
          returnKeyType="search"
          style={styles.searchInput}
        />
      </View>

      <FlatList
        data={filteredCountries}
        keyExtractor={(item) => item.iso}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
        style={styles.list}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListEmptyComponent={
          <View style={styles.emptyWrap}>
            <Text style={styles.emptyText}>No matching countries</Text>
          </View>
        }
        renderItem={({ item }) => {
          const isSelected = item.iso === selectedCountry.iso;
          return (
            <Pressable
              testID={`country-option-${item.iso}`}
              accessibilityRole="button"
              accessibilityState={{ selected: isSelected }}
              accessibilityLabel={`${item.name} ${item.dialCode}`}
              onPress={() => handleSelect(item)}
              style={({ pressed }) => [
                styles.row,
                isSelected && styles.rowSelected,
                pressed && styles.rowPressed,
              ]}
            >
              <View style={styles.flagWrap}>
                {item.iso === 'NG' ? (
                  <NigeriaFlagIcon width={22} height={15} />
                ) : (
                  <Text style={styles.flagEmoji}>{item.flag}</Text>
                )}
              </View>

              <Text
                style={[styles.countryName, isSelected && styles.textSelected]}
                numberOfLines={1}
              >
                {item.name}
              </Text>

              <Text
                style={[styles.dialCode, isSelected && styles.textSelected]}
              >
                {item.dialCode}
              </Text>

              {isSelected ? (
                <View style={styles.checkWrap}>
                  <CheckIcon />
                </View>
              ) : null}
            </Pressable>
          );
        }}
      />
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  searchWrap: {
    marginBottom: tokens.spacing.md,
  },
  searchInput: {
    height: 46,
    borderRadius: 49,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    backgroundColor: tokens.colors.surface,
    paddingHorizontal: 18,
    fontFamily: tokens.fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: tokens.colors.black,
  },
  list: {
    maxHeight: 380,
  },
  separator: {
    height: 6,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 16,
    gap: 12,
  },
  rowSelected: {
    backgroundColor: tokens.colors.black,
  },
  rowPressed: {
    opacity: 0.7,
  },
  flagWrap: {
    width: 26,
    alignItems: 'center',
    justifyContent: 'center',
  },
  flagEmoji: {
    fontSize: 20,
    lineHeight: 24,
  },
  countryName: {
    flex: 1,
    fontFamily: tokens.fonts.medium,
    fontSize: 15,
    lineHeight: 20,
    color: tokens.colors.black,
  },
  dialCode: {
    fontFamily: tokens.fonts.medium,
    fontSize: 14,
    lineHeight: 18,
    color: tokens.colors.textSecondary,
  },
  textSelected: {
    color: tokens.colors.white,
  },
  checkWrap: {
    marginLeft: 2,
  },
  emptyWrap: {
    paddingVertical: 32,
    alignItems: 'center',
  },
  emptyText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 15,
    lineHeight: 20,
    color: tokens.colors.textSecondary,
  },
});
