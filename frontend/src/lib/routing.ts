import type { Coords } from './types';

export const OSRM_BASE_URL =
  'https://router.project-osrm.org/route/v1/driving';
export const DEFAULT_ROUTE_TIMEOUT_MS = 4500;
const MAX_CACHE_ENTRIES = 100;
const ENDPOINT_STITCH_THRESHOLD_DEG = 0.0001;

export interface DrivingRoute {
  coords: Coords[];
  distanceMeters: number;
  durationSeconds: number;
}

export interface FetchDrivingRouteOptions {
  timeoutMs?: number;
  signal?: AbortSignal;
}

const routeCache = new Map<string, DrivingRoute>();
const inFlightRequests = new Map<string, Promise<DrivingRoute | null>>();

function roundCoord(value: number): string {
  return value.toFixed(5);
}

/**
 * Builds a stable cache key rounded to 5 decimal places (~1m precision).
 */
export function buildRouteCacheKey(
  pickup: Coords,
  destination: Coords,
): string {
  return `${roundCoord(pickup.lat)},${roundCoord(pickup.lng)}|${roundCoord(destination.lat)},${roundCoord(destination.lng)}`;
}

/**
 * Returns a cached driving route if present.
 */
export function getCachedDrivingRoute(
  pickup: Coords,
  destination: Coords,
): DrivingRoute | null {
  return routeCache.get(buildRouteCacheKey(pickup, destination)) ?? null;
}

/**
 * Clears the in-memory driving route cache and pending request map (useful in tests).
 */
export function clearRouteCache(): void {
  routeCache.clear();
  inFlightRequests.clear();
}

function storeInCache(key: string, route: DrivingRoute): void {
  if (routeCache.size >= MAX_CACHE_ENTRIES && !routeCache.has(key)) {
    const oldestKey = routeCache.keys().next().value;
    if (oldestKey !== undefined) {
      routeCache.delete(oldestKey);
    }
  }
  routeCache.set(key, route);
}

function isFarFrom(a: Coords, b: Coords): boolean {
  return (
    Math.abs(a.lat - b.lat) > ENDPOINT_STITCH_THRESHOLD_DEG ||
    Math.abs(a.lng - b.lng) > ENDPOINT_STITCH_THRESHOLD_DEG
  );
}

function parseOsrmRoute(
  payload: unknown,
  pickup: Coords,
  destination: Coords,
): DrivingRoute | null {
  if (typeof payload !== 'object' || payload === null) {
    return null;
  }
  const data = payload as {
    code?: unknown;
    routes?: Array<{
      distance?: unknown;
      duration?: unknown;
      geometry?: {
        coordinates?: unknown;
      };
    }>;
  };

  if (data.code !== 'Ok' || !Array.isArray(data.routes) || !data.routes[0]) {
    return null;
  }

  const firstRoute = data.routes[0];
  const rawCoords = firstRoute.geometry?.coordinates;
  if (!Array.isArray(rawCoords) || rawCoords.length < 2) {
    return null;
  }

  const coords: Coords[] = [];
  for (const point of rawCoords) {
    if (!Array.isArray(point) || point.length < 2) {
      return null;
    }
    const lng = point[0];
    const lat = point[1];
    if (
      typeof lat !== 'number' ||
      typeof lng !== 'number' ||
      !Number.isFinite(lat) ||
      !Number.isFinite(lng)
    ) {
      return null;
    }
    coords.push({ lat, lng });
  }

  if (isFarFrom(coords[0], pickup)) {
    coords.unshift({ lat: pickup.lat, lng: pickup.lng });
  }
  if (isFarFrom(coords[coords.length - 1], destination)) {
    coords.push({ lat: destination.lat, lng: destination.lng });
  }

  const distanceMeters =
    typeof firstRoute.distance === 'number' &&
    Number.isFinite(firstRoute.distance)
      ? firstRoute.distance
      : 0;
  const durationSeconds =
    typeof firstRoute.duration === 'number' &&
    Number.isFinite(firstRoute.duration)
      ? firstRoute.duration
      : 0;

  return { coords, distanceMeters, durationSeconds };
}

