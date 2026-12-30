import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  LayoutChangeEvent,
  StyleProp,
  StyleSheet,
  Text,
  View,
  ViewStyle,
} from 'react-native';
import Svg, {
  Circle,
  Line,
  Path,
  Rect,
} from 'react-native-svg';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';
import {
  fetchDrivingRoute,
  getCachedDrivingRoute,
  getPointAlongRoute,
} from '../lib/routing';
import type { Coords, RideStatus } from '../lib/types';
import { tokens } from '../theme/tokens';

export type { Coords };

export interface BuildLeafletHtmlParams {
  pickup: Coords;
  destination?: Coords;
  driverLocation?: Coords;
  routeCoords?: Coords[];
  status?: RideStatus;
}

export interface RideMapProps {
  pickup: Coords;
  destination?: Coords;
  driverLocation?: Coords;
  status?: RideStatus;
  hideLegend?: boolean;
  testForceOffline?: boolean;
  style?: StyleProp<ViewStyle>;
}

const APPROACHING_LAT_OFFSET = -0.008;
const APPROACHING_LNG_OFFSET = -0.006;
const DEFAULT_MAP_WIDTH = 375;
const DEFAULT_MAP_HEIGHT = 380;

function serializeForScript(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c');
}

/**
 * Computes a deterministic driver coordinate for a ride stage when live GPS
 * telemetry is unavailable. When `routeCoords` is provided with at least two
 * points, `on_trip` snaps onto the real road midpoint instead of a straight line.
 */
export function interpolateDriverPosition(
  pickup: Coords,
  destination: Coords | undefined,
  status: RideStatus | undefined,
  routeCoords?: readonly Coords[],
): Coords {
  switch (status) {
    case 'arrived':
      return { lat: pickup.lat, lng: pickup.lng };
    case 'finished':
      return destination
        ? { lat: destination.lat, lng: destination.lng }
        : { lat: pickup.lat, lng: pickup.lng };
    case 'on_trip': {
      if (routeCoords && routeCoords.length >= 2) {
        return getPointAlongRoute(routeCoords, 0.5);
      }
      const target = destination ?? pickup;
      return {
        lat: (pickup.lat + target.lat) / 2,
        lng: (pickup.lng + target.lng) / 2,
      };
    }
    case 'driver_on_the_way':
      return {
        lat: pickup.lat + APPROACHING_LAT_OFFSET,
        lng: pickup.lng + APPROACHING_LNG_OFFSET,
      };
    default:
      return { lat: pickup.lat, lng: pickup.lng };
  }
}

/**
 * Builds self-contained Leaflet + OpenStreetMap HTML for `react-native-webview`.
 * Posts `{ type: 'MAP_OFFLINE', reason }` to React Native if Leaflet fails to
 * load, a tile request errors, or initial tiles time out so the native view can
 * switch to the local SVG fallback.
 */
