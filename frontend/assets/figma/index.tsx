import React from 'react';
import Svg, { Circle, Ellipse, Path, Rect } from 'react-native-svg';

export interface SvgAssetProps {
  width?: number;
  height?: number;
}

/**
 * Local Wave 1 Figma asset manifest.
 * Zero temporary Figma URLs are referenced at runtime.
 */
export const FIGMA_WAVE1_ASSETS = {
  '36:2916': ['gogo-logo.svg', 'ng-flag.svg'],
  '36:1907': [
    'hub-book-ride.svg',
    'hub-my-rides.svg',
    'hub-send-package.svg',
    'hub-moving-truck.svg',
  ],
  '36:3936': ['vehicle-gogo-basic.svg'],
  '36:4071': ['vehicle-gogo-luxury.svg'],
  '36:4263': ['vehicle-gogo-share.svg'],
  '36:12657': ['driver-avatar-placeholder.svg'],
  '36:1569': ['trip-complete-check.svg'],
  '36:2842': ['hub-my-rides.svg', 'empty-rides.svg'],
} as const;

export function GogoLogo({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Rect width={48} height={48} rx={14} fill="#000000" />
      <Path
        d="M16.5 24C16.5 19.8579 19.8579 16.5 24 16.5H31.5V21H24C22.3431 21 21 22.3431 21 24C21 25.6569 22.3431 27 24 27H27.5V24.5H31.5V31.5H24C19.8579 31.5 16.5 28.1421 16.5 24Z"
        fill="#FFFFFF"
      />
    </Svg>
  );
}

export function NigeriaFlagIcon({ width = 24, height = 18 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 24 18" fill="none">
      <Rect width={24} height={18} rx={3} fill="#FFFFFF" />
      <Rect width={8} height={18} rx={2} fill="#008751" />
      <Rect x={16} width={8} height={18} rx={2} fill="#008751" />
      <Rect x={8} width={8} height={18} fill="#FFFFFF" />
    </Svg>
  );
}

export function HubRideArt({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Rect width={48} height={48} rx={12} fill="#F7F7F7" />
      <Path
        d="M11 28C11 25.5 12.6 23.6 15 23L19.5 17.5C21 15.8 23 15 25.3 15H30.5C32.7 15 34.5 16.1 35.8 18L38 23H39C40.7 23 42 24.3 42 26V31C42 32.1 41.1 33 40 33H37.5C37.5 30.2 35.3 28 32.5 28C29.7 28 27.5 30.2 27.5 33H20.5C20.5 30.2 18.3 28 15.5 28C12.7 28 10.5 30.2 10.5 33H11V28Z"
        fill="#161616"
      />
      <Circle cx={15.5} cy={33} r={3} fill="#000000" />
      <Circle cx={32.5} cy={33} r={3} fill="#000000" />
    </Svg>
  );
}

