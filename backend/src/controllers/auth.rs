use std::path::PathBuf;

use axum::{
    Json,
    extract::{DefaultBodyLimit, Multipart, State, rejection::JsonRejection},
    http::StatusCode,
    response::IntoResponse,
    routing::{get, post},
};
use chrono::{DateTime, Utc};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{
    ConnectionTrait, DatabaseTransaction, DbBackend, QueryResult, SqlErr, Statement,
    TransactionTrait,
};
use serde::{Deserialize, Serialize};
use serde_json::json;
use uuid::Uuid;

use crate::{
    common::{
        auth::{
            AuthenticatedUser, OTP_MAX_FAILED_ATTEMPTS, OTP_RATE_LIMIT_MAX_REQUESTS,
            OTP_RATE_LIMIT_WINDOW_SECONDS, OTP_TTL_SECONDS, constant_time_eq, dev_otp_config,
            generate_otp_code, hash_otp_code, issue_jwt, jwt_config, normalize_email,
            normalize_phone,
        },
        error::ApiError,
    },
    domain::password::{hash_password, validate_password_rules, verify_password},
};

const MAX_AVATAR_BYTES: usize = 5 * 1024 * 1024;
const AVATAR_BODY_LIMIT_BYTES: usize = 6 * 1024 * 1024;

#[derive(Debug, Deserialize)]
pub struct OtpRequestPayload {
    pub channel: String,
    pub identifier: String,
}

#[derive(Debug, Deserialize)]
pub struct OtpVerifyPayload {
    pub channel: String,
    pub identifier: String,
    pub code: String,
}

#[derive(Debug, Deserialize)]
pub struct EmailLoginPayload {
    pub email: String,
    pub password: String,
}

#[derive(Debug, Deserialize)]
pub struct CompleteProfilePayload {
    pub full_name: String,
    pub email: Option<String>,
    pub password: Option<String>,
}

#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct PatchMePayload {
    pub full_name: Option<String>,
    pub email: Option<String>,
    pub default_payment_method: Option<String>,
    pub card_display_label: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct UserDto {
    pub id: Uuid,
    pub phone: Option<String>,
    pub email: Option<String>,
    pub full_name: Option<String>,
    pub avatar_url: Option<String>,
    pub default_payment_method: String,
    pub card_display_label: Option<String>,
    pub rating_avg: f64,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

const USER_DTO_COLUMNS: &str = "id, phone, email, full_name, avatar_url, default_payment_method, \
    card_display_label, rating_avg::float8, created_at, updated_at";

fn user_dto_from_row(row: &QueryResult) -> Result<UserDto, ApiError> {
    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode user row");
        ApiError::internal("DB_ERROR", "Failed to load user profile")
    };
    Ok(UserDto {
        id: row.try_get_by_index(0).map_err(map_err)?,
        phone: row.try_get_by_index(1).map_err(map_err)?,
        email: row.try_get_by_index(2).map_err(map_err)?,
        full_name: row.try_get_by_index(3).map_err(map_err)?,
        avatar_url: row.try_get_by_index(4).map_err(map_err)?,
        default_payment_method: row.try_get_by_index(5).map_err(map_err)?,
        card_display_label: row.try_get_by_index(6).map_err(map_err)?,
        rating_avg: row.try_get_by_index(7).map_err(map_err)?,
        created_at: row.try_get_by_index(8).map_err(map_err)?,
        updated_at: row.try_get_by_index(9).map_err(map_err)?,
    })
}

fn parse_channel_and_identifier(
    channel: &str,
    identifier: &str,
) -> Result<(&'static str, String), ApiError> {
    match channel.trim().to_ascii_lowercase().as_str() {
        "phone" => Ok(("phone", normalize_phone(identifier)?)),
        "email" => Ok(("email", normalize_email(identifier)?)),
        _ => Err(ApiError::bad_request(
            "INVALID_CHANNEL",
            "Channel must be 'phone' or 'email'",
        )),
    }
}

fn extract_json<T>(payload: Result<Json<T>, JsonRejection>) -> Result<T, ApiError> {
    payload
        .map(|Json(value)| value)
        .map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))
}

