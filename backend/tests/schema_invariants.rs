use gogo_backend::fixtures::seed::seed_all;
use migration::Migrator;
use sea_orm::{
    ConnectOptions, ConnectionTrait, Database, DatabaseConnection, DbBackend, Statement,
    TransactionTrait,
};
use sea_orm_migration::MigratorTrait;

fn test_database_url() -> String {
    std::env::var("TEST_DATABASE_URL")
        .unwrap_or_else(|_| "postgres://gogo:gogo@localhost:5432/gogo_test".to_string())
}

async fn setup_db() -> DatabaseConnection {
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

    Database::connect(test_database_url())
        .await
        .expect("failed to connect to test database")
}

async fn exec_expect_constraint_err<C: ConnectionTrait>(
    conn: &C,
    sql: &str,
    expected_constraint_or_msg: &str,
) {
    conn.execute_unprepared("SAVEPOINT sp_invariant")
        .await
        .expect("failed to create savepoint");
    let res = conn.execute_unprepared(sql).await;
    conn.execute_unprepared("ROLLBACK TO SAVEPOINT sp_invariant")
        .await
        .expect("failed to rollback to savepoint");
    conn.execute_unprepared("RELEASE SAVEPOINT sp_invariant")
        .await
        .expect("failed to release savepoint");

    let err = res.expect_err("expected constraint violation error, but statement succeeded");
    let err_text = err.to_string();
    assert!(
        err_text.contains(expected_constraint_or_msg),
        "expected error containing `{expected_constraint_or_msg}`, got: {err_text}"
    );
}

async fn insert_user<C: ConnectionTrait>(conn: &C, phone: &str) -> String {
    let stmt = Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO users (id, phone) VALUES (gen_random_uuid(), $1) RETURNING id::text",
        [phone.into()],
    );
    let row = conn
        .query_one_raw(stmt)
        .await
        .expect("failed to insert test user")
        .expect("expected returned user id");
    row.try_get_by_index::<String>(0)
        .expect("failed to read user id")
}

async fn insert_driver<C: ConnectionTrait>(conn: &C, plate: &str) -> String {
    let stmt = Statement::from_sql_and_values(
        DbBackend::Postgres,
        "INSERT INTO drivers (id, full_name, vehicle_make_model, vehicle_color, plate_number, rating, supports_basic, supports_luxury, supports_share, is_online, current_lat, current_lng) \
         VALUES (gen_random_uuid(), 'Test Driver', 'Toyota Corolla', 'Black', $1, 4.80, true, false, true, true, 6.45, 3.40) \
         RETURNING id::text",
        [plate.into()],
    );
    let row = conn
        .query_one_raw(stmt)
        .await
        .expect("failed to insert test driver")
        .expect("expected returned driver id");
    row.try_get_by_index::<String>(0)
        .expect("failed to read driver id")
}

async fn insert_ride<C: ConnectionTrait>(
    conn: &C,
    rider_id: &str,
    driver_id: Option<&str>,
    ride_type: &str,
    status: &str,
) -> String {
    let driver_sql = match driver_id {
        Some(id) => format!("'{id}'::uuid"),
        None => "NULL".to_string(),
    };
    let sql = format!(
        "INSERT INTO rides (id, rider_id, driver_id, ride_type, status, pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng, distance_km, base_fare_kobo, discount_kobo, final_fare_kobo, payment_status, stage_updated_at) \
         VALUES (gen_random_uuid(), '{rider_id}'::uuid, {driver_sql}, '{ride_type}', '{status}', 'Pickup St', 6.4281, 3.4219, 'Dest St', 6.4474, 3.4723, 5.50, 500000, 0, 500000, 'unpaid', NOW()) \
         RETURNING id::text"
    );
    let row = conn
        .query_one_raw(Statement::from_string(DbBackend::Postgres, sql))
        .await
        .expect("failed to insert test ride")
        .expect("expected returned ride id");
    row.try_get_by_index::<String>(0)
        .expect("failed to read ride id")
}

#[tokio::test]
async fn user_requires_phone_or_email() {
    let db = setup_db().await;
    let txn = db.begin().await.expect("failed to begin txn");

    exec_expect_constraint_err(
        &txn,
        "INSERT INTO users (id, phone, email) VALUES (gen_random_uuid(), NULL, NULL)",
        "chk_users_contact",
    )
    .await;

    // Duplicate phone and duplicate email must also fail unique constraints.
    txn.execute_unprepared(
        "INSERT INTO users (id, phone, email) VALUES (gen_random_uuid(), '+2348011110001', 'dup-test@example.com')",
    )
    .await
    .expect("initial user insert should succeed");

    exec_expect_constraint_err(
        &txn,
        "INSERT INTO users (id, phone, email) VALUES (gen_random_uuid(), '+2348011110001', NULL)",
        "users_phone_key",
    )
    .await;

    exec_expect_constraint_err(
        &txn,
        "INSERT INTO users (id, phone, email) VALUES (gen_random_uuid(), NULL, 'dup-test@example.com')",
        "users_email_key",
    )
    .await;
}

