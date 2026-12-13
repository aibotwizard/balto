#!/usr/bin/env bash
# End-to-end tests of Jura: the built extension in Chromium, a stub Jira, and the real bridge.
set -euo pipefail
cd "$(dirname "$0")/../.."
JURA_E2E_HOST=http://127.0.0.1:5300 node extension-jura/build.mjs
mkdir -p extension-jura/e2e/screenshots
npx playwright test --config extension-jura/e2e/playwright.config.ts "$@"