async fn find_or_create_user(
    txn: &DatabaseTransaction,
    channel: &str,
    identifier: &str,
) -> Result<(UserDto, bool), ApiError> {
    let contact_col = match channel {
        "phone" => "phone",
        "email" => "email",
        _ => {
            return Err(ApiError::bad_request(
                "INVALID_CHANNEL",
                "Channel must be 'phone' or 'email'",
            ));
        }
    };

    let new_user_id = Uuid::new_v4();
    let insert_sql = format!(
        "INSERT INTO users (id, {contact_col}, default_payment_method, rating_avg) \
         VALUES ($1, $2, 'cash', 5.00) \
         ON CONFLICT ({contact_col}) DO NOTHING \
         RETURNING {USER_DTO_COLUMNS}"
    );
    let inserted = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            insert_sql,
            [new_user_id.into(), identifier.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to upsert user during OTP verification");
            ApiError::internal("DB_ERROR", "Failed to create user account")
        })?;

    if let Some(row) = inserted {
        return Ok((user_dto_from_row(&row)?, true));
    }

    let select_sql = format!("SELECT {USER_DTO_COLUMNS} FROM users WHERE {contact_col} = $1");
    let existing = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            select_sql,
            [identifier.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to fetch existing user during OTP verification");
            ApiError::internal("DB_ERROR", "Failed to load user account")
        })?
        .ok_or_else(|| ApiError::internal("DB_ERROR", "User disappeared during verification"))?;

    Ok((user_dto_from_row(&existing)?, false))
}

pub async fn request_otp(
    State(ctx): State<AppContext>,
    payload: Result<Json<OtpRequestPayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let payload = extract_json(payload)?;
    let (channel, identifier) = parse_channel_and_identifier(&payload.channel, &payload.identifier)?;

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, "failed to begin OTP request transaction");
        ApiError::internal("DB_ERROR", "Failed to start database transaction")
    })?;

    let lock_key = format!("otp_request:{identifier}");
    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
        [lock_key.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "failed to acquire OTP rate-limit lock");
        ApiError::internal("DB_ERROR", "Failed to process OTP request")
    })?;

    let recent_count: i64 = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint \
             FROM otp_codes \
             WHERE identifier = $1 \
               AND created_at >= NOW() - make_interval(secs => $2)",
            [
                identifier.clone().into(),
                (OTP_RATE_LIMIT_WINDOW_SECONDS as f64).into(),
            ],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to count recent OTP requests");
            ApiError::internal("DB_ERROR", "Failed to check OTP rate limit")
        })?
        .ok_or_else(|| ApiError::internal("DB_ERROR", "Missing OTP count result"))?
        .try_get_by_index(0)
        .map_err(|err| {
            tracing::error!(error = %err, "failed to decode OTP count");
            ApiError::internal("DB_ERROR", "Failed to check OTP rate limit")
        })?;

    if recent_count >= OTP_RATE_LIMIT_MAX_REQUESTS {
        return Err(ApiError::too_many_requests(
            "RATE_LIMITED",
            "Too many OTP requests. Please wait before trying again.",
        ));
    }

    let otp_id = Uuid::new_v4();
    let code = generate_otp_code();
    let code_hash = hash_otp_code(otp_id, &code);

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO otp_codes (id, identifier, channel, code_hash, expires_at, failed_attempts) \
         VALUES ($1, $2, $3, $4, NOW() + make_interval(secs => $5), 0)",
        [
            otp_id.into(),
            identifier.clone().into(),
            channel.into(),
            code_hash.into(),
            (OTP_TTL_SECONDS as f64).into(),
        ],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "failed to persist OTP code");
        ApiError::internal("DB_ERROR", "Failed to issue verification code")
    })?;

    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, "failed to commit OTP request transaction");
        ApiError::internal("DB_ERROR", "Failed to commit verification code")
    })?;

    let (enable_dev_otp, _) = dev_otp_config(&ctx.config);
    if enable_dev_otp {
        tracing::info!(channel, identifier, code, "generated dev OTP");
    }

    Ok((
        StatusCode::OK,
        Json(json!({
            "message": "OTP sent.",
            "expires_in_seconds": OTP_TTL_SECONDS
        })),
    ))
}

