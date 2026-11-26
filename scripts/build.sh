#!/usr/bin/env bash
# Builds Balto: the web app and the extension (npm), then the one Go binary with the web app embedded.
#   --go-only        skip the web app and the extension; embed what internal/web/dist holds
#   GOOS, GOARCH     cross-compile, for example GOOS=linux GOARCH=arm64 bash scripts/build.sh
#                    (BALTO_OUT=bin/balto-linux-arm64 to keep the native one)
#   BALTO_VERSION    the version the binary reports (default: git describe, else "dev")
#   BALTO_OUT        the binary's path (default bin/balto)
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION="${BALTO_VERSION:-$(git describe --tags --always --dirty 2>/dev/null || echo dev)}"
OUT="${BALTO_OUT:-bin/balto}"

if [ "${1:-}" != "--go-only" ]; then
  npm --prefix app run build
  node extension/build.mjs
  # The web app goes into the binary.
  find internal/web/dist -mindepth 1 ! -name .gitkeep -exec rm -rf {} +
  cp -R app/dist/. internal/web/dist/
fi

CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=${VERSION}" -o "$OUT" ./cmd/balto
echo "Built $OUT ($VERSION)"
