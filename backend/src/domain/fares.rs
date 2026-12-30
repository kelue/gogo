use serde::{Deserialize, Serialize};

use crate::domain::{locations::Coords, state_machine::RideType};

const EARTH_RADIUS_KM: f64 = 6_371.0;
const MIN_BILLED_DISTANCE_KM: f64 = 1.0;

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
pub struct FareBreakdown {
    pub distance_km: f64,
    pub base_fare_kobo: i64,
    pub discount_kobo: i64,
    pub final_fare_kobo: i64,
    pub eta_minutes: i32,
    pub seats: i32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct TierFareEstimate {
    pub ride_type: RideType,
    pub label: &'static str,
    pub distance_km: f64,
    pub base_fare_kobo: i64,
    pub discount_kobo: i64,
    pub final_fare_kobo: i64,
    pub eta_minutes: i32,
    pub seats: i32,
}

pub fn haversine_km(pickup: Coords, dest: Coords) -> f64 {
    let lat1 = pickup.lat.to_radians();
    let lat2 = dest.lat.to_radians();
    let dlat = (dest.lat - pickup.lat).to_radians();
    let dlng = (dest.lng - pickup.lng).to_radians();

    let sin_half_lat = (dlat / 2.0).sin();
    let sin_half_lng = (dlng / 2.0).sin();
    let a = sin_half_lat * sin_half_lat + lat1.cos() * lat2.cos() * sin_half_lng * sin_half_lng;
    let c = 2.0 * a.clamp(0.0, 1.0).sqrt().atan2((1.0 - a).clamp(0.0, 1.0).sqrt());
    EARTH_RADIUS_KM * c
}

fn round_to_naira_kobo(kobo: i64) -> i64 {
    ((kobo + 50) / 100) * 100
}

pub fn calculate_fare(ride_type: RideType, pickup: Coords, dest: Coords) -> FareBreakdown {
    let raw_km = haversine_km(pickup, dest).max(MIN_BILLED_DISTANCE_KM);
    let distance_km = (raw_km * 100.0).round() / 100.0;

    // Calibrated so Yaba -> Lekki (~23.8 km) lands within NGN 5,000-15,000 across all tiers.
    let (base_kobo, per_km_kobo, eta_base_min, seats) = match ride_type {
        RideType::GogoBasic => (250_000_i64, 26_000_i64, 5_i32, 4_i32),
        RideType::GogoLuxury => (400_000_i64, 38_000_i64, 4_i32, 4_i32),
        RideType::GogoShare => (200_000_i64, 20_000_i64, 7_i32, 1_i32),
    };

    let variable_kobo = (distance_km * per_km_kobo as f64).round() as i64;
    let base_fare_kobo = round_to_naira_kobo(base_kobo + variable_kobo);
    let eta_minutes = (eta_base_min + (distance_km * 0.25).round() as i32).max(3);

    FareBreakdown {
        distance_km,
        base_fare_kobo,
        discount_kobo: 0,
        final_fare_kobo: base_fare_kobo,
        eta_minutes,
        seats,
    }
}

pub fn apply_corider_discount(base_fare_kobo: i64) -> (i64, i64) {
    let safe_base = base_fare_kobo.max(0);
    let discount_kobo = ((i128::from(safe_base) * 25) / 100) as i64;
    let final_fare_kobo = safe_base - discount_kobo;
    (discount_kobo, final_fare_kobo)
}

pub fn estimate_all_tiers(pickup: Coords, dest: Coords) -> (f64, Vec<TierFareEstimate>) {
    let mut distance_km = 0.0;
    let estimates = RideType::ALL
        .into_iter()
        .map(|ride_type| {
            let breakdown = calculate_fare(ride_type, pickup, dest);
            distance_km = breakdown.distance_km;
            TierFareEstimate {
                ride_type,
                label: ride_type.label(),
                distance_km: breakdown.distance_km,
                base_fare_kobo: breakdown.base_fare_kobo,
                discount_kobo: breakdown.discount_kobo,
                final_fare_kobo: breakdown.final_fare_kobo,
                eta_minutes: breakdown.eta_minutes,
                seats: breakdown.seats,
            }
        })
        .collect();
    (distance_km, estimates)
}
