.PHONY: up down logs migrate seed test backend-run frontend-start deploy

up:
	docker compose up -d

down:
	docker compose down

logs:
	docker compose logs -f

migrate:
	cd backend && cargo run -- db migrate

seed:
	cd backend && cargo run -- db seed

test:
	cargo test --manifest-path backend/Cargo.toml

backend-run:
	cd backend && cargo run -- start

frontend-start:
	adb reverse tcp:5150 tcp:5150 2>/dev/null || true
	cd frontend && npx expo start

deploy:
	docker compose build backend
	@echo "Backend image built. Configure target hosting environment before rolling out."
