# GoGo Rides MVP

Rider-facing ride-booking MVP built as a monorepo with a **Rust (`loco.rs` + SeaORM + PostgreSQL 16)** backend and a **React Native (Expo SDK 58 + TypeScript + Expo Router)** mobile app.

## Documentation

Full guides live in [`docs/`](./docs/README.md):
- [Setup & Running Locally](./docs/setup.md) — Docker, Android Emulator, iOS Simulator, Expo Go, env vars, and troubleshooting
- [Architecture & Design](./docs/architecture.md) — Schema invariants, concurrency, idempotency, state machine, OSRM routing, avatar storage, and security
- [API Reference](./docs/api.md) — All `/api/v1/*` endpoints, headers, error envelope, and `curl` recipes
- [Testing & Demo Walkthrough](./docs/testing.md) — Backend/frontend test suites, seeded accounts, and manual checklist

---

## Repository Layout

```text
.
├── backend/            # Rust (loco-rs 1.4.0, SeaORM 2.0, Axum, PostgreSQL 16)
│   ├── config/         # development.yaml, test.yaml, production.yaml
│   ├── migration/      # SeaORM schema migrations & partial unique indexes
│   ├── src/            # controllers, domain logic, fixtures, auth, idempotency
│   ├── tests/          # Postgres-backed integration & concurrency tests
│   ├── Dockerfile      # Multi-stage rust:1.99-slim → debian:trixie-slim image
│   └── entrypoint.sh   # Runs migrate (+ optional seed) before starting server
├── frontend/           # Expo Managed (TypeScript, Expo Router, TanStack Query)
│   ├── assets/figma/   # Bundled local SVG assets
│   └── src/            # screens, RideMap (Leaflet + offline SVG), UI primitives
├── docker/postgres/    # init.sql (creates gogo_dev and gogo_test databases)
├── docker-compose.yml  # PostgreSQL 16 + backend API on http://localhost:5150
└── Makefile            # Common dev, DB, test, and deploy targets
```

---

## Prerequisites

- **Docker Desktop** (for PostgreSQL 16 and the containerized backend)
- **Node.js LTS** via `nvm` (`~/.nvm`)
- **Android Emulator** (`adb` / Android Studio) **or** **Expo Go** on a physical phone
- **Rust / Cargo** (`rustc 1.99+`) — only needed if running backend tests or `cargo run` locally outside Docker

---

## Quick Start (2 Terminals)

### 1. Start the Backend (Docker Compose)

From the repo root:

```bash
make up
```

This builds and starts:
- **PostgreSQL 16** on `localhost:5432` (creates both `gogo_dev` and `gogo_test`)
- **GoGo API** on `http://localhost:5150` (automatically runs migrations and seeds 6 Lagos drivers + 2 test co-riders on startup)

Verify it's healthy:

```bash
curl http://localhost:5150/api/v1/health
# {"db":"connected","status":"ok"}
```

View live server logs (including generated OTP codes and simulated trip transitions):

```bash
make logs
```

Stop everything when done:

```bash
make down
```

### 2. Start the Mobile App (Expo)

In a second terminal:

```bash
source ~/.nvm/nvm.sh && nvm use --lts
cd frontend
```

Pick your target:

- **Android Emulator (default):**
  ```bash
  adb reverse tcp:5150 tcp:5150   # forwards emulator localhost:5150 to your Mac
  npx expo start --android
  ```
  The app auto-detects the backend host from Expo's `hostUri` (so `127.0.0.1:8081` → `http://127.0.0.1:5150` on Android Emulator, and your Mac's LAN IP automatically on physical phones over Wi-Fi). You can override it anytime with `EXPO_PUBLIC_API_URL`.

- **Physical Phone (Expo Go on the same Wi-Fi):**
  Auto-detected via Expo's `hostUri` — or pass explicitly using `ipconfig getifaddr en0`:
  ```bash
  EXPO_PUBLIC_API_URL=http://<YOUR_MAC_LAN_IP>:5150 npx expo start
  ```

- **iOS Simulator (macOS):**
  ```bash
  npx expo start --ios
  ```
  *(If `xcrun simctl` fails with exit code 72, run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` or prefix with `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.)*

*(You can also run `make frontend-start` from the repo root for the default Expo dev server.)*

---

## Walkthrough: Playing Around With the Full MVP

