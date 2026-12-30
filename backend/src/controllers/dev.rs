use axum::{
    Json,
    extract::{Path, State},
    http::StatusCode,
    response::IntoResponse,
    routing::post,
};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{ConnectionTrait, DbBackend, Statement, TransactionTrait};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::{auth::AuthenticatedUser, error::ApiError},
    controllers::shares::load_share_dto,
    domain::{
        simulator::{advance_ride_stage, reset_drivers_online},
        state_machine::{RideStatus, RideType},
    },
};

const SEEDED_ALEXANDRA_ID: &str = "10000000-0000-4000-8000-000000000001";

pub async fn advance_ride(
    State(ctx): State<AppContext>,
    Path(raw_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = Uuid::parse_str(raw_id.trim())
        .map_err(|_| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;
    let ride = advance_ride_stage(&ctx.db, ride_id).await?;
    Ok((StatusCode::OK, Json(ride)))
}

pub async fn simulate_corider(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = Uuid::parse_str(raw_id.trim())
        .map_err(|_| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;
    let alexandra_id = Uuid::parse_str(SEEDED_ALEXANDRA_ID)
        .map_err(|_| ApiError::internal("SEED_ERROR", "Invalid seeded co-rider ID"))?;

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin simulate_corider transaction");
        ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
    })?;

    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT ride_type, status, pickup_address, destination_address
             FROM rides
             WHERE id = $1 AND rider_id = $2
             FOR UPDATE",
            [ride_id.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock ride for simulate_corider");
            ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode ride row for simulate_corider");
        ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
    };
    let ride_type = RideType::parse_db(&row.try_get_by_index::<String>(0).map_err(map_err)?)?;
    let status = RideStatus::parse_db(&row.try_get_by_index::<String>(1).map_err(map_err)?)?;
    let pickup_address: String = row.try_get_by_index(2).map_err(map_err)?;
    let destination_address: String = row.try_get_by_index(3).map_err(map_err)?;

    if ride_type != RideType::GogoShare {
        return Err(ApiError::conflict(
            "INVALID_RIDE_TYPE",
            "Only GoGo Share rides can simulate a co-rider.",
        ));
    }
    if !matches!(
        status,
        RideStatus::Searching
            | RideStatus::DriverOnTheWay
            | RideStatus::Arrived
            | RideStatus::OnTrip
    ) {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Cannot simulate a co-rider on a {status} ride."),
        ));
    }

    let accepted_exists = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id FROM ride_shares WHERE ride_id = $1 AND status = 'accepted' LIMIT 1",
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to check accepted share");
            ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
        })?;
    if accepted_exists.is_some() {
        return Err(ApiError::conflict(
            "SHARE_ALREADY_ACCEPTED",
            "This ride already has an accepted co-rider.",
        ));
    }

    if let Some(existing) = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id FROM ride_shares
             WHERE ride_id = $1 AND corider_user_id = $2 AND status = 'pending'
             LIMIT 1",
            [ride_id.into(), alexandra_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to check pending Alexandra share");
            ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
        })?
    {
        let existing_id: Uuid = existing.try_get_by_index(0).map_err(map_err)?;
        let dto = load_share_dto(&txn, existing_id, auth.user_id).await?;
        txn.commit().await.map_err(|err| {
            tracing::error!(error = %err, "failed to commit simulate_corider read");
            ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
        })?;
        return Ok((StatusCode::OK, Json(dto)));
    }

    let share_id = Uuid::new_v4();
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO ride_shares (
            id, ride_id, owner_user_id, corider_user_id,
            initiated_by, corider_pickup_address, corider_destination_address, status
        ) VALUES ($1, $2, $3, $4, 'corider_request', $5, $6, 'pending')",
        [
            share_id.into(),
            ride_id.into(),
            auth.user_id.into(),
            alexandra_id.into(),
            pickup_address.into(),
            destination_address.into(),
        ],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to insert simulated co-rider share");
        ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
    })?;

    let dto = load_share_dto(&txn, share_id, auth.user_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to commit simulate_corider transaction");
        ApiError::internal("DB_ERROR", "Failed to simulate co-rider")
    })?;

    Ok((StatusCode::CREATED, Json(dto)))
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
        .add("/dev/rides/{id}/simulate-corider", post(simulate_corider))
        .add("/dev/drivers/reset", post(reset_drivers))
}
