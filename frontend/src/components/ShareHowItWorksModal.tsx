import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, Path, Rect } from 'react-native-svg';
import { tokens } from '../theme/tokens';
import { BottomSheet, Button } from './ui';

export interface ShareHowItWorksModalProps {
  visible: boolean;
  onClose: () => void;
}

function MoneyIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Rect
        x={2.5}
        y={6}
        width={19}
        height={12}
        rx={2}
        stroke={tokens.colors.black}
        strokeWidth={1.8}
      />
      <Circle cx={12} cy={12} r={2.5} stroke={tokens.colors.black} strokeWidth={1.8} />
    </Svg>
  );
}

function PersonIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Circle cx={12} cy={8} r={3.5} stroke={tokens.colors.black} strokeWidth={1.8} />
      <Path
        d="M5 19.5C5 16.5 8 14 12 14C16 14 19 16.5 19 19.5"
        stroke={tokens.colors.black}
        strokeWidth={1.8}
        strokeLinecap="round"
      />
    </Svg>
  );
}

function BoltIcon() {
  return (
    <Svg width={20} height={20} viewBox="0 0 24 24" fill="none">
      <Path
        d="M13 2L4.5 13H12L11 22L19.5 11H12L13 2Z"
        stroke={tokens.colors.black}
        strokeWidth={1.8}
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function ShareHowItWorksModal({
  visible,
  onClose,
}: ShareHowItWorksModalProps) {
  return (
    <BottomSheet
      visible={visible}
      onClose={onClose}
      title="How it works:"
      testID="share-how-it-works-modal"
    >
      <View style={styles.list}>
        <View style={styles.item}>
          <View style={styles.titleRow}>
            <MoneyIcon />
            <Text style={styles.itemTitle}>Save up to 25% on ride fare.</Text>
          </View>
          <Text style={styles.itemBody}>
            <Text style={styles.boldIf}>IF </Text>
            we match you with a co-rider, you save 25% off the base ride fare.
          </Text>
        </View>

        <View style={styles.item}>
          <View style={styles.titleRow}>
            <PersonIcon />
            <Text style={styles.itemTitle}>One seat per request</Text>
          </View>
          <Text style={styles.itemBody}>
            Each ride request can only contain one user. Don&apos;t use Gogo Share if
            you&apos;re not moving alone.
          </Text>
        </View>

        <View style={styles.item}>
          <View style={styles.titleRow}>
            <BoltIcon />
            <Text style={styles.itemTitle}>Arrive your destination on time.</Text>
          </View>
          <Text style={styles.itemBody}>
            Our matching keeps shared detours brief so you still arrive on schedule.
          </Text>
        </View>

        <Button
          testID="share-how-it-works-ok"
          title="I understand"
          onPress={onClose}
          style={styles.button}
        />
      </View>
    </BottomSheet>
  );
}

const styles = StyleSheet.create({
  list: {
    gap: 20,
    paddingTop: tokens.spacing.xs,
    paddingBottom: tokens.spacing.sm,
  },
  item: {
    gap: 6,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  itemTitle: {
    fontFamily: tokens.fonts.semibold,
    fontSize: 16,
    color: tokens.colors.black,
  },
  itemBody: {
    marginLeft: 30,
    fontFamily: tokens.fonts.regular,
    fontSize: 14,
    lineHeight: 20,
    color: '#707070',
  },
  boldIf: {
    color: tokens.colors.black,
    fontFamily: tokens.fonts.bold,
  },
  button: {
    width: '100%',
    height: 48,
    marginTop: 6,
  },
});
