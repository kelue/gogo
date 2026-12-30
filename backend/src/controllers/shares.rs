use axum::{
    Json,
    extract::{Path, State, rejection::JsonRejection},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{
    ConnectionTrait, DbBackend, QueryResult, SqlErr, Statement, TransactionTrait,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::{
        auth::{AuthenticatedUser, normalize_email, normalize_phone},
        error::ApiError,
    },
    domain::{
        dispatch::load_ride_dto,
        fares::apply_corider_discount,
        state_machine::{RideStatus, RideType},
    },
};

const ACTIVE_SHARE_STATUS_SQL: &str = "('searching', 'driver_on_the_way', 'arrived', 'on_trip')";

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct RideShareDto {
    pub id: Uuid,
    pub ride_id: Uuid,
    pub owner_user_id: Uuid,
    pub corider_user_id: Uuid,
    pub initiated_by: String,
    pub corider_pickup_address: String,
    pub corider_destination_address: String,
    pub status: String,
    pub other_rider_first_name: String,
    pub other_rider_rating: f64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct IncomingSharePreviewDto {
    pub share_id: Uuid,
    pub ride_id: Uuid,
    pub initiated_by: String,
    pub other_rider_first_name: String,
    pub other_rider_rating: f64,
    pub pickup_address: String,
    pub destination_address: String,
    pub created_at: DateTime<Utc>,
}

#[derive(Debug, Deserialize)]
#[serde(tag = "mode", rename_all = "snake_case")]
pub enum CreateSharePayload {
    OwnerInvite {
        invitee_identifier: String,
        pickup_address: Option<String>,
        destination_address: Option<String>,
    },
    CoriderRequest {
        pickup_address: String,
        destination_address: String,
    },
}

fn first_name_of(full_name: Option<String>, fallback: &str) -> String {
    full_name
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .and_then(|s| s.split_whitespace().next())
        .unwrap_or(fallback)
        .to_string()
}

fn parse_uuid(raw: &str, code: &str, msg: &str) -> Result<Uuid, ApiError> {
    Uuid::parse_str(raw.trim()).map_err(|_| ApiError::not_found(code, msg))
}

fn is_share_eligible_status(status: RideStatus) -> bool {
    matches!(
        status,
        RideStatus::Searching | RideStatus::DriverOnTheWay | RideStatus::Arrived | RideStatus::OnTrip
    )
}

fn share_dto_from_row(row: &QueryResult, viewer_id: Uuid) -> Result<RideShareDto, ApiError> {
    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode ride share row");
        ApiError::internal("DB_ERROR", "Failed to load ride share")
    };
    let owner_user_id: Uuid = row.try_get_by_index(2).map_err(map_err)?;
    let owner_name: Option<String> = row.try_get_by_index(8).map_err(map_err)?;
    let owner_rating: f64 = row.try_get_by_index(9).map_err(map_err)?;
    let corider_name: Option<String> = row.try_get_by_index(10).map_err(map_err)?;
    let corider_rating: f64 = row.try_get_by_index(11).map_err(map_err)?;

    let (other_name, other_rating) = if viewer_id == owner_user_id {
        (first_name_of(corider_name, "Rider"), corider_rating)
    } else {
        (first_name_of(owner_name, "Rider"), owner_rating)
    };

    Ok(RideShareDto {
        id: row.try_get_by_index(0).map_err(map_err)?,
        ride_id: row.try_get_by_index(1).map_err(map_err)?,
        owner_user_id,
        corider_user_id: row.try_get_by_index(3).map_err(map_err)?,
        initiated_by: row.try_get_by_index(4).map_err(map_err)?,
        corider_pickup_address: row.try_get_by_index(5).map_err(map_err)?,
        corider_destination_address: row.try_get_by_index(6).map_err(map_err)?,
        status: row.try_get_by_index(7).map_err(map_err)?,
        other_rider_first_name: other_name,
        other_rider_rating: other_rating,
        created_at: row.try_get_by_index(12).map_err(map_err)?,
        updated_at: row.try_get_by_index(13).map_err(map_err)?,
    })
}

const SHARE_SELECT_SQL: &str = "
SELECT
    rs.id,
    rs.ride_id,
    rs.owner_user_id,
    rs.corider_user_id,
    rs.initiated_by,
    rs.corider_pickup_address,
    rs.corider_destination_address,
    rs.status,
    owner_u.full_name,
    owner_u.rating_avg::float8,
    corider_u.full_name,
    corider_u.rating_avg::float8,
    rs.created_at,
    rs.updated_at
FROM ride_shares rs
JOIN users owner_u ON owner_u.id = rs.owner_user_id
JOIN users corider_u ON corider_u.id = rs.corider_user_id
";

pub async fn load_share_dto<C: ConnectionTrait>(
    conn: &C,
    share_id: Uuid,
    viewer_id: Uuid,
) -> Result<RideShareDto, ApiError> {
    let sql = format!("{SHARE_SELECT_SQL} WHERE rs.id = $1");
    let row = conn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [share_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %share_id, "failed to load ride share");
            ApiError::internal("DB_ERROR", "Failed to load ride share")
        })?
        .ok_or_else(|| ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"))?;
    share_dto_from_row(&row, viewer_id)
}

