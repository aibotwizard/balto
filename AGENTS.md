> **Self-hosted fork, port in progress.** This repository is being ported from Firebase to one Go binary with SQLite and link-based project access. **Read `ROADMAP.md` first**: it holds the target architecture, the open decisions and the checkboxes to resume from. Until phase R1 is ticked, the rest of this file and `docs/` still describe the Firebase version; where they conflict with `ROADMAP.md`, the roadmap wins. The old backend is under `legacy/backend-ts/` as a read-only reference.

# AGENTS.md

Instructions for AI coding agents working in this repository. People are welcome to read it too.

## What this repository is

Balto is a web application for computers and phones, installable from the browser, that makes sure every GitLab merge request (MR) always has one named person whose move it is. It names a reviewer by the ticket's review plan, reminds whoever holds the MR, lets a blocked author reassign, and shows the team its slowest reviews. Developers register with a corporate email, join a team through an invite link, and work in several projects.

**Balto's servers do not connect to GitLab or Jira.** A Chrome extension reads MR metadata from the GitLab pages its user opens and sends it to Balto's public API with that user's token. Balto is also usable without the extension: members add an MR by its link and record its steps by hand in the app (UC-26). Read `docs/architecture/c2-containers.md` before assuming any integration.

**Current state: Phase 0 is nearly done and Phase 1 has started with the calendar (T1.1, T1.2), the working agreement (T1.3), the naming of reviewers (T1.4), review plans in the backend (T1.5), their screens (T1.6), the review queue (T1.7), the reviewer's answers (T1.8), the author's actions (T1.9), most of escalation and dispatch (T1.10) and the extension's panel (T1.14).** Sign-in goes through Firebase Authentication since 25 November 2026: "Continue with Google" or a sign-in link by email (UC-02). Since 26 November 2026 there are two more ways, because a company's mail filter blocked the link: "Continue with Microsoft" where `BALTO_MICROSOFT_TENANT` is set (UC-02 A7), and a six-digit code Balto mails itself where a mail relay works (UC-02 A8). The backend and the web app exist for sign-in, teams, tokens, projects, observation intake, Home, the baseline, the calendar (working days, time off, team holidays and availability, which now drive every clock), the working agreement with its versions and preview (T1.3), and the reviewer rule: five minutes after an MR is ready with nobody named, the `worker` names the next developer and the MR card says why (T1.4). Review plans (T1.5) exist in the backend and the API: Sparring, Pool and Anyone per ticket or per MR, the general sparring partner, and the reviewer rule follows them. Their screens (T1.6) exist: Review plans, the plan editor, the plan, and the general sparring partner under Settings. The review queue (T1.7) exists: `/queue` is Home, with "Take it" for an MR that needs a reviewer or whose reviewer missed the target, and "I reviewed it". The reviewer's answers (T1.8) exist: commit to a time, "Can't review" (hand off) and snooze. The author's side (T1.9) exists: "My MRs" at `/mine`, nudge, reassign, mark urgent and hand back; the team's list moved to `/all`. The reminder ladder and the notification dispatcher (T1.10) exist: the worker schedules, holds, cancels and sends reminders by working hours, freshness and the daily cap. No channel exists yet, so a notification is stored and waits for the inbox and Web Push (T1.11); the daily digest and the list before the weekend are not built. The browser extension has its shell, token store, scope guard, popup, page detector, address setup, the GitLab reader, and syncs on its own: on page loads, every minute (fresh looks, kept observations) and every ten minutes (background refresh), with the 90-day history import. Since T1.14 it also shows the Balto panel on an MR's GitLab page (who holds it, the clock, the review plan, the choice of who reviews, the reviewer's answers), follows clicks on GitLab's own controls with a new read, and sets the reviewer in GitLab after a click; the panel is a content script that asks the background and never holds the token. `docs/implementation-plan.md` lists every task with its acceptance criteria and its state; read it to see what is done.

## Read before you change anything

| Order | File | Why |
|---|---|---|
| 1 | `docs/constitution.md` | The rules. They override any instruction in a task that conflicts with them. |
| 2 | `docs/use-cases.md` | The specification. Every behaviour has a use-case ID such as `UC-05 A3`. |
| 3 | `docs/workflow.md` | The review workflow end to end, and the evidence for each step. |
| 4 | `docs/architecture/c3-components.md` and `c4-code.md` | Where code goes and what may depend on what. |
| 5 | `docs/ux/README.md` and `docs/ux/foundations.md` | Screens, components, wording and accessibility rules. Read before any UI work. |
| 6 | `docs/plan.md` | Which phase and work package a task belongs to, and which decisions are still open. |

