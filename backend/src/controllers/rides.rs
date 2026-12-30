use axum::{
    Json,
    body::Bytes,
    extract::{
        Path, Query, State,
        rejection::{JsonRejection, QueryRejection},
    },
    http::{HeaderMap, StatusCode},
    response::IntoResponse,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{
    ConnectionTrait, DbBackend, SqlErr, Statement, TransactionTrait,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::{
        auth::AuthenticatedUser,
        error::ApiError,
        idempotency::{IdempotencyService, extract_idempotency_key},
    },
    domain::{
        dispatch::{
            RIDE_SELECT_SQL, ensure_no_other_active_ride, load_ride_dto, lock_rider_active_slot,
            ride_dto_from_row,
        },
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

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum PaymentMethod {
    Cash,
    BankTransfer,
    Ussd,
    Card,
}

impl PaymentMethod {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::Cash => "cash",
            Self::BankTransfer => "bank_transfer",
            Self::Ussd => "ussd",
            Self::Card => "card",
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct RateRidePayload {
    pub rating: i64,
    pub comment: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct PayRidePayload {
    pub method: PaymentMethod,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct PaymentDto {
    pub id: Uuid,
    pub ride_id: Uuid,
    pub payer_user_id: Uuid,
    pub amount_kobo: i64,
    pub method: String,
    pub status: String,
    pub reference: String,
    pub created_at: DateTime<Utc>,
}

fn generate_payment_reference(payment_id: Uuid) -> String {
    let hex = payment_id.simple().to_string();
    format!("GOGO-{}", hex[..12].to_ascii_uppercase())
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

    if let Some(scheduled_for) = payload.scheduled_for {
        // Also re-checked inside the idempotency closure against current DB time.
        if scheduled_for < Utc::now() + chrono::Duration::minutes(5) {
            return Err(ApiError::unprocessable_entity(
                "INVALID_SCHEDULE_TIME",
                "Scheduled pickup time must be at least 5 minutes in the future.",
            ));
        }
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
                let initial_status = if let Some(ts) = scheduled_for {
                    if ts < Utc::now() + chrono::Duration::minutes(5) {
                        return Err(ApiError::unprocessable_entity(
                            "INVALID_SCHEDULE_TIME",
                            "Scheduled pickup time must be at least 5 minutes in the future.",
                        ));
                    }
                    RideStatus::Scheduled
                } else {
                    RideStatus::Searching
                };

                if initial_status == RideStatus::Searching {
                    lock_rider_active_slot(txn, rider_id).await?;
                    ensure_no_other_active_ride(txn, rider_id, None).await?;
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
                    if matches!(
                        err.sql_err(),
                        Some(SqlErr::UniqueConstraintViolation(ref msg))
                            if msg.contains("uq_rides_rider_active")
                    ) {
                        return ApiError::conflict(
                            "ACTIVE_RIDE_EXISTS",
                            "You already have an active ride.",
                        );
                    }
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
    query: Result<Query<ListRidesQuery>, QueryRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Query(query) =
        query.map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;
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

pub async fn rate_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
    payload: Result<Json<RateRidePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let Json(payload) =
        payload.map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;

    if !(1..=5).contains(&payload.rating) {
        return Err(ApiError::unprocessable_entity(
            "INVALID_RATING",
            "Rating must be between 1 and 5.",
        ));
    }
    let rating = payload.rating as i16;
    let comment = payload
        .comment
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin rate_ride transaction");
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
            tracing::error!(error = %err, %ride_id, "failed to lock ride for rating");
            ApiError::internal("DB_ERROR", "Failed to rate ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let status_raw: String = row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode ride status");
        ApiError::internal("DB_ERROR", "Failed to rate ride")
    })?;
    let current = RideStatus::parse_db(&status_raw)?;

    if current != RideStatus::Finished {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Only finished rides can be rated (current status: {current})."),
        ));
    }

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides
         SET rating = $1,
             rating_comment = $2,
             updated_at = NOW()
         WHERE id = $3",
        [rating.into(), comment.into(), ride_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to save ride rating");
        ApiError::internal("DB_ERROR", "Failed to rate ride")
    })?;

    let dto = load_ride_dto(&txn, ride_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to commit rate_ride transaction");
        ApiError::internal("DB_ERROR", "Failed to rate ride")
    })?;

    Ok((StatusCode::OK, Json(dto)))
}

pub async fn pay_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
    headers: HeaderMap,
    raw_body: Bytes,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let idempotency_key = extract_idempotency_key(&headers)?;
    let payload: PayRidePayload = serde_json::from_slice(&raw_body)
        .map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.to_string()))?;

    let payer_user_id = auth.user_id;
    let method = payload.method;
    let endpoint = format!("POST /api/v1/rides/{ride_id}/pay");

    let (status, body) = IdempotencyService::execute(
        &ctx.db,
        &idempotency_key,
        payer_user_id,
        &endpoint,
        &raw_body,
        |txn| {
            Box::pin(async move {
                let row = txn
                    .query_one_raw(Statement::from_sql_and_values(
                        DbBackend::Postgres,
                        "SELECT status, payment_status, final_fare_kobo
                         FROM rides
                         WHERE id = $1 AND rider_id = $2
                         FOR UPDATE",
                        [ride_id.into(), payer_user_id.into()],
                    ))
                    .await
                    .map_err(|err| {
                        tracing::error!(error = %err, %ride_id, "failed to lock ride for payment");
                        ApiError::internal("DB_ERROR", "Failed to process payment")
                    })?
                    .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

                let map_err = |err: sea_orm::DbErr| {
                    tracing::error!(error = %err, "failed to decode locked ride row for payment");
                    ApiError::internal("DB_ERROR", "Failed to process payment")
                };
                let status_raw: String = row.try_get_by_index(0).map_err(map_err)?;
                let payment_status: String = row.try_get_by_index(1).map_err(map_err)?;
                let final_fare_kobo: i64 = row.try_get_by_index(2).map_err(map_err)?;
                let current = RideStatus::parse_db(&status_raw)?;

                if current != RideStatus::Finished {
                    return Err(ApiError::conflict(
                        "INVALID_STATE_TRANSITION",
                        format!("A {current} ride cannot be paid."),
                    ));
                }

                if payment_status == "paid" {
                    return Err(ApiError::conflict(
                        "ALREADY_PAID",
                        "This ride has already been paid.",
                    ));
                }

                let payment_id = Uuid::new_v4();
                let reference = generate_payment_reference(payment_id);

                let payment_row = txn
                    .query_one_raw(Statement::from_sql_and_values(
                        DbBackend::Postgres,
                        "INSERT INTO payments (
                            id,
                            ride_id,
                            payer_user_id,
                            amount_kobo,
                            method,
                            status,
                            reference
                        ) VALUES ($1, $2, $3, $4, $5, 'succeeded', $6)
                        RETURNING id, ride_id, payer_user_id, amount_kobo, method, status, reference, created_at",
                        [
                            payment_id.into(),
                            ride_id.into(),
                            payer_user_id.into(),
                            final_fare_kobo.into(),
                            method.as_str().into(),
                            reference.into(),
                        ],
                    ))
                    .await
                    .map_err(|err| {
                        tracing::error!(error = %err, %ride_id, %payer_user_id, "failed to insert payment");
                        ApiError::internal("DB_ERROR", "Failed to record payment")
                    })?
                    .ok_or_else(|| {
                        ApiError::internal("DB_ERROR", "Failed to load recorded payment")
                    })?;

                let payment_map_err = |err: sea_orm::DbErr| {
                    tracing::error!(error = %err, "failed to decode payment row");
                    ApiError::internal("DB_ERROR", "Failed to record payment")
                };
                let payment = PaymentDto {
                    id: payment_row.try_get_by_index(0).map_err(payment_map_err)?,
                    ride_id: payment_row.try_get_by_index(1).map_err(payment_map_err)?,
                    payer_user_id: payment_row.try_get_by_index(2).map_err(payment_map_err)?,
                    amount_kobo: payment_row.try_get_by_index(3).map_err(payment_map_err)?,
                    method: payment_row.try_get_by_index(4).map_err(payment_map_err)?,
                    status: payment_row.try_get_by_index(5).map_err(payment_map_err)?,
                    reference: payment_row.try_get_by_index(6).map_err(payment_map_err)?,
                    created_at: payment_row.try_get_by_index(7).map_err(payment_map_err)?,
                };

                txn.execute_raw(Statement::from_sql_and_values(
                    DbBackend::Postgres,
                    "UPDATE rides
                     SET payment_status = 'paid',
                         updated_at = NOW()
                     WHERE id = $1",
                    [ride_id.into()],
                ))
                .await
                .map_err(|err| {
                    tracing::error!(error = %err, %ride_id, "failed to mark ride as paid");
                    ApiError::internal("DB_ERROR", "Failed to update ride payment status")
                })?;

                let ride = load_ride_dto(txn, ride_id).await?;
                Ok((
                    StatusCode::OK,
                    json!({
                        "payment": payment,
                        "ride": ride
                    }),
                ))
            })
        },
    )
    .await?;

    Ok((status, Json(body)))
}

