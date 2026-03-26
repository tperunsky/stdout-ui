#!/bin/sh
set -eu

docker rm -f stdout-ui-dev stdout-ui-run >/dev/null 2>&1 || true
echo "stdout-ui stopped"
