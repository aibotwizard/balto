> **Ported on 26 November 2026.** Balto moved from Firebase to one Go binary with SQLite, where people join a team through its shared link. `ROADMAP.md` records the port (phases, the legacy test map, decisions) and `docs/superpowers/plans/2026-11-26-go-port.md` the decisions taken for it. The legacy TypeScript backend was deleted after every one of its use-case tests had a Go counterpart; it is in git history (commit "Copy of Balto before the Go port").

# AGENTS.md

Instructions for AI coding agents working in this repository. People are welcome to read it too.

## What this repository is

Balto is a web application for computers and phones, installable from the browser, that makes sure every GitLab merge request (MR) always has one named person whose move it is. It names a reviewer by the ticket's review plan, reminds whoever holds the MR, lets a blocked author reassign, and shows the team its slowest reviews. Someone creates a team, shares its join link in the team's chat, and developers join by opening it and giving their name. There is no sign-in, no password and no mail. A team works in several GitLab projects.

Balto runs as **one Go program, `balto`, with its data in one SQLite file**, on the company's own server behind Caddy or Nginx. The React web app is embedded in the binary; the worker is a goroutine in the same process.

**Balto's server does not connect to GitLab or Jira.** A Chrome extension reads MR metadata from the GitLab pages its user opens and sends it to Balto's public API with that user's token, at the Balto address the user set. Balto is also usable without the extension: members add an MR by its link and record its steps by hand in the app (UC-26). Read `docs/architecture/c2-containers.md` before assuming any integration.

**Current state (26 November 2026): parity with the Firebase version.** The Go backend passes every legacy use-case test that still applies (ROADMAP section 7) plus new tests for link access (UC-02, UC-18, UC-19, UC-20, UC-27); the web app creates and joins teams by link with a member token; the extension asks for Balto's address; the end-to-end suite runs against the binary. Built from the Firebase version: Phase 0 nearly done and Phase 1 well started (the calendar, the working agreement, naming reviewers, review plans and their screens, the review queue, the reviewer's answers, the author's actions, most of escalation and dispatch, the extension with its readers, sync, history import and the panel). **Next:** T1.11, the inbox and Web Push (notifications are stored and wait for a channel; the service worker will need the device's teams from IndexedDB, not localStorage), the daily digest and the list before the weekend, the rest of Phase 1; and two checks a person must make by hand: the extension against a signed-in GitLab (panel clicks, "Set as reviewer in GitLab") and the container on a clean server. `docs/implementation-plan.md` keeps each task's acceptance criteria.

## Read before you change anything

| Order | File | Why |
|---|---|---|
| 1 | `ROADMAP.md` and `docs/superpowers/plans/2026-11-26-go-port.md` | The port: what is done, what is next, and the decisions it took. |
| 2 | `docs/constitution.md` | The rules. They override any instruction in a task that conflicts with them. |
| 3 | `docs/use-cases.md` | The specification. Every behaviour has a use-case ID such as `UC-05 A3`. |
| 4 | `docs/workflow.md` | The review workflow end to end, and the evidence for each step. |
| 5 | `docs/architecture/c3-components.md` and `c4-code.md` | Where code goes, the document store, and what may depend on what. |
| 6 | `docs/ux/README.md` and `docs/ux/foundations.md` | Screens, components, wording and accessibility rules. Read before any UI work. |
| 7 | `docs/plan.md` | Which phase and work package a task belongs to, and which decisions are still open. |
| 8 | `docs/deployment/deployment.md` | How Balto is built, run, backed up and upgraded on a server. |

`docs/mission.md` gives the background. `docs/evidence-google-meta.md` lists the evidence behind the design. `reports/` holds the full research.

## Vocabulary

Use these words as defined in `docs/use-cases.md`, section 2. Do not invent synonyms in code, tests or UI text. The words "team" and "project" stay as they were: a team is what you create, share and join; a project is a GitLab project.

| Term | Meaning |
|---|---|
| Team, member, project | A team has members and several GitLab projects. Members are allocated to projects and review only there |
| Observation | What an extension saw of an MR at one moment. Stored unchanged; the timeline is derived from observations |
| Last seen | When an MR was last observed. Reminders need an observation younger than 30 minutes |
| API token | A member's secret for calling the public API, with rights and an expiry. Starts with `balto_` |
| Join link | The team's link, `<base-url>/join/<team>#<secret>`. Whoever opens it joins. Any member copies it; an admin rotates it |
| Member token | A device's secret for one member of one team, `bm_…`, sent as a bearer token to the app API. Stored only as a hash |
| Device list, device link | The teams a browser holds, with their member tokens; a one-time link (15 minutes) that opens a team on another device as the same member |
| Holder | The one person, or the pipeline, whose move it is on an MR |
| Timeline | The MR's history as intervals, each attributed to a holder |
| Working hours | A person's own schedule, in Bern time (Europe/Zurich); all clocks count only these |
| Time off | Days a member is not working. No assignment, clocks pause |
| Ticket, lead | A Jira issue with its MRs, and the developer who registered it |
| Review plan | The lead's choice of who reviews a ticket: mode Sparring, Pool or Anyone |
| Sparring partner | A teammate named to review every MR of a ticket |
| General sparring partner | A member's standing partner, used for their tickets without a review plan |
| Pool | A set of people the lead names; one is picked per MR |
| Next developer | The free member with the fewest reviews assigned today, then lately |
| Response target | The team's promise for a reviewer's first response |
| Round | One pass of review; a new one starts when the author hands back |
| Accountable human | The person directing an agent that wrote an MR |
| Automated checks | Pipeline, AI findings and evidence block, answered by the author before a person is asked |
| Lane | Standard, Sensitive or Low: which human review an MR needs |
| Work type | A repeatable kind of agent work with its own MR label |
| Verification | A named person's check of a Low-lane MR after merge |

