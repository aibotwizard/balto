# C3: Components

**Question:** what is inside the backend, the client app and the browser extension?

Previous: [C2 containers](c2-containers.md) · next: [C4 code](c4-code.md)

Balto has three applications. This document shows the components of each.

| Application | Section |
|---|---|
| Backend: one Go binary, `balto`, with the HTTP server, the worker and the embedded web app | [Backend components](#backend-components) |
| Web app, for computer and phone | [Client components](#client-components) |
| Browser extension for Chrome | [Browser extension components](#browser-extension-components) |

## Backend components

The backend is one Go program, `balto`, over one SQLite file. `balto serve` runs the HTTP server and, in the same process, the worker as a goroutine. The code is a port of the earlier TypeScript backend (kept read-only under `legacy/backend-ts/` until the port is done, see `ROADMAP.md`). Each component below is one file, or a few, of the Go package named in brackets. Components marked *planned* are still being ported.

```mermaid
flowchart TB
    subgraph http["HTTP layer [internal/httpapi]"]
        pubapi["Public API<br/>[Component]<br/>/api/v1, by API token,<br/>for the extension and other applications"]
        appapi["App API and live updates<br/>[Component]<br/>/api/app, by member token,<br/>changes since, privacy filter"]
        accessapi["Access endpoints<br/>[Component]<br/>Create a team, preview, join,<br/>device link, avatars"]
        mw["Middleware<br/>[Component]<br/>Closed-schema decode, refusals,<br/>security headers, access log, throttle"]
    end

    subgraph appl["Application layer [internal/app]"]
        access["Access<br/>[Component]<br/>Member tokens, join link,<br/>device links, avatars"]
        tokens["API tokens<br/>[Component]<br/>Create, check, expire, revoke"]
        throttle["Throttle<br/>[Component]<br/>Limits per network address"]
        intake["Observation intake<br/>[Component]<br/>Validates, de-duplicates<br/>and stores observations"]
        teams["Teams and addresses<br/>[Component]<br/>Team settings, GitLab and Jira<br/>base addresses, members"]
        roster["Roster and agreement<br/>[Component]<br/>Projects, allocation,<br/>agreement versions"]
        calendar["Calendar<br/>[Component]<br/>Working days, time off,<br/>team holidays, review windows"]
        plans["Review plans<br/>[Component]<br/>Mode per ticket, partners, pools,<br/>general sparring partner"]
        naming["Naming the reviewer<br/>[Component]<br/>Gathers candidates,<br/>records the assignment"]
        actions["Review actions<br/>[Component]<br/>Take, commit, hand off, snooze,<br/>nudge, reassign, urgent, hand back"]
        fresh["Freshness<br/>[Component]<br/>Last seen per MR,<br/>requests for a fresh look"]
        escalate["Escalation scheduler<br/>[Component]<br/>Reminder ladder, digests,<br/>pre-weekend check"]
        dispatch["Notification dispatcher<br/>[Component]<br/>Caps, timing, freshness check,<br/>edit in place"]
        insights["Insights<br/>[Component]<br/>Baseline, percentiles, load"]
        views["Views<br/>[Component]<br/>Home, queue, mine, MR card,<br/>changes, attention"]
        worker["Worker<br/>[Component]<br/>One run: grace periods,<br/>ladder, dispatch"]
        audit["Audit log<br/>[Component]"]
    end

    subgraph domain["Pure domain [internal/domain]"]
        engine["Timeline engine<br/>[Component, pure]<br/>Observations to state, holder,<br/>intervals and rounds"]
        clock["Working clock<br/>[Component, pure]<br/>Working hours in Bern time,<br/>time off, holidays"]
        rules["Core rules<br/>[Component, pure]<br/>Reviewer pick, ladder, agreement and<br/>plan rules, actions, days, percentiles"]
        checks["Automated checks gate<br/>[Component, Phase 2]"]
        lanes["Lanes and track record<br/>[Component, Phase 3]"]
        verify["Verification<br/>[Component, Phase 3]"]
    end

    subgraph adapters["Adapters"]
        storeport["Store port<br/>[Component: internal/store]<br/>Documents: get, query, create,<br/>set, update, delete, transaction"]
        sqlite["SQLite store<br/>[Component: internal/store/sqlite]<br/>One file, WAL, migrations,<br/>backup, worker lease"]
        channels["Notification channels<br/>[Component, planned with T1.11]<br/>Inbox, Web Push, chat"]
    end

    db[("SQLite file<br/>data/balto.db")]

    mw --> pubapi
    mw --> appapi
    mw --> accessapi
    accessapi --> access
    accessapi --> throttle
    pubapi --> tokens
    pubapi --> intake
    pubapi --> plans
    pubapi --> roster
    pubapi --> fresh
    pubapi --> actions
    appapi --> access
    appapi --> views
    appapi --> actions
    appapi --> teams
    appapi --> roster
    appapi --> calendar
    appapi --> plans
    appapi --> insights
    appapi --> tokens
    intake --> engine
    intake --> fresh
    intake --> audit
    access --> audit
    tokens --> audit
    engine --> clock
    naming --> rules
    naming --> plans
    naming --> calendar
    actions --> rules
    actions --> naming
    actions --> audit
    escalate --> rules
    escalate --> clock
    escalate --> calendar
    worker --> naming
    worker --> escalate
    worker --> dispatch
    dispatch --> fresh
    dispatch --> calendar
    dispatch --> channels
    views --> engine
    insights --> rules
    checks --> lanes
    verify --> lanes
    appl --> storeport
    sqlite -. "implements" .-> storeport
    sqlite --> db
```

The diagram draws every component of `internal/app` as using the store port; it shows only the main calls between them. Nothing in the backend calls GitLab, Jira, a mail relay or an identity provider.

### What each backend component does

| Component | Go files | Responsibility | Use cases |
|---|---|---|---|
| **Public API** | `internal/httpapi/public_routes.go` | The versioned endpoints under `/api/v1` that the browser extension and other applications call with an API token (`Authorization: Bearer balto_…`): send observations, add a project, create or change a review plan, read the panel, the fresh looks wanted, the member's actions from the panel. Applies the token's rights and a rate limit per token. Described by `api/openapi.yaml`. | UC-23, UC-24, UC-25 |
| **App API and live updates** | `internal/httpapi/app_routes.go` | The endpoints the web app calls with a member token (`Authorization: Bearer bm_…`), and "changes since", which open screens poll. The member token decides the member and so the team: every request is scoped to that team, and an ID of another team's thing answers 404. An API token cannot call it. | All user-facing |
| **Access endpoints** | `internal/httpapi/access_routes.go` | The four endpoints without a token: `POST /api/app/teams`, `POST /api/app/join/preview`, `POST /api/app/join`, `POST /api/app/device`. And `GET /avatars/{id}`, which an `<img>` loads without a header. Each of the four first takes the throttle. | UC-02, UC-18, UC-27 |
| **Middleware** | `internal/httpapi/server.go` | `net/http.ServeMux` with method patterns. Every body is read up to 2 MB and checked against the contract before a handler sees it: unknown fields are refused (`internal/contract`). A refusal (`core.Refused`) becomes `{error, message, field?, retryAfterSeconds?}` with its status and `Retry-After`. Sets the Content-Security-Policy and the other security headers on every answer, `Cache-Control: private, no-store` on `/api`, a request ID, recovers from a panic, and logs method, path, status and duration, never a header or a body. Unknown `/api/...` paths answer 404 `not_found`; everything else goes to the web app. | Constitution articles 12 and 15 |
| **Access** | `internal/app/access.go` (planned) | Creates a team with its first admin (refused once a team exists when `--allow-create=false`). Makes the join secret and stores only its hash on the team (`joinSecretHash`, `joinLinkChangedAt`); rotates it. Checks a join link and adds the member, with a first and last name unique in the team. Issues member tokens (`bm_` + 32 random bytes), stores only their HMAC-SHA-256 hash with the pepper, checks them on every app call, revokes them when a device is forgotten, a member leaves or is removed. Makes device links (hash only, once, 15 minutes). Checks an avatar: at most 64 KB, PNG, JPEG or WebP by its first bytes. Gives one answer, `link_invalid`, for every link that does not work. | UC-02, UC-18, UC-19, UC-20, UC-27 |
| **Throttle** | `internal/app/throttle.go` | Counts, per network address, requests without a known token (60 a minute) and secrets that did not work (20 an hour). Over a limit it refuses with 429 before reading the database. Kept in memory; off in `--dev`. The address is the socket's, or the last entry of `X-Forwarded-For` with `--trust-proxy`; IPv6 by /64. | UC-02 E9 |
| **API tokens** | `internal/app/tokens.go` (planned) | Creates tokens with a name, rights and expiry, shows each once, stores only a hash, checks them on every public call, records last use, expires and revokes them. Can mark a token's observations after a moment as excluded. | UC-23 |
| **Observation intake** | `internal/app/intake.go`, `process.go`, `by_hand.go` (planned) | Checks that the observation is for the team's GitLab address and a tracked project, drops duplicates by fingerprint, stores it unchanged with the member and token that sent it, and wakes the worker. `process.go` derives state, holder and timeline and keeps the MR document in step. `by_hand.go` turns an MR added by its link, and each step recorded by hand, into an observation by that member (`by_hand`), which gives way once an extension reads the MR. | UC-04, UC-24, UC-26 |
| **Teams and addresses** | `internal/app/teams.go` (planned) | The team's settings: name, who may add projects, the AI reviewer's account. The base addresses of the team's GitLab and Jira, normalised, changed only by an admin, with a member's proposal kept until an admin confirms it. Members: names, roles, GitLab usernames, removal and leaving, with the last admin kept. | UC-01, UC-20 |
| **Roster and agreement** | `internal/app/roster.go`, `agreement.go` (planned) | Projects and who is allocated to each. The versions of the working agreement, the draft and its preview. Matches the GitLab usernames in observations to members. | UC-03, UC-21 |
| **Calendar** | `internal/app/calendar.go` (planned) | Each member's working days and hours, time off, review windows, and the team's holidays. Builds the working-hours data the clock receives. Answers "who is off on which day". Returns the reason for time off only to its owner. | UC-12 |
| **Review plans** | `internal/app/plans.go` (planned) | The lead's choice of who reviews a ticket: mode, partners or pool, whether every partner reviews. Each member's general sparring partner. Asks partners to accept, handles stand-ins, prompts the lead. | UC-22, UC-25 |
| **Naming the reviewer** | `internal/app/name_reviewer.go`, `review_load.go`, `take_over.go` (planned) | Gathers the candidates with their calendar and load, calls the pure `ChooseReviewers`, and records the outcome: an `assign_reviewer` event, the assignment and the audit entry, in one transaction. Records "Take it". | UC-05, UC-06 |
| **Review actions** | `internal/app/review_actions.go`, `author_actions.go` (planned) | The reviewer's commit, hand off and snooze, and the author's nudge, reassign, mark urgent and hand back, with their choices. Each is stored as an event the timeline engine reads. | UC-07, UC-08, UC-10 |
| **Freshness** | `internal/app/freshness.go` (planned) | When each open MR was last seen and by whom. The list of MRs for which a fresh look is wanted, handed to extensions that ask. Tells the dispatcher whether an MR is fresh enough for a reminder. | UC-04 E3, UC-24 A4 |
| **Escalation scheduler** | `internal/app/schedule.go` (planned) | Keeps the stored reminders in step with the ladder the pure rules plan for the holder, in their working hours. Builds the daily digest and the pre-weekend list (not built yet). | UC-09 |
| **Notification dispatcher** | `internal/app/dispatcher.go`, `messages.go` (planned) | The only code that sends notifications. Takes the due reminders, asks freshness for a recent observation, applies working hours, recent activity and the daily cap, and hands the message to the channels. `messages.go` words them. | UC-09, constitution articles 3 and 10 |
| **Notification channels** | `NotificationChannel` in `internal/app/deps.go`; channels planned with T1.11 | One interface. Until T1.11 there is no channel: a notification is stored and waits for the inbox and Web Push. Chat comes in Phase 2. | UC-02, UC-09 |
| **Insights** | `internal/app/baseline.go` (planned) | The baseline report and, later, team percentiles, load and health checks. Returns a person's own speed numbers only to that person. | UC-13 |
| **Views** | `internal/app/views.go` (planned) | The read models the screens ask for: Home, the queue, My MRs, the MR card, changes since a version, attention. | UC-06, UC-08 |
| **Worker** | `internal/app/worker.go` | One run of everything on a clock: the naming grace period, the reminder ladder, the dispatcher. `cmd/balto` calls it every minute (every 5 seconds with `--dev`), and soon after an observation is stored, after taking the `worker` lease. Tests call it directly. | UC-05, UC-09 |
| **Audit log** | `internal/app/audit.go` | Records who named, reassigned or handed off a reviewer, every token created or revoked, every member added or removed, every join link rotated, and every observation excluded. | Constitution article 11 |
| **Timeline engine** | `internal/domain/timeline` | Turns an MR's observations and Balto's own events into its state, holder, timeline intervals and review rounds, with the times GitLab recorded. Pure. | UC-04, all others read its result |
| **Working clock** | `internal/domain/clock` | Converts between wall-clock time and working hours for a person, with the working days, time off and holidays it is given, in Bern time (`Europe/Zurich`). Pure. | UC-09, UC-12, UC-13 |
| **Core rules** | `internal/domain/core` | The document types and collection names, `Refused`, `ChooseReviewers`, the reminder ladder, the agreement and plan rules, the take, respond and author rules, calendar days and percentiles. Pure. Some are still being ported. | UC-03, UC-05, UC-06 to UC-10, UC-22 |
| **Automated checks gate** (Phase 2) | — | Keeps the MR with the author until the pipeline, the AI findings and the evidence block are answered. | UC-16 |
| **Lanes and track record** (Phase 3) | — | Runs an MR through the gates and returns its lane. A model's verdict can only raise a lane. | UC-15 |
| **Verification** (Phase 3) | — | Names a verifier for each merged Low-lane MR, runs its clock, records the result. | UC-17 |
| **Store port** | `internal/store` | The interfaces the application layer uses for all data: documents in collections, filters, a transaction. Nothing in it knows SQLite. | All |
| **SQLite store** | `internal/store/sqlite` | Implements the port over one table of JSON documents in one SQLite file, with the migrations embedded, `Backup` by `VACUUM INTO`, and `TakeLease` for the worker. | All |

There is no GitLab gateway, no Jira gateway, no mail adapter and no identity adapter. The backend has no component that calls any of them.

### Rules about the backend's structure

1. **MR data enters only through the public API**, or as a member's hand entry in the app (UC-26). No webhook, no poller, no database import.
2. **The domain is pure.** `internal/domain/...` reads no database, no network, no file and no clock. The timeline engine and the working clock can be tested with tables and replayed over stored observations.
3. **Only the dispatcher sends notifications.** The cap, the freshness check and the working-hours rule live in one place.
4. **Only the insights component reads other people's timelines in bulk**, and it applies the privacy rule before returning anything.
5. **No mail.** Balto sends none, and has no mail code.
6. **Every request is scoped to one team, by its token.** A member token or an API token names one member of one team. A component never returns a member, project, MR or calendar entry of another team, and never trusts a team ID from the address or the body alone.
7. **The calendar owns time off; the clock only computes.** Nothing else decides whether a person is working.
8. **An observation is a claim by one member's browser.** It is stored with its sender and never treated as more trusted than that member.
9. **User actions run in the request; everything on a clock runs in the worker.** Both call the same `internal/app` functions, so the rules and the audit trail are identical.
10. **One worker sends at a time.** A run first takes the `worker` lease row in the database (two minutes). A second process on the same file finds it taken and does nothing.
11. **Every write that must hold together is one transaction** (`store.InTx`, `BEGIN IMMEDIATE` on the one write connection). Key documents keep what must be unique.

## Client components

One TypeScript codebase, built with React: a single-page application that runs in the browser on computers and phones and can be installed. Its screens, components and wording are in the [UI and UX specification](../ux/README.md).

```mermaid
flowchart TB
    subgraph features["Feature modules"]
        home["Home<br/>[Component]<br/>Waiting on me, My MRs"]
        queue["Queue and review session<br/>[Component]"]
        mine["My MRs and unblock actions<br/>[Component]"]
        card["MR card and timeline<br/>[Component]"]
        avail["Calendar<br/>[Component]<br/>Working days, time off, team calendar"]
        members["Members<br/>[Component]<br/>The list of registered developers"]
        spar["Review plans<br/>[Component]<br/>Tickets I lead or spar on"]
        ins["Insights<br/>[Component]"]
        settings["Settings<br/>[Component]<br/>API tokens, general sparring partner,<br/>channels"]
        notif["Notifications<br/>[Component]<br/>Action screen, inbox,<br/>install and push guide"]
        setup["Team setup, projects and agreement<br/>[Component]"]
    end

    subgraph platform["Platform layer"]
        shell["App shell and routing<br/>[Component]<br/>Adaptive layout, project filter"]
        ds["Design system<br/>[Component]<br/>Tokens and shared components,<br/>light and dark"]
        apic["API client<br/>[Component]<br/>Generated from the OpenAPI contract"]
        live["Live sync and cache<br/>[Component]<br/>Polls for changes, last-known data offline"]
        pushh["Service worker<br/>[Component]<br/>Offline cache, push notifications,<br/>their buttons, opens the action screen"]
        authc["Teams on this device<br/>[Component]<br/>Start page, create a team, join by link,<br/>device link, member tokens per team"]
        links["GitLab links<br/>[Component]<br/>Opens the MR in GitLab"]
    end

    apiext["Backend API"]
    pushext["Browser push services"]

    home --> queue
    home --> mine
    queue --> card
    mine --> card
    spar --> card
    notif --> card
    features --> shell
    features --> ds
    features --> live
    live --> apic
    authc --> apic
    apic --> authc
    apic --> apiext
    pushh --> apic
    pushh --> shell
    pushext --> pushh
    card --> links
```

### What each client component does

| Component | Responsibility | Where |
|---|---|---|
| **Home** | "Waiting on me" and "My MRs": two columns on desktop, two tabs on a phone. | All |
| **Queue and review session** | The reviewer's list sorted by time left, the session mode that serves the next MR, the "Needs reviewer" list with "Take it", and from Phase 3 the "To verify" list. | All |
| **My MRs and unblock actions** | Each MR with its holder, time held, time left, when it was last seen, and one next action: nudge, reassign, hand back, mark urgent. Shows stacks as groups. | All |
| **MR card and timeline** | One MR in detail: who held it when, rounds, Jira ticket, review plan, lane, AI findings as a count only, and when and by whom it was last seen. | All |
| **Calendar** | A member's working days, hours, time off and review windows. The team calendar of who is off when, per project. An "Away now" control in the phone layout. | All |
| **Members** | The list of developers registered in the team: name, role, projects, whether they are working today, next time off, open reviews, reviews assigned today, tickets as sparring partner, whether their extension is connected. For admins: project allocation, roles, removal. | All |
| **Review plans** | Choose who reviews a ticket: sparring partners, a pool, or anyone. Accept or decline as partner, see the ticket's MRs, change or end the plan. | All |
| **Insights** | Team numbers with their health checks, the slowest MRs, the private personal view. On a phone the week's summary comes first. | All |
| **Settings** | Create, list and revoke API tokens, with the token shown once. Name a general sparring partner. Notification channels. The member's name and picture. The team link to copy, and to rotate for admins. "Use on another device", "Forget this device" and "Leave this team". | All |
| **Notifications** | The action screen that a notification opens, with the MR's current state and the actions of that notification. The inbox of what Balto told this member. The guide for installing Balto and turning on push, which asks the browser's permission after a tap and registers the device. | All |
| **Team setup, projects and agreement** | The team's GitLab and Jira addresses, projects and their allocated members, the team's API tokens, the working agreement with its preview. | All |
| **App shell and routing** | Navigation, adaptive layout, the project filter shared by all screens, deep links into a screen, including join links (`/join/:teamId#secret`) and device links (`/device/:teamId#secret`). The team switcher in the header. | All |
| **Design system** | The tokens and shared components of the [UX foundations](../ux/foundations.md), for light and dark. The extension's popup and panel use the same tokens. | All |
| **API client** | Typed calls generated from the OpenAPI contract. No hand-written request code. | All |
| **Live sync and cache** | Polls "changes since" every 20 seconds while a screen is visible and at once when it comes back into view, keeps screens current, and shows last-known data with its age when offline. | All |
| **Service worker** | Caches the app and the last-known data. Receives push notifications and shows them. Where the browser shows buttons on a notification, runs a button's action with the member's token, without opening the app. Opens the action screen on a tap. Closes notifications handled elsewhere while Balto is open on the device, and sets the badge on the app's icon. | All; buttons only where the browser has them |
| **Teams on this device** | The device list: the teams this browser created or joined, each with its name, the member's name and picture, the member token and the join link, kept in `localStorage` (reads and writes wrapped, so the app still works when storage is blocked). The active team is per tab (`sessionStorage`), else the last one opened. The start page, "Create a team", joining through a join link and opening a device link; the secret is read from the address after `#` and never sent in a URL. The API client sends the active team's member token as `Authorization: Bearer bm_…`; there is no cookie and no extra client header. An answer 401 removes the team from the list and returns to the start page. The web app loads nothing from another origin, so no other script can read the tokens. | All |
| **GitLab links** | Opens an MR in GitLab, in a new tab on a computer and in the browser on a phone. Offers "Remind me at my desk" when GitLab cannot be reached from the device. | All |

### Rules about the client's structure

1. **No business rules in the client** (constitution article 13). The client never works out a holder, a clock or an eligible reviewer. It shows what the API returns, including which actions are allowed and why one is not.
2. **Feature modules do not call each other's internals.** They share data through the live sync and cache.
3. **Platform differences stay in the platform layer.** A feature module does not check which browser or device it runs on, except for layout. What a browser can do (push, buttons, a badge, installing) is asked of the platform layer.

## Browser extension components

A Chrome extension (Manifest V3) written in TypeScript. It has three parts that Chrome runs separately: content scripts inside GitLab and Jira pages, a background service worker, and the popup with its options page.

```mermaid
flowchart TB
    subgraph page["Content scripts, inside GitLab and Jira pages"]
        detect["Page detector<br/>[Component]<br/>Recognises MR overview, MR page,<br/>Jira ticket page"]
        listreader["MR overview reader<br/>[Component]<br/>All open MRs of the project"]
        mrreader["MR page reader<br/>[Component]<br/>State, people, approvals, pipeline,<br/>AI finding count, activity times"]
        ticket["Ticket reader<br/>[Component]<br/>Jira key and link, ticket details"]
        clicks["Click listeners<br/>[Component]<br/>Mark as ready, approve,<br/>submit review, merge"]
        panel["Balto panel<br/>[Component]<br/>Holder, reviewer, time left,<br/>choose who reviews"]
    end

    subgraph bg["Background service worker"]
        sync["Sync client<br/>[Component]<br/>Queue, retry, de-duplicate,<br/>send observations"]
        sched["Scheduler<br/>[Component]<br/>Fresh looks wanted,<br/>background refresh"]
        bgreader["Background reader<br/>[Component]<br/>Reads an MR without an open tab"]
        guard["Scope guard<br/>[Component]<br/>Team's addresses and<br/>tracked projects only"]
        tokenstore["Token store<br/>[Component]<br/>The member's API token"]
        apic2["API client<br/>[Component]<br/>Generated from the OpenAPI contract"]
    end

    subgraph ui["Popup and options"]
        popup["Popup<br/>[Component]<br/>Connected as, last sync,<br/>reader status"]
        connect["Connect<br/>[Component]<br/>Balto's address and a token,<br/>or one-step connect"]
        addr["Address setup<br/>[Component]<br/>Type it, or take from current page.<br/>Asks Chrome for access"]
    end

    gitlabpage["GitLab page<br/>[in the member's browser]"]
    jirapage["Jira page<br/>[in the member's browser]"]
    baltoapi["Balto public API"]

    gitlabpage --> detect
    jirapage --> detect
    detect --> listreader
    detect --> mrreader
    detect --> ticket
    detect --> clicks
    detect --> panel
    clicks --> mrreader
    listreader --> sync
    mrreader --> sync
    ticket --> sync
    panel --> apic2
    sched --> bgreader
    bgreader --> sync
    sync --> guard
    sync --> apic2
    sched --> apic2
    apic2 --> tokenstore
    apic2 --> baltoapi
    connect --> tokenstore
    addr --> detect
    addr --> guard
    addr --> apic2
    popup --> sync
    bgreader -. "member's own session" .-> gitlabpage
```

**As built (decision D28, T0.24).** The MR overview reader, the MR page reader and the background reader are one reader, `rest_reader`, which runs in the service worker and reads `GET /api/v4/...` with the member's GitLab session; Chrome sends the session cookie because the member allowed Balto on that address. What starts a read is the address of a tab on the team's GitLab (`tabs.onUpdated`, `tabs.onActivated`), the one-minute alarm (fresh looks, kept observations, open MR pages, the history import) and the ten-minute alarm (background refresh). No content script runs on GitLab's pages yet; the page detector runs only when the popup asks, for "Take from current page". Click listeners and the panel come with Phase 1.

**As built (T1.14).** The click listeners and the Balto panel are one content script on the team's GitLab address, registered at run time. The panel does not call the public API itself, as the diagram draws it: it asks the service worker, which holds the token, calls `GET /api/v1/panel`, `PUT /api/v1/review-plans` and `POST /api/v1/merge-requests/{id}/actions`, and hands back what Balto returned. A click listener starts a read by the same reader in the service worker. "Set as reviewer in GitLab" is the one request the content script makes to GitLab itself, after the member's click ([C4, section 4](c4-code.md#the-extensions-readers)).

### What each extension component does

| Component | Responsibility | Use cases |
|---|---|---|
| **Page detector** | Decides from the address and the page what kind of page this is: a project's MR overview, one MR, a Jira ticket, or something else. On "something else" nothing runs. Also answers "is this page GitLab, or Jira, and what is its base address?" from what the page states about itself. | UC-24, UC-01 |
| **MR overview reader** | Reads every open MR of the project, across all pages of the list, and builds one snapshot marked complete. | UC-24 main flow |
| **MR page reader** | Reads one MR in full: draft or ready, author, assignee, reviewers and their review state, approvals, pipeline, conflicts, labels, branches, size, the count of AI findings, whether the evidence block is present, and the time of each step from the MR's activity. | UC-24 A1 |
| **Ticket reader** | Picks the Jira key and link out of an MR. On a Jira ticket page, reads summary, type, priority, status and epic. | UC-14, UC-24 A7 |
| **Click listeners** | Listens for the clicks that change an MR: "Mark as ready", "Mark as draft", approve, submit review, re-request review, merge. A click only triggers a new read by the MR page reader once GitLab shows the change. | UC-24 A2, UC-25 |
| **Balto panel** | A small panel on the MR page. Shows the holder, the named reviewer, the time left and the review plan. Lets the lead choose Sparring, Pool or Anyone, and offers "Set as reviewer in GitLab". Shows the reviewer their actions. Every rule comes from the API; the panel decides nothing. | UC-25 |
| **Sync client** | Takes observations from the readers, drops ones identical to the last sent, queues them, sends them to the public API, retries with back-off, and keeps the latest observation of each MR for up to 24 hours when Balto is unreachable. | UC-24 |
| **Scheduler** | About once a minute asks Balto which MRs need a fresh look. Every ten minutes, while Chrome runs, re-reads the open MRs of tracked projects if the member allows it. | UC-24 A4, A5 |
| **Background reader** | Reads an MR without an open tab, using the member's own GitLab session. Used for fresh looks, background refresh and the history import. | UC-24 A4–A5, UC-01 |
| **Scope guard** | Holds the team's GitLab and Jira base addresses, fetched from Balto. The last check before anything is sent: the page is on one of them, the project is tracked, and the observation holds only the allowed fields. Anything else is dropped. | UC-24 E5, constitution article 12 |
| **Token store** | Keeps Balto's address and the member's API token in the extension's own storage, never in a page. Clears them on disconnect. | UC-23 |
| **API client** | Typed calls generated from the same OpenAPI contract as the app's client. | UC-23 A2 |
| **Popup** | Shows "Connected as", the last sync, how many MRs were sent, and whether the reader is out of date. Offers "Import history" and "Track this project". | UC-01, UC-21, UC-24 |
| **Connect** | Takes Balto's address, normalised like a GitLab address, asks Chrome for access to it, and accepts a pasted token, or runs the one-step connection in which Balto hands a new token to the extension. | UC-23 |
| **Address setup** | Lets the user set the base addresses of the self-hosted GitLab and Jira: typed, or with "Take from current page". For the current page it asks the page detector whether it is GitLab or Jira, works out the base address including a sub-path, shows it for confirmation, asks Chrome for access to it, and saves it for the team through the API. For a member whose team already has an address, it only asks for Chrome's access. | UC-01 |

### Rules about the extension's structure

1. **No business rules in the extension.** It reads, sends and shows. It never works out a holder, a clock or a reviewer.
2. **The readers are the only code that knows GitLab's pages.** When GitLab changes, only they change. Each reader states which GitLab versions it was tested on and reports "reader out of date" instead of guessing.
3. **A click never becomes an observation by itself.** The extension reports what GitLab shows after the click.
4. **Nothing leaves without passing the scope guard.** No diff, no file content, no comment text, no description text, nothing from an untracked project or another address.
5. **The extension changes GitLab in one way only:** setting the reviewer field after the member clicks "Set as reviewer". It has no approve, merge or comment action.
6. **The token never enters a web page.** Content scripts ask the background worker to make calls; they never see the token.
7. **Least permission, asked at run time.** The extension is built with no host address at all: not Balto's, not GitLab's, not Jira's. Balto runs on the company's own server, so its address is set by the member (ROADMAP R13, in progress), and access to it and to the team's base addresses is requested from Chrome when the user clicks, and to nothing else.
