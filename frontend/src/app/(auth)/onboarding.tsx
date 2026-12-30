import React, { useRef, useState } from 'react';
import {
  FlatList,
  Image,
  NativeScrollEvent,
  NativeSyntheticEvent,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useRouter } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Button } from '../../components/ui';
import { useAuthStore } from '../../store/authStore';
import { tokens } from '../../theme/tokens';

const MAP_IMG = require('../../../assets/figma/wave2/onboarding-map.png');
const DELIVERY_IMG = require('../../../assets/figma/wave2/onboarding-delivery.png');
const ARM_IMG = require('../../../assets/figma/wave2/onboarding-arm.png');
const BILL_1_OUTER = require('../../../assets/figma/wave2/bill-1-outer.png');
const BILL_1_INNER = require('../../../assets/figma/wave2/bill-1-inner.png');
const BILL_2_OUTER = require('../../../assets/figma/wave2/bill-2-outer.png');
const BILL_2_INNER = require('../../../assets/figma/wave2/bill-2-inner.png');
const BILL_3_OUTER = require('../../../assets/figma/wave2/bill-3-outer.png');
const BILL_3_INNER = require('../../../assets/figma/wave2/bill-3-inner.png');
const TRUCK_IMG = require('../../../assets/figma/wave2/onboarding-truck.png');

interface SlideDef {
  key: 'rides' | 'deliveries' | 'moves';
  title: string;
  body: string;
  cta: string;
}

const SLIDES: SlideDef[] = [
  {
    key: 'rides',
    title: 'Fast rides,\nanywhere you need.',
    body: "Get to your destination swiftly. Effortlessly book rides with just a tap. Wherever you're headed, we've got your journey covered.",
    cta: 'Next',
  },
  {
    key: 'deliveries',
    title: 'Swift deliveries,\nyour way.',
    body: "Beyond rides, trust us for quick and secure package deliveries. Your items, our reliable drivers. It's delivery made simple.",
    cta: 'Next',
  },
  {
    key: 'moves',
    title: 'Seamless moves,\nwithout the stress.',
    body: "Moving? We've got your back. Book a spacious ride, and let us handle the heavy lifting. Smooth moves, no hassle.",
    cta: 'Finish',
  },
];

function SlideIllustration({
  slideKey,
  width,
}: {
  slideKey: SlideDef['key'];
  width: number;
}) {
  const s = width / 390;

  if (slideKey === 'rides') {
    return (
      <View style={[styles.illustrationBox, { width, height: 290 * s }]}>
        <Image
          source={MAP_IMG}
          resizeMode="cover"
          style={{
            width: 410 * s,
            height: 238 * s,
            alignSelf: 'center',
          }}
        />
      </View>
    );
  }

  if (slideKey === 'deliveries') {
    // Exact Figma 36:16039 layered composition offset relative to illustration area top (y=150).
    const topOffset = 150;
    return (
      <View style={[styles.illustrationBox, { width, height: 310 * s }]}>
        <Image
          source={BILL_1_OUTER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 201 * s,
            top: (183 - topOffset) * s,
            width: 51 * s,
            height: 75 * s,
          }}
        />
        <Image
          source={BILL_1_INNER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 207 * s,
            top: (189 - topOffset) * s,
            width: 42 * s,
            height: 62 * s,
          }}
        />
        <Image
          source={BILL_2_OUTER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 217 * s,
            top: (183 - topOffset) * s,
            width: 37 * s,
            height: 72 * s,
          }}
        />
        <Image
          source={BILL_2_INNER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 221 * s,
            top: (187 - topOffset) * s,
            width: 30 * s,
            height: 63 * s,
          }}
        />
        <Image
          source={BILL_3_OUTER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 229 * s,
            top: (182 - topOffset) * s,
            width: 37 * s,
            height: 73 * s,
          }}
        />
        <Image
          source={BILL_3_INNER}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 233 * s,
            top: (187 - topOffset) * s,
            width: 29 * s,
            height: 63 * s,
          }}
        />
        <Image
          source={ARM_IMG}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: 218 * s,
            top: (230 - topOffset) * s,
            width: 210 * s,
            height: 116 * s,
          }}
        />
        <Image
          source={DELIVERY_IMG}
          resizeMode="contain"
          style={{
            position: 'absolute',
            left: -4 * s,
            top: (170 - topOffset) * s,
            width: 235 * s,
            height: 290 * s,
          }}
        />
      </View>
    );
  }

  return (
    <View style={[styles.illustrationBox, { width, height: 290 * s }]}>
      <Image
        source={TRUCK_IMG}
        resizeMode="contain"
        style={{
          position: 'absolute',
          left: -12 * s,
          top: 12 * s,
          width: 416 * s,
          height: 268 * s,
        }}
      />
    </View>
  );
}

