# Architecture & Design

## Monorepo Layout

```text
.
├── backend/
│   ├── config/         # development.yaml, test.yaml, production.yaml
│   ├── migration/      # SeaORM SQL migration & partial unique indexes
│   ├── src/
│   │   ├── common/     # auth/JWT/OTP helpers, ApiError envelope, idempotency
│   │   ├── controllers/# health, auth, locations, fares, rides, shares, dev
│   │   ├── domain/     # fares, locations, password, simulator, state_machine
│   │   └── fixtures/   # idempotent Lagos driver & co-rider seeds
│   ├── tests/          # 8 Postgres-backed integration test suites
│   ├── Dockerfile      # Multi-stage rust:1.99-slim -> debian:trixie-slim
│   └── entrypoint.sh   # Runs migrate (+ optional seed) then starts server
├── frontend/
│   ├── assets/figma/   # Bundled local SVGs & transparent PNG vehicle/UI assets
│   └── src/
│       ├── app/        # Expo Router groups: (auth)/ and (app)/
│       ├── components/ # RideMap, sheets, modals, booking helpers, ui/ primitives
│       ├── lib/        # apiClient, authStorage, avatarUpload, currency, phone, routing, validation
│       ├── store/      # Zustand authStore & bookingStore
│       └── theme/      # Design tokens & typography
├── docker/postgres/    # init.sql (creates gogo_dev and gogo_test)
├── docs/               # Project documentation
├── docker-compose.yml  # PostgreSQL 16 + backend + named volumes
└── Makefile            # Common dev, DB, test, and build targets
```

---

## Database Schema & Enforced Invariants

Defined in `backend/migration/src/m20261229_000001_init_schema.rs`:

| Table | Purpose | Key Constraints |
| --- | --- | --- |
| `users` | Rider & co-rider accounts | `phone UNIQUE NULL`, `email UNIQUE NULL`, `chk_users_contact (phone IS NOT NULL OR email IS NOT NULL)`, `default_payment_method IN ('cash', 'bank_transfer', 'ussd', 'card')` |
| `otp_codes` | Hashed 4-digit OTP records | `channel IN ('phone', 'email')`, indexed by `(identifier, created_at DESC)` |
| `drivers` | Seeded Lagos driver fleet | `plate_number UNIQUE`, tier flags (`supports_basic`, `supports_luxury`, `supports_share`), `is_online`, lat/lng |
| `rides` | Scheduled, active, finished & cancelled trips | `ride_type` & `status` `CHECK` constraints, integer `*_kobo` fare columns, `payment_status IN ('unpaid', 'paid')`, `rating BETWEEN 1 AND 5` |
| `ride_shares` | Co-rider invites & requests | `initiated_by IN ('owner_invite', 'corider_request')`, `status IN ('pending', 'accepted', 'declined', 'cancelled')`, `ON DELETE CASCADE` on `ride_id` |
| `payments` | Settled trip payments | `ride_id UNIQUE` (at most one payment per ride), `reference UNIQUE`, `method CHECK`, `status = 'succeeded'` |
| `ride_reports` | Incident & safety reports | `category IN ('unsafe_driver_behaviour', 'incorrect_fare', 'vehicle_problems', 'other')` |
| `idempotency_keys` | Request deduplication store | Composite PK `(idempotency_key, user_id, endpoint)`, stores `request_hash`, `status_code`, and JSONB `response_body` |

### Partial Unique Indexes (Database-Level Concurrency Guarantees)

- **`uq_rides_driver_active`** — unique on `rides (driver_id)` where `driver_id IS NOT NULL AND status IN ('driver_on_the_way', 'arrived', 'on_trip')`. Guarantees a driver can never be assigned to two active rides simultaneously, even under concurrent booking races.
- **`uq_rides_rider_active`** — unique on `rides (rider_id)` where `status IN ('searching', 'driver_on_the_way', 'arrived', 'on_trip')`. Prevents a rider from holding two concurrent active trips while still allowing multiple `scheduled` rides.
- **`uq_ride_shares_one_accepted`** — unique on `ride_shares (ride_id)` where `status = 'accepted'`. Ensures only one co-rider share can be accepted per ride.

---

## Core Backend Mechanics

### Ride State Machine

```text
scheduled ──► searching ──► driver_on_the_way ──► arrived ──► on_trip ──► finished
    │             │                 │                │           │
    └─────────────┴─────────────────┴────────────────┴───────────┴──► cancelled
```

- Transitions move strictly forward; skipping stages returns `409 Conflict`.
- `finished` rides cannot be cancelled (`409`); `cancelled` or unfinished rides cannot be paid for (`409`).
- Scheduled rides can be edited (`PATCH /api/v1/rides/:id`) only while `status = 'scheduled'`; editing after promotion returns `409`.
- Cancelling a ride cascades any associated `ride_shares` to `cancelled`.

### Driver Matching & Concurrency

- Immediate bookings execute inside a PostgreSQL transaction using `SELECT ... FOR UPDATE SKIP LOCKED` against eligible online drivers matching the requested tier (`supports_basic`, `supports_luxury`, or `supports_share`).
- Combined with `uq_rides_driver_active`, concurrent booking bursts (tested with 10 riders racing for 1 driver) assign at most one winner; remaining requests stay safely in `searching`.

### Idempotency (`Idempotency-Key`)

