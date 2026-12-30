#!/bin/sh
set -eu

/app/gogo_backend db migrate

if [ "${RUN_SEED_ON_START:-false}" = "true" ]; then
  /app/gogo_backend db seed
fi

exec /app/gogo_backend start
