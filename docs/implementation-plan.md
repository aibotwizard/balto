# Balto: implementation plan

**Status:** draft for team review · 22 November 2026 · updated for the self-hosted version on 26 November 2026
**Read with:** [delivery plan](plan.md), [use cases](use-cases.md), [C3 components](architecture/c3-components.md), [C4 code](architecture/c4-code.md), [UX specification](ux/README.md), [self-hosting guide](deployment/deployment.md), [roadmap of the port](../ROADMAP.md)

**Goal:** build Balto as specified: a React web app, a Chrome extension, and one Go binary that serves the web app, both APIs and the worker over one SQLite file, run on the company's own server.

> **The port is in progress.** Since 26 November 2026 Balto is being ported from Firebase (TypeScript Cloud Functions, Firestore, Firebase Authentication) to one Go binary with SQLite, where people join a team through its shared link. [ROADMAP.md](../ROADMAP.md) tracks the port phase by phase, and [the go-port plan](superpowers/plans/2026-11-26-go-port.md) records how it is done and the decisions it took. The tasks below stay the acceptance criteria of Balto's behaviour. A task marked done in section 10 describes behaviour of the Firebase version, which the port must keep unless a use case changed with the new access model (UC-02, UC-18, UC-19, UC-20, UC-27). The **Files** lines of done tasks name the TypeScript files, kept read-only under `legacy/backend-ts/` until the port ends; the Go places are in [C4, section 6](architecture/c4-code.md#6-folder-layout).

The [delivery plan](plan.md) says what ships in which phase and why. This document says how it is built: tasks in order, the files each one creates, and the acceptance criteria (AC) that decide when a task is done. A task maps to one work package of the delivery plan, or a part of one.

## 1. How to read a task

