use std::time::Duration;

use loco_rs::config::Config;
use sea_orm::{
    ConnectionTrait, DatabaseConnection, DbBackend, Statement, TransactionTrait,
};
use serde_json::Value;
use uuid::Uuid;

use crate::{
    common::error::ApiError,
    domain::{
        dispatch::{
            RideDto, assign_driver_locked, ensure_no_other_active_ride, load_ride_dto,
            lock_rider_active_slot,
        },
        state_machine::{RideStatus, RideType, can_transition},
    },
};

pub fn simulator_enabled(config: &Config) -> bool {
    let Some(settings) = config.settings.as_ref() else {
        return false;
    };
    match settings.get("enable_simulator") {
        Some(Value::Bool(b)) => *b,
        Some(Value::String(s)) => matches!(
            s.trim().to_ascii_lowercase().as_str(),
            "true" | "1" | "yes"
        ),
        _ => false,
    }
}

pub fn simulator_auto_advance_secs(config: &Config) -> u64 {
    let Some(settings) = config.settings.as_ref() else {
        return 0;
    };
    match settings.get("simulator_auto_advance_secs") {
        Some(Value::Number(n)) => n.as_u64().unwrap_or(0),
        Some(Value::String(s)) => s.trim().parse::<u64>().unwrap_or(0),
        _ => 0,
    }
}

pub async fn advance_ride_stage(
    db: &DatabaseConnection,
    ride_id: Uuid,
) -> Result<RideDto, ApiError> {
    let txn = db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin advance_ride_stage transaction");
        ApiError::internal("DB_ERROR", "Failed to start database transaction")
    })?;

    let rider_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT rider_id FROM rides WHERE id = $1",
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to fetch ride owner for advancement");
            ApiError::internal("DB_ERROR", "Failed to advance ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;
    let rider_id: Uuid = rider_row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode rider_id");
        ApiError::internal("DB_ERROR", "Failed to advance ride")
    })?;

    // Acquire rider_active lock before locking the ride row to maintain uniform lock ordering.
    lock_rider_active_slot(&txn, rider_id).await?;

    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT ride_type, status FROM rides WHERE id = $1 FOR UPDATE",
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock ride row for advancement");
            ApiError::internal("DB_ERROR", "Failed to advance ride")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let ride_type_raw: String = row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode ride_type");
        ApiError::internal("DB_ERROR", "Failed to advance ride")
    })?;
    let status_raw: String = row.try_get_by_index(1).map_err(|err| {
        tracing::error!(error = %err, "failed to decode status");
        ApiError::internal("DB_ERROR", "Failed to advance ride")
    })?;

    let ride_type = RideType::parse_db(&ride_type_raw)?;
    let current = RideStatus::parse_db(&status_raw)?;

    let Some(next) = current.next_stage() else {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Cannot advance a {current} ride."),
        ));
    };

    if !can_transition(current, next) {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Invalid transition from {current} to {next}."),
        ));
    }

    if current == RideStatus::Scheduled {
        ensure_no_other_active_ride(&txn, rider_id, Some(ride_id)).await?;
    }

    if current == RideStatus::Searching {
        let _ = assign_driver_locked(&txn, ride_id, ride_type).await?;
    } else {
        txn.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "UPDATE rides
             SET status = $1,
                 stage_updated_at = NOW(),
                 updated_at = NOW()
             WHERE id = $2",
            [next.as_str().into(), ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, target = next.as_str(), "failed to update ride stage");
            ApiError::internal("DB_ERROR", "Failed to advance ride")
        })?;
    }

    let dto = load_ride_dto(&txn, ride_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to commit advance_ride_stage transaction");
        ApiError::internal("DB_ERROR", "Failed to advance ride")
    })?;

    Ok(dto)
}

pub async fn reset_drivers_online(db: &DatabaseConnection) -> Result<i64, ApiError> {
    db.execute_unprepared("UPDATE drivers SET is_online = true, updated_at = NOW()")
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to reset drivers online");
            ApiError::internal("DB_ERROR", "Failed to reset drivers")
        })?;

    let count: i64 = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM drivers WHERE is_online = true".to_string(),
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to count online drivers");
            ApiError::internal("DB_ERROR", "Failed to count online drivers")
        })?
        .ok_or_else(|| ApiError::internal("DB_ERROR", "Missing driver count result"))?
        .try_get_by_index(0)
        .map_err(|err| {
            tracing::error!(error = %err, "failed to decode online driver count");
            ApiError::internal("DB_ERROR", "Failed to count online drivers")
        })?;

    Ok(count)
}

