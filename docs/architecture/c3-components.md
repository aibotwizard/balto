# C3: Components

**Question:** what is inside the backend, the client app and the browser extension?

Previous: [C2 containers](c2-containers.md) · next: [C4 code](c4-code.md)

Balto has three applications. This document shows the components of each.

| Application | Section |
|---|---|
| Backend: the API and the worker, as Cloud Functions | [Backend components](#backend-components) |
| Web app, for computer and phone | [Client components](#client-components) |
| Browser extension for Chrome | [Browser extension components](#browser-extension-components) |

## Backend components

The backend is one codebase with two parts, deployed as Cloud Functions: the API and the worker. The diagram shows the components and which part runs them.

```mermaid
flowchart TB
    subgraph apiproc["API part"]
        pubapi["Public API<br/>[Component]<br/>Versioned endpoints for the extension<br/>and other applications, by token"]
        intake["Observation intake<br/>[Component]<br/>Validates, de-duplicates<br/>and stores observations"]
        rest["App API and live updates<br/>[Component]<br/>Endpoints for the web app,<br/>changes since, privacy filter"]
        auth["Sign-in and sessions<br/>[Component]<br/>Checked proof of identity,<br/>sessions, devices"]
        tokens["API tokens<br/>[Component]<br/>Create, check, expire, revoke"]
    end

    subgraph core["Core, used by both parts"]
        engine["Timeline engine<br/>[Component, pure]<br/>Observations to state, holder,<br/>intervals and rounds"]
        clock["Working clock<br/>[Component, pure]<br/>Working hours in Bern time,<br/>time off, holidays"]
        teams["Teams and invitations<br/>[Component]<br/>Team creation, allowed domains,<br/>invite links, join requests"]
        roster["Roster and agreement<br/>[Component]<br/>Members, projects, allocation,<br/>agreement versions"]
        calendar["Calendar<br/>[Component]<br/>Working days, time off,<br/>team holidays, review windows"]
        plans["Review plans<br/>[Component]<br/>Mode per ticket, partners, pools,<br/>general sparring partner"]
        assign["Assignment<br/>[Component]<br/>Applies the review plan,<br/>picks the next developer"]
        actions["Review actions<br/>[Component]<br/>Nudge, reassign, hand off,<br/>commit, take, mark urgent"]
        insights["Insights<br/>[Component]<br/>Percentiles, load, health checks"]
        checks["Automated checks gate<br/>[Component, Phase 2]<br/>Pipeline, AI findings and evidence,<br/>answered by the author first"]
        lanes["Lanes and track record<br/>[Component, Phase 3]<br/>Filter of gates, earned Low lane,<br/>daily caps"]
        verify["Verification<br/>[Component, Phase 3]<br/>Named check after merge"]
        audit["Audit log<br/>[Component]"]
    end

    subgraph workerproc["Worker part"]
        fresh["Freshness<br/>[Component]<br/>Last seen per MR,<br/>requests for a fresh look"]
        escalate["Escalation scheduler<br/>[Component]<br/>Reminder ladder, digests,<br/>pre-weekend check"]
        dispatch["Notification dispatcher<br/>[Component]<br/>Caps, timing, freshness check,<br/>edit in place"]
    end

    subgraph gateways["Adapters to outside systems"]
        pushad["Push adapter<br/>[Component]<br/>Web Push to the browsers'<br/>push services"]
        chatad["Chat adapter<br/>[Component, Phase 2]"]
        emailad["Email adapter<br/>[Component]<br/>Company mail relay"]
        idad["Identity adapter<br/>[Component]<br/>Firebase Authentication:<br/>confirms a proof of identity"]
    end

    db[("Database")]

    pubapi --> tokens
    pubapi --> intake
    pubapi --> plans
    pubapi --> roster
    pubapi --> fresh
    intake --> db
    intake --> engine
    intake --> audit
    tokens --> audit
    engine --> clock
    engine --> assign
    engine --> escalate
    engine --> checks
    assign --> roster
    assign --> calendar
    assign --> plans
    plans --> roster
    plans --> calendar
    plans --> dispatch
    teams --> roster
    teams --> emailad
    auth --> idad
    rest --> actions
    rest --> insights
    rest --> roster
    rest --> auth
    rest --> tokens
    rest --> teams
    rest --> calendar
    rest --> plans
    actions --> assign
    actions --> dispatch
    actions --> audit
    escalate --> clock
    escalate --> calendar
    escalate --> dispatch
    dispatch --> fresh
    dispatch --> pushad
    dispatch --> chatad
    dispatch --> roster
    dispatch --> calendar
    checks --> lanes
    lanes --> assign
    verify --> assign
    verify --> escalate
    verify --> lanes
    insights --> db
    audit --> db
```

### What each backend component does

| Component | Responsibility | Depends on | Use cases |
|---|---|---|---|
| **Public API** | The versioned endpoints under `/api/v1` that the browser extension and other applications call with an API token: send observations, add a project, create or change a review plan, read an MR's state for the panel, fetch the list of fresh looks wanted. Applies the token's rights and a rate limit per token. Described by the OpenAPI document. | API tokens, observation intake, review plans, roster, freshness | UC-23, UC-24, UC-25 |
| **Observation intake** | Checks that the observation is for the team's GitLab address and a tracked project, drops duplicates, stores it unchanged with the member and token that sent it, and queues it for processing. Refuses anything that carries a diff or comment text. Also turns an MR added by its link, and each step recorded by hand in the app, into an observation by that member (`by_hand`), which gives way once an extension reads the MR. | Database, audit log, freshness | UC-04, UC-24, UC-26 |
| **API tokens** | Creates tokens with a name, rights and expiry, shows each once, stores only a hash, checks them on every call, records last use, expires and revokes them. Can mark a token's observations after a moment as excluded. | Audit log | UC-23 |
| **Timeline engine** | Turns an MR's observations and Balto's own events into its state, holder, timeline intervals and review rounds. Uses the times GitLab recorded for each step. Pure: no database, no network, no current time except what it is given. | Working clock | UC-04, all others read its result |
| **Working clock** | Converts between wall-clock time and working hours for a person, using the working days, time off and team holidays the calendar hands it as data, all in Bern time (Europe/Zurich). Pure. | — | UC-09, UC-12, UC-13 |
| **Teams and invitations** | Creates a team for a verified address. Checks the allowed email domains. Issues, expires and revokes invite links. Handles requests to join and their approval. Holds the base addresses of the team's self-hosted GitLab and Jira, normalises them, accepts a change only from an admin, and keeps a member's proposal until an admin confirms it. | Sign-in, roster, email adapter | UC-01, UC-18, UC-19, UC-20 |
| **Roster and agreement** | Members with name, surname, role, status and GitLab username. Projects and who is allocated to each. Channels and devices. The versions of the working agreement. Matches the GitLab usernames in observations to members. | Database | UC-02, UC-03, UC-20, UC-21 |
| **Calendar** | Each member's working days and hours, time off, review windows, and the team's holidays. Builds the working-hours data the clock receives. Answers "who is off on which day" and finds days when a project has too few reviewers. Returns the reason for time off only to its owner. | Database | UC-12 |
| **Review plans** | The lead's choice of who reviews a ticket: mode (Sparring, Pool, Anyone), partners or pool members, and whether every partner reviews. Each member's general sparring partner. Proposes partners, asks them to accept, decides which MRs belong to a ticket (Jira key, stack, attached by hand), handles stand-ins, and prompts the lead to choose, change or end a plan. | Roster, calendar, dispatcher | UC-22, UC-25 |
| **Assignment** | Applies the review plan of the MR's ticket, or the lead's general sparring partner. Sparring: the partner, or one of several. Pool: the next developer among the pool. Anyone: the next developer among the project's members. The next developer is the free person with the fewest reviews assigned today, then lately. Records the reviewer in Balto. Used for first assignment, hand-off, reassignment and verification. | Roster, calendar, review plans | UC-05, UC-07, UC-08 |
| **Review actions** | The actions people take: nudge, reassign, hand off, commit to a time, take, hand back, mark urgent. Applies the rules (nudge only after the target, two hand-offs at most). Each action is stored as an event that the timeline engine reads. | Assignment, dispatcher, audit log | UC-06, UC-07, UC-08, UC-10 |
| **Freshness** | Knows when each open MR was last seen and by whom. Keeps the list of MRs for which a fresh look is wanted, hands it to extensions that ask, and tells the dispatcher whether an MR is fresh enough for a reminder. | Database | UC-04 E3, UC-24 A4 |
| **Escalation scheduler** | Works out when each step of the reminder ladder is due in the holder's working hours, and schedules or cancels jobs when the holder changes. Builds the daily digest and the pre-weekend list. | Working clock, calendar, dispatcher | UC-09 |
| **Notification dispatcher** | The only component that sends notifications. Asks freshness for a recent observation, applies the daily cap and working hours, picks channels, and edits earlier messages in place. | Freshness, roster, calendar, push and chat adapters | UC-09, constitution articles 3 and 10 |
| **Insights** | Team percentiles, where the time went, review load, health checks, the split by review mode and project. Returns a person's own speed numbers only to that person. | Database | All |
| **Automated checks gate** (Phase 2) | Uses the pipeline status, the count of open AI findings and the evidence-block flag from the observations. Keeps the MR with the author until they are answered, and times out a slow AI reviewer. | Timeline engine | UC-16, constitution article 20 |
| **Lanes and track record** (Phase 3) | Runs an MR through the gates in order and returns its lane, using the changed paths the extension reported. Computes each work type's track record from the timeline data, applies daily caps, proposes promotion and suspends a lane on a revert or failed verification. A model's verdict can only raise a lane. | Assignment | UC-15, constitution articles 21 and 22 |
| **Verification** (Phase 3) | Names a verifier for each merged Low-lane MR, runs its clock, records the result, applies sampling. | Assignment, escalation scheduler | UC-17 |
| **Push adapter** | Sends notifications by Web Push to each device a member registered, through the push service of that device's browser, signed with Balto's own key pair. Describes the notification as data (title, body, link, buttons, badge count), so a browser can show it without running code. Applies the private-payload setting. Removes a device's registration when the push service reports it gone. | — | UC-02, UC-09 |
| **Chat adapter** (Phase 2) | Sends direct messages and maintains one announcement per MR. One implementation per chat tool behind the same interface. | — | UC-05, UC-09 |
| **Email adapter** | Sends invitations and the result of a request to join, through the company's mail relay. Used only by teams and invitations. Sign-in does not use it. It is not a notification channel. | — | UC-19 |
| **Identity adapter** (`gateways/identity/`) | Asks the identity provider whether a proof is genuine and whom it stands for, behind the port `IdentityVerifier`. The adapter for Firebase Authentication checks the ID token with the Admin SDK and returns the address, whether the provider verified it, and when the person signed in. A stand-in exists for the local dev server, the emulator and tests only, and the API refuses to start with it outside dev mode. Also holds the public web configuration the web app needs to open Firebase's sign-in. | — | UC-02, UC-18, UC-19 |
| **App API and live updates** | The endpoints the web app calls with a session, and "changes since", which open screens poll for what changed. Includes what the notification screens need: one notification with the MR's current state and the allowed actions, and a test notification to the calling device. Scopes every request to the caller's team. | Review actions, insights, roster, teams, calendar, review plans, API tokens | All user-facing |
| **Sign-in and sessions** | Takes the proof the web app got from Firebase Authentication (Google, Microsoft, or an emailed sign-in link) and has the identity adapter check it. Accepts a Microsoft work address, which the provider does not mark as verified, only where the single-tenant Microsoft sign-in is set up (UC-02 A7). Also mails a six-digit sign-in code through the email adapter and checks it (UC-02 A8): hash only, once, ten minutes, five wrong tries, one a minute and five an hour per address. Refuses a proof the provider does not confirm, an address the provider has not verified, and a proof taken more than 10 minutes after the person signed in. Then starts Balto's own session, for signing in, creating a team or joining. Tells the web app which identity provider the installation uses. Sessions and device registration: a device is one browser a member signed in with, and holds that browser's push registration (an endpoint and keys) when push is on. Stores session tokens only as hashes. Stores no passwords and no proof, and a sign-in code only as a hash. Says that an address belongs to no team only after the address is verified. | Identity adapter, email adapter | UC-02, UC-18, UC-19 |
| **Audit log** | Records who named, reassigned or handed off a reviewer, every token created, used for the first time from a new place, or revoked, and every observation excluded. | Database | Constitution article 11 |

There is no GitLab gateway and no Jira gateway. The backend has no component that calls either system.

### Rules about the backend's structure

1. **MR data enters only through the public API.** There is no other way in: no webhook, no poller, no database import.
2. **Only adapters talk to outside systems**, and the only outside systems the backend talks to are push, chat, email and the identity provider.
3. **The timeline engine and the working clock are pure.** They can be tested with tables of observations and expected results, and replayed over stored observations.
4. **Only the dispatcher sends notifications.** The cap, the freshness check and the working-hours rule live in one place.
5. **Only the insights component reads other people's timelines in bulk**, and it applies the privacy rule before returning anything.
6. **Email is for invitations, not for reviews.** Only teams and invitations use the email adapter. Sign-in goes through the identity adapter, and Balto sends no email for it.
7. **Every request is scoped to one team.** A component never returns a member, project, MR or calendar entry of another team. A token is scoped to its member's team.
8. **The calendar owns time off; the clock only computes.** Nothing else decides whether a person is working.
9. **An observation is a claim by one member's browser.** It is stored with its sender and never treated as more trusted than that member.
10. **The API and the worker share a codebase, not code paths.** Each has its own entry point and is deployed as its own function. They meet only in the core and the database.
11. **Every job fits one function call.** The worker runs long work, such as a replay of stored observations, as a chain of small jobs, and every job is idempotent because a function can run twice.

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
        authc["Sign-up, join and sign-in<br/>[Component]<br/>Google or an emailed link through<br/>Firebase Authentication, invite links,<br/>secure session storage"]
        links["GitLab links<br/>[Component]<br/>Opens the MR in GitLab"]
    end

    apiext["Backend API"]
    pushext["Browser push services"]
    idpext["Firebase Authentication"]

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
    authc --> idpext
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
| **Members** | The list of developers registered in the team: name, role, projects, whether they are working today, next time off, open reviews, reviews assigned today, tickets as sparring partner, whether their extension is connected. For admins: requests to join, project allocation, roles, removal. | All |
| **Review plans** | Choose who reviews a ticket: sparring partners, a pool, or anyone. Accept or decline as partner, see the ticket's MRs, change or end the plan. | All |
| **Insights** | Team numbers with their health checks, the slowest MRs, the private personal view. On a phone the week's summary comes first. | All |
| **Settings** | Create, list and revoke API tokens, with the token shown once. Name a general sparring partner. Notification channels. Sign out everywhere. | All |
| **Notifications** | The action screen that a notification opens, with the MR's current state and the actions of that notification. The inbox of what Balto told this member. The guide for installing Balto and turning on push, which asks the browser's permission after a tap and registers the device. | All |
| **Team setup, projects and agreement** | The team's GitLab and Jira addresses, projects and their allocated members, the allowed email domain, the invite link, the team's API tokens, the working agreement with its preview. | All |
| **App shell and routing** | Navigation, adaptive layout, the project filter shared by all screens, deep links into a screen, including invite and sign-in links. | All |
| **Design system** | The tokens and shared components of the [UX foundations](../ux/foundations.md), for light and dark. The extension's popup and panel use the same tokens. | All |
| **API client** | Typed calls generated from the OpenAPI contract. No hand-written request code. | All |
| **Live sync and cache** | Polls "changes since" every 20 seconds while a screen is visible and at once when it comes back into view, keeps screens current, and shows last-known data with its age when offline. | All |
| **Service worker** | Caches the app and the last-known data. Receives push notifications and shows them. Where the browser shows buttons on a notification, runs a button's action with the member's session, without opening the app. Opens the action screen on a tap. Closes notifications handled elsewhere while Balto is open on the device, and sets the badge on the app's icon. | All; buttons only where the browser has them |
| **Sign-up, join and sign-in** | Creating a team, joining through an invite link, and signing in with Google, with Microsoft where it is set up, with an emailed sign-in link, or with a code Balto mails ("Enter your code"). Opens Firebase Authentication with the Firebase web SDK, loaded only when needed, takes the proof, hands it to the API and signs out of Firebase at once, so Balto's session is the only one kept. Secure storage of the session. | All |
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
        connect["Connect<br/>[Component]<br/>Paste a token, or one-step connect"]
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
| **Token store** | Keeps the member's API token in the extension's own storage, never in a page. Clears it on disconnect. | UC-23 |
| **API client** | Typed calls generated from the same OpenAPI contract as the app's client. | UC-23 A2 |
| **Popup** | Shows "Connected as", the last sync, how many MRs were sent, and whether the reader is out of date. Offers "Import history" and "Track this project". | UC-01, UC-21, UC-24 |
| **Connect** | Accepts a pasted token, or runs the one-step connection in which Balto hands a new token to the extension. | UC-23 |
| **Address setup** | Lets the user set the base addresses of the self-hosted GitLab and Jira: typed, or with "Take from current page". For the current page it asks the page detector whether it is GitLab or Jira, works out the base address including a sub-path, shows it for confirmation, asks Chrome for access to it, and saves it for the team through the API. For a member whose team already has an address, it only asks for Chrome's access. | UC-01 |

### Rules about the extension's structure

1. **No business rules in the extension.** It reads, sends and shows. It never works out a holder, a clock or a reviewer.
2. **The readers are the only code that knows GitLab's pages.** When GitLab changes, only they change. Each reader states which GitLab versions it was tested on and reports "reader out of date" instead of guessing.
3. **A click never becomes an observation by itself.** The extension reports what GitLab shows after the click.
4. **Nothing leaves without passing the scope guard.** No diff, no file content, no comment text, no description text, nothing from an untracked project or another address.
5. **The extension changes GitLab in one way only:** setting the reviewer field after the member clicks "Set as reviewer". It has no approve, merge or comment action.
6. **The token never enters a web page.** Content scripts ask the background worker to make calls; they never see the token.
7. **Least permission, asked at run time.** The extension is built with access to Balto's address only. It contains no GitLab or Jira address. Access to the team's base addresses is requested from Chrome when the user clicks, and to nothing else.
