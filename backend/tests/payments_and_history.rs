use std::path::Path;

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use gogo_backend::{app::App, fixtures::seed::seed_all};
use http_body_util::BodyExt;
use loco_rs::{boot::BootResult, config::Config, environment::Environment};
use migration::Migrator;
use sea_orm::{
    ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement,
};
use sea_orm_migration::MigratorTrait;
use serde_json::{Value, json};
use tokio::task::JoinSet;
use tower::ServiceExt;
use uuid::Uuid;

fn test_database_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://gogo:gogo@localhost:5432/gogo_test".to_string())
}

async fn ensure_migrated_and_seeded() -> DatabaseConnection {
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
    let seed_res = if migrate_res.is_ok() {
        seed_all(&lock_db).await
    } else {
        Ok(())
    };
    let _ = lock_db
        .execute_unprepared("SELECT pg_advisory_unlock(88421001)")
        .await;
    migrate_res.expect("failed to run migrations on test database");
    seed_res.expect("failed to seed test database");

    Database::connect(test_database_url())
        .await
        .expect("failed to connect to test database")
}

async fn boot_test_app() -> BootResult {
    let _ = ensure_migrated_and_seeded().await;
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
    format!("+23481{suffix:08}")
}

async fn send_json(
    app: Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    idempotency_key: Option<&str>,
    payload: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    if let Some(key) = idempotency_key {
        builder = builder.header("idempotency-key", key);
    }
    let body = match payload {
        Some(value) => {
            builder = builder.header("content-type", "application/json");
            Body::from(serde_json::to_vec(&value).unwrap())
        }
        None => Body::empty(),
    };
    let response = app
        .oneshot(builder.body(body).unwrap())
        .await
        .expect("router call failed");
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| {
        panic!(
            "expected JSON response for {method} {uri} (status {status}), got: {}",
            String::from_utf8_lossy(&bytes)
        )
    });
    (status, json)
}

async fn send_raw_json(
    app: Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    idempotency_key: Option<&str>,
    raw_body: &'static str,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    if let Some(key) = idempotency_key {
        builder = builder.header("idempotency-key", key);
    }
    let response = app
        .oneshot(builder.body(Body::from(raw_body)).unwrap())
        .await
        .expect("router call failed");
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or_else(|_| {
        panic!(
            "expected JSON response for {method} {uri} (status {status}), got: {}",
            String::from_utf8_lossy(&bytes)
        )
    });
    (status, json)
}

async fn signup_rider(app: &Router) -> (Uuid, String, String) {
    let phone = unique_phone();
    let (req_status, _) = send_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/request",
        None,
        None,
        Some(json!({ "channel": "phone", "identifier": phone })),
    )
    .await;
    assert_eq!(req_status, StatusCode::OK);

    let (verify_status, verify_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/verify",
        None,
        None,
        Some(json!({ "channel": "phone", "identifier": phone, "code": "1234" })),
    )
    .await;
    assert_eq!(verify_status, StatusCode::OK);

    let user_id = Uuid::parse_str(verify_json["user"]["id"].as_str().unwrap()).unwrap();
    let token = verify_json["token"].as_str().unwrap().to_string();
    (user_id, phone, token)
}

