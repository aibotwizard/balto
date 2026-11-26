# Balto: development guide

How to build, run and test Balto on your own machine. To run it on a server, read the [self-hosting guide](deployment/deployment.md). The verification loop, step by step, is in [implementation plan, section 4](implementation-plan.md#4-verification-loop).

Run every command from the repository root. You need Go 1.25 and Node.js 22 or later. Node is needed only for the web app, the extension, the contract generator and Playwright.

## Commands

| To | Command |
|---|---|
| Install everything | `npm run setup` (npm for the root and app, `go mod download`, Playwright's Chromium) |
| **Run the whole verification loop** | `npm run verify` |
| All Go tests (domain, store, architecture, use cases) | `go test ./...` |
| Use-case tests only | `npm run test:uc`, or `go test ./test/usecases/...` |
| One use case | `go test ./test/usecases -run TestUC06` |
| Format and vet Go | `gofmt -l cmd internal test` (must print nothing), `go vet ./...` |
| Regenerate the API types and `internal/contract/schemas.json` after changing `api/openapi.yaml` | `npm run generate` (`npm run generate:check` only checks) |
| Typecheck, lint the TypeScript | `npm run typecheck`, `npm run lint` |
| Web app and extension tests | `npm run test:unit` |
| Build the binary with the web app and the extension | `npm run build`, which writes `bin/balto`. For a Linux server: `GOOS=linux GOARCH=amd64 bash scripts/build.sh` |
| Build the Go binary only, with the web app already copied | `npm run go:build` |
| Run Balto locally | `npm run dev`, then open `http://127.0.0.1:5005` |
| End-to-end tests with Playwright | `npm run test:e2e` |
| One end-to-end test, with the browser visible | `npx playwright test --config e2e/playwright.config.ts -g "UC-19" --headed` |
| Use-case IDs without a test | `npm run uc:coverage` |
| Build the extension | `node extension/build.mjs`, then load `extension/dist` in `chrome://extensions` with "Load unpacked". `npm run build` also writes its archive into the web app, which Balto serves (UC-23 A6) |

**No task is done until `npm run verify` is green.** Its six steps and how to read a failure are in [implementation plan, section 4](implementation-plan.md#4-verification-loop) and in `scripts/verify.sh`.

## Running Balto locally

`npm run dev` builds everything and runs `bin/balto serve --dev --data ./data`. The data stays in `./data/balto.db` between runs; delete `./data` to start over.

There is no sign-in and no mail. Open `http://127.0.0.1:5005/start`, choose "Create a team", and open the join link it shows in another browser profile to join as a second person.

`--dev` switches off the limits per network address, runs the worker every 5 seconds, and adds `POST /api/dev/worker`, which runs the worker once. The end-to-end tests use it.

**Port 5005**, not 5000: macOS uses 5000 for AirPlay.

## Tests

- **Use-case tests** run the real HTTP handler against a fresh SQLite file per test, with a settable clock (`internal/testkit`). They live in `test/usecases/`, one file per use case (`uc05_naming_test.go`). Name each test after its ID: `t.Run("UC-06 A2: ...", ...)`.
- **End-to-end tests** keep their data apart. Playwright starts one server with a temporary data folder for the whole run, so each test creates its own team through the link (`e2e/support.ts`).
- When `npm run dev` already holds port 5005, run the end-to-end tests on another port: `BALTO_E2E_PORT=5016 npm run test:e2e`. `BALTO_E2E_URL` tests a running installation instead of starting one.
- **Dependency rules** from [C4, section 6](architecture/c4-code.md#6-folder-layout) are checked by `internal/archtest` as part of `go test ./...`.

## Not there yet

- The replay fixtures.
- The extension has not yet been run against a signed-in GitLab. That matters most for the panel's click listeners and "Set as reviewer in GitLab" (T1.14).
