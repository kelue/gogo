use std::{
    path::Path,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    time::Duration,
};

use axum::{
    body::Body,
    http::{HeaderMap, HeaderValue, Request, StatusCode},
};
use gogo_backend::{
    app::App,
    common::{
        auth::{hash_otp_code, normalize_phone},
        error::ApiError,
        idempotency::{IdempotencyService, extract_idempotency_key},
    },
};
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
use tracing::{
    Event, Subscriber,
    field::{Field, Visit},
};
use tracing_subscriber::{Layer, layer::Context as LayerContext, prelude::*};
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

async fn setup_db() -> DatabaseConnection {
    ensure_migrated().await;
    Database::connect(test_database_url())
        .await
        .expect("failed to connect to test database")
}

async fn boot_test_app_with_dev_otp(enable_dev_otp: bool, dev_otp_code: &str) -> BootResult {
    ensure_migrated().await;
    let config_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("config");
    let mut config = Config::from_folder(&Environment::Test, &config_dir)
        .expect("failed to load backend/config/test.yaml");
    config.settings = Some(json!({
        "enable_dev_otp": enable_dev_otp,
        "dev_otp_code": dev_otp_code,
    }));
    loco_rs::boot::create_app::<App, gogo_backend::app::Migrator>(
        loco_rs::boot::StartMode::ServerOnly,
        &Environment::Test,
        config,
    )
    .await
    .expect("failed to boot test app")
}

fn unique_nigerian_local_and_e164() -> (String, String) {
    let bytes = Uuid::new_v4().into_bytes();
    let suffix = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 100_000_000;
    let local = format!("080{suffix:08}");
    let e164 = format!("+23480{suffix:08}");
    (local, e164)
}

async fn cleanup_identifier(db: &DatabaseConnection, identifier: &str) {
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM otp_codes WHERE identifier = $1",
            [identifier.into()],
        ))
        .await;
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM users WHERE phone = $1 OR email = $1",
            [identifier.into()],
        ))
        .await;
}

async fn cleanup_idempotency(db: &DatabaseConnection, user_id: Uuid, key: &str) {
    let _ = db
        .execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "DELETE FROM idempotency_keys WHERE user_id = $1::uuid AND idempotency_key = $2",
            [user_id.to_string().into(), key.into()],
        ))
        .await;
}

async fn post_json(
    app: axum::Router,
    uri: &str,
    payload: Value,
) -> (StatusCode, Value) {
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri(uri)
                .header("content-type", "application/json")
                .body(Body::from(serde_json::to_vec(&payload).unwrap()))
                .unwrap(),
        )
        .await
        .unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body)
        .unwrap_or_else(|_| panic!("expected JSON response, got: {}", String::from_utf8_lossy(&body)));
    (status, json)
}

async fn get_with_bearer(
    app: axum::Router,
    uri: &str,
    token: Option<&str>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method("GET").uri(uri);
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    let response = app.oneshot(builder.body(Body::empty()).unwrap()).await.unwrap();
    let status = response.status();
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body)
        .unwrap_or_else(|_| panic!("expected JSON response, got: {}", String::from_utf8_lossy(&body)));
    (status, json)
}

#[derive(Default)]
struct OtpVisitor {
    message: Option<String>,
    identifier: Option<String>,
    code: Option<String>,
}

impl Visit for OtpVisitor {
    fn record_str(&mut self, field: &Field, value: &str) {
        match field.name() {
            "message" => self.message = Some(value.to_string()),
            "identifier" => self.identifier = Some(value.to_string()),
            "code" => self.code = Some(value.to_string()),
            _ => {}
        }
    }

    fn record_debug(&mut self, field: &Field, value: &dyn std::fmt::Debug) {
        let formatted = format!("{value:?}");
        let unquoted = formatted.trim_matches('"').to_string();
        match field.name() {
            "message" => self.message = Some(unquoted),
            "identifier" => self.identifier = Some(unquoted),
            "code" => self.code = Some(unquoted),
            _ => {}
        }
    }
}