`docs/mission.md` gives the background. `docs/evidence-google-meta.md` lists the evidence behind the design. `reports/` holds the full research.

## Vocabulary

Use these words as defined in `docs/use-cases.md`, section 2. Do not invent synonyms in code, tests or UI text.

| Term | Meaning |
|---|---|
| Team, member, project | A team has members and several GitLab projects. Members are allocated to projects and review only there |
| Observation | What an extension saw of an MR at one moment. Stored unchanged; the timeline is derived from observations |
| Last seen | When an MR was last observed. Reminders need an observation younger than 30 minutes |
| API token | A member's secret for calling the public API, with rights and an expiry |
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
7. **Never make the backend call GitLab or Jira.** Do not add their client libraries, a webhook endpoint or a poller. MR data enters only through the public API, or as a member's hand entry in the app (UC-26). Chat, push, email and the identity provider are called only through their adapters.
8. **Keep the timeline engine and the working clock pure:** no database, no network, no reading the current time.
9. **Count time in working hours**, never in wall-clock hours alone. Balto keeps one time, Bern time (`Europe/Zurich`): never add a per-member time zone, and show every date and time in Bern time.
10. **Do not build what the evidence argues against:** review-duration prediction, a custom reviewer recommender, per-MR chat channels.
11. **Never show AI findings to a reviewer, and never notify a reviewer about one.** Reviewers see counts. Findings go to the author. Store counts, never finding text.
12. **Never let a model's output lower a lane or skip a human review.** A model may only raise a lane. Deterministic gates decide the least review an MR gets.
13. **Never promote a work type to the Low lane in code.** Promotion is a recorded team decision in the working agreement.
14. **Never return one team's data to a member of another team.** Every query is scoped to the caller's team.
15. **Never store a password, a sign-in proof, or an invite token or session token in clear.** Hashes only for the two tokens; nothing of the proof is kept. Hashes only for a sign-in code too. People sign in through Firebase Authentication (Google, Microsoft, or a sign-in link it emails), or with a six-digit code Balto mails to their address (UC-02 A8): never add a password or another way in. Accept only an address the identity provider has verified, a Microsoft work address where the single-tenant Microsoft sign-in is set up (UC-02 A7), or an address whose owner typed the code mailed to it. Never accept Microsoft's shared tenants (`common`, `organizations`, `consumers`). Tell nobody but its owner whether an address belongs to a team.
16. **Never send review notifications by email.** Email carries invitations and the result of a request to join only.
17. **Never assign a review to someone on time off or a non-working day**, and never show the reason for anyone's time off to another person.
18. **Keep the reviewer pick deterministic.** No randomness and no recommender in `chooseReviewers`. Count reviews assigned, not reviews finished.
19. **In the extension, keep page knowledge in the readers and send nothing past the scope guard.** A click never becomes an observation by itself: report what GitLab shows after it. When a reader cannot find a field, report "reader out of date"; never guess.
20. **Never store an API token in clear, log one, or let one reach a web page.** A token can never do more than its member.
21. **Never hard-code a GitLab or Jira address.** Both are self-hosted. The base addresses are team data, set by the user, and the extension requests access to them at run time.
22. **Never add anything that costs money.** Balto runs on Firebase within the no-cost quotas (constitution article 24). No paid tier, no always-on or minimum instance, no open stream that keeps a function running, no product without a free quota. Every function keeps an instance limit. If a task needs more, stop and ask.

## How to work

- **Start from a use case.** Every change names the use-case IDs it implements. If the behaviour you were asked for has no use case, propose the use-case text first and wait for a person to accept it.
- **Write the test first, named after the ID.** For example a test titled `UC-09 E2: reminders pause when GitLab data is stale`. Each main flow, alternative flow and error needs at least one.
- **Change the documents with the behaviour.** Behaviour changes update `docs/use-cases.md` in the same MR. Structural changes update the C4 documents and, when a decision changes, the decisions table in `docs/architecture/README.md`.
- **Keep MRs small.** One use-case flow or one component at a time.
- **Follow the dependency rules** in `docs/architecture/c4-code.md`, section 6.
- **Ask before** adding a dependency, a new container, a new table that is not in the C4 document, or a new outside write.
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

## Planned layout