pub async fn verify_otp(
    State(ctx): State<AppContext>,
    payload: Result<Json<OtpVerifyPayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let payload = extract_json(payload)?;
    let (channel, identifier) = parse_channel_and_identifier(&payload.channel, &payload.identifier)?;
    let submitted_code = payload.code.trim();
    if submitted_code.is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_CODE",
            "Verification code is required",
        ));
    }

    let (enable_dev_otp, dev_otp_code) = dev_otp_config(&ctx.config);
    let (jwt_secret, jwt_exp) = jwt_config(&ctx.config)?;

    let txn = ctx.db.begin().await.map_err(|err| {
        tracing::error!(error = %err, "failed to begin OTP verify transaction");
        ApiError::internal("DB_ERROR", "Failed to start database transaction")
    })?;

    let otp_row = txn
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id, code_hash, failed_attempts, expires_at <= NOW() \
             FROM otp_codes \
             WHERE identifier = $1 AND channel = $2 AND consumed_at IS NULL \
             ORDER BY created_at DESC, id DESC \
             LIMIT 1 \
             FOR UPDATE",
            [identifier.clone().into(), channel.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to fetch latest OTP code");
            ApiError::internal("DB_ERROR", "Failed to verify code")
        })?;

    let Some(row) = otp_row else {
        return Err(ApiError::unauthorized(
            "OTP_INVALID",
            "Invalid verification code",
        ));
    };

    let map_err = |err: sea_orm::DbErr| {
        tracing::error!(error = %err, "failed to decode OTP row");
        ApiError::internal("DB_ERROR", "Failed to verify code")
    };
    let otp_id: Uuid = row.try_get_by_index(0).map_err(map_err)?;
    let stored_hash: String = row.try_get_by_index(1).map_err(map_err)?;
    let failed_attempts: i16 = row.try_get_by_index(2).map_err(map_err)?;
    let is_expired: bool = row.try_get_by_index(3).map_err(map_err)?;

    if failed_attempts >= OTP_MAX_FAILED_ATTEMPTS {
        return Err(ApiError::unauthorized(
            "OTP_LOCKED",
            "Too many incorrect attempts. Please request a new code.",
        ));
    }

    if is_expired {
        return Err(ApiError::unauthorized(
            "OTP_EXPIRED",
            "Verification code has expired. Please request a new code.",
        ));
    }

    let computed_hash = hash_otp_code(otp_id, submitted_code);
    let matches_stored = constant_time_eq(computed_hash.as_bytes(), stored_hash.as_bytes());
    let matches_dev = enable_dev_otp
        && dev_otp_code
            .as_deref()
            .is_some_and(|dev| constant_time_eq(dev.as_bytes(), submitted_code.as_bytes()));

    if !matches_stored && !matches_dev {
        txn.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "UPDATE otp_codes SET failed_attempts = failed_attempts + 1 WHERE id = $1",
            [otp_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to increment OTP failed_attempts");
            ApiError::internal("DB_ERROR", "Failed to verify code")
        })?;
        txn.commit().await.map_err(|err| {
            tracing::error!(error = %err, "failed to commit OTP failed_attempts increment");
            ApiError::internal("DB_ERROR", "Failed to verify code")
        })?;
        return Err(ApiError::unauthorized(
            "OTP_INVALID",
            "Invalid verification code",
        ));
    }

    txn.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE otp_codes \
         SET consumed_at = NOW() \
         WHERE identifier = $1 AND channel = $2 AND consumed_at IS NULL",
        [identifier.clone().into(), channel.into()],
    ))
    .await
    .map_err(|err| {
        tracing::error!(error = %err, "failed to consume OTP codes");
        ApiError::internal("DB_ERROR", "Failed to consume verification code")
    })?;

    let (user, is_new_user) = find_or_create_user(&txn, channel, &identifier).await?;

    txn.commit().await.map_err(|err| {
        tracing::error!(error = %err, "failed to commit OTP verification transaction");
        ApiError::internal("DB_ERROR", "Failed to complete sign-in")
    })?;

    let token = issue_jwt(&jwt_secret, user.id, jwt_exp)?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "token": token,
            "user": user,
            "is_new_user": is_new_user
        })),
    ))
}

