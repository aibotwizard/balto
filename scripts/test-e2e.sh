#!/usr/bin/env bash
# End-to-end tests with Playwright: the built web app against the real API.
#   default             the local dev server (data in memory), started by Playwright
#   --emulators         the Firebase emulators: Hosting, Functions and Firestore
#   BALTO_E2E_PORT      another port than 5005, for both kinds of run, while "npm run dev" holds 5005
#   any other argument  is passed on to "playwright test"
set -euo pipefail
cd "$(dirname "$0")/.."
if [ "${1:-}" = "--emulators" ]; then
  shift
  source scripts/java21.sh
  if [ "$BALTO_EMULATORS" != yes ]; then
    echo "ERROR: the Firebase emulators need Java 21 or later (for example: brew install --cask temurin@21)." >&2
    exit 1
  fi
  CONFIG=firebase.json
  if [ "${BALTO_E2E_PORT:-5005}" != 5005 ]; then
    # 5005 is taken by a running "npm run dev": the same configuration, with the Hosting emulator on the other port.
    CONFIG=firebase.e2e.json
    trap 'rm -f firebase.e2e.json' EXIT
    node -e 'const c=require("./firebase.json"); c.emulators.hosting.port=Number(process.argv[1]); require("fs").writeFileSync("firebase.e2e.json", JSON.stringify(c, null, 2));' "$BALTO_E2E_PORT"
  fi
  firebase emulators:exec --config "$CONFIG" --project demo-balto --only hosting,functions,firestore \
    "BALTO_E2E_SERVER=external npx playwright test --config e2e/playwright.config.ts $*"
else
  npx playwright test --config e2e/playwright.config.ts "$@"
fi