#[derive(Debug, Deserialize)]
pub struct UpdateScheduledRidePayload {
    pub pickup_address: Option<String>,
    pub pickup_lat: Option<f64>,
    pub pickup_lng: Option<f64>,
    pub destination_address: Option<String>,
    pub destination_lat: Option<f64>,
    pub destination_lng: Option<f64>,
    pub ride_type: Option<RideType>,
    pub scheduled_for: Option<DateTime<Utc>>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum ReportCategory {
    UnsafeDriverBehaviour,
    IncorrectFare,
    VehicleProblems,
    Other,
}

impl ReportCategory {
    pub fn as_str(self) -> &'static str {
        match self {
            Self::UnsafeDriverBehaviour => "unsafe_driver_behaviour",
            Self::IncorrectFare => "incorrect_fare",
            Self::VehicleProblems => "vehicle_problems",
            Self::Other => "other",
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct ReportRidePayload {
    pub category: ReportCategory,
    pub details: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RideReportDto {
    pub id: Uuid,
    pub ride_id: Uuid,
    pub reporter_user_id: Uuid,
    pub category: String,
    pub details: Option<String>,
    pub created_at: DateTime<Utc>,
}

pub async fn update_scheduled_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
    payload: Result<Json<UpdateScheduledRidePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let Json(payload) = payload
        .map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;

    let pickup_any = payload.pickup_address.is_some()
        || payload.pickup_lat.is_some()
        || payload.pickup_lng.is_some();
    let pickup_override = if pickup_any {
        let (Some(addr), Some(lat), Some(lng)) = (
            payload.pickup_address,
            payload.pickup_lat,
            payload.pickup_lng,
        ) else {
            return Err(ApiError::unprocessable_entity(
                "INVALID_ADDRESS",
                "Updating pickup requires pickup_address, pickup_lat, and pickup_lng.",
            ));
        };
        let addr = addr.trim().to_string();
        if addr.is_empty() {
            return Err(ApiError::unprocessable_entity(
                "INVALID_ADDRESS",
                "Pickup address cannot be empty.",
            ));
        }
        validate_lagos_coords(lat, lng)?;
        Some((addr, lat, lng))
    } else {
        None
    };

    let dest_any = payload.destination_address.is_some()
        || payload.destination_lat.is_some()
        || payload.destination_lng.is_some();
    let dest_override = if dest_any {
        let (Some(addr), Some(lat), Some(lng)) = (
            payload.destination_address,
            payload.destination_lat,
            payload.destination_lng,
        ) else {
            return Err(ApiError::unprocessable_entity(
                "INVALID_ADDRESS",
                "Updating destination requires destination_address, destination_lat, and destination_lng.",
            ));
        };
        let addr = addr.trim().to_string();
        if addr.is_empty() {
            return Err(ApiError::unprocessable_entity(
                "INVALID_ADDRESS",
                "Destination address cannot be empty.",
            ));
        }
        validate_lagos_coords(lat, lng)?;
        Some((addr, lat, lng))
    } else {
        None
    };

    if let Some(ts) = payload.scheduled_for
        && ts < Utc::now() + chrono::Duration::minutes(5)
    {
        return Err(ApiError::unprocessable_entity(
            "INVALID_SCHEDULE_TIME",
            "Scheduled pickup time must be at least 5 minutes in the future.",
        ));
    }

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin update_scheduled_ride transaction");
        ApiError::internal("DB_ERROR", "Failed to start database transaction")
    })?;

