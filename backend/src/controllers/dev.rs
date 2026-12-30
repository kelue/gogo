use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::post,
};
use loco_rs::{app::AppContext, controller::Routes};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::error::ApiError,
    domain::simulator::{advance_ride_stage, reset_drivers_online},
};

pub async fn advance_ride(
    State(ctx): State<AppContext>,
    Path(raw_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = Uuid::parse_str(raw_id.trim())
        .map_err(|_| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;
    let ride = advance_ride_stage(&ctx.db, ride_id).await?;
    Ok((StatusCode::OK, Json(ride)))
}

pub async fn reset_drivers(
    State(ctx): State<AppContext>,
) -> Result<impl IntoResponse, ApiError> {
    let online_drivers = reset_drivers_online(&ctx.db).await?;
    Ok((StatusCode::OK, Json(json!({ "online_drivers": online_drivers }))))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/dev/rides/{id}/advance", post(advance_ride))
        .add("/dev/drivers/reset", post(reset_drivers))
}