export function buildLeafletHtml({
  pickup,
  destination,
  driverLocation,
  routeCoords,
  status,
}: BuildLeafletHtmlParams): string {
  const pickupJson = serializeForScript([pickup.lat, pickup.lng]);
  const destinationJson = destination
    ? serializeForScript([destination.lat, destination.lng])
    : 'null';
  const driverJson = driverLocation
    ? serializeForScript([driverLocation.lat, driverLocation.lng])
    : 'null';
  const statusJson = serializeForScript(status ?? null);
  const initialRouteJson =
    destination && routeCoords && routeCoords.length >= 2
      ? serializeForScript(routeCoords.map((c) => [c.lat, c.lng]))
      : destination
        ? serializeForScript([
            [pickup.lat, pickup.lng],
            [destination.lat, destination.lng],
          ])
        : '[]';

  const destinationScript = destination
    ? `
      var destinationLatLng = ${destinationJson};
      var initialRouteLatLngs = ${initialRouteJson};
      var destinationIcon = L.divIcon({
        className: 'gogo-marker gogo-marker-destination',
        html: '<div data-marker="destination" class="marker-destination"></div>',
        iconSize: [18, 18],
        iconAnchor: [9, 9]
      });
      var destinationMarker = L.marker(destinationLatLng, { icon: destinationIcon }).addTo(map);
      routePoints = initialRouteLatLngs.slice();
      var routePolyline = L.polyline(initialRouteLatLngs, {
        color: '#000000',
        weight: 3,
        opacity: 0.95,
        lineCap: 'round',
        lineJoin: 'round'
      }).addTo(map);
      window.__gogoSetRoute = function (latLngs) {
        if (!Array.isArray(latLngs) || latLngs.length < 2) {
          return;
        }
        routePoints = latLngs.slice();
        routePolyline.setLatLngs(latLngs);
        fitCurrentBounds();
      };
    `
    : `
      window.__gogoSetRoute = function () {};
    `;

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta
      name="viewport"
      content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no"
    />
    <title>GoGo Map</title>
    <link
      rel="stylesheet"
      href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css"
      onerror="window.__gogoNotifyOffline && window.__gogoNotifyOffline('leaflet_css_error')"
    />
    <style>
      html, body, #map {
        margin: 0;
        padding: 0;
        width: 100%;
        height: 100%;
        background: #F5F5F5;
        overflow: hidden;
      }
      .leaflet-tile-pane {
        filter: grayscale(100%) brightness(1.12) contrast(0.78);
      }
      .gogo-marker {
        background: transparent;
        border: none;
      }
      .marker-pickup {
        width: 18px;
        height: 18px;
        border-radius: 50%;
        background: #000000;
        border: 3px solid #FFFFFF;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
      }
      .marker-destination {
        width: 18px;
        height: 18px;
        border-radius: 4px;
        background: #161616;
        border: 3px solid #FFFFFF;
        box-shadow: 0 2px 6px rgba(0, 0, 0, 0.35);
      }
      .marker-driver {
        width: 26px;
        height: 26px;
        border-radius: 50%;
        background: #000000;
        border: 2.5px solid #FFFFFF;
        box-shadow: 0 3px 10px rgba(0, 0, 0, 0.4);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .marker-driver::after {
        content: '';
        width: 8px;
        height: 8px;
        border-radius: 50%;
        background: #22C55E;
      }
      .leaflet-control-attribution {
        font-size: 8px;
        opacity: 0.45;
        background: rgba(255, 255, 255, 0.55);
      }
    </style>
  </head>
  <body>
    <div id="map" data-status=${serializeForScript(status ?? '')}></div>
    <script>
      (function () {
        var offlineSent = false;
        window.__gogoNotifyOffline = function (reason) {
          if (offlineSent) return;
          offlineSent = true;
          try {
            if (window.ReactNativeWebView && window.ReactNativeWebView.postMessage) {
              window.ReactNativeWebView.postMessage(
                JSON.stringify({ type: 'MAP_OFFLINE', reason: reason })
              );
            }
          } catch (e) {}
        };
      })();
    </script>
    <script
      src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"
      onerror="window.__gogoNotifyOffline && window.__gogoNotifyOffline('leaflet_js_error')"
    ></script>
    <script>
      (function () {
        if (typeof L === 'undefined') {
          window.__gogoNotifyOffline('leaflet_missing');
          return;
        }

        var pickupLatLng = ${pickupJson};
        var initialDriver = ${driverJson};
        var rideStatus = ${statusJson};
        var routePoints = [pickupLatLng];
        var firstTileLoaded = false;

        var map = L.map('map', {
          zoomControl: false,
          attributionControl: true
        }).setView(pickupLatLng, 14);

        var tileLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
          maxZoom: 19,
          attribution: '&copy; OpenStreetMap'
        });

        var tileTimer = setTimeout(function () {
          if (!firstTileLoaded) {
            window.__gogoNotifyOffline('tile_timeout');
          }
        }, 5000);

        tileLayer.on('tileload', function () {
          firstTileLoaded = true;
          clearTimeout(tileTimer);
        });

        tileLayer.on('load', function () {
          firstTileLoaded = true;
          clearTimeout(tileTimer);
        });

        tileLayer.on('tileerror', function () {
          clearTimeout(tileTimer);
          window.__gogoNotifyOffline('tileerror');
        });

        tileLayer.addTo(map);

        var pickupIcon = L.divIcon({
          className: 'gogo-marker gogo-marker-pickup',
          html: '<div data-marker="pickup" class="marker-pickup"></div>',
          iconSize: [18, 18],
          iconAnchor: [9, 9]
        });
        L.marker(pickupLatLng, { icon: pickupIcon }).addTo(map);

        ${destinationScript}

        var driverMarker = null;
        var driverIcon = L.divIcon({
          className: 'gogo-marker gogo-marker-driver',
          html: '<div data-marker="driver" class="marker-driver"></div>',
          iconSize: [26, 26],
          iconAnchor: [13, 13]
        });

        function fitCurrentBounds() {
          var pts = routePoints.slice();
          if (driverMarker) {
            var ll = driverMarker.getLatLng();
            pts.push([ll.lat, ll.lng]);
          }
          if (pts.length > 1) {
            map.fitBounds(L.latLngBounds(pts), { padding: [48, 48], maxZoom: 16 });
          } else {
            map.setView(pickupLatLng, 15);
          }
        }

        window.__gogoSetDriver = function (coords) {
          if (!coords || typeof coords.lat !== 'number' || typeof coords.lng !== 'number') {
            if (driverMarker) {
              map.removeLayer(driverMarker);
              driverMarker = null;
              fitCurrentBounds();
            }
            return;
          }
          var nextLatLng = [coords.lat, coords.lng];
          if (driverMarker) {
            driverMarker.setLatLng(nextLatLng);
          } else {
            driverMarker = L.marker(nextLatLng, { icon: driverIcon }).addTo(map);
          }
          fitCurrentBounds();
        };

        if (initialDriver) {
          driverMarker = L.marker(initialDriver, { icon: driverIcon }).addTo(map);
        }

        fitCurrentBounds();
        document.getElementById('map').setAttribute('data-ride-status', rideStatus || '');
      })();
    </script>
  </body>