async fn cleanup_users(db: &DatabaseConnection, users: &[(Uuid, String)]) {
    for (user_id, phone) in users {
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM payments WHERE payer_user_id = $1",
                [(*user_id).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM ride_shares WHERE owner_user_id = $1 OR corider_user_id = $1",
                [(*user_id).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM rides WHERE rider_id = $1",
                [(*user_id).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM idempotency_keys WHERE user_id = $1",
                [(*user_id).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM otp_codes WHERE identifier = $1",
                [phone.clone().into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM users WHERE id = $1",
                [(*user_id).into()],
            ))
            .await;
    }
}

fn yaba_to_lekki_payload(ride_type: &str) -> Value {
    json!({
        "ride_type": ride_type,
        "pickup_address": "University of Lagos, Yaba",
        "pickup_lat": 6.5158,
        "pickup_lng": 3.3898,
        "destination_address": "iFitness, Fara Park, Lekki",
        "destination_lat": 6.4698,
        "destination_lng": 3.6001
    })
}

async fn acquire_driver_test_lock() -> DatabaseConnection {
    let mut opts = ConnectOptions::new(test_database_url());
    opts.max_connections(1);
    let conn = Database::connect(opts)
        .await
        .expect("failed to open driver lock connection");
    conn.execute_unprepared("SELECT pg_advisory_lock(88422001)")
        .await
        .expect("failed to acquire driver test advisory lock");
    conn
}

async fn release_driver_test_lock(lock_conn: &DatabaseConnection) {
    let _ = lock_conn
        .execute_unprepared("SELECT pg_advisory_unlock(88422001)")
        .await;
}

async fn create_finished_ride(app: &Router, token: &str) -> Value {
    let lock_conn = acquire_driver_test_lock().await;
    let (create_status, ride_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(token),
        Some(&format!("create-fin-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    if create_status != StatusCode::CREATED {
        release_driver_test_lock(&lock_conn).await;
        panic!("create ride failed with {create_status}: {ride_json}");
    }
    let ride_id = ride_json["id"].as_str().unwrap().to_string();

    let mut latest = ride_json;
    for expected in ["driver_on_the_way", "arrived", "on_trip", "finished"] {
        let (adv_status, adv_json) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/dev/rides/{ride_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        if adv_status != StatusCode::OK || adv_json["status"] != expected {
            release_driver_test_lock(&lock_conn).await;
            panic!("advance to {expected} failed ({adv_status}): {adv_json}");
        }
        latest = adv_json;
    }
    release_driver_test_lock(&lock_conn).await;
    latest
}

#[tokio::test]
async fn pay_finished_ride_uses_server_fare_and_ignores_client_amount() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let (other_uid, other_phone, other_token) = signup_rider(&app).await;

    let ride = create_finished_ride(&app, &token).await;
    let ride_id = ride["id"].as_str().unwrap();
    let ride_uuid = Uuid::parse_str(ride_id).unwrap();
    let server_fare_kobo = ride["final_fare_kobo"].as_i64().unwrap();
    assert!(server_fare_kobo > 1);

    // Missing Idempotency-Key returns 400 JSON error envelope.
    let (missing_key_status, missing_key_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        None,
        Some(json!({ "method": "card" })),
    )
    .await;
    assert_eq!(missing_key_status, StatusCode::BAD_REQUEST);
    assert_eq!(missing_key_json["error"]["code"], "MISSING_IDEMPOTENCY_KEY");

    // Non-owner cannot pay another user's ride.
    let (other_status, other_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&other_token),
        Some(&format!("other-pay-{}", Uuid::new_v4())),
        Some(json!({ "method": "card" })),
    )
    .await;
    assert_eq!(other_status, StatusCode::NOT_FOUND);
    assert_eq!(other_json["error"]["code"], "RIDE_NOT_FOUND");

    // Owner pays with spoofed client amount_kobo = 1 -> server charges ride.final_fare_kobo.
    let (pay_status, pay_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        Some(&format!("pay-ok-{}", Uuid::new_v4())),
        Some(json!({ "method": "card", "amount_kobo": 1, "amount": 1 })),
    )
    .await;
    assert_eq!(pay_status, StatusCode::OK, "unexpected pay response: {pay_json}");
    assert_eq!(pay_json["payment"]["amount_kobo"].as_i64(), Some(server_fare_kobo));
    assert_eq!(pay_json["payment"]["method"], "card");
    assert_eq!(pay_json["payment"]["status"], "succeeded");
    assert_eq!(pay_json["payment"]["ride_id"], ride_id);
    assert_eq!(pay_json["payment"]["payer_user_id"], uid.to_string());
    let reference = pay_json["payment"]["reference"].as_str().unwrap();
    assert!(
        reference.starts_with("GOGO-") && reference.len() > 5,
        "expected GOGO-<short_uuid> reference, got {reference}"
    );
    assert_eq!(pay_json["ride"]["payment_status"], "paid");

    let payment_row = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT amount_kobo, method, status, reference FROM payments WHERE ride_id = $1",
            [ride_uuid.into()],
        ))
        .await
        .unwrap()
        .expect("payment row should exist");
    assert_eq!(payment_row.try_get_by_index::<i64>(0).unwrap(), server_fare_kobo);
    assert_eq!(payment_row.try_get_by_index::<String>(1).unwrap(), "card");
    assert_eq!(payment_row.try_get_by_index::<String>(2).unwrap(), "succeeded");
    assert_eq!(payment_row.try_get_by_index::<String>(3).unwrap(), reference);

    let ride_payment_status: String = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT payment_status FROM rides WHERE id = $1",
            [ride_uuid.into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(ride_payment_status, "paid");

    cleanup_users(&db, &[(uid, phone), (other_uid, other_phone)]).await;
}

#[tokio::test]
async fn pay_concurrent_duplicate_idempotency_key_creates_one_payment() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let ride = create_finished_ride(&app, &token).await;
    let ride_id = ride["id"].as_str().unwrap().to_string();
    let ride_uuid = Uuid::parse_str(&ride_id).unwrap();
    let idem_key = format!("pay-conc-{}", Uuid::new_v4());

    let mut set = JoinSet::new();
    for _ in 0..5 {
        let app_clone = app.clone();
        let ride_id_clone = ride_id.clone();
        let token_clone = token.clone();
        let key_clone = idem_key.clone();
        set.spawn(async move {
            send_json(
                app_clone,
                "POST",
                &format!("/api/v1/rides/{ride_id_clone}/pay"),
                Some(&token_clone),
                Some(&key_clone),
                Some(json!({ "method": "bank_transfer" })),
            )
            .await
        });
    }

    let mut responses = Vec::with_capacity(5);
    while let Some(joined) = set.join_next().await {
        let (status, body) = joined.expect("concurrent pay task panicked");
        assert_eq!(status, StatusCode::OK, "unexpected response: {body}");
        responses.push(body);
    }

    assert_eq!(responses.len(), 5);
    for resp in &responses[1..] {
        assert_eq!(resp, &responses[0]);
    }

    let payment_count: i64 = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM payments WHERE ride_id = $1",
            [ride_uuid.into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(payment_count, 1);

    cleanup_users(&db, &[(uid, phone)]).await;
}

#[tokio::test]
async fn pay_mismatched_idempotency_key_returns_409() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let ride = create_finished_ride(&app, &token).await;
    let ride_id = ride["id"].as_str().unwrap();
    let idem_key = format!("pay-mismatch-{}", Uuid::new_v4());

    let (first_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        Some(&idem_key),
        Some(json!({ "method": "card" })),
    )
    .await;
    assert_eq!(first_status, StatusCode::OK);

    let (second_status, second_json) = send_json(
        app,
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        Some(&idem_key),
        Some(json!({ "method": "cash" })),
    )
    .await;
    assert_eq!(second_status, StatusCode::CONFLICT);
    assert_eq!(second_json["error"]["code"], "IDEMPOTENCY_KEY_CONFLICT");

    cleanup_users(&db, &[(uid, phone)]).await;
}

#[tokio::test]
async fn pay_twice_with_new_key_returns_409() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let ride = create_finished_ride(&app, &token).await;
    let ride_id = ride["id"].as_str().unwrap();

    let (first_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        Some(&format!("pay-first-{}", Uuid::new_v4())),
        Some(json!({ "method": "ussd" })),
    )
    .await;
    assert_eq!(first_status, StatusCode::OK);

    let (second_status, second_json) = send_json(
        app,
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&token),
        Some(&format!("pay-second-{}", Uuid::new_v4())),
        Some(json!({ "method": "card" })),
    )
    .await;
    assert_eq!(second_status, StatusCode::CONFLICT);
    assert_eq!(second_json["error"]["code"], "ALREADY_PAID");

    cleanup_users(&db, &[(uid, phone)]).await;
}