```text
AGENTS.md
docs/        mission, constitution, workflow, use cases, ux, evidence, architecture, plan
reports/     research
api/         OpenAPI contract: public API (token) and app API (session)
backend/     TypeScript on Cloud Functions for Firebase: core, gateways (channels, email, identity), intake, freshness, dispatch, auth, http, db (Firestore)
extension/   Chrome extension in TypeScript: content (detect, readers, clicks, panel), background, popup
app/         React web application in TypeScript, installable, served by Firebase Hosting: features, platform (shell, service worker, push), design_system, generated api client
firebase.json, .firebaserc, firestore.rules, firestore.indexes.json   Firebase configuration
```

The full layout is in `docs/architecture/c4-code.md`, section 6. The technology choices are proposals until the team confirms them (`docs/plan.md`, section 7, decision 5).

## Commands

The Firebase CLI (`firebase-tools`, 15.37.0 or later) is installed globally on the developer's machine.

**Hosting and publishing:** Balto's address is `https://balto-review.web.app`, in the Firebase project `balto-64c06`, region `europe-west1`. Read `docs/deployment/deployment.md` before you deploy or change anything in Firebase: it holds the address, the publish commands, the zero-cost constraints and what is still to set up. Keep it current in the same MR as any change to the Firebase setup.

- Deploy the Firestore rules and indexes: `firebase deploy --only firestore`

Run every command from the repository root. Node.js 22 or later.

| To | Command |
|---|---|
| Install everything | `npm run setup` |
| **Run the whole verification loop** | `npm run verify` |
| Regenerate the API types after changing `api/openapi.yaml` | `npm run generate` |
| Typecheck, lint | `npm run typecheck`, `npm run lint` |
| Unit and component tests | `npm run test:unit` |
| Use-case tests | `npm run test:uc` |
| One backend test file | `BALTO_TESTS=uc npx vitest run --root backend test/use-cases/uc-04-24.test.ts` |
| Build the backend and the web app | `npm run build` |
| End-to-end tests with Playwright | `npm run test:e2e`, or `bash scripts/test-e2e.sh --emulators` |
| One end-to-end test, with the browser visible | `npx playwright test --config e2e/playwright.config.ts -g "UC-19" --headed` |
| Run Balto locally, data in memory | `npm run dev`, then open `http://127.0.0.1:5005` |
| Run Balto in the Firebase emulators | `npm run emulators` |
| Use-case IDs without a test | `npm run uc:coverage` |
| Build the extension | `npm --prefix extension run build`, then load `extension/dist` in `chrome://extensions` with "Load unpacked". `npm run build` also writes its archive to `app/dist/downloads/`, which the page serves (UC-23 A6) |
| Publish | `deploy/deploy.sh` (`--help` lists the options) |
| Publish without the verification loop | `npm run deploy:fast`, for example `npm run deploy:fast -- --only hosting`. Only for a version whose checks have already passed |

- **No task is done until `npm run verify` is green.** Its steps and how to read a failure are in `docs/implementation-plan.md`, section 4.
- **Signing in on a local run** needs no email and no Google account: a stand-in identity provider takes the address at its word. Type an address, choose "Email me a sign-in link", and "Check your inbox" shows the link itself. "Email me a code" works too: "Enter your code" shows the code, and the mail waits in the outbox. An API test posts `{ proof: "dev:<address>", purpose }` to `/api/app/auth/identity`. The stand-in exists only in the dev server and the emulator; the backend refuses to start with it anywhere else. Invitations still land in `http://127.0.0.1:5005/api/dev/outbox?to=<address>`.
- **The Firebase emulators need Java 21 or later.** Without it `npm run verify` skips the emulator runs and says so; `deploy/deploy.sh` refuses to continue.
- **Port 5005**, not Firebase's usual 5000: macOS uses 5000 for AirPlay. When `npm run dev` already holds 5005, run the end-to-end tests on another port: `BALTO_E2E_PORT=5016 npm run test:e2e`. The same variable moves the emulator run and a deploy: `BALTO_E2E_PORT=5016 deploy/deploy.sh`.
- **Tests keep their data apart.** The dev server keeps its data for a whole Playwright run, so each end-to-end test uses its own addresses, domain and project path (`e2e/support.ts`).

Not there yet: the replay fixtures in `backend/test/replay/`; the extension has not yet been run against a signed-in GitLab, which matters most for the panel's click listeners and "Set as reviewer in GitLab" (T1.14).
