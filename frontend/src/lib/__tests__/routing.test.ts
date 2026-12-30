import {
  OSRM_BASE_URL,
  clearRouteCache,
  fetchDrivingRoute,
  getCachedDrivingRoute,
  getPointAlongRoute,
} from '../routing';

const PICKUP = { lat: 6.4281, lng: 3.4219 };
const DESTINATION = { lat: 6.5158, lng: 3.3898 };

describe('routing utilities', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    clearRouteCache();
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    jest.restoreAllMocks();
  });

  it('requests OSRM with lng,lat order, converts GeoJSON to lat/lng, stitches endpoints, and caches results', async () => {
    const fetchMock = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 15181.2,
            duration: 915.2,
            geometry: {
              coordinates: [
                [3.4225, 6.4285],
                [3.41, 6.46],
                [3.3905, 6.515],
              ],
            },
          },
        ],
      }),
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const route = await fetchDrivingRoute(PICKUP, DESTINATION);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledWith(
      `${OSRM_BASE_URL}/${PICKUP.lng},${PICKUP.lat};${DESTINATION.lng},${DESTINATION.lat}?overview=full&geometries=geojson`,
      expect.objectContaining({ method: 'GET' }),
    );
    expect(route).not.toBeNull();
    expect(route?.distanceMeters).toBe(15181.2);
    expect(route?.durationSeconds).toBe(915.2);
    // Endpoints stitched because OSRM snapped >0.0001° from pickup/destination
    expect(route?.coords[0]).toEqual(PICKUP);
    expect(route?.coords[1]).toEqual({ lat: 6.4285, lng: 3.4225 });
    expect(route?.coords[2]).toEqual({ lat: 6.46, lng: 3.41 });
    expect(route?.coords[3]).toEqual({ lat: 6.515, lng: 3.3905 });
    expect(route?.coords[4]).toEqual(DESTINATION);

    // Cached hit avoids re-fetching
    expect(getCachedDrivingRoute(PICKUP, DESTINATION)).toEqual(route);
    const second = await fetchDrivingRoute(PICKUP, DESTINATION);
    expect(second).toEqual(route);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('deduplicates concurrent requests for the same route', async () => {
    let resolveFetch!: (value: unknown) => void;
    const fetchMock = jest.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveFetch = resolve;
        }),
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const p1 = fetchDrivingRoute(PICKUP, DESTINATION);
    const p2 = fetchDrivingRoute(PICKUP, DESTINATION);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveFetch({
      ok: true,
      json: async () => ({
        code: 'Ok',
        routes: [
          {
            distance: 1000,
            duration: 120,
            geometry: {
              coordinates: [
                [PICKUP.lng, PICKUP.lat],
                [DESTINATION.lng, DESTINATION.lat],
              ],
            },
          },
        ],
      }),
    });

    const [r1, r2] = await Promise.all([p1, p2]);
    expect(r1).toEqual(r2);
    expect(r1?.coords).toEqual([PICKUP, DESTINATION]);
  });

  it('returns null cleanly on HTTP errors, malformed JSON, or network failure', async () => {
    globalThis.fetch = jest.fn().mockResolvedValue({ ok: false }) as unknown as typeof fetch;
    expect(await fetchDrivingRoute(PICKUP, DESTINATION)).toBeNull();

    globalThis.fetch = jest.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ code: 'NoRoute', routes: [] }),
    }) as unknown as typeof fetch;
    expect(await fetchDrivingRoute(PICKUP, DESTINATION)).toBeNull();

    globalThis.fetch = jest
      .fn()
      .mockRejectedValue(new Error('network down')) as unknown as typeof fetch;
    expect(await fetchDrivingRoute(PICKUP, DESTINATION)).toBeNull();
  });

  it('interpolates along an L-shaped road polyline without cutting corners', () => {
    const lShape = [
      { lat: 0, lng: 0 },
      { lat: 0, lng: 1 },
      { lat: 1, lng: 1 },
    ];

    expect(getPointAlongRoute(lShape, -0.5)).toEqual({ lat: 0, lng: 0 });
    expect(getPointAlongRoute(lShape, 0)).toEqual({ lat: 0, lng: 0 });
    expect(getPointAlongRoute(lShape, 0.5)).toEqual({ lat: 0, lng: 1 });
    expect(getPointAlongRoute(lShape, 0.75)).toEqual({ lat: 0.5, lng: 1 });
    expect(getPointAlongRoute(lShape, 1)).toEqual({ lat: 1, lng: 1 });
    expect(getPointAlongRoute(lShape, 2)).toEqual({ lat: 1, lng: 1 });
  });
});