pub async fn login_email(
    State(ctx): State<AppContext>,
    payload: Result<Json<EmailLoginPayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let payload = extract_json(payload)?;
    let email = normalize_email(&payload.email)?;
    if payload.password.is_empty() {
        return Err(ApiError::unauthorized(
            "INVALID_CREDENTIALS",
            "Invalid email or password.",
        ));
    }

    let (jwt_secret, jwt_exp) = jwt_config(&ctx.config)?;

    let sql = format!("SELECT {USER_DTO_COLUMNS}, password_hash FROM users WHERE email = $1");
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [email.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to load user for email login");
            ApiError::internal("DB_ERROR", "Failed to sign in")
        })?;

    let Some(row) = row else {
        return Err(ApiError::unauthorized(
            "INVALID_CREDENTIALS",
            "Invalid email or password.",
        ));
    };

    let stored_hash: Option<String> = row.try_get_by_index(10).map_err(|err| {
        tracing::error!(error = %err, "failed to decode password hash");
        ApiError::internal("DB_ERROR", "Failed to sign in")
    })?;
    let Some(stored_hash) = stored_hash else {
        return Err(ApiError::unauthorized(
            "INVALID_CREDENTIALS",
            "Invalid email or password.",
        ));
    };

    if !verify_password(&payload.password, &stored_hash) {
        return Err(ApiError::unauthorized(
            "INVALID_CREDENTIALS",
            "Invalid email or password.",
        ));
    }

    let user = user_dto_from_row(&row)?;
    let token = issue_jwt(&jwt_secret, user.id, jwt_exp)?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "token": token,
            "user": user
        })),
    ))
}

fn is_email_unique_violation(err: &sea_orm::DbErr) -> bool {
    matches!(
        err.sql_err(),
        Some(SqlErr::UniqueConstraintViolation(ref msg)) if msg.contains("email")
    )
}

fn validate_payment_method(method: &str) -> Result<&'static str, ApiError> {
    match method.trim().to_ascii_lowercase().as_str() {
        "cash" => Ok("cash"),
        "bank_transfer" => Ok("bank_transfer"),
        "ussd" => Ok("ussd"),
        "card" => Ok("card"),
        _ => Err(ApiError::unprocessable_entity(
            "INVALID_PAYMENT_METHOD",
            "Payment method must be cash, bank_transfer, ussd, or card.",
        )),
    }
}

fn validate_card_display_label(raw: &str) -> Result<String, ApiError> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return Err(ApiError::unprocessable_entity(
            "INVALID_CARD_LABEL",
            "Card label cannot be empty.",
        ));
    }
    let stripped: String = trimmed
        .chars()
        .filter(|c| *c != ' ' && *c != '-')
        .collect();
    let total_digits = stripped.chars().filter(|c| c.is_ascii_digit()).count();
    let mut run = 0usize;
    let mut max_run = 0usize;
    for ch in stripped.chars() {
        if ch.is_ascii_digit() {
            run += 1;
            max_run = max_run.max(run);
        } else {
            run = 0;
        }
    }
    if (13..=19).contains(&max_run) || (13..=19).contains(&total_digits) {
        return Err(ApiError::unprocessable_entity(
            "INVALID_CARD_LABEL",
            "Do not enter a raw card number. Use a masked label like 'Mock Visa •••• 4242'.",
        ));
    }
    Ok(trimmed.to_string())
}

fn sniff_avatar_extension(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0xFF, 0xD8, 0xFF]) {
        Some("jpg")
    } else if bytes.starts_with(&[0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]) {
        Some("png")
    } else if bytes.len() >= 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

pub fn uploads_dir() -> PathBuf {
    std::env::var("UPLOADS_DIR")
        .ok()
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("uploads"))
}

