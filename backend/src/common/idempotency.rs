use std::{future::Future, pin::Pin};

use axum::http::{HeaderMap, StatusCode};
use sea_orm::{
    ConnectionTrait, DatabaseConnection, DatabaseTransaction, DbBackend, Statement,
    TransactionTrait,
};
use serde_json::Value;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use crate::common::error::ApiError;

pub const IDEMPOTENCY_KEY_HEADER: &str = "idempotency-key";

pub fn extract_idempotency_key(headers: &HeaderMap) -> Result<String, ApiError> {
    let raw = headers.get(IDEMPOTENCY_KEY_HEADER).ok_or_else(|| {
        ApiError::bad_request(
            "MISSING_IDEMPOTENCY_KEY",
            "Idempotency-Key header is required",
        )
    })?;
    let key = raw
        .to_str()
        .map_err(|_| {
            ApiError::bad_request(
                "INVALID_IDEMPOTENCY_KEY",
                "Idempotency-Key header must be valid ASCII",
            )
        })?
        .trim();
    if key.is_empty() {
        return Err(ApiError::bad_request(
            "MISSING_IDEMPOTENCY_KEY",
            "Idempotency-Key header cannot be empty",
        ));
    }
    if key.len() > 255 {
        return Err(ApiError::bad_request(
            "INVALID_IDEMPOTENCY_KEY",
            "Idempotency-Key header must be 255 characters or fewer",
        ));
    }
    Ok(key.to_string())
}

pub fn hash_request_body(raw_body: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(raw_body);
    hex::encode(hasher.finalize())
}

pub type IdempotencyFuture<'a> =
    Pin<Box<dyn Future<Output = Result<(StatusCode, Value), ApiError>> + Send + 'a>>;

pub struct IdempotencyService;

impl IdempotencyService {
    pub async fn execute<F>(
        db: &DatabaseConnection,
        key: &str,
        user_id: Uuid,
        endpoint: &str,
        raw_body: &[u8],
        op: F,
    ) -> Result<(StatusCode, Value), ApiError>
    where
        F: for<'a> FnOnce(&'a DatabaseTransaction) -> IdempotencyFuture<'a> + Send,
    {
        let key = key.trim();
        if key.is_empty() {
            return Err(ApiError::bad_request(
                "MISSING_IDEMPOTENCY_KEY",
                "Idempotency-Key header cannot be empty",
            ));
        }
        if key.len() > 255 {
            return Err(ApiError::bad_request(
                "INVALID_IDEMPOTENCY_KEY",
                "Idempotency-Key header must be 255 characters or fewer",
            ));
        }

        let request_hash = hash_request_body(raw_body);
        let lock_key = format!("{endpoint}:{user_id}:{key}");

        let txn = db.begin().await.map_err(|err| {
            tracing::error!(error = %err, "failed to begin idempotency transaction");
            ApiError::internal("DB_ERROR", "Failed to start database transaction")
        })?;

        txn.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
            [lock_key.into()],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to acquire idempotency advisory lock");
            ApiError::internal("DB_ERROR", "Failed to lock idempotency key")
        })?;

        let existing = txn
            .query_one_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "SELECT request_hash, status_code, response_body::text \
                 FROM idempotency_keys \
                 WHERE idempotency_key = $1 AND user_id = $2 AND endpoint = $3",
                [key.into(), user_id.into(), endpoint.into()],
            ))
            .await
            .map_err(|err| {
                tracing::error!(error = %err, "failed to query idempotency key");
                ApiError::internal("DB_ERROR", "Failed to check idempotency state")
            })?;

        if let Some(row) = existing {
            let stored_hash: String = row.try_get_by_index(0).map_err(|err| {
                tracing::error!(error = %err, "failed to decode stored request_hash");
                ApiError::internal("DB_ERROR", "Failed to read idempotency state")
            })?;
            if stored_hash != request_hash {
                return Err(ApiError::conflict(
                    "IDEMPOTENCY_KEY_CONFLICT",
                    "This Idempotency-Key was already used with a different request payload",
                ));
            }
            let status_raw: i16 = row.try_get_by_index(1).map_err(|err| {
                tracing::error!(error = %err, "failed to decode stored status_code");
                ApiError::internal("DB_ERROR", "Failed to read idempotency state")
            })?;
            let body_text: String = row.try_get_by_index(2).map_err(|err| {
                tracing::error!(error = %err, "failed to decode stored response_body");
                ApiError::internal("DB_ERROR", "Failed to read idempotency state")
            })?;
            let status = StatusCode::from_u16(status_raw as u16).map_err(|_| {
                ApiError::internal("DB_ERROR", "Stored idempotency status code is invalid")
            })?;
            let response_body: Value = serde_json::from_str(&body_text).map_err(|err| {
                tracing::error!(error = %err, "failed to parse stored response_body");
                ApiError::internal("DB_ERROR", "Stored idempotency response is invalid")
            })?;
            return Ok((status, response_body));
        }

        let (status, response_body) = op(&txn).await?;
        let status_code = i16::try_from(status.as_u16()).map_err(|_| {
            ApiError::internal("DB_ERROR", "HTTP status code cannot be stored")
        })?;
        let response_json = serde_json::to_string(&response_body).map_err(|err| {
            tracing::error!(error = %err, "failed to serialize idempotent response");
            ApiError::internal("SERIALIZATION_ERROR", "Failed to serialize response body")
        })?;

        txn.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "INSERT INTO idempotency_keys \
                (idempotency_key, user_id, endpoint, request_hash, status_code, response_body) \
             VALUES ($1, $2, $3, $4, $5, $6::jsonb)",
            [
                key.into(),
                user_id.into(),
                endpoint.into(),
                request_hash.into(),
                status_code.into(),
                response_json.into(),
            ],
        ))
        .await
        .map_err(|err| {
            tracing::error!(error = %err, "failed to insert idempotency record");
            ApiError::internal("DB_ERROR", "Failed to persist idempotency result")
        })?;

        txn.commit().await.map_err(|err| {
            tracing::error!(error = %err, "failed to commit idempotency transaction");
            ApiError::internal("DB_ERROR", "Failed to commit transaction")
        })?;

        Ok((status, response_body))
    }
}
