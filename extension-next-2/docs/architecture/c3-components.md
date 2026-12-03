# C3: Components

**Question:** what is inside each container, and what may depend on what?

[Architecture overview](README.md) · previous: [C2 containers](c2-containers.md) · next: [C4 code](c4-code.md)

All source is in `extension-next/src/`. Eight folders hold the components; `build.mjs` compiles them into six bundles, one per container that runs code.

## 1. Which source is in which container

A component is drawn inside one container, but one source builds several bundles. This table is the containment: a tick means the folder's code runs in that container. It was computed from the import graph, leaving type-only imports out.

| Source folder | What it is | Service worker | Side panel and full view | Popup | Content script | VS Code extension host | VS Code view |
|---|---|---|---|---|---|---|---|
| `core/` | The pure rules | ✓ | | | | ✓ | |
| `gitlab/` | Everything that knows GitLab | ✓ | `links.ts` only | `links.ts` only | `gitlab_url.ts`, `guard.ts` | ✓ | `links.ts` only |
| `teamspace/` | The team's files | ✓ | | | | ✓ | |
| `engine/` | Sync, evaluator, dispatcher, local API | ✓ (all of it) | `queue.ts`, `tree.ts` | | | ✓ (without `index.ts`, `claude.ts`) | `queue.ts`, `tree.ts` |
| `claude/` | The bridge's contract and Chrome's client | ✓ | `protocol.ts` | | | `protocol.ts` | `protocol.ts` |
| `content/` | The content script | | | `detect.ts` | ✓ | `pill.ts` (the pill's words) | |
| `ui/` | The screens | | ✓ | ✓ (popup, row, menu, life, dom) | | | ✓ |
| `vscode/` | The VS Code shell | | | | | ✓ | `webview/` |
| `words.ts` | Durations and Bern-time text | ✓ | ✓ | ✓ | ✓ | ✓ | ✓ |

Two things follow.

- **The engine runs in two containers and is the same code in both:** the Chrome service worker and the VS Code extension host. What differs is what is handed to it ([section 5](#5-seams)).
- **The screens run in two containers and are the same code in both.** What differs is the `ViewHost` they are given.

## 2. Inside the engine

The engine is the component group of the service worker and of the VS Code extension host.

```mermaid
flowchart TB
    subgraph hosts["Entry points [one per host]"]
        index["engine/index.ts<br/>[Chrome service worker]<br/>Alarms, messages, clicks.<br/>The only file that touches the global chrome"]
        vshost["vscode/host.ts<br/>[VS Code host]<br/>Timers as times in a file,<br/>the view's messages"]
    end

    service["Local API<br/>engine/service.ts<br/>handle(Message) → Answer.<br/>Setup, every member action, the Snapshot"]
    sync["Sync<br/>engine/sync.ts<br/>What to read and when; the cache"]
    board["Board<br/>engine/board.ts<br/>Stored state → evaluator input"]
    evaluate["Evaluator<br/>engine/evaluate.ts [pure]<br/>Holder, clock, level, actions,<br/>planned reminders"]
    queue["Queue and tree<br/>engine/queue.ts, tree.ts [pure]<br/>Decisions in order, stages, tickets"]
    dispatcher["Dispatcher<br/>engine/dispatcher.ts<br/>The only notifier: hold, cap,<br/>fresh read, inbox"]
    badge["Badge<br/>engine/badge.ts<br/>The icon's number and colour"]
    agreement["Agreement<br/>engine/agreement.ts<br/>Values, checks, history"]
    noteclick["Notification click<br/>engine/note_click.ts"]
    store["Store<br/>engine/store.ts<br/>load, save, forget"]

    core["Core [pure]<br/>core/<br/>Working clock, timeline and holder,<br/>reviewer pick, reminder ladder,<br/>agreement rules"]
    gitlab["GitLab port<br/>gitlab/<br/>Reader, writer, guard, links"]
    teamspace["Team space<br/>teamspace/<br/>Closed schemas, read, write, create"]
    chromeport{{"ChromeApi<br/>[port]"}}
    http{{"GitLabHttp<br/>[port]"}}

    index --> service
    index --> sync
    index --> noteclick
    vshost --> service
    vshost --> sync
    vshost --> noteclick
    service --> sync
    service --> board
    service --> queue
    service --> agreement
    service --> dispatcher
    service --> badge
    service --> teamspace
    service --> gitlab
    dispatcher --> board
    dispatcher --> sync
    board --> evaluate
    evaluate --> core
    agreement --> core
    sync --> gitlab
    sync --> teamspace
    teamspace --> gitlab
    service --> store
    sync --> store
    dispatcher --> store
    store --> chromeport
    dispatcher --> chromeport
    badge --> chromeport
    gitlab --> http
```

| Component | Files | Does | Depends on | Must not |
|---|---|---|---|---|
| **Core** | `core/clock`, `core/calendar`, `core/timeline`, `core/assignment`, `core/escalation`, `core/roster` | The working clock in Bern time; the state and holder of an MR from what GitLab said; the reviewer pick; the moments of the reminder ladder; the agreement's defaults and diff | Nothing outside `core/` | Read the current time, the network, storage, the DOM or `chrome`. Import anything outside `core/` |
| **GitLab port** | `gitlab/port.ts`, `api.ts`, `rest_reader.ts`, `gitlab_reader.ts`, `guard.ts`, `links.ts`, `gitlab_url.ts`, `jira_keys.ts` | The only code that holds a GitLab path or reads a GitLab answer. Turns one MR into an `MrObservation`. Guards every request. Builds the address of every GitLab and Jira page Balto opens | `core/timeline` for the observation type; a `GitLabHttp` it is given | Send a request the guard did not pass. Keep comment or description text |
| **Team space** | `teamspace/schemas.ts`, `space.ts` | The closed schemas of `team.json` and the member file; reads both branches and the members; writes the member's own file and, for an admin, `team.json`; creates the space | The GitLab port | Write another member's file. Accept a field it does not name |
| **Store** | `engine/store.ts`, types in `engine/model.ts` | `load`, `save`, `forget` over `ChromeApi.storage.local` | `ChromeApi` | Keep anything in a variable between two handlers |
| **Sync** | `engine/sync.ts` | `syncMine`, `syncTeam`, `readOne`: what to read, the archived flags, the cache, "unreachable since" | GitLab port, team space, store | Name a writer |
| **Board and evaluator** | `engine/board.ts`, `evaluate.ts` | From the stored state and `now`: every MR's view, the lists, the planned reminders, the alert level | Core, GitLab port (`links`, `jira_keys`), team space (types) | Read the time or storage itself: `now` and the data are arguments |
| **Queue and tree** | `engine/queue.ts`, `tree.ts` | The decisions in their fixed order, the stages of each scope, MRs of one ticket as one item, the Overview's trees | `gitlab/links.ts` | Rank by anything but the fixed order |
| **Agreement** | `engine/agreement.ts` | The values in force (a team's, or "My way of working"), the check before publishing, the changes in words, the history from commits | Core, team space, GitLab port | — |
| **Dispatcher** | `engine/dispatcher.ts` | One pass a minute: withdraw what is no longer true, then show what is due, under the rules of [UC-09](../use-cases.md#uc-09-remind-and-escalate). Writes the inbox | Board, sync, store, `ChromeApi.notifications` | Be bypassed: no other file creates a notification |
| **Badge** | `engine/badge.ts` | The icon's number, colour, tooltip and alert frames | `ChromeApi.action` | — |
| **Local API** | `engine/service.ts` | `handle(deps, Message)`: Setup, every action of a member, settings, the team space's screens; builds the `Snapshot`; `refreshSurfaces` after every change | Everything above | Trust a view: every action is checked against the actions the evaluator allows, and against rule 17 |
| **Notification click** | `engine/note_click.ts` | What a click on a notification or its button does, the same for both hosts | A `NoteSurface` it is given | — |
| **Claude client** (Chrome only) | `engine/claude.ts`, `claude/client.ts`, `claude/protocol.ts` | Keeps the connection, asks the bridge, refuses an address that is not this computer | `fetch` it is given, `ChromeApi.storage` | Import the GitLab port, the team space, sync or the local API |

## 3. Inside the pages and the content script

| Component | Files | Container | Does | Depends on |
|---|---|---|---|---|
| **Transport** | `ui/transport.ts` | Every page | The interface `ViewHost` and Chrome's implementation of it; `setHost` for another host | `chrome.runtime`, `tabs`, `windows`, `sidePanel`, `storage.onChanged`, `permissions` |
| **App controller** | `ui/app/app.ts`, `types.ts` | Side panel, full view, VS Code view | Holds the UI state (route, scope, open row, sheet, filter, undo) in memory; sends actions; keys; asks again every 30 seconds | Transport |
| **Screens** | `ui/app/screens.ts`, `home.ts`, `inbox.ts`, `tree.ts`, `sheets.ts`, `agreement.ts`, `claude.ts`, `setup.ts` | The same | A screen is a function of the `Snapshot` and the UI state that returns DOM | `ui/dom.ts`, `row.ts`, `menu.ts`, `life.ts`, `icons.ts`, `host.ts`; `engine/queue.ts`, `tree.ts` |
| **Row and parts** | `ui/row.ts`, `dom.ts`, `menu.ts`, `life.ts`, `icons.ts` | Every page | The MR row, its details and "More"; pills; the line of stages; drawn icons; `mount`, the redraw that keeps scroll, focus and caret | — |
| **Host words** | `ui/host.ts` | Every page | "this browser" or "this VS Code", by `Snapshot.host` | — |
| **Popup** | `ui/popup/popup.ts`, `view.ts` | Popup | Setup's three steps and the glance | Transport; `content/detect.ts`; `chrome.scripting`, `permissions` |
| **Page detection** | `content/detect.ts` | Run in the page by the popup; in the content script | Whether a page is GitLab or Jira, by what it states about itself, and its base address | Nothing: it is sent to the page as source |
| **Content script** | `content/content.ts` | Content script | Reports the MR of the page; hosts the pill | `gitlab/gitlab_url.ts` |
| **Pill** | `content/pill.ts` | Content script; its words also in the VS Code host | The pill's words and the card | `words.ts` |
| **Write bridge** | `content/bridge.ts` | Content script | Sends one write from the page with its CSRF token, after the guard | `gitlab/guard.ts` |

## 4. Inside Balto for VS Code

| Component | Files | Does | Depends on |
|---|---|---|---|
| **Shell** | `vscode/extension.ts`, `shell.ts` | The only file that imports `vscode`: the views, the status bar items, the commands, the quick pick, the one line that shows a notification. Implements the interface `Shell` | VS Code's API |
| **Host** | `vscode/host.ts` | Builds the engine's `Deps`; runs the timers; answers the view's messages; handles notification clicks; finds the address; names the MR of the branch | Engine, GitLab port, `Shell`, the file store, the lock |
| **Platform** | `vscode/platform.ts` | Implements `ChromeApi` over the shell and the file store: storage is files, a notification is a VS Code notification, the badge is the status bar; what only Chrome has does nothing | `Shell`, file store |
| **File store and lock** | `vscode/file_store.ts`, `lock.ts` | One file per key, written whole and swapped in; a change notice; one handler at a time across windows | Node's file system |
| **Direct HTTP** | `vscode/http.ts` | Implements `GitLabHttp` with no cookie; adds GitLab's `PRIVATE-TOKEN` header only when the host gives it a token for this origin (UC-36 A5) | `fetch` and the token getter it is given |
| **Address and branch** | `vscode/detect.ts`, `branch.ts` | Where the GitLab address may be; the branch that is checked out | Node's file system, read only |
| **Page** | `vscode/page.ts`, `protocol.ts` | The webview's markup and content security policy; the messages between view and host | — |
| **View host** | `vscode/webview/install.ts`, `main.ts` | Implements `ViewHost` over `postMessage`, then starts the shared screens | `ui/transport.ts`, `ui/app/app.ts` |

### The bridge to Claude Code

The bridge is part of the VS Code extension host. It is apart from everything that knows GitLab: nothing of it imports the GitLab port, the team space, the content script, sync or the local API, and nothing of those knows it.

| Component | File | Does |
|---|---|---|
| **Share** | `vscode/claude/share.ts` | The two commands and the status bar item "Claude for Chrome". Starts listening on the member's command, and again when a window opens once sharing was set up. A second window leaves the port to the first. Ending the sharing stops every turn |
| **Server** | `vscode/claude/server.ts` | The only file that listens: `127.0.0.1`, the kept port, else 47616, else a free one. A body is capped at 500 000 bytes |
| **Bridge** | `vscode/claude/bridge.ts` | Three checks before anything is done, then the routes: `hello`, `sessions`, `events`, `transcript`, `prompt`, `stop`, `new`, `copy`, `open`, `close` |
| **Pairing** | `vscode/claude/pairing.ts` | Keeps the SHA-256 hash of the connection code and the port in `bridge.json`; compares in constant time |
| **Conversations** | `vscode/claude/conversation.ts` | `createSessions`: up to eight conversations, listed with those where Claude is working first; add, close, stop all. `createConversation`: one conversation as numbered events in memory, the last 5000, with its Claude Code session, its title and one turn at a time. A reader is held up to 15 seconds and is woken when any conversation starts or ends a turn |
| **Run** | `vscode/claude/run.ts` | The only file that starts a process: one `claude -p …` per turn, the prompt on its input; stop is an interrupt, then a kill after 4 seconds |
| **Elsewhere** | `vscode/claude/elsewhere.ts` | UC-37 A11: the Claude Code sessions open on the machine, from Claude Code's file for each process that runs; their title from the end of their record; what one said lately, as events; where one works, for a copy |
| **Project** | `vscode/claude/project.ts` | The git repository's name (its `origin`, else its folder) and the branch checked out, read from `.git`, also for a worktree; kept 5 seconds per folder |
| **Claude files** | `vscode/claude/claude_files.ts` | Node's reading of Claude Code's folder and of git's files: list, a small file, the end of a big one. Writes nothing |
| **Stream** | `vscode/claude/stream.ts` | Claude Code's `stream-json` lines as events: text, a tool with what it was used on, a refusal, the end. Drops thinking and tool results |

The three checks, in order: the request's `Host` is this computer (`127.0.0.1`, `localhost` or `[::1]`); its `Origin` is absent or a Chrome extension's, and it is not a preflight; its `Authorization: Bearer` is the connection code. A request with no `Origin` passes the second check, so a local program that holds the code can use the bridge, as it could use Claude Code itself.

## 5. Seams

A seam is where one side can be replaced without the other noticing. Each has one definition.

| Seam | Defined in | Implemented by | Consumed by | In tests |
|---|---|---|---|---|
| **`ChromeApi`**: the part of the host platform the engine uses (storage, alarms, notifications, the badge, tabs, permissions, scripting, the side panel) | `engine/chrome.ts` | The global `chrome`, handed over in `engine/index.ts`; `vscode/platform.ts` | Every engine module, as `Deps.chrome` | `test/fake_chrome.ts` |
| **`Deps`**: what a host hands the engine: `chrome`, `now()`, `gitlab(settings)`, `pulse?`, `host?` | `engine/sync.ts` | `engine/index.ts`; `vscode/host.ts` | `handle`, `syncMine`, `syncTeam`, `dispatch`, `refreshSurfaces` | `test/harness.ts`, `test/vscode_harness.ts` |
| **`GitLabHttp`**: how a request reaches GitLab: `get(path)`, `send(method, path, body)` | `gitlab/port.ts` | `engine/http.ts` (session or token; writes through a GitLab tab); `vscode/http.ts` (no credential) | `gitlab/api.ts` only | `modelHttp` of `test/gitlab_model.ts`, a small GitLab in memory |
| **`GitLabPort`**: what Balto can ask of GitLab, in Balto's own types | `gitlab/port.ts` | `gitlab/api.ts` only | Team space, sync, local API, agreement, the VS Code host | Through `GitLabHttp` |
| **`MrObservation`**: one MR as GitLab described it, the only shape in which GitLab data enters the core | `core/timeline/types.ts` | Produced by `gitlab/rest_reader.ts` | Evaluator, core | Fixtures in `test/fixtures/gitlab-latest/` |
| **`Message` → `Answer`**, with **`Snapshot`**: the local API | `engine/service.ts` | `handle` | Every screen, through `ViewHost.send` | The harnesses call `handle` directly |
| **`ViewHost`**: what a screen needs from its host: send, open a page, the full view, the active MR, copy, confirm, allow an address | `ui/transport.ts` | `chromeHost` there; `vscode/webview/install.ts` | Every screen, through the module's functions | jsdom tests set a host |
| **`FromView` ↔ `ToView`** | `vscode/protocol.ts` | `vscode/host.ts`; `vscode/webview/install.ts` | — | `test/vscode_harness.ts` |
| **`Shell`**: what the host needs from VS Code | `vscode/shell.ts` | `vscode/extension.ts` | `vscode/host.ts`, `platform.ts`, `claude/share.ts` | `fakeShell`, a recorder of what VS Code would show |
| **`NoteSurface`**: open an MR, open the panel, open Home | `engine/note_click.ts` | `engine/index.ts`; `vscode/host.ts` | `noteClicked` | The harnesses |
| **Page messages** | `engine/index.ts`, `engine/http.ts` | Service worker; `content/content.ts`, `bridge.ts` | — | `content/*.test.ts` |
| **The bridge's HTTP contract** | `claude/protocol.ts` | `vscode/claude/bridge.ts` | `claude/client.ts` | `claude/client.test.ts` runs the client against the real server on a real socket |
| **`Run`**: start one turn of Claude Code | `vscode/claude/conversation.ts` | `vscode/claude/run.ts` | The conversation | `test/fixtures/claude/fake-claude.mjs` |
| **The clock** | `Deps.now`, and `now` as an argument of every pure function | Each host | — | A settable time |

`Snapshot.host`, `'chrome'` or `'vscode'`, is the one thing the screens know about their host. It decides words and which panels of Settings exist. No rule depends on it.

## 6. Dependency rules, and what holds them

```mermaid
flowchart LR
    ui["ui/"] --> engine["engine/<br/>(types; queue.ts, tree.ts)"]
    vscode["vscode/"] --> engine
    vscode --> ui
    content["content/"] --> gitlab
    engine --> core["core/ [pure]"]
    engine --> gitlab["gitlab/"]
    engine --> teamspace["teamspace/"]
    engine --> claude["claude/"]
    teamspace --> gitlab
    gitlab -. "types only" .-> core
```

| # | Rule | Held by |
|---|---|---|
| 1 | `core/` imports only `core/`, and reads no time, randomness, network, storage, DOM or `chrome` | `src/core/purity.test.ts` (two tests); ESLint `no-restricted-imports` for `core/` |
| 2 | Only `src/gitlab/` holds a GitLab API path or builds the address of a GitLab page | ESLint `no-restricted-syntax` on `/api/v4`, `/-/`, `/diffs`, `/pipelines`, `/dashboard/`; `scripts/lint-rules.test.mjs` |
| 3 | Every read is a GET under `/api/v4` that names no code path; every write is one of five shapes | `src/gitlab/guard.test.ts`; `src/content/bridge.test.ts`; e2e "rule 1: nothing Balto sent to GitLab approves, merges, comments or closes" |
| 4 | Only `engine/dispatcher.ts` creates a notification. In VS Code a notification is shown in one line of `extension.ts`, reached only through `platform.ts` | `src/architecture.test.ts` "rule 4: …", "rule 4 in VS Code: …" |
| 5 | Nothing that runs on an alarm names a writer; the alarm listener calls only the sync and `refreshSurfaces` | `src/architecture.test.ts` "E3.4 AC4: nothing that runs on an alarm can change GitLab" |
| 6 | The manifest asks for exactly six permissions, names no fixed host and no content script | `src/architecture.test.ts` "E1.1 AC2: …" |
| 7 | The access token is in no file of `content/` or `ui/`, and in no built page bundle | `src/architecture.test.ts` "rule 20: the token never reaches a web page"; the build check in `build.mjs` |
| 8 | Only `vscode/extension.ts` imports `vscode` | `src/architecture.test.ts` "UC-36: only extension.ts knows VS Code's API, …" |
| 9 | In VS Code the token header is added by `vscode/http.ts` alone, with `credentials: 'omit'`; the secret storage is reached by `extension.ts` alone and read by `host.ts` alone; the view's code reaches neither | `src/architecture.test.ts` "rule 20 in VS Code: …"; the build check (one `PRIVATE-TOKEN` in `extension.js`, none in `media/app.js`) |
| 10 | No GitLab or Jira address is written in the code | `src/architecture.test.ts` "rule 21: …" |
| 11 | A request leaves from eight call sites in six files and nowhere else; no socket, no beacon, no native messaging; `node:http` only in `vscode/claude/server.ts`, `node:child_process` only in `vscode/claude/run.ts` | `src/architecture.test.ts` "no server, in Chrome and in VS Code (UC-36): …" |
| 12 | The bridge is exactly its named files; none imports the GitLab side and the GitLab side does not know it; it listens on `127.0.0.1` only; the code's header is read in one place; `run.ts` passes no flag that widens what Claude Code may do; the service worker takes Claude messages from Balto's own pages only | `src/architecture.test.ts` "UC-37: the bridge to Claude Code is apart from GitLab, …" |
| 13 | The team space's files are closed and name no field that could carry free text | `src/teamspace/schemas.test.ts` |
| 14 | The VS Code view runs only its own script and loads nothing from elsewhere | `src/vscode/view.test.ts` "runs only its own script and loads nothing from elsewhere" |

## 7. Where a boundary is weaker than drawn

These are true of the code today. None breaks a test; each is a place where the next change should be careful.

| Where | What | Why it matters |
|---|---|---|
| `ui/` → `engine/queue.ts`, `engine/tree.ts` | The screens run `byPressing`, `byTicket` and `stageOf` themselves, on the lists of the snapshot | They are pure and the engine's own, so the order is still one rule. But "the views decide nothing" is held by convention here, not by a test |
| `ui/app/sheets.ts` | The view filters and orders the people who can take a review | The engine refuses a wrong choice (rule 17), but the list itself is the view's |
| `ui/row.ts` | The view picks the one next action among those the engine allows | The priority is a rule kept in a view |
| `ui/app/home.ts`, `popup/view.ts` | "Snooze" means "until the last commit choice"; the session is 90 minutes; the popup picks its "My MRs" | Fixed values in views |
| `vscode/host.ts` → `content/pill.ts` | The status bar's words come from the content script's folder | A shared module in a folder named for one container |
| `ui/popup/popup.ts` → `content/detect.ts` | The same | — |
| `words.ts` → `engine/model.ts` | A shared text module takes a type from the engine, and repeats the zone instead of using the core's | A cycle in waiting |
| `engine/` → `core/clock/zone`, `core/calendar/days`, `core/escalation/*`, `core/roster/*` | Deep imports past the folders' `index.ts` | The core's public surface is wider than its indexes say |
| The store | `focus` and `claude` are read and written outside `engine/store.ts` | Two keys have no single owner |
| No rule for `ui/` | Nothing stops a screen from importing an engine module that has effects | Rule 5 has no executable check ([rules](../rules.md)) |