export default function OnboardingScreen() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const completeOnboarding = useAuthStore((state) => state.completeOnboarding);
  const listRef = useRef<FlatList<SlideDef> | null>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const finishOnboarding = async () => {
    await completeOnboarding();
    router.replace('/(auth)/login');
  };

  const handleNext = () => {
    if (activeIndex < SLIDES.length - 1) {
      const next = activeIndex + 1;
      setActiveIndex(next);
      listRef.current?.scrollToIndex({ index: next, animated: true });
    } else {
      void finishOnboarding();
    }
  };

  const handleMomentumScrollEnd = (
    event: NativeSyntheticEvent<NativeScrollEvent>,
  ) => {
    const idx = Math.round(event.nativeEvent.contentOffset.x / Math.max(width, 1));
    setActiveIndex(Math.max(0, Math.min(SLIDES.length - 1, idx)));
  };

  const currentSlide = SLIDES[activeIndex] ?? SLIDES[0];

  return (
    <SafeAreaView style={styles.safeArea}>
      <View style={styles.topRow}>
        <View style={styles.dotsRow}>
          {SLIDES.map((slide, idx) => (
            <View
              key={slide.key}
              style={[
                styles.dot,
                idx === activeIndex ? styles.dotActive : styles.dotInactive,
              ]}
            />
          ))}
        </View>

        <Pressable
          testID="onboarding-skip-button"
          accessibilityRole="button"
          accessibilityLabel="Skip onboarding"
          hitSlop={10}
          onPress={() => void finishOnboarding()}
          style={({ pressed }) => [pressed && styles.pressed]}
        >
          <Text style={styles.skipText}>Skip</Text>
        </Pressable>
      </View>

      <FlatList
        ref={listRef}
        data={SLIDES}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        keyExtractor={(item) => item.key}
        onMomentumScrollEnd={handleMomentumScrollEnd}
        getItemLayout={(_, index) => ({
          length: width,
          offset: width * index,
          index,
        })}
        renderItem={({ item }) => (
          <View style={[styles.slide, { width }]}>
            <View style={styles.illustrationWrap}>
              <SlideIllustration slideKey={item.key} width={width} />
            </View>
            <View style={styles.copyWrap}>
              <Text style={styles.title}>{item.title}</Text>
              <Text style={styles.body}>{item.body}</Text>
            </View>
          </View>
        )}
      />

      <View style={styles.footer}>
        <Button
          testID="onboarding-next-button"
          title={currentSlide.cta}
          onPress={handleNext}
          style={styles.ctaButton}
        />
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    backgroundColor: tokens.colors.white,
  },
  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: tokens.spacing.xl + 4,
    paddingTop: tokens.spacing.lg,
    paddingBottom: tokens.spacing.md,
  },
  dotsRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  dot: {
    height: 5,
    borderRadius: 31,
  },
  dotActive: {
    width: 23,
    backgroundColor: tokens.colors.black,
  },
  dotInactive: {
    width: 10,
    backgroundColor: '#BFBFBF',
  },
  pressed: {
    opacity: 0.6,
  },
  skipText: {
    fontFamily: tokens.fonts.medium,
    fontSize: 16,
    color: tokens.colors.black,
  },
  slide: {
    flex: 1,
    justifyContent: 'space-between',
    paddingTop: tokens.spacing.lg,
  },
  illustrationWrap: {
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
  },
  illustrationBox: {
    position: 'relative',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  copyWrap: {
    alignItems: 'center',
    paddingHorizontal: tokens.spacing.xxl,
    paddingBottom: tokens.spacing.xl,
    gap: 18,
  },
  title: {
    fontFamily: tokens.fonts.medium,
    fontSize: 30,
    lineHeight: 35,
    color: tokens.colors.black,
    textAlign: 'center',
    letterSpacing: -0.6,
  },
  body: {
    fontFamily: tokens.fonts.regular,
    fontSize: 16,
    lineHeight: 22,
    color: '#606060',
    textAlign: 'center',
    maxWidth: 265,
  },
  footer: {
    paddingHorizontal: tokens.spacing.xl,
    paddingBottom: tokens.spacing.xl,
    paddingTop: tokens.spacing.sm,
  },
  ctaButton: {
    width: '100%',
    height: 48,
  },
});