1. **Splash, Onboarding & Auth**
   - First launch shows the Figma splash screen followed by 3 onboarding slides (`Fast rides`, `Swift deliveries`, `Seamless moves`) with `Skip`, `Next`, and `Finish`.
   - **Phone + OTP:** Enter any Nigerian phone number (e.g. `811-391-8452` → normalized to `+2348113918452`) and dev OTP **`1234`** (enabled when `ENABLE_DEV_OTP=true`). Real codes are logged via `make logs` (`"generated dev OTP"`), expire in 5 min, lock after 5 wrong attempts, and rate-limit at 5 requests per 15 min (`429`).
   - **Email Login:** Tap **Log in with E-mail instead** to sign in with either **Password** (`POST /api/v1/auth/login/email`) or **E-mail OTP**.
   - **New Account Setup:** First-time OTP sign-ups walk through **Create an Account** (full name, email, password rules: ≥8 chars, uppercase, any standard ASCII special character), **Add a profile picture** (camera/gallery multipart upload persisted to the `gogo_uploads` Docker volume and served at `/uploads/*`; users without a photo show an initials badge), and **Add payment method** (`Cash`, `Bank Transfer`, `USSD`, or mock card label `Mock Visa •••• 4242` — no real card numbers/CVVs accepted), ending with `"Account Created Successfully."`.

2. **Book or Schedule a Ride**
   - Tap **Book a Ride** from the Home Hub (`Send a Package` and `Get a Moving Truck` show a `"Coming soon"` notice).
   - Pick **Current Location** (`4 Adeola Odeku St, Victoria Island`) or search seeded Lagos landmarks (`University of Lagos, Yaba`, `iFitness, Fara Park, Lekki`, `Novare Mall, Lekki`, `Ikeja City Mall`, `Lekki Phase 1`).
   - Swipe between **GoGo Basic**, **GoGo Luxury**, and **GoGo Share** (selecting `Gogo Share` opens the `"How it works"` modal) to compare server-calculated **₦ (NGN)** fares stored as integer kobo.
   - Tap **Request Pickup** (idempotent via `Idempotency-Key`) or **Schedule** (date/time ≥5 min in the future → **Confirm Ride Details** → `"Ride Scheduled."`). Manage scheduled trips from **My Rides → Scheduled Rides** (**Edit Ride Details** via `PATCH /api/v1/rides/:id`, or **Cancel Ride**).

3. **Live Trip, Ride Sharing (`Gogo Share`) & Reporting**
   - Active rides poll every 2 seconds in the foreground and pause when backgrounded or finished.
   - The backend simulator auto-advances rides every **8 seconds**: `searching` → `driver_on_the_way` → `arrived` → `on_trip` → `finished`. In `__DEV__`, tap **`Advance Stage`** to step immediately.
   - On active **`Gogo Share`** rides, tap **Invite Co-Rider** (e.g. `+2348000000002` for `Peter Collins`) or, in `__DEV__`, **`Simulate Co-Rider`** (`Alexandra`, `4.1/5.0`). Accepting a share applies a **25% co-rider discount** server-side and updates the fare immediately.
   - Tap **View Ride Options** to **Share Ride Info**, **Report Ride** (with `Call Emergency Services` `tel:112`, 4 issue categories, optional details), or **Cancel Ride**.

4. **Rate, Pay & View History**
   - When the trip reaches `finished`, submit a **1–5 star rating** and optional comment, then tap **Proceed to Payment** (`Cash`, `Bank Transfer`, `USSD`, or mock card label).
   - Open **My Rides** from the Home Hub to browse **Scheduled Rides** and monthly-grouped finished/cancelled trips.

### Seeded Demo Accounts & Drivers
- **Drivers (6 Lagos drivers):** e.g., `John Johnson` (`White Honda Civic · SAP-342-2X`, `4.9★`, Basic & Share), `Tunde Bakare` (`Black Mercedes-Benz E350 · LAG-881-LK`, `4.95★`, Luxury).
- **Seeded Co-Riders:** `Alexandra` (`+2348000000001`, `4.1★` — used by `simulate-corider`) and `Peter Collins` (`+2348000000002`, `4.7★`).

---

## Useful API & Simulator `curl` Examples

### Check health & search Lagos locations
```bash
curl http://localhost:5150/api/v1/health
curl "http://localhost:5150/api/v1/locations?q=lekki"
```

### Get a JWT token via OTP
```bash
curl -X POST http://localhost:5150/api/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"channel":"phone","identifier":"+2348113918452"}'

TOKEN=$(curl -s -X POST http://localhost:5150/api/v1/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"channel":"phone","identifier":"+2348113918452","code":"1234"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")
```

### Estimate fares & test Lagos geofence (`422 OUTSIDE_SERVICE_AREA`)
```bash
# Valid Lagos route (Yaba → Lekki)
curl -X POST http://localhost:5150/api/v1/fares/estimate \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":6.5158,"pickup_lng":3.3898,"destination_lat":6.4698,"destination_lng":3.6001}'

# Out-of-bounds coordinates → 422 OUTSIDE_SERVICE_AREA
curl -i -X POST http://localhost:5150/api/v1/fares/estimate \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":37.42,"pickup_lng":-122.08,"destination_lat":6.4698,"destination_lng":3.6001}'
```