#[tokio::test]
async fn driver_cannot_hold_two_active_rides() {
    let db = setup_db().await;
    let txn = db.begin().await.expect("failed to begin txn");

    let rider1 = insert_user(&txn, "+2348011110002").await;
    let rider2 = insert_user(&txn, "+2348011110003").await;
    let driver = insert_driver(&txn, "TST-DRV-01").await;

    let _ride1 = insert_ride(&txn, &rider1, Some(&driver), "gogo_basic", "driver_on_the_way").await;

    let sql = format!(
        "INSERT INTO rides (id, rider_id, driver_id, ride_type, status, pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng, distance_km, base_fare_kobo, discount_kobo, final_fare_kobo, payment_status, stage_updated_at) \
         VALUES (gen_random_uuid(), '{rider2}'::uuid, '{driver}'::uuid, 'gogo_basic', 'driver_on_the_way', 'Pickup', 6.4281, 3.4219, 'Dest', 6.4474, 3.4723, 5.00, 500000, 0, 500000, 'unpaid', NOW())"
    );
    exec_expect_constraint_err(&txn, &sql, "uq_rides_driver_active").await;
}

#[tokio::test]
async fn rider_cannot_hold_two_active_rides_but_can_schedule() {
    let db = setup_db().await;
    let txn = db.begin().await.expect("failed to begin txn");

    let rider = insert_user(&txn, "+2348011110004").await;
    let _active = insert_ride(&txn, &rider, None, "gogo_basic", "searching").await;
    let _scheduled = insert_ride(&txn, &rider, None, "gogo_basic", "scheduled").await;

    let sql = format!(
        "INSERT INTO rides (id, rider_id, driver_id, ride_type, status, pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng, distance_km, base_fare_kobo, discount_kobo, final_fare_kobo, payment_status, stage_updated_at) \
         VALUES (gen_random_uuid(), '{rider}'::uuid, NULL, 'gogo_basic', 'searching', 'Pickup', 6.4281, 3.4219, 'Dest', 6.4474, 3.4723, 5.00, 500000, 0, 500000, 'unpaid', NOW())"
    );
    exec_expect_constraint_err(&txn, &sql, "uq_rides_rider_active").await;

    let bad_rating_sql = format!(
        "INSERT INTO rides (id, rider_id, driver_id, ride_type, status, pickup_address, pickup_lat, pickup_lng, destination_address, destination_lat, destination_lng, distance_km, base_fare_kobo, discount_kobo, final_fare_kobo, payment_status, rating, stage_updated_at) \
         VALUES (gen_random_uuid(), '{rider}'::uuid, NULL, 'gogo_basic', 'finished', 'Pickup', 6.4281, 3.4219, 'Dest', 6.4474, 3.4723, 5.00, 500000, 0, 500000, 'unpaid', 6, NOW())"
    );
    exec_expect_constraint_err(&txn, &bad_rating_sql, "rides_rating_check").await;
}

#[tokio::test]
async fn ride_share_allows_only_one_accepted() {
    let db = setup_db().await;
    let txn = db.begin().await.expect("failed to begin txn");

    let owner = insert_user(&txn, "+2348011110005").await;
    let corider1 = insert_user(&txn, "+2348011110006").await;
    let corider2 = insert_user(&txn, "+2348011110007").await;
    let ride = insert_ride(&txn, &owner, None, "gogo_share", "searching").await;

    let first_sql = format!(
        "INSERT INTO ride_shares (id, ride_id, owner_user_id, corider_user_id, initiated_by, corider_pickup_address, corider_destination_address, status) \
         VALUES (gen_random_uuid(), '{ride}'::uuid, '{owner}'::uuid, '{corider1}'::uuid, 'corider_request', 'Yaba', 'Lekki', 'accepted')"
    );
    txn.execute_unprepared(&first_sql)
        .await
        .expect("first accepted share should succeed");

    let second_sql = format!(
        "INSERT INTO ride_shares (id, ride_id, owner_user_id, corider_user_id, initiated_by, corider_pickup_address, corider_destination_address, status) \
         VALUES (gen_random_uuid(), '{ride}'::uuid, '{owner}'::uuid, '{corider2}'::uuid, 'corider_request', 'VI', 'Lekki', 'accepted')"
    );
    exec_expect_constraint_err(&txn, &second_sql, "uq_ride_shares_one_accepted").await;
}

