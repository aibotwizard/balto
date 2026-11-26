#!/usr/bin/env bash
# Builds Balto for the usual servers: bin/balto-linux-amd64 and bin/balto-linux-arm64 (static,
# no cgo), with the web app embedded. Builds the web app first when it is not built yet.
set -euo pipefail
cd "$(dirname "$0")/.."
[ -f internal/web/dist/index.html ] || bash scripts/build.sh
for arch in amd64 arm64; do
  GOOS=linux GOARCH=$arch BALTO_OUT=bin/balto-linux-$arch bash scripts/build.sh --go-only
done
ls -lh bin/