### Test idempotent ride booking (same `Idempotency-Key` returns the same ride)
```bash
curl -X POST http://localhost:5150/api/v1/rides \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-book-001" \
  -d '{
    "ride_type": "gogo_basic",
    "pickup_address": "4 Adeola Odeku St, Victoria Island",
    "pickup_lat": 6.4281,
    "pickup_lng": 3.4219,
    "destination_address": "iFitness, Fara Park, Lekki",
    "destination_lat": 6.4698,
    "destination_lng": 3.6001
  }'
```

### Manually advance a ride, simulate a co-rider, or reset drivers online
```bash
curl -X POST http://localhost:5150/api/v1/dev/rides/<RIDE_ID>/advance \
  -H "Authorization: Bearer $TOKEN"

curl -X POST http://localhost:5150/api/v1/dev/rides/<SHARE_RIDE_ID>/simulate-corider \
  -H "Authorization: Bearer $TOKEN"

curl -X POST http://localhost:5150/api/v1/dev/drivers/reset \
  -H "Authorization: Bearer $TOKEN"
```

### Endpoints Summary
- **Auth & Profile:** `POST /api/v1/auth/login/email`, `POST /api/v1/auth/complete-profile`, `PATCH /api/v1/me`, `POST /api/v1/me/avatar` (JPEG/PNG/WebP ≤5 MB, magic-byte checked, served under `/uploads/*`)
- **Scheduling & Reports:** `PATCH /api/v1/rides/:id` (scheduled rides only, `409` once promoted), `POST /api/v1/rides/:id/report`
- **Ride Sharing:** `GET /api/v1/rides/:id/shares`, `POST /api/v1/rides/:id/shares`, `GET /api/v1/shares/incoming`, `POST /api/v1/shares/:share_id/{accept,decline,cancel}`

---

## `Makefile` Targets & Tests

| Command | Description |
|---|---|
| `make up` | Build and start PostgreSQL + backend via Docker Compose |
| `make down` | Stop Docker Compose services |
| `make logs` | Tail backend container logs |
| `make migrate` | Run SeaORM migrations against `gogo_dev` |
| `make seed` | Seed Lagos drivers & test co-riders idempotently |
| `make test` | Run backend integration test suite (`cargo test`) |
| `make backend-run` | Run backend locally via Cargo (outside Docker) |
| `make frontend-start` | Start Expo dev server in `/frontend` |
| `make deploy` | Build and restart the stack via Docker Compose |

Run checks directly:

```bash
# Backend integration tests (requires Postgres running with gogo_test)
cargo test --manifest-path backend/Cargo.toml

# Frontend TypeScript & Jest unit tests
source ~/.nvm/nvm.sh && cd frontend && npx tsc --noEmit && npx jest
```

---

## Environment Variables (`backend/.env.example`)

| Variable | Dev Default | Purpose |
|---|---|---|
| `DATABASE_URL` | `postgres://gogo:gogo@localhost:5432/gogo_dev` | Primary PostgreSQL connection |
| `TEST_DATABASE_URL` | `postgres://gogo:gogo@localhost:5432/gogo_test` | Integration test database |
| `JWT_SECRET` | dev default in `development.yaml` | HS256 signing secret (required in production) |
| `ENABLE_DEV_OTP` | `true` (`false` in prod) | Logs OTPs and enables `DEV_OTP_CODE` |
| `DEV_OTP_CODE` | `1234` (`""` in prod) | Fixed test code when `ENABLE_DEV_OTP=true` |
| `ENABLE_SIMULATOR` | `true` (`false` in prod) | Mounts `/api/v1/dev/*` simulator routes |
| `SIMULATOR_AUTO_ADVANCE_SECS` | `8` (`0` in test/prod) | Background auto-advance ticker interval (`0` disables) |
| `RUN_SEED_ON_START` | `true` (in `docker-compose.yml`) | Runs idempotent `db seed` in container entrypoint |

---

## Simulation & Safety Notes

- **Drivers, OTPs, and payments are simulated** — no real SMS or payment charges occur.
- **Never enter real card numbers, CVVs, bank account details, BVNs, or ID documents.** Only safe mock labels (e.g., `Cash`, `Bank Transfer`, `USSD`, `Credit/Debit Card`) are used.
- **Map & routing:** `RideMap` renders monochrome OpenStreetMap/Leaflet tiles inside a WebView with road-following driving polylines from **OSRM** (`router.project-osrm.org`, cached in memory with `4.5s` timeout and straight-line fallback). If tiles are offline or unreachable, it falls back automatically to a local SVG route preview.