#[tokio::test]
async fn pay_cancelled_or_unfinished_ride_returns_409() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let lock_conn = acquire_driver_test_lock().await;

    // Ride 1: advance to on_trip -> pay must return 409 INVALID_STATE_TRANSITION.
    let (c1, r1) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&format!("pay-ontrip-create-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    assert_eq!(c1, StatusCode::CREATED);
    let r1_id = r1["id"].as_str().unwrap();

    for expected in ["driver_on_the_way", "arrived", "on_trip"] {
        let (adv_s, adv_j) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/dev/rides/{r1_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(adv_s, StatusCode::OK);
        assert_eq!(adv_j["status"], expected);
    }

    let (ontrip_pay_s, ontrip_pay_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{r1_id}/pay"),
        Some(&token),
        Some(&format!("pay-ontrip-{}", Uuid::new_v4())),
        Some(json!({ "method": "cash" })),
    )
    .await;
    assert_eq!(ontrip_pay_s, StatusCode::CONFLICT);
    assert_eq!(ontrip_pay_j["error"]["code"], "INVALID_STATE_TRANSITION");

    // Cancel ride 1 -> pay cancelled ride must also return 409 INVALID_STATE_TRANSITION.
    let (cancel_s, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{r1_id}/cancel"),
        Some(&token),
        None,
        None,
    )
    .await;
    assert_eq!(cancel_s, StatusCode::OK);

    let (cancel_pay_s, cancel_pay_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{r1_id}/pay"),
        Some(&token),
        Some(&format!("pay-cancelled-{}", Uuid::new_v4())),
        Some(json!({ "method": "cash" })),
    )
    .await;
    assert_eq!(cancel_pay_s, StatusCode::CONFLICT);
    assert_eq!(cancel_pay_j["error"]["code"], "INVALID_STATE_TRANSITION");

    // Malformed JSON body returns JSON error envelope (not plain text).
    let (bad_s, bad_j) = send_raw_json(
        app,
        "POST",
        &format!("/api/v1/rides/{r1_id}/pay"),
        Some(&token),
        Some(&format!("pay-badjson-{}", Uuid::new_v4())),
        "{not-json",
    )
    .await;
    assert_eq!(bad_s, StatusCode::BAD_REQUEST);
    assert_eq!(bad_j["error"]["code"], "INVALID_REQUEST");

    release_driver_test_lock(&lock_conn).await;
    cleanup_users(&db, &[(uid, phone)]).await;
}

#[tokio::test]
async fn rate_only_allowed_when_finished_and_in_range() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid, phone, token) = signup_rider(&app).await;
    let (other_uid, other_phone, other_token) = signup_rider(&app).await;
    let lock_conn = acquire_driver_test_lock().await;

    // Create a ride and advance to on_trip.
    let (create_s, ride_j) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&format!("rate-create-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    assert_eq!(create_s, StatusCode::CREATED);
    let ride_id = ride_j["id"].as_str().unwrap();

    for expected in ["driver_on_the_way", "arrived", "on_trip"] {
        let (adv_s, adv_j) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/dev/rides/{ride_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(adv_s, StatusCode::OK);
        assert_eq!(adv_j["status"], expected);
    }

    // Rating on_trip with valid value -> 409 INVALID_STATE_TRANSITION.
    let (ontrip_rate_s, ontrip_rate_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&token),
        None,
        Some(json!({ "rating": 5 })),
    )
    .await;
    assert_eq!(ontrip_rate_s, StatusCode::CONFLICT);
    assert_eq!(ontrip_rate_j["error"]["code"], "INVALID_STATE_TRANSITION");

    // Finish the ride.
    let (fin_s, fin_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/dev/rides/{ride_id}/advance"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(fin_s, StatusCode::OK);
    assert_eq!(fin_j["status"], "finished");

    // Rating out of range (6 and 0) -> 422 INVALID_RATING.
    let (high_s, high_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&token),
        None,
        Some(json!({ "rating": 6 })),
    )
    .await;
    assert_eq!(high_s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(high_j["error"]["code"], "INVALID_RATING");

    let (low_s, low_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&token),
        None,
        Some(json!({ "rating": 0 })),
    )
    .await;
    assert_eq!(low_s, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(low_j["error"]["code"], "INVALID_RATING");

    // Malformed JSON returns JSON error envelope.
    let (bad_s, bad_j) = send_raw_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&token),
        None,
        "{bad-json",
    )
    .await;
    assert_eq!(bad_s, StatusCode::BAD_REQUEST);
    assert_eq!(bad_j["error"]["code"], "INVALID_REQUEST");

    // Non-owner cannot rate another user's ride.
    let (other_s, other_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&other_token),
        None,
        Some(json!({ "rating": 5 })),
    )
    .await;
    assert_eq!(other_s, StatusCode::NOT_FOUND);
    assert_eq!(other_j["error"]["code"], "RIDE_NOT_FOUND");

    // Rating 5 with comment persists and is returned on RideDto and GET /rides/:id.
    let (ok_s, ok_j) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/rate"),
        Some(&token),
        None,
        Some(json!({ "rating": 5, "comment": "  Smooth drive!  " })),
    )
    .await;
    assert_eq!(ok_s, StatusCode::OK, "unexpected rate response: {ok_j}");
    assert_eq!(ok_j["rating"].as_i64(), Some(5));
    assert_eq!(ok_j["rating_comment"], "Smooth drive!");

    let (get_s, get_j) = send_json(
        app,
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&token),
        None,
        None,
    )
    .await;
    assert_eq!(get_s, StatusCode::OK);
    assert_eq!(get_j["rating"].as_i64(), Some(5));
    assert_eq!(get_j["rating_comment"], "Smooth drive!");

    release_driver_test_lock(&lock_conn).await;
    cleanup_users(&db, &[(uid, phone), (other_uid, other_phone)]).await;
}

