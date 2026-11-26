#!/usr/bin/env bash
# The verification loop (docs/implementation-plan.md, section 4). No task is done until it is green.
#   --require-emulator   also demand the runs against the Firebase emulators (used before a deploy)
set -euo pipefail
cd "$(dirname "$0")/.."
REQUIRE="${1:-}"
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

step "1/6 Contract, typecheck and lint"
npm run --silent generate:check
npm run --silent typecheck
npm run --silent lint
node --test scripts/lint-rules.test.mjs

step "2/6 Unit and component tests"
npm run --silent test:unit

step "3/6 Use-case tests"
bash scripts/test-uc.sh $REQUIRE
node scripts/uc-coverage.mjs

step "4/6 Build"
npm run --silent build

step "5/6 End-to-end tests (Playwright)"
bash scripts/test-e2e.sh
if [ "$REQUIRE" = "--require-emulator" ]; then
  bash scripts/test-e2e.sh --emulators
fi

step "6/6 Screenshots"
echo "Look at e2e/screenshots/ and compare with the wireframes in docs/ux/."
ls e2e/screenshots 2>/dev/null | sed 's/^/  /' || true
printf '\n\033[1mVerification loop: green.\033[0m\n'
