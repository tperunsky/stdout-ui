#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
CONTAINER_NAME=stdout-ui-dev
PORT="${PORT:-8080}"
STDOUT_WS_URL="${STDOUT_WS_URL:-ws://localhost:10661}"
STDOUT_INGEST_URL="${STDOUT_INGEST_URL:-http://localhost:10661/log}"

docker rm -f "$CONTAINER_NAME" stdout-ui-run >/dev/null 2>&1 || true

docker run -d \
  --name "$CONTAINER_NAME" \
  -p "${PORT}:80" \
  -e PORT=80 \
  -e STDOUT_WS_URL="$STDOUT_WS_URL" \
  -e STDOUT_INGEST_URL="$STDOUT_INGEST_URL" \
  -v "$SCRIPT_DIR/public:/usr/share/nginx/html" \
  -v "$SCRIPT_DIR/nginx/default.conf.template:/etc/nginx/templates/default.conf.template:ro" \
  -v "$SCRIPT_DIR/docker-entrypoint.d/40-generate-config.sh:/docker-entrypoint.d/40-generate-config.sh:ro" \
  nginx:1.30.9-alpine

printf 'stdout-ui running at http://localhost:%s\n' "$PORT"
printf 'Container: %s\n' "$CONTAINER_NAME"
printf 'Logs: docker logs -f %s\n' "$CONTAINER_NAME"
