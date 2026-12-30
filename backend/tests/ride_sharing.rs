use std::path::Path;

use axum::{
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

async fn ensure_migrated_and_seeded(db: &DatabaseConnection) {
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
    seed_all(db).await.expect("failed to seed test database");
}

async fn boot_test_app() -> BootResult {
    let config_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("config");
    let mut config = Config::from_folder(&Environment::Test, &config_dir)
        .expect("failed to load backend/config/test.yaml");
    config.settings = Some(json!({
        "enable_dev_otp": true,
        "dev_otp_code": "1234",
        "enable_simulator": true,
        "simulator_auto_advance_secs": 0,
    }));
    let boot = loco_rs::boot::create_app::<App, gogo_backend::app::Migrator>(
        loco_rs::boot::StartMode::ServerOnly,
        &Environment::Test,
        config,
    )
    .await
    .expect("failed to boot test app");
    ensure_migrated_and_seeded(&boot.app_context.db).await;
    boot
}

fn unique_phone() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let suffix = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 100_000_000;
    format!("+23480{suffix:08}")
}

async fn cleanup_users(db: &DatabaseConnection, users: &[(Uuid, String)]) {
    for (uid, _) in users {
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM ride_reports WHERE reporter_user_id = $1 OR ride_id IN (SELECT id FROM rides WHERE rider_id = $1)",
                [(*uid).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM ride_shares WHERE owner_user_id = $1 OR corider_user_id = $1",
                [(*uid).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM rides WHERE rider_id = $1",
                [(*uid).into()],
            ))
            .await;
        let _ = db
            .execute_raw(Statement::from_sql_and_values(
                DbBackend::Postgres,
                "DELETE FROM idempotency_keys WHERE user_id = $1",
                [(*uid).into()],
            ))
            .await;
    }
    for (uid, phone) in users {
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
                [(*uid).into()],
            ))
            .await;
    }
}

async fn send_json(
    app: axum::Router,
    method: &str,
    uri: &str,
    token: Option<&str>,
    idem_key: Option<&str>,
    payload: Option<Value>,
) -> (StatusCode, Value) {
    let mut builder = Request::builder().method(method).uri(uri);
    if let Some(tok) = token {
        builder = builder.header("authorization", format!("Bearer {tok}"));
    }
    if let Some(key) = idem_key {
        builder = builder.header("idempotency-key", key);
    }
    let body = match payload {
        Some(val) => {
            builder = builder.header("content-type", "application/json");
            Body::from(serde_json::to_vec(&val).unwrap())
        }
        None => Body::empty(),
    };
    let response = app.oneshot(builder.body(body).unwrap()).await.unwrap();
    let status = response.status();
    let bytes = response.into_body().collect().await.unwrap().to_bytes();
    let json: Value = serde_json::from_slice(&bytes)
        .unwrap_or_else(|_| panic!("expected JSON response, got: {}", String::from_utf8_lossy(&bytes)));
    (status, json)
}

async fn signup_named(app: axum::Router, phone: &str, full_name: &str) -> (String, Uuid) {
    let (r, _) = send_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/request",
        None,
        None,
        Some(json!({ "channel": "phone", "identifier": phone })),
    )
    .await;
    assert_eq!(r, StatusCode::OK);
    let (v, vj) = send_json(
        app.clone(),
        "POST",
        "/api/v1/auth/otp/verify",
        None,
        None,
        Some(json!({ "channel": "phone", "identifier": phone, "code": "1234" })),
    )
    .await;
    assert_eq!(v, StatusCode::OK);
    let token = vj["token"].as_str().unwrap().to_string();
    let user_id = Uuid::parse_str(vj["user"]["id"].as_str().unwrap()).unwrap();
    let (p, _) = send_json(
        app,
        "POST",
        "/api/v1/auth/complete-profile",
        Some(&token),
        None,
        Some(json!({ "full_name": full_name })),
    )
    .await;
    assert_eq!(p, StatusCode::OK);
    (token, user_id)
}

async fn create_share_ride(app: axum::Router, token: &str) -> Value {
    let (status, ride) = send_json(
        app,
        "POST",
        "/api/v1/rides",
        Some(token),
        Some(&Uuid::new_v4().to_string()),
        Some(json!({
            "ride_type": "gogo_share",
            "pickup_address": "4 Adeola Odeku St, Victoria Island",
            "pickup_lat": 6.4281,
            "pickup_lng": 3.4219,
            "destination_address": "iFitness, Fara Park, Lekki",
            "destination_lat": 6.4698,
            "destination_lng": 3.5852
        })),
    )
    .await;
    assert_eq!(status, StatusCode::CREATED);
    ride
}

