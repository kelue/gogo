# GoGo Rides MVP — Documentation

Welcome to the documentation for **GoGo Rides MVP**, a full-stack ride-booking monorepo built with a **Rust (`loco-rs` + SeaORM + PostgreSQL 16)** backend and a **React Native (Expo SDK 58 + TypeScript + Expo Router)** mobile app.

## Guides

| Guide | What it covers |
| --- | --- |
| [Setup & Running Locally](./setup.md) | Prerequisites, Docker Compose backend, Android Emulator / iOS Simulator / Expo Go startup, environment variables, and troubleshooting |
| [Architecture & Design](./architecture.md) | Monorepo layout, database schema & invariants, driver-exclusivity concurrency, idempotency, state machine, fare engine, OSRM routing, avatar uploads, and security boundaries |
| [API Reference](./api.md) | Every `/api/v1/*` and `/uploads/*` endpoint, auth/idempotency headers, error envelope, request/response shapes, and `curl` examples |
| [Testing & Demo Walkthrough](./testing.md) | Running Rust integration tests and frontend Jest/TypeScript checks, seeded demo accounts & drivers, and end-to-end manual walkthrough |

## Quick Start

```bash
# 1. Start PostgreSQL 16 + backend API on http://localhost:5150
make up

# 2. Verify backend health
curl http://localhost:5150/api/v1/health
# {"db":"connected","status":"ok"}

# 3. Start the mobile app (in a second terminal)
source ~/.nvm/nvm.sh && nvm use --lts
cd frontend
npx expo start --android   # or --ios (see docs/setup.md for Xcode/simctl note)
```

- **Default demo account:** `811 555 0199` (`+2348115550199`, `Ada Wave2`) with dev OTP **`1234`** (or check `make logs` for the logged random code).
- **Stop everything cleanly:** `Ctrl+C` Metro, then run `make down` (preserves PostgreSQL data and uploaded avatars).

## Tech Stack Snapshot

- **Backend:** Rust (`edition 2024`), `loco-rs 1.4.0`, `axum 0.8`, `sea-orm 2.0.4`, `argon2 0.5`, `tokio`, PostgreSQL 16
- **Frontend:** React Native `0.88.2`, Expo SDK `58`, TypeScript `6`, Expo Router, TanStack Query `5`, Zustand `5`, `react-native-webview` + Leaflet + OpenStreetMap + OSRM
- **Containers:** Docker Compose (`postgres:16-alpine` + multi-stage `rust:1.99-slim` → `debian:trixie-slim` backend image)
