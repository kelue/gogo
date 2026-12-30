use std::path::Path;

use axum::{
    Router,
    body::Body,
    http::{Request, StatusCode},
};
use gogo_backend::{
    app::App,
    domain::{
        fares::apply_corider_discount,
        state_machine::{RideStatus, can_transition},
    },
    fixtures::seed::seed_all,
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

async fn boot_test_app(enable_simulator: bool) -> BootResult {
    let _ = ensure_migrated_and_seeded().await;
    let config_dir = Path::new(env!("CARGO_MANIFEST_DIR")).join("config");
    let mut config = Config::from_folder(&Environment::Test, &config_dir)
        .expect("failed to load backend/config/test.yaml");
    config.settings = Some(json!({
        "enable_dev_otp": true,
        "dev_otp_code": "1234",
        "enable_simulator": enable_simulator,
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
        .execute_unprepared("UPDATE drivers SET is_online = true, updated_at = NOW()")
        .await;
    let _ = lock_conn
        .execute_unprepared("SELECT pg_advisory_unlock(88422001)")
        .await;
}

fn unique_phone() -> String {
    let bytes = Uuid::new_v4().into_bytes();
    let suffix = u32::from_le_bytes([bytes[0], bytes[1], bytes[2], bytes[3]]) % 100_000_000;
    format!("+23481{suffix:08}")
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

#[tokio::test]
async fn fare_estimate_and_geofence_rejection() {
    let boot = boot_test_app(false).await;
    let app = boot.router.expect("router should exist");

    // Public locations endpoint returns seeded Lagos landmarks.
    let (loc_status, loc_json) =
        send_json(app.clone(), "GET", "/api/v1/locations?q=Yaba", None, None, None).await;
    assert_eq!(loc_status, StatusCode::OK);
    let locs = loc_json["locations"].as_array().expect("locations array");
    assert!(
        locs.iter()
            .any(|l| l["address"].as_str() == Some("University of Lagos, Yaba"))
    );

    // Malformed query string (duplicate scalar key) on /locations returns JSON error envelope.
    let (bad_loc_status, bad_loc_json) = send_json(
        app.clone(),
        "GET",
        "/api/v1/locations?q=a&q=b",
        None,
        None,
        None,
    )
    .await;
    assert_eq!(bad_loc_status, StatusCode::BAD_REQUEST);
    assert_eq!(bad_loc_json["error"]["code"], "INVALID_REQUEST");
    assert!(bad_loc_json["error"]["message"].is_string());

    // When enable_simulator=false, /api/v1/dev/* must not be mounted.
    let (dev_status, dev_json) =
        send_json(app.clone(), "POST", "/api/v1/dev/drivers/reset", None, None, None).await;
    assert_eq!(dev_status, StatusCode::NOT_FOUND);
    assert_eq!(dev_json["error"]["code"], "NOT_FOUND");

    // Yaba -> Lekki returns all 3 ride tiers inside [500_000, 1_500_000] kobo.
    let (est_status, est_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/fares/estimate",
        None,
        None,
        Some(json!({
            "pickup_lat": 6.5158,
            "pickup_lng": 3.3898,
            "destination_lat": 6.4698,
            "destination_lng": 3.6001,
            "fare": 1,
            "discount": 999999
        })),
    )
    .await;
    assert_eq!(est_status, StatusCode::OK);
    let estimates = est_json["estimates"].as_array().expect("estimates array");
    assert_eq!(estimates.len(), 3);

    for tier in ["gogo_basic", "gogo_luxury", "gogo_share"] {
        let entry = estimates
            .iter()
            .find(|e| e["ride_type"] == tier)
            .unwrap_or_else(|| panic!("missing tier {tier}"));
        let fare = entry["final_fare_kobo"].as_i64().unwrap();
        assert!(
            (500_000..=1_500_000).contains(&fare),
            "tier {tier} fare {fare} kobo out of [500_000, 1_500_000]"
        );
        assert_eq!(entry["base_fare_kobo"].as_i64().unwrap(), fare);
        assert_eq!(entry["discount_kobo"].as_i64().unwrap(), 0);
        assert!(entry["eta_minutes"].as_i64().unwrap() > 0);
        assert!(entry["seats"].as_i64().unwrap() >= 1);
    }

    // Shared 25% co-rider discount helper.
    assert_eq!(apply_corider_discount(800_000), (200_000, 600_000));

    // Out-of-Lagos coordinates return 422 OUTSIDE_SERVICE_AREA.
    let (bad_status, bad_json) = send_json(
        app,
        "POST",
        "/api/v1/fares/estimate",
        None,
        None,
        Some(json!({
            "pickup_lat": 37.42,
            "pickup_lng": -122.08,
            "destination_lat": 6.4698,
            "destination_lng": 3.6001
        })),
    )
    .await;
    assert_eq!(bad_status, StatusCode::UNPROCESSABLE_ENTITY);
    assert_eq!(bad_json["error"]["code"], "OUTSIDE_SERVICE_AREA");
}

#[tokio::test]
async fn client_supplied_fare_is_ignored() {
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();
    let (user_id, phone, token) = signup_rider(&app).await;

    let (est_status, est_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/fares/estimate",
        None,
        None,
        Some(json!({
            "pickup_lat": 6.5158,
            "pickup_lng": 3.3898,
            "destination_lat": 6.4698,
            "destination_lng": 3.6001
        })),
    )
    .await;
    assert_eq!(est_status, StatusCode::OK);
    let expected_fare = est_json["estimates"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["ride_type"] == "gogo_basic")
        .unwrap()["final_fare_kobo"]
        .as_i64()
        .unwrap();

    let mut payload = yaba_to_lekki_payload("gogo_basic");
    payload["final_fare_kobo"] = json!(1);
    payload["base_fare_kobo"] = json!(1);
    payload["fare"] = json!(1);
    payload["price"] = json!(1);
    payload["amount"] = json!(1);
    payload["discount"] = json!(999_999);
    payload["discount_kobo"] = json!(999_999);

    let idem_key = format!("ride-fare-{}", Uuid::new_v4());
    let (create_status, ride_json) = send_json(
        app,
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&idem_key),
        Some(payload),
    )
    .await;
    assert_eq!(create_status, StatusCode::CREATED);
    assert_eq!(ride_json["status"], "searching");
    assert_eq!(ride_json["base_fare_kobo"].as_i64().unwrap(), expected_fare);
    assert_eq!(ride_json["final_fare_kobo"].as_i64().unwrap(), expected_fare);
    assert_eq!(ride_json["discount_kobo"].as_i64().unwrap(), 0);

    let ride_id = Uuid::parse_str(ride_json["id"].as_str().unwrap()).unwrap();
    let row = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT base_fare_kobo, discount_kobo, final_fare_kobo FROM rides WHERE id = $1",
            [ride_id.into()],
        ))
        .await
        .unwrap()
        .unwrap();
    assert_eq!(row.try_get_by_index::<i64>(0).unwrap(), expected_fare);
    assert_eq!(row.try_get_by_index::<i64>(1).unwrap(), 0);
    assert_eq!(row.try_get_by_index::<i64>(2).unwrap(), expected_fare);

    cleanup_users(&db, &[(user_id, phone)]).await;
}

#[tokio::test]
async fn concurrent_driver_exclusivity_10_riders_1_driver() {
    let lock_conn = acquire_driver_test_lock().await;
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let mut users = Vec::new();
    let result = async {
        // Leave only John Johnson (SAP-342-2X, supports_basic=true) online.
        db.execute_unprepared("DELETE FROM rides WHERE driver_id IS NOT NULL AND status IN ('driver_on_the_way', 'arrived', 'on_trip')")
            .await
            .expect("clear active driver rides");
        db.execute_unprepared(
            "UPDATE drivers SET is_online = (plate_number = 'SAP-342-2X'), updated_at = NOW()",
        )
        .await
        .expect("set single online driver");

        let only_driver_id: Uuid = db
            .query_one_raw(Statement::from_string(
                DbBackend::Postgres,
                "SELECT id FROM drivers WHERE plate_number = 'SAP-342-2X'".to_string(),
            ))
            .await
            .unwrap()
            .unwrap()
            .try_get_by_index(0)
            .unwrap();

        let mut ride_ids = Vec::with_capacity(10);
        for _ in 0..10 {
            let (uid, phone, token) = signup_rider(&app).await;
            users.push((uid, phone));
            let idem_key = format!("race-ride-{}", Uuid::new_v4());
            let (status, ride_json) = send_json(
                app.clone(),
                "POST",
                "/api/v1/rides",
                Some(&token),
                Some(&idem_key),
                Some(yaba_to_lekki_payload("gogo_basic")),
            )
            .await;
            assert_eq!(status, StatusCode::CREATED);
            assert_eq!(ride_json["status"], "searching");
            ride_ids.push(ride_json["id"].as_str().unwrap().to_string());
        }

        let mut set = JoinSet::new();
        for ride_id in ride_ids {
            let app_clone = app.clone();
            set.spawn(async move {
                send_json(
                    app_clone,
                    "POST",
                    &format!("/api/v1/dev/rides/{ride_id}/advance"),
                    None,
                    None,
                    None,
                )
                .await
            });
        }

        let mut assigned = Vec::new();
        let mut searching = 0usize;
        while let Some(joined) = set.join_next().await {
            let (status, json) = joined.expect("advance task panicked");
            assert_eq!(status, StatusCode::OK, "unexpected response: {json}");
            match json["status"].as_str() {
                Some("driver_on_the_way") => assigned.push(json),
                Some("searching") => searching += 1,
                other => panic!("unexpected ride status {other:?} in {json}"),
            }
        }

        assert_eq!(assigned.len(), 1, "expected strictly 1 assigned ride");
        assert_eq!(searching, 9, "expected strictly 9 rides still searching");
        assert_eq!(
            assigned[0]["driver_id"].as_str(),
            Some(only_driver_id.to_string().as_str())
        );
        assert_eq!(
            assigned[0]["driver"]["plate_number"].as_str(),
            Some("SAP-342-2X")
        );
    }
    .await;

    cleanup_users(&db, &users).await;
    release_driver_test_lock(&lock_conn).await;
    result
}

#[tokio::test]
async fn zero_free_drivers_stays_searching() {
    let lock_conn = acquire_driver_test_lock().await;
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let mut users = Vec::new();
    let result = async {
        db.execute_unprepared("UPDATE drivers SET is_online = false, updated_at = NOW()")
            .await
            .expect("set all drivers offline");

        let (uid, phone, token) = signup_rider(&app).await;
        users.push((uid, phone));
        let (create_status, ride_json) = send_json(
            app.clone(),
            "POST",
            "/api/v1/rides",
            Some(&token),
            Some(&format!("zero-drv-{}", Uuid::new_v4())),
            Some(yaba_to_lekki_payload("gogo_basic")),
        )
        .await;
        assert_eq!(create_status, StatusCode::CREATED);
        let ride_id = ride_json["id"].as_str().unwrap();

        let (adv_status, adv_json) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/dev/rides/{ride_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(adv_status, StatusCode::OK);
        assert_eq!(adv_json["status"], "searching");
        assert!(adv_json["driver_id"].is_null());

        // Dev reset brings all 6 seeded drivers back online.
        let (reset_status, reset_json) =
            send_json(app, "POST", "/api/v1/dev/drivers/reset", None, None, None).await;
        assert_eq!(reset_status, StatusCode::OK);
        assert!(reset_json["online_drivers"].as_i64().unwrap() >= 6);
    }
    .await;

    cleanup_users(&db, &users).await;
    release_driver_test_lock(&lock_conn).await;
    result
}

#[tokio::test]
async fn single_rider_cannot_hold_two_active_rides() {
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();
    let (user_id, phone, token) = signup_rider(&app).await;

    let (first_status, first_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&format!("rider-first-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    assert_eq!(first_status, StatusCode::CREATED);
    let first_id = first_json["id"].as_str().unwrap();

    let (second_status, second_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&format!("rider-second-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_luxury")),
    )
    .await;
    assert_eq!(second_status, StatusCode::CONFLICT);
    assert_eq!(second_json["error"]["code"], "ACTIVE_RIDE_EXISTS");
    assert_eq!(second_json["error"]["active_ride_id"].as_str(), Some(first_id));

    // Scheduled rides are allowed alongside an active ride.
    let mut sched_payload = yaba_to_lekki_payload("gogo_basic");
    sched_payload["scheduled_for"] = json!((chrono::Utc::now() + chrono::Duration::hours(2)).to_rfc3339());
    let (sched_status, sched_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&format!("rider-sched-{}", Uuid::new_v4())),
        Some(sched_payload),
    )
    .await;
    assert_eq!(sched_status, StatusCode::CREATED);
    assert_eq!(sched_json["status"], "scheduled");
    let sched_id = sched_json["id"].as_str().unwrap();

    // Advancing the scheduled ride while another active ride exists returns 409 ACTIVE_RIDE_EXISTS.
    let (adv_conflict_status, adv_conflict_json) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/dev/rides/{sched_id}/advance"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(adv_conflict_status, StatusCode::CONFLICT);
    assert_eq!(adv_conflict_json["error"]["code"], "ACTIVE_RIDE_EXISTS");
    assert_eq!(
        adv_conflict_json["error"]["active_ride_id"].as_str(),
        Some(first_id)
    );

    // After cancelling the active ride, advancing the scheduled ride succeeds cleanly.
    let (cancel_status, _) = send_json(
        app.clone(),
        "POST",
        &format!("/api/v1/rides/{first_id}/cancel"),
        Some(&token),
        None,
        None,
    )
    .await;
    assert_eq!(cancel_status, StatusCode::OK);

    let (adv_ok_status, adv_ok_json) = send_json(
        app,
        "POST",
        &format!("/api/v1/dev/rides/{sched_id}/advance"),
        None,
        None,
        None,
    )
    .await;
    assert_eq!(adv_ok_status, StatusCode::OK);
    assert_eq!(adv_ok_json["status"], "searching");

    cleanup_users(&db, &[(user_id, phone)]).await;
}

#[tokio::test]
async fn idempotent_ride_booking_replay() {
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();
    let (user_id, phone, token) = signup_rider(&app).await;

    let idem_key = format!("idem-ride-{}", Uuid::new_v4());
    let payload = yaba_to_lekki_payload("gogo_share");

    let (first_status, first_json) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&idem_key),
        Some(payload.clone()),
    )
    .await;
    let (second_status, second_json) = send_json(
        app,
        "POST",
        "/api/v1/rides",
        Some(&token),
        Some(&idem_key),
        Some(payload),
    )
    .await;

    assert_eq!(first_status, StatusCode::CREATED);
    assert_eq!(second_status, StatusCode::CREATED);
    assert_eq!(first_json["id"], second_json["id"]);
    assert_eq!(first_json, second_json);

    let count: i64 = db
        .query_one_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM rides WHERE rider_id = $1",
            [user_id.into()],
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(count, 1);

    cleanup_users(&db, &[(user_id, phone)]).await;
}

#[tokio::test]
async fn strict_state_machine_and_cancel_rules() {
    // Unit checks matching Spec §5.2.
    assert!(can_transition(RideStatus::Scheduled, RideStatus::Searching));
    assert!(can_transition(RideStatus::Scheduled, RideStatus::Cancelled));
    assert!(!can_transition(RideStatus::Scheduled, RideStatus::Finished));
    assert!(can_transition(RideStatus::OnTrip, RideStatus::Finished));
    assert!(can_transition(RideStatus::OnTrip, RideStatus::Cancelled));
    assert!(!can_transition(RideStatus::Finished, RideStatus::Cancelled));
    assert!(!can_transition(RideStatus::Cancelled, RideStatus::Searching));

    let lock_conn = acquire_driver_test_lock().await;
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();
    let mut users = Vec::new();

    let result = async {
        // Leave only John Johnson online so freeing the driver is deterministic.
        db.execute_unprepared(
            "UPDATE drivers SET is_online = (plate_number = 'SAP-342-2X'), updated_at = NOW()",
        )
        .await
        .expect("isolate single driver");

        let (uid1, phone1, token1) = signup_rider(&app).await;
        users.push((uid1, phone1));
        let (uid2, phone2, token2) = signup_rider(&app).await;
        users.push((uid2, phone2));

        // 1. Advance ride 1 through searching -> driver_on_the_way -> arrived -> on_trip -> finished.
        let (c1, r1) = send_json(
            app.clone(),
            "POST",
            "/api/v1/rides",
            Some(&token1),
            Some(&format!("sm-1-{}", Uuid::new_v4())),
            Some(yaba_to_lekki_payload("gogo_basic")),
        )
        .await;
        assert_eq!(c1, StatusCode::CREATED);
        let r1_id = r1["id"].as_str().unwrap();

        for expected in ["driver_on_the_way", "arrived", "on_trip", "finished"] {
            let (s, j) = send_json(
                app.clone(),
                "POST",
                &format!("/api/v1/dev/rides/{r1_id}/advance"),
                None,
                None,
                None,
            )
            .await;
            assert_eq!(s, StatusCode::OK);
            assert_eq!(j["status"], expected);
        }

        // Cancelling finished -> 409 INVALID_STATE_TRANSITION.
        let (cancel_fin_s, cancel_fin_j) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/rides/{r1_id}/cancel"),
            Some(&token1),
            None,
            None,
        )
        .await;
        assert_eq!(cancel_fin_s, StatusCode::CONFLICT);
        assert_eq!(cancel_fin_j["error"]["code"], "INVALID_STATE_TRANSITION");

        // Advancing finished -> 409 INVALID_STATE_TRANSITION.
        let (adv_fin_s, adv_fin_j) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/dev/rides/{r1_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(adv_fin_s, StatusCode::CONFLICT);
        assert_eq!(adv_fin_j["error"]["code"], "INVALID_STATE_TRANSITION");

        // Verify scope=history includes finished ride.
        let (hist_s, hist_j) = send_json(
            app.clone(),
            "GET",
            "/api/v1/rides?scope=history",
            Some(&token1),
            None,
            None,
        )
        .await;
        assert_eq!(hist_s, StatusCode::OK);
        assert!(
            hist_j["rides"]
                .as_array()
                .unwrap()
                .iter()
                .any(|r| r["id"] == r1_id)
        );

        // 2. Book ride 2, advance to on_trip, insert both a pending and an accepted ride_share,
        // cancel during on_trip, verify cascade and that driver is freed for rider 2.
        let (c2, r2) = send_json(
            app.clone(),
            "POST",
            "/api/v1/rides",
            Some(&token1),
            Some(&format!("sm-2-{}", Uuid::new_v4())),
            Some(yaba_to_lekki_payload("gogo_share")),
        )
        .await;
        assert_eq!(c2, StatusCode::CREATED);
        let r2_id = r2["id"].as_str().unwrap();
        let r2_uuid = Uuid::parse_str(r2_id).unwrap();

        for expected in ["driver_on_the_way", "arrived", "on_trip"] {
            let (s, j) = send_json(
                app.clone(),
                "POST",
                &format!("/api/v1/dev/rides/{r2_id}/advance"),
                None,
                None,
                None,
            )
            .await;
            assert_eq!(s, StatusCode::OK);
            assert_eq!(j["status"], expected);
        }

        let pending_share_id = Uuid::new_v4();
        let accepted_share_id = Uuid::new_v4();
        db.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "INSERT INTO ride_shares (id, ride_id, owner_user_id, corider_user_id, initiated_by, corider_pickup_address, corider_destination_address, status) \
             VALUES ($1, $2, $3, $4, 'owner_invite', 'Yaba', 'Lekki', 'pending')",
            [pending_share_id.into(), r2_uuid.into(), uid1.into(), uid2.into()],
        ))
        .await
        .expect("insert pending test share");
        db.execute_raw(Statement::from_sql_and_values(
            DbBackend::Postgres,
            "INSERT INTO ride_shares (id, ride_id, owner_user_id, corider_user_id, initiated_by, corider_pickup_address, corider_destination_address, status) \
             VALUES ($1, $2, $3, $4, 'owner_invite', 'Yaba', 'Lekki', 'accepted')",
            [accepted_share_id.into(), r2_uuid.into(), uid1.into(), uid2.into()],
        ))
        .await
        .expect("insert accepted test share");

        let (cancel_on_trip_s, cancel_on_trip_j) = send_json(
            app.clone(),
            "POST",
            &format!("/api/v1/rides/{r2_id}/cancel"),
            Some(&token1),
            None,
            None,
        )
        .await;
        assert_eq!(cancel_on_trip_s, StatusCode::OK);
        assert_eq!(cancel_on_trip_j["status"], "cancelled");

        for share_id in [pending_share_id, accepted_share_id] {
            let share_status: String = db
                .query_one_raw(Statement::from_sql_and_values(
                    DbBackend::Postgres,
                    "SELECT status FROM ride_shares WHERE id = $1",
                    [share_id.into()],
                ))
                .await
                .unwrap()
                .unwrap()
                .try_get_by_index(0)
                .unwrap();
            assert_eq!(share_status, "cancelled");
        }

        // Next rider can now immediately receive the freed driver.
        let (c3, r3) = send_json(
            app.clone(),
            "POST",
            "/api/v1/rides",
            Some(&token2),
            Some(&format!("sm-3-{}", Uuid::new_v4())),
            Some(yaba_to_lekki_payload("gogo_basic")),
        )
        .await;
        assert_eq!(c3, StatusCode::CREATED);
        let r3_id = r3["id"].as_str().unwrap();

        let (adv3_s, adv3_j) = send_json(
            app,
            "POST",
            &format!("/api/v1/dev/rides/{r3_id}/advance"),
            None,
            None,
            None,
        )
        .await;
        assert_eq!(adv3_s, StatusCode::OK);
        assert_eq!(adv3_j["status"], "driver_on_the_way");
        assert_eq!(adv3_j["driver"]["plate_number"], "SAP-342-2X");
    }
    .await;

    cleanup_users(&db, &users).await;
    release_driver_test_lock(&lock_conn).await;
    result
}