## Rules you must not break

These come from the constitution. If a task seems to require breaking one, stop and ask the person directing you.

1. **Never add a way to approve or merge an MR**, in the backend or in the extension. The extension may change GitLab in one way only: setting the reviewer field after its user clicks.
2. **Never store or send diffs, file contents, comment text or description text.** Balto handles MR metadata only. The public API has a closed schema; do not add a free-text field to an observation.
3. **Never expose one person's speed numbers to another person.** No rankings, no leaderboards, in the API or the UI.
4. **Never send a notification from outside the notification dispatcher.** The cap, the freshness check and the working-hours rule live there.
5. **Never put business rules in the web app or in the extension.** Both show what the API returns.
6. **Never edit or delete stored observations and events.** State is derived from them. To change a rule, change the timeline engine and replay.
7. **Never make the backend call GitLab or Jira.** Do not add their client libraries, a webhook endpoint or a poller. MR data enters only through the public API, or as a member's hand entry in the app (UC-26). Chat and push are called only through their channels, behind the dispatcher. There is no identity provider and no mail service to call.
8. **Keep the timeline engine and the working clock pure:** no database, no network, no reading the current time.
9. **Count time in working hours**, never in wall-clock hours alone. Balto keeps one time, Bern time (`Europe/Zurich`): never add a per-member time zone, and show every date and time in Bern time.
10. **Do not build what the evidence argues against:** review-duration prediction, a custom reviewer recommender, per-MR chat channels.
11. **Never show AI findings to a reviewer, and never notify a reviewer about one.** Reviewers see counts. Findings go to the author. Store counts, never finding text.
12. **Never let a model's output lower a lane or skip a human review.** A model may only raise a lane. Deterministic gates decide the least review an MR gets.
13. **Never promote a work type to the Low lane in code.** Promotion is a recorded team decision in the working agreement.
14. **Never return one team's data to a member of another team.** Every query is scoped to the caller's team, and the team comes from the caller's member token or API token, never from anything in the URL or the body. Another team's token gets 404.
15. **Never store a join secret, a device link, a member token or an API token in clear.** Hashes only, HMAC-SHA-256 keyed with the server's pepper. People join a team only through its link (UC-02) and open it on another device only with a device link (UC-27 A1): never add a password, a sign-in, a contact address or another way in without a use case a person accepted. Never accept a team named in a request without a token of that team. Never say whether a team exists to someone without its current link: a wrong team, a wrong secret and a rotated link get the same `link_invalid`.
16. **Never send mail.** Balto sends no mail of any kind, not for review notifications and not for anything else: notifications go by push, chat and the in-app inbox.
17. **Never assign a review to someone on time off or a non-working day**, and never show the reason for anyone's time off to another person.
18. **Keep the reviewer pick deterministic.** No randomness and no recommender in `chooseReviewers`. Count reviews assigned, not reviews finished.
19. **In the extension, keep page knowledge in the readers and send nothing past the scope guard.** A click never becomes an observation by itself: report what GitLab shows after it. When a reader cannot find a field, report "reader out of date"; never guess.
20. **Never store an API token in clear, log one, or let one reach a web page.** A token can never do more than its member.
21. **Never hard-code a GitLab or Jira address.** Both are self-hosted. The base addresses are team data, set by the user, and the extension requests access to them at run time.
22. **Keep Balto one binary and one SQLite file, with no outside service.** `go.mod` has exactly one requirement, `modernc.org/sqlite`; any other module needs a person's approval. No second process, no database server, no cloud product, no outgoing connection except the notification channels behind the dispatcher. Builds work with `CGO_ENABLED=0`. Idle memory stays under 50 MB (constitution article 24). If a task needs more, stop and ask.
## How to work

