use chrono::{DateTime, Utc};
use sea_orm::{ConnectionTrait, DatabaseTransaction, DbBackend, QueryResult, Statement};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::error::ApiError,
    domain::state_machine::{RideStatus, RideType},
};

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct DriverDto {
    pub id: Uuid,
    pub full_name: String,
    pub vehicle_make_model: String,
    pub vehicle_color: String,
    pub plate_number: String,
    pub rating: f64,
    pub current_lat: Option<f64>,
    pub current_lng: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RideDto {
    pub id: Uuid,
    pub rider_id: Uuid,
    pub driver_id: Option<Uuid>,
    pub driver: Option<DriverDto>,
    pub ride_type: RideType,
    pub status: RideStatus,
    pub pickup_address: String,
    pub pickup_lat: f64,
    pub pickup_lng: f64,
    pub destination_address: String,
    pub destination_lat: f64,
    pub destination_lng: f64,
    pub scheduled_for: Option<DateTime<Utc>>,
    pub distance_km: f64,
    pub base_fare_kobo: i64,
    pub discount_kobo: i64,
    pub final_fare_kobo: i64,
    pub payment_status: String,
    pub rating: Option<i16>,
    pub rating_comment: Option<String>,
    pub stage_updated_at: DateTime<Utc>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

pub const RIDE_SELECT_SQL: &str = r#"
SELECT
    r.id,
    r.rider_id,
    r.driver_id,
    r.ride_type,
    r.status,
    r.pickup_address,
    r.pickup_lat,
    r.pickup_lng,
    r.destination_address,
    r.destination_lat,
    r.destination_lng,
    r.scheduled_for,
    r.distance_km::float8,
    r.base_fare_kobo,
    r.discount_kobo,
    r.final_fare_kobo,
    r.payment_status,
    r.rating,
    r.rating_comment,
    r.stage_updated_at,
    r.created_at,
    r.updated_at,
    d.id,
    d.full_name,
    d.vehicle_make_model,
    d.vehicle_color,
    d.plate_number,
    d.rating::float8,
    d.current_lat,
    d.current_lng
FROM rides r
LEFT JOIN drivers d ON d.id = r.driver_id
"#;

pub fn ride_dto_from_row(row: &QueryResult) -> Result<RideDto, ApiError> {
    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode ride row");
        ApiError::internal("DB_ERROR", "Failed to load ride details")
    };
    let ride_type_raw: String = row.try_get_by_index(3).map_err(map_err)?;
    let status_raw: String = row.try_get_by_index(4).map_err(map_err)?;
    let joined_driver_id: Option<Uuid> = row.try_get_by_index(22).map_err(map_err)?;

    let driver = match joined_driver_id {
        Some(id) => Some(DriverDto {
            id,
            full_name: row.try_get_by_index(23).map_err(map_err)?,
            vehicle_make_model: row.try_get_by_index(24).map_err(map_err)?,
            vehicle_color: row.try_get_by_index(25).map_err(map_err)?,
            plate_number: row.try_get_by_index(26).map_err(map_err)?,
            rating: row.try_get_by_index(27).map_err(map_err)?,
            current_lat: row.try_get_by_index(28).map_err(map_err)?,
            current_lng: row.try_get_by_index(29).map_err(map_err)?,
        }),
        None => None,
    };

    Ok(RideDto {
        id: row.try_get_by_index(0).map_err(map_err)?,
        rider_id: row.try_get_by_index(1).map_err(map_err)?,
        driver_id: row.try_get_by_index(2).map_err(map_err)?,
        driver,
        ride_type: RideType::parse_db(&ride_type_raw)?,
        status: RideStatus::parse_db(&status_raw)?,
        pickup_address: row.try_get_by_index(5).map_err(map_err)?,
        pickup_lat: row.try_get_by_index(6).map_err(map_err)?,
        pickup_lng: row.try_get_by_index(7).map_err(map_err)?,
        destination_address: row.try_get_by_index(8).map_err(map_err)?,
        destination_lat: row.try_get_by_index(9).map_err(map_err)?,
        destination_lng: row.try_get_by_index(10).map_err(map_err)?,
        scheduled_for: row.try_get_by_index(11).map_err(map_err)?,
        distance_km: row.try_get_by_index(12).map_err(map_err)?,
        base_fare_kobo: row.try_get_by_index(13).map_err(map_err)?,
        discount_kobo: row.try_get_by_index(14).map_err(map_err)?,
        final_fare_kobo: row.try_get_by_index(15).map_err(map_err)?,
        payment_status: row.try_get_by_index(16).map_err(map_err)?,
        rating: row.try_get_by_index(17).map_err(map_err)?,
        rating_comment: row.try_get_by_index(18).map_err(map_err)?,
        stage_updated_at: row.try_get_by_index(19).map_err(map_err)?,
        created_at: row.try_get_by_index(20).map_err(map_err)?,
        updated_at: row.try_get_by_index(21).map_err(map_err)?,
    })
}

pub async fn load_ride_dto<C: ConnectionTrait>(
    conn: &C,
    ride_id: Uuid,
) -> Result<RideDto, ApiError> {
    let sql = format!("{RIDE_SELECT_SQL} WHERE r.id = $1");
    let row = conn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to query ride");
            ApiError::internal("DB_ERROR", "Failed to load ride details")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;
    ride_dto_from_row(&row)
}

pub async fn lock_rider_active_slot(
    txn: &DatabaseTransaction,
    rider_id: Uuid,
) -> Result<(), ApiError> {
    let lock_key = format!("rider_active:{rider_id}");
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [lock_key.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %rider_id, "failed to acquire rider active lock");
        ApiError::internal("DB_ERROR", "Failed to check active rides")
    })?;
    Ok(())
}

