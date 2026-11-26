# Balto self-hosted: roadmap

> **For agentic workers:** this file is the resumable roadmap for porting Balto from Firebase (TypeScript Cloud Functions, Firestore, Firebase Authentication) to **one Go binary with SQLite**, keeping the React web app and the Chrome extension. The port was done on 26 November 2026; the boxes that are still open are listed in section 0. Tick a box only when its "done when" is true and `npm run verify` is green.

**Goal:** Balto runs as one self-contained executable on an internal Linux VM or a small container, behind Caddy or Nginx, with all data in one SQLite file, and people join a project by opening its shared link. No email, no identity provider, no cloud.

**Architecture:** Ports and adapters in Go. A pure domain core (working clock, timeline engine, reviewer rule, reminder ladder) is wrapped by application services (one per use-case area), which talk to SQLite through repository interfaces and to the outside world through two HTTP surfaces: the public API (`/api/v1`, API token, for the extension) and the app API (`/api/app`, member token, for the web app). The web app is built by Vite and embedded into the binary. The worker is a goroutine in the same process.

**Tech stack:** Go 1.25 (installed: `go1.25.4 darwin/arm64`), standard library only plus `modernc.org/sqlite` (pure Go, no cgo, so the binary stays static). React 19 + Vite + TypeScript web app (unchanged stack). Chrome extension in TypeScript (unchanged stack). Playwright for end-to-end tests. Node.js 22 is needed only to build the web app and the extension and to run their tests.

---

## 0. How to resume

1. Read this file top to bottom, then `AGENTS.md`.
2. Find the first unticked box in section 6. Everything above it is done; verify that with `npm run verify` before starting.
3. Inside a phase, work one slice at a time: **port the tests first (they must compile and fail), then implement, then green, then docs.**
4. When a box is done, tick it here in the same change. Record anything you decided that this file did not settle in section 8 ("Decisions made while porting").
5. The old TypeScript backend was deleted in phase R16. It is in git history (commit "Copy of Balto before the Go port").

**Status on 26 November 2026 (evening):** R0–R13 are done and R15 mostly: the Go backend passes every ported legacy test (section 7), the web app joins teams by link, the extension takes Balto's address, the documents describe the self-hosted version. The decisions taken for O1–O12 are in section 8. R14 and R16 are done too: the end-to-end suite passes against the binary (desktop 24/24, phone 21 + 3 desktop-only), and `legacy/` is deleted. Still open: the container started on a clean machine (R15: the Dockerfile is written but the image build could not finish here because the disk filled up), the manual extension checks against a real GitLab (R7, R13), and use-case IDs without a test (R16, `npm run uc:coverage`).

**What comes next (26 November 2026).** T1.11, the inbox and Web Push: notifications are stored and wait for a channel; the service worker will need the device's teams from IndexedDB, not localStorage. Then the daily digest and the list before the weekend, and the rest of Phase 1. Two checks a person must make by hand: the extension against a signed-in GitLab (panel clicks, "Set as reviewer in GitLab", T1.14) and the container on a clean server. Replay fixtures are not written yet. [docs/implementation-plan.md](docs/implementation-plan.md) keeps each task's acceptance criteria.

---

## 1. What changes and what stays

| Area | Firebase version (source) | Self-hosted version (target) |
|---|---|---|
| Backend | TypeScript, Express, 4 Cloud Functions (`api`, `onObservation`, `worker`, `billingGuard`) | One Go binary `balto`: HTTP server + worker goroutine + embedded web app |
| Database | Firestore (document store, generic `Store` port) | SQLite, one file, WAL mode, typed repositories, SQL migrations embedded in the binary |
| Sign-in | Firebase Authentication (Google, Microsoft, email link), six-digit email code, session cookie | **No sign-in.** A project's shared link is the key. A joining person chooses a display name and an avatar and receives a member token kept in `localStorage` |
| Teams and invites | Team created by a verified corporate email, allowed domains, invite links, join requests with approval | A **project** is created by anyone who opens Balto. Its join link is shared in chat. Everyone with the link can join. No domains, no approval |
| Email | Invitations, join results, sign-in codes through a mail relay | **None.** Balto sends no email |
| Hosting | Firebase Hosting + `/api/**` rewrite, zero-cost quotas | Binary behind Caddy or Nginx for HTTPS; static Linux binary or `scratch`/distroless container |
| Live updates | Short polling of "changes since" (D8) | Unchanged for the port. Server-Sent Events become possible later (open decision O11) |
| Web app | React, cookie session, Firebase SDK for sign-in | React, unchanged screens; access screens replaced by project list / create / join; bearer token per project; routes prefixed by project |
| Extension | Hard-coded `https://balto-review.web.app` | Balto server address set by the user, permission requested at run time (like the GitLab address) |
| MR data | Only through the public API (extension) or by hand (UC-26) | **Unchanged** (constitution article 4). A server-side GitLab connector is open decision O6 |
| Rules | Constitution and AGENTS.md rules 1–22 | All kept, except the ones tied to Firebase, email and sign-in (section 4) |

## 2. Global constraints

Every task implicitly includes these.