- Mutation endpoints (`POST /api/v1/rides` and `POST /api/v1/rides/:id/pay`) persist responses in `idempotency_keys` keyed by `(idempotency_key, user_id, endpoint)`.
- Repeating the same key with the **same** payload hash replays the stored status code and JSON body without creating duplicate rides or payments.
- Reusing a key with a **different** payload returns `409 Conflict`.
- On the client, `IdempotencyKeyManager` (`frontend/src/lib/apiClient.ts`) keeps a stable UUID per logical mutation scope across retries/double-taps and clears it only after success or explicit reset.

### Server-Authoritative Fare Engine

Defined in `backend/src/domain/fares.rs` and `backend/src/domain/locations.rs`:

- **Geofence:** Coordinates must fall within Lagos bounds (`lat: 6.2..=6.9`, `lng: 2.9..=4.1`); otherwise the API returns `422 OUTSIDE_SERVICE_AREA`.
- **Distance:** Haversine formula with a `1.0 km` minimum billed distance.
- **Currency:** Stored and calculated strictly as integer Nigerian **kobo** (`₦1 = 100 kobo`), rounded to the nearest Naira:
  - `gogo_basic`: `₦2,500` base + `₦260/km` (4 seats)
  - `gogo_luxury`: `₦4,000` base + `₦380/km` (4 seats)
  - `gogo_share`: `₦2,000` base + `₦200/km` (1 seat)
- **Client price ignored:** Any fare or amount sent by the app is ignored on both booking and payment.
- **Share discount:** Accepting a `Gogo Share` applies a **25% discount** server-side once and updates `discount_kobo` and `final_fare_kobo`.

---

## Frontend Architecture

### Navigation & State

- **Expo Router** groups routes into `(auth)/` (onboarding, phone login, email login, OTP, complete-profile, profile-photo, payment-setup) and `(app)/` (home hub, booking flow, schedule picker, active/finished ride, report, My Rides, ride details).
- **Session & routing guard:** `frontend/src/app/_layout.tsx` hydrates the JWT from `expo-secure-store`, awaits font loading, shows the splash overlay briefly, and routes unauthenticated users to onboarding/login while authenticated users enter `(app)/`.
- **State management:** Zustand (`authStore`, `bookingStore`) for client session and draft booking state; TanStack Query for server caching, focus refreshes, and foreground-only `2s` polling on active rides (paused when backgrounded or terminal).

### Maps & Road-Following Routing

- **`RideMap`** (`frontend/src/components/RideMap.tsx`) renders monochrome OpenStreetMap tiles via Leaflet inside `react-native-webview`.
- **`routing.ts`** (`frontend/src/lib/routing.ts`) fetches real driving polylines from **OSRM** (`router.project-osrm.org/route/v1/driving/{lng},{lat};{lng},{lat}?overview=full&geometries=geojson`):
  - `4.5s` request timeout, `100`-entry in-memory cache (rounded to 5 decimal places / ~1m), and in-flight request deduplication.
  - Endpoints are stitched onto pickup/destination pins if OSRM snaps `> 0.0001°` away.
  - Injects geometry updates via `window.__gogoSetRoute(...)` without reloading the WebView.
  - Falls back cleanly to a straight line if OSRM is unreachable, and switches to a local **SVG route preview** (`OfflineSvgMap`) if Leaflet or map tiles fail/time out.
  - Simulated `on_trip` driver position snaps onto the actual road midpoint (`getPointAlongRoute(routeCoords, 0.5)`) instead of crossing Lagos Lagoon.

### Avatar Upload & Storage

- Expo SDK 58 replaces global `fetch` with WinterCG `expo/fetch`, whose multipart encoder rejects legacy React Native `{ uri, name, type }` objects.
- `frontend/src/lib/avatarUpload.ts` reads image bytes (via `ImagePicker` `base64: true`, pure JS decoder, or `fetch(uri).arrayBuffer()` fallback) and sends an Expo-compatible `{ name, type, bytes: async () => Uint8Array }` part.
- The backend verifies magic bytes (`JPEG`, `PNG`, or `WebP`), enforces a `5 MB` cap, writes `<uuid>.<ext>` to `UPLOADS_DIR` (`/app/uploads`, backed by Docker named volume `gogo_uploads`), stores `/uploads/<filename>` on `users.avatar_url`, and serves files via `tower_http::services::ServeDir`.
- Users without an uploaded photo display a crisp monochrome initials badge (`home-avatar-initials` / `profile-avatar-initials`).
- **Production upgrade path:** Isolate `uploads_dir()` / `tokio::fs::write` behind a storage trait to swap local disk for S3/R2/MinIO without changing API contracts or frontend code.

---

## Security & Simulation Boundaries

- **Authentication:** HS256 JWTs (`7`-day expiry) stored on device in `expo-secure-store`.
- **OTPs:** 4-digit codes SHA-256 hashed with per-row salt (`otp_id:code`), compared in constant time; `5`-minute TTL (`300s`), locked after `5` failed attempts, rate-limited at `5` requests per `15` minutes (`900s`).
- **Passwords:** Hashed with **Argon2id** before storage; requires `>= 8` chars, at least one uppercase letter, and at least one standard ASCII special character (`is_ascii_punctuation`). Because passwords are hashed and all SQL queries are parameterized, all ASCII punctuation symbols are safe.
- **Payment safety:** `PATCH /api/v1/me` rejects raw card numbers (PAN-like digit sequences) and CVVs; only safe labels (e.g., `Mock Visa •••• 4242`) are allowed.
- **Simulated components:** Drivers, SMS OTP delivery, and payment settlement are simulated for MVP scope. Never enter real payment details, BVNs, or ID documents.