| Part | Meaning |
|---|---|
| **ID** | `T<phase>.<number>`. The work package it belongs to is in brackets, for example `[P0.3]`. |
| **Covers** | The use-case IDs the task implements. Every test is named after one (constitution article 14). |
| **Files** | What the task creates. Paths follow [C4, section 6](architecture/c4-code.md#6-folder-layout). |
| **AC** | Acceptance criteria. Each one is checked by an automated test, named in the AC where it is not obvious, or by a step of the verification loop (section 4). |
| **Depends on** | Tasks that must be done first. |

Every task follows the same steps: write the failing test named after the use-case ID, make it pass, run the verification loop, update the documents the behaviour touches.

## 2. Global constraints

These hold for every task. They are copied from the constitution, AGENTS.md and the deployment brief.

- **One binary, one file.** `bin/balto` serves the web app, the public API, the app API and the worker. All data is in `<data>/balto.db`. No outside service: no cloud, no identity provider, no mail relay. Idle memory under 50 MB with one team of 10 members and 200 MRs.
- **One module.** `go.mod` requires only `modernc.org/sqlite`. Any other module needs a person's approval.
- **Only `internal/store/sqlite` touches the database.** Everything else goes through the store port in `internal/store`. Every document carries its `teamId`, and every query filters on the team of the caller's token.
- **No GitLab or Jira client in the backend.** MR data enters only through `POST /api/v1/observations`.
- **Metadata only.** The observation schema is closed: unknown fields are refused. No field holds a diff, file content, comment text or description text.
- **Pure core.** `internal/domain/...` imports no `database/sql`, `net`, `os` or `log`, and never calls `time.Now` (checked by `internal/archtest`).
- **Only the dispatcher sends notifications.** Balto sends no mail of any kind.
- **Access by the join link.** No password and no sign-in. A team's join link, a device link and a member token are the only ways in.
- **Hashes only** for join secrets, device-link secrets, member tokens and API tokens, keyed with the server's pepper. A wrong link gets the same answer whether or not the team exists.
- **No business rules in the web app or the extension.** Both show what the API returns, including which actions are allowed.
- **No hard-coded GitLab or Jira address.** Base addresses are team data.
- **Working hours** are the unit of every clock.
- **Tests are named after use cases**, for example `UC-04 E2: an older observation does not change the state`.
- **Go 1.25** for the server, built with `CGO_ENABLED=0`. **Node.js 22** only to build and test the web app and the extension, TypeScript in strict mode there.

## 3. Technology choices

The [architecture decisions](architecture/README.md) settle the stack. The choices below fill in the details. The ones for the web app and the extension were made on 22 November 2026; the ones for the server on 26 November 2026, with the port. They need the team's confirmation like the other proposals.

| Area | Choice | Reason |
|---|---|---|
| Server | Go 1.25, standard library only, plus `modernc.org/sqlite` (pure Go, no cgo). One binary, `cmd/balto`, with the commands `serve`, `migrate`, `backup <file>` and `version` | One small static program that runs on a Linux VM or in a `scratch` container (ROADMAP section 2) |
| Database | One SQLite file in WAL mode. Every record is a JSON document in one table `docs(collection, id, data, team_id)`, behind the store port that the TypeScript backend used (go-port plan, P1). Migrations are embedded `.sql` files applied at start | The port stays line by line, and typed tables can replace the documents later behind the same port |
| Repository | The Go module at the root (`cmd/`, `internal/`, `test/`), and two npm packages, `app/` and `extension/`, with a root `package.json` that holds scripts and the end-to-end tests | One `npm run verify` for everything |
| Shared types | `api/openapi.yaml` is the source. `npm run generate` writes the TypeScript types into `app/src/api/` and `extension/src/api/`, and `internal/contract/schemas.json` and `routes.json` for the server | Decision D10 |
| Request validation | `internal/contract` validates every request body against the contract's schemas at run time, refusing unknown fields, with the refusal codes the TypeScript backend gave (go-port plan, P3) | One source for the closed schema (constitution article 12) |
| HTTP | `net/http` with `ServeMux` method patterns, `log/slog` for logs | No added framework |
| Web app build | Vite, React 19, React Router. Built into `app/dist` and embedded into the binary through `internal/web` | The common default for a client-rendered React app; one file to deploy |
| Service worker | Hand-written `app/src/platform/sw.ts`, built by Vite | Push handling is custom; one dependency fewer |
| Styling | Plain CSS with the tokens of [foundations](ux/foundations.md), CSS modules per component | The specification is written against the web platform |
| Unit and component tests | Vitest, Testing Library for the web app and the extension; `go test` for the server | One runner per language |
| Use-case tests | `go test ./test/usecases/...` through the real HTTP handler with `httptest`, a fresh SQLite file per test and a settable clock (`internal/testkit`) | C4, section 7 |
| End-to-end tests | Playwright against `bin/balto serve --dev` with a temporary data folder | Section 4 |
| Dependency rules | `internal/archtest` for the Go packages; ESLint `no-restricted-imports` for the web app and the extension, proved by `scripts/lint-rules.test.mjs` | The rules are enforced, not only reviewed |
| Member token | `bm_` and 32 random bytes, sent as `Authorization: Bearer` on every app API call. The web app keeps it per team in `localStorage` | No cookie and no sign-in (go-port plan, P5) |
| Hashing | HMAC-SHA-256 with the pepper, a file outside the database created on first start | No slow hash is needed for random secrets |
| Web Push | Not built yet (T1.11). It will be a channel behind the notification channel interface, called only by the dispatcher | Decision D8 |
| How the extension reads GitLab | Through GitLab's own REST interface with the member's signed-in session, behind `GitLabReader` | The sturdier option of open decision 14 |

**Decisions that stay with people.** The tasks below use the proposed values of the [open decisions](plan.md#7-assumptions-and-open-decisions) as defaults, each behind a setting or an interface, and settle none of them. Three block production use and no task can remove them: who approves the extension (18), where the server runs and who operates it (24), and Balto's address (25).

## 4. Verification loop

No task is done until the loop is green. One command runs it: `npm run verify`, which is `scripts/verify.sh`.

```mermaid
flowchart LR
    change["Change"] --> static["1 Contract, format,<br/>vet, typecheck, lint"]
    static --> gotest["2 Go tests<br/>and use-case coverage"]
    gotest --> unit["3 Web app and<br/>extension tests"]
    unit --> build["4 Build"]
    build --> e2e["5 Playwright<br/>against the binary"]
    e2e --> look["6 Read the screenshots"]
    look -- "something is wrong" --> change
    look -- "all good" --> done["Done"]
```

| Step | Commands | What it proves |
|---|---|---|
| 1 | `npm run generate:check`; `gofmt -l cmd internal test` (must print nothing); `go vet ./...`; `npm run typecheck`; `npm run lint`; `node --test scripts/lint-rules.test.mjs` | The generated files match the contract, Go is formatted and vetted, the TypeScript types hold, and the lint rules for the web app and the extension really refuse what they should |
| 2 | `go test ./...`; `node scripts/uc-coverage.mjs` | The pure domain rules, the store, the architecture rules (`internal/archtest`) and every use-case flow through the HTTP handlers against a fresh SQLite file. Then the list of use-case IDs without a test |
| 3 | `npm run test:unit` | App components against a fake API. Extension readers against saved answers |
| 4 | `npm run build` | `scripts/build.sh`: the web app into `app/dist`, the extension into `extension/dist` and its archive, then `bin/balto` with the web app embedded |
| 5 | `bash scripts/test-e2e.sh` | Playwright drives the real web app through the real Go server (`bin/balto serve --dev`, built first when missing) |
| 6 | Open `e2e/screenshots/` | Each end-to-end test saves a screenshot per screen at 390 px and 1280 px, in light and dark. A person or an agent compares them with the wireframes. |

- **When a step fails,** fix the cause and run the loop again from step 1. Playwright keeps a trace for a failed test in `e2e/test-results/`; open it with `npx playwright show-trace <file>`.
- **To run one part:** `go test ./internal/domain/...`, `go test ./test/usecases -run TestUC06` (or `bash scripts/test-uc.sh -run TestUC06`), `npx playwright test --config e2e/playwright.config.ts -g "UC-19" --headed`. While `npm run dev` holds port 5005, run the end-to-end tests with `BALTO_E2E_PORT=5016`.
- **To look at one screen while working:** `npm run dev` in one terminal, then `npx playwright screenshot --viewport-size=390,844 http://127.0.0.1:5005/start shot.png`, or `npx playwright open http://127.0.0.1:5005`.
- **A local run needs no sign-in.** `npm run dev` builds everything and starts `bin/balto serve --dev --data ./data`. Create a team at `/start`; join it from a second browser profile through the link it shows. In `--dev` the limits per network address are off, the worker runs every few seconds, and `POST /api/dev/worker` runs it once.
- **Coverage of use cases:** `npm run uc:coverage` lists the use-case IDs of [use-cases.md](use-cases.md) with no test, by phase, scanning `*_test.go` and the TypeScript tests. The loop fails when an ID of a finished phase has none.
- **A check is never weakened to get green** (AGENTS.md).

## 5. Deployment

Balto is installed on the company's own server as the [self-hosting guide](deployment/deployment.md) describes: build with `npm run build`, copy `bin/balto` (or the container image, ROADMAP R15) to the server, run `balto serve` behind Caddy or Nginx for HTTPS, and back up with `balto backup`. Database migrations run at start. There is no deploy script; the guide's steps are the procedure.

Until 26 November 2026 `deploy/deploy.sh` published to Firebase Hosting and Cloud Functions. Superseded by the self-hosted port (ROADMAP.md); the script was not copied into this repository.

## 6. Phase 0: Baseline

**Ships:** UC-18, UC-19, UC-27, UC-23, UC-24, UC-01, UC-21, UC-04, joining from UC-02, the member list of UC-20, the baseline of UC-13.
**Exit criteria:** those of the [delivery plan](plan.md#2-phases), plus a green verification loop and Balto running on the team's server as the [self-hosting guide](deployment/deployment.md) describes.

### T0.1 Repository, toolchain and verification loop `[P0.1]`

- **Covers:** architecture C2, constitution article 24
- **Files:** `go.mod`, `cmd/balto/main.go`, `package.json`, `eslint.config.js`, `.gitignore`, `app/` (Vite and React), `extension/` (package and manifest), `e2e/` (Playwright configuration, smoke test), `scripts/build.sh`, `scripts/verify.sh`, `scripts/test-uc.sh`, `scripts/test-e2e.sh`, `scripts/uc-coverage.mjs`, `internal/archtest/`, AGENTS.md "Commands"
- **Changed on 26 November 2026:** the TypeScript backend on Cloud Functions, the Firebase emulators and `deploy/deploy.sh` are replaced by the Go module and `scripts/build.sh` (ROADMAP R0). Former criteria 4 (every function sets a region, an instance limit and memory) and 6 (the deploy script) no longer apply.
- **AC:**
  1. `npm run verify` runs the six steps of section 4 and exits 0 on a fresh clone after `npm run setup`.
  2. `GET /api/health` answers `{ "status": "ok", "version": … }` with `Cache-Control: private, no-store`.
  3. `internal/archtest` fails when a package under `internal/domain/` imports `database/sql`, `net`, `os` or `log`, or calls `time.Now`; when `internal/app` imports `internal/store/sqlite`, `internal/httpapi` or `internal/web`; when `internal/httpapi` imports `internal/store/sqlite`; when a package other than `cmd/balto` and `internal/testkit` imports `internal/store/sqlite` or `internal/web`; and when any package imports a GitLab, Jira, mail or identity client. Lint fails when an app feature imports another feature (`scripts/lint-rules.test.mjs`).
  4. `CGO_ENABLED=0` builds work for `linux/amd64`, `linux/arm64` and `darwin/arm64` (`GOOS=linux GOARCH=amd64 bash scripts/build.sh`).
  5. The Playwright smoke test opens the app served by `bin/balto serve --dev` and saves screenshots at 390 px and 1280 px.
  6. AGENTS.md lists the real commands.

### T0.2 API contract `[P0.2, P0.7]`

- **Covers:** decision D10, UC-23 A2
- **Files:** `api/openapi.yaml`, `scripts/generate-api.mjs`, the generated files in `app/src/api/`, `extension/src/api/` and `internal/contract/`
- **AC:**
  1. The contract has two tags: `public` (API token, `/api/v1/…`, the table in C4 section 4) and `app` (member token, `/api/app/…`).
  2. `MrObservation` matches C4 section 4 field for field, and every object schema is closed.
  3. `npm run generate` writes the types; `npm run verify` fails when the generated files differ from the contract.
  4. A test fails when any schema of the contract names a property called `diff`, `description`, `body`, `content` or `comment`.

### T0.3 Working clock `[P0.3]`

- **Covers:** UC-12 (as data), constitution article 7
- **Files:** `backend/src/core/clock/` (`types.ts`, `clock.ts`, `zone.ts`, tests)
- **Interface:** `createWorkingClock(lookup: WorkingHoursLookup): WorkingClock` with `workingMinutesBetween`, `instantAfter`, `nextDeliveryMoment` (C4 section 2)
- **AC:**
  1. Minutes outside the working pattern, on time off, on a team holiday or on a day the member does not work count as zero.
  2. `instantAfter(m, from, workingMinutesBetween(m, from, to))` returns `to` for any `to` inside working hours.
  3. Every pattern is read in Bern time (`Europe/Zurich`), and the clock is correct across both of Bern's daylight-saving changes.
  4. Part-day time off and overlapping time off are handled.
  5. `nextDeliveryMoment` returns the next review window, and the next working moment when urgent.
  6. The folder imports nothing outside itself and does not call `Date.now()` or `new Date()` without an argument (lint).

### T0.4 Timeline engine `[P0.3]`

- **Covers:** UC-04, UC-04 A1–A5, E2, E4, E5; UC-10 E1; section 3 of the use cases
- **Files:** `backend/src/core/timeline/` (`types.ts`, `snapshot.ts`, `derive_state.ts`, `build_timeline.ts`, tests), `backend/test/replay/`
- **Interface:** `deriveState(mr: MrSnapshot)`, `buildTimeline(events, hours, exclusions): TimelineInterval[]`
- **AC:**
  1. One test per row of the `deriveState` table in C4 section 2, eleven in all, each proving that the earlier rows win.
  2. A step is placed at GitLab's time from `activity`, and at `receivedAt` where GitLab gives none.
  3. **Late observation:** the same history observed promptly and observed hours late gives the same intervals.
  4. Duplicate and out-of-order events change nothing (UC-04 E2); of two observations the newer `gitlabUpdatedAt` wins (E4).
  5. A new interval starts when the state or the holder changes; a new round starts on each hand-back.
  6. For an MR opened by a bot the accountable human is the assignee; with none, the holder is `nobody` (E5).
  7. Excluded events are skipped. `review_started` keeps the MR with the reviewer.
  8. Before Phase 3 the lane is an input that is always `standard`; rows 1 and 7 are tested with the input set.

### T0.5 Database layer `[P0.1, P0.2]`

- **Covers:** C4 section 5
- **Files:** `internal/store/store.go` (the store port), `internal/store/sqlite/` (`sqlite.go`, `migrations/0001_init.sql`, tests)
- **Changed on 26 November 2026:** the store is one SQLite file, not Firestore. The port (get, query with filters, create, set, update, delete, transaction) is kept from the TypeScript backend, so the code above it ports line by line (go-port plan, P1).
- **AC:**
  1. Every document carries its `teamId`, extracted into the indexed column `team_id`; a use-case test proves that a document of team A cannot be read with team B's member token.
  2. A unique key (project path per GitLab address, token hash, dedupe key, one active plan per ticket) is a key document created in the same transaction; a second create fails with "already exists".
  3. Updating or deleting a document of `rawEvents` or `auditEntries` is refused by a trigger in the database.
  4. One write connection and `BEGIN IMMEDIATE`: 20 concurrent writers never see `SQLITE_BUSY`, and a failed transaction leaves no write behind.
  5. Migrations applied twice change nothing. `balto backup <file>` writes a copy that opens and reads while the server runs.
  6. The worker takes a lease (`worker_lease`, two minutes), so two processes on one file never both send.

### T0.6 Access: create a team, join by link, member tokens, device links `[P0.5, P0.8]`

- **Covers:** UC-18, UC-18 E1–E3; UC-02 main flow steps 1–4, E1, E2, E3, E6, E9; UC-19 A2, A3; UC-20 A5, A6, E1; UC-27 A1, E1, E2
- **Files:** `internal/app/` (`access.go`, `teams.go`, `throttle.go`), `internal/httpapi/access_routes.go`, `test/usecases/uc02_join_test.go`, `test/usecases/uc18_19_team_link_test.go`
- **Changed on 26 November 2026:** replaces sign-in, sessions and the mail adapter (Firebase Authentication, codes, invitations by mail). The access model is in the [go-port plan](superpowers/plans/2026-11-26-go-port.md#the-access-model-replaces-uc-02-uc-18-uc-19-and-the-approval-part-of-uc-20). The tests of `uc-02.test.ts` and `uc-18-19.test.ts` are rewritten from the new use-case text (ROADMAP section 7).
- **AC:**
  1. `UC-18`: `POST /api/app/teams` creates the team, its first admin, a member token starting with `bm_` and the join link `<base>/join/<team>#<secret>`. `E1`: an empty name or one over 100 characters is refused. `E2`: an invalid picture is refused. `E3`: with `--allow-create=false` a second team is refused and nothing is created.
  2. `UC-02`: the preview answers the team's name and member count; joining answers a new member, allocated to all of the team's projects, with a member token.
  3. `UC-02 E1`: an unknown team, a wrong secret and a rotated secret all answer `404 link_invalid`, in the same shape.
  4. `UC-02 E2`: a full name already used by an active member, compared without case, answers `409 name_taken`.
  5. `UC-02 E3`: a picture over 64 KB, of another type, or whose first bytes do not match its type answers `400 avatar_invalid`. `GET /avatars/<id>` serves a stored picture without a token.
  6. `UC-02 E6`: a removed member's tokens answer 401.
  7. `UC-02 E9`: from one network address, at most 60 requests a minute without a known token and 20 wrong secrets an hour, then 429 with `Retry-After`; calls with a known token are not counted; with `--trust-proxy` the address is the last entry of `X-Forwarded-For`. Off with `--dev`.
  8. `UC-19 A2`: only an admin rotates the link; the old one answers as `E1`, members already in keep working. `A3`: the team's `joinLinkChangedAt` moves with each rotation.
  9. `UC-20 A5`: an admin removes a member, and every member token and API token of theirs stops working; an admin cannot remove themselves. `A6`: a member leaves with the same effect. `E1`: the last admin cannot be removed or demoted, and cannot leave while others are in the team (`409 last_admin`).
  10. `UC-27 A1`: a device link works once, within 15 minutes, and gives the same member a new member token; `E1`: a used, expired or wrong device link answers `link_invalid`. `E2`: an ended member token answers 401.
  11. The join secret, device-link secrets and member tokens are stored as hashes only; a test searches the database file for the clear values and finds none. No log line holds a token or a secret.
  12. Every `/api/app` endpoint refuses a member token of another team with 404, never 403 (a table test over all routes).

### T0.7 Team settings, GitLab usernames and base addresses `[P0.5, P0.8, P0.9]`

- **Covers:** UC-19 E4, UC-01 A1, A3, A6, E4, E6
- **Files:** `internal/app/teams.go`, `internal/app/roster.go`, `internal/httpapi/app_routes.go`, tests `uc01_addresses_test.go`, `uc18_19_team_link_test.go`
- **Changed on 26 November 2026:** allowed mail domains, requests to join with approval, invitations by mail and the invite link's expiry and projects are gone with the new access model (UC-02, UC-19).
- **AC:**
  1. `UC-19 E4`: a member, or an admin, types the GitLab username when no extension reported it; until it is known the member is listed as "GitLab user unknown" and gets no reviews. When it becomes known, MRs seen earlier get their author and reviewer.
  2. `normaliseBaseAddress` gives one form for spellings of the same address, keeps a sub-path and a port, and refuses a malformed address, one without a scheme and one with a page path (`UC-01 E4`).
  3. Only an admin sets an address; a member's is stored as a proposal (`UC-01 A3`). Every change is in the audit log with who made it.
  4. An admin renames the team and chooses who may add a project.

### T0.8 API tokens `[P0.10]`

- **Covers:** UC-23 main flow, A1, A3, A4, E1–E6
- **Files:** `backend/src/auth/tokens.ts`, `backend/src/auth/token_guard.ts`, `backend/src/http/app/token_routes.ts`, `backend/src/core/audit/`, test `uc-23`
- **AC:**
  1. A token starts with `balto_`, is returned once and stored as a hash.
  2. Rights `sync` and `read` are enforced per endpoint. A token cannot call any `/api/app/` endpoint.
  3. Default expiry 90 days, one year at most. `E1` and `E2`: expired, revoked and unknown tokens get the same refusal.
  4. `E6`: an eleventh active token is refused. `E4`: a removed member's tokens stop working.
  5. `E3`: a rate limit per token, with `Retry-After`.
  6. `A4`: an admin lists the team's tokens without values and revokes any.
  7. `E5`: excluding a token's observations from a moment adds an exclusion, and the affected timelines are rebuilt without them.
  8. `A1`: one-step connect hands a new token to the extension after the member confirms.
  9. Creation, first use and revocation are in the audit log. No log line contains a token.

### T0.9 Public API and observation intake `[P0.2]`

- **Covers:** UC-04 main flow, E1, E6; UC-24 main flow step 4, A8, E8; UC-21 main flow step 1, A2, E1
- **Files:** `backend/src/intake/` (`validate.ts`, `dedupe.ts`, `store.ts`), `backend/src/http/public/` (`me.ts`, `observations.ts`, `projects.ts`, `addresses.ts`), `backend/src/worker.ts` (`onObservation`), tests `uc-04`, `uc-24`, `uc-21`
- **AC:**
  1. An observation is stored unchanged with its member and token, and the MR is created when unknown.
  2. `UC-04 E6`: another GitLab address, an untracked or archived project, and an unknown field are refused with the reason.
  3. Idempotent: the same observation twice stores one event and moves only "last seen".
  4. A snapshot with `complete: true` answers with the open MRs it did not contain, as fresh looks wanted.
  5. Processing an observation rebuilds the MR's state, holder and intervals with the timeline engine and matches GitLab usernames to members. The worker is woken right after an observation is stored. Processing twice changes nothing.
  6. `GET /api/v1/me` returns the member, team, addresses, tracked projects and the AI reviewer's account name.
  7. `UC-21 E1`: a project tracked by another team is refused.
  8. `UC-04 A2`, `A3`, `E5`: agent-authored, author outside the team, and "Needs owner".

### T0.10 Freshness `[P0.11]`

- **Covers:** UC-04 E3, UC-24 A4, A5, E2
- **Files:** `backend/src/freshness/`, `backend/src/http/public/fresh_looks.ts`, test in `uc-24`
- **AC:**
  1. Every MR returned by any endpoint carries `lastSeenAt` and `lastSeenBy`.
  2. `isFreshEnough(mr, now)` is false after 30 minutes.
  3. `GET /api/v1/fresh-looks` returns the wanted MRs of the caller's team and projects; a new observation answers the request.
  4. `UC-24 E2`: a "reader out of date" report is stored per GitLab version and shown under Attention, once per version.

### T0.11 Roster, projects and attention `[P0.9]`

- **Covers:** UC-20 main flow, UC-21 main flow, A2–A6, E3; UC-19 E4
- **Files:** `backend/src/core/roster/`, `backend/src/http/app/roster_routes.ts`, tests `uc-20`, `uc-21`
- **AC:**
  1. The member list returns name, role, projects, extension connected and last report, and the problem markers for admins.
  2. The response has no speed number of another person; a test fails on any field named like a duration in the member list.
  3. Projects are added, allocated, archived and filtered; an archived project accepts no observations.
  4. `UC-21 E3`: fewer than two allocated members gives a warning, not a refusal.
  5. Attention lists: needs owner, authors outside the team, GitLab user unknown, no extension, reader out of date.

### T0.12 Baseline insights `[P0.6]`

- **Covers:** UC-13 main flow, A2, A8, E1–E3
- **Files:** `backend/src/core/insights/` (`percentiles.ts`, `baseline.ts`, `privacy.ts`), `backend/src/http/app/insights_routes.ts`, test `uc-13`
- **AC:**
  1. Per week: first-response time and time in review at the 75th and 90th percentile, in working hours; the share over 24 working hours; where the time went.
  2. Every speed number is returned with its health-check numbers (constitution article 6).
  3. `E1`: under 20 MRs returns counts and the MRs, no percentiles. `E3`: partial weeks are marked.
  4. Split by agent-authored, and filtered by project.
  5. The slowest MRs with their timelines.

### T0.13 App API: reads and "changes since" `[P0.7]`

- **Covers:** decision D8, UC-04 step 6
- **Files:** `backend/src/http/app/` (`home_routes.ts`, `mr_routes.ts`, `changes.ts`)
- **AC:**
  1. `GET /api/app/changes?since=<version>` costs one document read when nothing changed.
  2. Home returns the team's open MRs with holder, time held in working hours and last seen, and the list of allowed actions (empty in Phase 0).
  3. An MR of another team answers as not found, in the same shape as an unknown ID.

### T0.14 Design system `[P0.7]`

- **Covers:** [foundations](ux/foundations.md)
- **Files:** `app/src/design_system/` (`tokens.css`, and one folder per component of the catalogue in foundations 7.1 that Phase 0 needs: button, input, chip, clock chip, holder chip, last-seen stamp, MR row, timeline, sheet, banner, avatar, empty state, skeleton)
- **AC:**
  1. Every token of foundations sections 3 to 6 exists with its light and dark value.
  2. Each component has a component test for its states and an accessibility test with `axe`.
  3. Touch targets are at least 44 px under 1024 px. Text contrast meets WCAG AA in both themes.
  4. `prefers-reduced-motion` removes movement.
  5. The Playwright gallery test saves each component in both themes.

### T0.15 App shell, routing, API client and live sync `[P0.7]`

- **Covers:** [navigation](ux/navigation.md), decision D8
- **Files:** `app/src/platform/` (`shell/`, `router.tsx`, `session.tsx`, `live.ts`, `project_filter.ts`, `links.ts`), `app/src/api/client.ts`
- **AC:**
  1. Bottom bar under 600 px, rail to 1023 px, sidebar from 1024 px, by the width of the content area.
  2. Every route of navigation section 2 that ships in Phase 0 resolves; a device with no team is sent to `/start`, and a 401 removes the team from the device and returns there.
  3. The app polls "changes since" every 20 seconds while visible, at once on return, and not while hidden.
  4. Offline, the last-known data is shown with its age.
  5. The project filter lives in `?projects=` and is shared by every screen.
  6. No file under `features/` works out a holder, a clock or an eligible reviewer.

### T0.16 Access screens `[P0.5, P0.8]`

- **Covers:** UC-02, UC-18, UC-19, UC-27, UC-23 A6; screens of [screens-access](ux/screens-access.md)
- **Files:** `app/src/platform/access/`, `app/src/platform/teams_store.ts`, `app/src/platform/api.ts`, `e2e/access.spec.ts`
- **Changed on 26 November 2026:** the sign-in screens (Google, the mailed link, the code) are replaced by `/start`, `/create-team`, `/join/:teamId#secret` and `/device/:teamId#secret` (ROADMAP R12). The Firebase web SDK is removed from the web app.
- **AC:**
  1. Playwright: create a team at `/create-team` from an empty database, see the join link, and land on Home.
  2. Playwright: a second browser profile opens the join link, sees the team's name, gives a name and appears in Members. A taken name shows the error of `UC-02 E2`; an old link shows `UC-02 E1`.
  3. Playwright: reload and return through `/start`, which lists the device's teams; switch between two teams with the team switcher.
  4. Playwright: "Use on another device" shows a device link; opening it in another profile opens the same member's team.
  5. The device list survives a reload, and the app still works for the open tab when storage is unavailable. Wording matches [screens-access](ux/screens-access.md).
  6. Each screen matches its wireframe at 390 px and 1280 px (screenshots, loop step 6).

### T0.17 Home and MR card, read only `[P0.7]`

- **Covers:** UC-04; screens R2, R3 (Phase 0 form)
- **Files:** `app/src/features/home/`, `app/src/features/mr_card/`, `e2e/home.spec.ts`
- **AC:**
  1. Playwright: observations sent through the public API with a token appear on Home within one poll, with holder, time held and last seen.
  2. The MR card shows the timeline, the rounds and who last saw the MR. It shows no description and no finding text.
  3. Old data shows the stale banner; an empty team shows the empty state that points to the extension.

### T0.18 Members and projects screens `[P0.9]`

- **Covers:** UC-20, UC-21; screens T3–T6
- **Files:** `app/src/features/members/`, `app/src/features/projects/`, `e2e/team.spec.ts`
- **AC:**
  1. Playwright: an admin allocates a member to a project, archives a project and removes a member.
  2. A non-admin sees the lists without admin actions.
  3. No speed number and no reason for time off appears.

### T0.19 Settings and team setup screens `[P0.9, P0.10]`

- **Covers:** UC-23, UC-01 A1, UC-19, UC-20 A1, A6, UC-27 A1; screens S1, S3, S5, S8
- **Files:** `app/src/features/settings/`, `app/src/features/setup/`, `e2e/settings.spec.ts`
- **AC:**
  1. Playwright: create a token, see it once, reload and see only its name; revoke it and a call with it is refused.
  2. Playwright: an admin types the GitLab address; a malformed one shows the reason; `http://` shows the warning.
  3. Settings, "Team link": any member copies the link the device holds; an admin makes a new one after a confirmation; a device without a link, or with an old one, says so and offers no copy (`UC-19 A1`, `A3`).
  4. "Use on another device" shows the device link with the time it stops working (`UC-27 A1`). "Leave this team" asks for a confirmation and returns to `/start` (`UC-20 A6`). The member changes their name and picture (`UC-20 A1`).
  5. Attention lists what T0.11 returns.

### T0.20 Insights screens `[P0.6]`

- **Covers:** UC-13; screens T7, T8
- **Files:** `app/src/features/insights/`, `e2e/insights.spec.ts`
- **AC:**
  1. Each speed chart is drawn with its health check beside it.
  2. Under 20 MRs the screen shows counts and the MRs.
  3. Charts have a text alternative and do not rely on colour alone.

### T0.21 Extension: shell, token store, scope guard and popup `[P0.4, P0.10]`

- **Covers:** UC-23 main flow step 4, A1, E1; UC-24 E4, E5; screen X1
- **Files:** `extension/manifest.json`, `extension/src/background/` (`token/`, `guard/`, `sync/`), `extension/src/popup/`, tests
- **AC:**
  1. The manifest holds no Balto, GitLab or Jira address. The member types Balto's address in the popup, and the extension asks Chrome for access to it at run time (UC-23 step 3, ROADMAP R13).
  2. The token lives in the extension's own storage; a content script cannot read it (test with a mocked `chrome` API).
  3. The guard drops an observation for another address or an untracked project and one with a field outside the schema.
  4. The popup shows "Connected as", the last sync and "Reconnect" after a refused token.

### T0.22 Extension: page detector and address setup `[P0.9]`

- **Covers:** UC-01 main flow, A2, E1–E3, E5; screen X2
- **Files:** `extension/src/content/detect/`, `extension/src/popup/address/`, `extension/test/fixtures/`
- **AC:**
  1. `detectInstallation` recognises saved GitLab and Jira pages with and without a sub-path, and returns `null` for pages that are neither. It never decides by host name.
  2. "Take from current page" asks Chrome for exactly `base + "/*"`.
  3. Refusing the permission leaves the extension off for that address, with the explanation.

### T0.23 Extension: readers `[P0.4]`

- **Covers:** UC-24 main flow, A1, A6, E1, E2, E6, E7
- **Files:** `extension/src/content/readers/` (`gitlab_reader.ts`, `rest_reader.ts`, `jira_keys.ts`), fixtures per GitLab version
- **AC:**
  1. `readOverview` returns every open MR across pages and marks the snapshot complete only when all were read.
  2. `readMergeRequest` fills every field of `MrObservation`, with the activity times from GitLab.
  3. A missing field gives `reader_out_of_date`, never a guessed value.
  4. Not signed in gives `not_signed_in` and nothing is sent.
  5. The reader interface has no approve, merge, close, comment or push operation; a test lists its methods.
  6. From the description only the Jira keys and the evidence flag leave the reader.

### T0.24 Extension: sync client, scheduler and history import `[P0.4, P0.11]`

- **Covers:** UC-24 A3–A5, A8, E3; UC-01 main flow step 8, A5, E7
- **Files:** `extension/src/background/sync/`, `extension/src/background/scheduler/`, tests
- **AC:**
  1. An observation identical to the last sent is sent as "still the same".
  2. With Balto unreachable, the latest observation per MR is kept for up to 24 hours and sent later.
  3. Fresh looks are fetched about once a minute and background refresh runs every ten minutes with `chrome.alarms`; the member can switch it off.
  4. The history import reads 90 days in portions and continues after an interruption; the baseline is "partial" until it completes.

### T0.25 Packaging and self-hosting `[P0.1]`

- **Covers:** constitution article 24, [self-hosting guide](deployment/deployment.md)
- **Files:** `Dockerfile`, `deploy/Caddyfile`, `deploy/nginx.conf`, `deploy/balto.service`, the backup timer example (ROADMAP R15)
- **Changed on 26 November 2026:** replaces the cost guard (`billingGuard`), which switched Firebase billing off. Balto has no cloud bill any more.
- **AC:**
  1. The container image is `FROM scratch`, runs as a user who is not root, keeps its data in the volume `/data`, and has a health check on `/api/health`.
  2. The container starts on a clean machine, and the app works through Caddy with HTTPS.
  3. Binary size, idle memory and memory under a replay of 10,000 observations are measured and written in the self-hosting guide; idle memory is under 50 MB.

### T0.26 Phase 0 end to end

- **Covers:** the exit criteria of Phase 0
- **Files:** `e2e/phase0.spec.ts`, `backend/test/replay/` fixtures
- **AC:**
  1. One Playwright run: create a team, join through its link, create a token, send a 90-day history through the public API, open Insights and see the baseline.
  2. `npm run uc:coverage` reports no Phase 0 use-case ID without a test.
  3. Balto runs on the team's server from the binary or the container, behind HTTPS, as the self-hosting guide describes.

### T0.27 MRs by hand, without the extension `[P0.4, P0.7]`

- **Covers:** UC-26, decided on 22 November 2026: Balto must be usable without the extension
- **Files:** `backend/src/intake/by_hand.ts`, `backend/src/intake/hand_user.ts`, changes to `intake.ts` and `process.ts`; `POST /api/app/merge-requests` and `POST /api/app/merge-requests/{id}/steps` in `api/openapi.yaml`; `app/src/features/home/AddMrSheet.tsx`, `app/src/features/mr_card/StepActions.tsx`; `backend/test/use-cases/uc-26.test.ts`, `e2e/by-hand.spec.ts`
- **AC:**
  1. A member adds an MR by its link, with title, Jira key, author and draft optional, and it appears on Home as any MR does.
  2. Each step recorded by hand is a new observation with source `by_hand`, attributed to the member, never changed afterwards, and moves "last seen".
  3. Once an extension has read the MR, the hand entries are set aside from the timeline and steps are refused.
  4. A token cannot send an observation marked `by_hand`.
  5. Every flow of UC-26 has a use-case test.

## 7. Phase 1: Ownership and unblocking

**Ships:** UC-02, 03, 05, 06, 07, 08, 09, 10, 12, 22, 25, full UC-13 and UC-20.

| ID | Task | Covers | Acceptance criteria |
|---|---|---|---|
| T1.1 `[P1.1]` | Calendar: working pattern, time off, team holidays, review windows; `WorkingHoursLookup` built from them | UC-12, A1–A8, E1–E5 | Overlapping time off merges (`E2`). An end before the start is refused (`E4`). The private note is returned only to its owner. Time off for up to two past working days recomputes the clocks (`A6`). The team calendar marks days with fewer than two reviewers. |
| T1.2 `[P1.1]` | Calendar screens T1, T2, the availability sheet, profile S1, first-run setup A6 | UC-12, UC-02 steps 5–7 | Playwright: add time off, see what it affects, go "Away now" from the phone layout. The team calendar is a list under 600 px. |
| T1.3 `[P1.2]` | Working agreement: versions, validation, preview against 30 days; screen S6 | UC-03, A1, A2, E1, E2 | Invalid values are refused with the range (`E1`). An agreement that leaves nobody eligible is not published (`E2`). The preview states the share that would have met the target and the reminders per day. A new version applies only to reviews requested after it. |
| T1.4 `[P1.3]` | `chooseReviewers`, pure, mode Anyone; candidates built from roster, calendar and load; the assignment recorded with its cause in the audit log | UC-05 main flow, A1, A4, A5, A10, E1, E2, E4 | One test per row of the table in C4 section 3, per eligibility condition and per step of the next-developer order. The same input always gives the same person. Nobody on time off or a non-working day is picked. Assigned reviews are counted, not finished ones. The result explains the pick. No reviewer is named before the 5-minute grace period, and none later than 10 minutes after "ready". |
| T1.5 `[P1.11]` | Review plans: Sparring and Pool, proposing and accepting partners, ticket membership, stand-ins, general sparring partner | UC-22, A1–A13, E1–E7; UC-05 A7–A9, A11 | One active plan per ticket. The lead or the accountable human cannot be named (`E4`). A removed partner leaves the plan and the lead is told (`E3`). Until a partner accepts, MRs go as Anyone (`A2`). A pool is never notified as a group. |
| T1.6 `[P1.11]` | Review plan screens R6–R8, S4 | UC-22 | Playwright: create a Sparring plan, accept as partner in a second browser profile, see the next MR go to the partner. |
| T1.7 `[P1.4]` | Queue, MR card with actions, "Needs reviewer", take over; screens R1, R3 | UC-06, A2–A5, E2, E3 | Sorted by time left. "Take it" is offered only after the target is missed. "I reviewed it" asks for a fresh look. The allowed actions come from the API. |
| T1.8 `[P1.5]` | Acknowledge, commit, snooze, hand off; action sheets R4 | UC-07, A1–A4, E1–E3 | One commitment per round, at most one business day. A third hand-off is refused and the MR goes to "Needs attention" (`E2`). "Wrong person" excludes the reviewer from that MR. Each action is a stored event that the timeline engine reads. |
| T1.9 `[P1.6]` | My MRs, nudge, reassign, urgent, hand back; screen R2 | UC-08, A1–A6, E1–E3; UC-10, A1–A3, E1, E2 | "Nudge" is refused before the target with the time left (`A1`). Urgent needs a reason and is counted. Hand back starts a new round with the same reviewer. An action on an MR that changed shows the new state and changes nothing (`UC-08 E2`). |
| T1.10 `[P1.7]` | Escalation scheduler and notification dispatcher; the worker and the reminder queue | UC-09, A1–A5, E1–E3; the ladder | No notification leaves except through `dispatch/`. No reminder on an observation older than 30 minutes; a fresh look is asked first (`E2`). The daily cap holds, with urgent exempt and counted. Nothing is sent outside working hours or a review window unless urgent. A reminder for a merged MR is cancelled (`E3`). A job that runs twice sends once. Reminders due during an outage are sent once. |
| T1.11 `[P1.8]` | Installable app: manifest, service worker, Web Push adapter, devices, action screen N1, inbox N2, guide N3, S2 | UC-02 step 6, A1, A2, A5, A6, E4, E5 | Lighthouse reports the app as installable. Playwright with a granted permission receives a test notification and opens the action screen. Buttons are never the only way to act. The private-payload setting removes the MR title. A registration the push service reports gone is removed. |
| T1.12 `[P1.9]` | Offline cache of the shell and last-known data | navigation section 8 | Playwright offline: the app opens and shows data with its age; actions are refused with the reason, not queued silently. |
| T1.13 `[P1.12]` | Member management: roles, removal and its effects; screens T3, T4 in full | UC-20 A1–A6, E1–E3 | The last admin cannot be removed or demoted, nor leave while others are in the team (`E1`). Removal stops every member token and API token, reassigns held reviews, sends authored MRs to "Needs owner" and takes the member out of every plan. |
| T1.14 `[P1.13]` | Extension: click listeners, the Balto panel X3, "Set as reviewer in GitLab"; public endpoints for the panel | UC-25, A1–A6, E1–E6; UC-24 A2 | A click sends nothing by itself: the observation is what GitLab shows afterwards (`E1`). The panel decides nothing. `setReviewer` runs only after a click. The token never reaches the page. |
| T1.15 `[P1.10]` | Full Insights: health checks, by review mode, review load, the private view; screens T7–T9 | UC-13 A1, A3, A4, A7 | An access test proves no endpoint returns another person's response times. Review load shows counts and no speed. |
| T1.16 | Phase 1 end to end | The exit criteria of Phase 1 | Playwright with two browser profiles: an MR becomes ready, a reviewer is named, misses the target, is reminded once, hands off; the author sees each step. No Phase 1 use-case ID is without a test. |

## 8. Phase 2: Automated checks, context and flow

| ID | Task | Covers | Acceptance criteria |
|---|---|---|---|
| T2.1 `[P2.7]` | Automated checks gate: AI finding counts and the evidence flag in the observation, the 15-minute time-out, the author's next action | UC-16, A1–A5, E1–E4 | No reviewer is assigned while a finding is open, except for an urgent MR. The reviewer's responses carry counts only; a test fails on finding text in any response or table. A finding never notifies a reviewer. A repeated finding counts once (`E3`). |
| T2.2 `[P2.1]` | Ticket details: the Jira ticket reader, `POST /api/v1/tickets`, context on cards and in queue order | UC-14, A1–A3, E1–E3 | Only keys with a listed prefix, or rendered by GitLab as a Jira link, are kept (`E1`). Details show their age. Nothing is written to Jira. |
| T2.3 `[P2.2]` | Insights by ticket and epic | UC-14 step 5 | Waiting time groups by ticket and by epic, with the health checks beside it. |
| T2.4 `[P2.3]` | Chat adapter behind `NotificationChannel`: direct messages and one announcement per MR | UC-05 step 7, UC-09 E3 | One message per MR, edited in place, struck through on merge. Only `dispatch/` calls the adapter. |
| T2.5 `[P2.4]` | Stacks as groups | UC-08 A5, UC-11 A2 | The bottom MR is marked as blocking. After its merge the next MR is the new bottom and moves up. |
| T2.6 `[P2.5]` | Landing: ready-to-merge prompts and merge blockers | UC-11, A1, E1–E4 | No "ready" notification when auto-merge is set. A blocking gate is named with its holder. Balto offers no merge action. |
| T2.7 `[P2.6]` | Review session R5 | UC-06 A1, UC-09 A3 | Notifications are held during a session for at most 2 hours. A summary follows. |
| T2.8 `[P2.8]` | Limit on open reviews per person | UC-03, UC-05 A8 | The limit excludes a member as next developer and not as sparring partner. |
| T2.9 `[P2.9]` | Insights before and after each agreement version; agent MR size, abandoned agent MRs, merged despite a critical finding | UC-13 A4–A6 | Every number can be split by agreement version and by agent-authored (constitution article 23). |

## 9. Phase 3: Lanes and verification

| ID | Task | Covers | Acceptance criteria |
|---|---|---|---|
| T3.1 `[P3.1]` | Lane gates, the lane and its deciding gate on the card, two reviewers for Sensitive; screen S7 | UC-15, A1, A2, E1, E2, E5; UC-05 A6 | One test per gate, in order. An unreadable file list gives Sensitive (`E1`). The second reviewer is independent of the first. |
| T3.2 `[P3.2]` | Flags for deleted tests, changed assertions and changed CI configuration, from paths | UC-15 gate 1 | Each flag alone gives the Sensitive lane. |
| T3.3 `[P3.3]` | Work types and track record: computed, promotion proposed, daily cap, automatic suspension | UC-15 A3–A5, E4 | No code path sets `promotedToLow` without a recorded agreement version. A revert suspends the lane at once and returns open MRs to Standard. |
| T3.4 `[P3.4]` | Verification after merge: verifier, clock, result, sampling, waiver; R9 | UC-17, A1–A4, E1–E3 | The verifier is never the accountable human. Three overdue verifications pause the lane. Every Low-lane MR ends verified, with a concern, not sampled or waived. |
| T3.5 `[P3.5]` | Optional AI classifier | UC-15 A6 | A property test: for any classifier output the lane is never lower than without it. |
| T3.6 `[P3.6]` | Quarterly satisfaction pulse | Mission | Answers are stored without the member's identity. |

## 10. Order and progress

Within a phase the tasks run in ID order, except that the app tasks (T0.14 to T0.20) and the extension tasks (T0.21 to T0.24) can run beside the backend tasks once T0.2 is done.

```mermaid
flowchart LR
    t1["T0.1 Scaffold,<br/>loop, build"] --> t2["T0.2 Contract"]
    t2 --> core["T0.3–T0.4<br/>Clock, timeline"]
    t2 --> db["T0.5 Database"]
    db --> auth["T0.6–T0.8<br/>Access, teams, tokens"]
    core --> intake["T0.9–T0.13<br/>Intake, freshness,<br/>roster, insights"]
    auth --> intake
    t2 --> ds["T0.14–T0.15<br/>Design system, shell"]
    ds --> screens["T0.16–T0.20<br/>Screens"]
    intake --> screens
    t2 --> ext["T0.21–T0.24<br/>Extension"]
    screens --> e2e["T0.25–T0.26<br/>Packaging,<br/>end to end"]
    ext --> e2e
```

The rows below record the state of the Firebase version up to 26 November 2026, as history and as the behaviour the port must keep. The state of the port is in [ROADMAP.md](../ROADMAP.md), sections 6 and 7. Rows about sign-in, Firebase and the deploy script are marked superseded.

| Task | State on 22 November 2026 |
|---|---|
| Port to Go and SQLite | In progress since 26 November 2026. See [ROADMAP.md](../ROADMAP.md). |
| T0.1 Scaffold, loop, deploy script | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done. `deploy/deploy.sh` is written and has not been run against the live project. |
| T0.2 API contract | Done for the Phase 0 endpoints. One-step connect (UC-23 A1) is not in the contract yet. |
| T0.3 Working clock, T0.4 Timeline engine | Done. The replay tests sit beside the code; `backend/test/replay/` has no recorded GitLab sequences yet. |
| T0.5 Database layer | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done behind the `Store` interface, in memory and on Firestore. The use-case tests pass against the Firestore emulator (first run on 22 November 2026, with Java 27). `scripts/java21.sh` now skips the macOS `/usr/bin/java` stub, which had made the emulator hang. The job queue comes with T1.10. |
| T0.6 Sign-in | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done, except UC-02 E6 (a removed member), which needs member removal from T1.13. |
| Sign-in through Firebase Authentication | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done in code, 25 November 2026, on the owner's decision: no sign-in codes. **Backend:** `POST /api/app/auth/identity` takes the identity provider's proof and starts Balto's own session; `GET /api/app/auth/options` tells the web app which provider the installation uses. The port `IdentityVerifier` has two adapters in `gateways/identity/`: Firebase (`verifyIdToken`) and a stand-in for local runs, which `createApp` refuses outside dev mode. `auth/challenges.ts`, the `emailChallenges` collection, `/auth/start`, `/auth/verify` and the code mail are removed. **Web app:** "Continue with Google" and "Email me a sign-in link" on Sign in, Create a team and Join (`platform/access/IdentityChoice.tsx`, `identity.ts`), "Check your inbox" at `/signin/sent`, the link page at `/signin/link`; the Firebase web SDK is loaded only when someone signs in. **Tests:** UC-02, UC-18 and UC-19 use-case tests rewritten, 14 component tests, the end-to-end tests go through the link. **Not done:** Authentication is not switched on in the Firebase project and nothing of this is deployed (deployment brief, step 7); Google's window and Firebase's real email cannot be run by the tests, so both wait for a first try on the live site; Google sign-in inside Balto installed on an iPhone is untested; UC-19 A2 (invitation by email) and the join-result mail still need the mail relay. |
| T0.7 Teams, invitations, addresses | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done, except invitation by email (UC-19 A2) and the slow-down of a leaked link (UC-19 E6). |
| T0.8 API tokens | Done, except one-step connect (A1). |
| T0.9 Intake, T0.10 Freshness | Done. |
| T0.11 Roster, projects, attention | Done for Phase 0. "Wrong person" (UC-21 E2) and "not found" (E4) need Phase 1 and the extension. |
| T0.12 Baseline insights | Done. |
| T0.13 App API | Done. |
| T0.14 Design system, T0.15 Shell | Done for the components Phase 0 uses. Open: `axe` tests, the project filter control in the shell, the command palette, keys, the offline cache of the shell. |
| T0.16 Access screens | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done: A1 to A5. A7 waits for the extension. |
| T0.17 Home and MR card | Done, read only. |
| T0.18 Members, projects | Done as lists with the admin actions. The member page (T4) and project page (T6) are not built. |
| T0.19 Settings, team setup, attention | Done. Open in S5: AI reviewer account, invitation by email (superseded on 26 November 2026: Balto sends no mail), setting aside a token's observations (the API has it). |
| T0.20 Insights | Done as a table with tiles. The paired charts of the specification are not built. |
| T0.21 Extension shell, token store, guard, popup | Done, except one-step connect (UC-23 A1), which is not in the contract yet; "Reconnect" opens Settings, API tokens meanwhile. Checked by hand in Chromium: the popup loads and a refused token is shown. Token expiry warning (A3) needs the expiry in `GET /api/v1/me`. |
| T0.22 Page detector, address setup | Done. Tested on recorded gitlab.com and Jira pages, with and without a sub-path. The permission question needs a real click, so the flow is covered by component tests and not yet run in Chrome. |
| T0.23 Readers | Done for the REST reader (D28): every field of `MrObservation` except `changedLines`, `changedPaths` (Phase 3) and `aiFindings` (Phase 2, UC-16), sent as null. Read live from five current gitlab.com MRs. **To check on the team's GitLab:** the notes fixture is written by hand, and the `bot` flag of `/api/v4/users/:id` could not be seen without signing in. |
| T0.24 Sync client, scheduler, history import | Done (D29). "Still the same" with a fingerprint both sides compute alike; the latest observation per MR kept 24 hours; alarms every minute and every ten minutes, with the switch in the popup; reads when a team GitLab tab loads or is shown again; the 90-day import in portions of 20, resumable, with its progress making the baseline partial. Checked in Chromium: the alarms exist, and the background read carries the GitLab session cookie. `e2e/extension.spec.ts` runs the built extension in Chromium against the run's Balto and a fake GitLab answering from the gitlab.com recordings: connect, an MR page read and shown on Home, "still the same", the history import, and "not signed in". **Not yet run against a real signed-in GitLab:** that needs the team's GitLab or a test account. |
| T0.25 Cost guard | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Done in the repository: the function, its tests, and in the deployment brief the service account (`413213307436-compute@…`), its role (Project Billing Manager) and the scratch-project test, step by step. **Open, for a person with access to the billing account:** create the budget and its topic, grant the role after the first functions deploy, run the scratch test once. |
| T0.26 Phase 0 end to end | AC1 done: the Playwright run creates a team, invites and joins, creates a token, sends a 90-day history through the public API and shows the baseline; `e2e/extension.spec.ts` adds the built extension itself. AC2 open: Phase 0 use-case IDs without a test remain, listed by `npm run uc:coverage`. AC3 blocked: the functions cannot be deployed before the budget and the secrets exist (deployment brief, steps 2 and 5). |
| T0.27 MRs by hand | Done in the repository: backend, contract, Home sheet, MR card steps; 14 use-case tests pass. The constitution amendment to articles 4, 10 and 11 awaits two approvals. `e2e/by-hand.spec.ts` passes on desktop and phone with the rest of the end-to-end suite (24 passed, 2 extension tests skipped on phone as before), run on port 5006 because a dev server held 5005. |
| T1.1 Calendar | Done for UC-12 main flow, A2–A6, A8, E1–E5: working days and hours, review windows, time off (whole days or part of a day, merged when overlapping), Away now, I am back, At capacity with the 5-day confirmation, team holidays, the team calendar, and the effect of an entry. The calendar now builds the `WorkingHoursLookup` for the timeline, the MR views and Insights; the Phase 0 default (Monday to Friday, 09:00 to 17:00) stays the default until a member saves a pattern. A change reaching into the past recomputes the clocks. 21 use-case tests in `backend/test/use-cases/uc-12.test.ts`, green in memory and on the Firestore emulator. **Open:** A1 (hand off before time off) needs T1.8; A7 (stand-in for a sparring partner) needs T1.5; the held notifications of step 5 and E5 need T1.10; assignment skipping a member on time off needs T1.4. |
| T1.2 Calendar screens | Done for T1, T2 and the availability sheet, opened from the avatar on every screen, with the "Still at capacity?" banner. Calendar is a main destination; on a phone Projects moved under "More", as navigation 3.1 has it. The calendar grid (foundations 7.1) and a radio group are new in the design system. `e2e/calendar.spec.ts` passes on desktop and phone, with the rest of the suite (26 passed, 2 extension tests skipped on phone as before), run on port 5006 because a dev server held 5005. **Open:** first-run setup A6 (`/welcome`), whose steps 2 and 3 need push (T1.11) and one-step connect (UC-23 A1). Until reviews are reassigned (T1.8), "This affects" lists the reviews held and says that Balto does not reassign them yet, where the specification has "Set away and hand off 3 reviews". |
| T1.3 Working agreement | Done for UC-03 main flow, A1, A2, E1, E2: the values with their ranges, one draft of the next version kept on the server for its admin, the preview against the last 30 days beside the version in force, publishing with the list of changes, the history, and a project's own response target. Every MR now carries the response target of the version that was in force when its review was requested (`responseTargetMinutes`), shown on the MR card. Screen S6 at `/team/agreement`, a third tab under Team, read only for members and for an admin while another admin holds the draft. 16 use-case tests in `backend/test/use-cases/uc-03.test.ts`; `e2e/agreement.spec.ts` passes on desktop and phone. **Open:** telling all members what changed (step 3) needs the dispatcher (T1.10), so the publish sheet says that Balto does not notify them yet; the prompt "Review before requesting more" (A1) comes with My MRs (T1.9), the limit is only stored; "Before and after in Insights" from the history comes with T2.9; the values are not yet used for assignment or reminders, which are T1.4, T1.5 and T1.10. |
| T1.4 Reviewer rule | Done for UC-05 main flow, A1, A4, A5, A10, E1, E2, E4. `chooseReviewers` is pure, in `core/assignment/`, with all six rows of the C4 table, each eligibility condition and each step of the order under test (32 rule-table tests), although only mode Anyone is reached until review plans exist. `backend/src/assignment/` builds the candidates from the roster, the calendar and the assignments, and records each pick as an `assign_reviewer` event, a row of `reviewerAssignments` and an audit entry with its cause. The `worker` function exists and runs this every minute; on the dev server a timer does. A reviewer set in GitLab is recorded as the author's choice and counts as a review assigned. The MR card shows the reason line ("Ben: 0 reviews today, 3 this week", "You are next."); with nobody eligible the card, Home and Attention say who is back first. 17 use-case tests in `backend/test/use-cases/uc-05.test.ts`, green in memory and on the Firestore emulator; `e2e/assignment.spec.ts` passes on desktop and phone. **Open:** telling the reviewer, the author, the admin and the earlier reviewer (steps 5 to 7, E1, E2) needs the dispatcher (T1.10); "Assign anyway" (E1) comes with My MRs (T1.9); "wrong person" (E3) with T1.8; plans, stand-ins and the lead's prompt (A7 to A9, A11) with T1.5; code owners (A3) are not in the observation; two reviewers (A6) are Phase 3. |
| Visual pass, 22 November 2026 | Done on what exists. Design system: a count in a card's heading, the stat grid (tiles of one size), facts (a label over each value), the share bar, the data table in its own scrolling frame, a field with its unit, and a select drawn like the other fields. Home, the MR card, Insights ("Where the time went" as one bar with its legend, the week table dense and grouped), Members and API tokens use them. The shell keeps a destination current on the screens under it (Home on an MR card, Team on the agreement) and marks "More" on a phone. Screenshots now wait for the theme to settle and move the pointer away, so the dark pictures show the real colours. **Open, as before:** the paired charts of T7, the `axe` tests, the command palette. |
| T1.5 Review plans | Done in the backend for UC-22 main flow, A1 to A6, A8, A9, A11, A13, E1 to E5, E7, and UC-05 A7, A8, A9, A11. `core/plans/` holds the plans (one active plan per ticket through a key document, a plan for one MR, a title for work without a key, attaching an MR, stand-in partners, the general sparring partner) and the pure rule that finds the plan of an MR. The reviewer rule now receives that plan; the MR card says which plan applies and words the reason line for a sparring partner, a pool and a stand-in. App API under `/api/app/review-plans`, `/api/app/general-partner` and `PUT /api/app/merge-requests/{id}/review-plan`; `PUT /api/v1/review-plans` for another application. 23 use-case tests in `backend/test/use-cases/uc-22.test.ts`, green in memory and on the Firestore emulator. **Open:** every notification (asking a partner, telling the lead of an answer, a removal or a stand-in: steps 4, A2, E3, E7) needs the dispatcher (T1.10), so answers and proposals are only shown in the plan; "End the plan?" (A7) and "Name a stand-in?" after three working days (A4) are not suggested yet; A10 is Phase 3; A12 comes with the panel (T1.14); E6 with member removal (T1.13); the screens are T1.6. With every partner reviewing, the MR is ready when GitLab's approvals are given, not when every partner has approved: that needs a decision on `deriveState` (see section 11). |
| T1.6 Review plan screens | Done for R6, R7, R8 and S4 on the API of T1.5, 23 November 2026. `app/src/features/plans/` holds the list (`/plans`, `/plans/sparring`, with "Asked of you" for plan requests and general-partner requests, and the ended plans collapsed), the editor (`/plans/new`, `/plans/{id}/edit`, also opened from an MR with `?mr=`: project and ticket or a title, the three modes, the candidates with ticket count, limit and time off, Balto's proposal ticked, "Every partner reviews each MR") and the plan (people with their answers, open and merged MRs, Accept, Decline, Step down, Change, End the plan, Attach an MR, Name a stand-in, "Ask" the proposed next partner). S4 is `app/src/features/settings/Partner.tsx`, a third tab of Settings. The MR card names the plan that applies with a link, and asks the lead "Name a sparring partner for this ticket?" (UC-05 A9). Plans is a main destination. `e2e/plans.spec.ts` passes on desktop and phone: a Sparring plan, accepted in a second session, the next MR goes to the partner; E2; the general sparring partner; ending the plan. **Open:** the list beside the plan from 1024 px (the plan opens as its own page on every width); the editor as a sheet over the MR card (it is a page); "Change who reviews this MR" on every card of the author (the API does not yet say who may plan an MR, so the card offers it only with the A9 prompt); the suggestions "End the plan?" and "Name a stand-in?" (A7, A4) and every notification, as in T1.5; Jira details on R8 come with T2.2. |
| T1.7 Queue and take over | Done for UC-06 main flow steps 1 to 3, A2 to A5, E2, E3, and "Check now" of UC-04 E3, 23 November 2026. **Backend:** `GET /api/app/queue` returns "Waiting on me" (least time left on the response target first), "Needs reviewer in the team" (the member's projects, longest unowned first) and "Past target in the team" (oldest first). `MrSummary` gained `responseMinutesLeft`, `reviewStartedBy`, `checking`, `gitlabUpdatedAt`, and its `allowedActions` now carry `review_in_gitlab`, `i_reviewed_it`, `take` and `check_now`. `POST /merge-requests/{id}/take` records an `assign_reviewer` event, the assignment with the cause `taken` and the audit entry with the previous reviewers, one take per wait; it is refused with the reason for the author, a reviewer of the MR, a member outside the project, a member who is away, and before the target is missed. `POST /merge-requests/{id}/fresh-look` asks the extensions for a fresh look and records nothing else. The rules are pure, in `core/actions/take.ts`; the timeline engine lets a take-over stand over the reviewer GitLab shows, until GitLab's reviewer field changes, and reports who started a review. **Web app:** `/queue` is where `/` leads (R1): the list with the clock chip, "Review in GitLab" and "I reviewed it" on the first row, the empty state, and the two team lists with "Take it" and its sheet; Home has the tabs "Waiting on me" and "All merge requests" (`/mine`, the Phase 0 list). The MR card (R3) shows the clock, the queue's actions as the API allows them, "Checking…", who started a review, and "Updated since you opened it" with "Show". Tests: `uc-06.test.ts` (10), three engine tests, `queue_words.test.ts`, and `e2e/queue.spec.ts` on desktop and phone (it waits two minutes for a one-minute target to be missed). **Open:** telling the author and the previous reviewer about a take-over, and anything else that notifies (T1.10); step 6 "Next: !124"; the Home overview with the day's timeline, "Snoozed", "Commit to a time", "Can't review" (T1.8); Jira priority in the order (T2.2) and the stack position (T2.5); the session (T2.7); E1 "Remind me at my desk" (needs devices, T1.11); "2 more waiting in other projects"; the Away card on the queue; the card as a pane beside the list. |
| T1.8 Commit, snooze, hand off | Done for UC-07 main flow, A1 to A4, E1, E2, 23 November 2026. **Backend:** `GET /merge-requests/{id}/review-options` gives the reviewer who holds an MR the times to commit to (each as a moment in their working hours), the proposed next reviewer by the reviewer rule with the other eligible people and the ones who are not with the reason, whether the MR may be returned, and the review window a snooze lasts to. `POST …/commit`, `…/hand-off` and `…/snooze` store an event each (`commit`, `hand_off`, `snooze`); the timeline engine reads the first two, both as a response. One commitment per member and round. A hand-off records the assignment with the cause `handed_off`, counts on the earlier reviewer's assignment, and after two a third is refused and the MR is listed in `Attention.handedOffTwice`. "Wrong person" and returning an MR exclude the member from that MR. `MrSummary` gained `commitment`, `snoozedUntil` (the caller's own only) and `handOffs`; the queue gained `snoozed`. A standing commitment holds a take-over back. **Web app:** the reviewer's sheet (`platform/ReviewerSheet.tsx`): "Commit to a time", "Can't review" with the reason, the people and the notes of A3, A4 and E2, and from the first row of the queue "More" with every allowed action. The queue shows the commitment on the clock chip and the "Snoozed until" list; the card shows the commitment to everyone, the snooze to its member, and "Handed off"; Attention lists "Needs attention". Tests: `uc-07.test.ts` (10), five engine tests, `queue_words.test.ts`, `e2e/reviewer.spec.ts` on desktop and phone. **Open:** every notification (the new reviewer, the author, the admins) and the reminder that moves to the commitment (T1.10); E3 commitment missed (the reminder is T1.10, the author's reassign offer T1.9); the sheets on the action screen N1 (T1.11) and in the panel (T1.14); the project-wide "cannot approve" flag of C4 (`flaggedCannotApprove` stays false: UC-07 A3 excludes for the MR only); un-snoozing by hand. |
| T1.9 My MRs and the author's actions | Done for UC-08 main flow, A1 to A4, E2, and UC-10 main flow, A3, E2 (A2 and E1 were already in the engine), 24 November 2026. **Backend:** `GET /api/app/mine` lists the caller's own open MRs as "Your move" (longest held first), "Waiting on others" (past target first, then least time left) and "Drafts". `MrSummary` gained `mine`, `nextAction` (the one thing that moves the MR, chosen by the API: nudge, reassign, hand back, merge in GitLab, fix the pipeline), `nudgedAt`, `urgent` and `answeredBy`. `GET /merge-requests/{id}/author-options` offers whom to reassign to, the count of urgent marks this month, and whom a hand-back goes to. `POST …/nudge`, `…/reassign`, `…/urgent`, `…/hand-back` each store an event; the rules are pure, in `core/actions/author.ts`. A nudge is refused before the target with the time left, and is one per wait. Reassigning is allowed after the escalation buffer (past the target, or since the nudge) or once a commitment was missed, and records the assignment with the cause `reassigned_by_author`. Urgent needs a reason, is once per MR, and is counted from the audit log (new index `auditEntries`: team and time). A hand-back starts a new round with the same reviewer; with that reviewer away another eligible one can be named (`holder_went_away`). An action on an MR that changed is refused with the new state ("Approved a moment ago. Nothing was reassigned."). **Web app:** `/mine` is "My MRs" (R2) with the next action on each row and "Add a merge request"; the Phase 0 list of the team's MRs moved to `/all`, the third tab of Home. The author's sheet (`platform/AuthorSheet.tsx`) holds Nudge, Reassign, Mark urgent and Hand back; the card shows the author's actions, the nudge, the urgent chip and who responded. Tests: `uc-08-10.test.ts` (11), two engine tests, `author_words.test.ts`, `e2e/author.spec.ts` on desktop and phone. **Open:** the reminder a nudge sends, the immediate notification of an urgent mark, telling both reviewers about a reassignment, and with them UC-08 A6, E1, E3 (T1.10); UC-10 A1 "Hand back to Ana?" after 15 minutes (Balto holds no thread counts); "Resolve 3 threads" and "Rebase" as next actions (Balto holds neither threads nor conflicts on the MR document); "Assign anyway" (UC-05 E1); stacks (T2.5); "Change who reviews this MR" on the row; the author limit card (UC-03 A1). |
| T1.10 Escalation and dispatch | Done in part, 25 November 2026: UC-09 main flow steps 2 and 3, A1, A2, A4, A5, E1, E2, E3, and of the ladder "Reviewer assigned" (to the reviewer), "Target missed", "Target plus buffer", "Commitment missed", "Urgent MR" and the nudge. **Pure:** `core/escalation/ladder.ts` plans the reminders of an MR from its derived state, each with a key that stays the same for the same wait. **Scheduler:** `core/escalation/schedule.ts` keeps the `reminders` collection in step with the plan whenever an MR is rebuilt or the calendar changes: it schedules, moves and cancels. **Dispatcher:** `dispatch/dispatcher.ts`, run by the worker every minute, takes each due reminder in a transaction and checks, in this order, that the ladder still plans it, the recipient's working hours and review windows, freshness (a fresh look is asked, the reminder waits), recent activity, and the daily cap; urgent ones skip the hours and the cap and are counted apart. Each one sent is a `notifications` document. No channel exists yet (Web Push is T1.11), so a notification waits in the app for the inbox; with channels, a reminder nobody received is retried three times and then marked undelivered, and the author sees "Couldn't reach Ana" and may reassign. Time off that begins while a reviewer holds a review reassigns it (A4) and tells the author. **Not done:** the daily digest (step 4, open decision 29), the list before the weekend (step 5), A3 (review sessions are Phase 2), the 50 % highlight as a notification-free queue mark beyond the clock chip, "Reviewer assigned" to the author (inbox only), "No longer yours", UC-08 E1 (the nudge sheet saying when a capped nudge arrives), editing a chat message in place (no chat). The grace period of UC-05 still uses `assignDueAt` on the MR, not the reminder queue. Tests: `ladder.test.ts` (15), `uc-09.test.ts` (15). |
| T1.14 Extension: panel, click listeners, "Set as reviewer" | Done for UC-25 main flow, A1 to A6, E1 to E6, and UC-24 A2, 25 November 2026. **Backend:** `GET /api/v1/panel?url=` returns a `PanelView` (the MR, since when it is held, the plan as one line, the choice of who reviews for the person accountable for the MR, the reviewer's options, whom to set in GitLab); `POST /api/v1/merge-requests/{id}/actions` takes commit, hand off and hand back by the rules of the app's routes. An MR under a review plan of its own or of its ticket is due for its reviewer at once, with no grace period (UC-25 step 5), also when the plan is made while the MR waits. The MR document keeps the usernames in GitLab's reviewer field (`gitlabReviewers`), from which `core/actions/set_reviewer.ts` says whom the author is offered to set. **Extension:** the content script (`content/panel/`, `content/clicks/`, `content/readers/gitlab_controls.ts` and `set_reviewer.ts`), the background's `panel/` (messages, registration), `scheduler.clicked`, three new client calls. The panel collapses to a pill and remembers that and its side. **Tests:** `uc-25.test.ts` (16), 71 new extension tests (the view per state of X3, the controller, the background's answers, the click reads, the one write), and `e2e/extension.spec.ts` in Chromium against the fake GitLab: the author chooses Sparring, clicks "Mark as ready", Ana is named, the author sets Ana in GitLab; the fake GitLab receives exactly one request that is not a GET. **Not yet run against a signed-in GitLab:** the labels and test ids of GitLab's controls and the write with the session and the CSRF token are taken from GitLab's documentation and English interface, not from a recorded page (the recorded pages are signed out). **Open:** "Give the work a title to use it for more MRs" (UC-22 A5) is not offered in the panel; snooze is not in the panel (X3 does not list it); after a hand-off the panel shows the new holder with the reason line, not the sentence "Handed off to Ben. Ben and Sam were told."; the time of "Merged at 11:20" is not in the API, so the panel says "Merged"; an open GitLab tab gets the panel at its next load after the extension is connected. |
| Extension download from the page | Done for UC-23 A6, 26 November 2026. `extension/build.mjs` writes the built extension as `app/dist/downloads/balto-extension.zip` with `extension.json` (version, size), using its own small zip writer (`extension/zip.mjs`, no dependency); Hosting serves both with `no-cache`; `deploy/deploy.sh` builds the extension after the web app and stops without the archive. `ExtensionDownload` in `app/src/platform/` is one block with its heading, an illustration (an inline SVG of the panel on an MR page, coloured by the tokens, hidden from screen readers), a primary "Download" button whose accessible name is "Download the Balto extension for Chrome", the version and the five steps as a numbered rail; it stands on the sign-in page, under Settings, API tokens and in Home's empty state, and puts the picture beside the words from 620 px. `ButtonAnchor` takes `download` and `label` for it. Tests: three for the archive, four for the component, one for the button, and `e2e/smoke.spec.ts` downloads the archive from the page. Open decision 17 (Web Store or company policy) stays open. First-run setup A6 (`/welcome`), whose step 3 has "Install the extension", is still not built. |
| Deploy, 23 November 2026 | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** `deploy/deploy.sh --only hosting,firestore` ran to the end for the first time: the web app and the Firestore rules and indexes are live at `https://balto-review.web.app`, version `20261123-082257`. The functions are not deployed (budget and secrets, T0.25, T0.26 AC3), so the API answers 404 there. The run was the first to take the end-to-end tests through the Firebase emulators, and it found: an MR added by hand answered "not found" where a trigger processes observations (fixed: a hand entry is processed at once); the emulator starts no worker (a run can be asked for at `POST /api/dev/worker`, in the emulator only); the dev outbox was kept per process (now shared through a file, in the emulator only); and tests that assumed an observation is processed before the answer returns. **Open, found on the way:** on Firebase a screen can reload before the trigger has rebuilt the MR and then shows the earlier state until the next change, because the team's version is raised when an observation is stored, not when it is processed. |
| Phase 1, other tasks; Phases 2 and 3 | Not started. |

Update this table in the MR that finishes a task.

## 11. Decisions made while building

These were not specified. Each one needs a person's confirmation, like the choices in section 3.

| Decision | Reason |
|---|---|
| The database is reached through one small interface, `Store`, with two implementations: Firestore, and one in memory for the local dev server and fast tests. **Kept in the port on 26 November 2026:** the same port over SQLite, the only implementation; tests use a real SQLite file (go-port plan, P1) | The Firestore emulator needs Java 21, which this machine does not have. The use-case tests run against both; a deploy demands the emulator run. |
| Times are stored as ISO 8601 strings in UTC, not as Firestore timestamps. Kept in the port, so the API answers keep their shapes | Both stores then compare and sort them the same way. C4, section 5, says timestamps. |
| An MR's timeline is stored on the MR's document, not in a collection of intervals | One document read per MR card and per list row, to stay inside 50,000 reads a day. The intervals are derived and can be rebuilt. |
| A member's projects are a list on the member's document, in place of a `PROJECT_MEMBER` table | The same reason. |
| An unchanged MR moves "last seen" at most once in five minutes | A background refresh every ten minutes from ten browsers would otherwise use most of the 20,000 writes a day. |
| "Changes since" keeps the session's team for one minute per function instance | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** So that a poll costs one read (decision D8). The endpoint returns a version number only. |
| Every active member is allocated to a new project | UC-21 leaves it open. A new member is allocated to all projects when joining (UC-02 step 4), so this is the same rule. An admin narrows it. |
| A project tracked by another team is refused without naming that team's admin | UC-21 E1 asks for the admin to contact; constitution article 15 says a team's data is visible only to its members. The constitution wins. |
| The invite link is shown once, when created | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** As the note in [screens-team](ux/screens-team.md#s5-team-setup) proposes. |
| Moving a team to another GitLab installation is refused | UC-01 A6 does not say what happens to the projects ([UX question 7](ux/README.md#6-questions-for-the-team)). |
| Someone who signs out on purpose starts at Home when they sign in again; an expired session returns to its page | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Navigation says a signed-out visitor returns to the route. Returning to Settings after choosing "Sign out" read as a fault in the end-to-end test. |
| Phase 0 has no calendar, so everyone works Monday to Friday, 09:00 to 17:00, Bern time | UC-12 is Phase 1. The baseline needs working hours now. |
| One time for all of Balto: Bern time (`Europe/Zurich`), in the clock and in every date and time the app shows. No member has a time zone, and sign-up no longer sends the device's zone | The team's decision of 22 November 2026 (D27). |
| The extension is built with `tsc`, as ES modules, with no `@types/chrome`; since T1.14 the one content script is bundled with esbuild (decision D31) | No dependency but esbuild, a root devDependency, for the one file Chrome loads as a classic script. Chrome loads the service worker and the popup as modules; `extension/build.mjs` fails when a relative import lacks `.js`. `src/chrome.ts` types only the part of Chrome's API in use, and every module takes it as an argument, so tests use a fake. |
| The scope guard checks the closed schema with its own walker over `extension/src/api/schemas.ts`, generated from the contract | An extension may not use `eval`, which ajv needs to compile a schema. The backend still validates everything fully. |
| The token is kept in `chrome.storage.local`, closed to content scripts with `setAccessLevel('TRUSTED_CONTEXTS')` before it is written | Survives a browser restart, unlike session storage. Checked in Chromium. |
| The background answers the popup's messages only to pages of the extension's own origin; since T1.14 a content script in a tab may send the panel's five messages and no others | A content script shares the extension's id but reports the web page's address. The panel's messages carry no token and no address: the page is the one Chrome names. |
| The reader takes MR data from GitLab's REST interface with the member's session; the page only says that it is GitLab, its base address and the project | The team's decision of 22 November 2026 (D28), with the latest GitLab release as the target. |
| The reader runs in the service worker over `/api/v4` with the member's session, and is started by the tab's address and by alarms; no content script runs on GitLab's pages in Phase 0 | UC-24 A5 needs reads with no GitLab tab open. One reader for all triggers. Decision D29. |
| "Still the same" carries the MR and a fingerprint; Balto answers `send_in_full` when it does not hold that observation | The contract had no short form for UC-24 A8. A fingerprint cannot make Balto believe a state it never received. The backend's canonical form now orders keys by code point instead of `localeCompare`, so a locale cannot change it; an MR whose next observation is identical may be stored once more after this change. |
| The history import sends its progress with each portion (`historyImport`), and the baseline names it (`historyImport: { percent, done }`) | UC-01 E7 and UC-13 E3 need "partial: history import at 60%". The percentage counts MRs listed by GitLab and stops at 99 until the import is done. |
| The history import lists merged MRs with `updated_after` and keeps those whose `merged_at` is in the 90 days; one with no `merged_at` is left out | GitLab has no "merged after" filter in every version. Recorded from gitlab.com: the list holds MRs merged long before but updated since, and an imported MR with no merge time. |
| A reader failure has a fourth kind, `gitlab_unavailable`, for GitLab answering 5xx or not at all | Such an answer is neither "not signed in" nor "reader out of date", and must not alert the admins as one. |
| Pipeline statuses: `canceled` counts as failed, `skipped` and `manual` as no pipeline, and every waiting or running status as running | GitLab has more statuses than the observation. A status the reader does not know is "reader out of date". |
| Jira keys are taken in upper case only, from the title, the source branch and the description | As GitLab's own Jira integration does. A lower-case rule read `fix/issue-40241` as a key. |
| The evidence block is present when the description has three labelled lines: "Purpose:", "Tests run:", "Proof it works:" | Workflow step 1 names these three. **Proposed:** the team should confirm the wording. |
| `isBot` comes from GitLab's own user record (`bot`), cached per reader | The MR answers do not carry it, and guessing from a username is not allowed. |
| `google-auth-library` was added for `billingGuard`; `jsdom` for component tests | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Google's guide for the cut-off uses it. |
| Ports: the dev server uses 5005 (until 26 November 2026 also the Hosting emulator) | macOS uses 5000. |
| A hand entry is a whole observation (UC-26): the previous hand entry with the step applied, `trigger: by_hand`, `readerVersion: by-hand`, at the moment of recording and at least one millisecond after the previous one | The timeline engine stays unchanged and pure, and replays hand entries like any observation. Fields nobody can know by hand are empty: pipeline `none`, no branches, no size, evidence block present (so Phase 2's checks do not hold it). |
| A member without a known GitLab username appears in hand entries as `balto:<member id>` | GitLab usernames cannot contain ":", so it never matches a real GitLab user, and the engine still recognises the member as author or reviewer. |
| Once any extension or API client observation of an MR exists and is not set aside, all its hand entries are set aside | UC-26 A3: the extension's readings take precedence. Mixing them would let a hand entry with a later time hide what GitLab shows. |
| Hand steps are offered through `allowedActions` as `step:<name>` | The API decides which steps fit (constitution article 13); the app only shows them. |
| A changed working pattern applies from the day it is saved (`earlierPatterns` on the member and in the clock's input), not to every past day | Every new observation rebuilds an MR's whole timeline. With one pattern only, a change would rewrite clocks already measured. T1 says "Applies from now"; whole days keep a day's clock consistent. |
| Time off is stored as two instants; whole days run from 00:00 to 00:00 in Bern time | The clock already reads time off as instants. Part of a day is the same shape with times. |
| An entry may last at most a year, and may start on the last two working days at the earliest, counted in the member's pattern and the team holidays | UC-12 A6 gives the two days. The year stops a typing mistake from taking someone out for decades. |
| Up to 6 review windows | T1 says "up to the number the API allows" without a number. |
| A working day's end must be after its start; a pattern needs at least one working day | The clock could read a pattern past midnight, but nobody asked for night shifts, and an empty pattern would make a member silently never assignable. |
| "Can review" on a day, for the team calendar, the effect of an entry and Attention: active, allocated to the project, GitLab username known, and working at least part of the day. At capacity is not counted, since it is a status of today, not of a date | The same conditions as the next developer in UC-05 step 3, minus those that only exist at the moment of assignment. |
| Attention lists the days in the next 14 on which a project has nobody to review, counting only days on which one of its reviewers would normally work | Without the second rule every weekend would be listed. |
| The team calendar leaves out days that nobody shown works by pattern (weekends); team holidays stay, marked | T2's wireframe shows working days only. |
| "Away" in C4 includes a day not worked. The availability sheet selects the stored status on such a day and the shell says "Not working today", so that "Away until" stays one tap away on a weekend | Found in the end-to-end test, which ran on a Sunday: the sheet showed Away as already chosen and could not start time off. |
| The effect of "Away until" is asked with `fromNow`, so it starts at this moment like the saved entry | Previewing whole days marked the entry as reaching into the past. |
| A draft of the agreement is a row of `AGREEMENT_VERSION` without a version number, one per team | S6 keeps the draft on the server for its admin. A row of the table C4 already has, in place of a new table. |
| While one admin holds a draft, only that admin can change, publish or discard it | S6: "read only until it is published or discarded". **To decide:** what happens when that admin is away or leaves; today another admin cannot take the draft over. |
| The ranges of the agreement: response target above 0 and at most 40 working hours; buffer 0 to 40; reminder cap 1 to 20; sparring tickets 1 to 10; sparring hint 1 to 10,000 lines; open reviews 0 to 50; open MRs per author 1 to 50 | UC-03 E1 fixes two: a target above zero and a buffer of at most a week. A week is taken as five days of eight working hours. The others are proposals. |
| Zero open reviews per person is inside the range and is what UC-03 E2 refuses at publishing | It is the example E2 gives. No other rule can leave nobody eligible today; review plans (T1.5) may add some. |
| The preview counts the reviews requested in the 30 Bern days before today that got a first response; it gives no share below 20 of them | UC-03 step 2 does not define a review. A review still waiting has no response time to compare. 20 is the limit the baseline uses for percentiles. |
| Reminders a day in the preview: one for each review answered after its target, one more when it was also past the buffer (the offer to the author), over the Monday-to-Friday days of the window that are not team holidays, and never more than the cap for each active member | UC-09 steps 2 and 3. It is an estimate: skipped reminders (UC-09 A2) and the digest are not counted. |
| The review of an MR is "requested" at the start of its first interval that waits for a reviewer (Needs reviewer or Waiting for review). The version published at or before that moment governs it | UC-03 step 4. An MR whose review was requested before the first version has no target. |
| The publish sheet says "Balto does not notify them about it yet" where S6 has "All 5 members are told what changed" | Nothing may notify outside the dispatcher (constitution, rule 4 of AGENTS.md), and the dispatcher is T1.10. A screen does not promise what does not happen. |
| The code that names a reviewer sits in `backend/src/assignment/`, beside `intake/`, and not in `core/assignment/` | C4 keeps `core/assignment/` pure, and `core/` may not import `intake/`, which rebuilds the timeline after the pick. The pure rule stays where C4 has it. |
| An MR that needs a reviewer carries `assignDueAt`, and the worker asks for the MRs that are due. No job queue yet | The grace period needs the worker, which the plan has in T1.10. A field on a document that exists costs no new table; a run with nothing due costs one read. T1.10 can move it into its queue. |
| The grace period is 5 minutes on the wall clock, from the start of the wait in "Needs reviewer" | UC-05 says "for 5 minutes". The pick may happen outside working hours; the notification waits for the reviewer's next working moment (T1.10). |
| Without a published agreement Balto names nobody, and says nothing about it on the card | UC-05's precondition. A team that only measures its baseline is not given reviewers. Publishing the first version names reviewers for the MRs that wait. |
| The pick uses the agreement in force now, not the one of the moment the review was requested | The limit on open reviews and the target for "time off soon" describe who is free today. The clock of the review still uses the version of its request (UC-03 step 4). |
| One assignment per MR and person. A reviewer set in GitLab is recorded as `chosen_by_author` at the time GitLab gives for the request, or else when Balto first saw it; history imports record none | The load counts reviews assigned (UC-05 notes), so a review the author assigned must count. An import would otherwise put 90 days of reviews on the day of the import. Whoever set the reviewer in GitLab, the route is `chosen_by_author`: GitLab's activity does not say who did. |
| "The last five working days" are the member's own, today included, and never more than 14 days back | A part-time member's five working days span more than a week. The limit keeps the query small. |
| Someone who is not working at this moment, on a day they work, is eligible; among people with the same load one who is working now comes first | UC-05 step 3 excludes "time off or a non-working day", and C4 places A4 after steps 1 and 2 of the order. `Candidate` gained `workingNow` for it. |
| With nobody eligible, Balto tries again when the first person is back, or after an hour when nobody is away, and at once when the calendar, the roster, a project's members or the agreement change | UC-05 E1 says who is back first; trying every minute would read the team's data 1,440 times a day for one stuck MR. |
| The reason line for the reviewer reads "You are next."; for a reviewer set in GitLab, "Ben was set as reviewer in GitLab." | R3 gives the first. The second is not in the specification. **Proposed.** |
| The end-to-end run takes its port from `BALTO_E2E_PORT` (5005 when unset) | A developer's `npm run dev` holds 5005; the run starts its own server and refuses to reuse another. |
| The people of a review plan are kept on the plan's document, and a general sparring partner on the member's | One read per plan, as for the timeline and the projects of a member. C4 has a table `REVIEW_PLAN_MEMBER`. |
| The member who makes a plan is its lead, and must be allocated to the project. A plan for one MR can be made only by the person accountable for that MR | UC-22 names the lead as the developer who registers the ticket; Balto does not read Jira, so it cannot know anyone else. |
| Making a plan for a ticket that has one returns the existing plan and changes nothing; through the public API the same call then changes it, when the caller is its lead or an admin | UC-22 E2 says Balto opens the plan for editing. C4 describes `PUT /api/v1/review-plans` as create or change. |
| Pool members have no answer; a Sparring plan with no accepted partner, and a pool with fewer than two people left, assign as Anyone and not through a stand-in | UC-22 step 4, A2 and E3. A stand-in is for partners who exist and are off. |
| A partner who declines, or steps down, stays on the plan as declined, and no longer sees it among theirs. The lead asks someone again by taking them off the plan and naming them once more | The lead must see who declined (R8). Saving a plan must not ask a declined person again by accident. |
| "On the limit of tickets" counts the active ticket plans in mode Sparring on which the person has accepted. A general sparring partnership and a plan for one MR do not count | UC-22 E1 speaks of tickets. |
| "Not off during the next five working days" is taken as: no time off that touches the coming seven days | One week covers five working days for most patterns, and the lead sees the dates and decides. |
| "No answer within the response target" is counted in the partner's working hours, with the target of the plan's project | The rule of every other clock (constitution, working hours). |
| An MR is stacked on a ticket when its target branch is the source branch of an open MR of that ticket, followed for at most five MRs. `MergeRequest` documents now keep both branch names | UC-22 step 5 does not say how a stack is recognised. Branch names are MR metadata and were already in the observation. |
| The general sparring partner, narrowed to "only tickets where I choose Sparring", is not used for assignment at all: the editor offers them first | UC-22 A11 and screen R7. Without a plan there is no place where the member "chooses Sparring". |
| A general sparring partner who is not allocated to the MR's project is ignored for that MR, which goes to the next developer as Anyone | UC-22 E3, screen S4: "shares no project". |
| The prompt "Name a sparring partner?" is a field of the MR card for the accountable human (`suggestSparring`): true while no plan applies and the MR is over the hint size or the ticket has three open MRs. A plan in mode Anyone ends it | UC-05 A9 says "once"; until notifications exist, the lead's decision is what ends the question. **Proposed.** |
| With every partner reviewing, the timeline names all partners in one `assign_reviewer` event (`others`), and `deriveState` is unchanged | "Ready when all have approved" (UC-22 A9) would change row 10 of the C4 table when GitLab asks for fewer approvals. **Open: the team decides.** |
| "I spar on" has its own address, `/plans/sparring`, beside `/plans` for "I lead" | Tabs are links in the design system, so Back, Reload and a shared link keep the view. Navigation section 2 names it. |
| On a phone the bottom bar is Home, Plans, Calendar, Members and More; Insights moved under "More" | Navigation 3.1 gives the bar to Home, Plans, Calendar and Inbox. The Inbox comes with T1.11, and Members keeps its place until then. |
| The editor says "Ana is asked once and accepts or declines under Review plans", and stepping down says "Sam sees it in the plan", where the specification says "gets one notification" and "will be told" | No notification is sent before the dispatcher exists (T1.10). The screens say what happens today; the wording follows the specification once requests are notified. |
| Where the specification writes "She decides" for a partner at the limit, the editor repeats the name: "Mia decides" | Balto does not know a member's pronouns. |
| "Attach an MR" lists every open MR of the project that is not in the plan, and the API refuses one that is not the lead's | Who is the accountable human of an MR is decided by the backend; the app does not work it out from names (constitution: no business rules in the web app). |
| Changing a plan keeps who stands in for whom by matching the name the API returns for the covered partner | `ReviewPlan.people` returns `standInForName` and not the member's ID. Two partners of one plan with the same full name would need the ID in the contract. |
| A member who takes an MR over is its reviewer in Balto although GitLab still shows the earlier one, until GitLab's reviewer field changes. The engine rule was "GitLab's reviewer wins"; it is now "whoever was named last" | UC-06 A5 could not work otherwise for a reviewer set in GitLab, which Balto cannot change. Hand-off (T1.8) and reassign (T1.9) need the same. **To confirm by a person:** it changes the timeline engine. Until the author sets the new reviewer in GitLab (T1.14 offers that), GitLab and Balto name different people. |
| "Take it" is refused for a member on time off or a non-working day, and for a member not allocated to the project | Constitution: no review is assigned to someone on time off or a non-working day, and members review only in their projects. UC-06 A5 said "any member". |
| With several reviewers, an MR can be taken only when every one of them has missed the target | One answer from any of them passes the MR on, so it is late only when all are. |
| A take-over is stored with the route `anyone` and the cause `taken` | The route says by which mode a reviewer was found, and a take-over follows no plan. The reason line reads "You took it." or "Ben took it." |
| A review requested before the team's first agreement was published has no response target, so it has no clock and is never "past target" | UC-03 step 4: the version in force when the review was requested governs it. |
| `/` opens the queue, and Home has two tabs: "Waiting on me" and "All merge requests" (`/mine`, the Phase 0 list of the team's MRs) | Navigation gives `/queue` and `/mine` ("My MRs", R2). R2 comes with T1.9; until then `/mine` keeps the list that exists. An empty queue links to it. |
| "Updated since you opened it" compares when the MR last changed in GitLab. What the reader did themselves, a fresh look they asked for, and changes made only in Balto are shown at once | UC-06 E2 names a new push; Balto holds no commits, so any change GitLab reports counts. |
| The team lists show "Past the response target" and no minutes, and the card shows the MR's clock to everyone | R1: the team sections show no number about a person. The time an MR has been held was already shown to the team on Home. |
| `scripts/test-e2e.sh --emulators` honours `BALTO_E2E_PORT` by writing a temporary copy of `firebase.json` with the Hosting emulator on that port | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** A running `npm run dev` holds 5005, and a deploy demands the emulator run. |
| "Within 1 hour" is an hour of the reviewer's working time, "By end of day" the end of their work today, "Tomorrow morning" an hour into their next working day. A choice that means nothing today is not offered | UC-07 A1 names the choices and not their moments. Clocks count working hours (constitution). |
| While a reviewer's commitment stands, the MR cannot be taken over, although its response clock shows the target as missed | UC-07 A1: the reviewer promised a time and the author sees it. Without this, "Take it" would undo the promise at the target. **To confirm by a person.** |
| A reviewer who returns an MR to "Needs reviewer" is not named for it again, like after "wrong person" | Otherwise the worker hands it straight back at its next run. UC-07 A3 names only "wrong person". |
| An MR is listed under "Needs attention" from its second hand-off, and a third is refused | UC-07 E2 says "after two hand-offs"; the acceptance criterion says the third is refused and the MR goes there. Both hold. |
| A hand-off to someone else than the proposed person is stored with the route `anyone` | They were picked by a person, not found by a plan. |
| The snooze is stored as an action event of the MR and kept on its document, returned to its member only | C4 has no table for it, and a new table needs a person's yes. The engine ignores it. |
| On the first row of the queue, "I reviewed it" moved under "More", with Commit to a time, Can't review and Snooze | R1 lists all four under "More". |
| (Until T1.10; since then the nudge is a reminder of the ladder.) A nudge is recorded and shown ("Nudged at 10:02") and sends nothing yet. The sheet says "Balto records your nudge once for this wait, and Ana sees it on the merge request" | No notification leaves except through the dispatcher (constitution), which comes with T1.10. The wording follows the specification once the reminder is sent. |
| Reassigning is allowed when the reviewer is past the target by the escalation buffer, or the buffer has passed since the author's nudge, or a commitment was missed; never while a commitment stands | UC-08 step 3 says "after the buffer" and UC-07 E3 "immediately, without the usual buffer". Before the dispatcher exists there is no automatic reminder to count the buffer from. **To confirm by a person.** |
| A reassignment by the author does not count as a hand-off: the limit of two (UC-07 E2) counts reviewers passing an MR on | E2 is about ping-pong between reviewers. |
| The next action of an MR that is back with its author is "Hand back to Ana" when a reviewer answered, "Fix the pipeline" when the pipeline failed, and nothing otherwise. "Resolve 3 threads" and "Rebase" are not offered | Balto stores no thread counts, and the MR document does not keep whether there is a merge conflict. |
| Home has three tabs: "Waiting on me" (`/queue`), "My MRs" (`/mine`) and "All merge requests" (`/all`) | Navigation knows the first two. The team's list is where a new team reads what is missing and where teams without the extension see every MR; it kept a place of its own. **To confirm by a person**, as `/all` is a new address. |
| Urgent marks are counted from the audit log of the month in Bern time, with a new Firestore index on `auditEntries` (team, time). Since 26 November 2026 the SQLite store indexes documents by team | The count must not read every MR of the team. |
| A take-over is processed in the request also where a trigger processes events, like a hand entry | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** The member waits for the answer, which is the MR with its new reviewer. The trigger rebuilds it once more, which changes nothing. |
| A hand entry (UC-26) is processed in the request also where a trigger processes observations | The member waits for the card, and the answer is the MR. The trigger rebuilds it once more, which changes nothing. |
| In the Functions emulator only: `POST /api/dev/worker` runs the worker once, and the mail outbox is also kept in a file in the system's temporary folder | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** The emulator starts no scheduled function and runs the API in several processes. Neither exists outside the emulator. |
| The reminder queue is the `reminders` collection (C4, REMINDER): a document per MR, step and person with a due time, and its ID as the idempotency key. There is no separate `jobs` collection | C4 describes the job queue as a collection with a due time and an idempotency key, and has the REMINDER table. One collection does both, and no table is added that C4 does not have. |
| Until a channel exists, a notification is stored in `notifications` and counts as sent | Web Push comes with T1.11 and chat with Phase 2. The inbox will read the same documents, and the cap, the hours and the freshness rule already apply to them. |
| Every notification about an MR needs an observation younger than 30 minutes, the urgent ones too, except for an MR entered by hand | Constitution article 10. A hand-entered MR is read by no browser, so it could never be fresh. |
| Of several reminders due at once for the same person and MR, only the latest is sent; the others are marked superseded | "One notification per MR and person" (UX, notifications 4.1). It is what happens after the worker did not run for a while. |
| Nothing is planned for a moment more than a day before Balto first saw the MR | A team that connects Balto would otherwise get reminders for every review that was late long ago. |
| A reminder skipped for recent activity (UC-09 A2) is not sent later | The use case says "skipped". The offer to the author after the buffer still follows. |
| A reminder over the daily cap waits for the person's next working day and is then sent | The ladder says it is counted against the cap, not dropped. |
| An undelivered reminder is tried three times, five minutes apart, then marked undelivered; the author may then reassign without waiting for the buffer | UC-09 E1 says "retried" and "with the reassign offer" without numbers. |
| A reviewer who took the review themselves gets no "Review:" notification | They know that they hold it. |
| UC-09 A4 is a hand-off in the away reviewer's name with the reason "away", to the person the reviewer rule proposes; it counts towards the limit of two hand-offs | It reuses the hand-off of UC-07 unchanged. A person who chooses "away" in "Can't review" causes the same notification to the author. |
| The wording of each notification is in `dispatch/messages.ts`, shorter than UX notifications 4.2 (no time left, no pipeline, no candidate name) | The buttons and the action screen come with T1.11, which is where the full text is needed. |
| Sign-in goes through Firebase Authentication with Google and an emailed sign-in link; Balto's own six-digit code is removed, not kept beside it | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** The owner's decision of 25 November 2026 ("don't use code based login"), after the mail relay for codes could not be set up. It settles open decision 13 except for the session length. |
| "Continue with Microsoft" and a six-digit code mailed by Balto are added beside Google and the link (UC-02 A7, A8), 26 November 2026 | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** The owner's decision, reversing the line above for the code: a company's mail filter blocked Firebase's sign-in email, and its addresses are Microsoft 365 accounts. Microsoft is trusted through a single-tenant Entra registration, because Firebase does not mark work addresses as verified. The code is `backend/src/auth/codes.ts` with the collection `signInCodes`, `POST /api/app/auth/code/start` and `/verify`, `EmailSender.sendSignInCode`, and the screen `/signin/code`. Chosen without being specified: six digits, ten minutes, five wrong tries, one code a minute and five an hour per address, no code offered without a mail relay, and the test "UC-02: no sign-in codes exist any more" was replaced by the A8 and E8 tests. Not yet tried on the live site: neither Microsoft's window nor a delivered code. |
| Balto keeps its own session; Firebase keeps none in the browser (in-memory persistence, signed out once the proof is taken) | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Sessions, "sign out everywhere", teams and the same-origin cookie stay as they were. One place decides who is signed in. |
| A proof is accepted for ten minutes after the person signed in with the provider, and only for an address the provider has verified | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** A Firebase ID token lives for an hour; ten minutes is enough for the hand-over and makes a kept token useless. The verified-address rule keeps out a password account that anyone could create for someone else's address. |
| UC-02 E1 changed: an address that belongs to no team is told so, after it is verified | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Before, the answer was the same for every address because a code was sent blind. Now only the owner of an address reaches that point, so nothing leaks, and a clear message is more useful than "check your inbox". |
| The allowed-domain refusal of UC-19 E1 comes after the address is verified, not before the link is sent | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** The check needs the verified address. The screen names the accepted domains before the developer starts. A developer who uses the link with a wrong address gets the email first and the refusal on opening it. |
| The web app gets Firebase's public settings from the backend (`/auth/options`), not from a build-time file | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** One build runs against Firebase, the emulator and the dev server, and no project name is written into the web app. The key is public by design. |
| The resend limits (60 seconds, five an hour) and the five wrong attempts are gone; the screen still waits 60 seconds before offering a new link | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Firebase sends the link and applies its own limits. There is no code to guess. |
| New dependency: `firebase` (the web SDK) in the web app, loaded as a separate chunk | **Superseded on 26 November 2026 by the self-hosted port (ROADMAP.md).** Needed to open Google's window and to complete the emailed link. It follows from the owner's decision. `firebase-admin` in the backend was already there. |
| An MR to which a review plan of its own or of its ticket applies is due for its reviewer at once; a general sparring partner alone keeps the five-minute grace period | UC-25 step 5 says "because the author has just chosen, Balto does not wait the usual five minutes" and gives no time limit for "just". A plan is the lead's choice for this work, so there is nothing left to wait for; a general partner is a standing default, and the author may still want to set someone in GitLab. **To confirm by a person.** |
| The panel offers the choice of who reviews to the person accountable for the MR only. Saving plans the ticket when it has a Jira key and no plan, and this MR only otherwise | UC-25 E6 and UC-22 A3: "Change" overrides the ticket's plan for this MR only, and only the author of an MR plans its review. A lead who is not the author changes the ticket's plan in the app. |
| "Set as reviewer in GitLab" adds the named reviewer to the reviewers GitLab shows, and is offered until GitLab shows every reviewer who holds the MR | Decided with the accountable human, 25 November 2026. Replacing the list would remove a reviewer the author set on purpose. |
| The panel reads GitLab's controls by their test ids and by their whole English label, and a click it does not recognise is not followed | A click only starts a read, so a wrong match costs one read and a missed one is caught by the five-minute read (UC-24 A3). On a GitLab in another language only the test ids match. |
| New dependency: `esbuild`, a root devDependency | Asked for and accepted on 25 November 2026. It bundles the one content script; the build fails if the bundle contains the token store or an `Authorization` header. |
| The port to Go and SQLite, 26 November 2026: the decisions it took are in [ROADMAP.md](../ROADMAP.md), section 8, and in the [go-port plan](superpowers/plans/2026-11-26-go-port.md) (O1–O12, P1–P5) | Kept there, so that one place records them while the port runs. |
