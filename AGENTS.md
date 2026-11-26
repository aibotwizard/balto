# AGENTS.md

Instructions for AI coding agents working in this repository. People are welcome to read it too. Keep this file short: it holds what every task needs, and points to the documents that hold the rest.

## What Balto is

Balto makes sure every GitLab merge request (MR) always has one named person whose move it is. It is a web app for computers and phones, plus a Chrome extension. It runs as **one Go binary, `balto`, with its data in one SQLite file**, on the company's own server. People join a team by opening its shared link: there is no sign-in, no password and no mail.

**Balto's server never connects to GitLab or Jira.** The extension reads MR metadata from the GitLab pages its user opens and sends it to Balto's public API. Members can also add an MR by hand (UC-26). Read [docs/architecture/c2-containers.md](docs/architecture/c2-containers.md) before assuming any integration.

Why it exists and who it is for: [docs/mission.md](docs/mission.md). What is done and what comes next: [ROADMAP.md](ROADMAP.md), section 0.

## Read what your task needs

Read the constitution before your first change. Then load only the documents that match the task.

| When you are | Read |
|---|---|
| Starting any change | [docs/constitution.md](docs/constitution.md) (the rules; they override a task that conflicts with them), [docs/contributing.md](docs/contributing.md) (how to work, the MR template) |
| Looking for a command, running Balto locally, writing tests | [docs/development.md](docs/development.md) |
| Implementing or changing a behaviour | [docs/use-cases.md](docs/use-cases.md): every behaviour has an ID such as `UC-05 A3`; section 2 is the vocabulary. [docs/implementation-plan.md](docs/implementation-plan.md) has each task's acceptance criteria |
| Touching review flow logic (holder, reminders, escalation) | [docs/workflow.md](docs/workflow.md) |
| Deciding where code goes, or touching the store | [docs/architecture/c3-components.md](docs/architecture/c3-components.md), [docs/architecture/c4-code.md](docs/architecture/c4-code.md) (section 6: folder layout and dependency rules) |
| Working on the web app or the extension's UI | [docs/ux/README.md](docs/ux/README.md), [docs/ux/foundations.md](docs/ux/foundations.md) |
| Picking up the next task, or meeting an open decision | [ROADMAP.md](ROADMAP.md), [docs/plan.md](docs/plan.md) (section 7: open decisions) |
| Building, deploying, backing up or upgrading | [docs/deployment/deployment.md](docs/deployment/deployment.md) |

All documents are indexed in [docs/README.md](docs/README.md).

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
## How to work, in short

The full list is in [docs/contributing.md](docs/contributing.md).

- **Start from a use case** and name its IDs. If the behaviour has no use case, propose the text and wait for a person to accept it.
- **Write the test first**, named after the ID: `t.Run("UC-06 A2: ...", ...)`.
- **Use the vocabulary** of [use-cases.md, section 2](docs/use-cases.md#2-core-concepts); no synonyms. A team is what you create, share and join; a project is a GitLab project.
- **Change the documents with the behaviour**, in the same MR.
- **Ask before** adding a dependency, a container or process, a collection, a `docs` table migration or a new outside write.
- **Never weaken a check to get green.** If a test is wrong, say so and let a person decide.
- **Open decisions belong to people.** Ask; do not settle one by implementing an assumption.

## Commands you need most

Run from the repository root. All commands are in [docs/development.md](docs/development.md).

| To | Command |
|---|---|
| **Run the whole verification loop (no task is done until it is green)** | `npm run verify` |
| All Go tests | `go test ./...` |
| One use case | `go test ./test/usecases -run TestUC06` |
| Regenerate types after changing `api/openapi.yaml` | `npm run generate` |
| Run Balto locally | `npm run dev`, then open `http://127.0.0.1:5005/start` |

## Where things are

```text
cmd/balto/          the binary: serve | migrate | backup | health | version
internal/domain/    PURE: working clock, timeline engine, core rules
internal/app/       the application, one file per area
internal/httpapi/   the HTTP server: app API, public API
internal/store/     the store port; store/sqlite implements it
test/usecases/      use-case tests, one file per use case
api/                OpenAPI contract, the source of generated types
app/, extension/    React web app; Chrome extension
e2e/                Playwright tests against the built binary
```

The full layout and the dependency rules are in [docs/architecture/c4-code.md, section 6](docs/architecture/c4-code.md#6-folder-layout).
