use axum::{
    Json,
    body::Bytes,
    extract::{Path, Query, State},
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{
    ConnectionTrait, DbBackend, Statement, TransactionTrait,
};
use serde::Deserialize;
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::{
        auth::AuthenticatedUser,
        error::ApiError,
        idempotency::{IdempotencyService, extract_idempotency_key},
    },
    domain::{
        dispatch::{RIDE_SELECT_SQL, load_ride_dto, ride_dto_from_row},
        fares::calculate_fare,
        locations::{Coords, validate_lagos_coords},
        state_machine::{RideStatus, RideType, can_transition},
    },
};

#[derive(Debug, Deserialize)]
pub struct CreateRidePayload {
    pub ride_type: RideType,
    pub pickup_address: String,
    pub pickup_lat: f64,
    pub pickup_lng: f64,
    pub destination_address: String,
    pub destination_lat: f64,
    pub destination_lng: f64,
    pub scheduled_for: Option<DateTime<Utc>>,
}

#[derive(Debug, Default, Deserialize)]
pub struct ListRidesQuery {
    pub scope: Option<String>,
}

fn parse_ride_id(raw: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(raw.trim())
        .map_err(|_| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))
}

pub async fn create_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    headers: HeaderMap,
    raw_body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let idempotency_key = extract_idempotency_key(&headers)?;
    let payload: CreateRidePayload = serde_json::from_slice(&raw_body)
        .map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.to_string()))?;

    let pickup_address = payload.pickup_address.trim().to_string();
    let destination_address = payload.destination_address.trim().to_string();
    if pickup_address.is_empty() || destination_address.is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_ADDRESS",
            "Pickup and destination addresses are required.",
        ));
    }

    validate_lagos_coords(payload.pickup_lat, payload.pickup_lng)?;
    validate_lagos_coords(payload.destination_lat, payload.destination_lng)?;

    if let Some(scheduled_for) = payload.scheduled_for
        && scheduled_for <= Utc::now()
    {
        return Err(ApiError::bad_request(
            "INVALID_SCHEDULE_TIME",
            "Scheduled pickup time must be in the future.",
        ));
    }

    let pickup = Coords {
        lat: payload.pickup_lat,
        lng: payload.pickup_lng,
    };
    let dest = Coords {
        lat: payload.destination_lat,
        lng: payload.destination_lng,
    };
    let ride_type = payload.ride_type;
    let scheduled_for = payload.scheduled_for;
    let rider_id = auth.user_id;

    let (status, body) = IdempotencyService::execute(
        &ctx.db,
        &idempotency_key,
        rider_id,
        "POST /api/v1/rides",
        &raw_body,
        |txn| {
            let pickup_address = pickup_address.clone();
            let destination_address = destination_address.clone();
            Box::pin(async move {
                let initial_status = if scheduled_for.is_some() {
                    RideStatus::Scheduled
                } else {
                    RideStatus::Searching
                };

                if initial_status == RideStatus::Searching {
                    let rider_lock_key = format!("rider_active:{rider_id}");
                    txn.execute_raw(Statement::from_sql_and_values(
                        DbBackend::Postgres,
                        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
                        [rider_lock_key.into()],
                    ))
                    .await
                    .map_err(|err| {
                        tracing::error!(error = %err, %rider_id, "failed to acquire rider active lock");
                        ApiError::internal("DB_ERROR", "Failed to create ride")
                    })?;

                    let existing = txn
                        .query_one_raw(Statement::from_sql_and_values(
                            DbBackend::Postgres,
                            "SELECT id
                             FROM rides
                             WHERE rider_id = $1
                               AND status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
                             LIMIT 1",
                            [rider_id.into()],
                        ))
                        .await
                        .map_err(|err| {
                            tracing::error!(error = %err, %rider_id, "failed to check active rides");
                            ApiError::internal("DB_ERROR", "Failed to create ride")
                        })?;

                    if let Some(row) = existing {
                        let active_ride_id: Uuid = row.try_get_by_index(0).map_err(|err| {
                            tracing::error!(error = %err, "failed to decode active_ride_id");
                            ApiError::internal("DB_ERROR", "Failed to create ride")
                        })?;
                        return Err(ApiError::conflict_with_data(
                            "ACTIVE_RIDE_EXISTS",
                            "You already have an active ride.",
                            json!({ "active_ride_id": active_ride_id }),
                        ));
                    }
                }

                let fare = calculate_fare(ride_type, pickup, dest);
                let ride_id = Uuid::new_v4();

                txn.execute_raw(Statement::from_sql_and_values(
                    DbBackend::Postgres,
                    "INSERT INTO rides (
                        id,
                        rider_id,
                        driver_id,
                        ride_type,
                        status,
                        pickup_address,
                        pickup_lat,
                        pickup_lng,
                        destination_address,
                        destination_lat,
                        destination_lng,
                        scheduled_for,
                        distance_km,
                        base_fare_kobo,
                        discount_kobo,
                        final_fare_kobo,
                        payment_status,
                        stage_updated_at
                    ) VALUES (
                        $1, $2, NULL, $3, $4,
                        $5, $6, $7,
                        $8, $9, $10,
                        $11,
                        ROUND($12::numeric, 2),
                        $13, $14, $15,
                        'unpaid',
                        NOW()
                    )",
                    [
                        ride_id.into(),
                        rider_id.into(),
                        ride_type.as_str().into(),
                        initial_status.as_str().into(),
                        pickup_address.into(),
                        pickup.lat.into(),
                        pickup.lng.into(),
                        destination_address.into(),
                        dest.lat.into(),
                        dest.lng.into(),
                        scheduled_for.into(),
                        fare.distance_km.into(),
                        fare.base_fare_kobo.into(),
                        fare.discount_kobo.into(),
                        fare.final_fare_kobo.into(),
                    ],
                ))
                .await
                .map_err(|err| {
                    tracing::error!(error = %err, %rider_id, "failed to insert ride");
                    ApiError::internal("DB_ERROR", "Failed to create ride")
                })?;

                let dto = load_ride_dto(txn, ride_id).await?;
                let value = serde_json::to_value(dto).map_err(|err| {
                    tracing::error!(error = %err, "failed to serialize created ride");
                    ApiError::internal("SERIALIZATION_ERROR", "Failed to serialize ride response")
                })?;

                Ok((StatusCode::CREATED, value))
            })
        },
    )
    .await?;

    Ok((status, Json(body)))
}

