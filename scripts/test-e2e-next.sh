#!/usr/bin/env bash
# End-to-end tests of extension-next: the unpacked extension in Chromium against the stub GitLab
# (extension-next/e2e/gitlab-stub). The test build allows the stub's address in its manifest.
# The same run covers Balto for VS Code: its built view in Chromium, wired to the real host
# (e2e/vscode.spec.ts). With BALTO_VSCODE set to the VS Code program, also a real VS Code (vscode-real).
#   any argument is passed on to "playwright test"
set -euo pipefail
cd "$(dirname "$0")/.."
BALTO_E2E_HOST=http://127.0.0.1:5200 node extension-next/build.mjs
mkdir -p extension-next/e2e/screenshots
npx playwright test --config extension-next/e2e/playwright.config.ts "$@"
