use axum::{
    Json,
    extract::{Query, rejection::QueryRejection},
    http::StatusCode,
    response::IntoResponse,
    routing::get,
};
use loco_rs::controller::Routes;
use serde::Deserialize;
use serde_json::json;

use crate::{common::error::ApiError, domain::locations::search_locations};

#[derive(Debug, Default, Deserialize)]
pub struct LocationsQuery {
    pub q: Option<String>,
}

pub async fn list_locations(
    query: Result<Query<LocationsQuery>, QueryRejection>,
) -> Result<impl IntoResponse, ApiError> {
    let Query(query) =
        query.map_err(|err| ApiError::bad_request("INVALID_REQUEST", err.body_text()))?;
    let locations = search_locations(query.q.as_deref());
    Ok((StatusCode::OK, Json(json!({ "locations": locations }))))
}

pub fn routes() -> Routes {
    Routes::new().add("/locations", get(list_locations))
}
