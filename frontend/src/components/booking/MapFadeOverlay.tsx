import React, { useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';

export interface MapFadeOverlayProps {
  /** Percentage or decimal where the white fade begins (e.g. "54%"). */
  fadeStart?: string;
  /** Percentage or decimal where the white fade reaches full opacity (e.g. "68%"). */
  fadeEnd?: string;
  /** Opacity at the top of the map (subtle light wash matching Figma). */
  topOpacity?: number;
  /** Optional soft white fade under top-edge labels (e.g. Home Map). */
  topFade?: boolean;
  /** Opacity at the bottom of the screen. */
  endOpacity?: number;
}

/**
 * Non-interactive vertical white gradient placed over the live map so
 * typography, car carousels, and active ride controls sit cleanly on white
 * matching the Figma Book a Ride layouts.
 */
export function MapFadeOverlay({
  fadeStart = '54%',
  fadeEnd = '68%',
  topOpacity = 0.25,
  topFade = false,
  endOpacity = 1,
}: MapFadeOverlayProps) {
  const rawId = useId();
  const gradientId = `mapFade_${rawId.replace(/[^a-zA-Z0-9_-]/g, '')}`;

  // react-native-svg clones every child of <LinearGradient>, so never include null or fragments.
  const stops = topFade
    ? [
        { offset: '0%', opacity: 0.86 },
        { offset: '13%', opacity: 0.58 },
        { offset: '24%', opacity: topOpacity },
        { offset: fadeStart, opacity: topOpacity },
        { offset: fadeEnd, opacity: endOpacity },
        { offset: '100%', opacity: endOpacity },
      ]
    : [
        { offset: '0%', opacity: topOpacity },
        { offset: fadeStart, opacity: topOpacity },
        { offset: fadeEnd, opacity: endOpacity },
        { offset: '100%', opacity: endOpacity },
      ];

  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <Svg width="100%" height="100%" preserveAspectRatio="none">
        <Defs>
          <LinearGradient id={gradientId} x1="0%" y1="0%" x2="0%" y2="100%">
            {stops.map((stop) => (
              <Stop
                key={stop.offset}
                offset={stop.offset}
                stopColor="#FFFFFF"
                stopOpacity={stop.opacity}
              />
            ))}
          </LinearGradient>
        </Defs>
        <Rect
          x="0"
          y="0"
          width="100%"
          height="100%"
          fill={`url(#${gradientId})`}
        />
      </Svg>
    </View>
  );
}
