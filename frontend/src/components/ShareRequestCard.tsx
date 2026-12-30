import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import type { IncomingSharePreviewDto } from '../lib/types';
import { tokens } from '../theme/tokens';
import { BottomSheet, Button } from './ui';

export interface ShareRequestCardProps {
  visible: boolean;
  share: IncomingSharePreviewDto | null;
  loading?: boolean;
  onClose: () => void;
  onAccept: (shareId: string) => void;
  onDecline: (shareId: string) => void;
}

function StarIcon() {
  return (
    <Svg width={18} height={18} viewBox="0 0 24 24" fill="none">
      <Path
        d="M12 2.5L14.94 8.46L21.52 9.42L16.76 14.05L17.88 20.6L12 17.5L6.12 20.6L7.24 14.05L2.48 9.42L9.06 8.46L12 2.5Z"
        fill={tokens.colors.black}
        stroke={tokens.colors.black}
        strokeWidth={1.5}
      />
    </Svg>
  );
}

export function ShareRequestCard({
  visible,
  share,
  loading = false,
  onClose,
  onAccept,
  onDecline,
}: ShareRequestCardProps) {
  if (!share) {
    return null;
  }

  const initial = (share.other_rider_first_name[0] ?? 'R').toUpperCase();
  const actionLabel =
    share.initiated_by === 'owner_invite'
      ? 'invites you to share their ride'
      : 'wants to share a ride';

  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="Ride Share Request"
      testID="share-request-card-modal"
    >
      <View style={styles.content}>
        <View style={styles.avatarRing}>
          <View style={styles.avatar}>
            <Text style={styles.avatarText}>{initial}</Text>
          </View>
        </View>

        <View style={styles.headerRow}>
          <View style={styles.nameCol}>
            <Text style={styles.name}>{share.other_rider_first_name}</Text>
            <Text style={styles.subtitle}>{actionLabel}</Text>
          </View>
          <View style={styles.ratingRow}>
            <StarIcon />
            <Text style={styles.ratingText}>
              {share.other_rider_rating.toFixed(1)}/5.0
            </Text>
          </View>
        </View>

        <View style={styles.routeBox}>
          <View style={styles.pins}>
            <View style={styles.pickupRing} />
            <View style={styles.connector} />
            <View style={styles.destDot} />
          </View>
          <View style={styles.addresses}>
            <Text style={styles.pickupText} numberOfLines={1}>
              {share.pickup_address}
            </Text>
            <Text style={styles.destText} numberOfLines={1}>
              {share.destination_address}
            </Text>
          </View>
        </View>

        <Text style={styles.discountNote}>
          Accepting applies a 25% co-rider discount to the base fare.
        </Text>

        <View style={styles.buttonsRow}>
          <Button
            testID="share-card-accept-button"
            title="Accept Request"
            loading={loading}
            disabled={loading}
            onPress={() => onAccept(share.share_id)}
            style={styles.acceptBtn}
          />
          <Button
            testID="share-card-decline-button"
            title="Decline"
            variant="secondary"
            disabled={loading}
            onPress={() => onDecline(share.share_id)}
            style={styles.declineBtn}
          />
        </View>
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  content: {
    gap: 18,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
  },
  avatarRing: {
    alignSelf: 'center',
    width: 68,
    height: 68,
    borderRadius: 34,
    borderWidth: 2.5,
    borderColor: tokens.colors.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatar: {
    width: 58,
    height: 58,
    borderRadius: 29,
    backgroundColor: tokens.colors.black,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarText: {
    fontFamily: tokens.fonts.bold,
    fontSize: 22,
    color: tokens.colors.white,
  },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  nameCol: {
    flex: 1,
    gap: 3,
  },
  name: {
    fontFamily: tokens.fonts.bold,
    fontSize: 18,
    color: tokens.colors.black,
  },
  subtitle: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    color: '#8E8E8E',
  },
  ratingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  ratingText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 14,
    color: tokens.colors.black,
  },
  routeBox: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 16,
    backgroundColor: tokens.colors.surface,
  },
  pins: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'space-between',
    paddingVertical: 2,
  },
  pickupRing: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.8,
    borderColor: '#8E8E8E',
    backgroundColor: tokens.colors.white,
  },
  connector: {
    width: 1.5,
    flex: 1,
    backgroundColor: '#C4C4C4',
    marginVertical: 2,
  },
  destDot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: tokens.colors.black,
  },
  addresses: {
    flex: 1,
    gap: 8,
  },
  pickupText: {
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    color: '#707070',
  },
  destText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 15,
    color: tokens.colors.black,
  },
  discountNote: {
    fontFamily: tokens.fonts.regular,
    fontSize: 13,
    color: tokens.colors.success,
    textAlign: 'center',
  },
  buttonsRow: {
    flexDirection: 'row',
    gap: 10,
  },
  acceptBtn: {
    flex: 2,
    height: 48,
  },
  declineBtn: {
    flex: 1,
    height: 48,
  },
});
