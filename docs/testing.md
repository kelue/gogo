# Testing & Demo Walkthrough

## Automated Tests

### Backend (Rust + PostgreSQL)

Ensure PostgreSQL is running with the `gogo_test` database (`docker compose up -d postgres`), then run:

```bash
make test
# equivalent to: cargo test --manifest-path backend/Cargo.toml
```

Suites included:
- **Unit tests (`src/domain/password.rs`):** password rule checks covering all ASCII special characters and negative cases.
- **Integration suites (`backend/tests/`):**
  - `auth_and_idempotency.rs` — OTP signup/login, expiry, 5-attempt lockout, rate limiting, dev OTP disabled mode, concurrent idempotency serialization & mismatch `409`.
  - `auth_profile.rs` — email login, profile completion & password rules, collision handling, raw PAN/CVV rejection, avatar type/size enforcement.
  - `health.rs` — `/api/v1/health` and error envelope shape.
  - `payments_and_history.rs` — server-authoritative payment amount, concurrent duplicate payment idempotency, double-pay `409`, cancelled/unfinished `409`, rating guards, `My Rides` scope filters.
  - `ride_sharing.rs` — invite unregistered `404`, pending preview vs accepted read/report, `simulate-corider`, 25% discount applied once, dual-accept race winner, cancel cascade, accept-after-terminal `409`.
  - `rides_core.rs` — fare estimate & Lagos geofence rejection, idempotent booking replay, client-sent fare ignored, rider exclusivity, ownership isolation, strict state machine, zero-free-driver `searching`, 10-riders-vs-1-driver concurrency race.
  - `scheduling_and_reports.rs` — schedule edit & past-time rejection, scheduled rides not blocking active booking, report authorization, concurrent edit-vs-promotion race.
  - `schema_invariants.rs` — DB-level `CHECK` constraints, partial unique indexes, and idempotent seeding.

### Frontend (TypeScript & Jest)

```bash
source ~/.nvm/nvm.sh && nvm use --lts
cd frontend
npx tsc --noEmit
npx jest
```

Current suites (`9` suites, `40` tests):
- `src/components/__tests__/RideMap.test.ts` — driver interpolation, road-snapped `on_trip` midpoint, Leaflet HTML & `window.__gogoSetRoute`, offline fallback hooks.
- `src/lib/__tests__/apiClient.test.ts` — base URL resolution, auth headers, `IdempotencyKeyManager`, error envelope parsing.
- `src/lib/__tests__/authRouting.test.ts` — auth/onboarding routing guards.
- `src/lib/__tests__/avatarUpload.test.ts` — base64 decoding, MIME/filename resolution, Expo SDK 58 `bytes()` `FormData` part, initials fallback.
- `src/lib/__tests__/currency.test.ts` — kobo-to-`₦` formatting.
- `src/lib/__tests__/rideHistory.test.ts` — monthly grouping & labels.
- `src/lib/__tests__/routing.test.ts` — OSRM `lng,lat` URL order, GeoJSON conversion, endpoint stitching, caching, deduplication, error fallback, L-shaped polyline interpolation.
- `src/lib/__tests__/validation.test.ts` — password length, uppercase, and ASCII special character rules.
- `src/store/__tests__/bookingStore.test.ts` — draft booking store actions & resets.

---

## Seeded Demo Accounts & Drivers

### Demo Rider Accounts

| Account | Phone | Email | Notes |
| --- | --- | --- | --- |
| **Ada Wave2** (rich history) | `811 555 0199` (`+2348115550199`) | `wave2.tester@gogo.ng` | Primary demo account with completed, cancelled, and scheduled rides |
| **Alexandra** | `+2348000000001` | — | Seeded co-rider (`4.1★`), used by `POST /api/v1/dev/rides/:id/simulate-corider` |
| **Peter Collins** | `+2348000000002` | — | Seeded co-rider (`4.7★`), good target for **Invite Co-Rider** |

When `ENABLE_DEV_OTP=true`, **`1234`** is always accepted as a 4-digit OTP (in addition to the random code printed in `make logs`).

### Seeded Lagos Drivers (6)

- **John Johnson** — White Honda Civic (`SAP-342-2X`, `4.90★`, Basic & Share)
- **Tunde Bakare** — Black Mercedes-Benz E350 (`LAG-881-LK`, `4.95★`, Luxury)
- **Chinedu Okafor** — Silver Lexus ES 350 (`IKJ-204-AB`, `4.85★`, Basic & Luxury)
- **Amina Bello** — Grey Toyota Corolla (`YAB-519-CD`, `4.80★`, Basic & Share)
- **Seyi Adeyemi** — Blue Hyundai Elantra (`LND-772-EF`, `4.70★`, Basic & Share)
- **Emeka Nwosu** — Dark Blue Toyota Camry (`EPE-309-GH`, `4.88★`, Basic & Share)

---

## End-to-End Manual Demo Checklist

1. **Splash & Onboarding:** Launch cold → splash screen transitions to 3 onboarding slides (`Skip`, `Next`, `Finish`).
2. **Auth & Account Setup:**
   - Sign in with phone (`811 555 0199`) + OTP (`1234`), or sign up with a new number to walk through **Create an Account** (accepts any ASCII special character in passwords), **Add a profile picture** (Take Photo / Choose Photo — persists in `gogo_uploads`), and **Add payment method**.
   - Confirm users with no uploaded photo show their monochrome **initials** circle on Home (not a stock portrait).
   - Sign in via **Log in with E-mail instead** using password or email OTP.
3. **Book a Ride (Main Flow):**
   - Home Hub → `+` → **Book a Ride**.
   - Select **Victoria Island** → **University of Lagos, Yaba**.
   - Verify the route line follows actual Lagos roads via OSRM instead of cutting across Lagos Lagoon.
   - Swipe between **GoGo Basic**, **GoGo Luxury**, and **GoGo Share** (`How it works` modal) to compare server-calculated `₦` fares.
   - Tap **Request Pickup**.
4. **Live Trip & Options:**
   - Watch stages auto-advance every `8s` (or tap **`Advance Stage`** in `__DEV__`): `searching` → `driver_on_the_way` → `arrived` → `on_trip` → `finished`.
   - Open **View Ride Options** → test **Share Ride Info** (native iOS/Android share sheet), **Report Ride** (`tel:112` button + 4 categories), or **Cancel Ride**.
5. **Ride Sharing (`Gogo Share`):**
   - Book a **GoGo Share** ride → tap **`Simulate Co-Rider`** (`Alexandra`) or **Invite Co-Rider** (`+2348000000002`).
   - Accept the share and confirm the **25% discount** updates the displayed fare.
6. **Rate, Pay & History:**
   - On `finished`, tap stars, focus **Add a comment (optional)** (confirm clean keyboard layout with no large gap), submit rating, and pay via **Cash / Bank Transfer / USSD / Mock Card**.
   - Open **My Rides** → verify scheduled card, monthly history grouping, and **Back to My Rides** navigation from both completed and scheduled ride details.
7. **Schedule & Edit:**
   - Book → **Schedule** → pick month/day/time → **Proceed** → **Schedule Ride**.
   - Open the scheduled ride from **My Rides → Scheduled Rides** → test **Edit Ride Details** and **Cancel Ride**.