pub async fn list_ride_shares(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_ride_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_uuid(&raw_ride_id, "RIDE_NOT_FOUND", "Ride not found")?;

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
            tracing::error!(error = %err, %ride_id, "failed to authorize list_ride_shares");
            ApiError::internal("DB_ERROR", "Failed to load ride shares")
        })?;
    if access.is_none() {
        return Err(ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"));
    }

    let sql = format!("{SHARE_SELECT_SQL} WHERE rs.ride_id = $1 ORDER BY rs.created_at DESC");
    let rows = ctx
        .db
        .query_all_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to list ride shares");
            ApiError::internal("DB_ERROR", "Failed to load ride shares")
        })?;

    let mut shares = Vec::with_capacity(rows.len());
    for row in &rows {
        shares.push(share_dto_from_row(row, auth.user_id)?);
    }

    Ok((StatusCode::OK, Json(json!({ "shares": shares }))))
}

pub async fn create_share(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_ride_id): Path<String>,
    payload: Result<Json<CreateSharePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let ride_id = parse_uuid(&raw_ride_id, "RIDE_NOT_FOUND", "Ride not found")?;
    let Json(payload) =
        payload.map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to begin create_share transaction");
        ApiError::internal("DB_ERROR", "Failed to create share request")
    })?;

    let ride_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT rider_id, ride_type, status, pickup_address, destination_address
             FROM rides
             WHERE id = $1
             FOR UPDATE",
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock ride for share creation");
            ApiError::internal("DB_ERROR", "Failed to create share request")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode ride row for share creation");
        ApiError::internal("DB_ERROR", "Failed to create share request")
    };
    let owner_user_id: Uuid = ride_row.try_get_by_index(0).map_err(map_err)?;
    let ride_type = RideType::parse_db(&ride_row.try_get_by_index::<String>(1).map_err(map_err)?)?;
    let status = RideStatus::parse_db(&ride_row.try_get_by_index::<String>(2).map_err(map_err)?)?;
    let ride_pickup: String = ride_row.try_get_by_index(3).map_err(map_err)?;
    let ride_dest: String = ride_row.try_get_by_index(4).map_err(map_err)?;

    if ride_type != RideType::GogoShare {
        return Err(ApiError::conflict(
            "INVALID_RIDE_TYPE",
            "Only GoGo Share rides support ride sharing.",
        ));
    }
    if !is_share_eligible_status(status) {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Cannot share a {status} ride."),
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
            ApiError::internal("DB_ERROR", "Failed to create share request")
        })?;
    if accepted_exists.is_some() {
        return Err(ApiError::conflict(
            "SHARE_ALREADY_ACCEPTED",
            "This ride already has an accepted co-rider.",
        ));
    }

    let (initiated_by, corider_user_id, pickup_addr, dest_addr) = match payload {
        CreateSharePayload::OwnerInvite {
            invitee_identifier,
            pickup_address,
            destination_address,
        } => {
            if auth.user_id != owner_user_id {
                return Err(ApiError::forbidden(
                    "FORBIDDEN",
                    "Only the ride owner can invite a co-rider.",
                ));
            }
            let raw_id = invitee_identifier.trim();
            if raw_id.is_empty() {
                return Err(ApiError::bad_request(
                    "INVALID_INVITEE",
                    "Enter a registered phone number or email address.",
                ));
            }
            let user_row = if raw_id.contains('@') {
                let email = normalize_email(raw_id)?;
                txn.query_one_raw(Statement::from_sql_and_values(
                    DbBackend::Postgres,
                    "SELECT id FROM users WHERE email = $1",
                    [email.into()],
                ))
                .await
            } else {
                let phone = normalize_phone(raw_id)?;
                txn.query_one_raw(Statement::from_sql_and_values(
                    DbBackend::Postgres,
                    "SELECT id FROM users WHERE phone = $1",
                    [phone.into()],
                ))
                .await
            }
            .map_err(|err| {
                tracing::error!(error = %err, "failed to look up invitee");
                ApiError::internal("DB_ERROR", "Failed to invite co-rider")
            })?;

            let Some(u_row) = user_row else {
                return Err(ApiError::not_found(
                    "INVITEE_NOT_FOUND",
                    "No GoGo account found for that phone or email.",
                ));
            };
            let invitee_id: Uuid = u_row.try_get_by_index(0).map_err(map_err)?;
            if invitee_id == owner_user_id {
                return Err(ApiError::unprocessable_entity(
                    "INVALID_INVITEE",
                    "You cannot invite yourself to share your own ride.",
                ));
            }

            let pickup = pickup_address
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&ride_pickup)
                .to_string();
            let dest = destination_address
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .unwrap_or(&ride_dest)
                .to_string();

            ("owner_invite", invitee_id, pickup, dest)
        }
        CreateSharePayload::CoriderRequest {
            pickup_address,
            destination_address,
        } => {
            if auth.user_id == owner_user_id {
                return Err(ApiError::unprocessable_entity(
                    "INVALID_INVITEE",
                    "You cannot request to join your own ride.",
                ));
            }
            let pickup = pickup_address.trim().to_string();
            let dest = destination_address.trim().to_string();
            if pickup.is_empty() || dest.is_empty() {
                return Err(ApiError::unprocessable_entity(
                    "INVALID_ADDRESS",
                    "Pickup and destination addresses are required.",
                ));
            }
            ("corider_request", auth.user_id, pickup, dest)
        }
    };

    let dup_pending = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id FROM ride_shares
             WHERE ride_id = $1 AND corider_user_id = $2 AND status = 'pending'
             LIMIT 1",
            [ride_id.into(), corider_user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to check duplicate pending share");
            ApiError::internal("DB_ERROR", "Failed to create share request")
        })?;
    if dup_pending.is_some() {
        return Err(ApiError::conflict(
            "SHARE_ALREADY_PENDING",
            "A pending share request already exists for this rider.",
        ));
    }

    let share_id = Uuid::new_v4();
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO ride_shares (
            id, ride_id, owner_user_id, corider_user_id,
            initiated_by, corider_pickup_address, corider_destination_address, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, 'pending')",
        [
            share_id.into(),
            ride_id.into(),
            owner_user_id.into(),
            corider_user_id.into(),
            initiated_by.into(),
            pickup_addr.into(),
            dest_addr.into(),
        ],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to insert ride share");
        ApiError::internal("DB_ERROR", "Failed to create share request")
    })?;

    let dto = load_share_dto(&txn, share_id, auth.user_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to commit create_share transaction");
        ApiError::internal("DB_ERROR", "Failed to create share request")
    })?;

    Ok((StatusCode::CREATED, Json(dto)))
}