- **Go 1.25**, module `balto`, `go.mod` lists exactly one `require`: `modernc.org/sqlite`. Adding any other module needs a person's approval (AGENTS.md "Ask before adding a dependency").
- **Standard library first:** routing with `net/http.ServeMux` method patterns (`"GET /api/app/queue"`), logs with `log/slog`, JSON with `encoding/json`, time zones with `time` plus `import _ "time/tzdata"` so `Europe/Zurich` works in a `scratch` container, static files with `embed`, tests with `testing` and `net/http/httptest`. No testify, no router, no ORM, no migration tool.
- **CGO_ENABLED=0** builds must work for `linux/amd64`, `linux/arm64` and `darwin/arm64`.
- **Runs locally with one command** (`npm run dev`), data in `./data/balto.db`, at `http://127.0.0.1:5005`.
- **Memory budget:** idle RSS under 50 MB with one project of 10 members and 200 MRs (checked in R15).
- **The contract is `api/openapi.yaml`.** The Go server returns exactly the shapes it describes, so the web app's generated client keeps working. Every request body is decoded with unknown fields refused (closed schema, constitution article 12).
- **Every rule in section 4 holds.** Tests are named after use-case IDs, for example `UC-06 A2: ...` as a `t.Run` name.
- **Bern time only** (`Europe/Zurich`), working hours as the unit of every clock.
- **Pure core:** packages under `internal/domain/` import no `database/sql`, `net`, `os`, `log`, and never call `time.Now`. Enforced by `internal/archtest`.

## 3. Target architecture

### 3.1 Containers

```text
 Browser (web app, installable)  ──HTTPS──►  Caddy / Nginx  ──HTTP──►  balto (one Go binary)
 Chrome extension (on GitLab)    ──HTTPS──►        │                     ├─ /api/app/*   member token
                                                   │                     ├─ /api/v1/*    API token
                                                   │                     ├─ /*           embedded web app (SPA fallback)
                                                   │                     └─ worker goroutine (every minute)
                                                   └──────────────────────────────► data/balto.db (SQLite, WAL)
```

No call goes from `balto` to GitLab, Jira, a mail relay or an identity provider.

### 3.2 Go layout

```text
go.mod                       module balto; go 1.25; require modernc.org/sqlite
cmd/balto/main.go            `balto serve | migrate | backup <file> | version`; reads flags and env; wires everything; graceful shutdown
internal/
  domain/                    PURE. No I/O, no clock reads, no database
    model/                   IDs, MR state, holder, observation value types (from core/model.ts, core/timeline/types.ts)
    clock/                   working clock in Bern time (core/clock)
    timeline/                DeriveState, BuildTimeline (core/timeline)
    assignment/              ChooseReviewers, deterministic (core/assignment)
    escalation/              reminder ladder planning (core/escalation/ladder.ts)
    calendar/                working days, cover rules (core/calendar/days.ts and pure parts of calendar.ts)
    agreement/               agreement rules (core/roster/agreement_rules.ts)
    plans/                   review-plan rules (core/plans/plan_rules.ts)
    actions/                 take / respond / author rules (core/actions)
    insights/                percentiles, baseline (core/insights)
  app/                       APPLICATION SERVICES. One package per use-case area. Each declares the narrow
                             repository interfaces it consumes (Go idiom: interfaces at the consumer)
    workspace/               create project, join by link, rotate link, members, display name, avatar, leave/remove (replaces auth/ + core/teams/)
    access/                  member tokens and API tokens: issue, hash, check, expire, revoke; caller scoping
    intake/                  observations, by-hand MRs and steps (intake/)
    freshness/               last seen, fresh looks wanted
    roster/                  repositories (GitLab projects), allocation, GitLab usernames
    agreement/               drafts, versions, publish, preview
    calendar/                schedules, time off, holidays, availability
    plans/                   review plans, general sparring partner
    naming/                  names the reviewer, take over (assignment/name_reviewer.ts, take_over.ts)
    review/                  commit, hand off, snooze (assignment/review_actions.ts)
    author/                  nudge, reassign, urgent, hand back (assignment/author_actions.ts)
    escalation/              keeps stored reminders in step with the ladder (core/escalation/schedule.ts)
    dispatch/                THE ONLY sender of notifications: hours, freshness, activity, daily cap
    insights/                baseline and health reads
    views/                   read models for home, queue, mine, MR card, changes, attention
  store/sqlite/              Open (pragmas), embedded migrations, Tx, repositories implementing app/* interfaces
    migrations/              0001_init.sql, 0002_….sql (embedded with //go:embed)
  httpapi/
    httpx/                   decode (closed schema, size limit), Refusal errors, middleware: request ID, recover,
                             access log (tokens redacted), security headers and CSP, per-address throttle, timeouts
    appapi/                  /api/app handlers, member-token auth, project scoping
    publicapi/               /api/v1 handlers, API-token auth, rights, rate limit per token
    dto/                     request and response types matching api/openapi.yaml
  notify/                    channels behind one interface; first channel is the stored inbox; Web Push later (T1.11)
  worker/                    ticker, single-runner lease row, runs naming grace periods, escalation, dispatch
  web/                       //go:embed of app/dist, SPA fallback, immutable caching of hashed assets
  platform/                  Clock type (func() time.Time), ID generator, secrets (crypto/rand, HMAC-SHA-256 with pepper), config
  archtest/                  test-only: enforces the dependency rules with `go list -deps -json`
  testkit/                   test-only: the use-case harness (section 3.7)
test/usecases/               black-box use-case tests, one file per use case: uc02_join_test.go, uc06_queue_test.go, …
```

**Dependency rules** (checked by `internal/archtest`, replacing the ESLint `no-restricted-imports` rules):

- `domain/...` imports only the standard library (minus `database/sql`, `net/...`, `os`, `log`) and other `domain/` packages. No `time.Now` in `domain/` (a source scan in the same test).
- `domain/clock` and `domain/timeline` import nothing outside themselves and `domain/model`.
- `domain/assignment` receives calendars, load counts and plans as arguments.
- `app/...` imports `domain/...` and `platform/`, never `store/`, `httpapi/`, `notify/` or `web/`.
- Only `app/dispatch` imports `notify/` (through its interface; the concrete channel is wired in `cmd/balto`).
- `httpapi/...` imports `app/...` and `httpapi/dto`, never `store/`.
- Only `cmd/balto` and `internal/testkit` import `store/sqlite`, `notify`, `web` and wire them.
- No package imports a GitLab, Jira, mail or identity client (a deny-list check in the same test).