pub async fn complete_profile(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    payload: Result<Json<CompleteProfilePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let payload = extract_json(payload)?;
    let full_name = payload.full_name.trim().to_string();
    if full_name.is_empty() {
        return Err(ApiError::unprocessable_entity(
            "INVALID_NAME",
            "Full name is required.",
        ));
    }

    let normalized_email = match payload.email.as_deref().map(str::trim).filter(|s| !s.is_empty()) {
        Some(raw) => Some(normalize_email(raw)?),
        None => None,
    };

    let password_hash = match payload.password.as_deref().filter(|s| !s.is_empty()) {
        Some(pw) => {
            validate_password_rules(pw)?;
            Some(hash_password(pw)?)
        }
        None => None,
    };

    if let Some(ref email) = normalized_email {
        let collision = ctx
            .db
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT id FROM users WHERE email = $1 AND id <> $2",
                [email.clone().into(), auth.user_id.into()],
            ))
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "failed to check email uniqueness");
                ApiError::internal("DB_ERROR", "Failed to update profile")
            })?;
        if collision.is_some() {
            return Err(ApiError::conflict(
                "EMAIL_ALREADY_IN_USE",
                "This email address is already associated with another GoGo account.",
            ));
        }
    }

    let sql = format!(
        "UPDATE users
         SET full_name = $1,
             email = COALESCE($2, email),
             password_hash = COALESCE($3, password_hash),
             updated_at = NOW()
         WHERE id = $4
         RETURNING {USER_DTO_COLUMNS}"
    );
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [
                full_name.into(),
                normalized_email.into(),
                password_hash.into(),
                auth.user_id.into(),
            ],
        ))
        .await
        .map_err(|err| {
            if is_email_unique_violation(&err) {
                return ApiError::conflict(
                    "EMAIL_ALREADY_IN_USE",
                    "This email address is already associated with another GoGo account.",
                );
            }
            tracing::error!(error = %err, user_id = %auth.user_id, "failed to complete profile");
            ApiError::internal("DB_ERROR", "Failed to update profile")
        })?
        .ok_or_else(|| ApiError::unauthorized("UNAUTHORIZED", "User account not found"))?;

    Ok((StatusCode::OK, Json(user_dto_from_row(&row)?)))
}

pub async fn patch_me(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    payload: Result<Json<PatchMePayload>, JsonRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Json(payload) = payload
        .map_err(|err| ApiError::unprocessable_entity("INVALID_PROFILE_UPDATE", err.body_text()))?;

    let full_name = match payload.full_name {
        Some(raw) => {
            let trimmed = raw.trim().to_string();
            if trimmed.is_empty() {
                return Err(ApiError::unprocessable_entity(
                    "INVALID_NAME",
                    "Full name cannot be empty.",
                ));
            }
            Some(trimmed)
        }
        None => None,
    };

    let email = match payload.email {
        Some(raw) => Some(normalize_email(&raw)?),
        None => None,
    };

    let default_payment_method = match payload.default_payment_method {
        Some(raw) => Some(validate_payment_method(&raw)?.to_string()),
        None => None,
    };

    let card_display_label = match payload.card_display_label {
        Some(raw) => Some(validate_card_display_label(&raw)?),
        None => None,
    };

    if let Some(ref email_val) = email {
        let collision = ctx
            .db
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT id FROM users WHERE email = $1 AND id <> $2",
                [email_val.clone().into(), auth.user_id.into()],
            ))
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "failed to check email uniqueness");
                ApiError::internal("DB_ERROR", "Failed to update profile")
            })?;
        if collision.is_some() {
            return Err(ApiError::conflict(
                "EMAIL_ALREADY_IN_USE",
                "This email address is already associated with another GoGo account.",
            ));
        }
    }

    let sql = format!(
        "UPDATE users
         SET full_name = COALESCE($1, full_name),
             email = COALESCE($2, email),
             default_payment_method = COALESCE($3, default_payment_method),
             card_display_label = COALESCE($4, card_display_label),
             updated_at = NOW()
         WHERE id = $5
         RETURNING {USER_DTO_COLUMNS}"
    );
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [
                full_name.into(),
                email.into(),
                default_payment_method.into(),
                card_display_label.into(),
                auth.user_id.into(),
            ],
        ))
        .await
        .map_err(|err| {
            if is_email_unique_violation(&err) {
                return ApiError::conflict(
                    "EMAIL_ALREADY_IN_USE",
                    "This email address is already associated with another GoGo account.",
                );
            }
            tracing::error!(error = %err, user_id = %auth.user_id, "failed to patch user profile");
            ApiError::internal("DB_ERROR", "Failed to update profile")
        })?
        .ok_or_else(|| ApiError::unauthorized("UNAUTHORIZED", "User account not found"))?;

    Ok((StatusCode::OK, Json(user_dto_from_row(&row)?)))
}

