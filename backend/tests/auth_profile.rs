use std::path::Path;

use axum::{
    body::Body,
    http::{Request, StatusCode},
};
use gogo_backend::app::App;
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

fn unique_email() -> String {
    format!("rider-{}@gogo.test", Uuid::new_v4().simple())
}

async fn cleanup_user(db: &DatabaseConnection, user_id: Uuid, identifiers: &[&str]) {
    for id in identifiers {
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM otp_codes WHERE identifier = $1",
                [(*id).into()],
            ))
            .await;
    }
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
    payload: Value,
) -> (StatusCode, Value) {
    let mut builder = Request::builder()
        .method(method)
        .uri(uri)
        .header("content-type", "application/json");
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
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
    let body = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&body)
        .unwrap_or_else(|_| panic!("expected JSON response, got: {}", String::from_utf8_lossy(&body)));
    (status, json)
}

async fn signup_with_otp(app: axum::Router, channel: &str, identifier: &str) -> (String, Uuid) {
    let (req_status, _) = request_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/request",
        None,
        json!({ "channel": channel, "identifier": identifier }),
    )
    .await;
    assert_eq!(req_status, StatusCode::OK);
    let (verify_status, verify_json) = request_json(
        app,
        "POST",
        "/api/v1/auth/otp/verify",
        None,
        json!({ "channel": channel, "identifier": identifier, "code": "1234" }),
    )
    .await;
    assert_eq!(verify_status, StatusCode::OK);
    let token = verify_json["token"].as_str().unwrap().to_string();
    let user_id = Uuid::parse_str(verify_json["user"]["id"].as_str().unwrap()).unwrap();
    (token, user_id)
}

fn build_multipart_avatar(boundary: &str, filename: &str, content_type: &str, content: &[u8]) -> Vec<u8> {
    let mut body = Vec::new();
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!(
            "Content-Disposition: form-data; name=\"avatar\"; filename=\"{filename}\"\r\n\
             Content-Type: {content_type}\r\n\r\n"
        )
        .as_bytes(),
    );
    body.extend_from_slice(content);
    body.extend_from_slice(format!("\r\n--{boundary}--\r\n").as_bytes());
    body
}

