#!/usr/bin/env bash
# The verification loop. No task is done until it is green.
set -euo pipefail
cd "$(dirname "$0")/.."
step() { printf '\n\033[1m== %s\033[0m\n' "$1"; }

step "1/6 Contract, format, vet, typecheck and lint"
npm run --silent generate:check
unformatted="$(gofmt -l cmd internal test)"
if [ -n "$unformatted" ]; then
  echo "Not formatted with gofmt:"; echo "$unformatted"; exit 1
fi
go vet ./...
npm run --silent typecheck
npm run --silent lint
node --test scripts/lint-rules.test.mjs

step "2/6 Go tests (domain, store, architecture, use cases)"
go test ./...
node scripts/uc-coverage.mjs
node extension-jura/scripts/spec-coverage.mjs --check > /dev/null

step "3/6 Web app and extension tests"
npm run --silent test:unit

step "4/6 Build"
npm run --silent build
node extension-next/build.mjs
node extension-jura/build.mjs

step "5/6 End-to-end tests (Playwright)"
BALTO_E2E_NO_BUILD=1 bash scripts/test-e2e.sh  # step 4 built it
bash scripts/test-e2e-next.sh
bash extension-jura/scripts/e2e.sh

step "6/6 Screenshots"
echo "Look at e2e/screenshots/ and compare with the wireframes in docs/ux/."
ls e2e/screenshots 2>/dev/null | sed 's/^/  /' || true
echo "Extension-next: look at extension-next/e2e/screenshots/ and compare with docs/extension-next/ux.md."
ls extension-next/e2e/screenshots 2>/dev/null | sed 's/^/  /' || true
printf '\n\033[1mVerification loop: green.\033[0m\n'
