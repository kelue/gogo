use axum::{Json, extract::Query, http::StatusCode, response::IntoResponse, routing::get};
use loco_rs::controller::Routes;
use serde::Deserialize;
use serde_json::json;

use crate::domain::locations::search_locations;

#[derive(Debug, Default, Deserialize)]
pub struct LocationsQuery {
    pub q: Option<String>,
}

pub async fn list_locations(Query(query): Query<LocationsQuery>) -> impl IntoResponse {
    let locations = search_locations(query.q.as_deref());
    (StatusCode::OK, Json(json!({ "locations": locations })))
}

pub fn routes() -> Routes {
    Routes::new().add("/locations", get(list_locations))
}