#[tokio::test]
async fn pending_share_grants_preview_only_and_accepted_grants_read_and_report() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let phone_corider = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let (corider_tok, corider_id) = signup_named(app.clone(), &phone_corider, "Peter Collins").await;

    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();

    // Owner invites co-rider.
    let (inv_status, inv_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&owner_tok),
        None,
        Some(json!({ "mode": "owner_invite", "invitee_identifier": phone_corider })),
    )
    .await;
    assert_eq!(inv_status, StatusCode::CREATED);
    let share_id = inv_json["id"].as_str().unwrap();

    // Before accept: co-rider gets 404 on GET /rides/{id} and minimal preview on GET /shares/incoming.
    let (pre_ride_status, _) = send_json(
        app.clone(),
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(pre_ride_status, StatusCode::NOT_FOUND);

    let (inc_status, inc_json) = send_json(
        app.clone(),
        "GET",
        "/api/v1/shares/incoming",
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(inc_status, StatusCode::OK);
    let preview = &inc_json["shares"][0];
    assert_eq!(preview["share_id"], share_id);
    assert_eq!(preview["other_rider_first_name"], "Owner");
    assert!(preview.get("driver").is_none());
    assert!(preview.get("final_fare_kobo").is_none());

    // Co-rider accepts -> now has read & report access, but cannot cancel/pay/PATCH.
    let (acc_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/shares/{share_id}/accept"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(acc_status, StatusCode::OK);

    let (post_ride_status, _) = send_json(
        app.clone(),
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(post_ride_status, StatusCode::OK);

    let (rep_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/report"),
        Some(&corider_tok),
        None,
        Some(json!({ "category": "vehicle_problems", "details": "AC was off" })),
    )
    .await;
    assert_eq!(rep_status, StatusCode::CREATED);

    let (cancel_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/cancel"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(cancel_status, StatusCode::NOT_FOUND);

    let (pay_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/pay"),
        Some(&corider_tok),
        Some(&Uuid::new_v4().to_string()),
        Some(json!({ "method": "cash" })),
    )
    .await;
    assert_eq!(pay_status, StatusCode::NOT_FOUND);

    let (patch_status, _) = send_json(
        app,
        "PATCH",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&corider_tok),
        None,
        Some(json!({ "ride_type": "gogo_basic" })),
    )
    .await;
    assert_eq!(patch_status, StatusCode::NOT_FOUND);

    cleanup_users(&db, &[(owner_id, phone_owner), (corider_id, phone_corider)]).await;
}

#[tokio::test]
async fn accept_applies_25_percent_discount_once() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let phone_corider = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let (corider_tok, corider_id) = signup_named(app.clone(), &phone_corider, "Co Rider").await;

    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();
    let base_fare = ride["base_fare_kobo"].as_i64().unwrap();

    let (_, inv) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&owner_tok),
        None,
        Some(json!({ "mode": "owner_invite", "invitee_identifier": phone_corider })),
    )
    .await;
    let share_id = inv["id"].as_str().unwrap();

    let (acc_status, acc_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/shares/{share_id}/accept"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(acc_status, StatusCode::OK);
    let expected_discount = (base_fare * 25) / 100;
    assert_eq!(acc_json["ride"]["discount_kobo"], expected_discount);
    assert_eq!(acc_json["ride"]["final_fare_kobo"], base_fare - expected_discount);

    // Accepting again returns 409 and does not double-discount.
    let (dup_status, _) = send_json(
        app,
        "POST",
        &format!("/api/v1/shares/{share_id}/accept"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(dup_status, StatusCode::CONFLICT);

    cleanup_users(&db, &[(owner_id, phone_owner), (corider_id, phone_corider)]).await;
}

#[tokio::test]
async fn concurrent_dual_accept_serializes_one_winner() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let phone_c1 = unique_phone();
    let phone_c2 = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let (_c1_tok, c1_id) = signup_named(app.clone(), &phone_c1, "Rider One").await;
    let (_c2_tok, c2_id) = signup_named(app.clone(), &phone_c2, "Rider Two").await;

    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap().to_string();
    let base_fare = ride["base_fare_kobo"].as_i64().unwrap();

    // Two corider_requests targeting owner -> owner races to accept both concurrently.
    let (r1, s1) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&_c1_tok),
        None,
        Some(json!({
            "mode": "corider_request",
            "pickup_address": "VI",
            "destination_address": "Lekki"
        })),
    )
    .await;
    assert_eq!(r1, StatusCode::CREATED);
    let share_1 = s1["id"].as_str().unwrap().to_string();

    let (r2, s2) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&_c2_tok),
        None,
        Some(json!({
            "mode": "corider_request",
            "pickup_address": "VI",
            "destination_address": "Lekki"
        })),
    )
    .await;
    assert_eq!(r2, StatusCode::CREATED);
    let share_2 = s2["id"].as_str().unwrap().to_string();

    let mut set = JoinSet::new();
    for sid in [share_1, share_2] {
        let app_c = app.clone();
        let tok_c = owner_tok.clone();
        set.spawn(async move {
            send_json(
                app_c,
                "POST",
                &format!("/api/v1/shares/{sid}/accept"),
                Some(&tok_c),
                None,
                None,
            )
            .await
            .0
        });
    }

    let mut statuses = Vec::new();
    while let Some(res) = set.join_next().await {
        statuses.push(res.unwrap());
    }
    statuses.sort_by_key(|s| s.as_u16());
    assert_eq!(statuses, vec![StatusCode::OK, StatusCode::CONFLICT]);

    let (_, final_ride) = send_json(
        app,
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&owner_tok),
        None,
        None,
    )
    .await;
    let expected_discount = (base_fare * 25) / 100;
    assert_eq!(final_ride["discount_kobo"], expected_discount);
    assert_eq!(final_ride["final_fare_kobo"], base_fare - expected_discount);

    cleanup_users(
        &db,
        &[
            (owner_id, phone_owner),
            (c1_id, phone_c1),
            (c2_id, phone_c2),
        ],
    )
    .await;
}