pub async fn list_incoming_shares(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
) -> Result<impl IntoResponse, ApiError> {
    let sql = format!(
        "SELECT
            rs.id,
            rs.ride_id,
            rs.initiated_by,
            rs.corider_pickup_address,
            rs.corider_destination_address,
            rs.created_at,
            owner_u.full_name,
            owner_u.rating_avg::float8,
            corider_u.full_name,
            corider_u.rating_avg::float8
         FROM ride_shares rs
         JOIN rides r ON r.id = rs.ride_id
         JOIN users owner_u ON owner_u.id = rs.owner_user_id
         JOIN users corider_u ON corider_u.id = rs.corider_user_id
         WHERE rs.status = 'pending'
           AND r.ride_type = 'gogo_share'
           AND r.status IN {ACTIVE_SHARE_STATUS_SQL}
           AND (
               (rs.initiated_by = 'owner_invite' AND rs.corider_user_id = $1)
               OR (rs.initiated_by = 'corider_request' AND rs.owner_user_id = $1)
           )
         ORDER BY rs.created_at DESC"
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
            tracing::error!(error = %err, user_id = %auth.user_id, "failed to load incoming shares");
            ApiError::internal("DB_ERROR", "Failed to load incoming share requests")
        })?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode incoming share row");
        ApiError::internal("DB_ERROR", "Failed to load incoming share requests")
    };

    let mut shares = Vec::with_capacity(rows.len());
    for row in &rows {
        let initiated_by: String = row.try_get_by_index(2).map_err(map_err)?;
        let (other_name, other_rating) = if initiated_by == "owner_invite" {
            let n: Option<String> = row.try_get_by_index(6).map_err(map_err)?;
            let r: f64 = row.try_get_by_index(7).map_err(map_err)?;
            (first_name_of(n, "Rider"), r)
        } else {
            let n: Option<String> = row.try_get_by_index(8).map_err(map_err)?;
            let r: f64 = row.try_get_by_index(9).map_err(map_err)?;
            (first_name_of(n, "Rider"), r)
        };

        shares.push(IncomingSharePreviewDto {
            share_id: row.try_get_by_index(0).map_err(map_err)?,
            ride_id: row.try_get_by_index(1).map_err(map_err)?,
            initiated_by,
            other_rider_first_name: other_name,
            other_rider_rating: other_rating,
            pickup_address: row.try_get_by_index(3).map_err(map_err)?,
            destination_address: row.try_get_by_index(4).map_err(map_err)?,
            created_at: row.try_get_by_index(5).map_err(map_err)?,
        });
    }

    Ok((StatusCode::OK, Json(json!({ "shares": shares }))))
}

