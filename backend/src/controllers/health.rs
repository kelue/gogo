use axum::{Json, extract::State, http::StatusCode, response::IntoResponse, routing::get};
use loco_rs::{app::AppContext, controller::Routes};
use sea_orm::{ConnectionTrait, DbBackend, Statement};
use serde_json::json;

use crate::common::error::ApiError;

pub async fn health(State(ctx): State<AppContext>) -> Result<impl IntoResponse, ApiError> {
    let stmt = Statement::from_string(DbBackend::Postgres, "SELECT 1".to_owned());
    ctx.db.execute_raw(stmt).await.map_err(|err| {
        tracing::error!(error = %err, "database health check failed");
        ApiError::internal("DB_UNAVAILABLE", "Database connection failed")
    })?;

    Ok((
        StatusCode::OK,
        Json(json!({
            "status": "ok",
            "db": "connected"
        })),
    ))
}

pub fn routes() -> Routes {
    Routes::new().add("/health", get(health))
}