pub async fn upload_avatar(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
    mut multipart: Multipart,
) -> Result<impl IntoResponse, ApiError> {
    let mut avatar_bytes: Option<Vec<u8>> = None;

    loop {
        let next_field = multipart.next_field().await.map_err(|err| {
            if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
                ApiError::payload_too_large(
                    "AVATAR_TOO_LARGE",
                    "Profile picture must be 5 MB or smaller.",
                )
            } else {
                ApiError::bad_request("INVALID_AVATAR", err.body_text())
            }
        })?;

        let Some(mut field) = next_field else {
            break;
        };
        if field.name() != Some("avatar") {
            continue;
        }

        let mut data = Vec::new();
        while let Some(chunk) = field.chunk().await.map_err(|err| {
            if err.status() == StatusCode::PAYLOAD_TOO_LARGE {
                ApiError::payload_too_large(
                    "AVATAR_TOO_LARGE",
                    "Profile picture must be 5 MB or smaller.",
                )
            } else {
                ApiError::bad_request("INVALID_AVATAR", err.body_text())
            }
        })? {
            if data.len().saturating_add(chunk.len()) > MAX_AVATAR_BYTES {
                return Err(ApiError::payload_too_large(
                    "AVATAR_TOO_LARGE",
                    "Profile picture must be 5 MB or smaller.",
                ));
            }
            data.extend_from_slice(&chunk);
        }

        avatar_bytes = Some(data);
        break;
    }

    let bytes = avatar_bytes
        .ok_or_else(|| ApiError::bad_request("MISSING_AVATAR", "Please attach an image in the 'avatar' field."))?;
    if bytes.is_empty() {
        return Err(ApiError::bad_request(
            "INVALID_AVATAR_TYPE",
            "Uploaded avatar file is empty.",
        ));
    }

    let ext = sniff_avatar_extension(&bytes).ok_or_else(|| {
        ApiError::bad_request(
            "INVALID_AVATAR_TYPE",
            "Only JPEG, PNG, and WebP images are supported.",
        )
    })?;

    let dir = uploads_dir();
    tokio::fs::create_dir_all(&dir).await.map_err(|err| {
        tracing::error!(error = %err, path = %dir.display(), "failed to create uploads directory");
        ApiError::internal("UPLOAD_ERROR", "Failed to save profile picture")
    })?;

    let filename = format!("{}.{}", Uuid::new_v4(), ext);
    let file_path = dir.join(&filename);
    tokio::fs::write(&file_path, &bytes).await.map_err(|err| {
        tracing::error!(error = %err, path = %file_path.display(), "failed to write avatar file");
        ApiError::internal("UPLOAD_ERROR", "Failed to save profile picture")
    })?;

    let avatar_url = format!("/uploads/{filename}");
    let sql = format!(
        "UPDATE users
         SET avatar_url = $1,
             updated_at = NOW()
         WHERE id = $2
         RETURNING {USER_DTO_COLUMNS}"
    );
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [avatar_url.into(), auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, user_id = %auth.user_id, "failed to save avatar_url");
            ApiError::internal("DB_ERROR", "Failed to save profile picture")
        })?
        .ok_or_else(|| ApiError::unauthorized("UNAUTHORIZED", "User account not found"))?;

    Ok((StatusCode::OK, Json(user_dto_from_row(&row)?)))
}

pub async fn me(
    State(ctx): State<AppContext>,
    auth: AuthenticatedUser,
) -> Result<impl IntoResponse, ApiError> {
    let sql = format!("SELECT {USER_DTO_COLUMNS} FROM users WHERE id = $1");
    let row = ctx
        .db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            sql,
            [auth.user_id.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to load current user");
            ApiError::internal("DB_ERROR", "Failed to load user profile")
        })?
        .ok_or_else(|| ApiError::unauthorized("UNAUTHORIZED", "User account not found"))?;

    Ok((StatusCode::OK, Json(user_dto_from_row(&row)?)))
}

pub fn routes() -> Routes {
    Routes::new()
        .add("/auth/otp/request", post(request_otp))
        .add("/auth/otp/verify", post(verify_otp))
        .add("/auth/login/email", post(login_email))
        .add("/auth/complete-profile", post(complete_profile))
        .add("/me", get(me).patch(patch_me))
        .add(
            "/me/avatar",
            post(upload_avatar).layer(DefaultBodyLimit::max(AVATAR_BODY_LIMIT_BYTES)),
        )
}
