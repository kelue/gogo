use sea_orm::{ConnectionTrait, DatabaseConnection, DbErr};

const SEED_DRIVERS_SQL: &str = r#"
INSERT INTO drivers (
    id,
    full_name,
    vehicle_make_model,
    vehicle_color,
    plate_number,
    rating,
    supports_basic,
    supports_luxury,
    supports_share,
    is_online,
    current_lat,
    current_lng
) VALUES
    (
        '20000000-0000-4000-8000-000000000001',
        'John Johnson',
        'Honda Civic',
        'White',
        'SAP-342-2X',
        4.90,
        true,
        false,
        true,
        true,
        6.4281,
        3.4219
    ),
    (
        '20000000-0000-4000-8000-000000000002',
        'Tunde Bakare',
        'Mercedes-Benz E350',
        'Black',
        'LAG-881-LK',
        4.95,
        false,
        true,
        false,
        true,
        6.4474,
        3.4723
    ),
    (
        '20000000-0000-4000-8000-000000000003',
        'Chinedu Okafor',
        'Lexus ES 350',
        'Silver',
        'IKJ-204-AB',
        4.85,
        true,
        true,
        false,
        true,
        6.6018,
        3.3515
    ),
    (
        '20000000-0000-4000-8000-000000000004',
        'Amina Bello',
        'Toyota Corolla',
        'Grey',
        'YAB-519-CD',
        4.80,
        true,
        false,
        true,
        true,
        6.5158,
        3.3898
    ),
    (
        '20000000-0000-4000-8000-000000000005',
        'Seyi Adeyemi',
        'Hyundai Elantra',
        'Blue',
        'LND-772-EF',
        4.70,
        true,
        false,
        true,
        true,
        6.5059,
        3.3509
    ),
    (
        '20000000-0000-4000-8000-000000000006',
        'Emeka Nwosu',
        'Toyota Camry',
        'Dark Blue',
        'EPE-309-GH',
        4.88,
        true,
        false,
        true,
        true,
        6.4549,
        3.4346
    )
ON CONFLICT DO NOTHING
"#;

const SEED_CORIDER_USERS_SQL: &str = r#"
INSERT INTO users (
    id,
    phone,
    full_name,
    default_payment_method,
    rating_avg
) VALUES
    (
        '10000000-0000-4000-8000-000000000001',
        '+2348000000001',
        'Alexandra',
        'cash',
        4.10
    ),
    (
        '10000000-0000-4000-8000-000000000002',
        '+2348000000002',
        'Peter Collins',
        'cash',
        4.70
    )
ON CONFLICT DO NOTHING
"#;

pub async fn seed_all(db: &DatabaseConnection) -> Result<(), DbErr> {
    db.execute_unprepared(SEED_DRIVERS_SQL).await?;
    db.execute_unprepared(SEED_CORIDER_USERS_SQL).await?;
    Ok(())
}
