# C2: Containers

**Question:** which parts of Balto extension-next run or store on their own, how do they talk to each other, and where do they run?

[Architecture overview](README.md) · previous: [C1 system context](c1-system-context.md) · next: [C3 components](c3-components.md)

Balto extension-next is delivered as two extensions built from one source by `build.mjs`. Each is a deployment boundary with its own containers. Nothing of Balto runs anywhere else: there is no server.

```mermaid
flowchart TB
    member(["Member<br/>[Person]"])

    subgraph chrome["Balto for Chrome [Chrome extension, Manifest V3] · on the member's computer"]
        sw["Service worker<br/>[Container: MV3 service worker, TypeScript]<br/>Reads GitLab, derives the board,<br/>reminds, answers the pages.<br/>Keeps nothing in memory"]
        app["Side panel and full view<br/>[Container: extension page]<br/>One bundle, two widths.<br/>Shows the snapshot, sends actions"]
        popup["Popup<br/>[Container: extension page]<br/>Setup, and a glance"]
        cs["Content script<br/>[Container: script in GitLab's page]<br/>The pill; sends a write<br/>with the page's CSRF token"]
        store[("Local store<br/>[Container: chrome.storage.local]<br/>Settings, cache, log,<br/>local hours, focus, connection")]
    end

    subgraph code["Balto for VS Code [VS Code extension] · where the workspace runs, for example a dev container"]
        host["Extension host<br/>[Container: Node.js in VS Code's extension host]<br/>The same engine over VS Code's shell;<br/>the bridge to Claude Code"]
        view["Balto view and full view<br/>[Container: webview]<br/>The same screens.<br/>No network"]
        files[("File store<br/>[Container: JSON files]<br/>One file per key, a lock folder")]
    end

    subgraph gitlab["GitLab [External system, GitLab.com or self-hosted]"]
        api["REST interface<br/>/api/v4"]
        space[("Team space<br/>[A GitLab project, owned by the team]<br/>team.json, members/*.json")]
    end
    claude["Claude Code<br/>[External software]<br/>One process per turn"]
    os["Desktop notifications<br/>[External system]"]

    member --> app
    member --> popup
    member --> cs
    member --> view

    app <-- "Message → Answer with Snapshot<br/>[chrome.runtime messages]" --> sw
    popup <-- "Message → Answer" --> sw
    cs <-- "page:* and act → answer;<br/>balto:changed, balto:gitlab-write" --> sw
    popup -. "Is this page GitLab?<br/>[scripting.executeScript, activeTab]" .-> cs
    sw <--> store
    app -. "redraws on storage.onChanged" .-> store

    view <-- "FromView ↔ ToView<br/>[postMessage]" --> host
    host <--> files

    sw -- "GET, with the member's session<br/>or an access token [HTTPS]" --> api
    cs -- "POST, PUT after a click,<br/>with the page's CSRF token [HTTPS, same origin]" --> api
    host -- "GET; POST, PUT after a click.<br/>No cookie; the member's token only<br/>where GitLab asks for a sign-in [HTTPS]" --> api
    api --- space

    sw -- "chrome.notifications,<br/>badge and icon" --> os
    sw -- "Prompts, events<br/>[HTTP on 127.0.0.1, Bearer code]" --> host
    host -- "Starts, writes the prompt to its input,<br/>reads its lines [child process]" --> claude
```

## Containers

### Balto for Chrome