#[tokio::test]
async fn accept_after_finish_or_cancel_returns_409() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let phone_corider = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let (corider_tok, corider_id) = signup_named(app.clone(), &phone_corider, "Co Rider").await;

    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();
    let orig_fare = ride["final_fare_kobo"].as_i64().unwrap();

    let (_, inv) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&owner_tok),
        None,
        Some(json!({ "mode": "owner_invite", "invitee_identifier": phone_corider })),
    )
    .await;
    let share_id = inv["id"].as_str().unwrap();

    // Mark ride finished directly in DB and confirm accept returns 409 without altering fare.
    db.execute_raw(Statement::from_sql_and_values(
        DbBackend::Postgres,
        "UPDATE rides SET status = 'finished' WHERE id = $1::uuid",
        [ride_id.into()],
    ))
    .await
    .unwrap();

    let (acc_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/shares/{share_id}/accept"),
        Some(&corider_tok),
        None,
        None,
    )
    .await;
    assert_eq!(acc_status, StatusCode::CONFLICT);

    let (_, after_ride) = send_json(
        app,
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&owner_tok),
        None,
        None,
    )
    .await;
    assert_eq!(after_ride["final_fare_kobo"], orig_fare);
    assert_eq!(after_ride["discount_kobo"], 0);

    cleanup_users(&db, &[(owner_id, phone_owner), (corider_id, phone_corider)]).await;
}

#[tokio::test]
async fn invite_unregistered_user_returns_404() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();

    let (status, body) = send_json(
        app,
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&owner_tok),
        None,
        Some(json!({
            "mode": "owner_invite",
            "invitee_identifier": "ghost-user-does-not-exist@gogo.test"
        })),
    )
    .await;
    assert_eq!(status, StatusCode::NOT_FOUND);
    assert_eq!(body["error"]["code"], "INVITEE_NOT_FOUND");

    cleanup_users(&db, &[(owner_id, phone_owner)]).await;
}

#[tokio::test]
async fn ride_cancel_cascades_shares_to_cancelled() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let phone_corider = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let (_corider_tok, corider_id) = signup_named(app.clone(), &phone_corider, "Co Rider").await;

    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();

    let (_, inv) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/shares"),
        Some(&owner_tok),
        None,
        Some(json!({ "mode": "owner_invite", "invitee_identifier": phone_corider })),
    )
    .await;
    let share_id = inv["id"].as_str().unwrap();

    let (cancel_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{ride_id}/cancel"),
        Some(&owner_tok),
        None,
        None,
    )
    .await;
    assert_eq!(cancel_status, StatusCode::OK);

    let share_status: String = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT status FROM ride_shares WHERE id = $1::uuid",
            [share_id.into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(share_status, "cancelled");

    cleanup_users(&db, &[(owner_id, phone_owner), (corider_id, phone_corider)]).await;
}

#[tokio::test]
async fn simulate_corider_creates_alexandra_request() {
    let boot = boot_test_app().await;
    let app = boot.router.unwrap();
    let db = boot.app_context.db.clone();

    let phone_owner = unique_phone();
    let (owner_tok, owner_id) = signup_named(app.clone(), &phone_owner, "Owner Rider").await;
    let ride = create_share_ride(app.clone(), &owner_tok).await;
    let ride_id = ride["id"].as_str().unwrap();

    let (sim_status, sim_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/dev/rides/{ride_id}/simulate-corider"),
        Some(&owner_tok),
        None,
        None,
    )
    .await;
    assert_eq!(sim_status, StatusCode::CREATED);
    assert_eq!(sim_json["initiated_by"], "corider_request");
    assert_eq!(sim_json["other_rider_first_name"], "Alexandra");
    assert_eq!(sim_json["status"], "pending");

    let (inc_status, inc_json) = send_json(
        app,
        "GET",
        "/api/v1/shares/incoming",
        Some(&owner_tok),
        None,
        None,
    )
    .await;
    assert_eq!(inc_status, StatusCode::OK);
    assert_eq!(inc_json["shares"].as_array().unwrap().len(), 1);
    assert_eq!(inc_json["shares"][0]["other_rider_first_name"], "Alexandra");

    cleanup_users(&db, &[(owner_id, phone_owner)]).await;
}
