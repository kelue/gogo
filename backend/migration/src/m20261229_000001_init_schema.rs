use sea_orm_migration::prelude::*;

#[derive(DeriveMigrationName)]
pub struct Migration;

const UP_STATEMENTS: &[&str] = &[
    r#"
    CREATE TABLE users (
        id UUID PRIMARY KEY,
        phone TEXT UNIQUE NULL,
        email TEXT UNIQUE NULL,
        full_name TEXT NULL,
        password_hash TEXT NULL,
        avatar_url TEXT NULL,
        default_payment_method TEXT NOT NULL DEFAULT 'cash'
            CHECK (default_payment_method IN ('cash', 'bank_transfer', 'ussd', 'card')),
        card_display_label TEXT NULL,
        rating_avg NUMERIC(3,2) NOT NULL DEFAULT 5.00,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        CONSTRAINT chk_users_contact CHECK (phone IS NOT NULL OR email IS NOT NULL)
    )
    "#,
    r#"
    CREATE TABLE otp_codes (
        id UUID PRIMARY KEY,
        identifier TEXT NOT NULL,
        channel TEXT NOT NULL CHECK (channel IN ('phone', 'email')),
        code_hash TEXT NOT NULL,
        expires_at TIMESTAMPTZ NOT NULL,
        failed_attempts SMALLINT NOT NULL DEFAULT 0,
        consumed_at TIMESTAMPTZ NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE INDEX idx_otp_codes_identifier_created_at
        ON otp_codes (identifier, created_at DESC)
    "#,
    r#"
    CREATE TABLE drivers (
        id UUID PRIMARY KEY,
        full_name TEXT NOT NULL,
        vehicle_make_model TEXT NOT NULL,
        vehicle_color TEXT NOT NULL,
        plate_number TEXT NOT NULL UNIQUE,
        rating NUMERIC(3,2) NOT NULL,
        supports_basic BOOLEAN NOT NULL DEFAULT false,
        supports_luxury BOOLEAN NOT NULL DEFAULT false,
        supports_share BOOLEAN NOT NULL DEFAULT false,
        is_online BOOLEAN NOT NULL DEFAULT true,
        current_lat DOUBLE PRECISION,
        current_lng DOUBLE PRECISION,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE TABLE rides (
        id UUID PRIMARY KEY,
        rider_id UUID NOT NULL REFERENCES users(id),
        driver_id UUID NULL REFERENCES drivers(id),
        ride_type TEXT NOT NULL CHECK (ride_type IN ('gogo_basic', 'gogo_luxury', 'gogo_share')),
        status TEXT NOT NULL CHECK (status IN (
            'scheduled',
            'searching',
            'driver_on_the_way',
            'arrived',
            'on_trip',
            'finished',
            'cancelled'
        )),
        pickup_address TEXT NOT NULL,
        pickup_lat DOUBLE PRECISION NOT NULL,
        pickup_lng DOUBLE PRECISION NOT NULL,
        destination_address TEXT NOT NULL,
        destination_lat DOUBLE PRECISION NOT NULL,
        destination_lng DOUBLE PRECISION NOT NULL,
        scheduled_for TIMESTAMPTZ NULL,
        distance_km NUMERIC(8,2) NOT NULL,
        base_fare_kobo BIGINT NOT NULL,
        discount_kobo BIGINT NOT NULL DEFAULT 0,
        final_fare_kobo BIGINT NOT NULL,
        payment_status TEXT NOT NULL DEFAULT 'unpaid' CHECK (payment_status IN ('unpaid', 'paid')),
        rating SMALLINT NULL CHECK (rating IS NULL OR rating BETWEEN 1 AND 5),
        rating_comment TEXT NULL,
        stage_updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE UNIQUE INDEX uq_rides_driver_active
        ON rides (driver_id)
        WHERE driver_id IS NOT NULL
          AND status IN ('driver_on_the_way', 'arrived', 'on_trip')
    "#,
    r#"
    CREATE UNIQUE INDEX uq_rides_rider_active
        ON rides (rider_id)
        WHERE status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')
    "#,
    r#"
    CREATE INDEX idx_rides_rider_created_at
        ON rides (rider_id, created_at DESC)
    "#,
    r#"
    CREATE INDEX idx_rides_status_scheduled_for
        ON rides (status, scheduled_for)
        WHERE status = 'scheduled'
    "#,
    r#"
    CREATE TABLE ride_shares (
        id UUID PRIMARY KEY,
        ride_id UUID NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
        owner_user_id UUID NOT NULL REFERENCES users(id),
        corider_user_id UUID NOT NULL REFERENCES users(id),
        initiated_by TEXT NOT NULL CHECK (initiated_by IN ('owner_invite', 'corider_request')),
        corider_pickup_address TEXT NOT NULL,
        corider_destination_address TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('pending', 'accepted', 'declined', 'cancelled')),
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE UNIQUE INDEX uq_ride_shares_one_accepted
        ON ride_shares (ride_id)
        WHERE status = 'accepted'
    "#,
    r#"
    CREATE TABLE payments (
        id UUID PRIMARY KEY,
        ride_id UUID NOT NULL UNIQUE REFERENCES rides(id),
        payer_user_id UUID NOT NULL REFERENCES users(id),
        amount_kobo BIGINT NOT NULL,
        method TEXT NOT NULL CHECK (method IN ('cash', 'bank_transfer', 'ussd', 'card')),
        status TEXT NOT NULL CHECK (status IN ('succeeded')),
        reference TEXT NOT NULL UNIQUE,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE TABLE ride_reports (
        id UUID PRIMARY KEY,
        ride_id UUID NOT NULL REFERENCES rides(id),
        reporter_user_id UUID NOT NULL REFERENCES users(id),
        category TEXT NOT NULL CHECK (category IN (
            'unsafe_driver_behaviour',
            'incorrect_fare',
            'vehicle_problems',
            'other'
        )),
        details TEXT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
    "#,
    r#"
    CREATE TABLE idempotency_keys (
        idempotency_key TEXT NOT NULL,
        user_id UUID NOT NULL,
        endpoint TEXT NOT NULL,
        request_hash TEXT NOT NULL,
        status_code SMALLINT NOT NULL,
        response_body JSONB NOT NULL,
        created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
        PRIMARY KEY (idempotency_key, user_id, endpoint)
    )
    "#,
];

const DOWN_STATEMENTS: &[&str] = &[
    "DROP TABLE IF EXISTS idempotency_keys",
    "DROP TABLE IF EXISTS ride_reports",
    "DROP TABLE IF EXISTS payments",
    "DROP TABLE IF EXISTS ride_shares",
    "DROP TABLE IF EXISTS rides",
    "DROP TABLE IF EXISTS drivers",
    "DROP TABLE IF EXISTS otp_codes",
    "DROP TABLE IF EXISTS users",
];

#[async_trait::async_trait]
impl MigrationTrait for Migration {
    async fn up(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        for stmt in UP_STATEMENTS {
            db.execute_unprepared(stmt).await?;
        }
        Ok(())
    }

    async fn down(&self, manager: &SchemaManager) -> Result<(), DbErr> {
        let db = manager.get_connection();
        for stmt in DOWN_STATEMENTS {
            db.execute_unprepared(stmt).await?;
        }
        Ok(())
    }
}