### 3.3 Persistence

- **One SQLite file for all projects** (open decision O8), opened with `_pragma=journal_mode(WAL)&_pragma=busy_timeout(5000)&_pragma=foreign_keys(ON)&_pragma=synchronous(NORMAL)`. One writer connection (`SetMaxOpenConns(1)` on the write pool) and a separate read pool. Every write goes through `store.InTx(ctx, func(tx) error)`.
- **Tables are `STRICT`.** IDs are `TEXT` (random 128-bit, base32, the same opaque strings the API returns today). Times are `INTEGER` milliseconds since the epoch, UTC; Bern time is applied only in `domain/clock` and in views. Structured fields that the Firestore model kept as maps (working pattern, review windows, history import) are `TEXT` JSON checked with `json_valid`.
- **Schema** comes from `docs/architecture/c4-code.md` section 5 (already relational: `TEAM`, `MEMBER`, `PROJECT`, `RAW_EVENT`, …) with these changes: `team` → `project` (the shareable unit) and `project` → `repository` if O1 is accepted; `member.email`, `email_verified_at`, `first_name`, `last_name` → `display_name`, `avatar_id`; `invite_link`, `join request` and sign-in code tables dropped; `project.join_secret_hash`, `project.join_link_rotated_at` added; `session` becomes `member_token`; new `avatar(id, project_id, mime, bytes BLOB, sha256)`.
- **Append-only by construction:** `observation` (raw events) and `event` tables get `BEFORE UPDATE` and `BEFORE DELETE` triggers that `RAISE(ABORT, ...)` (constitution article 9, rule 6). A store test proves it.
- **Every query is scoped by `project_id`**, and every repository method takes it as its first argument after `ctx` (rule 14).
- **Migrations:** numbered `.sql` files embedded in the binary, applied in one transaction each at start-up or by `balto migrate`, recorded in `schema_migrations`. Forward only.
- **Backups:** `balto backup <file>` runs `VACUUM INTO`, safe while the server runs. Documented with a cron or systemd timer example.
- **Tests use the real SQLite** (a temporary file per test, or `file:<name>?mode=memory&cache=shared`), so there is one store implementation and no in-memory double to keep in step.

### 3.4 Projects, joining and identity (replaces UC-02, UC-18, UC-19)

- **Create.** On the start page anyone chooses "Create a project", types the project's name, their own display name and picks an avatar. `POST /api/app/projects` returns the project, the creator's member (role admin), a member token and the **join link** `https://<host>/join/<projectId>#<joinSecret>`. The secret is in the URL fragment, so it never reaches server logs, proxies or `Referer` headers.
- **Share.** The admin pastes the link in the team's chat. Any member can copy it again from Settings, because each device keeps the link with the project entry (see below). An admin can rotate it: the old link stops working, members already in are not affected.
- **Join.** Opening the link shows the project's name (`POST /api/app/join/preview` with the secret in the body). The person chooses a display name (unique in the project) and an avatar (an uploaded picture, resized in the browser to 128×128, at most 64 KB, PNG, JPEG or WebP, checked by magic bytes on the server; or one of the built-in illustrations). `POST /api/app/join` returns the member and a member token.
- **Member token.** 256 random bits, prefixed `bm_`, stored only as an HMAC-SHA-256 hash with the server pepper. Sent as `Authorization: Bearer bm_…` on every app API call. It identifies the member and therefore the project; the server never trusts a project ID from the URL alone. The token never expires by itself; it is revoked when the member leaves, is removed by an admin, or the device is reset.
- **On the device.** The web app keeps `localStorage["balto.projects.v1"]`, a list of `{ projectId, projectName, memberId, displayName, avatar (data URL), memberToken, joinLink, joinedAt, lastOpenedAt }`. The root URL `/` lists these projects ("Your projects on this device"), most recently opened first, with "Create a project" below. Opening one goes to `/p/<projectId>/queue`. "Leave this project" revokes the token on the server and removes the entry.
- **Avatars** are served at `GET /avatars/<avatarId>` (unauthenticated, unguessable 128-bit ID, `Cache-Control: immutable`), because an `<img>` tag cannot send a bearer header.
- **The extension** still uses API tokens (UC-23): the member creates one in Settings and pastes it into the extension. An API token belongs to one member of one project.
- **Security consequences, accepted by the owner's request:** anyone who has the link can join; a token in `localStorage` can be read by any script on the page, so the server sends a strict Content-Security-Policy (`default-src 'self'`; no inline script) and the web app loads nothing from other origins. The join endpoints are throttled per network address (the UC-02 E9 limits, ported).

### 3.5 HTTP API design

- **Contract first.** `api/openapi.yaml` stays the single source. R2 changes it for the new access model. `npm run generate` regenerates the TypeScript clients and `api/generated/schemas.json`; Go's `httpapi/dto` types are written by hand and a contract test checks every response in the use-case tests against `schemas.json` (a small JSON-Schema subset validator in `internal/testkit`, standard library only).
- **Paths and shapes stay** as they are today for everything except access, so the web app's screens do not change. Security schemes: `member` (bearer `bm_…`) for `/api/app`, `token` (bearer `balto_…`) for `/api/v1`. The cookie scheme and the `X-Balto-Client` header are removed.
- **Errors** keep the existing `Refusal` schema with a stable machine `code`, mapped from typed Go errors in one place (`httpx.WriteError`). 400 for a refused body, 401 for a missing or unknown token, 403 for missing rights, 404 for anything outside the caller's project (never 403, so existence is not revealed), 409 for conflicts, 429 with `Retry-After`.
- **Server hardening:** `http.Server` with `ReadHeaderTimeout`, `ReadTimeout`, `WriteTimeout`, `IdleTimeout`; `http.MaxBytesReader` on every body (avatar endpoint larger); graceful shutdown on SIGINT/SIGTERM; `GET /api/health` for the proxy and the container.
- **Idempotency:** observation batches keep their de-duplication by fingerprint (`api/fixtures/fingerprint-vector.json` is reused as a Go test vector).

