# C2: Containers

**Question:** which deployable parts make up Balto, and how do they communicate?

Previous: [C1 system context](c1-system-context.md) · next: [C3 components](c3-components.md)

A container here is something that runs or stores data on its own: an app, a service, a database. Technology choices marked proposed in the [decisions table](README.md#architecture-decisions) are shown as chosen.

```mermaid
flowchart TB
    member["Team member<br/>[Person]<br/>Author, reviewer or admin"]
    otherapp["External application<br/>[Software]<br/>Script or agent with a member's token"]

    subgraph balto["Balto [Software system]"]
        web["Web app<br/>[Container: React single-page application in TypeScript]<br/>All screens on computer and phone, installable.<br/>Static files and a service worker"]
        ext["Browser extension<br/>[Container: Chrome extension, TypeScript]<br/>Reads MR metadata from GitLab pages,<br/>sends observations, shows a panel on MR pages"]
        backend["Backend service<br/>[Container: TypeScript, Cloud Functions for Firebase]<br/>API: public API with tokens, app API,<br/>changes since, user actions.<br/>Worker: timers, reminders,<br/>requests for a fresh look, digests"]
        db[("Database<br/>[Container: Cloud Firestore]<br/>Observations, timelines, teams, members,<br/>projects, calendar, review plans, tokens,<br/>agreement, job queue, audit log")]
    end

    gitlab["GitLab<br/>[External system]"]
    jira["Jira<br/>[External system]"]
    chat["Chat tool<br/>[External system]"]
    pushsvc["Browser push services<br/>[External system]<br/>Apple, Google, Mozilla"]
    mail["Email service<br/>[External system]"]
    idp["Firebase Authentication<br/>[External system]<br/>Identity provider"]

    member --> web
    member --> ext
    web -- "HTTPS, JSON, polling<br/>[session]" --> backend
    ext -- "HTTPS, JSON<br/>[API token]" --> backend
    otherapp -- "HTTPS, JSON<br/>[API token]" --> backend
    ext -. "Reads pages in the member's browser,<br/>with the member's own session" .-> gitlab
    ext -. "Reads ticket pages<br/>in the member's browser" .-> jira
    backend -- "SMTP: invitations,<br/>join results" --> mail
    mail -- "Email" --> member
    web -- "Firebase web SDK:<br/>Google's window, sign-in link" --> idp
    idp -- "Sign-in link by email,<br/>the proof to the web app" --> member
    backend -- "Admin SDK:<br/>checks the proof" --> idp
    backend -- "Firestore Admin SDK,<br/>job queue" --> db
    backend -- "Chat API" --> chat
    backend -- "Web Push" --> pushsvc
    pushsvc -- "Push" --> web
```

The backend service has no arrow to GitLab or Jira. That is the design: the extension is the only part of Balto that touches them, and it does so inside the member's browser.

## Containers

| Container | Technology | Responsibility | Talks to |
|---|---|---|---|
| **Web app** | React single-page application in TypeScript, installable (a progressive web app), static files | Every screen, on a computer and on a phone, in a layout that adapts to the width: setup, the working agreement, settings with API tokens, Insights. Its service worker caches the app, receives push notifications, runs the buttons a browser shows on them (for example Can't review, Reassign) without opening the app, and opens the action screen on a tap. Links to GitLab. The screens are in the [UI and UX specification](../ux/README.md). | Backend service, browser push services, Firebase Authentication (sign-in only) |
| **Browser extension** | Chrome extension (Manifest V3), TypeScript | Runs only on the base addresses of the company's self-hosted GitLab and Jira, which the admin types or takes from the current page. Reads the open MRs of tracked projects and the state of each MR page, listens for clicks such as "Mark as ready", and sends observations to the API. Shows a Balto panel on MR pages where the lead chooses the reviewer. Holds the member's API token. | Backend service; GitLab and Jira pages in the browser |
| **Backend service** | TypeScript on Node.js, deployed as Cloud Functions for Firebase (2nd generation) in two parts | **The API**, one HTTPS function, serves the public API that the extension and other applications call with a token, and the app API that the web app calls with a session. It checks and stores observations, answers "changes since" for open screens, handles sign-up, invitations, sign-in with a proof from Firebase Authentication, and API tokens, and runs user actions that need an immediate answer, such as reassign. **The worker** runs everything that happens on a clock: turning observations into timelines, naming the reviewer after the grace period, the reminder ladder, requests for a fresh look, digests, sending notifications. | Database, Firebase Authentication, email service, chat, browser push services |
| **Database** | Cloud Firestore, the project's default database, Native mode. Security rules deny every client; only the backend reaches it. | Stores observations unchanged, derived timelines, teams, members, projects and allocations, invite links, sessions, API tokens, the calendar, review plans, agreement versions, notifications, the audit log, and the job queue. | — |

The web app is one codebase that runs in the browser on computers and phones, and can be installed on both. There is no native app. The backend is one codebase, deployed as a few functions. The browser extension is a third, small codebase that shares the API contract.

### Why functions and Firestore

Balto must cost nothing to run ([constitution article 24](../constitution.md)). On Firebase that rules out anything that runs all the time.

| | Cloud Functions and Firestore | Cloud Run, App Hosting or Data Connect |
|---|---|---|
| Cost at rest | Nothing runs and nothing is billed while nobody uses Balto | A minimum instance or a database server is billed by the hour |
| Free quota for one team | Far inside it: about 2 million calls a month, 50,000 reads and 20,000 writes a day | Cloud SQL has no free tier |
| Operation | `firebase deploy`, nothing to patch | The same, plus a database to size |
| Cost to the design | Cold starts. Jobs must fit one call. No SQL, no joins, no unique constraints. | — |

The API and the worker each have their own entry point and meet only in the core and the database. All queries live in `db/`, so a change of store touches one folder.

| Function | Trigger | What it does |
|---|---|---|
| `api` | HTTPS, behind Hosting's `/api/**` rewrite | The public API and the app API |
| `onObservation` | A new observation document | Derives state, holder and timeline, and schedules or cancels jobs, within seconds of the click |
| `worker` | Every minute | Takes the due jobs: grace periods, the reminder ladder, requests for a fresh look, digests |
| `billingGuard` | The budget alert | Switches the project's billing off (D26) |

Long work, such as a replay of every stored observation, runs as a chain of jobs, each small enough to finish in one call.

### Why a browser extension instead of a server connection

| | Extension in the browser | Server connected to GitLab and Jira |
|---|---|---|
| Credentials | None on the server. The extension uses the member's own signed-in session. | A service account and tokens on the server |
| Setup | Each member installs the extension and creates a token | An admin with Maintainer rights registers webhooks |
| What Balto can see | What its members can see | What the service account can see |
| Freshness | As fresh as the last browser that looked. Needs a running Chrome. | Seconds, at any hour |
| Fragility | The reader must follow GitLab's pages across versions | The webhook and API contracts are stable |

The team chose the extension. The design accepts the freshness limit by showing "last seen" on every MR and by holding reminders until a browser has confirmed the state. Because all MR data enters through the public API, a server-side connector could later be added as one more API caller without changing anything else.

### Why user actions run in the API

When an author taps "Reassign", they need to see the result at once. So the API applies user actions directly, inside the request. Everything scheduled runs in the worker. Both use the same core code, so the rules and the audit trail are identical.

In the flows below, "API" and "Worker" are the two parts of the backend service.

## Runtime flows

### An observation becomes a notification

```mermaid
sequenceDiagram
    actor Dev as Member
    participant GitLab
    participant Ext as Browser extension
    participant API as Backend API
    participant DB as Database
    participant Worker as Backend worker
    participant Push as Push and chat
    participant App as Web app

    Dev->>GitLab: Click "Mark as ready"
    Ext->>GitLab: Wait for the change, read the MR
    Ext->>API: POST observation with API token
    API->>DB: Check token and project, store the observation, enqueue a job
    API-->>Ext: Accepted, with what Balto now shows for this MR
    Worker->>DB: Take the job
    Worker->>Worker: Derive state, holder and timeline
    Worker->>DB: Save the timeline, schedule or cancel reminders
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
    participant API as Backend API
    participant DB as Database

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
    participant Worker as Backend worker
    participant DB as Database
    participant API as Backend API
    participant Ext as Any connected extension
    participant GitLab
    participant Push as Push and chat

    Worker->>DB: Reminder job is due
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

### A developer joins through the invite link

```mermaid
sequenceDiagram
    actor Dev as Developer
    participant App as Web app
    participant IdP as Firebase Authentication
    participant API as Backend API
    participant DB as Database
    participant Ext as Browser extension

    Dev->>App: Open the invite link
    Dev->>App: "Continue with Google", or enter the corporate email for a sign-in link
    App->>IdP: Open Google's window, or ask for a sign-in link
    IdP-->>Dev: Google's window, or an email with a one-time link
    Dev->>App: Choose the account, or open the link
    IdP-->>App: The proof (an ID token)
    App->>API: The proof, the purpose "join" and the invite
    API->>IdP: Check the proof with the Admin SDK
    API->>DB: Check the link and the allowed domain
    alt Proof not confirmed or older than 10 minutes, address not verified, link invalid or domain not allowed
        API-->>App: Refused with the reason
    else Accepted
        API->>DB: Start a session for the verified address
        Dev->>App: Enter name and surname
        App->>API: Join
        API->>DB: Create the member, allocate projects
        Dev->>App: Create an API token
        Dev->>Ext: Paste the token, or connect in one step
        Ext->>API: Who am I? Signed in to GitLab as @dev
        API->>DB: Store the GitLab username with the member
    end
```

Balto stores nothing of the proof, and Firebase keeps no session in the browser: the web app signs out of Firebase as soon as it has the proof. Signing in (UC-02) and creating a team (UC-18) use the same steps with another purpose, through `POST /api/app/auth/identity`. Until 25 November 2026 this flow used a six-digit code that Balto emailed through the mail relay.

When the team has no allowed domain, the member is created as "waiting for approval" and no session starts until an admin approves.

## Deployment

Balto is hosted on Firebase, in its own project, and costs nothing to run ([constitution article 24](../constitution.md)). The project is `balto-64c06`, everything runs in the region `europe-west1`, and Balto's address is `https://balto-review.web.app`. The [deployment brief](../deployment/deployment.md) holds the step-by-step procedure, how to publish, and what is set up so far: on 22 November 2026 the project, the database and the Hosting site exist, and no function is deployed. This section records what the hosting means for the architecture.

```mermaid
flowchart LR
    phones["Phones<br/>web app in the browser<br/>or on the Home Screen"]
    browsers["Browsers on computers<br/>web app and extension"]
    dev["Developer's machine<br/>checks, build, firebase deploy"]

    subgraph fb["Firebase project balto-64c06 [Blaze plan, held to zero cost, region europe-west1]"]
        hosting["Firebase Hosting<br/>balto-review.web.app<br/>TLS, the web app's files,<br/>rewrites /api/** to the API"]
        fn["Cloud Functions<br/>api, onObservation, worker,<br/>billingGuard"]
        fs[("Cloud Firestore<br/>default database")]
        sec["Secret Manager<br/>push key, mail and chat credentials"]
        idp2["Firebase Authentication<br/>Google and email link"]
        guard["Budget alert at 1 USD"]
    end

    relay["Mail relay"]
    pushsvc2["Browser push services"]
    chat2["Chat tool"]
    store["Extension distribution<br/>Chrome Web Store, private,<br/>or company policy"]
    gl["GitLab"]
    jr["Jira"]

    browsers -- "HTTPS" --> hosting
    phones -- "HTTPS" --> hosting
    hosting -- "requests under /api/" --> fn
    fn --> fs
    fn --> sec
    guard --> fn
    fn -- "SMTP submission:<br/>invitations, join results" --> relay
    browsers -- "sign-in" --> idp2
    phones -- "sign-in" --> idp2
    fn -- "checks the proof" --> idp2
    fn --> pushsvc2
    fn --> chat2
    pushsvc2 --> phones
    pushsvc2 --> browsers
    store --> browsers
    dev -- "firebase deploy" --> fb
    browsers -. "the member's own session" .-> gl
    browsers -. "the member's own session" .-> jr
```

The project has no arrow to GitLab or Jira. Because Balto's servers never connect to either (decision D6), Balto can run outside the company network.

### What Balto uses in the project

| Thing | Value | Free quota it must stay within |
|---|---|---|
| Project | `balto-64c06` | — |
| Plan | Blaze, with a budget of 1 US dollar and the `billingGuard` cut-off | — |
| Region | `europe-west1` (Belgium) for Firestore and every function. Firestore's location is fixed. | — |
| Address | `https://balto-review.web.app`. Hosting issues the certificate. A custom domain can be connected to the same site later. | — |
| Hosting | The site `balto-review`: the web app's files, and the `/api/**` rewrite to `api`. The project's other sites, `balto-64c06` and `mrreview`, serve nothing. | 10 GB stored, 360 MB transferred a day |
| Functions | `api`, `onObservation`, `worker`, `billingGuard`, Node.js 22, in `europe-west1`. `maxInstances` on each, 256 MB memory. | 2 million calls, 400,000 GB-seconds and 200,000 CPU-seconds a month |
| Scheduler | One job: `worker`, every minute | 3 jobs per billing account |
| Firestore | The default database, Native mode, Standard edition, in `europe-west1`. Delete protection on, point-in-time recovery off. | 1 GiB stored, 50,000 reads, 20,000 writes, 20,000 deletes a day |
| Authentication | Firebase Authentication as the identity provider, with two sign-in methods switched on: Google and email link. Phone and SMS sign-in cost money and stay off. | No charge for these two methods. 25,000 sign-in-link emails a day |
| Secret Manager | The Web Push key pair, the mail and chat credentials, the hashing pepper | 6 active secret versions, 10,000 accesses a month |
| Artifact Registry | The functions' images, with a clean-up policy that deletes all but the newest | 0.5 GB stored |
| Cloud Build | Builds the functions on deploy | 2,500 build-minutes a month |

### Rules that follow from the host

1. **Nothing may cost money.** Only the products above, within their quotas. A new product, a higher instance limit or a second scheduled job is a reviewed decision that states its quota (article 24).
2. **Nothing runs all the time.** No minimum instances, no open streams, no long polling. The web app polls for changes (decision D8).
3. **Every function has an instance limit** (`maxInstances`), so a loop or an attack hits the limit, not the bill.
4. **Every job fits one call.** A job that cannot finish in its time limit splits itself into further jobs.
5. **Writes are idempotent.** A function can run twice for one event. Observations, jobs and notifications carry keys, and a second run changes nothing.
6. **Only the backend touches Firestore.** The security rules deny every read and write from clients. The web app and the extension go through the API (constitution article 13).
7. **Both of Balto's APIs live under `/api/`**, so Hosting can rewrite them to one function and the web app, the extension and phones use one address.
8. **Secrets live in Secret Manager**, never in git, in `.env` files that are deployed, or in function configuration.
9. **A deploy verifies the API, not only the home page.** The script polls a health endpoint of the API over public HTTPS after `firebase deploy`.

### What else the hosting settles

- **The API is a public HTTPS endpoint** (decision D25). Browsers, extensions and phones reach it without VPN. Sessions and API tokens are the only guard. Whether a phone can also reach GitLab for deep links still depends on the company's GitLab.
- **A deploy causes no downtime.** Requests move to the new version as it is ready. A request may meet a cold start of a second or two.
- **Mail goes out on the submission port.** Google Cloud blocks outgoing port 25, and a fixed outgoing address costs money, so the company's relay must accept authenticated submission on port 587 or 465 from any address. Only invitations and the result of a request to join go this way.
- **Sign-in needs no relay, except by code.** Firebase Authentication emails the sign-in link itself, from `noreply@<project>.firebaseapp.com`, and Google and Microsoft sign-in send no email. The sign-in code (UC-02 A8) goes through Balto's mail relay, and is not offered where none is configured. Balto's address must be among the authorised domains of Firebase Authentication.
- GitLab and Jira are self-hosted at addresses that are not known when the extension is built. So the extension ships with access to Balto's own address only, and asks Chrome for access to the GitLab and Jira base addresses at run time, when the user clicks "Take from current page" or "Allow". Chrome grants such access only on a user's click.
- GitLab and Jira may be reachable only inside the company network. Only the members' browsers need to reach them.
- The extension is distributed privately: an unlisted or private Chrome Web Store entry, or forced installation by company browser policy. This is an open decision.
- The web app needs no distribution. A member opens Balto's address on a computer or a phone and can install it from the browser. On an iPhone or iPad, push needs Balto on the Home Screen ([notifications](../ux/notifications.md)).
- Invite links and sign-in links point at Balto's address. A sign-in link lands on `/signin/link`.

### Open points

The decisions among these are open decisions 12 and 24 to 27 in the [plan](../plan.md), section 7.

| Open point | Why it matters |
|---|---|
| **Data location.** Member names, corporate email addresses, MR titles and ticket summaries would be stored in Google Cloud, outside the company's infrastructure. The region is settled: the database was created in `europe-west1` on 22 November 2026 and cannot be moved. | Someone at the company must still agree before real data is stored. A different region would mean a new project. |
| **Custom domain.** The address is `balto-review.web.app`. Whether a company domain replaces it is open. | Invite links and the extension's permissions use the address. Changing it later means a new extension release. |
| **Mail from Google Cloud.** The relay must accept authenticated submission from changing addresses. | Without it, invitations by email and the mails with the result of a request to join are not sent. Sign-in does not depend on it since 25 November 2026: Firebase Authentication sends the sign-in link. |
| **Google's window in the installed app on an iPhone.** The emailed link opens in Safari there, so the installed app relies on "Continue with Google". | It has not been tested on a device yet. |
| **Backups without cost.** Firestore's managed backups and point-in-time recovery are billed. | Stored observations are the source of every timeline. If they are lost, extensions can resend only the last 24 hours. |
| **Who owns the billing account and the budget alert.** | The cut-off switches Balto off. Someone must be told and decide what happens next. |
| **Use in practice.** Reads, writes and function time measured over the first weeks. | The quotas are generous for one team, but a polling loop or a replay can use a day's reads quickly. |

## Failure behaviour

| What fails | What Balto does |
|---|---|
| No browser with the extension is running | Nothing new is observed. Every MR shows when it was last seen. Reminders are held. The first browser to start catches up, and clocks use GitLab's own times. |
| GitLab is unreachable from browsers | The same as above, with a stale-data banner after 30 minutes. |
| GitLab's pages change with a new version | The extension reports "reader out of date" and sends nothing for the parts it cannot read. Admins are alerted. Balto shows the affected data as old instead of guessing. |
| A function fails or times out | The call is retried, and idempotency keys make the retry harmless. A job that keeps failing is marked failed and shown to admins. |
| Firebase or the region is down | Extensions keep the latest observation of each MR for up to 24 hours and send it afterwards. Clients show "offline" with their last data. When it is back the worker processes the backlog, and reminders that became due are sent once. Beyond 24 hours, extensions re-read the open MRs, and clocks use GitLab's own times. |
| A free quota is used up for the day | Firestore refuses further reads or writes until the quota resets, and the API reports unhealthy. Extensions keep and resend. The cause is found and fixed. A quota is not paid for without an amendment. |
| A cost appears and the budget alert fires | `billingGuard` switches billing off, which stops the functions. Balto is down until a person decides. Extensions keep and resend what they can. |
| A function's instance limit is reached | Further requests get an error and are retried by the extension or the app. |
| The custom domain's certificate cannot be issued | Browsers and phones refuse the connection on that domain. The `web.app` address keeps working. |
| Chat or push is down | That channel is skipped and retried. Other channels and the core keep working. A reminder that reached nobody is marked undelivered and shown to the author. |
| A browser dropped its push registration, or push is blocked on a device | That device gets no push. The member's device list shows its state, and the app registers again when it is next opened, if the browser allows. The inbox holds every notification. A member with no working channel is listed as unreachable. |
| An API token expired or was revoked | That extension stops sending and shows "Reconnect". Other members' extensions keep the data current. |
| An extension sends wrong data | Every observation is stored with its sender. An admin can exclude a token's observations, and the timelines are rebuilt without them. |
| Firebase Authentication is unreachable | Nobody new can sign in, create a team or join, and the sign-in screen says so. Existing sessions, tokens and every review feature keep working. |
| The mail relay is down | Invitations by email and the mails with the result of a request to join are not sent. Sign-in, creating a team and joining through the invite link keep working, because they do not use the relay. |