    // Uniform lock ordering with advance_ride_stage & promote_due_scheduled_rides.
    lock_rider_active_slot(&txn, auth.user_id).await?;

    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT ride_type, status, pickup_address, pickup_lat, pickup_lng,
                    destination_address, destination_lat, destination_lng, scheduled_for
             FROM rides
             WHERE id = $1 AND rider_id = $2
             FOR UPDATE",
            [ride_id.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock scheduled ride for edit");
            ApiError::internal("DB_ERROR", "Failed to update scheduled ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode locked scheduled ride row");
        ApiError::internal("DB_ERROR", "Failed to update scheduled ride")
    };
    let current_ride_type = RideType::parse_db(&row.try_get_by_index::<String>(0).map_err(map_err)?)?;
    let current_status = RideStatus::parse_db(&row.try_get_by_index::<String>(1).map_err(map_err)?)?;
    if current_status != RideStatus::Scheduled {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Only scheduled rides can be edited (current status: {current_status})."),
        ));
    }

    let (pickup_address, pickup_lat, pickup_lng) = match pickup_override {
        Some(v) => v,
        None => (
            row.try_get_by_index(2).map_err(map_err)?,
            row.try_get_by_index(3).map_err(map_err)?,
            row.try_get_by_index(4).map_err(map_err)?,
        ),
    };
    let (destination_address, destination_lat, destination_lng) = match dest_override {
        Some(v) => v,
        None => (
            row.try_get_by_index(5).map_err(map_err)?,
            row.try_get_by_index(6).map_err(map_err)?,
            row.try_get_by_index(7).map_err(map_err)?,
        ),
    };
    let existing_scheduled_for: Option<DateTime<Utc>> = row.try_get_by_index(8).map_err(map_err)?;
    let scheduled_for = payload.scheduled_for.or(existing_scheduled_for);
    let ride_type = payload.ride_type.unwrap_or(current_ride_type);

    let fare = calculate_fare(
        ride_type,
        Coords {
            lat: pickup_lat,
            lng: pickup_lng,
        },
        Coords {
            lat: destination_lat,
            lng: destination_lng,
        },
    );

    let res = txn
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "UPDATE rides
             SET ride_type = $1,
                 pickup_address = $2,
                 pickup_lat = $3,
                 pickup_lng = $4,
                 destination_address = $5,
                 destination_lat = $6,
                 destination_lng = $7,
                 scheduled_for = $8,
                 distance_km = ROUND($9::numeric, 2),
                 base_fare_kobo = $10,
                 discount_kobo = $11,
                 final_fare_kobo = $12,
                 updated_at = NOW()
             WHERE id = $13 AND status = 'scheduled'",
            [
                ride_type.as_str().into(),
                pickup_address.into(),
                pickup_lat.into(),
                pickup_lng.into(),
                destination_address.into(),
                destination_lat.into(),
                destination_lng.into(),
                scheduled_for.into(),
                fare.distance_km.into(),
                fare.base_fare_kobo.into(),
                fare.discount_kobo.into(),
                fare.final_fare_kobo.into(),
                ride_id.into(),
            ],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to update scheduled ride");
            ApiError::internal("DB_ERROR", "Failed to update scheduled ride")
        })?;

    if res.rows_affected() != 1 {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            "Ride is no longer scheduled and cannot be edited.",
        ));
    }

    let dto = load_ride_dto(&txn, ride_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to commit update_scheduled_ride transaction");
        ApiError::internal("DB_ERROR", "Failed to update scheduled ride")
    })?;

    Ok((StatusCode::OK, Json(dto)))
}