pub async fn promote_due_scheduled_rides(db: &DatabaseConnection) -> Result<u64, ApiError> {
    let due_rows = db
        .query_all_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT DISTINCT ON (r.rider_id) r.id, r.rider_id
             FROM rides r
             WHERE r.status = 'scheduled'
               AND r.scheduled_for IS NOT NULL
               AND r.scheduled_for <= NOW()
               AND NOT EXISTS (
                   SELECT 1 FROM rides active
                   WHERE active.rider_id = r.rider_id
                     AND active.status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
               )
             ORDER BY r.rider_id, r.scheduled_for ASC, r.created_at ASC
             LIMIT 50"
                .to_string(),
        ))
        .await
        .map_err(|err| {
            tracing::warn!(error = %err, "simulator failed to query due scheduled rides");
            ApiError::internal("DB_ERROR", "Failed to query due scheduled rides")
        })?;

    let mut promoted = 0u64;
    for row in due_rows {
        let (Ok(ride_id), Ok(rider_id)) = (
            row.try_get_by_index::<Uuid>(0),
            row.try_get_by_index::<Uuid>(1),
        ) else {
            continue;
        };

        let txn = match db.begin().await {
            Ok(txn) => txn,
            Err(err) => {
                tracing::warn!(error = %err, %ride_id, "simulator failed to begin promotion transaction");
                continue;
            }
        };

        let lock_key = format!("rider_active:{rider_id}");
        let locked = match txn
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT pg_try_advisory_xact_lock(hashtextextended($1, 0))",
                [lock_key.into()],
            ))
            .await
        {
            Ok(Some(res)) => res.try_get_by_index::<bool>(0).unwrap_or(false),
            Ok(None) => false,
            Err(err) => {
                tracing::warn!(error = %err, %ride_id, %rider_id, "simulator failed to try rider active lock");
                continue;
            }
        };

        if !locked {
            // Skip contended rider so other riders can still be promoted this tick.
            continue;
        }

        // Re-check active-ride exclusivity after acquiring the lock so concurrent commits are visible.
        let update_res = match txn
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "UPDATE rides
                 SET status = 'searching',
                     stage_updated_at = NOW(),
                     updated_at = NOW()
                 WHERE id = $1
                   AND status = 'scheduled'
                   AND scheduled_for IS NOT NULL
                   AND scheduled_for <= NOW()
                   AND NOT EXISTS (
                       SELECT 1 FROM rides active
                       WHERE active.rider_id = $2
                         AND active.status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
                   )",
                [ride_id.into(), rider_id.into()],
            ))
            .await
        {
            Ok(res) => res,
            Err(err) => {
                tracing::warn!(error = %err, %ride_id, %rider_id, "simulator failed to promote due scheduled ride");
                continue;
            }
        };

        if let Err(err) = txn.commit().await {
            tracing::warn!(error = %err, %ride_id, %rider_id, "simulator failed to commit promotion transaction");
            continue;
        }

        promoted += update_res.rows_affected();
    }

    Ok(promoted)
}

async fn tick_active_rides(db: &DatabaseConnection, interval_secs: u64) {
    if let Err(err) = promote_due_scheduled_rides(db).await {
        tracing::warn!(error = %err, "simulator failed while promoting scheduled rides");
    }

    let assigned_rows = match db
        .query_all_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id
             FROM rides
             WHERE status IN ('driver_on_the_way', 'arrived', 'on_trip')
               AND stage_updated_at <= NOW() - make_interval(secs => $1)
             ORDER BY stage_updated_at ASC
             LIMIT 50",
            [(interval_secs as f64).into()],
        ))
        .await
    {
        Ok(rows) => rows,
        Err(err) => {
            tracing::warn!(error = %err, "simulator failed to query assigned active rides");
            Vec::new()
        }
    };

    for row in assigned_rows {
        let Ok(ride_id) = row.try_get_by_index::<Uuid>(0) else {
            continue;
        };
        if let Err(err) = advance_ride_stage(db, ride_id).await {
            tracing::debug!(error = %err, %ride_id, "simulator skipped advancing ride");
        }
    }

    let searching_rows = match db
        .query_all_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id
             FROM rides
             WHERE status = 'searching'
               AND stage_updated_at <= NOW() - make_interval(secs => $1)
             ORDER BY stage_updated_at ASC
             LIMIT 50",
            [(interval_secs as f64).into()],
        ))
        .await
    {
        Ok(rows) => rows,
        Err(err) => {
            tracing::warn!(error = %err, "simulator failed to query searching rides");
            return;
        }
    };

    for row in searching_rows {
        let Ok(ride_id) = row.try_get_by_index::<Uuid>(0) else {
            continue;
        };
        if let Err(err) = advance_ride_stage(db, ride_id).await {
            tracing::debug!(error = %err, %ride_id, "simulator skipped advancing searching ride");
        }
    }
}

pub fn spawn_auto_advance_worker(db: DatabaseConnection, interval_secs: u64) {
    if interval_secs == 0 {
        return;
    }
    tracing::info!(interval_secs, "starting ride simulator auto-advance worker");
    tokio::spawn(async move {
        let mut ticker = tokio::time::interval(Duration::from_secs(interval_secs));
        // Skip immediate startup tick so newly booted rides get a full stage interval.
        ticker.tick().await;
        loop {
            ticker.tick().await;
            tick_active_rides(&db, interval_secs).await;
        }
    });
}
