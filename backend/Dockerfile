FROM rust:1.99-slim AS builder

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    pkg-config \
    libssl-dev \
    && rm -rf /var/lib/apt/lists/*

COPY Cargo.toml Cargo.lock* ./
COPY migration ./migration
COPY src ./src
COPY config ./config

RUN cargo build --release --locked 2>/dev/null || cargo build --release

FROM debian:bookworm-slim AS runtime

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    libssl3 \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /app/target/release/gogo_backend /app/gogo_backend
COPY --from=builder /app/config /app/config

ENV LOCO_ENV=production
EXPOSE 5150

CMD ["/app/gogo_backend", "start"]
