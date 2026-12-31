# API Reference

## Conventions

- **API Base URL:** `http://localhost:5150/api/v1`
- **Static Uploads:** `http://localhost:5150/uploads/<filename>`
- **Authentication:** `Authorization: Bearer <jwt>` (required on all endpoints except `/health`, `/locations`, `/fares/estimate`, `/auth/otp/*`, and `/auth/login/email`).
- **Idempotency:** Pass `Idempotency-Key: <unique-string>` on `POST /rides` and `POST /rides/:id/pay` to make retries safe. Reusing a key with a different payload returns `409 Conflict`.
- **Standard Error Envelope:**
  ```json
  {
    "error": {
      "code": "ERROR_CODE",
      "message": "Human-readable explanation"
    }
  }
  ```

---

## Health & Locations

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /health` | No | Returns `{"status":"ok","db":"connected"}` |
| `GET /locations?q=<query>` | No | Searches the 8 seeded Lagos landmarks (returns all when `q` is omitted) |

---

## Auth & Profile

| Method & Path | Auth | Description |
| --- | --- | --- |
| `POST /auth/otp/request` | No | Sends (logs in dev) a 4-digit OTP. Body: `{"channel":"phone"\|"email","identifier":"..."}`. Rate-limited: 5 req / 15 min (`429 RATE_LIMITED`). TTL: `300s`. |
| `POST /auth/otp/verify` | No | Verifies OTP and returns `{ token, user, is_new_user }`. Locks after 5 wrong attempts (`OTP_LOCKED`). |
| `POST /auth/login/email` | No | Email + password login. Body: `{"email":"...","password":"..."}`. Returns `{ token, user }` or `401 INVALID_CREDENTIALS`. |
| `POST /auth/complete-profile` | Yes | Updates `full_name`, optional `email`, and optional `password` (`>= 8` chars, uppercase, ASCII special character). |
| `GET /me` | Yes | Returns current `UserDto` (never includes `password_hash`). |
| `PATCH /me` | Yes | Updates profile fields including `default_payment_method` (`cash`, `bank_transfer`, `ussd`, `card`) and optional masked `card_display_label`. Rejects raw PAN/CVV. |
| `POST /me/avatar` | Yes | `multipart/form-data` with field `avatar`. Accepts `JPEG`, `PNG`, or `WebP` (magic-byte checked) up to `5 MB`. Returns updated `UserDto` with `avatar_url`. |

---

## Fares

| Method & Path | Auth | Description |
| --- | --- | --- |
| `POST /fares/estimate` | No | Calculates server-authoritative `₦` fares (integer kobo) for `gogo_basic`, `gogo_luxury`, and `gogo_share`. Returns `422 OUTSIDE_SERVICE_AREA` if coords fall outside Lagos (`6.2–6.9°N`, `2.9–4.1°E`). |

Example body:

```json
{
  "pickup_lat": 6.4281,
  "pickup_lng": 3.4219,
  "destination_lat": 6.5158,
  "destination_lng": 3.3898
}
```

---

## Rides

| Method & Path | Auth | Description |
| --- | --- | --- |
| `POST /rides` | Yes | Books an immediate or scheduled ride (include optional `scheduled_for` ISO timestamp >= 5 min in the future). Supports `Idempotency-Key`. Server ignores any client-sent fare. |
| `GET /rides?scope=active\|scheduled\|history` | Yes | Lists rides belonging to the authenticated user (or accepted shared rides) filtered by scope. |
| `GET /rides/:id` | Yes | Returns full ride details (owner or accepted co-rider only). |
| `PATCH /rides/:id` | Yes | Edits a `scheduled` ride (`ride_type`, destination, or `scheduled_for`). Returns `409` if already promoted or terminal. |
| `POST /rides/:id/cancel` | Yes | Cancels a non-terminal ride and cascades any shares to `cancelled`. Returns `409` if `finished`. |
| `POST /rides/:id/rate` | Yes | Submits a `1–5` star rating and optional comment on a `finished` ride. |
| `POST /rides/:id/pay` | Yes | Settles a `finished` ride using the server-calculated `final_fare_kobo`. Supports `Idempotency-Key`. Returns `409` if unfinished, cancelled, or already paid with a new key. |
| `POST /rides/:id/report` | Yes | Files a report (`unsafe_driver_behaviour`, `incorrect_fare`, `vehicle_problems`, or `other`) with optional `details`. Owner or accepted co-rider only. |

---

## Ride Sharing (`Gogo Share`)

| Method & Path | Auth | Description |
| --- | --- | --- |
| `GET /rides/:id/shares` | Yes | Lists shares for a ride (accessible to owner and participating co-rider). |
| `POST /rides/:id/shares` | Yes | Invites a registered GoGo user (`{"mode":"owner_invite","invitee_identifier":"+234..."}`) or requests to join. Returns `404` if invitee is unregistered. |
| `GET /shares/incoming` | Yes | Lists pending share invitations/requests for the current user. |
| `POST /shares/:share_id/accept` | Yes | Accepts a pending share, applying the 25% co-rider discount once. Enforces `uq_ride_shares_one_accepted` (`409` on race/finished/cancelled). |
| `POST /shares/:share_id/decline` | Yes | Declines a pending share. |
| `POST /shares/:share_id/cancel` | Yes | Cancels a share. |

---

## Dev Simulator Endpoints

Mounted **only** when `ENABLE_SIMULATOR=true` (disabled in `production.yaml`).

| Method & Path | Auth | Description |
| --- | --- | --- |
| `POST /dev/rides/:id/advance` | Yes | Steps a ride one stage forward (`searching` → `driver_on_the_way` → `arrived` → `on_trip` → `finished`). |
| `POST /dev/rides/:id/simulate-corider` | Yes | Creates a pending co-rider request from seeded user `Alexandra` (`+2348000000001`, `4.1★`) on a `Gogo Share` ride. |
| `POST /dev/drivers/reset` | Yes | Resets seeded drivers online/available for repeated demo runs. |

---

## Quick `curl` Recipes

```bash
# 1. Request OTP & obtain JWT (dev OTP 1234 works when ENABLE_DEV_OTP=true)
curl -X POST http://localhost:5150/api/v1/auth/otp/request \
  -H "Content-Type: application/json" \
  -d '{"channel":"phone","identifier":"+2348115550199"}'