export function HubHistoryArt({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Rect width={48} height={48} rx={12} fill="#F7F7F7" />
      <Circle cx={24} cy={24} r={11} stroke="#161616" strokeWidth={2.5} />
      <Path
        d="M24 18V24.5L28.5 27"
        stroke="#161616"
        strokeWidth={2.5}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function HubPackageArt({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Rect width={48} height={48} rx={12} fill="#F7F7F7" />
      <Path
        d="M24 12L35 18V30L24 36L13 30V18L24 12Z"
        stroke="#161616"
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      <Path
        d="M13 18L24 24L35 18"
        stroke="#161616"
        strokeWidth={2.2}
        strokeLinejoin="round"
      />
      <Path d="M24 24V36" stroke="#161616" strokeWidth={2.2} />
    </Svg>
  );
}

export function HubTruckArt({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Rect width={48} height={48} rx={12} fill="#F7F7F7" />
      <Rect x={10} y={17} width={18} height={14} rx={2} fill="#161616" />
      <Path d="M28 21H34.5L38 25.5V31H28V21Z" fill="#7B7B7B" />
      <Circle cx={16} cy={32.5} r={3} fill="#000000" />
      <Circle cx={33} cy={32.5} r={3} fill="#000000" />
    </Svg>
  );
}

export function VehicleBasicArt({ width = 140, height = 72 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 140 72" fill="none">
      <Ellipse cx={70} cy={60} rx={54} ry={6} fill="#E0E0E0" />
      <Path
        d="M22 44C22 38 26 34 32 33L46 21C50 17.5 55 16 61 16H85C92 16 98 18.5 103 23L114 33H119C123 33 126 36 126 40V48C126 50.2 124.2 52 122 52H112C112 45.9 107.1 41 101 41C94.9 41 90 45.9 90 52H50C50 45.9 45.1 41 39 41C32.9 41 28 45.9 28 52H25C23.3 52 22 50.7 22 49V44Z"
        fill="#161616"
      />
      <Path d="M48 33L57 22H83L96 33H48Z" fill="#F7F7F7" />
      <Rect x={69} y={21} width={3} height={12} fill="#161616" />
      <Circle cx={39} cy={52} r={9} fill="#000000" />
      <Circle cx={39} cy={52} r={4} fill="#FFFFFF" />
      <Circle cx={101} cy={52} r={9} fill="#000000" />
      <Circle cx={101} cy={52} r={4} fill="#FFFFFF" />
      <Rect x={118} y={38} width={6} height={4} rx={2} fill="#FFFFFF" />
    </Svg>
  );
}

export function VehicleLuxuryArt({ width = 140, height = 72 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 140 72" fill="none">
      <Ellipse cx={70} cy={60} rx={58} ry={6} fill="#E0E0E0" />
      <Path
        d="M18 45C18 39 22 34.5 29 33L45 19.5C50 15.5 56 14 63 14H90C97 14 103 17 109 22L120 33H124C127.5 33 130 35.8 130 39.5V48C130 50.2 128.2 52 126 52H115C115 45.4 109.6 40 103 40C96.4 40 91 45.4 91 52H49C49 45.4 43.6 40 37 40C30.4 40 25 45.4 25 52H21C19.3 52 18 50.7 18 49V45Z"
        fill="#000000"
      />
      <Path d="M46 32.5L56 20.5H88L102 32.5H46Z" fill="#E0E0E0" />
      <Path d="M30 37H116" stroke="#7B7B7B" strokeWidth={1.5} />
      <Circle cx={37} cy={52} r={9.5} fill="#000000" stroke="#7B7B7B" strokeWidth={1.5} />
      <Circle cx={37} cy={52} r={4} fill="#FFFFFF" />
      <Circle cx={103} cy={52} r={9.5} fill="#000000" stroke="#7B7B7B" strokeWidth={1.5} />
      <Circle cx={103} cy={52} r={4} fill="#FFFFFF" />
      <Rect x={121} y={38} width={7} height={3.5} rx={1.75} fill="#FFFFFF" />
    </Svg>
  );
}

export function VehicleShareArt({ width = 140, height = 72 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 140 72" fill="none">
      <Ellipse cx={70} cy={60} rx={54} ry={6} fill="#E0E0E0" />
      <Path
        d="M22 44C22 38 26 34 32 33L46 21C50 17.5 55 16 61 16H85C92 16 98 18.5 103 23L114 33H119C123 33 126 36 126 40V48C126 50.2 124.2 52 122 52H112C112 45.9 107.1 41 101 41C94.9 41 90 45.9 90 52H50C50 45.9 45.1 41 39 41C32.9 41 28 45.9 28 52H25C23.3 52 22 50.7 22 49V44Z"
        fill="#FFFFFF"
        stroke="#161616"
        strokeWidth={2.5}
      />
      <Path
        d="M48 33L57 22H83L96 33H48Z"
        fill="#F7F7F7"
        stroke="#161616"
        strokeWidth={1.5}
      />
      <Circle cx={63} cy={28} r={3} fill="#161616" />
      <Circle cx={77} cy={28} r={3} fill="#161616" />
      <Circle cx={39} cy={52} r={9} fill="#161616" />
      <Circle cx={39} cy={52} r={4} fill="#FFFFFF" />
      <Circle cx={101} cy={52} r={9} fill="#161616" />
      <Circle cx={101} cy={52} r={4} fill="#FFFFFF" />
    </Svg>
  );
}

export function DriverAvatarArt({ width = 48, height = 48 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 48 48" fill="none">
      <Circle cx={24} cy={24} r={24} fill="#F7F7F7" />
      <Circle cx={24} cy={19} r={7} fill="#A8A8A8" />
      <Path
        d="M12 39C12 32.9249 16.9249 28 23 28H25C31.0751 28 36 32.9249 36 39"
        fill="#A8A8A8"
      />
    </Svg>
  );
}

export function TripCompleteArt({ width = 64, height = 64 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 64 64" fill="none">
      <Circle cx={32} cy={32} r={32} fill="#000000" />
      <Path
        d="M21 32.5L28.5 40L43 24.5"
        stroke="#FFFFFF"
        strokeWidth={4}
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function EmptyRidesArt({ width = 96, height = 96 }: SvgAssetProps) {
  return (
    <Svg width={width} height={height} viewBox="0 0 96 96" fill="none">
      <Circle cx={48} cy={48} r={44} fill="#F7F7F7" />
      <Path
        d="M24 54C24 49 27.5 45.5 32 44.5L40 34C42.5 31 46 29.5 50 29.5H61C65 29.5 68.5 31.5 71 35L76 44.5H78C80.5 44.5 82.5 46.5 82.5 49V57C82.5 58.9 80.9 60.5 79 60.5H73C73 56.1 69.4 52.5 65 52.5C60.6 52.5 57 56.1 57 60.5H39C39 56.1 35.4 52.5 31 52.5C26.6 52.5 23 56.1 23 60.5H26C24.9 60.5 24 59.6 24 58.5V54Z"
        fill="#A8A8A8"
      />
      <Circle cx={31} cy={60.5} r={5} fill="#7B7B7B" />
      <Circle cx={65} cy={60.5} r={5} fill="#7B7B7B" />
    </Svg>
  );
}