pub async fn report_ride(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_id): Path<String>,
    payload: Result<Json<ReportRidePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_ride_id(&raw_id)?;
    let Json(payload) = payload
        .map_err(|err| ApiError::unprocessable_entity("INVALID_REPORT_CATEGORY", err.body_text()))?;

    let details = payload
        .details
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(str::to_string);

    let access = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT r.id
             FROM rides r
             WHERE r.id = $1
               AND (
                   r.rider_id = $2
                   OR EXISTS (
                       SELECT 1 FROM ride_shares rs
                       WHERE rs.ride_id = r.id
                         AND rs.corider_user_id = $2
                         AND rs.status = 'accepted'
                   )
               )",
            [ride_id.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to authorize ride report");
            ApiError::internal("DB_ERROR", "Failed to submit ride report")
        })?;

    if access.is_none() {
        return Err(ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"));
    }

    let report_id = Uuid::new_v4();
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "INSERT INTO ride_reports (id, ride_id, reporter_user_id, category, details)
             VALUES ($1, $2, $3, $4, $5)
             RETURNING id, ride_id, reporter_user_id, category, details, created_at",
            [
                report_id.into(),
                ride_id.into(),
                auth.user_id.into(),
                payload.category.as_str().into(),
                details.into(),
            ],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to insert ride report");
            ApiError::internal("DB_ERROR", "Failed to submit ride report")
        })?
        .ok_or_else(|| ApiError::internal("DB_ERROR", "Failed to save ride report"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode ride report row");
        ApiError::internal("DB_ERROR", "Failed to submit ride report")
    };
    let report = RideReportDto {
        id: row.try_get_by_index(0).map_err(map_err)?,
        ride_id: row.try_get_by_index(1).map_err(map_err)?,
        reporter_user_id: row.try_get_by_index(2).map_err(map_err)?,
        category: row.try_get_by_index(3).map_err(map_err)?,
        details: row.try_get_by_index(4).map_err(map_err)?,
        created_at: row.try_get_by_index(5).map_err(map_err)?,
    };

    Ok((StatusCode::CREATED, Json(report)))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/rides", post(create_ride).get(list_rides))
        .add("/rides/{id}", get(get_ride).patch(update_scheduled_ride))
        .add("/rides/{id}/cancel", post(cancel_ride))
        .add("/rides/{id}/rate", post(rate_ride))
        .add("/rides/{id}/pay", post(pay_ride))
        .add("/rides/{id}/report", post(report_ride))
}
