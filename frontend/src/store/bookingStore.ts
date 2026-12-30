import { create } from 'zustand';
import { idempotencyKeys } from '../lib/apiClient';
import type { LocationDto, RideType } from '../lib/types';

export const BOOK_RIDE_IDEMPOTENCY_SCOPE = 'book-ride';

export const CURRENT_LOCATION_LAGOS: LocationDto = {
  id: 'loc-vi-adeola-odeku',
  name: 'Victoria Island',
  address: '4 Adeola Odeku St, Victoria Island',
  area: 'Victoria Island',
  lat: 6.4281,
  lng: 3.4219,
};

function isSameLocation(a: LocationDto | null, b: LocationDto | null): boolean {
  if (a === b) {
    return true;
  }
  if (!a || !b) {
    return false;
  }
  return (
    a.id === b.id &&
    a.address === b.address &&
    a.lat === b.lat &&
    a.lng === b.lng
  );
}

interface BookingState {
  pickup: LocationDto | null;
  destination: LocationDto | null;
  rideType: RideType;
  setPickup: (pickup: LocationDto | null) => void;
  setDestination: (destination: LocationDto | null) => void;
  setRideType: (rideType: RideType) => void;
  reset: () => void;
}

export const useBookingStore = create<BookingState>((set, get) => ({
  pickup: null,
  destination: null,
  rideType: 'gogo_basic',

  setPickup: (pickup) => {
    if (!isSameLocation(get().pickup, pickup)) {
      idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    }
    set({ pickup });
  },

  setDestination: (destination) => {
    if (!isSameLocation(get().destination, destination)) {
      idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    }
    set({ destination });
  },

  setRideType: (rideType) => {
    if (get().rideType !== rideType) {
      idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    }
    set({ rideType });
  },

  reset: () => {
    idempotencyKeys.clear(BOOK_RIDE_IDEMPOTENCY_SCOPE);
    set({
      pickup: null,
      destination: null,
      rideType: 'gogo_basic',
    });
  },
}));
