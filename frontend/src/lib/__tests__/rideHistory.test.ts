import {
  formatMonthHeading,
  formatRideDateTime,
  getPaymentMethodLabel,
  getRideTypeLabel,
  groupRidesByMonth,
} from '../rideHistory';
import type { RideDto } from '../types';

function makeRide(overrides: Partial<RideDto>): RideDto {
  return {
    id: 'ride-1',
    rider_id: 'user-1',
    driver_id: 'driver-1',
    driver: null,
    ride_type: 'gogo_basic',
    status: 'finished',
    pickup_address: '4 Adeola Odeku St, Victoria Island',
    pickup_lat: 6.4281,
    pickup_lng: 3.4219,
    destination_address: 'iFitness, Fara Park, Lekki',
    destination_lat: 6.4698,
    destination_lng: 3.5852,
    scheduled_for: null,
    distance_km: 18.4,
    base_fare_kobo: 250000,
    discount_kobo: 0,
    final_fare_kobo: 250000,
    payment_status: 'paid',
    rating: 5,
    rating_comment: null,
    stage_updated_at: '2026-12-20T14:30:00Z',
    created_at: '2026-12-20T14:00:00Z',
    updated_at: '2026-12-20T14:30:00Z',
    ...overrides,
  };
}

describe('rideHistory helpers', () => {
  it('groups rides by month in original newest-first order', () => {
    const decRide1 = makeRide({
      id: 'r-1',
      created_at: '2026-12-28T10:15:00.000Z',
    });
    const decRide2 = makeRide({
      id: 'r-2',
      status: 'cancelled',
      final_fare_kobo: 0,
      created_at: '2026-12-05T10:15:00.000Z',
    });
    const novRide = makeRide({
      id: 'r-3',
      created_at: '2026-11-18T10:15:00.000Z',
    });

    const sections = groupRidesByMonth([decRide1, decRide2, novRide]);

    expect(sections).toHaveLength(2);
    expect(sections[0].title).toBe('December 2026');
    expect(sections[0].data.map((r) => r.id)).toEqual(['r-1', 'r-2']);
    expect(sections[1].title).toBe('November 2026');
    expect(sections[1].data.map((r) => r.id)).toEqual(['r-3']);
  });

  it('handles empty ride lists and invalid timestamps safely', () => {
    expect(groupRidesByMonth([])).toEqual([]);
    expect(formatMonthHeading('not-a-date')).toBe('Earlier');
    expect(formatRideDateTime('not-a-date')).toBe('');
  });

  it('formats ride type and payment method labels', () => {
    expect(getRideTypeLabel('gogo_basic')).toBe('GoGo Basic');
    expect(getRideTypeLabel('gogo_luxury')).toBe('GoGo Luxury');
    expect(getRideTypeLabel('gogo_share')).toBe('GoGo Share');

    expect(getPaymentMethodLabel('cash')).toBe('Cash');
    expect(getPaymentMethodLabel('bank_transfer')).toBe('Bank Transfer');
    expect(getPaymentMethodLabel('ussd')).toBe('USSD');
    expect(getPaymentMethodLabel('card')).toBe('Credit/Debit Card');
  });
});