#[tokio::test]
async fn ownership_isolation() {
    let boot = boot_test_app(true).await;
    let app = boot.router.expect("router should exist");
    let db = boot.app_context.db.clone();

    let (uid_a, phone_a, token_a) = signup_rider(&app).await;
    let (uid_b, phone_b, token_b) = signup_rider(&app).await;

    let (create_s, ride_j) = send_json(
        app.clone(),
        "POST",
        "/api/v1/rides",
        Some(&token_a),
        Some(&format!("own-{}", Uuid::new_v4())),
        Some(yaba_to_lekki_payload("gogo_basic")),
    )
    .await;
    assert_eq!(create_s, StatusCode::CREATED);
    let ride_id = ride_j["id"].as_str().unwrap();

    // Owner can read via GET /api/v1/rides/:id and scope=active.
    let (own_get_s, _) = send_json(
        app.clone(),
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(own_get_s, StatusCode::OK);

    let (own_list_s, own_list_j) = send_json(
        app.clone(),
        "GET",
        "/api/v1/rides?scope=active",
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(own_list_s, StatusCode::OK);
    assert!(
        own_list_j["rides"]
            .as_array()
            .unwrap()
            .iter()
            .any(|r| r["id"] == ride_id)
    );

    // Malformed query string (duplicate scalar key) on /rides returns JSON error envelope.
    let (bad_q_status, bad_q_json) = send_json(
        app.clone(),
        "GET",
        "/api/v1/rides?scope=active&scope=history",
        Some(&token_a),
        None,
        None,
    )
    .await;
    assert_eq!(bad_q_status, StatusCode::BAD_REQUEST);
    assert_eq!(bad_q_json["error"]["code"], "INVALID_REQUEST");
    assert!(bad_q_json["error"]["message"].is_string());

    // Rider B receives 404 on GET and POST cancel.
    let (b_get_s, b_get_j) = send_json(
        app.clone(),
        "GET",
        &format!("/api/v1/rides/{ride_id}"),
        Some(&token_b),
        None,
        None,
    )
    .await;
    assert_eq!(b_get_s, StatusCode::NOT_FOUND);
    assert_eq!(b_get_j["error"]["code"], "RIDE_NOT_FOUND");

    let (b_cancel_s, b_cancel_j) = send_json(
        app,
        "POST",
        &format!("/api/v1/rides/{ride_id}/cancel"),
        Some(&token_b),
        None,
        None,
    )
    .await;
    assert_eq!(b_cancel_s, StatusCode::NOT_FOUND);
    assert_eq!(b_cancel_j["error"]["code"], "RIDE_NOT_FOUND");

    cleanup_users(&db, &[(uid_a, phone_a), (uid_b, phone_b)]).await;
}