| Container | Built as | Runs | Does | Never |
|---|---|---|---|---|
| **Service worker** | `dist/engine/index.js` | In Chrome, started by an alarm, a message or a click; stopped by Chrome when idle | Reads GitLab on three alarms (my MRs every 2 minutes, the team every 5, reminders every minute). Derives the board from the cache. Is the only code that shows a notification. Answers every page through one message handler, one handler at a time. Talks to the bridge for the Claude tab | Keep state in memory between events. Write to GitLab from an alarm |
| **Side panel and full view** | `dist/ui/app.html`, `ui/app.js`, `ui/balto.css` | Chrome's side panel, and a tab at `ui/app.html?view=full` | Draws the screens from one `Snapshot`; sends `Message`s; asks again every 30 seconds and when storage changes | Read or write storage. Call GitLab. Decide a rule |
| **Popup** | `dist/ui/popup/popup.html`, `popup.js` | Under the toolbar icon | Setup: recognises the GitLab page under the icon and asks Chrome for access to exactly that address. Afterwards a glance | Hold a sheet or a field |
| **Content script** | `dist/content/content.js` | In GitLab's pages on the allowed address, in an isolated world. Registered at run time, `document_idle`; the manifest declares none | Tells the service worker which MR the page shows; draws the pill in a shadow root; sends a write the service worker hands it, from the page, with the page's CSRF token, after checking it against the guard again | See the access token or the store. Read the page beyond its address and its CSRF token |
| **Local store** | `chrome.storage.local`, access level `TRUSTED_CONTEXTS` | In the browser profile | Keeps six keys: `settings`, `cache`, `log`, `local`, `focus`, `claude` ([C4, section 6](c4-code.md#6-what-is-kept-on-the-host)) | Hold anything that is not rebuilt from GitLab or decided by this member. Be readable from a content script |

**Permissions** (`manifest.json`, held by a test): `storage`, `alarms`, `notifications`, `sidePanel`, `scripting`, `activeTab`. No `host_permissions` and no `content_scripts`. `optional_host_permissions` are `https://*/*` and `http://*/*`, so that Chrome can be asked at run time for one address: the member's GitLab, and for the Claude tab `http://127.0.0.1/*`.

### Balto for VS Code

| Container | Built as | Runs | Does | Never |
|---|---|---|---|---|
| **Extension host** | `dist-vscode/extension.js` (CommonJS, Node 18, `vscode` left external) | In VS Code's extension host, where the workspace is (`extensionKind: workspace`), from `onStartupFinished`. Not in an untrusted or a virtual workspace | Runs the same engine behind the same port. Finds the GitLab address. Calls GitLab with no credential. Shows the status bar items, the quick pick and VS Code's notifications. After the member's command, listens on `127.0.0.1` and runs Claude Code | Hold a token, or have code that could put one on a request. Run `git`. Read a workspace file other than `.git`'s `HEAD`, `config`, `commondir` and pointer |
| **Balto view and full view** | `dist-vscode/media/app.js`, `balto.css`, `vscode.css` | A webview view in the side bar (`balto.view`) and a webview panel in an editor tab (`balto.full`) | The same screens as Chrome, over a different `ViewHost` | Connect anywhere: its content security policy is `default-src 'none'` with its own script by nonce and no `connect-src` |
| **File store** | — | `globalStorageUri` of the extension, or the folder named by `balto.dataFolder` | One JSON file per key: `settings`, `cache`, `log`, `local`, `focus`, `alarms`, `bridge`; and a folder `lock/` that exists while one window writes. Each file is written whole to a temporary file and renamed | Hold a token. Hold the connection code in clear (`bridge.json` has its hash) |

The manifest (`vscode/package.json`, held by a test) contributes one view container, one webview view, nine commands and two settings, `balto.gitlabUrl` and `balto.dataFolder`, both empty by default.

### In GitLab

| Container | What | Owned by |
|---|---|---|
| **Team space** | A private GitLab project at the path `balto-team`, carrying the topic `balto-team`. `team.json` on the default branch: the agreement, the tracked projects, the holidays, the Jira address. `members/<username>.json` on the branch `members`: each member's hours, time off, availability, commitments and "wrong person" entries. The agreement's history is the commit history of `team.json` | The team. Balto reads and writes it only through GitLab's REST interface, as the member |

The team space is the only place where two members' Baltos meet. It is drawn inside GitLab because GitLab runs it, stores it and decides who may read and write it.

## How the containers talk

Every connection, with the contract that defines it. Nothing else connects.

| # | From → to | Carries | Contract | Trust check |
|---|---|---|---|---|
| 1 | Pages → service worker | `Message` → `Answer`, which always carries a fresh `Snapshot` | `src/engine/service.ts` | The sender must be this extension, from a `chrome-extension://` page of it |
| 2 | Pages → service worker | `ClaudeMessage` → `ClaudeAnswer` | `src/engine/claude.ts` | From Balto's own pages only, never a content script |
| 3 | Content script → service worker | `page:mr`, `page:view`, `page:sidepanel`, and `act` for five acts only: `set_reviewer`, `take`, `reassign`, `dismiss`, `restore` | `src/engine/index.ts` (`PAGE_MESSAGES`, `PAGE_ACTS`) | Everything else from a page is ignored |
| 4 | Service worker → content script | `balto:changed`; `balto:gitlab-write` with a method, a path and a body | `BridgeRequest`, `BridgeAnswer` in `src/engine/http.ts` | The content script checks the write against the guard again before sending it |
| 5 | Popup → the page under the icon | One function, `detectInstallation`, run in the page | `src/content/detect.ts` | `activeTab`: only after the member's click on the icon |
| 6 | Service worker → GitLab | `GET /api/v4/…`, with the session cookie, or with `PRIVATE-TOKEN` and no cookie | `GitLabHttp` in `src/gitlab/port.ts` | The read guard; host access to that address |
| 7 | Content script → GitLab | `POST` or `PUT /api/v4/…`, same origin, `X-CSRF-Token` | The five write shapes of `src/gitlab/guard.ts` | The write guard, twice |
| 8 | Service worker → the operating system | `chrome.notifications`, the badge and the icon | `ChromeApi` in `src/engine/chrome.ts` | Only `dispatcher.ts` creates a notification |
| 9 | View → extension host, and back | `FromView`: `call`, `open`, `full`, `panel`, `copy`, `confirm`, `branch`. `ToView`: `answer`, `done`, `changed`, `branch`, `go` | `src/vscode/protocol.ts` | A closed list. `open` passes only `http` and `https`. A `settings` message that carries a token is refused |
| 10 | Extension host → GitLab | The same requests as 6 and 7, `credentials: 'omit'`, `Accept`, and `Content-Type` on a write. Given up after 20 seconds | `GitLabHttp` | The same guard |
| 11 | Extension host ↔ file store | One file per key; a change notice to other windows | `FileStore` in `src/vscode/file_store.ts` | A lock folder: one handler at a time across windows |
| 12 | Service worker → extension host | `GET /v1/hello`, `/v1/sessions`, `/v1/events`, `/v1/transcript`; `POST /v1/prompt`, `/v1/stop`, `/v1/new`, `/v1/copy`, `/v1/open`, `/v1/close`; each but `hello`, `sessions` and `new` names a conversation or a session open elsewhere. Over HTTP on the loopback address | `src/claude/protocol.ts`, version 3; Chrome connects to 2 and up | Three checks before anything is done: the request names this computer, it does not come from a web page, it carries the connection code |
| 13 | Extension host → Claude Code | A process per turn, so one for each conversation where Claude is working, eight at most: arguments, the prompt on its input, its `stream-json` lines back. A copy of a session open elsewhere begins with `--resume <it> --fork-session --session-id <own>` | `Run` in `src/vscode/claude/conversation.ts` | No flag that widens what Claude Code may do |
| 13b | Extension host → Claude Code's files and git's | Read only: `sessions/*.json` and the end of `projects/*/<session>.jsonl` in Claude Code's folder; `.git/HEAD`, `config`, `commondir` | `ElsewhereFiles` in `src/vscode/claude/elsewhere.ts`, `ReadText` in `project.ts` | Nothing is written; a test bans writing in every file of the bridge |
| 14 | Either host → the member's browser | A GitLab or Jira page to open | `ViewHost.openInGitLab` | The address was built in `src/gitlab/links.ts` |

## Runtime flows

### A read becomes a reminder (Chrome)

```mermaid
sequenceDiagram
    participant A as Chrome alarms
    participant SW as Service worker
    participant S as Local store
    participant G as GitLab
    participant OS as Desktop

    A->>SW: alarm "mine" (every 2 min)
    SW->>S: load settings, cache, log
    SW->>G: GET /user, GET /merge_requests (reviewer, author)
    SW->>G: GET the MRs whose updated_at changed
    SW->>S: save cache
    Note over SW: Evaluate: holder, clock, level,<br/>actions, planned reminders
    SW->>OS: badge and icon
    A->>SW: alarm "dispatch" (every min)
    SW->>S: load
    Note over SW: A moment is due and not held
    SW->>G: GET that MR again, if read more than 60 s ago
    Note over SW: Still planned, and the read worked?<br/>Otherwise nothing is shown.<br/>Over the cap: the Inbox only
    SW->>OS: notifications.create
    SW->>S: save log: done, on screen, inbox
```

The service worker may be stopped between any two of these steps. Nothing is lost, because each alarm starts from the store.

### A click sets the reviewer (Chrome, with the session)

```mermaid
sequenceDiagram
    actor M as Author
    participant P as Side panel
    participant SW as Service worker
    participant CS as Content script
    participant G as GitLab

    M->>P: "Set Ben as reviewer"
    P->>SW: Message act: set_reviewer
    Note over SW: The action is allowed for this member?<br/>Ben is not off today? (rule 17)
    Note over SW: Guard: PUT …/merge_requests/:iid<br/>with reviewer_ids only
    SW->>CS: balto:gitlab-write (a GitLab tab, opened in the background if none)
    Note over CS: Guard again
    CS->>G: PUT, same origin, X-CSRF-Token
    G-->>CS: 200, or a refusal in GitLab's words
    CS-->>SW: the answer
    SW->>G: GET the MR again
    SW-->>P: Answer with the new Snapshot
    P-->>M: The row changes now, not before
```

With an access token the service worker sends the write itself. In VS Code the extension host sends it, with no page in between.

### Saving for the team

```mermaid
sequenceDiagram
    actor M as Member
    participant E as Engine
    participant G as GitLab (team space)

    M->>E: Save hours, time off, a commitment
    E->>G: GET members/teo.json on "members"
    Note over E: Change the file, drop entries that are over,<br/>check it against the closed schema
    E->>G: PUT the file with last_commit_id
    alt Someone wrote it meanwhile
        G-->>E: conflict
        E->>G: read again, change again, PUT once more
    end
    E-->>M: "Saved for your team"
    Note over G: Every teammate's Balto reads it<br/>within 5 minutes
```

`team.json` is written the same way, by an admin, on the default branch. GitLab's branch protection, not Balto, is what stops a Developer.

### Several VS Code windows

Each window is its own extension host on the same file store.

1. Every window looks every 30 seconds.
2. It takes the lock (`lock/`), reads `alarms.json`, and runs only what is due: "read my MRs" after 2 minutes, "read the team" after 5, "remind" after 1, each counted from when it last ran **in any window**.
3. It writes the new times and lets go. A window that stopped while holding the lock is passed over after 20 seconds.
4. The other windows hear the change of the files and redraw.

So GitLab is read once, and a reminder is shown once, in the window that ran it.

### A prompt to Claude Code

```mermaid
sequenceDiagram
    actor M as Member
    participant T as Claude tab (Chrome)
    participant SW as Service worker
    participant B as Bridge (VS Code extension host)
    participant C as Claude Code

    M->>T: prompt, in the conversation that is shown
    T->>SW: claude:prompt {session, text}
    SW->>B: POST /v1/prompt (Bearer code)
    Note over B: Names this computer? Not a web page?<br/>The code is right? Is there such a conversation?
    B->>C: start "claude -p …", prompt on its input
    loop while the tab is open
        T->>SW: claude:events {session, from n, wait}
        SW->>B: GET /v1/events?session=…&from=n&wait=1 (held up to 15 s)
        C-->>B: lines of stream-json
        B-->>SW: numbered events of that conversation,<br/>and the list of all conversations
        SW-->>T: events, sessions
    end
```

The conversations live in the bridge, in memory, eight at most, each with its own Claude Code session and its own numbered events. Chrome asks for "the events of this conversation from number *n*", so the side panel can be closed and opened, and the service worker never holds a request longer than Chrome lets it live.

**How the tab knows where Claude is working.** Every answer to `events` carries the list of conversations, each with `running`. The bridge answers a waiting reader not only on a new event of its own conversation, but also whenever any conversation starts or ends a turn, is added or is closed. So one held request keeps the whole list current. With no conversation at all, the tab asks for the list every 3 seconds.

## Deployment

| | Balto for Chrome | Balto for VS Code |
|---|---|---|
| **Built by** | `node extension-next/build.mjs` → `extension-next/dist/` | The same command → `extension-next/dist-vscode/` and `balto-vscode.vsix` |
| **Installed by** | "Load unpacked" on `dist/`. A store listing or a forced install by policy is open (N6) | `code --install-extension balto-vscode.vsix`, where the workspace runs ([guide](../guides/install-vscode.md)) |
| **Runs on** | The member's computer, in Chrome 120 or newer and its relatives (Edge, Brave, Arc) | The machine or dev container of the workspace, VS Code 1.90 or newer |
| **Needs** | A sign-in to the team's GitLab in that browser (GitLab.com or the company's own) | A workspace that reaches GitLab without a sign-in, or a personal access token (GitLab.com, or a GitLab that asks for a sign-in), kept in VS Code's secret storage |
| **Persists in** | The browser profile | The extension's folder; inside a dev container unless `balto.dataFolder` names a mounted folder |
| **Updates** | Build and reload | Build and install again |
| **To operate** | Nothing | Nothing |

There is no environment to deploy to, no secret to provision and no data to back up: what matters is in GitLab.

A third output, `dist-e2e/`, is the Chrome extension built with `BALTO_E2E_HOST` for the end-to-end tests: it alone names host permissions, for the stub GitLab and this computer.

## Failure behaviour

| What fails | What the member sees | What Balto does |
|---|---|---|
| The host is closed | Nothing | Nothing, until it runs again. A review asked for meanwhile is told at the next read |
| Chrome stops the service worker | Nothing | The next alarm starts from the store |
| GitLab cannot be reached, or answers 429 or 5xx | "GitLab cannot be reached. Showing what was read 25 min ago." | Keeps the cache, holds reminders |
| The member is signed out of GitLab | Setup's "sign in" state; the icon opens the popup | Reads nothing |
| GitLab's answer lacks a field | "Reader out of date", with the version | Keeps what it had; guesses nothing |
| The team space cannot be read | "… cannot be read. Showing only your MRs." | Shows the member's own MRs with the last agreement it read |
| A file of the team space breaks its schema | The file is named | Ignores that file |
| A write is refused | GitLab's own words, on the row or in the sheet | Changes nothing |
| A write to a file is stale | Nothing, once; then GitLab's words | Reads again and tries once more |
| No GitLab tab for a write (Chrome, no token) | Nothing, usually | Opens a tab in the background, sends the write, closes it. After 10 seconds without one: "Open GitLab, then try again." |
| Chrome or the system blocks notifications | Settings says so, and how to allow them | The icon's number and the Inbox keep working |
| A dev container is rebuilt | The team is asked again; what was snoozed or dismissed returns | Finds the address again; reads GitLab again |
| A VS Code window stops while it holds the lock | Nothing | Another window passes it over after 20 seconds |
| VS Code stops answering the Claude tab | "… does not answer", with "Try again" and "Connect with a new code" | Keeps the code until the member disconnects |