- **Start from a use case.** Every change names the use-case IDs it implements. If the behaviour you were asked for has no use case, propose the use-case text first and wait for a person to accept it.
- **Write the test first, named after the ID.** For example a test titled `UC-09 E2: reminders pause when GitLab data is stale`. Each main flow, alternative flow and error needs at least one.
- **Change the documents with the behaviour.** Behaviour changes update `docs/use-cases.md` in the same MR. Structural changes update the C4 documents and, when a decision changes, the decisions table in `docs/architecture/README.md`.
- **Keep MRs small.** One use-case flow or one component at a time.
- **Follow the dependency rules** in `docs/architecture/c4-code.md`, section 6. `internal/archtest` checks them in `go test ./...`.
- **Names follow the port.** Go files in `internal/app` and `internal/domain/core` keep the names of the legacy modules they came from (git history before the commit that deleted `legacy/`), so a rule can be traced to its origin.
- **Ask before** adding a dependency (a Go module or an npm package), a new container or process, a new collection that is not in the C4 document, a migration that changes the `docs` table, or a new outside write.
- **Do not weaken a check to get green.** Do not delete tests, loosen assertions or change CI configuration to make a pipeline pass. If a test is wrong, say so in the MR and let a person decide.
- **Open decisions belong to people.** `docs/plan.md`, section 7, lists them. Do not settle one by implementing an assumption; ask.

## Merge requests

Every MR description contains this block:

```text
Purpose:            one or two sentences
Use cases:          UC-05, UC-05 A3
Accountable human:  the person who directed this work
Tests run:          the commands and their result
Proof it works:     output, screenshot or recording
Decisions made:     anything you chose that the task did not specify
Docs updated:       yes, or why not needed
```

- The MR title starts with the main use-case ID, for example `UC-05: assign a reviewer after the grace period`.
- An agent's approval never counts as a person's approval.
- Every MR has one named reviewer. Do not ask for review by posting a link in chat.

## Layout

```text
AGENTS.md, ROADMAP.md
go.mod                 module balto, Go 1.25, one requirement: modernc.org/sqlite
cmd/balto/             the binary: serve | migrate | backup <file> | health | version; flags, wiring, worker loop
internal/domain/       PURE: clock (working clock), timeline (derive state, build timeline),
                       core (documents, reviewer rule, ladder, agreement and plan rules, actions)
internal/app/          the application: one file per area (access, teams, tokens, intake, plans, ...)
internal/store/        the document store port; store/sqlite implements it over one SQLite file
internal/contract/     schemas.json generated from api/openapi.yaml; request validation
internal/httpapi/      the HTTP server: app API, public API, dev routes, middleware
internal/web/          the web app's files, embedded at build time
internal/platform/     time, ids, secrets (hashes with the pepper)
internal/archtest/     the dependency and purity rules, as a test
internal/testkit/      the use-case harness
test/usecases/         use-case tests, one file per use case: uc05_naming_test.go, ...
api/                   OpenAPI contract: public API (API token) and app API (member token)
app/                   React web application in TypeScript, built by Vite: features, platform, design_system, generated api client
extension/             Chrome extension in TypeScript: content (detect, readers, clicks, panel), background, popup
e2e/                   Playwright end-to-end tests against the built binary
deploy/, Dockerfile    systemd units, Caddy and Nginx examples, the container image
scripts/               build.sh, verify.sh, test-uc.sh, test-e2e.sh, generate-api.mjs, uc-coverage.mjs
docs/, reports/        documents and research
```

The full layout and the dependency rules are in `docs/architecture/c4-code.md`, section 6.

## Commands

Run every command from the repository root. Go 1.25 and Node.js 22 or later. Node is needed only for the web app, the extension, the contract generator and Playwright.

| To | Command |
|---|---|
| Install everything | `npm run setup` (npm for the root, app and extension, `go mod download`, Playwright's Chromium) |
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
| Build the extension | `npm --prefix extension run build`, then load `extension/dist` in `chrome://extensions` with "Load unpacked". `npm run build` also writes its archive into the web app, which Balto serves (UC-23 A6) |
| Run, back up and upgrade on a server | `docs/deployment/deployment.md` |

- **No task is done until `npm run verify` is green.** Its six steps and how to read a failure are in `docs/implementation-plan.md`, section 4, and in `scripts/verify.sh`.
- **A local run** (`npm run dev`) builds everything and runs `bin/balto serve --dev --data ./data`. The data stays in `./data/balto.db` between runs; delete `./data` to start over. There is no sign-in and no mail: open `http://127.0.0.1:5005/start`, choose "Create a team", and open the join link it shows in another browser profile to join as a second person. `--dev` switches off the limits per network address, runs the worker every 5 seconds, and adds `POST /api/dev/worker`, which runs the worker once (the end-to-end tests use it).
- **Use-case tests** run the real HTTP handler against a fresh SQLite file per test, with a settable clock (`internal/testkit`). Name each test after its ID: `t.Run("UC-06 A2: ...", ...)`.
- **Port 5005**, not 5000: macOS uses 5000 for AirPlay. When `npm run dev` already holds 5005, run the end-to-end tests on another port: `BALTO_E2E_PORT=5016 npm run test:e2e`. `BALTO_E2E_URL` tests a running installation instead of starting one.
- **Tests keep their data apart.** Playwright starts one server with a temporary data folder for the whole run, so each end-to-end test creates its own team through the link (`e2e/support.ts`).

Not there yet: the replay fixtures; the extension has not yet been run against a signed-in GitLab, which matters most for the panel's click listeners and "Set as reviewer in GitLab" (T1.14).
