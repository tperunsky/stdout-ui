#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
image=stdout-ui-smoke
container=
ws_url=wss://smoke.example.test/socket
ingest_url=https://smoke.example.test/log

cleanup() {
  if [ -n "$container" ]; then
    docker rm -f "$container" >/dev/null
  fi
}
trap cleanup EXIT
trap 'exit 1' HUP INT TERM

test -x "$SCRIPT_DIR/docker-entrypoint.d/40-generate-config.sh"
docker build -t "$image" "$SCRIPT_DIR"
container=$(docker run -d -p 127.0.0.1::80 \
  -e STDOUT_WS_URL="$ws_url" -e STDOUT_INGEST_URL="$ingest_url" "$image")
address=$(docker port "$container" 80/tcp)
docker exec "$container" test -x /docker-entrypoint.d/40-generate-config.sh

get_200() {
  response=$(curl --silent --show-error --max-time 2 --write-out '\n%{http_code}' "http://$address$1") || return 1
  if [ "${response##*
}" != 200 ]; then
    printf 'GET %s did not return HTTP 200\n' "$1" >&2
    return 1
  fi
  printf '%s\n' "${response%*
}"
}

attempt=0
until index=$(get_200 /) && printf '%s\n' "$index" | grep -Fq 'stdout.online'; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 15 ]; then
    docker logs "$container" >&2
    exit 1
  fi
  sleep 1
done
printf 'GET /: HTTP 200 and stdout.online found\n'

config=$(get_200 /config.js)
printf '%s\n' "$config" | grep -Fq "$ws_url"
printf '%s\n' "$config" | grep -Fq "$ingest_url"
printf 'GET /config.js: HTTP 200 and custom URLs found\n'
printf 'Container startup smoke test passed.\n'
