use std::path::Path;

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use chrono::{Duration, Utc};
use gogo_backend::{app::App, domain::simulator::promote_due_scheduled_rides};
use http_body_util::BodyExt;
use loco_rs::{boot::BootResult, config::Config, environment::Environment};
use migration::Migrator;
use sea_orm::{
    ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement,
};
use sea_orm_migration::MigratorTrait;
use serde_json::{Value, json};
use tower::ServiceExt;
use uuid::Uuid;

fn test_database_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://gogo:gogo@localhost:5432/gogo_test".to_string())
}

async fn ensure_migrated() {
    let mut lock_opts = ConnectOptions::new(test_database_url());
    lock_opts.max_connections(1);
    let lock_db = Database::connect(lock_opts)
        .await
        .expect("failed to connect to test database for migration lock");

    lock_db
        .execute_unprepared("SELECT pg_advisory_lock(88421001)")
        .await
        .expect("failed to acquire migration advisory lock");
    let migrate_res = Migrator::up(&lock_db, None).await;
    let _ = lock_db
        .execute_unprepared("SELECT pg_advisory_unlock(88421001)")
        .await;
    migrate_res.expect("failed to run migrations on test database");
}

async fn boot_test_app() -> BootResult {
    ensure_migrated().await;
    let config_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("config");
    let mut config = Config::from_folder(&Environment::Test, &config_dir)
        .expect("failed to load backend/config/test.yaml");
    config.settings = Some(json!({
        "enable_dev_otp": true,
        "dev_otp_code": "1234",
        "enable_simulator": true,
        "simulator_auto_advance_secs": 0,
    }));
    loco_rs::boot::create_app::<App, gogo_backend::app::Migrator>(
        loco_rs::boot::StartMode::ServerOnly,
        &Environment::Test,
        config,
    )
    .await
    .expect("failed to boot test app")
}

fn unique_phone() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let suffix = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 100_000_000;
    format!("+23480{suffix:08}")
}

async fn cleanup_user(db: &DatabaseConnection, user_id: Uuid, phone: &str) {
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM ride_reports WHERE reporter_user_id = $1 OR ride_id IN (SELECT id FROM rides WHERE rider_id = $1)",
            [user_id.into()],
        ))
        .await;
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM rides WHERE rider_id = $1",
            [user_id.into()],
        ))
        .await;
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM idempotency_keys WHERE user_id = $1",
            [user_id.into()],
        ))
        .await;
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM otp_codes WHERE identifier = $1",
            [phone.into()],
        ))
        .await;
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM users WHERE id = $1",
            [user_id.into()],
        ))
        .await;
}

async fn request_json(
    app: axum::Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    idem_key: Option<&str>,
    payload: Value,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    if let Some(key) = idem_key {
        builder = builder.header("idempotency-key", key);
    }
    let response = app
        .oneshot(
            builder
                .body(Body::from(serde_json::to_vec(&payload).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| panic!("expected JSON response, got: {}", String::from_utf8_lossy(&bytes)));
    (status, json)
}

async fn signup_phone(app: axum::Router, phone: &str) -> (String, Uuid) {
    let (req_status, _) = request_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/request",
        None,
        None,
        json!({ "channel": "phone", "identifier": phone }),
    )
    .await;
    assert_eq!(req_status, StatusCode::OK);
    let (verify_status, verify_json) = request_json(
        app,
        "POST",
        "/api/v1/auth/otp/verify",
        None,
        None,
        json!({ "channel": "phone", "identifier": phone, "code": "1234" }),
    )
    .await;
    assert_eq!(verify_status, StatusCode::OK);
    let token = verify_json["token"].as_str().unwrap().to_string();
    let user_id = Uuid::parse_str(verify_json["user"]["id"].as_str().unwrap()).unwrap();
    (token, user_id)
}

fn ride_payload(scheduled_for: Option<String>) -> Value {
    let mut obj = json!({
        "ride_type": "gogo_basic",
        "pickup_address": "4 Adeola Odeku St, Victoria Island",
        "pickup_lat": 6.4281,
        "pickup_lng": 3.4219,
        "destination_address": "University of Lagos, Yaba",
        "destination_lat": 6.5158,
        "destination_lng": 3.3898
    });
    if let Some(ts) = scheduled_for {
        obj["scheduled_for"] = json!(ts);
    }
    obj
}

#[tokio::test]
async fn schedule_edit_and_past_time_rejected() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let phone = unique_phone();
    let (token, user_id) = signup_phone(app.clone(), &phone).await;

    // Past or <5min schedule time rejected with 422.
    let (past_status, past_json) = request_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(Some((Utc::now() + Duration::minutes(2)).to_rfc3339())),
    )
    .await;
    assert_eq!(past_status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(past_json["error"]["code"], "INVALID_SCHEDULE_TIME");

    // Valid future schedule creates scheduled ride.
    let future = Utc::now() + Duration::hours(2);
    let (create_status, created) = request_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(Some(future.to_rfc3339())),
    )
    .await;
    assert_eq!(create_status, StatusCode::CREATED);
    assert_eq!(created["status"], "scheduled");
    let ride_id = created["id"].as_str().unwrap().to_string();
    let initial_fare = created["final_fare_kobo"].as_i64().unwrap();

    // PATCH updates destination and recomputes fare server-side.
    let (patch_status, patched) = request_json(
        app.clone(),
        "PATCH",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&token),
        None,
        json!({
            "destination_address": "iFitness, Fara Park, Lekki",
            "destination_lat": 6.4698,
            "destination_lng": 3.5852
        }),
    )
    .await;
    assert_eq!(patch_status, StatusCode::OK);
    assert_eq!(patched["destination_address"], "iFitness, Fara Park, Lekki");
    assert!(patched["final_fare_kobo"].as_i64().unwrap() > initial_fare);

    // PATCH rejects past time.
    let (bad_patch_status, bad_patch_json) = request_json(
        app,
        "PATCH",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&token),
        None,
        json!({
            "scheduled_for": (Utc::now() - Duration::minutes(10)).to_rfc3339()
        }),
    )
    .await;
    assert_eq!(bad_patch_status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(bad_patch_json["error"]["code"], "INVALID_SCHEDULE_TIME");

    cleanup_user(&db, user_id, &phone).await;
}