### 3.6 Worker

A goroutine started by `balto serve`, ticking every minute and also woken right after an observation is stored (replacing `onObservation`). Each run takes a lease row in SQLite (`worker_lease`, expiry two minutes) so that two processes on one file never both send. It runs the naming grace period (UC-05), the reminder ladder (UC-09) and the dispatcher. Tests call `worker.RunOnce(ctx, now)` directly, as the TypeScript harness calls `runWorker`.

### 3.7 Testing strategy

| Kind | Where | Ported from |
|---|---|---|
| Pure rule tables (table-driven, `t.Run` named by ID or row) | `internal/domain/*/…_test.go` | `src/core/**/*.test.ts` (≈170 tests) |
| Use-case tests, black box through HTTP | `test/usecases/ucNN_*_test.go` | `test/use-cases/*.test.ts` (≈320 tests) |
| Store tests (migrations, triggers, scoping) | `internal/store/sqlite/*_test.go` | new |
| Contract tests | every use-case response, via `testkit` | `src/http/contract.test.ts` |
| Architecture tests | `internal/archtest` | ESLint import rules, `purity.test.ts`, `limits.test.ts` |
| Web app and extension unit tests | unchanged (Vitest) | — |
| End to end | `e2e/` (Playwright) against the Go binary | `e2e/*.spec.ts` |

**The harness** (`internal/testkit`) mirrors the legacy `test/support/harness.ts` (in git history): a fresh SQLite database per test, a settable clock starting Monday 23 November 2026 09:00 UTC, the real HTTP handler through `httptest`, the worker as a function, and helpers named like the TypeScript ones so tests port line by line:
`h := testkit.New(t)`, `h.SetNow`, `h.Advance(minutes)`, `h.RunWorker()`, `h.CreateProject(opts) Project` (returns the admin client, member token, API token, join secret), `h.Join(project, "Ana")`, `h.ProjectWithRepository()`, `h.Send(apiToken, observations...)`, `testkit.Observation(overrides)`, `testkit.User(username, name)`. A client is `c.Get(path)`, `c.Post(path, body)`, `c.Patch`, `c.Put`, each returning a response with `.Status(t, 200)` and `.JSON(t, &v)`.

**Port rule:** a TypeScript test is ported with the same ID and the same assertions. If the behaviour changes because of the new access model, the test is rewritten from the changed use-case text in `docs/use-cases.md` and the old one is listed in section 7 as dropped with its reason. Never loosen an assertion to make a port pass.

`npm run uc:coverage` (`scripts/uc-coverage.mjs`) is extended to scan `*_test.go` for use-case IDs.

### 3.8 Commands after the port