pub async fn accept_share(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_share_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let share_id = parse_uuid(&raw_share_id, "SHARE_NOT_FOUND", "Share request not found")?;

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to begin accept_share transaction");
        ApiError::internal("DB_ERROR", "Failed to accept share request")
    })?;

    // Look up ride_id without locking ride_shares first so all concurrent accepts
    // serialize on the rides row and avoid lock-inversion deadlocks.
    let meta_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT ride_id FROM ride_shares WHERE id = $1",
            [share_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %share_id, "failed to look up share ride_id");
            ApiError::internal("DB_ERROR", "Failed to accept share request")
        })?
        .ok_or_else(|| ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"))?;
    let ride_id: Uuid = meta_row.try_get_by_index(0).map_err(|err| {
        tracing::error!(error = %err, "failed to decode share ride_id");
        ApiError::internal("DB_ERROR", "Failed to accept share request")
    })?;

    let ride_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT ride_type, status, base_fare_kobo FROM rides WHERE id = $1 FOR UPDATE",
            [ride_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %ride_id, "failed to lock ride for share accept");
            ApiError::internal("DB_ERROR", "Failed to accept share request")
        })?
        .ok_or_else(|| ApiError::not_found("RIDE_NOT_FOUND", "Ride not found"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode share accept row");
        ApiError::internal("DB_ERROR", "Failed to accept share request")
    };
    let ride_type = RideType::parse_db(&ride_row.try_get_by_index::<String>(0).map_err(map_err)?)?;
    let ride_status = RideStatus::parse_db(&ride_row.try_get_by_index::<String>(1).map_err(map_err)?)?;
    let base_fare_kobo: i64 = ride_row.try_get_by_index(2).map_err(map_err)?;

    let share_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT owner_user_id, corider_user_id, initiated_by, status
             FROM ride_shares
             WHERE id = $1
             FOR UPDATE",
            [share_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %share_id, "failed to lock share row");
            ApiError::internal("DB_ERROR", "Failed to accept share request")
        })?
        .ok_or_else(|| ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"))?;

    let owner_user_id: Uuid = share_row.try_get_by_index(0).map_err(map_err)?;
    let corider_user_id: Uuid = share_row.try_get_by_index(1).map_err(map_err)?;
    let initiated_by: String = share_row.try_get_by_index(2).map_err(map_err)?;
    let share_status: String = share_row.try_get_by_index(3).map_err(map_err)?;

    let recipient_id = if initiated_by == "owner_invite" {
        corider_user_id
    } else {
        owner_user_id
    };
    if auth.user_id != recipient_id {
        return Err(ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"));
    }

    if ride_type != RideType::GogoShare || !is_share_eligible_status(ride_status) {
        return Err(ApiError::conflict(
            "INVALID_STATE_TRANSITION",
            format!("Cannot accept a share for a {ride_status} ride."),
        ));
    }

    if share_status != "pending" {
        return Err(ApiError::conflict(
            "SHARE_NOT_PENDING",
            format!("This share request is already {share_status}."),
        ));
    }

    let accept_res = txn
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "UPDATE ride_shares
             SET status = 'accepted', updated_at = NOW()
             WHERE id = $1 AND status = 'pending'",
            [share_id.into()],
        ))
        .await
        .map_err(|err| {
            if matches!(
                err.sql_err(),
                Some(SqlErr::UniqueConstraintViolation(ref msg))
                    if msg.contains("uq_ride_shares_one_accepted")
            ) {
                return ApiError::conflict(
                    "SHARE_ALREADY_ACCEPTED",
                    "This ride already has an accepted co-rider.",
                );
            }
            tracing::error!(error = %err, %share_id, "failed to accept ride share");
            ApiError::internal("DB_ERROR", "Failed to accept share request")
        })?;

    if accept_res.rows_affected() != 1 {
        return Err(ApiError::conflict(
            "SHARE_ALREADY_ACCEPTED",
            "This share request could not be accepted.",
        ));
    }

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE ride_shares
         SET status = 'declined', updated_at = NOW()
         WHERE ride_id = $1 AND id <> $2 AND status = 'pending'",
        [ride_id.into(), share_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to decline competing pending shares");
        ApiError::internal("DB_ERROR", "Failed to accept share request")
    })?;

    let (discount_kobo, final_fare_kobo) = apply_corider_discount(base_fare_kobo);
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides
         SET discount_kobo = $1,
             final_fare_kobo = $2,
             updated_at = NOW()
         WHERE id = $3",
        [discount_kobo.into(), final_fare_kobo.into(), ride_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %ride_id, "failed to apply co-rider discount");
        ApiError::internal("DB_ERROR", "Failed to apply co-rider discount")
    })?;

    let share = load_share_dto(&txn, share_id, auth.user_id).await?;
    let ride = load_ride_dto(&txn, ride_id).await?;

    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to commit accept_share transaction");
        ApiError::internal("DB_ERROR", "Failed to accept share request")
    })?;

    Ok((StatusCode::OK, Json(json!({ "share": share, "ride": ride }))))
}