#[tokio::test]
async fn concurrent_edit_and_promotion_race() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let phone = unique_phone();
    let (token, user_id) = signup_phone(app.clone(), &phone).await;

    let future = Utc::now() + Duration::hours(1);
    let (create_status, created) = request_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(Some(future.to_rfc3339())),
    )
    .await;
    assert_eq!(create_status, StatusCode::CREATED);
    let ride_id = Uuid::parse_str(created["id"].as_str().unwrap()).unwrap();
    let initial_dest = created["destination_address"].as_str().unwrap().to_string();

    // Move scheduled_for to the past so promote_due_scheduled_rides picks it up.
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides SET scheduled_for = NOW() - INTERVAL '1 minute' WHERE id = $1",
        [ride_id.into()],
    ))
    .await
    .unwrap();

    let app_clone = app.clone();
    let token_clone = token.clone();
    let db_clone = db.clone();
    let patch_uri = format!("/api/v1/rides/{ride_id}");

    let (patch_res, promo_res) = tokio::join!(
        request_json(
            app_clone,
            "PATCH",
            &patch_uri,
            Some(&token_clone),
            None,
            json!({
                "destination_address": "iFitness, Fara Park, Lekki",
                "destination_lat": 6.4698,
                "destination_lng": 3.5852
            }),
        ),
        promote_due_scheduled_rides(&db_clone),
    );

    let (patch_status, patch_json) = patch_res;
    let _ = promo_res.expect("promotion should not error");

    let row = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT status, destination_address FROM rides WHERE id = $1",
            [ride_id.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    let final_status: String = row.try_get_by_index(0).unwrap();
    let final_dest: String = row.try_get_by_index(1).unwrap();

    if patch_status == StatusCode::CONFLICT {
        assert_eq!(patch_json["error"]["code"], "INVALID_STATE_TRANSITION");
        assert_eq!(final_status, "searching");
        assert_eq!(final_dest, initial_dest);
    } else {
        assert_eq!(patch_status, StatusCode::OK);
        assert_eq!(final_dest, "iFitness, Fara Park, Lekki");
        assert_eq!(final_status, "searching");
    }

    cleanup_user(&db, user_id, &phone).await;
}

#[tokio::test]
async fn scheduled_ride_does_not_block_active_booking() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let phone = unique_phone();
    let (token, user_id) = signup_phone(app.clone(), &phone).await;

    let (sched_status, sched_json) = request_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(Some((Utc::now() + Duration::hours(3)).to_rfc3339())),
    )
    .await;
    assert_eq!(sched_status, StatusCode::CREATED);
    assert_eq!(sched_json["status"], "scheduled");

    let (active_status, active_json) = request_json(
        app,
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(None),
    )
    .await;
    assert_eq!(active_status, StatusCode::CREATED);
    assert_eq!(active_json["status"], "searching");

    cleanup_user(&db, user_id, &phone).await;
}

#[tokio::test]
async fn report_allowed_for_owner_and_blocked_for_stranger() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();

    let phone_a = unique_phone();
    let phone_b = unique_phone();
    let (token_a, user_a) = signup_phone(app.clone(), &phone_a).await;
    let (token_b, user_b) = signup_phone(app.clone(), &phone_b).await;

    let (create_status, created) = request_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token_a),
        Some(&Uuid::new_v4().to_string()),
        ride_payload(None),
    )
    .await;
    assert_eq!(create_status, StatusCode::CREATED);
    let ride_id = created["id"].as_str().unwrap().to_string();

    // Owner submits report -> 201.
    let (ok_status, report) = request_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/report"),
        Some(&token_a),
        None,
        json!({
            "category": "incorrect_fare",
            "details": "Route looked longer than expected."
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::CREATED);
    assert_eq!(report["ride_id"], ride_id);
    assert_eq!(report["category"], "incorrect_fare");
    assert_eq!(report["details"], "Route looked longer than expected.");

    // Stranger gets 404.
    let (stranger_status, stranger_json) = request_json(
        app,
        "POST",
        &format!("/api/v1/rides/{ride_id}/report"),
        Some(&token_b),
        None,
        json!({
            "category": "other",
            "details": "Trying to report someone else's ride."
        }),
    )
    .await;
    assert_eq!(stranger_status, StatusCode::NOT_FOUND);
    assert_eq!(stranger_json["error"]["code"], "RIDE_NOT_FOUND");

    cleanup_user(&db, user_a, &phone_a).await;
    cleanup_user(&db, user_b, &phone_b).await;
}
