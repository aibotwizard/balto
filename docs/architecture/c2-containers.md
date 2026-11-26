# C2: Containers

**Question:** which deployable parts make up Balto, and how do they communicate?

Previous: [C1 system context](c1-system-context.md) · next: [C3 components](c3-components.md)

A container here is something that runs or stores data on its own: an app, a service, a database. Technology choices marked proposed in the [decisions table](README.md#architecture-decisions) are shown as chosen. Since 26 November 2026 Balto is one self-hosted Go program with one SQLite file (decisions D32 to D42); the port is tracked in [ROADMAP.md](../../ROADMAP.md).

```mermaid
flowchart TB
    member["Team member<br/>[Person]<br/>Author, reviewer or admin"]
    otherapp["External application<br/>[Software]<br/>Script or agent with a member's token"]
    proxy["Reverse proxy<br/>[Caddy or Nginx, the company's]<br/>HTTPS, X-Forwarded-For"]

    subgraph balto["Balto [Software system]"]
        web["Web app<br/>[Container: React single-page application in TypeScript]<br/>All screens on computer and phone, installable.<br/>Keeps the device's teams and member tokens"]
        ext["Browser extension<br/>[Container: Chrome extension, TypeScript]<br/>Reads MR metadata from GitLab pages,<br/>sends observations, shows a panel on MR pages"]
        server["balto<br/>[Container: one Go binary]<br/>App API (member token), public API (API token),<br/>the embedded web app's files, avatars.<br/>Worker goroutine: grace periods, reminders,<br/>requests for a fresh look, dispatch"]
        db[("balto.db<br/>[Container: one SQLite file, WAL]<br/>JSON documents: observations, teams, members,<br/>projects, calendar, review plans, tokens,<br/>agreement, reminders, audit log")]
    end

    gitlab["GitLab<br/>[External system]"]
    jira["Jira<br/>[External system]"]
    chat["Chat tool<br/>[External system, planned]"]
    pushsvc["Browser push services<br/>[External system, planned]<br/>Apple, Google, Mozilla"]

    member --> web
    member --> ext
    web -- "HTTPS, JSON, polling<br/>[Bearer member token]" --> proxy
    ext -- "HTTPS, JSON<br/>[Bearer API token]" --> proxy
    otherapp -- "HTTPS, JSON<br/>[Bearer API token]" --> proxy
    proxy -- "HTTP to 127.0.0.1:5005" --> server
    ext -. "Reads pages in the member's browser,<br/>with the member's own session" .-> gitlab
    ext -. "Reads ticket pages<br/>in the member's browser" .-> jira
    server -- "database/sql,<br/>modernc.org/sqlite" --> db
    server -- "Chat API" --> chat
    server -- "Web Push" --> pushsvc
    pushsvc -- "Push" --> web
```

`balto` has no arrow to GitLab, Jira, a mail relay or an identity provider. That is the design: the extension is the only part of Balto that touches GitLab and Jira, and it does so inside the member's browser. The arrows to chat and push are the notification channels of T1.11, not built yet; until then a notification is stored and waits for the inbox.

## Containers

| Container | Technology | Responsibility | Talks to |
|---|---|---|---|
| **Web app** | React single-page application in TypeScript, built by Vite, installable (a progressive web app). Its files are embedded in `balto`. | Every screen, on a computer and on a phone, in a layout that adapts to the width: the start page with the teams on this device, creating and joining a team, setup, the working agreement, settings with the team link and API tokens, Insights. It keeps the device list in `localStorage`: each team's name, the member's name and picture, the member token and the join link. It sends the active team's member token as `Authorization: Bearer bm_…`. Its service worker caches the app and, from T1.11, receives push notifications and opens the action screen on a tap. The screens are in the [UI and UX specification](../ux/README.md). | `balto`, browser push services |
| **Browser extension** | Chrome extension (Manifest V3), TypeScript | Runs only on the base addresses of the company's self-hosted GitLab and Jira, which the admin types or takes from the current page, and talks to the Balto address its member sets. Reads the open MRs of tracked projects and the state of each MR page, listens for clicks such as "Mark as ready", and sends observations to the public API. Shows a Balto panel on MR pages where the lead chooses the reviewer. Holds the member's API token. | `balto`; GitLab and Jira pages in the browser |
| **`balto`** | One Go 1.25 binary, standard library plus `modernc.org/sqlite`, built with `CGO_ENABLED=0` | `balto serve` runs everything. **The HTTP server** serves the public API (`/api/v1`) that the extension and other applications call with an API token, the app API (`/api/app`) that the web app calls with a member token, `GET /api/health`, the members' pictures (`/avatars/<id>`), and the web app's files with a single-page fallback. It checks every request body against the contract, checks and stores observations, answers "changes since" for open screens, creates teams, lets people join through the link, issues member tokens, device links and API tokens, and runs user actions that need an immediate answer, such as reassign. **The worker**, a goroutine in the same process, runs everything that happens on a clock: naming the reviewer after the grace period, the reminder ladder, requests for a fresh look, and the dispatcher, the only sender of notifications. `balto migrate` and `balto backup <file>` work on the same file. | `balto.db`; from T1.11, chat and browser push services |
| **`balto.db`** | One SQLite file in the data folder, WAL mode, opened only by `balto` | Stores every record as a JSON document in one table, with the team extracted into an indexed column: observations unchanged, merge requests, teams, members and allocations, the hashes of member tokens, device links and API tokens, pictures, the calendar, review plans, agreement versions, reminders and notifications, the audit log, and the worker's lease. Observations and audit entries cannot be changed or deleted: triggers refuse it. The schema is in [C4](c4-code.md). | — |

The web app is one codebase that runs in the browser on computers and phones, and can be installed on both. There is no native app. `balto` is one Go codebase in one binary. The browser extension is a third, small codebase that shares the API contract.

### Why one binary and one SQLite file

Balto runs on the company's own server ([constitution article 24](../constitution.md)). One person must be able to install it, back it up and upgrade it.

| | One Go binary with SQLite | A server process with a separate database server |
|---|---|---|
| Install | Copy one file, start it with a data folder | Install, configure and secure two services |
| Backup | `balto backup <file>` copies the database while it runs | A dump tool and its schedule |
| Upgrade | Replace the binary; migrations run at start | Two upgrade paths |
| Memory | Under 50 MB idle | Hundreds of MB |
| Cost to the design | One writer at a time, one machine. Enough for a few teams. | — |

The API and the worker share the same application code, in one process, and meet in the same store. Every write runs in one transaction with `BEGIN IMMEDIATE`, so concurrent requests are serialised without `SQLITE_BUSY` errors.

### Why the data is JSON documents

The Firebase version kept documents in Firestore behind a small `Store` port (get, query with filters, create, set, update, delete, transaction), used in about 60 places. The Go version keeps that port and implements it over one SQLite table, so the code was ported line by line without changing behaviour (go-port plan, decision P1). The team's id is a generated column with an index, so every team's data is found and checked by one index. Typed tables can replace the documents later behind the same port.

### Why a browser extension instead of a server connection

| | Extension in the browser | Server connected to GitLab and Jira |
|---|---|---|
| Credentials | None on the server. The extension uses the member's own signed-in session. | A service account and tokens on the server |
| Setup | Each member installs the extension and creates a token | An admin with Maintainer rights registers webhooks |
| What Balto can see | What its members can see | What the service account can see |
| Freshness | As fresh as the last browser that looked. Needs a running Chrome. | Seconds, at any hour |
| Fragility | The reader must follow GitLab's pages across versions | The webhook and API contracts are stable |

The team chose the extension. The design accepts the freshness limit by showing "last seen" on every MR and by holding reminders until a browser has confirmed the state. Because all MR data enters through the public API, a server-side connector could later be added as one more API caller without changing anything else. On an internal server Balto could reach GitLab; whether it should is open decision O6 in [ROADMAP.md](../../ROADMAP.md), and needs an amendment of constitution article 4.

### Why user actions run in the request

When an author taps "Reassign", they need to see the result at once. So the API applies user actions directly, inside the request. Everything scheduled runs in the worker. Both use the same code in `internal/app`, so the rules and the audit trail are identical.

In the flows below, "API" and "Worker" are the two parts of `balto`.

## Runtime flows

### An observation becomes a notification

```mermaid
sequenceDiagram
    actor Dev as Member
    participant GitLab
    participant Ext as Browser extension
    participant API as balto: API
    participant DB as balto.db
    participant Worker as balto: worker
    participant Push as Push and chat
    participant App as Web app

    Dev->>GitLab: Click "Mark as ready"
    Ext->>GitLab: Wait for the change, read the MR
    Ext->>API: POST observation with API token
    API->>DB: Check token and project, store the observation, derive the MR's state
    API-->>Ext: Accepted, with what Balto now shows for this MR
    API->>Worker: Wake up
    Worker->>DB: Take the lease, find what is due
    Worker->>DB: Schedule or cancel reminders
    Worker->>Push: Notify the new holder, if due now
    App->>API: Next poll: changes since its last version
    API-->>App: The changed MR
```

The click only triggers the read. What the extension sends is what GitLab shows afterwards, never what the click was meant to do.

### The MR overview keeps Balto in step

```mermaid
sequenceDiagram
    actor Dev as Member
    participant GitLab
    participant Ext as Browser extension
    participant API as balto: API
    participant DB as balto.db

    Dev->>GitLab: Open the project's MR overview
    Ext->>GitLab: Read all open MRs of the project
    Ext->>API: POST snapshot, marked complete
    API->>DB: Create unknown MRs, update known ones
    API->>DB: Find MRs held as open that are missing from the snapshot
    API-->>Ext: Please look at these: !118, !121
    Ext->>GitLab: Read each one
    Ext->>API: POST observations: merged, closed
```

### A reminder fires

```mermaid
sequenceDiagram
    participant Worker as balto: worker
    participant DB as balto.db
    participant API as balto: API
    participant Ext as Any connected extension
    participant GitLab
    participant Push as Push and chat

    Worker->>DB: Reminder is due
    Worker->>DB: When was the MR last seen?
    alt Seen within the last few minutes
        Worker->>DB: Check the holder's daily cap and working hours
        Worker->>Push: Send one reminder to the holder
    else Older
        Worker->>DB: Add the MR to the list of fresh looks wanted
        Ext->>API: Anything to look at? (about once a minute)
        API-->>Ext: MR !124
        Ext->>GitLab: Read the MR in the background
        Ext->>API: POST observation
        alt Holder changed, or recent activity, or MR closed
            Worker->>DB: Cancel the reminder
        else Still waiting on the same holder
            Worker->>Push: Send one reminder to the holder
        end
    end
    Note over Worker,DB: No answer within 30 minutes: the reminder is held,<br/>and the MR shows how old its state is
```

### A developer joins through the team's link

```mermaid
sequenceDiagram
    actor Admin as A member
    participant Chat as Team chat
    actor Dev as Developer
    participant App as Web app
    participant API as balto: API
    participant DB as balto.db
    participant Ext as Browser extension

    Admin->>Chat: Paste the join link from Settings
    Dev->>App: Open /join/<team>#<secret>
    Note over App: The secret stays in the browser:<br/>the part after # is never sent in the address
    App->>API: POST /api/app/join/preview {team, secret}
    API->>API: Count the request per network address
    API->>DB: Compare the secret's hash with the team's
    alt Wrong team, wrong or rotated secret
        API-->>App: 404 link_invalid, the same for all three
    else The current link
        API-->>App: The team's name and member count
        Dev->>App: First name, last name, optional picture
        App->>API: POST /api/app/join {team, secret, names, picture}
        API->>DB: In one transaction: check the name is free,<br/>create the member, allocate all projects,<br/>store the picture and the member token's hash
        API-->>App: The member, the member token (bm_…), the join link
        App->>App: Add the team to the device list
        Dev->>App: Create an API token in Settings
        Dev->>Ext: Type Balto's address, paste the token
        Ext->>API: Who am I? Signed in to GitLab as @dev
        API->>DB: Store the GitLab username with the member
    end
```

Creating a team (UC-18) is one call, `POST /api/app/teams`, that returns the same answer with the new join link. A device link (UC-27 A1) is the same flow with `POST /api/app/device`: it gives the existing member a new member token and carries no join link. Every app call afterwards carries the member token; Balto finds the member, and therefore the team, from its hash, and never from anything in the address.

## Deployment

Balto runs on a machine the company operates: a Linux virtual machine or a small container. The [self-hosting guide](../deployment/deployment.md) holds the step-by-step procedure, the configuration, the systemd unit, the container, the proxy examples, backups and upgrades. This section records what the hosting means for the architecture.

```mermaid
flowchart LR
    phones["Phones<br/>web app in the browser<br/>or on the Home Screen"]
    browsers["Browsers on computers<br/>web app and extension"]

    subgraph host["The company's server [Linux VM or container]"]
        proxy["Caddy or Nginx<br/>balto.company.com<br/>TLS certificate, HTTPS"]
        bin["balto serve<br/>--addr 127.0.0.1:5005<br/>--trust-proxy"]
        data[("data folder<br/>balto.db, balto.db-wal,<br/>pepper")]
        backups[("backups<br/>balto backup, daily")]
    end

    pushsvc2["Browser push services<br/>(planned)"]
    chat2["Chat tool<br/>(planned)"]
    dist["Extension distribution<br/>balto-extension.zip from Balto,<br/>or company policy"]
    gl["GitLab"]
    jr["Jira"]

    browsers -- "HTTPS" --> proxy
    phones -- "HTTPS" --> proxy
    proxy -- "HTTP, X-Forwarded-For" --> bin
    bin --> data
    bin -- "VACUUM INTO" --> backups
    bin -.-> pushsvc2
    bin -.-> chat2
    pushsvc2 -.-> phones
    pushsvc2 -.-> browsers
    dist --> browsers
    browsers -. "the member's own session" .-> gl
    browsers -. "the member's own session" .-> jr
```

The server has no arrow to GitLab or Jira. Because `balto` never connects to either (decision D6), it can run anywhere the members' browsers can reach.

### Rules that follow from the host

1. **One process, one file.** `balto serve` is the only process that writes `balto.db`. A second process on the same file is safe for reads, and the worker's lease keeps it from sending twice, but it is not a way to scale.
2. **HTTPS is the proxy's job.** `balto` listens on `127.0.0.1:5005` and speaks plain HTTP to the proxy on the same machine. Started with `--trust-proxy`, it takes the caller's address from the last entry of `X-Forwarded-For`, for the limits per network address (UC-02 E9). Without a proxy it must not be started with `--trust-proxy`.
3. **The base address is set once.** `--base-url` is Balto's address as people open it, for example `https://balto.company.com`. Join links and device links are built from it. Changing it changes every link to come, and every extension must be given the new address (UC-23).
4. **The pepper is a secret outside the database.** `balto` creates `<data>/pepper` with 32 random bytes on first start (or reads `--pepper-file`). Every stored hash of a join secret, a device link, a member token and an API token is keyed with it. A stolen database alone does not let anyone test guesses. Losing the pepper makes every token and every link useless.
5. **Writes are idempotent.** Observations, reminders and notifications carry keys, so a repeated request or a worker run after a crash changes nothing.
6. **Only `balto` touches the database.** The web app and the extension go through the API (constitution article 13).
7. **Both APIs live under `/api/`**, pictures under `/avatars/`, and every other path is the web app. The proxy passes everything through; it needs no rule per path.
8. **No outgoing connection** except, once T1.11 is built, the notification channels. The container needs no CA certificates until then.
9. **Health is `GET /api/health`.** The proxy, the container's health check and an upgrade script use it. It answers `{"status":"ok","version":…}`.

### What else the hosting settles

- **The API is reachable wherever Balto's address is.** Inside the company network by default. Phones reach it only where the company's network or VPN lets them. Member tokens and API tokens are the guard; a token of another team gets 404.
- **An upgrade restarts the process.** Requests in flight finish (graceful shutdown on SIGTERM, 15 seconds). The web app polls again after a few seconds, and the extensions keep and resend what they read.
- GitLab and Jira are self-hosted at addresses that are not known when the extension is built, and so is Balto. The extension ships with access to no address, and asks Chrome for access to Balto's address and to the GitLab and Jira base addresses at run time, when the user types or takes one.
- GitLab and Jira may be reachable only inside the company network. Only the members' browsers need to reach them.
- The extension is downloaded from Balto itself (`/downloads/balto-extension.zip`, UC-23 A6) or installed by company browser policy. How it is distributed is open decision 17 in the [plan](../plan.md).
- The web app needs no distribution. A member opens Balto's address on a computer or a phone and can install it from the browser. On an iPhone or iPad, push needs Balto on the Home Screen ([notifications](../ux/notifications.md)).
- Join links and device links point at `--base-url`: `/join/<team>#<secret>` and `/device/<team>#<secret>`.

### Open points

| Open point | Why it matters |
|---|---|
| **Where Balto runs and who operates it.** A VM or a container, its size, and the person who upgrades it and checks the backups. | Balto has no operator by default. Someone must own the server, the certificate and the backups. |
| **Balto's address.** Which host name, and whether it is reachable from phones. | Join links, device links and every extension use it. Changing it later means sharing a new link and telling every extension. |
| **Where backups go.** `balto backup` writes a file; it must leave the machine. | Stored observations are the source of every timeline. If they are lost, extensions can resend only the last 24 hours. |
| **Use in practice.** Memory, database size and request rates over the first weeks. | The budget is under 50 MB idle; a replay or a polling loop must be measured, not assumed (ROADMAP R15). |

## Failure behaviour

| What fails | What Balto does |
|---|---|
| No browser with the extension is running | Nothing new is observed. Every MR shows when it was last seen. Reminders are held. The first browser to start catches up, and clocks use GitLab's own times. |
| GitLab is unreachable from browsers | The same as above, with a stale-data banner after 30 minutes. |
| GitLab's pages change with a new version | The extension reports "reader out of date" and sends nothing for the parts it cannot read. Admins are alerted. Balto shows the affected data as old instead of guessing. |
| `balto` stops or the machine restarts | Nothing is served. Extensions keep the latest observation of each MR for up to 24 hours and send it afterwards. The web app shows "offline" with its last data. At start the worker catches up, and reminders that became due are sent once. Beyond 24 hours, extensions re-read the open MRs, and clocks use GitLab's own times. A process manager (systemd or the container runtime) restarts `balto` on failure. |
| A request fails half way | Every write is one transaction; a failed one leaves nothing behind. The extension or the app retries, and idempotency keys make the retry harmless. |
| Two `balto` processes on one file | The worker's lease (`worker_lease`, two minutes) lets one of them send. Writes are serialised by SQLite. |
| The disk is full | Writes fail with an error and nothing is half-written. Reads keep working. The operator frees space; extensions keep and resend. |
| The database file is lost or corrupt | Restore the last backup with the same pepper. Observations since the backup are lost, except what extensions still keep (24 hours) and re-read. |
| The pepper file is lost | Every member token, API token, join link and device link stops working. Members cannot return. Restore the pepper from its own backup; there is no other way. |
| Chat or push is down (from T1.11) | That channel is skipped and retried. Other channels and the core keep working. A reminder that reached nobody is marked undelivered and shown to the author. |
| A browser dropped its push registration, or push is blocked on a device | That device gets no push. The member's device list shows its state, and the app registers again when it is next opened, if the browser allows. The inbox holds every notification. A member with no working channel is listed as unreachable. |
| An API token expired or was revoked | That extension stops sending and shows "Reconnect". Other members' extensions keep the data current. |
| A member token stopped working | The member left or was removed, or forgot that device. The app gets 401, removes the team from the device and shows the start page. |
| An extension sends wrong data | Every observation is stored with its sender. An admin can exclude a token's observations, and the timelines are rebuilt without them. |
| A script tries join links or tokens | After 60 requests a minute without a known token, or 20 wrong secrets an hour, from one network address, Balto answers 429 without reading the database (UC-02 E9). |
