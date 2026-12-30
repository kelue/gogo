import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { IncomingSharePreviewDto } from '../lib/types';
import { tokens } from '../theme/tokens';

export interface IncomingShareBannerProps {
  share: IncomingSharePreviewDto;
  onViewMore: () => void;
  onAccept: () => void;
  onDecline: () => void;
  disabled?: boolean;
}

function CheckIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M5 13L9.5 17.5L19 7"
        stroke={tokens.colors.black}
        strokeWidth={2.4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

function CloseIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M6 6L18 18M18 6L6 18"
        stroke={tokens.colors.black}
        strokeWidth={2.2}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function DownIcon() {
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

export function IncomingShareBanner({
  share,
  onViewMore,
  onAccept,
  onDecline,
  disabled = false,
}: IncomingShareBannerProps) {
  const initial = (share.other_rider_first_name[0] ?? 'R').toUpperCase();
  const actionText =
    share.initiated_by === 'owner_invite'
      ? 'invites you to share their ride'
      : 'wants to share this ride';

  return (
    <View testID={`incoming-share-banner-${share.share_id}`} style={styles.card}>
      <View style={styles.topRow}>
        <View style={styles.identityRow}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
          <View style={styles.textCol}>
            <Text style={styles.name} numberOfLines={1}>
              {share.other_rider_first_name}
            </Text>
            <Text style={styles.subtitle} numberOfLines={1}>
              {actionText}
            </Text>
          </View>
        </View>

        <View style={styles.quickActions}>
          <Pressable
            testID="banner-accept-share"
            accessibilityRole="button"
            accessibilityLabel="Accept share request"
            disabled={disabled}
            hitSlop={8}
            onPress={onAccept}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <CheckIcon />
          </Pressable>
          <Pressable
            testID="banner-decline-share"
            accessibilityRole="button"
            accessibilityLabel="Decline share request"
            disabled={disabled}
            hitSlop={8}
            onPress={onDecline}
            style={({ pressed }) => [styles.iconBtn, pressed && styles.pressed]}
          >
            <CloseIcon />
          </Pressable>
        </View>
      </View>

      <Pressable
        testID="banner-view-more"
        accessibilityRole="button"
        onPress={onViewMore}
        style={({ pressed }) => [styles.footerBar, pressed && styles.pressed]}
      >
        <Text style={styles.footerText}>View More Info</Text>
        <DownIcon />
      </Pressable>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderRadius: 16,
    backgroundColor: tokens.colors.white,
    borderWidth: 1,
    borderColor: tokens.colors.border,
    overflow: 'hidden',
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
    gap: 10,
  },
  identityRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  avatar: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: tokens.colors.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 16,
    color: tokens.colors.white,
  },
  textCol: {
    flex: 1,
    gap: 2,
  },
  name: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 15,
    color: tokens.colors.black,
  },
  subtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    color: '#8E8E8E',
  },
  quickActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  iconBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  pressed: {
    opacity: 0.7,
  },
  footerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    backgroundColor: tokens.colors.black,
    paddingVertical: 10,
  },
  footerText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 13,
    color: tokens.colors.white,
  },
});