TOKEN=$(curl -s -X POST http://localhost:5150/api/v1/auth/otp/verify \
  -H "Content-Type: application/json" \
  -d '{"channel":"phone","identifier":"+2348115550199","code":"1234"}' \
  | python3 -c "import sys,json; print(json.load(sys.stdin)['token'])")

# 2. Search Lagos locations
curl "http://localhost:5150/api/v1/locations?q=lekki"

# 3. Verify geofence rejection (422 OUTSIDE_SERVICE_AREA)
curl -i -X POST http://localhost:5150/api/v1/fares/estimate \
  -H "Content-Type: application/json" \
  -d '{"pickup_lat":37.42,"pickup_lng":-122.08,"destination_lat":6.4698,"destination_lng":3.6001}'

# 4. Book a ride idempotently (repeating returns the exact same ride)
curl -X POST http://localhost:5150/api/v1/rides \
  -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -H "Idempotency-Key: demo-book-001" \
  -d '{
    "ride_type": "gogo_basic",
    "pickup_address": "4 Adeola Odeku St, Victoria Island",
    "pickup_lat": 6.4281,
    "pickup_lng": 3.4219,
    "destination_address": "University of Lagos, Yaba",
    "destination_lat": 6.5158,
    "destination_lng": 3.3898
  }'

# 5. Advance ride stage & reset drivers
curl -X POST http://localhost:5150/api/v1/dev/rides/<RIDE_ID>/advance \
  -H "Authorization: Bearer $TOKEN"
curl -X POST http://localhost:5150/api/v1/dev/drivers/reset \
  -H "Authorization: Bearer $TOKEN"
```
