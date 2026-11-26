#!/usr/bin/env bash
# End-to-end tests with Playwright: the built web app in the one Go binary, started with --dev and an
# empty data folder per run (e2e/playwright.config.ts).
#   BALTO_E2E_PORT      another port than 5005, while "npm run dev" holds 5005
#   BALTO_E2E_URL       test a running installation instead of starting one
#   BALTO_E2E_SERVER_LOG  1: show the server's request log
#   BALTO_E2E_NO_BUILD  1: use bin/balto as it is (it must exist); otherwise it is built first,
#                       so a run after a change to the app or the server tests that change
#   any other argument  is passed on to "playwright test"
set -euo pipefail
cd "$(dirname "$0")/.."
if [ -z "${BALTO_E2E_URL:-}" ]; then
  if [ "${BALTO_E2E_NO_BUILD:-}" = "1" ]; then
    if [ ! -x bin/balto ]; then
      echo "BALTO_E2E_NO_BUILD=1, but bin/balto does not exist. Run: bash scripts/build.sh" >&2
      exit 1
    fi
  else
    bash scripts/build.sh
  fi
  # A fresh, empty data folder for the server of this run, removed afterwards.
  BALTO_E2E_DATA="$(mktemp -d "${TMPDIR:-/tmp}/balto-e2e-XXXXXX")"
  export BALTO_E2E_DATA
  trap 'rm -rf "$BALTO_E2E_DATA"' EXIT
fi
npx playwright test --config e2e/playwright.config.ts "$@"