async fn update_pending_share_status(
    db: &sea_orm::DatabaseConnection,
    share_id: Uuid,
    actor_id: Uuid,
    is_decline: bool,
) -> Result<RideShareDto, ApiError> {
    let txn = db.begin().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to begin share status transaction");
        ApiError::internal("DB_ERROR", "Failed to update share request")
    })?;

    let row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT owner_user_id, corider_user_id, initiated_by, status
             FROM ride_shares
             WHERE id = $1
             FOR UPDATE",
            [share_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, %share_id, "failed to lock share row");
            ApiError::internal("DB_ERROR", "Failed to update share request")
        })?
        .ok_or_else(|| ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"))?;

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode share row");
        ApiError::internal("DB_ERROR", "Failed to update share request")
    };
    let owner_user_id: Uuid = row.try_get_by_index(0).map_err(map_err)?;
    let corider_user_id: Uuid = row.try_get_by_index(1).map_err(map_err)?;
    let initiated_by: String = row.try_get_by_index(2).map_err(map_err)?;
    let status: String = row.try_get_by_index(3).map_err(map_err)?;

    let (initiator_id, recipient_id) = if initiated_by == "owner_invite" {
        (owner_user_id, corider_user_id)
    } else {
        (corider_user_id, owner_user_id)
    };

    let allowed_actor = if is_decline { recipient_id } else { initiator_id };
    if actor_id != allowed_actor {
        return Err(ApiError::not_found("SHARE_NOT_FOUND", "Share request not found"));
    }

    if status != "pending" {
        return Err(ApiError::conflict(
            "SHARE_NOT_PENDING",
            format!("This share request is already {status}."),
        ));
    }

    let next_status = if is_decline { "declined" } else { "cancelled" };
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE ride_shares SET status = $1, updated_at = NOW() WHERE id = $2",
        [next_status.into(), share_id.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to update share status");
        ApiError::internal("DB_ERROR", "Failed to update share request")
    })?;

    let dto = load_share_dto(&txn, share_id, actor_id).await?;
    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, %share_id, "failed to commit share status update");
        ApiError::internal("DB_ERROR", "Failed to update share request")
    })?;
    Ok(dto)
}

pub async fn decline_share(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_share_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let share_id = parse_uuid(&raw_share_id, "SHARE_NOT_FOUND", "Share request not found")?;
    let dto = update_pending_share_status(&ctx.db, share_id, auth.user_id, true).await?;
    Ok((StatusCode::OK, Json(dto)))
}

pub async fn cancel_share(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    Path(raw_share_id): Path<String>,
) -> Result<impl IntoResponse, ApiError> {
    let share_id = parse_uuid(&raw_share_id, "SHARE_NOT_FOUND", "Share request not found")?;
    let dto = update_pending_share_status(&ctx.db, share_id, auth.user_id, false).await?;
    Ok((StatusCode::OK, Json(dto)))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/rides/{id}/shares", get(list_ride_shares).post(create_share))
        .add("/shares/incoming", get(list_incoming_shares))
        .add("/shares/{share_id}/accept", post(accept_share))
        .add("/shares/{share_id}/decline", post(decline_share))
        .add("/shares/{share_id}/cancel", post(cancel_share))
}
