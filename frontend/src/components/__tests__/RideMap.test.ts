jest.mock('react-native-webview', () => ({
  WebView: () => null,
}));

import {
  buildLeafletHtml,
  interpolateDriverPosition,
} from '../RideMap';

const PICKUP = { lat: 6.4281, lng: 3.4219 };
const DESTINATION = { lat: 6.4698, lng: 3.5852 };

describe('interpolateDriverPosition', () => {
  it('returns pickup coordinates when status is arrived', () => {
    expect(interpolateDriverPosition(PICKUP, DESTINATION, 'arrived')).toEqual(
      PICKUP,
    );
  });

  it('returns destination coordinates when status is finished', () => {
    expect(interpolateDriverPosition(PICKUP, DESTINATION, 'finished')).toEqual(
      DESTINATION,
    );
  });

  it('falls back to pickup coordinates when finished without a destination', () => {
    expect(interpolateDriverPosition(PICKUP, undefined, 'finished')).toEqual(
      PICKUP,
    );
  });

  it('returns the midpoint between pickup and destination when status is on_trip', () => {
    const pos = interpolateDriverPosition(PICKUP, DESTINATION, 'on_trip');
    expect(pos.lat).toBeCloseTo((PICKUP.lat + DESTINATION.lat) / 2, 6);
    expect(pos.lng).toBeCloseTo((PICKUP.lng + DESTINATION.lng) / 2, 6);
  });

  it('returns an approaching coordinate distinct from pickup when status is driver_on_the_way', () => {
    const pos = interpolateDriverPosition(
      PICKUP,
      DESTINATION,
      'driver_on_the_way',
    );
    expect(Number.isFinite(pos.lat)).toBe(true);
    expect(Number.isFinite(pos.lng)).toBe(true);
    expect(pos).not.toEqual(PICKUP);
    expect(pos).not.toEqual(DESTINATION);
  });

  it('snaps on_trip driver position onto provided road polyline midpoint', () => {
    const roadRoute = [
      { lat: 6.4281, lng: 3.4219 },
      { lat: 6.4281, lng: 3.5219 },
      { lat: 6.5281, lng: 3.5219 },
    ];
    const pos = interpolateDriverPosition(
      roadRoute[0],
      roadRoute[2],
      'on_trip',
      roadRoute,
    );
    expect(pos.lat).toBeCloseTo(6.4281, 6);
    expect(pos.lng).toBeCloseTo(3.5219, 6);
  });
});

describe('buildLeafletHtml', () => {
  it('embeds custom road route coordinates and window.__gogoSetRoute', () => {
    const roadRoute = [
      PICKUP,
      { lat: 6.44, lng: 3.45 },
      { lat: 6.455, lng: 3.52 },
      DESTINATION,
    ];
    const html = buildLeafletHtml({
      pickup: PICKUP,
      destination: DESTINATION,
      routeCoords: roadRoute,
      status: 'on_trip',
    });

    expect(html).toContain('window.__gogoSetRoute');
    expect(html).toContain('6.44');
    expect(html).toContain('3.45');
    expect(html).toContain('6.455');
    expect(html).toContain('3.52');
    expect(html).toContain('L.polyline');
  });

  it('includes pickup and destination markers plus route coordinates', () => {
    const driver = { lat: 6.449, lng: 3.5035 };
    const html = buildLeafletHtml({
      pickup: PICKUP,
      destination: DESTINATION,
      driverLocation: driver,
      status: 'on_trip',
    });

    expect(html).toContain('<!DOCTYPE html>');
    expect(html).toContain('tile.openstreetmap.org');
    expect(html).toContain(String(PICKUP.lat));
    expect(html).toContain(String(PICKUP.lng));
    expect(html).toContain(String(DESTINATION.lat));
    expect(html).toContain(String(DESTINATION.lng));
    expect(html).toContain(String(driver.lat));
    expect(html).toContain(String(driver.lng));
    expect(html).toContain('pickup');
    expect(html).toContain('destination');
    expect(html).toContain('driver');
    expect(html).toContain('L.polyline');
  });

  it('includes an offline tile-error postMessage fallback trigger', () => {
    const html = buildLeafletHtml({
      pickup: PICKUP,
      destination: DESTINATION,
      status: 'driver_on_the_way',
    });

    expect(html).toContain('tileerror');
    expect(html).toContain('postMessage');
    expect(html).toContain('ReactNativeWebView');
    expect(html).toContain('MAP_OFFLINE');
  });

  it('renders valid pickup-only html when destination is omitted', () => {
    const html = buildLeafletHtml({
      pickup: PICKUP,
      status: 'searching',
    });

    expect(html).toContain(String(PICKUP.lat));
    expect(html).toContain(String(PICKUP.lng));
    expect(html).toContain('pickup');
    expect(html).not.toContain('L.polyline');
  });
});
