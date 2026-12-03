# Balto extension-next: rules

**Status:** the rules as extension-next holds them on 1 December 2026

These are the rules every change to `extension-next/` must follow, whether a person or an AI agent makes it. Each gives the rule, the reason, and **the check that fails when it is broken**. A rule without a check is said to have none ([section 5](#5-rules-with-no-executable-check)).

**Where they come from.** The numbers are those of the repository's [AGENTS.md](../../AGENTS.md#rules-you-must-not-break), which summarises the [constitution](../../docs/constitution.md). A test titled `rule 4: …` means rule 4 here and there. Rules that exist only in this package are numbered EN-1 to EN-9.

**What is not settled.** Extension-next has no server, so some rules of the server product cannot hold in their words. Their form here is how the code was built at the direction of the person directing the work; **the constitution and AGENTS.md have not been amended.** [Section 6](#6-amendments-this-would-need) lists the amendments a person would have to accept if extension-next becomes the product.

If a task seems to require breaking a rule, stop and ask the person directing you.

## 1. The rules, and what holds each

| # | Rule in extension-next | Why | Held by |
|---|---|---|---|
| R1 | **Never add a way to approve or merge an MR.** Balto changes GitLab in two ways only, each after a click: the reviewer field of an MR, and Balto's own files in the team space (with the project and branch that hold them). Never close, comment, label or edit a description | One approval record keeps audits simple and keeps trust in the tool | `gitlab/guard.test.ts` "rule 1: never approves, merges, comments or closes", "UC-24 A9: reading the discussions of an MR is allowed; starting, answering or resolving one is not", "UC-25 step 7: …", "writes only team.json and member files of the team space"; `content/bridge.test.ts` "rule 1: refuses anything the guard does not allow, without sending it"; `vscode/host.test.ts` "rule 1: …"; `ui/app/views.test.ts` two tests titled "rule 1: …"; e2e "rule 1: nothing Balto sent to GitLab approves, merges, comments or closes" |
| R2 | **Never store or send diffs, file contents, comment text or description text.** Balto handles MR metadata only. The team space's files are closed and carry no free text | It keeps Balto out of scope for source-code security reviews | `gitlab/guard.test.ts` "allows GET under /api/v4 and nothing that reads code"; `gitlab/rest_reader.test.ts` "UC-24: no description text and no comment text is in the observation"; `gitlab/api.test.ts` "UC-24 A9: reads the threads of an MR that can be resolved: …"; `engine/service.test.ts` "rule 2: no comment text reaches storage, only the ids of threads and whether each is resolved"; `teamspace/schemas.test.ts` (three tests) |
| R3 | **Never expose one person's speed numbers to another person.** No rankings, no leaderboards. A list of people shows a count of open reviews, never a time | A tool that feels like surveillance is ignored or gamed | None. Insights is not built; no screen shows a duration per person |
| R4 | **Never show a notification from outside the dispatcher.** The cap, the fresh read and the working-hours rule live there | Attention is a fixed budget | `architecture.test.ts` "rule 4: only the dispatcher shows a notification", "rule 4 in VS Code: a notification is shown in one place, and only the dispatcher reaches it" |
| R5 | **Never put a business rule in a view.** A view shows what the engine returns and sends actions. The rules live in the pure core and the engine | Two implementations of the same rule drift apart | None executable. `engine/service.ts` checks every action against what the evaluator allowed. [C3, section 7](architecture/c3-components.md#7-where-a-boundary-is-weaker-than-drawn) lists where a view decides today |
| R6 | **Derive, do not store.** Nothing about an MR is kept as a record. State is computed from GitLab at each read; the cache can be deleted at any time | If it can be rebuilt, it can be trusted, tested and corrected | `engine/evaluate.test.ts` "E4.5 AC2: two browsers with the same data name the same person, whatever order they read it in" |
| R7 | **No server, no webhook, no service account.** Each host reads GitLab as its own member and holds no credential for anyone else | No credentials for GitLab on a server, and no admin setup in GitLab | `architecture.test.ts` "no server, in Chrome and in VS Code (UC-36): …" |
| R8 | **Keep the core pure:** no storage, no network, no reading the current time, no import from outside `core/` | The same input gives the same answer everywhere, and every rule can be tested without a browser | `core/purity.test.ts` (two tests); ESLint `no-restricted-imports` for `core/` |
| R9 | **Count time in working hours, in Bern time** (`Europe/Zurich`). Never add a per-member time zone | Counting weekends punishes people for not working them | `core/clock/clock.test.ts` (29 tests) |
| R10 | **Do not build what the evidence argues against:** review-duration prediction, a custom reviewer recommender, per-MR chat channels | The fixes that worked in experiments were simple | None. `engine/queue.ts` orders by a fixed rule; no model is called anywhere |
| R11 | **Never show AI findings to a reviewer.** | In Meta's trials, AI output shown to reviewers slowed them down | Not applicable today: Balto reads no AI findings. The Claude tab produces none ([section 4](#4-rules-the-claude-tab-touches)) |
| R12 | **Never let a model's output lower a lane or skip a human review.** The tag "agent" is a label: it changes no rule, no clock and no order | A wrong "safe" from a model must not skip a person | `engine/queue.test.ts` "UC-35: an MR opened by an agent says so; the tag changes no order and no clock" |
| R13 | **Never promote a work type to the Low lane in code.** | Autonomy is earned, capped and revocable | Not applicable today: there are no lanes |
| R14 | **Never show one team's data to someone outside it.** GitLab's own permissions decide who can read a team space and its projects; Balto adds no way around them | A team's data is visible only to its members | `gitlab/api.test.ts` "UC-28 step 4: finds the team spaces by their topic, only for members" |
| R15 | **Balto has no secret of its own to sign in with.** The connection code of the Claude tab is kept in VS Code only as a hash | Least privilege | `vscode/claude/share.test.ts` "rule 15: the code is not kept, only its hash". See [section 4](#4-rules-the-claude-tab-touches) for where this is weaker than the server product's rule |
| R16 | **Never send mail.** | Notifications go to one person on their own host | `architecture.test.ts` "no server, …": no request can leave except to GitLab and to this computer |
| R17 | **Never assign a review to someone on time off or a non-working day, and never show the reason for anyone's time off.** The member file has no field for a reason | Nobody is assigned a review on a day they do not work | `engine/queue.test.ts` "rule 17: a review is not reassigned to someone who is off, and the list says who is"; `engine/evaluate.test.ts` "UC-05 E6: someone on a team holiday or a day they do not work is not suggested". The suggestion and the write use one test, `isOffToday` |
| R18 | **Keep the reviewer pick deterministic.** No randomness and no recommender in `chooseReviewers`. Count reviews assigned, not reviews finished | A deterministic pick can be tested and explained | `core/assignment/choose_reviewers.test.ts` "UC-05 notes: the same situation always gives the same person, whatever the order of the candidates" |
| R19 | **Keep GitLab knowledge in `src/gitlab/`, and never guess.** When the reader cannot find a field, it reports "reader out of date" | GitLab's answers change between versions, so that knowledge must sit in one place | ESLint `no-restricted-syntax`; `gitlab/rest_reader.test.ts` four tests titled "UC-24 E2: …"; `engine/queue.test.ts` "UC-30 E1: a project record without "archived" is reader out of date, and nothing is guessed"; `vscode/host.test.ts` "UC-36 A2: …" |
| R20 | **Never log a token or let one reach a web page.** In Chrome an access token, when a member pasted one, stays in the extension's storage and is sent only from the service worker. In VS Code a token, needed for GitLab.com and for a GitLab that asks for a sign-in, is typed only into VS Code's own box, kept only in VS Code's secret storage, put on a request only by `vscode/http.ts` and sent only to the origin it was given for. In both hosts a token is dropped when the GitLab address moves to another origin | A token must never be readable by a page, nor reach another GitLab | `architecture.test.ts` "rule 20: the token never reaches a web page", "rule 20 in VS Code: the token header is put on a request in one place, kept by VS Code alone, and never reaches the view"; `vscode/host.test.ts` "rule 20: a token kept for one address is never sent to another, also when the setting names it"; `engine/service.test.ts` "UC-28 A4: a token is for one GitLab: …"; the build check in `build.mjs`; `vscode/host.test.ts` "rule 20: …"; e2e "rule 20: …" |
| R21 | **Never hard-code a GitLab or Jira address.** Chrome takes the address the member allows; VS Code takes it from a setting, the environment or the git remote. Every link is built from the MR's own link | GitLab is GitLab.com or self-hosted, Jira is self-hosted, and a self-hosted address differs per company. GitLab.com is reached the same way: from the address the member allows or names, never from one written in the code | `architecture.test.ts` "rule 21: no GitLab or Jira address is written in the code", "E1.1 AC2: the manifest asks for exactly the permissions of the plan and names no fixed host"; `engine/queue.test.ts` "rule 21: a ticket is a link only once a Jira address is set in Settings, and then to that address" |
| R22 | **Keep extension-next one package with no outside service and no new dependency.** It uses the repository's tools (TypeScript, esbuild, Vitest, Playwright) and adds none. A dependency needs a person's approval | One thing one person can build and read | `extension-next/package.json` lists none; review |

## 2. Rules of this package

| # | Rule | Why | Held by |
|---|---|---|---|
| EN-1 | **A person clicks before anything changes in GitLab.** No timer, alarm or background read reaches a writer | A background write would make Balto an actor in GitLab | `architecture.test.ts` "E3.4 AC4: nothing that runs on an alarm can change GitLab" |
| EN-2 | **The service worker keeps nothing in memory between events.** Every handler starts from storage, and handlers run one at a time | Chrome stops a service worker when it is idle | None executable. The two exceptions are written beside the code and are not state: the icon's pulse timer and the chain that serialises handlers |
| EN-3 | **A request leaves only from the named places:** to the GitLab address the member allowed, and from the Claude tab's client to this computer. No analytics, no error reporting, no font or script from the network | Nothing leaves the company | `architecture.test.ts` "no server, …" lists every call of `fetch`; `vscode/view.test.ts` "runs only its own script and loads nothing from elsewhere" |
| EN-4 | **One writer per file, and closed files.** A member's Balto writes only their own member file. Both files refuse a field they do not name. A write names the commit it was based on | Two people never write the same file, and no free text can be stored | `teamspace/space.test.ts` "E4.3: a member writes only their own file, and past entries are dropped"; `teamspace/schemas.test.ts`; `gitlab/api.test.ts` "commits a file with last_commit_id, and an old one is a conflict" |
| EN-5 | **Fresh before speaking.** Before a reminder is shown, the MR is read again unless it was read in the last 60 seconds; if it is no longer that member's move, nothing is shown | One reminder to someone who already did the review costs more trust than ten late ones | `engine/service.test.ts` "E2.2 AC1: nothing is shown when the fresh read says the holder changed", "UC-09: a reminder is held while the fresh read of its MR fails, and shown once it works" |
| EN-6 | **Each host speaks only to its own user.** No host sends anything to another person | Nothing needs a coordinator | `architecture.test.ts` "no server, …" |
| EN-7 | **Only `vscode/extension.ts` imports `vscode`.** | The rest of the shell must run in the tests as it runs in VS Code | `architecture.test.ts` "UC-36: only extension.ts knows VS Code's API, …" |
| EN-8 | **The bridge to Claude Code stays apart from GitLab,** listens on this computer only, checks three things before it does anything, and starts Claude Code with no flag that widens what it may do | It takes prompts for an agent that can read and, when its settings allow, change the workspace | `architecture.test.ts` "UC-37: the bridge to Claude Code is apart from GitLab, listens on this computer only, and widens nothing Claude Code may do"; `vscode/claude/bridge.test.ts`; e2e "UC-37 E4: …" |
| EN-9 | **A page of GitLab may ask the service worker for five acts and three questions, and nothing else.** | The content script runs inside another site's page | None executable: the lists `PAGE_MESSAGES` and `PAGE_ACTS` in `engine/index.ts` have no test |

## 3. How we work on this package

These apply to people and to AI agents alike. The commands are in the [development guide](development.md).

- **Start from a use case.** Every change names the IDs it implements. If the behaviour has no use case, propose the text and wait for a person to accept it, or build it marked "proposed" when the person directing the work asked for the build.
- **Write the test first, named after the ID.**
- **Change the documents with the behaviour,** in the same merge request: [use-cases.md](use-cases.md) for behaviour, the C4 documents for structure, the decisions table when a decision changes.
- **Never weaken a check to get green.** If a test is wrong, say so and let a person decide. `architecture.test.ts` lists exact files and call sites on purpose: changing a list is a structural change to state in the merge request, never a way past a failure.
- **Ask before** adding a dependency, a permission in either manifest, a field in a team space file, a new write to GitLab, a new place a request can leave from, a listener or a process.
- **Open decisions belong to people.** [Roadmap, section 3](roadmap.md#3-decisions-for-a-person) lists them. Do not settle one by implementing an assumption.
- **An agent's work has an accountable human,** named in the merge request.

## 4. Rules the Claude tab touches

The Claude tab (UC-37) was asked for and built on 1 December 2026. It is for a person to decide whether these are acceptable (decision N13).

| Rule | What the tab does |
|---|---|
| The tab is an option | It is off until the member turns it on in Settings. While it is off, the service worker answers none of its messages and nothing is asked of this computer (`engine/claude.test.ts` "UC-37 A10: …") |
| "No server, no second process" (EN-3, and the plan's first constraint) | Balto for VS Code gains one file that listens, on the loopback address only, and one that starts a process: one Claude Code process for each conversation where Claude is working, eight at most. Both act only once the member ran the command; after that, the listener starts again whenever a window opens, until the member stops sharing. The structure test names exactly these two files and fails on any other |
| R2 | Balto still stores none of it: the conversations are in memory in VS Code while the window is open, and Chrome keeps nothing of them. A conversation's title is the first line of its first prompt, kept in that memory only. But Claude's answers pass through Balto, and they can contain file contents. No merge request data is attached to a prompt |
| R11, R12 | The tab is a remote control for the member's own Claude Code. It produces no finding on a merge request, shows nothing to a reviewer, and no rule reads it |
| R15, R20 | The connection code is a new credential. VS Code keeps only its SHA-256 hash: plain, not keyed with a pepper as the server product's rule asks, because there is no server and the secret is 256 random bits, not chosen. **Chrome keeps the code in clear** in the extension's storage, beside the GitLab token, readable by Balto's own pages and service worker only. It never reaches a web page |
| What is left | A program on the member's computer that reads Chrome's storage, or the clipboard at the moment of copying, has the code. A local program that holds the code can use the bridge. Text that Claude reads in the workspace can try to steer it; Claude Code's own permission settings are the limit |

## 5. Rules with no executable check

Said plainly, so nobody assumes a test would catch a breach.

| Rule | What would have to be built |
|---|---|
| R3 | A test that no screen and no message carries a duration tied to a person other than the member |
| R5 | A lint rule for `ui/`: no import from `engine/` except types and the pure `queue.ts` and `tree.ts`; and tests for the seven places a view decides today |
| R10, R22 | Review only |
| EN-2 | A test that every module of `engine/` has no module-level `let` other than the two named |
| EN-9 | A test of the service worker's message gate |

## 6. Amendments this would need

Nothing below is applied. If a person accepts extension-next as the product (decision N1), these go to the constitution and AGENTS.md.

| Rule today | In extension-next |
|---|---|
| 1. The extension may change GitLab in one way only: the reviewer field | Two ways: the reviewer field of an MR, and Balto's own files in the team space. Both only after a click. Never approve or merge: unchanged |
| 5. No business rules in the web app or in the extension | No business rules in a view. The rules live in the extension's pure core and engine |
| 6. Never edit or delete stored observations | Nothing is stored to edit. State is derived from GitLab at each read |
| 7. The backend never calls GitLab | There is no backend. The extension reads GitLab as the member. Still no webhook, no service account and no credentials on a server |
| 14. One team's data never reaches another team | GitLab's permissions decide who can read a team space and its projects |
| 15, 20. Secrets only as hashes; API tokens | There are no Balto secrets but the Claude tab's connection code. A GitLab access token, if used, stays in that browser's extension storage, never reaches a page and is never logged |
| 22. One binary and one SQLite file | One package, no server, no outside service, no code loaded from the network, no connection except to the team's GitLab and, for the Claude tab, to this computer |
| Constitution article 13: the same behaviour on a computer and a phone | A computer only |
| Unchanged | 2, 3, 4, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 21 |
