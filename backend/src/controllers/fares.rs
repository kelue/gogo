use axum::{
    Json, extract::rejection::JsonRejection, http::StatusCode, response::IntoResponse,
    routing::post,
};
use loco_rs::controller::Routes;
use serde::Deserialize;
use serde_json::json;

use crate::{
    common::error::ApiError,
    domain::{
        fares::estimate_all_tiers,
        locations::{Coords, validate_lagos_coords},
    },
};

#[derive(Debug, Deserialize)]
pub struct FareEstimatePayload {
    pub pickup_lat: f64,
    pub pickup_lng: f64,
    pub destination_lat: f64,
    pub destination_lng: f64,
}

pub async fn estimate_fares(
    payload: Result<Json<FareEstimatePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Json(payload) = payload
        .map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;

    validate_lagos_coords(payload.pickup_lat, payload.pickup_lng)?;
    validate_lagos_coords(payload.destination_lat, payload.destination_lng)?;

    let pickup = Coords {
        lat: payload.pickup_lat,
        lng: payload.pickup_lng,
    };
    let dest = Coords {
        lat: payload.destination_lat,
        lng: payload.destination_lng,
    };
    let (distance_km, estimates) = estimate_all_tiers(pickup, dest);

    Ok((
        StatusCode::OK,
        Json(json!({
            "currency": "NGN",
            "distance_km": distance_km,
            "estimates": estimates,
        })),
    ))
}

pub fn routes() -> Routes {
    Routes::new().add("/fares/estimate", post(estimate_fares))
}
