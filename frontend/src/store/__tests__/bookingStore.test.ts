jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(),
  setItemAsync: jest.fn(),
  deleteItemAsync: jest.fn(),
}));

import { idempotencyKeys } from '../../lib/apiClient';
import type { LocationDto } from '../../lib/types';
import {
  BOOK_RIDE_IDEMPOTENCY_SCOPE,
  CURRENT_LOCATION_LAGOS,
  useBookingStore,
} from '../bookingStore';

const DEST_YABA: LocationDto = {
  id: 'loc-unilag-yaba',
  name: 'University of Lagos, Yaba',
  address: 'University of Lagos, Yaba',
  area: 'Yaba',
  lat: 6.5158,
  lng: 3.3898,
};

const DEST_LEKKI: LocationDto = {
  id: 'loc-lekki-phase-1',
  name: 'Lekki Phase 1',
  address: 'Lekki Phase 1',
  area: 'Lekki',
  lat: 6.4478,
  lng: 3.4723,
};

describe('bookingStore', () => {
  beforeEach(() => {
    useBookingStore.getState().reset();
    idempotencyKeys.clearAll();
  });

  it('defaults to null locations and gogo_basic ride type', () => {
    const state = useBookingStore.getState();
    expect(state.pickup).toBeNull();
    expect(state.destination).toBeNull();
    expect(state.rideType).toBe('gogo_basic');
  });

  it('clears book-ride idempotency key when pickup, destination, or ride type changes', () => {
    const key1 = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    useBookingStore.getState().setPickup(CURRENT_LOCATION_LAGOS);
    const key2 = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    expect(key2).not.toBe(key1);

    // Re-setting the exact same pickup preserves the key for retries.
    useBookingStore.getState().setPickup({ ...CURRENT_LOCATION_LAGOS });
    expect(idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE)).toBe(key2);

    useBookingStore.getState().setDestination(DEST_YABA);
    const key3 = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    expect(key3).not.toBe(key2);

    useBookingStore.getState().setDestination(DEST_LEKKI);
    const key4 = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    expect(key4).not.toBe(key3);

    useBookingStore.getState().setRideType('gogo_luxury');
    const key5 = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    expect(key5).not.toBe(key4);

    // Re-setting the same ride type preserves the key.
    useBookingStore.getState().setRideType('gogo_luxury');
    expect(idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE)).toBe(key5);
  });

  it('reset restores defaults and clears book-ride idempotency key', () => {
    useBookingStore.getState().setPickup(CURRENT_LOCATION_LAGOS);
    useBookingStore.getState().setDestination(DEST_YABA);
    useBookingStore.getState().setRideType('gogo_share');
    const keyBeforeReset = idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE);

    useBookingStore.getState().reset();
    const state = useBookingStore.getState();
    expect(state.pickup).toBeNull();
    expect(state.destination).toBeNull();
    expect(state.rideType).toBe('gogo_basic');
    expect(idempotencyKeys.getOrCreate(BOOK_RIDE_IDEMPOTENCY_SCOPE)).not.toBe(
      keyBeforeReset,
    );
  });
});