#[derive(Clone, Default)]
struct OtpCaptureLayer {
    captured: Arc<Mutex<Vec<(String, String)>>>,
}

impl<S: Subscriber> Layer<S> for OtpCaptureLayer {
    fn on_event(&self, event: &Event<'_>, _ctx: LayerContext<'_, S>) {
        let mut visitor = OtpVisitor::default();
        event.record(&mut visitor);
        if visitor.message.as_deref() == Some("generated dev OTP")
            && let (Some(identifier), Some(code)) = (visitor.identifier, visitor.code)
        {
            self.captured.lock().unwrap().push((identifier, code));
        }
    }
}

static GLOBAL_OTP_CAPTURE: std::sync::OnceLock<OtpCaptureLayer> = std::sync::OnceLock::new();

fn global_otp_capture() -> &'static OtpCaptureLayer {
    GLOBAL_OTP_CAPTURE.get_or_init(|| {
        let layer = OtpCaptureLayer::default();
        let subscriber = tracing_subscriber::registry().with(layer.clone());
        let _ = tracing::subscriber::set_global_default(subscriber);
        layer
    })
}

async fn request_otp_capturing_code(
    app: axum::Router,
    channel: &str,
    identifier: &str,
    expected_normalized: &str,
) -> ((StatusCode, Value), Option<String>) {
    let layer = global_otp_capture();
    let res = post_json(
        app,
        "/api/v1/auth/otp/request",
        json!({ "channel": channel, "identifier": identifier }),
    )
    .await;

    let code = layer
        .captured
        .lock()
        .unwrap()
        .iter()
        .rev()
        .find(|(id, _)| id == expected_normalized)
        .map(|(_, code)| code.clone());
    (res, code)
}

