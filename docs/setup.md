# Setup & Running Locally

This guide covers everything needed to run the GoGo Rides backend and mobile app on macOS (or Linux for backend + Android).

## Prerequisites

- **Docker Desktop** — runs PostgreSQL 16 and the containerized Rust backend.
- **Node.js LTS** via [`nvm`](https://github.com/nvm-sh/nvm) (`~/.nvm`).
- **One or more mobile targets:**
  - **Android Studio / Android Emulator** (`adb` on `PATH` or at `~/Library/Android/sdk/platform-tools/adb`).
  - **Xcode + iOS Simulator** (macOS only).
  - **Physical phone** with **Expo Go** installed on the same Wi-Fi network as your machine.
- **Rust / Cargo (`1.99+`)** — optional; only needed if you run `cargo test` or `cargo run` outside Docker.

---

## 1. Run the Backend

### Option A: Docker Compose (Recommended)

From the repository root:

```bash
make up
```

This builds and starts:
- **`postgres`** (`postgres:16-alpine`) on `localhost:5432` — `docker/postgres/init.sql` creates both `gogo_dev` and `gogo_test` on first boot.
- **`backend`** on `http://localhost:5150` — `backend/entrypoint.sh` runs SeaORM migrations and idempotent seeding (`6` Lagos drivers + `2` demo co-riders) on startup.

Persistent named Docker volumes:
- `gogo_pgdata` → `/var/lib/postgresql/data` (database state)
- `gogo_uploads` → `/app/uploads` (uploaded user profile pictures)

Verify health and inspect logs:

```bash
curl http://localhost:5150/api/v1/health
# {"db":"connected","status":"ok"}

make logs
```

Stop services **without** deleting data or uploaded avatars:

```bash
make down
```

*(Only pass `docker compose down -v` if you explicitly want to wipe both database and uploaded avatars.)*

### Option B: Run Locally via Cargo (Outside Docker)

Start PostgreSQL only, then migrate, seed, and run:

```bash
docker compose up -d postgres
cd backend
cp .env.example .env   # optional — development.yaml provides matching defaults
make -C .. migrate
make -C .. seed
make -C .. backend-run
```

---

## 2. Run the Mobile App (Expo)

In a second terminal:

```bash
source ~/.nvm/nvm.sh && nvm use --lts
cd frontend
npm install   # first time only
```

The app automatically derives the backend URL from Expo's `hostUri` (`frontend/src/lib/apiClient.ts`):
- On **Android Emulator** with `adb reverse`: `127.0.0.1:8081` → `http://127.0.0.1:5150`
- On **iOS Simulator**: `localhost:8081` → `http://localhost:5150`
- On a **physical phone** via Wi-Fi: `<MAC_LAN_IP>:8081` → `http://<MAC_LAN_IP>:5150`

You can override this anytime with `EXPO_PUBLIC_API_URL`.

### Android Emulator

1. Start your emulator from Android Studio (or `~/Library/Android/sdk/emulator/emulator @<AVD_NAME>`).
2. Forward backend and Metro ports to localhost:
   ```bash
   adb reverse tcp:5150 tcp:5150
   adb reverse tcp:8081 tcp:8081
   ```
3. Launch Expo:
   ```bash
   npx expo start --android
   ```

### iOS Simulator (macOS)

```bash
npx expo start --ios
```

If `xcrun simctl` fails with exit code `72`, point `xcode-select` at full Xcode (instead of CommandLineTools):

```bash
sudo xcode-select -s /Applications/Xcode.app/Contents/Developer
```

Or pass `DEVELOPER_DIR` for a single command without changing the system setting:

```bash
DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer npx expo start --ios
```

On first launch, Expo CLI automatically downloads and installs the matching Expo Go build onto the booted simulator.

### Physical Device (Expo Go)

Connect your phone to the same Wi-Fi network as your computer and run:

```bash
npx expo start
```

Scan the QR code in Expo Go (iOS Camera or Expo Go Android app). If your phone cannot reach the auto-detected IP, pass your LAN IP explicitly:

```bash
EXPO_PUBLIC_API_URL=http://$(ipconfig getifaddr en0):5150 npx expo start
```

---

## 3. Environment Variables

### Backend (`backend/.env.example` & `docker-compose.yml`)

| Variable | Dev Default | Production Default | Purpose |
| --- | --- | --- | --- |
| `DATABASE_URL` | `postgres://gogo:gogo@localhost:5432/gogo_dev` | required | Primary PostgreSQL connection URI |
| `TEST_DATABASE_URL` | `postgres://gogo:gogo@localhost:5432/gogo_test` | — | Integration test database URI |
| `JWT_SECRET` | dev-only secret in `development.yaml` | required | HS256 JWT signing secret (`>= 32` bytes recommended) |
| `ENABLE_DEV_OTP` | `true` | `false` | Enables `DEV_OTP_CODE` and logs generated OTP codes |
| `DEV_OTP_CODE` | `1234` | `""` | Fixed fallback 4-digit OTP accepted when `ENABLE_DEV_OTP=true` |
| `ENABLE_SIMULATOR` | `true` | `false` | Mounts `/api/v1/dev/*` simulator routes and background ticker |
| `SIMULATOR_AUTO_ADVANCE_SECS` | `8` | `0` | Seconds between automatic ride-stage transitions (`0` disables) |
| `RUN_SEED_ON_START` | `true` (`docker-compose.yml`) | `false` | Runs idempotent `db seed` in `entrypoint.sh` before booting server |
| `UPLOADS_DIR` | `uploads` (`/app/uploads` in Docker) | `uploads` | Directory where uploaded avatars are stored and served at `/uploads/*` |
| `PORT` | `5150` | `5150` | HTTP server listen port |

### Frontend

| Variable | Default | Purpose |
| --- | --- | --- |
| `EXPO_PUBLIC_API_URL` | Auto-resolved from Expo `hostUri` (fallback `http://10.0.2.2:5150`) | Explicit backend base URL without trailing slash |

---

## 4. `Makefile` Targets

| Target | Command |
| --- | --- |
| `make up` | `docker compose up -d` (starts Postgres + backend) |
| `make down` | `docker compose down` (stops containers, keeps volumes) |
| `make logs` | `docker compose logs -f` |
| `make migrate` | `cd backend && cargo run -- db migrate` |
| `make seed` | `cd backend && cargo run -- db seed` |
| `make test` | `cargo test --manifest-path backend/Cargo.toml` |
| `make backend-run` | `cd backend && cargo run -- start` |
| `make frontend-start` | Runs `adb reverse tcp:5150 tcp:5150` (best-effort) + `npx expo start` |
| `make deploy` | `docker compose build backend` |

---

## 5. Troubleshooting

- **Android `spawn emulator ENOENT` or `adb: command not found`:** Add the Android SDK tools to your shell profile (`~/.zshrc`):
  ```bash
  export ANDROID_HOME="$HOME/Library/Android/sdk"
  export PATH="$ANDROID_HOME/emulator:$ANDROID_HOME/platform-tools:$PATH"
  ```
- **iOS `xcrun simctl help exited with non-zero code: 72`:** Run `sudo xcode-select -s /Applications/Xcode.app/Contents/Developer` or prefix with `DEVELOPER_DIR=/Applications/Xcode.app/Contents/Developer`.
- **Android Emulator cannot reach `localhost:5150`:** Run `adb reverse tcp:5150 tcp:5150` and reload the app (`r` in Metro).
- **Port `5150` or `8081` already in use:** Inspect with `lsof -i :5150 -i :8081` and stop the stray process or run `make down`.
- **No available drivers when booking:** All 6 seeded drivers may be busy on active rides. Reset them with:
  ```bash
  curl -X POST http://localhost:5150/api/v1/dev/drivers/reset -H "Authorization: Bearer $TOKEN"
  ```
- **Map shows straight line or offline SVG preview:** OpenStreetMap tiles (`tile.openstreetmap.org`) or OSRM routing (`router.project-osrm.org`) may be unreachable from the device/emulator; the app falls back automatically without blocking booking.