#[tokio::test]
async fn my_rides_scope_filters_accurately() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid_a, phone_a, token_a) = signup_rider(&app).await;
    let (uid_b, phone_b, token_b) = signup_rider(&app).await;

    // Rider A: finished ride (older), cancelled ride (newer), scheduled ride, active ride.
    let finished_a = create_finished_ride(&app, &token_a).await;
    let finished_a_id = finished_a["id"].as_str().unwrap().to_string();
    let finished_a_uuid = Uuid::parse_str(&finished_a_id).unwrap();

    let (cancel_create_s, cancel_create_j) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token_a),
        Some(&format!("hist-cancel-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    assert_eq!(cancel_create_s, StatusCode::CREATED);
    let cancelled_a_id = cancel_create_j["id"].as_str().unwrap().to_string();
    let (cancel_s, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{cancelled_a_id}/cancel"),
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(cancel_s, StatusCode::OK);

    let mut sched_payload = yaba_to_lekki_payload("gogo_luxury");
    sched_payload["scheduled_for"] =
        json!((chrono::Utc::now() + chrono::Duration::hours(3)).to_rfc3339());
    let (sched_s, sched_j) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token_a),
        Some(&format!("hist-sched-{}", Uuid::new_v4())),
        Some(sched_payload),
    )
    .await;
    assert_eq!(sched_s, StatusCode::CREATED);
    let scheduled_a_id = sched_j["id"].as_str().unwrap().to_string();

    let (active_s, active_j) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token_a),
        Some(&format!("hist-active-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_share")),
    )
    .await;
    assert_eq!(active_s, StatusCode::CREATED);
    let active_a_id = active_j["id"].as_str().unwrap().to_string();

    // Ensure finished_a has an older created_at than cancelled_a for deterministic newest-first check.
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides SET created_at = NOW() - INTERVAL '1 hour' WHERE id = $1",
        [finished_a_uuid.into()],
    ))
    .await
    .unwrap();

    // Rider B: finished ride that Rider A accepted as a shared co-rider, plus a private finished ride.
    let shared_b = create_finished_ride(&app, &token_b).await;
    let shared_b_id = shared_b["id"].as_str().unwrap().to_string();
    let shared_b_uuid = Uuid::parse_str(&shared_b_id).unwrap();
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO ride_shares (id, ride_id, owner_user_id, corider_user_id, initiated_by, corider_pickup_address, corider_destination_address, status) \
         VALUES ($1, $2, $3, $4, 'owner_invite', 'Yaba', 'Lekki', 'accepted')",
        [
            Uuid::new_v4().into(),
            shared_b_uuid.into(),
            uid_b.into(),
            uid_a.into(),
        ],
    ))
    .await
    .unwrap();
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides SET created_at = NOW() - INTERVAL '30 minutes' WHERE id = $1",
        [shared_b_uuid.into()],
    ))
    .await
    .unwrap();

    let private_b = create_finished_ride(&app, &token_b).await;
    let private_b_id = private_b["id"].as_str().unwrap().to_string();

    // scope=history for Rider A returns [cancelled_a, shared_b, finished_a] newest first, never private_b/active/scheduled.
    let (hist_s, hist_j) = send_json(
        app.clone(),
        "GET",
        "/api/v1/rides?scope=history",
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(hist_s, StatusCode::OK);
    let hist_ids: Vec<&str> = hist_j["rides"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["id"].as_str().unwrap())
        .collect();
    assert_eq!(
        hist_ids,
        vec![
            cancelled_a_id.as_str(),
            shared_b_id.as_str(),
            finished_a_id.as_str()
        ]
    );
    assert!(!hist_ids.contains(&private_b_id.as_str()));

    // scope=active for Rider A returns only active_a.
    let (act_s, act_j) = send_json(
        app.clone(),
        "GET",
        "/api/v1/rides?scope=active",
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(act_s, StatusCode::OK);
    let act_ids: Vec<&str> = act_j["rides"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["id"].as_str().unwrap())
        .collect();
    assert_eq!(act_ids, vec![active_a_id.as_str()]);

    // scope=scheduled for Rider A returns only scheduled_a.
    let (sch_s, sch_j) = send_json(
        app.clone(),
        "GET",
        "/api/v1/rides?scope=scheduled",
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(sch_s, StatusCode::OK);
    let sch_ids: Vec<&str> = sch_j["rides"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["id"].as_str().unwrap())
        .collect();
    assert_eq!(sch_ids, vec![scheduled_a_id.as_str()]);

    // scope=history for Rider B returns both B's finished rides and none of A's.
    let (hist_b_s, hist_b_j) = send_json(
        app,
        "GET",
        "/api/v1/rides?scope=history",
        Some(&token_b),
        None,
        None,
    )
    .await;
    assert_eq!(hist_b_s, StatusCode::OK);
    let hist_b_ids: Vec<&str> = hist_b_j["rides"]
        .as_array()
        .unwrap()
        .iter()
        .map(|r| r["id"].as_str().unwrap())
        .collect();
    assert_eq!(hist_b_ids.len(), 2);
    assert!(hist_b_ids.contains(&private_b_id.as_str()));
    assert!(hist_b_ids.contains(&shared_b_id.as_str()));
    assert!(!hist_b_ids.contains(&finished_a_id.as_str()));
    assert!(!hist_b_ids.contains(&cancelled_a_id.as_str()));

    cleanup_users(&db, &[(uid_a, phone_a), (uid_b, phone_b)]).await;
}
