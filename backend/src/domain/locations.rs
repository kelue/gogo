use serde::{Deserialize, Serialize};

use crate::common::error::ApiError;

pub const LAGOS_MIN_LAT: f64 = 6.2;
pub const LAGOS_MAX_LAT: f64 = 6.9;
pub const LAGOS_MIN_LNG: f64 = 2.9;
pub const LAGOS_MAX_LNG: f64 = 4.1;

#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
pub struct Coords {
    pub lat: f64,
    pub lng: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct LocationDto {
    pub id: &'static str,
    pub name: &'static str,
    pub address: &'static str,
    pub area: &'static str,
    pub lat: f64,
    pub lng: f64,
}

const SEEDED_LOCATIONS: &[LocationDto] = &[
    LocationDto {
        id: "loc-vi-adeola-odeku",
        name: "Victoria Island",
        address: "4 Adeola Odeku St, Victoria Island",
        area: "Victoria Island",
        lat: 6.4281,
        lng: 3.4219,
    },
    LocationDto {
        id: "loc-unilag-yaba",
        name: "University of Lagos, Yaba",
        address: "University of Lagos, Yaba",
        area: "Yaba",
        lat: 6.5158,
        lng: 3.3898,
    },
    LocationDto {
        id: "loc-ifitness-fara-park",
        name: "iFitness, Fara Park, Lekki",
        address: "iFitness, Fara Park, Lekki",
        area: "Lekki",
        lat: 6.4698,
        lng: 3.6001,
    },
    LocationDto {
        id: "loc-novare-mall-lekki",
        name: "Novare Mall, Lekki",
        address: "Novare Mall, Lekki",
        area: "Lekki",
        lat: 6.4474,
        lng: 3.6285,
    },
    LocationDto {
        id: "loc-ikeja-city-mall",
        name: "Ikeja City Mall",
        address: "Ikeja City Mall",
        area: "Ikeja",
        lat: 6.6143,
        lng: 3.3581,
    },
    LocationDto {
        id: "loc-lekki-phase-1",
        name: "Lekki Phase 1",
        address: "Lekki Phase 1",
        area: "Lekki",
        lat: 6.4478,
        lng: 3.4723,
    },
    LocationDto {
        id: "loc-mma-ikeja",
        name: "Murtala Muhammed International Airport",
        address: "Murtala Muhammed International Airport, Ikeja",
        area: "Ikeja",
        lat: 6.5774,
        lng: 3.3212,
    },
    LocationDto {
        id: "loc-national-stadium-surulere",
        name: "National Stadium, Surulere",
        address: "National Stadium, Surulere",
        area: "Surulere",
        lat: 6.4973,
        lng: 3.3652,
    },
];

pub fn validate_lagos_coords(lat: f64, lng: f64) -> Result<(), ApiError> {
    if !lat.is_finite()
        || !lng.is_finite()
        || !(LAGOS_MIN_LAT..=LAGOS_MAX_LAT).contains(&lat)
        || !(LAGOS_MIN_LNG..=LAGOS_MAX_LNG).contains(&lng)
    {
        return Err(ApiError::unprocessable_entity(
            "OUTSIDE_SERVICE_AREA",
            "Selected coordinates are outside the Lagos service area.",
        ));
    }
    Ok(())
}

pub fn search_locations(query: Option<&str>) -> Vec<LocationDto> {
    let trimmed = query.map(str::trim).unwrap_or("");
    if trimmed.is_empty() {
        return SEEDED_LOCATIONS.to_vec();
    }
    let needle = trimmed.to_ascii_lowercase();
    SEEDED_LOCATIONS
        .iter()
        .filter(|loc| {
            loc.name.to_ascii_lowercase().contains(&needle)
                || loc.address.to_ascii_lowercase().contains(&needle)
                || loc.area.to_ascii_lowercase().contains(&needle)
        })
        .cloned()
        .collect()
}