</html>`;
}

function resolveDisplayedDriver(
  pickup: Coords,
  destination: Coords | undefined,
  driverLocation: Coords | undefined,
  status: RideStatus | undefined,
  routeCoords?: readonly Coords[],
): Coords | undefined {
  if (driverLocation) {
    return driverLocation;
  }
  if (
    status === 'driver_on_the_way' ||
    status === 'arrived' ||
    status === 'on_trip' ||
    status === 'finished'
  ) {
    return interpolateDriverPosition(pickup, destination, status, routeCoords);
  }
  return undefined;
}

interface ProjectedPoint {
  x: number;
  y: number;
}

function projectPoints(
  points: Coords[],
  width: number,
  height: number,
): ProjectedPoint[] {
  const padX = Math.min(64, width * 0.16);
  const padTop = Math.min(84, height * 0.22);
  const padBottom = Math.min(72, height * 0.18);
  const usableW = Math.max(40, width - padX * 2);
  const usableH = Math.max(40, height - padTop - padBottom);

  const lats = points.map((p) => p.lat);
  const lngs = points.map((p) => p.lng);
  const minLat = Math.min(...lats);
  const maxLat = Math.max(...lats);
  const minLng = Math.min(...lngs);
  const maxLng = Math.max(...lngs);
  const latSpan = maxLat - minLat;
  const lngSpan = maxLng - minLng;

  return points.map((p) => {
    const nx = lngSpan < 1e-6 ? 0.5 : (p.lng - minLng) / lngSpan;
    const ny = latSpan < 1e-6 ? 0.5 : 1 - (p.lat - minLat) / latSpan;
    return {
      x: padX + nx * usableW,
      y: padTop + ny * usableH,
    };
  });
}

function OfflineSvgMap({
  pickup,
  destination,
  driverLocation,
  routeCoords,
  hideLegend = false,
  width,
  height,
}: {
  pickup: Coords;
  destination?: Coords;
  driverLocation?: Coords;
  routeCoords?: readonly Coords[];
  hideLegend?: boolean;
  width: number;
  height: number;
}) {
  const allCoords: Coords[] = [pickup];
  const destIndex = destination ? allCoords.push(destination) - 1 : -1;
  const driverIndex = driverLocation ? allCoords.push(driverLocation) - 1 : -1;
  const hasRoadRoute = Boolean(
    destination && routeCoords && routeCoords.length >= 2,
  );
  const routeStartIndex = allCoords.length;
  if (hasRoadRoute && routeCoords) {
    for (const pt of routeCoords) {
      allCoords.push(pt);
    }
  }

  const projected = projectPoints(allCoords, width, height);
  const pickupPt = projected[0];
  const destPt = destIndex >= 0 ? projected[destIndex] : null;
  const driverPt = driverIndex >= 0 ? projected[driverIndex] : null;

  const routePath = hasRoadRoute
    ? projected
        .slice(routeStartIndex)
        .map((pt, idx) => `${idx === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
        .join(' ')
    : destPt
      ? `M ${pickupPt.x} ${pickupPt.y} L ${destPt.x} ${destPt.y}`
      : null;

  const gridCols = [0.2, 0.4, 0.6, 0.8];
  const gridRows = [0.22, 0.44, 0.66, 0.86];

  return (
    <View testID="ride-map-offline-fallback" style={styles.fallbackContainer}>
      <Svg width={width} height={height}>
        <Rect x={0} y={0} width={width} height={height} fill="#F5F5F5" />

        {/* Stylized Lagos street blocks */}
        <Path
          d={`M 0 ${height * 0.34} L ${width} ${height * 0.18} L ${width} ${height * 0.24} L 0 ${height * 0.4} Z`}
          fill="#FFFFFF"
        />
        <Path
          d={`M ${width * 0.15} 0 L ${width * 0.22} 0 L ${width * 0.56} ${height} L ${width * 0.48} ${height} Z`}
          fill="#FFFFFF"
        />
        <Path
          d={`M 0 ${height * 0.72} L ${width} ${height * 0.58} L ${width} ${height * 0.63} L 0 ${height * 0.77} Z`}
          fill="#FFFFFF"
        />

        {gridCols.map((ratio) => (
          <Line
            key={`col-${ratio}`}
            x1={width * ratio}
            y1={0}
            x2={width * ratio}
            y2={height}
            stroke="#EAEAEA"
            strokeWidth={1}
          />
        ))}
        {gridRows.map((ratio) => (
          <Line
            key={`row-${ratio}`}
            x1={0}
            y1={height * ratio}
            x2={width}
            y2={height * ratio}
            stroke="#EAEAEA"
            strokeWidth={1}
          />
        ))}

        {/* Soft water edge accent evocative of Lagos Lagoon */}
        <Path
          d={`M ${width * 0.72} 0 Q ${width * 0.82} ${height * 0.3} ${width * 0.96} ${height * 0.46} L ${width} ${height * 0.46} L ${width} 0 Z`}
          fill="#EEEEEE"
          opacity={0.7}
        />

        {routePath ? (
          <>
            <Path
              d={routePath}
              stroke="#FFFFFF"
              strokeWidth={8}
              strokeLinecap="round"
              fill="none"
            />
            <Path
              d={routePath}
              stroke={tokens.colors.textPrimary}
              strokeWidth={4}
              strokeLinecap="round"
              fill="none"
            />
          </>
        ) : null}

        {/* Pickup marker */}
        <Circle cx={pickupPt.x} cy={pickupPt.y} r={14} fill="rgba(0,0,0,0.12)" />
        <Circle
          cx={pickupPt.x}
          cy={pickupPt.y}
          r={8}
          fill={tokens.colors.black}
          stroke={tokens.colors.white}
          strokeWidth={3}
        />

        {/* Destination marker */}
        {destPt ? (
          <Rect
            x={destPt.x - 8}
            y={destPt.y - 8}
            width={16}
            height={16}
            rx={4}
            fill={tokens.colors.textPrimary}
            stroke={tokens.colors.white}
            strokeWidth={3}
          />
        ) : null}

        {/* Driver marker */}
        {driverPt ? (
          <>
            <Circle
              cx={driverPt.x}
              cy={driverPt.y}
              r={18}
              fill="rgba(34,197,94,0.22)"
            />
            <Circle
              cx={driverPt.x}
              cy={driverPt.y}
              r={11}
              fill={tokens.colors.black}
              stroke={tokens.colors.white}
              strokeWidth={2.5}
            />
            <Circle cx={driverPt.x} cy={driverPt.y} r={4} fill="#22C55E" />
          </>
        ) : null}
      </Svg>

      {!hideLegend ? (
        <View pointerEvents="none" style={styles.offlineBottomBar}>
          <View style={styles.legendRow}>
            <View style={styles.legendItem}>
              <View style={styles.legendPickupDot} />
              <Text style={styles.legendText}>Pickup</Text>
            </View>
            {destination ? (
              <View style={styles.legendItem}>
                <View style={styles.legendDestSquare} />
                <Text style={styles.legendText}>Destination</Text>
              </View>
            ) : null}
            {driverLocation ? (
              <View style={styles.legendItem}>
                <View style={styles.legendDriverDot} />
                <Text style={styles.legendText}>Driver</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.offlineBadge}>
            <View style={styles.offlineDot} />
            <Text style={styles.offlineBadgeText}>Offline map preview</Text>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function RideMap({
  pickup,
  destination,
  driverLocation,
  status,
  hideLegend = false,
  testForceOffline = false,
  style,
}: RideMapProps) {
  const webViewRef = useRef<WebView<object> | null>(null);
  const [webViewLoaded, setWebViewLoaded] = useState(false);
  const [isOffline, setIsOffline] = useState(testForceOffline);
  const [layout, setLayout] = useState({
    width: DEFAULT_MAP_WIDTH,
    height: DEFAULT_MAP_HEIGHT,
  });

  const [routeCoords, setRouteCoords] = useState<Coords[] | undefined>(() =>
    destination
      ? getCachedDrivingRoute(pickup, destination)?.coords
      : undefined,
  );

  useEffect(() => {
    if (testForceOffline) {
      setIsOffline(true);
    } else {
      setIsOffline(false);
    }
  }, [testForceOffline]);

  // Build HTML per route key so 2s status polls do not reload the WebView.
  const routeKey = `${pickup.lat},${pickup.lng}|${destination?.lat ?? ''},${destination?.lng ?? ''}`;

  useEffect(() => {
    if (!destination || testForceOffline) {
      setRouteCoords(undefined);
      return;
    }

    const cached = getCachedDrivingRoute(pickup, destination);
    if (cached) {
      setRouteCoords(cached.coords);
      return;
    }

    setRouteCoords(undefined);
    const controller = new AbortController();
    let cancelled = false;

    void fetchDrivingRoute(pickup, destination, {
      signal: controller.signal,
    }).then((result) => {
      if (!cancelled && result && result.coords.length >= 2) {
        setRouteCoords(result.coords);
      }
    });

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey, testForceOffline]);

  const resolvedDriver = useMemo(
    () =>
      resolveDisplayedDriver(
        pickup,
        destination,
        driverLocation,
        status,
        routeCoords,
      ),
    [
      pickup.lat,
      pickup.lng,
      destination?.lat,
      destination?.lng,
      driverLocation?.lat,
      driverLocation?.lng,
      status,
      routeCoords,
    ],
  );

  const html = useMemo(() => {
    const cachedCoords = destination
      ? getCachedDrivingRoute(pickup, destination)?.coords
      : undefined;
    return buildLeafletHtml({
      pickup: { lat: pickup.lat, lng: pickup.lng },
      destination:
        destination != null
          ? { lat: destination.lat, lng: destination.lng }
          : undefined,
      driverLocation: resolvedDriver,
      routeCoords: cachedCoords,
      status,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeKey]);

  useEffect(() => {
    setWebViewLoaded(false);
  }, [routeKey]);

  const syncRoutePolyline = useCallback(() => {
    if (
      !webViewRef.current ||
      isOffline ||
      testForceOffline ||
      !routeCoords ||
      routeCoords.length < 2
    ) {
      return;
    }
    const payload = serializeForScript(routeCoords.map((c) => [c.lat, c.lng]));
    webViewRef.current.injectJavaScript(
      `window.__gogoSetRoute && window.__gogoSetRoute(${payload}); true;`,
    );
  }, [isOffline, routeCoords, testForceOffline]);

  const syncDriverMarker = useCallback(() => {
    if (!webViewRef.current || isOffline || testForceOffline) {
      return;
    }
    const payload = resolvedDriver
      ? serializeForScript({ lat: resolvedDriver.lat, lng: resolvedDriver.lng })
      : 'null';
    webViewRef.current.injectJavaScript(
      `window.__gogoSetDriver && window.__gogoSetDriver(${payload}); true;`,
    );
  }, [isOffline, resolvedDriver, testForceOffline]);

  useEffect(() => {
    if (webViewLoaded) {
      syncRoutePolyline();
    }
  }, [syncRoutePolyline, webViewLoaded]);

  useEffect(() => {
    if (webViewLoaded) {
      syncDriverMarker();
    }
  }, [syncDriverMarker, webViewLoaded]);

  const handleLayout = (event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    if (width > 0 && height > 0) {
      setLayout({ width, height });
    }
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const parsed: unknown = JSON.parse(event.nativeEvent.data);
      if (
        typeof parsed === 'object' &&
        parsed !== null &&
        'type' in parsed &&
        (parsed.type === 'MAP_OFFLINE' || parsed.type === 'tile_error')
      ) {
        setIsOffline(true);
      }
    } catch {
      // Ignore unrecognized WebView messages.
    }
  };

  const showFallback = testForceOffline || isOffline;

  return (
    <View onLayout={handleLayout} style={[styles.container, style]}>
      {showFallback ? (
        <OfflineSvgMap
          pickup={pickup}
          destination={destination}
          driverLocation={resolvedDriver}
          routeCoords={routeCoords}
          hideLegend={hideLegend}
          width={layout.width}
          height={layout.height}
        />
      ) : (
        <WebView<object>
          key={routeKey}
          ref={webViewRef}
          testID="ride-map-webview"
          originWhitelist={['*']}
          source={{ html }}
          javaScriptEnabled
          domStorageEnabled
          scrollEnabled={false}
          showsHorizontalScrollIndicator={false}
          showsVerticalScrollIndicator={false}
          onMessage={handleMessage}
          onLoadEnd={() => {
            setWebViewLoaded(true);
            syncRoutePolyline();
            syncDriverMarker();
          }}
          onError={() => setIsOffline(true)}
          onHttpError={(event) => {
            if (event.nativeEvent.statusCode >= 400) {
              setIsOffline(true);
            }
          }}
          onContentProcessDidTerminate={() => setIsOffline(true)}
          style={styles.webview}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    width: '100%',
    backgroundColor: '#F2F3F5',
    overflow: 'hidden',
  },
  webview: {
    flex: 1,
    backgroundColor: '#F2F3F5',
  },
  fallbackContainer: {
    flex: 1,
    position: 'relative',
    backgroundColor: '#F2F3F5',
  },
  offlineBottomBar: {
    position: 'absolute',
    left: tokens.spacing.lg,
    right: tokens.spacing.lg,
    bottom: tokens.spacing.md,
    flexDirection: 'row',
    flexWrap: 'wrap',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: tokens.spacing.sm,
  },
  offlineBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: 6,
    borderRadius: tokens.radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.94)',
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  offlineDot: {
    width: 7,
    height: 7,
    borderRadius: 3.5,
    backgroundColor: tokens.colors.textSecondary,
  },
  offlineBadgeText: {
    fontFamily: tokens.fonts.semibold,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textSecondary,
  },
  legendRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: tokens.spacing.md,
    paddingHorizontal: tokens.spacing.md,
    paddingVertical: 6,
    borderRadius: tokens.radii.pill,
    backgroundColor: 'rgba(255, 255, 255, 0.92)',
    borderWidth: 1,
    borderColor: tokens.colors.border,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  legendPickupDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: tokens.colors.black,
  },
  legendDestSquare: {
    width: 8,
    height: 8,
    borderRadius: 2,
    backgroundColor: tokens.colors.textPrimary,
  },
  legendDriverDot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: '#22C55E',
    borderWidth: 1.5,
    borderColor: tokens.colors.black,
  },
  legendText: {
    fontFamily: tokens.fonts.medium,
    fontSize: tokens.typography.small.fontSize,
    color: tokens.colors.textPrimary,
  },
});
