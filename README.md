# GoGo Rides MVP

Rider-facing ride-booking MVP built as a monorepo with a **Rust (`loco.rs` + SeaORM + PostgreSQL 16)** backend and a **React Native (Expo SDK 58 + TypeScript + Expo Router)** mobile app.

> **Status:** **Wave 1 (Core MVP)** is live on `main` — phone + 4-digit OTP login, Lagos pickup/destination & ride-type selection, live 5-stage trip lifecycle with concurrency & idempotency enforcement, rating & payment, and `My Rides` history.  
> Wave 2 (splash/onboarding, email login, account creation, profile photo & payment setup, scheduling, two-rider ride sharing, and ride reporting) is planned next.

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

- **Localhost / iOS Simulator:**
  ```bash
  EXPO_PUBLIC_API_URL=http://localhost:5150 npx expo start
  ```

*(You can also run `make frontend-start` from the repo root for the default Expo dev server.)*

---

## Walkthrough: Playing Around With Wave 1

1. **Sign In (Phone + OTP)**
   - Enter any Nigerian phone number (e.g. `811-391-8452` → normalized to `+2348113918452`).
   - Enter dev OTP **`1234`** (enabled when `ENABLE_DEV_OTP=true`).
   - Want to test real OTP behavior? Check `make logs` for `"generated dev OTP"`. Codes expire after 5 minutes, wrong attempts lock after 5 tries, and requests are rate-limited to 5 per 15 minutes (`429`).

2. **Book a Ride**
   - Tap **Book a Ride** from the Home Hub (`Send a Package` and `Get a Moving Truck` show a `"Coming soon"` notice in Wave 1).
   - Pick **Current Location** (`4 Adeola Odeku St, Victoria Island`) or search seeded Lagos landmarks (`University of Lagos, Yaba`, `iFitness, Fara Park, Lekki`, `Novare Mall, Lekki`, `Ikeja City Mall`, `Lekki Phase 1`).
   - Swipe between **GoGo Basic**, **GoGo Luxury**, and **GoGo Share** to compare server-calculated **₦ (NGN)** fares (stored as integer kobo on the backend).
   - Tap **Request Pickup**. Double-tapping is safe — the app sends one `Idempotency-Key` per attempt so only one ride is created.

3. **Follow the Live Trip**
   - Active rides poll every 2 seconds in the foreground and automatically pause when backgrounded or finished.
   - The backend simulator auto-advances rides every **8 seconds**:
     `searching` → `driver_on_the_way` → `arrived` (`"Your driver has arrived."` with `John Johnson`, `Honda Civic`, `White`, `SAP-342-2X`, or another seeded driver) → `on_trip` → `finished`.
   - In dev builds (`__DEV__`), tap the floating **`Advance Stage`** pill on the active ride screen to step forward immediately.
   - Tap **View Ride Options** to share trip info via the native share sheet or **Cancel Ride** (cancelled trips appear with `₦0.00` in `My Rides`).

4. **Rate, Pay & View History**
   - When the trip reaches `finished`, submit a **1–5 star rating** and optional comment.
   - Tap **Proceed to Payment** and pick **Cash**, **Bank Transfer**, **USSD**, or **Credit/Debit Card** (mock label only — never enter real card details).
   - View the receipt and open **My Rides** from the Home Hub to browse monthly-grouped finished and cancelled trips.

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

### Manually advance a ride or reset drivers online
```bash
curl -X POST http://localhost:5150/api/v1/dev/rides/<RIDE_ID>/advance \
  -H "Authorization: Bearer $TOKEN"

curl -X POST http://localhost:5150/api/v1/dev/drivers/reset \
  -H "Authorization: Bearer $TOKEN"
```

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
- **Map fallback:** `RideMap` renders OpenStreetMap/Leaflet tiles inside a WebView and automatically falls back to a local SVG route preview if tiles are offline or unreachable.