| To | Command |
|---|---|
| Install everything | `npm run setup` (npm for the root and app; `go mod download`; Playwright's Chromium) |
| Whole verification loop | `npm run verify`: `gofmt -l`, `go vet ./...`, `go test ./...`, typecheck, lint, app and extension tests, build, end to end |
| Go tests only | `go test ./...`; one use case: `go test ./test/usecases -run 'UC-06'` |
| Run locally | `npm run dev` → builds the app, `go run ./cmd/balto serve --dev`, opens `http://127.0.0.1:5005` |
| Build the binary | `npm run build` → `app/dist` embedded → `bin/balto` (`CGO_ENABLED=0 go build -trimpath -ldflags "-s -w -X main.version=…"`) |
| Container | `docker build -t balto .` (multi-stage: node build, go build, `FROM scratch`) |

Configuration, flags with environment fallbacks: `--addr` / `BALTO_ADDR` (default `127.0.0.1:5005`), `--data` / `BALTO_DATA` (default `./data`), `--base-url` / `BALTO_BASE_URL` (used in join links; default from the request in `--dev`), `--pepper-file` / `BALTO_PEPPER_FILE` (created with 32 random bytes on first start if missing, mode 0600, outside the database file), `--dev`.

---

## 4. Rules: what stays, what changes

All of AGENTS.md rules 1–14 and 17–21 stay as written, with "team" read as "project" if O1 is accepted. These change in R1:

| Rule | Today | After the port |
|---|---|---|
| 7 | Backend never calls GitLab or Jira; chat, push, email and identity only through adapters | Unchanged for GitLab and Jira (pending O6). "Email and identity provider" removed: there are none |
| 15 | Firebase Authentication, sign-in code, verified addresses, hashes for invite, session and code | Joining by the project link only; no password, no email. Hashes only for join secrets, member tokens and API tokens. Never accept a project ID without a member token that belongs to it |
| 16 | No review notifications by email; email for invitations only | Balto sends no email at all |
| 22 | Nothing that costs money; Firebase free quotas; instance limits | One binary, one SQLite file, no outside service; one approved module (`modernc.org/sqlite`); idle RSS under 50 MB |
| 14 | One team's data never reaches another team's member | Same, per project, and enforced by the member token, not by anything in the URL |

Constitution articles to amend in R1: article 24 ("Balto costs nothing to run" → "Balto runs as one small program on the company's own server"), the email parts of article 15 (least privilege) and of article 3, and article 4 only if O6 is decided for a connector.

## 5. Open decisions

Defaults are what the roadmap assumes. **R1 starts only after O1–O5 are answered.**

| # | Decision | Default assumed |
|---|---|---|
| O1 | **Words.** The shareable unit is called "project". Today a team has several GitLab projects. | The old **team** becomes the **project** (what you create, share and join). GitLab projects become **repositories** in Balto's vocabulary (GitLab's own word stays only in the extension's readers) |
| O2 | **What the joining person names.** The request says "choose a name for the project and avatar image". | The **creator** names the project. **Each person** who joins chooses their own display name and avatar. Both are kept in the device's project list |
| O3 | **Join link storage.** | The server keeps only a hash of the secret; every device keeps the full link, so any member can share it again; an admin can rotate it |
| O4 | **Second device or cleared browser.** The token lives only in one browser. | A member can open "Use on another device", which shows a one-time device link (hash stored, 15 minutes). Until that is built (R12), joining again creates a new member, which an admin can remove |
| O5 | **Approval.** | None. Whoever has the link joins at once (as the request describes). Admins can remove a member and rotate the link |
| O6 | **GitLab webhook or server-side sync** (in the pasted notes). Constitution article 4 and rule 7 forbid it today. On an internal VM the server could reach GitLab. | **Not in the port.** Parity first; afterwards a connector can be added as one more caller of the public API, after a constitution amendment |
| O7 | **OIDC login** (in the pasted notes) | Not built; the project link replaces sign-in. Can be added later as an optional way in |
| O8 | **One database for all projects, or one file per project** | One file, every row scoped by `project_id` |
| O9 | **SQLite driver.** The only module dependency | `modernc.org/sqlite` (pure Go). Alternative: `github.com/ncruces/go-sqlite3` (also cgo-free, Wasm-based) |
| O10 | **Extension and several projects.** | One extension install is connected to one Balto server and one project's API token at a time |
| O11 | **Live updates.** | Keep short polling of `/api/app/changes` for the port; SSE after parity |
| O12 | **Who may create projects on a server.** | Anyone who can reach the server (it is internal). A `--allow-create=false` flag closes it after the first project |

## 6. Roadmap

Each phase lists its slices. Each slice: **tests ported (compile, fail) → implementation → green → docs**. Tick in order.

### R0. Repository and toolchain

- [x] Copy the project into `../self-hosted-code-review` (docs, api, app, extension, e2e, reports, research notes, scripts, root config; legacy backend under `legacy/backend-ts/`)
- [x] `git init`, first commit of the copy as it is (owner's go-ahead needed to commit)
- [x] `go mod init balto`, `go.mod` at Go 1.25; `cmd/balto/main.go` that prints its version; `.gitignore` adds `bin/`, `data/`, `*.db*`
- [x] Root `package.json`: remove Firebase scripts (`emulators`, `deploy`, `deploy:fast`) and `backend` from `setup`, `typecheck`, `test:unit`, `build`; add `go:build` (Go is tested and vetted with `go test ./...` and `go vet ./...` directly)
- [x] `scripts/verify.sh`: replace backend and emulator steps with `gofmt -l .` (must be empty), `go vet ./...`, `go test ./...`; drop the Java 21 and emulator branches; delete `scripts/java21.sh`, `scripts/test-uc.sh` becomes `go test ./test/usecases/...`
- [x] `eslint.config.js`: remove the backend block
- **Done when:** `npm run verify` is green with the Go steps running on an empty module, and app and extension tests pass unchanged.

### R1. Documents and specifications (needs O1–O5)

- [x] `docs/use-cases.md`: section 1 actors (no identity provider, no mail relay), section 2 vocabulary (project, repository, join link, display name, avatar, member token, device list), rewrite UC-02 ("Join a project through its link"), UC-18 ("Create a project"), UC-19 ("Share and rotate the join link"), UC-20 (members without email or approval), UC-23 A6 and UC-24 (extension's Balto address); add UC-27 "Return to my projects on this device"; remove every Firebase, email and domain flow; keep all other IDs unchanged
- [x] `docs/constitution.md`: amend articles 3, 15 and 24 (section 4); add the amendment entry with the date
- [x] `docs/architecture/README.md`: new decisions (Go, SQLite, one binary, link access, bearer member token, embedded app, in-process worker, polling kept) superseding D2, D4, D9 and the Firebase ones
- [x] `docs/architecture/c1-system-context.md`: remove identity provider and mail relay; add the reverse proxy
- [x] `docs/architecture/c2-containers.md`: one binary + SQLite + proxy; runtime flows (observation, fresh look, reminder, **join through the link**); deployment section rewritten; failure behaviour (single process, lease)
- [x] `docs/architecture/c3-components.md`: Go packages of section 3.2; workspace and access replace sign-in, teams and invitations; email adapter removed
- [x] `docs/architecture/c4-code.md`: Go types for the domain model, the SQLite DDL (section 3.3), folder layout and dependency rules of section 3.2, tests of section 3.7
- [x] `docs/deployment/deployment.md` → self-hosting guide: binary, systemd unit, Docker, Caddyfile and Nginx examples, configuration, backups, upgrades
- [x] `docs/ux/screens-access.md`, `navigation.md`, `screens-team.md`: project list at `/`, create, join with name and avatar, project switcher, share link, rotate, leave, remove member
- [x] `docs/plan.md` section 7 and `docs/implementation-plan.md`: Firebase assumptions and decisions replaced; implementation plan keeps its tasks as the acceptance criteria of behaviour and points here for the port
- [x] `AGENTS.md` rewritten for Go, SQLite, the commands of section 3.8 and the rules of section 4
- **Done when:** `grep -ri "firebase\|firestore\|email" docs AGENTS.md` returns only history and amendment entries.

### R2. API contract

- [x] `api/openapi.yaml`: remove `/api/app/auth/*`, `/api/app/teams`, `/api/app/invites/*`, `/api/app/members/{id}/decision`, email and domain fields; add `POST /api/app/projects` (public), `POST /api/app/join/preview`, `POST /api/app/join`, `POST /api/app/project/join-link` (rotate, admin), `DELETE /api/app/session` (leave), `PUT /api/app/me/avatar`, `GET /avatars/{id}`; replace the cookie scheme by `member` bearer; rename team → project and project → repository paths if O1 is accepted (`/api/app/repositories`, `/api/v1/repositories`)
- [x] `scripts/generate-api.mjs`: write `api/generated/schemas.json` for the Go contract test (no backend target any more); regenerate app and extension types
- [x] App and extension typecheck errors from the regenerated types listed, not yet fixed (fixed in R12, R13)
- **Done when:** `npm run generate:check` is clean and the list of client breakages is recorded in the R12 and R13 plans.

### R3. Pure domain (tests first)

One slice per package. Port `*.test.ts` to table-driven Go tests with the same names, see them fail, then port the code.

- [x] Plan written
- [x] `domain/model` (types only, no tests of its own)
- [x] `domain/clock`: 29 tests from `core/clock/clock.test.ts` (both daylight-saving changes, part-time days, time off, holidays, review windows)
- [x] `domain/calendar`: 9 tests from `core/calendar/days.test.ts`
- [x] `domain/timeline`: 12 tests from `derive_state.test.ts`, 57 from `build_timeline.test.ts`
- [x] `domain/assignment`: 30 tests from `choose_reviewers.test.ts`
- [x] `domain/escalation`: 15 tests from `ladder.test.ts`
- [x] `domain/agreement`, `domain/plans`, `domain/actions`, `domain/insights`: the pure rules (no TS unit tests exist; their behaviour is covered by the use-case tests, so port the code with table tests written from `docs/use-cases.md`)
- [x] `internal/archtest`: purity and dependency rules of section 3.2 (replaces the three `purity.test.ts` files)
- **Done when:** `go test ./internal/domain/... ./internal/archtest` is green and every ported test name matches its TypeScript original.

### R4. SQLite store

- [x] Plan written
- [x] `store/sqlite.Open` with pragmas, read and write pools, `InTx`; migration runner over embedded files; `balto migrate`
- [x] `0001_init.sql` from the C4 tables as changed in section 3.3; append-only triggers on observations and events
- [x] Store tests: migrations apply twice without change; update or delete of an observation aborts; a query for another project returns nothing; concurrent writers serialise without `SQLITE_BUSY`
- [x] `balto backup <file>` with `VACUUM INTO`, tested by restoring and reading
- **Done when:** store tests are green and `go run ./cmd/balto migrate --data ./data` creates the file.

### R5. HTTP skeleton, harness and local run

- [x] Plan written
- [x] `httpx`: closed-schema decode, size limits, `Refusal` errors, middleware (request ID, recover, access log with token redaction, CSP and security headers, throttle), `GET /api/health`
- [x] `web`: embedded `app/dist`, SPA fallback to `index.html` for non-API paths, immutable caching for hashed assets, `no-store` for `index.html`
- [x] `worker`: ticker, lease, `RunOnce`
- [x] `cmd/balto serve` wiring, configuration, pepper file, graceful shutdown
- [x] `internal/testkit`: harness of section 3.7, JSON-Schema subset validator over `api/generated/schemas.json`
- [x] `npm run dev` runs the Go server with the current web app (screens fail on the old auth until R12; the health page and static files work)
- **Done when:** a harness smoke test (health, unknown route 404, oversized body 413, unknown JSON field 400) is green and `npm run dev` serves the app at `http://127.0.0.1:5005`.

### R6. Projects and access (new behaviour, tests written from the R1 use cases)

- [x] Plan written
- [x] UC-18: create a project (name, creator's display name and avatar; returns member token and join link)
- [x] UC-02 (new): preview and join by link; unique display name; avatar validation (size, type by magic bytes); wrong or rotated secret refused without saying whether the project exists; throttle per address (E9 limits)
- [x] UC-19 (new): rotate the join link (admin only), old link refused, members unaffected
- [x] UC-20: list members (display name, avatar URL, role, GitLab username), change own name and avatar, admin removes a member (tokens revoked), leave
- [x] Scoping: every `/api/app` endpoint refuses a token of another project with 404 (a table test over all routes, replacing the "access tests" of C4 section 7)
- [x] `GET /api/app/session` returns member and project for the token
- **Done when:** these use-case tests are green; legacy `uc-02.test.ts` and `uc-18-19.test.ts` are listed in section 7 with each test either ported, rewritten or dropped with a reason.

### R7. API tokens, public API, intake and freshness

- [x] Plan written
- [x] UC-23: API tokens (15 tests from `uc-23.test.ts`)
- [x] UC-01: base addresses and history import (11 tests from `uc-01.test.ts`)
- [x] UC-04 and UC-24: observations, de-duplication, fingerprint vector, freshness, fresh looks, reader reports (30 tests from `uc-04-24.test.ts`)
- [x] UC-26: MRs by hand (14 tests from `uc-26.test.ts`)
- **Done when:** these tests are green against SQLite, and the extension's sync works against `npm run dev` with a hand-made token (manual check, recorded).

### R8. Roster, agreement and calendar

- [x] Plan written
- [x] UC-20 and UC-21: members' GitLab usernames, repositories and allocation (20 tests from `uc-20-21.test.ts`, minus email and approval flows)
- [x] UC-03: working agreement, versions, preview (16 tests)
- [x] UC-12: working days, time off, holidays, availability (21 tests)
- **Done when:** green.

### R9. Naming reviewers and review plans

- [x] Plan written
- [x] UC-05: name the reviewer after the grace period, by the plan (17 tests)
- [x] UC-22: review plans, general sparring partner (23 tests)
- [x] UC-25: the extension's panel and actions through `/api/v1/panel` and `/api/v1/merge-requests/{id}/actions` (16 tests)
- **Done when:** green.

### R10. Queue, reviewer and author actions, home

- [x] Plan written
- [x] UC-06: the review queue, take it, fresh look (11 tests)
- [x] UC-07: commit, hand off, snooze (10 tests)
- [x] UC-08 and UC-10: nudge, reassign, urgent, hand back (11 tests)
- [x] Home, mine, MR card, changes since, attention (covered inside the tests above; add any read endpoint without a test)
- **Done when:** green.

### R11. Worker: escalation, dispatch and insights

- [x] Plan written
- [x] UC-09: reminder ladder, freshness hold, working hours, daily cap, stored notifications (15 tests)
- [x] UC-13: baseline insights, privacy of personal numbers (14 tests)
- [x] The worker runs inside `balto serve`; the lease prevents a second process from sending
- **Done when:** every use-case test listed in section 7 as "port" is green and `npm run uc:coverage` lists no backend ID without a Go test.

### R12. Web app

- [x] Plan written
- [x] `platform/projects_store.ts`: the device's project list in `localStorage` (read and write wrapped in try/catch, works when storage is unavailable)
- [x] `platform/api.ts`: bearer member token of the active project; no cookie, no `X-Balto-Client`; 401 removes the entry and returns to `/`
- [x] Routes under `/p/:projectId/…`; `/` lists the device's projects; `/join/:projectId` reads the secret from the fragment
- [x] `platform/access/`: replace `SignIn`, `SignInCode`, `SignInLink`, `IdentityChoice`, `identity.ts`, `CreateTeam`, `Join` with `ProjectList`, `CreateProject`, `JoinProject` (display name, avatar picker with in-browser resize) and their tests; remove the Firebase SDK from `app/package.json`
- [x] Settings: copy join link, rotate (admin), leave project; members screen without email and approvals; project switcher in the shell
- [x] Fix every typecheck error from R2's regenerated types
- **Done when:** `npm --prefix app test` and typecheck are green, and creating, joining from a second browser profile, refreshing, and returning through `/` work against `npm run dev` (recorded with screenshots).

### R13. Extension

- [x] Plan written
- [x] Replace `BALTO_URL` in `extension/src/config.ts` by a Balto server address set in the popup, normalised like the GitLab address, host permission requested at run time (`optional_host_permissions`); remove the fixed host from `manifest.json`
- [x] Popup connects with server address + API token; the token store keys by server
- [x] Fix typecheck errors from R2; update `manifest.test.ts` and the panel tests
- [x] The app's download of the extension (UC-23 A6) is served by the Go binary from the embedded `app/dist/downloads/`
- **Done when:** extension tests are green and a manual run against `npm run dev` reads an MR on a GitLab page and the panel appears.

### R14. End-to-end tests

- [x] Plan written
- [x] `e2e/playwright.config.ts` starts `bin/balto serve --dev` with a temporary data directory on `BALTO_E2E_PORT`
- [x] `e2e/support.ts`: create a project and join through the link instead of signing in; each test uses its own project
- [x] Port `smoke`, `phase0`, `agreement`, `assignment`, `author`, `by-hand`, `calendar`, `plans`, `queue`, `reviewer`, `extension` specs
- [x] `scripts/test-e2e.sh` without emulator branches
- **Done when:** `npm run test:e2e` is green.

### R15. Packaging and self-hosting

- [x] Plan written
- [x] `npm run build` produces `bin/balto` with the app embedded; `make`-free cross-compile script for linux/amd64 and linux/arm64
- [ ] `Dockerfile`: multi-stage, final image `FROM scratch` (CA certificates not needed: no outgoing calls), non-root user, volume `/data`, `HEALTHCHECK` on `/api/health`
- [x] `deploy/Caddyfile`, `deploy/nginx.conf`, `deploy/balto.service` (systemd with `DynamicUser`, `StateDirectory`), backup timer example
- [x] Measure: binary size, idle RSS, RSS under a replay of 10,000 observations; record in the self-hosting guide; idle RSS under 50 MB
- **Done when:** the container starts on a clean machine, the app works through Caddy with HTTPS, and the numbers are recorded.

### R16. Cleanup

- [x] Delete `legacy/backend-ts/` and any remaining Firebase mentions in code
- [ ] `npm run uc:coverage` shows every use-case ID with a test, or listed as not yet built (Phase 1 remainder, Phases 2 and 3)
- [x] Current state recorded (since moved from `AGENTS.md` to section 0 of this file): parity with the Firebase version as of 26 November 2026, and what comes next (T1.11 inbox and Web Push, the rest of Phase 1)
- **Done when:** `npm run verify` is green with nothing from Firebase left.

## 7. Legacy test map

Fill the "Result" column as each file is ported. "Rewrite" means the use case changes with the new access model; the rewritten test follows the R1 text.

| Legacy file | Tests | Go file | Plan | Result |
|---|---:|---|---|---|
| `src/core/clock/clock.test.ts` | 29 | `internal/domain/clock/clock_test.go` | port || 29 / 29 pass |
| `src/core/calendar/days.test.ts` | 9 | `internal/domain/calendar/days_test.go` | port || 9 / 9 pass |
| `src/core/timeline/derive_state.test.ts` | 12 | `internal/domain/timeline/derive_state_test.go` | port || 12 / 12 pass |
| `src/core/timeline/build_timeline.test.ts` | 57 | `internal/domain/timeline/build_timeline_test.go` | port || 57 / 57 pass |
| `src/core/assignment/choose_reviewers.test.ts` | 30 | `internal/domain/assignment/choose_reviewers_test.go` | port || 30 / 30 pass |
| `src/core/escalation/ladder.test.ts` | 15 | `internal/domain/escalation/ladder_test.go` | port || 15 / 15 pass |
| `src/core/*/purity.test.ts` | 6 | `internal/archtest/archtest_test.go` | port as rules || archtest rules |
| `src/http/contract.test.ts` | 3 | `internal/testkit` contract check | port || 3 / 3 in `internal/contract`; every use-case answer is checked against the contract by the harness |
| `src/limits.test.ts` | 2 | `internal/archtest` (server timeouts and body limits) | rewrite || `TestServerTimeouts` |
| `src/billing_guard.test.ts` | 4 | — | drop: no billing || dropped |
| `src/gateways/identity/firebase.test.ts` | 3 | — | drop: no identity provider || dropped |
| `test/use-cases/uc-01.test.ts` | 11 | `test/usecases/uc01_addresses_test.go` | port || 11 / 11 pass (the `fetch` spy of E9 dropped: no HTTP client exists) |
| `test/use-cases/uc-02.test.ts` | 39 | `test/usecases/uc02_join_test.go` | rewrite (keep E9 throttle) || 2 ported, 5 rewritten, 32 dropped (email, identity provider, cookie, client header); 13 new link tests |
| `test/use-cases/uc-03.test.ts` | 16 | `test/usecases/uc03_agreement_test.go` | port || 16 / 16 pass |
| `test/use-cases/uc-04-24.test.ts` | 30 | `test/usecases/uc04_24_observations_test.go` | port || 30 / 30 pass |
| `test/use-cases/uc-05.test.ts` | 17 | `test/usecases/uc05_naming_test.go` | port || 17 / 17 pass |
| `test/use-cases/uc-06.test.ts` | 11 | `test/usecases/uc06_queue_test.go` | port || 11 / 11 pass |
| `test/use-cases/uc-07.test.ts` | 10 | `test/usecases/uc07_respond_test.go` | port || 10 / 10 pass |
| `test/use-cases/uc-08-10.test.ts` | 11 | `test/usecases/uc08_10_author_test.go` | port || 11 / 11 pass |
| `test/use-cases/uc-09.test.ts` | 15 | `test/usecases/uc09_escalation_test.go` | port || 15 / 15 pass |
| `test/use-cases/uc-12.test.ts` | 21 | `test/usecases/uc12_calendar_test.go` | port || 21 / 21 pass |
| `test/use-cases/uc-13.test.ts` | 14 | `test/usecases/uc13_insights_test.go` | port || 14 / 14 pass |
| `test/use-cases/uc-18-19.test.ts` | 26 | `test/usecases/uc18_19_team_link_test.go` | rewrite || 2 ported, 6 rewritten, 18 dropped (domains, email, approvals, invite expiry); file `uc18_19_team_link_test.go` with 25 tests incl. UC-20 remove/leave and UC-27 |
| `test/use-cases/uc-20-21.test.ts` | 20 | `test/usecases/uc20_21_members_projects_test.go` | port, minus email and approval || 17 pass, 3 dropped (approvals, invite-link projects) |
| `test/use-cases/uc-22.test.ts` | 23 | `test/usecases/uc22_plans_test.go` | port || 23 / 23 pass |
| `test/use-cases/uc-23.test.ts` | 15 | `test/usecases/uc23_tokens_test.go` | port || 15 / 15 pass |
| `test/use-cases/uc-25.test.ts` | 16 | `test/usecases/uc25_panel_test.go` | port || 16 / 16 pass |
| `test/use-cases/uc-26.test.ts` | 14 | `test/usecases/uc26_by_hand_test.go` | port || 14 / 14 pass |

## 8. Decisions made while porting

Record here anything a phase decided that this file did not settle, with the date and the phase.

| Date | Phase | Decision | Why |
|---|---|---|---|
| 2026-11-26 | R0 | The legacy TypeScript backend was copied to `legacy/backend-ts/` instead of read from `../code-review-app`, so the new repository was self-contained. Deleted in R16; it is in git history | The source folder may move |
| 2026-11-26 | all | O1–O12 answered without asking (the owner asked not to be asked). **O1 keeps "team" and "project"**, because the owner asked that the frontend stay the same apart from access. O2: the creator names the team; each person who joins gives a first and last name (unique in the team, case-insensitive) and may add a picture. O6: no GitLab connector. O7: no OIDC. O3–O5 and O8–O12 as the defaults in section 5 | Fewer changes to screens, extension and contract |
| 2026-11-26 | R4 | **Storage is a JSON document store over SQLite** (`docs` table, `json_extract` filters), behind the legacy `Store` port, not typed tables | The legacy code queries a generic store in ~60 places; keeping the port made the port mechanical and kept behaviour identical. Typed tables can replace it behind the same port |
| 2026-11-26 | R3, R6–R11 | **One application package `internal/app`** (one file per legacy module) and one pure package `internal/domain/core` beside `clock` and `timeline` | The legacy modules call each other densely; separate Go packages would have needed cycle surgery |
| 2026-11-26 | R5 | Request bodies are validated at run time against `internal/contract/schemas.json` (generated), with Ajv's refusal codes and messages; the harness checks every answer against `internal/contract/routes.json` | One source of truth, same refusals as before |
| 2026-11-26 | R12 | The active team is per browser tab (`sessionStorage`, falling back to the last opened); routes are not prefixed by the team | Screens and routes stay as they were |
| 2026-11-26 | R6 | "Use on another device" (O4) built: one-time device link, 15 minutes | A cleared browser would otherwise lose the member |
| 2026-11-26 | R15 | Measured on an M-series Mac: binary 15 MB; idle RSS 20 MB empty; after replaying 10,000 observations of 200 MRs for a team of 10: 32 MB, 30 MB idle; database 16 MB; intake about 50 observations a second (each rebuilds its MR's timeline, as before) | Budget is 50 MB |