async function performOsrmFetch(
  pickup: Coords,
  destination: Coords,
  key: string,
  timeoutMs: number,
  externalSignal?: AbortSignal,
): Promise<DrivingRoute | null> {
  if (externalSignal?.aborted) {
    return null;
  }

  const controller = new AbortController();
  let timedOut = false;
  const timeoutId = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);

  const onExternalAbort = () => controller.abort();
  if (externalSignal) {
    externalSignal.addEventListener('abort', onExternalAbort, { once: true });
  }

  try {
    // OSRM expects lng,lat coordinate order in both URL and GeoJSON output.
    const url = `${OSRM_BASE_URL}/${pickup.lng},${pickup.lat};${destination.lng},${destination.lat}?overview=full&geometries=geojson`;
    const response = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
    });
    if (!response.ok) {
      return null;
    }
    const json: unknown = await response.json();
    const parsed = parseOsrmRoute(json, pickup, destination);
    if (!parsed) {
      return null;
    }
    storeInCache(key, parsed);
    return parsed;
  } catch {
    if (timedOut || externalSignal?.aborted) {
      return null;
    }
    return null;
  } finally {
    clearTimeout(timeoutId);
    if (externalSignal) {
      externalSignal.removeEventListener('abort', onExternalAbort);
    }
  }
}

/**
 * Fetches a real road-following route from OSRM (OpenStreetMap road data).
 * Returns cached results immediately, deduplicates concurrent calls, and
 * gracefully returns null on timeout, abort, or network errors.
 */
export function fetchDrivingRoute(
  pickup: Coords,
  destination: Coords,
  options?: FetchDrivingRouteOptions,
): Promise<DrivingRoute | null> {
  const key = buildRouteCacheKey(pickup, destination);
  const cached = routeCache.get(key);
  if (cached) {
    return Promise.resolve(cached);
  }

  const timeoutMs = options?.timeoutMs ?? DEFAULT_ROUTE_TIMEOUT_MS;
  const externalSignal = options?.signal;

  if (!externalSignal) {
    const existing = inFlightRequests.get(key);
    if (existing) {
      return existing;
    }
    const promise = performOsrmFetch(
      pickup,
      destination,
      key,
      timeoutMs,
    ).finally(() => {
      inFlightRequests.delete(key);
    });
    inFlightRequests.set(key, promise);
    return promise;
  }

  return performOsrmFetch(pickup, destination, key, timeoutMs, externalSignal);
}

/**
 * Returns a coordinate at `fraction` (clamped to [0, 1]) along a polyline
 * measured by cumulative segment length, keeping markers snapped onto the road.
 */
export function getPointAlongRoute(
  coords: readonly Coords[],
  fraction: number,
): Coords {
  if (coords.length === 0) {
    return { lat: 0, lng: 0 };
  }
  if (coords.length === 1) {
    return { lat: coords[0].lat, lng: coords[0].lng };
  }

  const clamped = Math.max(0, Math.min(1, fraction));
  if (clamped === 0) {
    return { lat: coords[0].lat, lng: coords[0].lng };
  }
  if (clamped === 1) {
    const last = coords[coords.length - 1];
    return { lat: last.lat, lng: last.lng };
  }

  const segLengths: number[] = [];
  let totalLength = 0;
  for (let i = 0; i < coords.length - 1; i++) {
    const dLat = coords[i + 1].lat - coords[i].lat;
    const dLng = coords[i + 1].lng - coords[i].lng;
    const len = Math.hypot(dLat, dLng);
    segLengths.push(len);
    totalLength += len;
  }

  if (totalLength === 0) {
    return { lat: coords[0].lat, lng: coords[0].lng };
  }

  const targetDist = totalLength * clamped;
  let walked = 0;
  for (let i = 0; i < segLengths.length; i++) {
    const segLen = segLengths[i];
    if (walked + segLen >= targetDist && segLen > 0) {
      const localT = (targetDist - walked) / segLen;
      const a = coords[i];
      const b = coords[i + 1];
      return {
        lat: a.lat + (b.lat - a.lat) * localT,
        lng: a.lng + (b.lng - a.lng) * localT,
      };
    }
    walked += segLen;
  }

  const last = coords[coords.length - 1];
  return { lat: last.lat, lng: last.lng };
}