async fn upload_avatar_bytes(
    app: axum::Router,
    token: &str,
    filename: &str,
    content_type: &str,
    content: &[u8],
) -> (StatusCode, Value) {
    let boundary = format!("----GoGoBoundary{}", Uuid::new_v4().simple());
    let body = build_multipart_avatar(&boundary, filename, content_type, content);
    let response = app
        .oneshot(
            Request::builder()
                .method("POST")
                .uri("/api/v1/me/avatar")
                .header("authorization", format!("Bearer {token}"))
                .header("content-type", format!("multipart/form-data; boundary={boundary}"))
                .body(Body::from(body))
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

#[tokio::test]
async fn complete_profile_validates_password_and_collision() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();

    let phone_a = unique_phone();
    let phone_b = unique_phone();
    let email_a = unique_email();

    let (token_a, user_a) = signup_with_otp(app.clone(), "phone", &phone_a).await;
    let (token_b, user_b) = signup_with_otp(app.clone(), "phone", &phone_b).await;

    // Weak passwords fail with 422.
    for weak in ["short!", "lowercase!", "NoSpecial1"] {
        let (status, json) = request_json(
            app.clone(),
            "POST",
            "/api/v1/auth/complete-profile",
            Some(&token_a),
            json!({
                "full_name": "Ada Obi",
                "email": email_a,
                "password": weak
            }),
        )
        .await;
        assert_eq!(status, StatusCode::UNPROCESSABLE_ENTITY, "password {weak} should fail");
        assert_eq!(json["error"]["code"], "WEAK_PASSWORD");
    }

    // Valid completion succeeds and enables email + password login.
    let (ok_status, ok_json) = request_json(
        app.clone(),
        "POST",
        "/api/v1/auth/complete-profile",
        Some(&token_a),
        json!({
            "full_name": "Ada Obi",
            "email": email_a,
            "password": "Password!"
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK);
    assert_eq!(ok_json["full_name"], "Ada Obi");
    assert_eq!(ok_json["email"], email_a);
    assert!(ok_json.get("password_hash").is_none());

    let (login_status, login_json) = request_json(
        app.clone(),
        "POST",
        "/api/v1/auth/login/email",
        None,
        json!({
            "email": email_a,
            "password": "Password!"
        }),
    )
    .await;
    assert_eq!(login_status, StatusCode::OK);
    assert_eq!(login_json["user"]["id"], user_a.to_string());
    assert!(login_json["token"].as_str().is_some());

    // Wrong password returns generic 401 INVALID_CREDENTIALS.
    let (bad_status, bad_json) = request_json(
        app.clone(),
        "POST",
        "/api/v1/auth/login/email",
        None,
        json!({
            "email": email_a,
            "password": "WrongPassword!"
        }),
    )
    .await;
    assert_eq!(bad_status, StatusCode::UNAUTHORIZED);
    assert_eq!(bad_json["error"]["code"], "INVALID_CREDENTIALS");

    // Reusing Rider A's email on Rider B returns 409 EMAIL_ALREADY_IN_USE.
    let (dup_status, dup_json) = request_json(
        app,
        "POST",
        "/api/v1/auth/complete-profile",
        Some(&token_b),
        json!({
            "full_name": "Tunde Ade",
            "email": email_a,
            "password": "Password.1"
        }),
    )
    .await;
    assert_eq!(dup_status, StatusCode::CONFLICT);
    assert_eq!(dup_json["error"]["code"], "EMAIL_ALREADY_IN_USE");

    cleanup_user(&db, user_a, &[&phone_a, &email_a]).await;
    cleanup_user(&db, user_b, &[&phone_b]).await;
}

#[tokio::test]
async fn email_otp_login_works() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let email = unique_email();

    let (token, user_id) = signup_with_otp(app.clone(), "email", &email).await;
    assert!(!token.is_empty());

    let response = app
        .oneshot(
            Request::builder()
                .method("GET")
                .uri("/api/v1/me")
                .header("authorization", format!("Bearer {token}"))
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(response.status(), StatusCode::OK);
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let me: Value = serde_json::from_slice(&bytes).unwrap();
    assert_eq!(me["id"], user_id.to_string());
    assert_eq!(me["email"], email);

    cleanup_user(&db, user_id, &[&email]).await;
}

#[tokio::test]
async fn patch_me_rejects_raw_pan_and_cvv() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let phone = unique_phone();

    let (token, user_id) = signup_with_otp(app.clone(), "phone", &phone).await;

    // Raw PAN rejected with 422.
    let (pan_status, pan_json) = request_json(
        app.clone(),
        "PATCH",
        "/api/v1/me",
        Some(&token),
        json!({ "card_display_label": "4242 4242 4242 4242" }),
    )
    .await;
    assert_eq!(pan_status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(pan_json["error"]["code"], "INVALID_CARD_LABEL");

    // Unknown cvv field rejected with 422.
    let (cvv_status, cvv_json) = request_json(
        app.clone(),
        "PATCH",
        "/api/v1/me",
        Some(&token),
        json!({ "cvv": "123" }),
    )
    .await;
    assert_eq!(cvv_status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(cvv_json["error"]["code"], "INVALID_PROFILE_UPDATE");

    // Masked display label succeeds.
    let (ok_status, ok_json) = request_json(
        app,
        "PATCH",
        "/api/v1/me",
        Some(&token),
        json!({
            "default_payment_method": "card",
            "card_display_label": "Mock Visa •••• 4242"
        }),
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK);
    assert_eq!(ok_json["default_payment_method"], "card");
    assert_eq!(ok_json["card_display_label"], "Mock Visa •••• 4242");

    cleanup_user(&db, user_id, &[&phone]).await;
}

#[tokio::test]
async fn avatar_upload_enforces_type_and_size() {
    let boot = boot_test_app().await;
    let app = boot.router.expect("router should be built in ServerOnly mode");
    let db = boot.app_context.db.clone();
    let phone = unique_phone();

    let (token, user_id) = signup_with_otp(app.clone(), "phone", &phone).await;

    // Non-image text payload -> 400.
    let (txt_status, txt_json) = upload_avatar_bytes(
        app.clone(),
        &token,
        "evil.txt",
        "text/plain",
        b"not an image at all",
    )
    .await;
    assert_eq!(txt_status, StatusCode::BAD_REQUEST);
    assert_eq!(txt_json["error"]["code"], "INVALID_AVATAR_TYPE");

    // Over 5MB payload -> 413.
    let mut big_png = vec![0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    big_png.resize(5 * 1024 * 1024 + 1024, 0);
    let (big_status, big_json) = upload_avatar_bytes(
        app.clone(),
        &token,
        "huge.png",
        "image/png",
        &big_png,
    )
    .await;
    assert_eq!(big_status, StatusCode::PAYLOAD_TOO_LARGE);
    assert_eq!(big_json["error"]["code"], "AVATAR_TOO_LARGE");

    // Valid minimal 1x1 PNG -> 200 and downloadable from /uploads/<uuid>.png.
    let png_bytes: &[u8] = &[
        0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0x00, 0x00, 0x00, 0x0D,
        0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
        0x08, 0x06, 0x00, 0x00, 0x00, 0x1F, 0x15, 0xC4, 0x89, 0x00, 0x00, 0x00,
        0x0A, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9C, 0x63, 0x00, 0x01, 0x00, 0x00,
        0x05, 0x00, 0x01, 0x0D, 0x0A, 0x2D, 0xB4, 0x00, 0x00, 0x00, 0x00, 0x49,
        0x45, 0x4E, 0x44, 0xAE, 0x42, 0x60, 0x82,
    ];
    let (ok_status, ok_json) = upload_avatar_bytes(
        app.clone(),
        &token,
        "avatar.png",
        "image/png",
        png_bytes,
    )
    .await;
    assert_eq!(ok_status, StatusCode::OK);
    let avatar_url = ok_json["avatar_url"].as_str().expect("avatar_url missing");
    assert!(avatar_url.starts_with("/uploads/") && avatar_url.ends_with(".png"));

    let fetch_resp = app
        .oneshot(
            Request::builder()
                .method("GET")
                .uri(avatar_url)
                .body(Body::empty())
                .unwrap(),
        )
        .await
        .unwrap();
    assert_eq!(fetch_resp.status(), StatusCode::OK);
    let downloaded = fetch_resp.into_body().collect().await.unwrap().to_bytes();
    assert_eq!(downloaded.as_ref(), png_bytes);

    // Clean up test uploaded file and DB row.
    let rel = avatar_url.trim_start_matches("/uploads/");
    let _ = std::fs::remove_file(gogo_backend::controllers::auth::uploads_dir().join(rel));
    cleanup_user(&db, user_id, &[&phone]).await;
}
