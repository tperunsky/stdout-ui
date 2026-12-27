#!/bin/sh
set -eu

: "${STDOUT_WS_URL:=ws://localhost:10661}"
: "${STDOUT_INGEST_URL:=http://localhost:10661/log}"

cat > /usr/share/nginx/html/config.js <<EOF
window.STDOUT_ONLINE_CONFIG = Object.freeze({
  wsUrl: "${STDOUT_WS_URL}",
  ingestUrl: "${STDOUT_INGEST_URL}"
});
EOF
