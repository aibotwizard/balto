#!/usr/bin/env bash
# End-to-end tests with Playwright: the built web app against the real Go server.
#   BALTO_E2E_PORT      another port than 5005, while "npm run dev" holds 5005
#   BALTO_E2E_URL       test a running installation instead of starting one
#   any other argument  is passed on to "playwright test"
set -euo pipefail
cd "$(dirname "$0")/.."
if [ ! -x bin/balto ]; then
  bash scripts/build.sh
fi
npx playwright test --config e2e/playwright.config.ts "$@"
