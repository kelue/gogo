use std::path::Path;

use axum::{
    body::Body,
    http::{Request, StatusCode},
    response::IntoResponse,
};
use gogo_backend::{app::App, common::error::ApiError};
use http_body_util::BodyExt;
use loco_rs::{boot::BootResult, config::Config, environment::Environment};
use serde_json::Value;
use tower::ServiceExt;

async fn boot_test_app() -> loco_rs::Result<BootResult> {
    let config_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("config");
    let config = Config::from_folder(&Environment::Test, &config_dir)
        .expect("failed to load backend/config/test.yaml");
    loco_rs::boot::create_app::<App, gogo_backend::app::Migrator>(
        loco_rs::boot::StartMode::ServerOnly,
        &Environment::Test,
        config,
    )
    .await
}

#[tokio::test]
async fn health_returns_ok_and_api_error_envelope() {
    let boot = boot_test_app().await.expect("failed to boot test app");
    let app = boot.router.expect("router should be built in ServerOnly mode");

    // 1. GET /api/v1/health -> 200 { "status": "ok", "db": "connected" }
    let response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body).unwrap();
    assert_eq!(json["status"], "ok");
    assert_eq!(json["db"], "connected");

    // 2. ApiError::conflict("TEST_CODE", "boom") -> 409 envelope
    let err_response = ApiError::conflict("TEST_CODE", "boom").into_response();
    assert_eq!(err_response.status(), StatusCode::CONFLICT);
    let err_body = err_response.into_body().collect().await.unwrap().to_bytes();
    let err_json: Value = serde_json::from_slice(&err_body).unwrap();
    assert_eq!(
        err_json,
        serde_json::json!({
            "error": {
                "code": "TEST_CODE",
                "message": "boom"
            }
        })
    );

    // 3. ApiError::conflict_with_data includes extra payload fields
    let extra_response = ApiError::conflict_with_data(
        "ACTIVE_RIDE_EXISTS",
        "Rider already has an active ride",
        serde_json::json!({ "active_ride_id": "ride-123" }),
    )
    .into_response();
    assert_eq!(extra_response.status(), StatusCode::CONFLICT);
    let extra_body = extra_response.into_body().collect().await.unwrap().to_bytes();
    let extra_json: Value = serde_json::from_slice(&extra_body).unwrap();
    assert_eq!(extra_json["error"]["code"], "ACTIVE_RIDE_EXISTS");
    assert_eq!(extra_json["error"]["message"], "Rider already has an active ride");
    assert_eq!(extra_json["error"]["active_ride_id"], "ride-123");

    // 4. Unknown route returns 404 with standard error envelope
    let not_found_response = app
        .clone()
        .oneshot(
            Request::builder()
                .uri("/api/v1/does-not-exist")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(not_found_response.status(), StatusCode::NOT_FOUND);
    let nf_body = not_found_response.into_body().collect().await.unwrap().to_bytes();
    let nf_json: Value = serde_json::from_slice(&nf_body).unwrap();
    assert_eq!(nf_json["error"]["code"], "NOT_FOUND");
    assert!(nf_json["error"]["message"].is_string());

    // 5. Wrong HTTP method on known route returns 405 with standard error envelope
    let method_not_allowed_response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/health")
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(method_not_allowed_response.status(), StatusCode::METHOD_NOT_ALLOWED);
    let mna_body = method_not_allowed_response
        .into_body()
        .collect()
        .await
        .unwrap()
        .to_bytes();
    let mna_json: Value = serde_json::from_slice(&mna_body).unwrap();
    assert_eq!(mna_json["error"]["code"], "METHOD_NOT_ALLOWED");
    assert!(mna_json["error"]["message"].is_string());
}