#[tokio::test]
async fn international_phone_otp_signup_and_get_me() {
    let boot = boot_test_app_with_dev_otp(true, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();

    let bytes = Uuid::new_v4().into_bytes();
    let suffix = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 1_000_000;
    let e164_phone = format!("+447700{suffix:06}");

    let ((req_status, req_json), logged_code) =
        request_otp_capturing_code(app.clone(), "phone", &e164_phone, &e164_phone).await;
    assert_eq!(req_status, StatusCode::OK);
    assert_eq!(req_json["message"], "OTP sent.");

    let code = logged_code.expect("expected generated dev OTP to be logged via tracing");
    let (verify_status, verify_json) = post_json(
        app.clone(),
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": code }),
    )
    .await;
    assert_eq!(verify_status, StatusCode::OK);
    assert_eq!(verify_json["user"]["phone"], e164_phone);
    let token = verify_json["token"]
        .as_str()
        .expect("token should be a string")
        .to_string();

    let (me_status, me_json) = get_with_bearer(app, "/api/v1/me", Some(&token)).await;
    assert_eq!(me_status, StatusCode::OK);
    assert_eq!(me_json["phone"], e164_phone);

    cleanup_identifier(&db, &e164_phone).await;
}

#[tokio::test]
async fn phone_otp_signup_and_get_me() {
    let boot = boot_test_app_with_dev_otp(true, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();

    let (local_phone, e164_phone) = unique_nigerian_local_and_e164();
    assert_eq!(normalize_phone(&local_phone).unwrap(), e164_phone);
    assert_eq!(normalize_phone(&e164_phone).unwrap(), e164_phone);
    assert_eq!(
        normalize_phone(&format!("+234 {} {}", &e164_phone[4..7], &e164_phone[7..])).unwrap(),
        e164_phone
    );
    assert!(normalize_phone("12345").is_err());

    // 1. Request OTP using local 080... format; capture logged random OTP code.
    let ((req_status, req_json), logged_code) =
        request_otp_capturing_code(app.clone(), "phone", &local_phone, &e164_phone).await;
    assert_eq!(req_status, StatusCode::OK);
    assert_eq!(req_json["message"], "OTP sent.");
    assert_eq!(req_json["expires_in_seconds"], 300);

    let code = logged_code.expect("expected generated dev OTP to be logged via tracing");
    assert_eq!(code.len(), 4);
    assert!(code.chars().all(|c| c.is_ascii_digit()));

    // Verify plaintext OTP is never stored in DB.
    let stored_hash: String = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT code_hash FROM otp_codes WHERE identifier = $1 ORDER BY created_at DESC LIMIT 1",
            [e164_phone.clone().into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(stored_hash.len(), 64);
    assert_ne!(stored_hash, code);

    // 2. Verify with captured OTP -> receives JWT + user + is_new_user: true.
    let (verify_status, verify_json) = post_json(
        app.clone(),
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": local_phone, "code": code }),
    )
    .await;
    assert_eq!(verify_status, StatusCode::OK);
    assert_eq!(verify_json["is_new_user"], true);
    assert_eq!(verify_json["user"]["phone"], e164_phone);
    assert!(verify_json["user"].get("password_hash").is_none());
    let token = verify_json["token"]
        .as_str()
        .expect("token should be a string")
        .to_string();
    assert_eq!(token.split('.').count(), 3);

    // 3. GET /api/v1/me returns user without password_hash.
    let (me_status, me_json) = get_with_bearer(app.clone(), "/api/v1/me", Some(&token)).await;
    assert_eq!(me_status, StatusCode::OK);
    assert_eq!(me_json["id"], verify_json["user"]["id"]);
    assert_eq!(me_json["phone"], e164_phone);
    assert_eq!(me_json["default_payment_method"], "cash");
    assert!(me_json.get("password_hash").is_none());

    // 4. Missing and invalid Authorization headers return 401 UNAUTHORIZED.
    let (unauth_status, unauth_json) = get_with_bearer(app.clone(), "/api/v1/me", None).await;
    assert_eq!(unauth_status, StatusCode::UNAUTHORIZED);
    assert_eq!(unauth_json["error"]["code"], "UNAUTHORIZED");

    let (bad_tok_status, bad_tok_json) =
        get_with_bearer(app.clone(), "/api/v1/me", Some("not.a.valid.jwt")).await;
    assert_eq!(bad_tok_status, StatusCode::UNAUTHORIZED);
    assert_eq!(bad_tok_json["error"]["code"], "UNAUTHORIZED");

    // 5. Re-login with DEV_OTP_CODE succeeds when ENABLE_DEV_OTP=true and returns is_new_user: false.
    let (req2_status, _) = post_json(
        app.clone(),
        "/api/v1/auth/otp/request",
        json!({ "channel": "phone", "identifier": e164_phone }),
    )
    .await;
    assert_eq!(req2_status, StatusCode::OK);
    let (verify2_status, verify2_json) = post_json(
        app,
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": "1234" }),
    )
    .await;
    assert_eq!(verify2_status, StatusCode::OK);
    assert_eq!(verify2_json["is_new_user"], false);

    cleanup_identifier(&db, &e164_phone).await;
}

#[tokio::test]
async fn otp_expired_rejected() {
    let boot = boot_test_app_with_dev_otp(true, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let (_, e164_phone) = unique_nigerian_local_and_e164();

    let ((status, _), logged_code) =
        request_otp_capturing_code(app.clone(), "phone", &e164_phone, &e164_phone).await;
    assert_eq!(status, StatusCode::OK);
    let code = logged_code.expect("expected generated dev OTP to be logged");

    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE otp_codes SET expires_at = NOW() - INTERVAL '6 minutes' WHERE identifier = $1",
        [e164_phone.clone().into()],
    ))
    .await
    .unwrap();

    let (verify_status, verify_json) = post_json(
        app,
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": code }),
    )
    .await;
    assert!(
        verify_status == StatusCode::BAD_REQUEST || verify_status == StatusCode::UNAUTHORIZED,
        "expected 400 or 401, got {verify_status}"
    );
    assert_eq!(verify_json["error"]["code"], "OTP_EXPIRED");

    cleanup_identifier(&db, &e164_phone).await;
}

#[tokio::test]
async fn otp_locks_after_five_wrong_attempts() {
    let boot = boot_test_app_with_dev_otp(true, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let (_, e164_phone) = unique_nigerian_local_and_e164();

    let ((status, _), logged_code) =
        request_otp_capturing_code(app.clone(), "phone", &e164_phone, &e164_phone).await;
    assert_eq!(status, StatusCode::OK);
    let correct_code = logged_code.expect("expected generated dev OTP to be logged");
    let wrong_code = if correct_code == "9999" { "8888" } else { "9999" };

    for attempt in 1..=5 {
        let (verify_status, verify_json) = post_json(
            app.clone(),
            "/api/v1/auth/otp/verify",
            json!({ "channel": "phone", "identifier": e164_phone, "code": wrong_code }),
        )
        .await;
        assert_eq!(
            verify_status,
            StatusCode::UNAUTHORIZED,
            "attempt {attempt} should fail"
        );
        assert_eq!(verify_json["error"]["code"], "OTP_INVALID");
    }

    let failed_attempts: i16 = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT failed_attempts FROM otp_codes WHERE identifier = $1 ORDER BY created_at DESC LIMIT 1",
            [e164_phone.clone().into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(failed_attempts, 5);

    // 6th attempt with the CORRECT code still fails with OTP_LOCKED.
    let (locked_status, locked_json) = post_json(
        app.clone(),
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": correct_code }),
    )
    .await;
    assert_eq!(locked_status, StatusCode::UNAUTHORIZED);
    assert_eq!(locked_json["error"]["code"], "OTP_LOCKED");

    // DEV_OTP_CODE must also be rejected once locked.
    let (dev_locked_status, dev_locked_json) = post_json(
        app,
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": "1234" }),
    )
    .await;
    assert_eq!(dev_locked_status, StatusCode::UNAUTHORIZED);
    assert_eq!(dev_locked_json["error"]["code"], "OTP_LOCKED");

    cleanup_identifier(&db, &e164_phone).await;
}

#[tokio::test]
async fn otp_request_rate_limited_after_five() {
    let boot = boot_test_app_with_dev_otp(true, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let (local_phone, e164_phone) = unique_nigerian_local_and_e164();

    for i in 0..5 {
        let input = if i % 2 == 0 {
            local_phone.as_str()
        } else {
            e164_phone.as_str()
        };
        let (status, json) = post_json(
            app.clone(),
            "/api/v1/auth/otp/request",
            json!({ "channel": "phone", "identifier": input }),
        )
        .await;
        assert_eq!(status, StatusCode::OK, "request {} should succeed", i + 1);
        assert_eq!(json["expires_in_seconds"], 300);
    }

    let (status, json) = post_json(
        app,
        "/api/v1/auth/otp/request",
        json!({ "channel": "phone", "identifier": e164_phone }),
    )
    .await;
    assert_eq!(status, StatusCode::TOO_MANY_REQUESTS);
    assert_eq!(json["error"]["code"], "RATE_LIMITED");

    cleanup_identifier(&db, &e164_phone).await;
}

#[tokio::test]
async fn idempotency_replays_identical_response() {
    let db = setup_db().await;
    let user_id = Uuid::new_v4();
    let key = format!("idem-replay-{}", Uuid::new_v4());
    let endpoint = "POST /api/v1/rides";
    let body = br#"{"pickup":"VI","destination":"Lekki"}"#;

    // Missing and blank Idempotency-Key headers must be rejected with 400 MISSING_IDEMPOTENCY_KEY.
    let empty_headers = HeaderMap::new();
    let missing_err = extract_idempotency_key(&empty_headers).unwrap_err();
    assert!(matches!(missing_err, ApiError::BadRequest { ref code, .. } if code == "MISSING_IDEMPOTENCY_KEY"));

    let mut blank_headers = HeaderMap::new();
    blank_headers.insert("idempotency-key", HeaderValue::from_static("   "));
    let blank_err = extract_idempotency_key(&blank_headers).unwrap_err();
    assert!(matches!(blank_err, ApiError::BadRequest { ref code, .. } if code == "MISSING_IDEMPOTENCY_KEY"));

    let mut non_ascii_headers = HeaderMap::new();
    non_ascii_headers.insert("idempotency-key", HeaderValue::from_bytes(&[0xff, 0xfe]).unwrap());
    let non_ascii_err = extract_idempotency_key(&non_ascii_headers).unwrap_err();
    assert!(matches!(non_ascii_err, ApiError::BadRequest { ref code, .. } if code == "INVALID_IDEMPOTENCY_KEY"));

    let overlong_key = "k".repeat(256);
    let overlong_err = IdempotencyService::execute(&db, &overlong_key, user_id, endpoint, body, |_txn| {
        Box::pin(async move { Ok((StatusCode::CREATED, json!({}))) })
    })
    .await
    .unwrap_err();
    assert!(matches!(overlong_err, ApiError::BadRequest { ref code, .. } if code == "INVALID_IDEMPOTENCY_KEY"));

    let calls = Arc::new(AtomicUsize::new(0));
    let calls1 = calls.clone();
    let first = IdempotencyService::execute(&db, &key, user_id, endpoint, body, |txn| {
        let calls1 = calls1.clone();
        Box::pin(async move {
            let _ = txn
                .query_one_raw(Statement::from_string(DbBackend::Postgres, "SELECT 1".to_string()))
                .await
                .expect("query inside idempotency txn should succeed");
            let n = calls1.fetch_add(1, Ordering::SeqCst) + 1;
            Ok((
                StatusCode::CREATED,
                json!({ "attempt": n, "ride_id": "ride-001" }),
            ))
        })
    })
    .await
    .expect("first idempotent call should succeed");

    let calls2 = calls.clone();
    let second = IdempotencyService::execute(&db, &key, user_id, endpoint, body, |_txn| {
        let calls2 = calls2.clone();
        Box::pin(async move {
            let n = calls2.fetch_add(1, Ordering::SeqCst) + 1;
            Ok((
                StatusCode::CREATED,
                json!({ "attempt": n, "ride_id": "ride-002" }),
            ))
        })
    })
    .await
    .expect("second idempotent call should replay");

    assert_eq!(calls.load(Ordering::SeqCst), 1);
    assert_eq!(first, second);
    assert_eq!(first.0, StatusCode::CREATED);
    assert_eq!(first.1["attempt"], 1);
    assert_eq!(first.1["ride_id"], "ride-001");

    cleanup_idempotency(&db, user_id, &key).await;
}

#[tokio::test]
async fn idempotency_rejects_mismatched_payload() {
    let db = setup_db().await;
    let user_id = Uuid::new_v4();
    let key = format!("idem-conflict-{}", Uuid::new_v4());
    let endpoint = "POST /api/v1/rides";

    let first = IdempotencyService::execute(
        &db,
        &key,
        user_id,
        endpoint,
        br#"{"fare_kobo":500000}"#,
        |_txn| Box::pin(async move { Ok((StatusCode::CREATED, json!({ "fare_kobo": 500000 }))) }),
    )
    .await
    .expect("first call should succeed");
    assert_eq!(first.0, StatusCode::CREATED);

    let err = IdempotencyService::execute(
        &db,
        &key,
        user_id,
        endpoint,
        br#"{"fare_kobo":900000}"#,
        |_txn| Box::pin(async move { Ok((StatusCode::CREATED, json!({ "fare_kobo": 900000 }))) }),
    )
    .await
    .expect_err("mismatched payload should return 409 conflict");

    assert!(
        matches!(err, ApiError::Conflict { ref code, .. } if code == "IDEMPOTENCY_KEY_CONFLICT"),
        "expected IDEMPOTENCY_KEY_CONFLICT, got {err:?}"
    );

    cleanup_idempotency(&db, user_id, &key).await;
}

#[tokio::test]
async fn idempotency_serializes_concurrent_duplicates() {
    let db = setup_db().await;
    let user_id = Uuid::new_v4();
    let key = format!("idem-concurrent-{}", Uuid::new_v4());
    let endpoint = "POST /api/v1/payments";
    let body = br#"{"ride_id":"r-1","method":"cash"}"#.to_vec();
    let counter = Arc::new(AtomicUsize::new(0));

    let mut set = JoinSet::new();
    for _ in 0..5 {
        let db = db.clone();
        let key = key.clone();
        let body = body.clone();
        let counter = counter.clone();
        set.spawn(async move {
            IdempotencyService::execute(&db, &key, user_id, endpoint, &body, |_txn| {
                let counter = counter.clone();
                Box::pin(async move {
                    tokio::time::sleep(Duration::from_millis(50)).await;
                    let n = counter.fetch_add(1, Ordering::SeqCst) + 1;
                    Ok((
                        StatusCode::CREATED,
                        json!({ "seq": n, "payment_id": Uuid::new_v4().to_string() }),
                    ))
                })
            })
            .await
            .expect("concurrent idempotent call should succeed")
        });
    }

    let mut results = Vec::new();
    while let Some(res) = set.join_next().await {
        results.push(res.expect("task should not panic"));
    }

    assert_eq!(results.len(), 5);
    assert_eq!(counter.load(Ordering::SeqCst), 1);
    let expected = results[0].clone();
    assert_eq!(expected.0, StatusCode::CREATED);
    for r in &results {
        assert_eq!(r, &expected);
    }

    cleanup_idempotency(&db, user_id, &key).await;
}

#[tokio::test]
async fn dev_otp_disabled_does_not_log_and_rejects_dev_code() {
    let boot = boot_test_app_with_dev_otp(false, "1234").await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let (_, e164_phone) = unique_nigerian_local_and_e164();

    let ((req_status, _), logged_code) =
        request_otp_capturing_code(app.clone(), "phone", &e164_phone, &e164_phone).await;
    assert_eq!(req_status, StatusCode::OK);
    assert!(
        logged_code.is_none(),
        "expected no 'generated dev OTP' log when ENABLE_DEV_OTP=false"
    );

    let otp_id: Uuid = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT id FROM otp_codes WHERE identifier = $1 ORDER BY created_at DESC LIMIT 1",
            [e164_phone.clone().into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();

    // Set a known salted hash so the test deterministically verifies DEV_OTP_CODE is ignored.
    let real_hash = hash_otp_code(otp_id, "9999");
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE otp_codes SET code_hash = $1 WHERE id = $2",
        [real_hash.into(), otp_id.into()],
    ))
    .await
    .unwrap();

    let (dev_status, dev_json) = post_json(
        app.clone(),
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": "1234" }),
    )
    .await;
    assert_eq!(dev_status, StatusCode::UNAUTHORIZED);
    assert_eq!(dev_json["error"]["code"], "OTP_INVALID");

    let (real_status, real_json) = post_json(
        app,
        "/api/v1/auth/otp/verify",
        json!({ "channel": "phone", "identifier": e164_phone, "code": "9999" }),
    )
    .await;
    assert_eq!(real_status, StatusCode::OK);
    assert_eq!(real_json["is_new_user"], true);
    assert_eq!(real_json["user"]["phone"], e164_phone);

    cleanup_identifier(&db, &e164_phone).await;
}
