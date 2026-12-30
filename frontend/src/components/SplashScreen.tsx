import React from 'react';
import { Image, StyleSheet, View, useWindowDimensions } from 'react-native';
import { tokens } from '../theme/tokens';

const SPLASH_ROUTE_IMAGE = require('../../assets/figma/splash-route.png');
const SPLASH_CAR_IMAGE = require('../../assets/figma/splash-car.png');
const GOGO_WORDMARK_IMAGE = require('../../assets/figma/gogo-wordmark.png');

const FIGMA_WIDTH = 390;
const FIGMA_ROUTE_LEFT = 62;
const FIGMA_ROUTE_TOP = 229;
const FIGMA_ROUTE_WIDTH = 329;
const FIGMA_ROUTE_HEIGHT = 608;
const FIGMA_CAR_LEFT = 50.4;
const FIGMA_CAR_TOP = 218;
const FIGMA_CAR_WIDTH = 51;
const FIGMA_CAR_HEIGHT = 34;

export function SplashScreen() {
  const { width, height } = useWindowDimensions();
  const scale = width / FIGMA_WIDTH;

  const routeWidth = FIGMA_ROUTE_WIDTH * scale;
  const routeHeight = FIGMA_ROUTE_HEIGHT * scale;
  const routeLeft = FIGMA_ROUTE_LEFT * scale;
  const routeTop = Math.min(FIGMA_ROUTE_TOP * scale, height * 0.28);

  const carWidth = FIGMA_CAR_WIDTH * scale;
  const carHeight = FIGMA_CAR_HEIGHT * scale;
  const carLeft = routeLeft - (FIGMA_ROUTE_LEFT - FIGMA_CAR_LEFT) * scale;
  const carTop = routeTop - (FIGMA_ROUTE_TOP - FIGMA_CAR_TOP) * scale;

  return (
    <View testID="gogo-splash-screen" style={styles.container}>
      <Image
        source={SPLASH_ROUTE_IMAGE}
        resizeMode="contain"
        style={[
          styles.absolute,
          {
            left: routeLeft,
            top: routeTop,
            width: routeWidth,
            height: routeHeight,
          },
        ]}
      />
      <Image
        source={SPLASH_CAR_IMAGE}
        resizeMode="contain"
        style={[
          styles.absolute,
          {
            left: carLeft,
            top: carTop,
            width: carWidth,
            height: carHeight,
          },
        ]}
      />
      <View style={[styles.wordmarkWrap, { bottom: Math.max(64, height * 0.1) }]}>
        <Image
          source={GOGO_WORDMARK_IMAGE}
          resizeMode="contain"
          accessibilityLabel="GoGo"
          style={styles.wordmark}
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: tokens.colors.white,
    overflow: 'hidden',
  },
  absolute: {
    position: 'absolute',
  },
  wordmarkWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  wordmark: {
    width: 112,
    height: 41,
  },
});