pub async fn list_rides(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Query(query): Query<ListRidesQuery>,
) -> Result<impl IntoResponse, ApiError> {
    let scope = query
        .scope
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty());

    let (filter_sql, order_sql) = match scope {
        None => ("", "ORDER BY r.created_at DESC"),
        Some("active") => (
            "AND r.status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')",
            "ORDER BY r.created_at DESC",
        ),
        Some("scheduled") => (
            "AND r.status = 'scheduled'",
            "ORDER BY r.scheduled_for ASC NULLS LAST, r.created_at DESC",
        ),
        Some("history") => (
            "AND r.status IN ('finished', 'cancelled')",
            "ORDER BY r.created_at DESC",
        ),
        Some(_) => {
            return Err(ApiError::bad_request(
                "INVALID_SCOPE",
                "Scope must be 'active', 'scheduled', or 'history'.",
            ));
        }
    };

    let sql = format!(
        "{RIDE_SELECT_SQL}
         WHERE (
             r.rider_id = $1
             OR EXISTS (
                 SELECT 1 FROM ride_shares rs
                 WHERE rs.ride_id = r.id
                   AND rs.corider_user_id = $1
                   AND rs.status = 'accepted'
             )
         )
         {filter_sql}
         {order_sql}"
    );

    let rows = ctx
        .db
        .query_all_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, user_id = %auth.user_id, "failed to list rides");
            ApiError::internal("DB_ERROR", "Failed to load rides")
        })?;

    let mut rides = Vec::with_capacity(rows.len());
    for row in &rows {
        rides.push(ride_dto_from_row(row)?);
    }

    Ok((StatusCode::OK, Json(json!({ "rides": rides }))))
}

pub async fn get_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let sql = format!(
        "{RIDE_SELECT_SQL}
         WHERE r.id = $1
           AND (
               r.rider_id = $2
               OR EXISTS (
                   SELECT 1 FROM ride_shares rs
                   WHERE rs.ride_id = r.id
                     AND rs.corider_user_id = $2
                     AND rs.status = 'accepted'
               )
           )"
    );
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [ride_id.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to fetch ride");
            ApiError::internal("DB_ERROR", "Failed to load ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    Ok((StatusCode::OK, Json(ride_dto_from_row(&row)?)))
}

pub async fn cancel_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin cancel_ride transaction");
        ApiError::internal("DB_ERROR", "Failed to start database transaction")
    })?;

    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT status FROM rides WHERE id = $1 AND rider_id = $2 FOR UPDATE",
            [ride_id.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock ride for cancellation");
            ApiError::internal("DB_ERROR", "Failed to cancel ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let status_raw: String = row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode ride status");
        ApiError::internal("DB_ERROR", "Failed to cancel ride")
    })?;
    let current = RideStatus::parse_db(&status_raw)?;

    if !can_transition(current, RideStatus::Cancelled) {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("A {current} ride cannot be cancelled."),
        ));
    }

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides
         SET status = 'cancelled',
             stage_updated_at = NOW(),
             updated_at = NOW()
         WHERE id = $1",
        [ride_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to update ride status to cancelled");
        ApiError::internal("DB_ERROR", "Failed to cancel ride")
    })?;

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE ride_shares
         SET status = 'cancelled',
             updated_at = NOW()
         WHERE ride_id = $1 AND status IN ('pending', 'accepted')",
        [ride_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to cascade ride share cancellations");
        ApiError::internal("DB_ERROR", "Failed to cancel ride")
    })?;

    let dto = load_ride_dto(&txn, ride_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to commit cancel_ride transaction");
        ApiError::internal("DB_ERROR", "Failed to cancel ride")
    })?;

    Ok((StatusCode::OK, Json(dto)))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/rides", post(create_ride).get(list_rides))
        .add("/rides/{id}", get(get_ride))
        .add("/rides/{id}/cancel", post(cancel_ride))
}