#[tokio::test]
async fn payment_ride_id_unique() {
    let db = setup_db().await;
    let txn = db.begin().await.expect("failed to begin txn");

    let rider = insert_user(&txn, "+2348011110008").await;
    let ride = insert_ride(&txn, &rider, None, "gogo_basic", "finished").await;
    let ride2 = insert_ride(&txn, &rider, None, "gogo_basic", "finished").await;

    let first_sql = format!(
        "INSERT INTO payments (id, ride_id, payer_user_id, amount_kobo, method, status, reference) \
         VALUES (gen_random_uuid(), '{ride}'::uuid, '{rider}'::uuid, 500000, 'cash', 'succeeded', 'REF-TEST-001')"
    );
    txn.execute_unprepared(&first_sql)
        .await
        .expect("first payment insert should succeed");

    let dup_ride_sql = format!(
        "INSERT INTO payments (id, ride_id, payer_user_id, amount_kobo, method, status, reference) \
         VALUES (gen_random_uuid(), '{ride}'::uuid, '{rider}'::uuid, 500000, 'cash', 'succeeded', 'REF-TEST-002')"
    );
    exec_expect_constraint_err(&txn, &dup_ride_sql, "payments_ride_id_key").await;

    let dup_ref_sql = format!(
        "INSERT INTO payments (id, ride_id, payer_user_id, amount_kobo, method, status, reference) \
         VALUES (gen_random_uuid(), '{ride2}'::uuid, '{rider}'::uuid, 500000, 'cash', 'succeeded', 'REF-TEST-001')"
    );
    exec_expect_constraint_err(&txn, &dup_ref_sql, "payments_reference_key").await;
}

#[tokio::test]
async fn seed_is_idempotent() {
    let db = setup_db().await;

    seed_all(&db).await.expect("first seed_all should succeed");
    seed_all(&db).await.expect("second seed_all should succeed");

    let driver_count: i64 = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM drivers".to_string(),
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(driver_count, 6, "expected exactly 6 seeded drivers");

    let online_count: i64 = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM drivers WHERE is_online = true".to_string(),
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(online_count, 6, "expected all 6 seeded drivers to be online");

    let luxury_count: i64 = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM drivers WHERE supports_luxury = true".to_string(),
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert!(luxury_count >= 2, "expected at least 2 luxury-capable drivers");

    let john = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT full_name, vehicle_make_model, vehicle_color, supports_basic, supports_luxury, supports_share, rating::float8 \
             FROM drivers WHERE plate_number = 'SAP-342-2X'".to_string(),
        ))
        .await
        .unwrap()
        .expect("expected seeded driver SAP-342-2X");
    assert_eq!(john.try_get_by_index::<String>(0).unwrap(), "John Johnson");
    assert_eq!(john.try_get_by_index::<String>(1).unwrap(), "Honda Civic");
    assert_eq!(john.try_get_by_index::<String>(2).unwrap(), "White");
    assert!(john.try_get_by_index::<bool>(3).unwrap());
    assert!(!john.try_get_by_index::<bool>(4).unwrap());
    assert!(john.try_get_by_index::<bool>(5).unwrap());
    assert!((john.try_get_by_index::<f64>(6).unwrap() - 4.9).abs() < 1e-6);

    let corider_count: i64 = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT COUNT(*)::bigint FROM users WHERE phone IN ('+2348000000001', '+2348000000002')".to_string(),
        ))
        .await
        .unwrap()
        .unwrap()
        .try_get_by_index(0)
        .unwrap();
    assert_eq!(corider_count, 2, "expected exactly 2 seeded co-rider users");

    let alex = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT full_name, rating_avg::float8 FROM users WHERE phone = '+2348000000001'".to_string(),
        ))
        .await
        .unwrap()
        .expect("expected Alexandra seeded user");
    assert_eq!(alex.try_get_by_index::<String>(0).unwrap(), "Alexandra");
    assert!((alex.try_get_by_index::<f64>(1).unwrap() - 4.1).abs() < 1e-6);

    let peter = db
        .query_one_raw(Statement::from_string(
            DbBackend::Postgres,
            "SELECT full_name, rating_avg::float8 FROM users WHERE phone = '+2348000000002'".to_string(),
        ))
        .await
        .unwrap()
        .expect("expected Peter Collins seeded user");
    assert_eq!(peter.try_get_by_index::<String>(0).unwrap(), "Peter Collins");
    assert!((peter.try_get_by_index::<f64>(1).unwrap() - 4.7).abs() < 1e-6);
}