pub async fn ensure_no_other_active_ride(
    txn: &DatabaseTransaction,
    rider_id: Uuid,
    exclude_ride_id: Option<Uuid>,
) -> Result<(), ApiError> {
    let existing = match exclude_ride_id {
        Some(exclude_id) => {
            txn.query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT id
                 FROM rides
                 WHERE rider_id = $1
                   AND id <> $2
                   AND status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
                 LIMIT 1",
                [rider_id.into(), exclude_id.into()],
            ))
            .await
        }
        None => {
            txn.query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT id
                 FROM rides
                 WHERE rider_id = $1
                   AND status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
                 LIMIT 1",
                [rider_id.into()],
            ))
            .await
        }
    }
    .map_err(|err| {
        tracing::error!(error = %err, %rider_id, "failed to check active rides");
        ApiError::internal("DB_ERROR", "Failed to check active rides")
    })?;

    if let Some(row) = existing {
        let active_ride_id: Uuid = row.try_get_by_index(0).map_err(|err| {
            tracing::error!(error = %err, "failed to decode active_ride_id");
            ApiError::internal("DB_ERROR", "Failed to check active rides")
        })?;
        return Err(ApiError::conflict_with_data(
            "ACTIVE_RIDE_EXISTS",
            "You already have an active ride.",
            json!({ "active_ride_id": active_ride_id }),
        ));
    }
    Ok(())
}

pub async fn assign_driver_locked(
    txn: &DatabaseTransaction,
    ride_id: Uuid,
    ride_type: RideType,
) -> Result<Option<Uuid>, ApiError> {
    let select_sql = match ride_type {
        RideType::GogoBasic => {
            "SELECT d.id
             FROM drivers d
             WHERE d.is_online = true
               AND d.supports_basic = true
               AND NOT EXISTS (
                 SELECT 1 FROM rides r
                 WHERE r.driver_id = d.id
                   AND r.status IN ('driver_on_the_way', 'arrived', 'on_trip')
               )
             ORDER BY d.id
             FOR UPDATE OF d SKIP LOCKED
             LIMIT 1"
        }
        RideType::GogoLuxury => {
            "SELECT d.id
             FROM drivers d
             WHERE d.is_online = true
               AND d.supports_luxury = true
               AND NOT EXISTS (
                 SELECT 1 FROM rides r
                 WHERE r.driver_id = d.id
                   AND r.status IN ('driver_on_the_way', 'arrived', 'on_trip')
               )
             ORDER BY d.id
             FOR UPDATE OF d SKIP LOCKED
             LIMIT 1"
        }
        RideType::GogoShare => {
            "SELECT d.id
             FROM drivers d
             WHERE d.is_online = true
               AND d.supports_share = true
               AND NOT EXISTS (
                 SELECT 1 FROM rides r
                 WHERE r.driver_id = d.id
                   AND r.status IN ('driver_on_the_way', 'arrived', 'on_trip')
               )
             ORDER BY d.id
             FOR UPDATE OF d SKIP LOCKED
             LIMIT 1"
        }
    };

    let candidate = txn
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            select_sql.to_string(),
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock available driver");
            ApiError::internal("DB_ERROR", "Failed to assign a driver")
        })?;

    let Some(row) = candidate else {
        return Ok(None);
    };

    let driver_id: Uuid = row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode locked driver_id");
        ApiError::internal("DB_ERROR", "Failed to assign a driver")
    })?;

    let update_res = txn
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "UPDATE rides
             SET driver_id = $1,
                 status = 'driver_on_the_way',
                 stage_updated_at = NOW(),
                 updated_at = NOW()
             WHERE id = $2 AND status = 'searching'",
            [driver_id.into(), ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, %driver_id, "failed to assign driver to ride");
            ApiError::internal("DB_ERROR", "Failed to assign a driver")
        })?;

    if update_res.rows_affected() == 1 {
        Ok(Some(driver_id))
    } else {
        Ok(None)
    }
}
