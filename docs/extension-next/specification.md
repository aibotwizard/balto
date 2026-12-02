# Extension-next: specification

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in `extension-next/`, not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))
**Read with:** [overview](README.md), [UX specification](ux.md), [plan](plan.md), [prototype](prototype/index.html)

Extension-next is Balto as **one Chrome extension and nothing else**. There is no Balto server, no web app address, no database and no join link. The company's self-hosted GitLab is the only system the extension talks to: it reads merge requests (MRs) from it with the member's own signed-in session, and it keeps the team's few shared settings in a small GitLab project.

Since 1 December 2026 the same source also builds a VS Code extension, for a workspace that reaches GitLab without a sign-in. [Section 11](#11-in-vs-code) says what differs there; sections 1 to 10 describe the Chrome extension.

The current product (the Go server, the web app and the current extension) is not touched by this proposal. Extension-next is built beside it in `extension-next/` until a person decides which one stays.

## 1. Why, and what it costs

| | Today | Extension-next |
|---|---|---|
| To start using Balto | Run a server, create a team, share a link, join, create a token, connect the extension | Install the extension and open GitLab |
| Who you are | A name you type; a member token per device | Your GitLab user |
| Who is in the team | Whoever opened the join link | The members of one GitLab project, the team space |
| Where MR data lives | Copied into Balto's SQLite file as observations | In GitLab only. The extension keeps a disposable cache |
| How fresh it is | As fresh as the last browser that reported | Read from GitLab by the browser that shows it |
| Who names the reviewer | Balto's server, 5 minutes after "ready" | The author, with one click on Balto's suggestion. GitLab's reviewer field is the only record |
| Notifications | Server-side: in-app inbox, push and chat are planned | Chrome's own notifications, from each person's browser |
| Phone | Every screen works on a phone | **None.** A Chrome extension does not run on a phone |
| Chrome closed | Reminders are still decided on the server | Nothing happens until Chrome runs again |
| To operate | A VM or container, backups, upgrades | Nothing |

**What is given up, plainly:** the phone, notifications while Chrome is closed, one chat message per MR, and other browsers than Chrome and its relatives (Edge, Brave, Arc). Section 6 lists every use case and what happens to it.

## 2. Principles

1. **GitLab is the only backend.** Every fact about an MR is read from GitLab when it is needed. Nothing about an MR is stored anywhere else as a record.
2. **Derive, do not store.** Holder, clocks, timeline, queue order and the next developer are computed in the browser from GitLab's data and the team's files, by a pure core. The same inputs give the same answer in every member's browser.
3. **Each browser speaks only to its own user.** A reminder for Ana is produced by Ana's browser. No browser sends anything to another person, so nothing needs a coordinator and nothing is sent twice.
4. **A person clicks before anything changes in GitLab.** The extension never changes GitLab by itself, on a timer or in the background.
5. **It works alone.** Without a team space the extension shows and reminds about the member's own MRs with default settings. A team is an addition, not a condition.

## 3. Where every kind of data lives

| Data | Lives in | Written by | Read by |
|---|---|---|---|
| MRs: state, draft, author, reviewers and each reviewer's review state, approvals, pipeline, size, labels, target branch, open threads, and the times of each step | GitLab | People, in GitLab | Every member's extension, through `/api/v4` |
| Who reviews an MR | GitLab's reviewer field | The extension, after a click (section 5) | Everyone |
| Who is in the team, and who is an admin | The members of the team space project in GitLab. Maintainers and owners are admins | People, in GitLab | Everyone |
| Working agreement, tracked projects, public holidays, Jira address | `team.json` in the team space, on the protected default branch | An admin's extension, as a commit | Everyone |
| A member's working hours, time off, availability, general sparring partner, commitments, declined MRs, the review plans of tickets they lead, and their answers as a sparring partner | `members/<username>.json` in the team space, on the branch `members` | That member's extension only, as a commit | Everyone |
| The agreement's history, and who changed what | The team space's commit history | GitLab | Everyone |
| Notification log, daily cap counter, snoozes, dismissed MRs (a key, a time, a round and a flag), review session, what the icon opens, the member's Jira address, theme | `chrome.storage.local` in that browser | The extension | That browser only |
| Cache of MRs, timelines and the 90-day history for Insights | `chrome.storage.local` in that browser (as built; IndexedDB if the 90-day history of E5 outgrows it). It can be deleted at any time and is rebuilt from GitLab | The extension | That browser only |

Three rules follow from the table.

- **One writer per file.** Only a member's own extension writes their member file, so two people never write the same file. `team.json` is written by admins only; a second admin who saves at the same time is refused by GitLab (`last_commit_id`) and sees the newer version first.
- **No free text and no reasons.** The files hold IDs, dates, times and settings. Time off has no reason field, so nobody can read one (AGENTS.md rule 17). A commitment names a project ID and an MR number, never a title.
- **Nothing in the files is secret.** There are no tokens and no hashes, because there is nothing to sign in to.

### 3.1 The team space

The team space is one small GitLab project, by default named `balto-team` in the team's group. An admin creates it from the extension with one click; it carries the topic `balto-team`, so every member's extension finds it by itself.

```text
balto-team/                     (default branch, protected: admins)
  team.json                     agreement, projects, holidays, Jira address
balto-team/                     (branch "members": developers may push)
  members/teo.json
  members/ana.json
```

`team.json`, schema 1, as built (`extension-next/src/teamspace/schemas.ts`):

```json
{
  "schema": 1,
  "name": "Payments",
  "projects": [{ "path": "payments/api" }, { "path": "payments/web" }],
  "agreement": {
    "version": 3,
    "publishedAt": "2026-11-20T08:00:00.000Z",
    "publishedBy": "ana",
    "responseTargetHours": 4,
    "escalationBufferHours": 2,
    "reminderCapPerDay": 3,
    "openReviewLimit": 5,
    "sparringLimit": 2,
    "hintSizeLines": 400,
    "digestTime": "09:00",
    "preWeekendTime": "15:00",
    "urgentLabel": "urgent",
    "authorOpenMrLimit": null,
    "projectTargets": [{ "path": "payments/web", "responseTargetHours": 8 }]
  },
  "holidays": ["2026-12-25"],
  "jiraUrl": null
}
```

Projects are named by path only: GitLab's API takes the path wherever it takes an id. Every Developer of the team space reviews in every tracked project; per-project allocations are left out until a team asks for them. A holiday is a date with no name, so no text is stored.

`authorOpenMrLimit` (UC-03 A1, off when null) and `projectTargets` (UC-03 A2) may be missing: a `team.json` written before they existed reads as no limit and no project targets. Each published version is one commit of `team.json`; the history of the agreement is read from those commits, and a commit that changed only the projects keeps the version.

Without a team, the member's own way of working (response target, escalation buffer, reminder cap, digest and pre-weekend times, the urgent label) is kept in `chrome.storage.local` with the other settings of this browser. A team's agreement replaces it while the member is in the team.

`members/teo.json`, schema 1, as built:

```json
{
  "schema": 1,
  "workingHours": { "mon": { "from": "08:00", "to": "17:00" }, "tue": { "from": "08:00", "to": "17:00" }, "wed": { "from": "08:00", "to": "17:00" }, "thu": { "from": "08:00", "to": "17:00" }, "fri": { "from": "08:00", "to": "16:00" } },
  "timeOff": [{ "from": "2026-12-21T23:00:00.000Z", "to": "2027-01-02T23:00:00.000Z" }],
  "availability": { "state": "available", "until": null },
  "generalPartner": "ana",
  "commitments": [{ "project": "payments/api", "iid": 131, "round": 1, "by": "2026-11-27T14:00:00.000Z", "made": "2026-11-27T09:10:00.000Z" }],
  "declined": [{ "project": "payments/api", "iid": 118, "reason": "wrong_person", "at": "2026-11-25T10:00:00.000Z" }]
}
```

The username is the file's name, not a field. `reason` is a fixed word, never text. The review plans (`plans`, `partnerOn`) come with phase E5; until then the schema refuses them, and adding them is a schema change.

Both files are closed schemas: an unknown field is refused, as in today's public API. A file the extension cannot read is ignored with a banner, never guessed. Entries that are over (a commitment of a merged MR, time off in the past) are removed by the owner's extension at its next write.

Allocation (who reviews in which project) defaults to the team members who have at least the Developer role in that GitLab project. `allocations` overrides it per project.

A team member who has not opened Balto yet has no member file. They still appear, with the default working hours, and can be named as reviewer. They get no reminders, because they have no extension, and the Team screen says so.

### 3.2 What the extension reads from GitLab

All reads are `GET` requests to `/api/v4` on the team's GitLab address, as today (decision D28).

| Purpose | Request | How often |
|---|---|---|
| Who am I | `/user` | At start |
| My MRs | `/merge_requests?scope=all&state=opened&reviewer_username=…` and `…&author_username=…` | Every 2 minutes while Chrome runs, and at once when the member acts on a GitLab page |
| The team's MRs | Per tracked project, `/projects/:id/merge_requests?state=opened&updated_after=…` | Every 10 minutes |
| One MR in detail | Its reviewers, approvals and system notes | When it changed, and immediately before a reminder about it |
| The team space | The file trees of both branches, then only the files whose content changed | Every 5 minutes |
| Team members and roles | `/projects/:id/members/all` of the team space | Every hour |

From notes the reader keeps only the kind, the author and the time; from a description only the Jira keys and the evidence flag (constitution article 12, unchanged).

## 4. How it works

```mermaid
flowchart LR
    subgraph chrome["One member's Chrome"]
        sw["Service worker:<br/>sync, core, dispatcher"]
        ui["Popup · side panel · full view"]
        cs["Content script on GitLab:<br/>panel, writes"]
        db[("Local cache<br/>and settings")]
    end
    gitlab[("Self-hosted GitLab:<br/>MRs, members, team space")]

    sw -- "GET /api/v4, the member's session" --> gitlab
    cs -- "after a click: reviewer field,<br/>commit to the team space" --> gitlab
    sw <--> db
    ui <-- "messages" --> sw
    cs <-- "messages" --> sw
    sw -- "chrome.notifications,<br/>badge" --> user(["The member"])
```

| Part | Job |
|---|---|
| **Core** (pure TypeScript) | Working clock, timeline engine, holder rules, `chooseReviewers`, the reminder ladder, agreement and plan rules, percentiles. No network, no storage, no reading the current time. It is the TypeScript core that ran before the Go port (git commit "Copy of Balto before the Go port", `legacy/backend-ts/src/core`), with its tests. |
| **GitLab port** | The only code that knows GitLab's addresses and answers: the reader of today's extension, plus a writer for the reviewer field and for the team space files. |
| **Team space** | Reads and validates `team.json` and the member files; writes the member's own file. |
| **Sync** | Decides what to read and when, on Chrome's alarms and on events from GitLab pages. Keeps the cache. |
| **Evaluator** | Gives the core the cached MRs, the team's files and the time, and gets back each MR's holder, clock, allowed actions and due reminders. |
| **Dispatcher** | The only code that shows a notification. It holds the daily cap, the working-hours rule and the fresh read before sending (AGENTS.md rule 4, unchanged). |
| **Views** | Popup, side panel, full view and the panel on GitLab's page. They show what the evaluator returns and compute nothing (rule 5, in its new form). |

**Chrome stops the service worker when it is idle.** So nothing is kept in memory between events: every run starts from the cache and the alarm that woke it.

**Fresh before speaking.** Before a reminder is shown, the extension reads that MR again. If the holder changed, nothing is shown. This replaces the 30-minute rule: a reminder is never based on something older than a few seconds.

**Who sees what, without a server.** Every rule of the ladder names one recipient. That recipient's browser works it out:

| Moment | Whose browser notices | What it shows |
|---|---|---|
| Review requested | The reviewer's | One notification |
| Target missed | The holder's | One reminder with actions |
| Target plus buffer | The author's | "Reassign?" with the next developer |
| Commitment missed | The reviewer's and the author's | A reminder; the reassign offer |
| MR ready, no reviewer for 5 working minutes | The author's | "Ben is next. Set Ben as reviewer?" |
| Daily digest, the list before the weekend | Each member's | Their own list |
| Needs owner, reader out of date | Each admin's | One notification |

One person with Chrome on two computers may see a reminder on both. Handling it on one clears it on the other at its next read.

## 5. What the extension changes in GitLab

Today the extension changes one thing: the reviewer field, after a click. Extension-next keeps that and adds its own files.

| Change | When | How |
|---|---|---|
| Set, replace or re-request a reviewer | After the member clicks "Set as reviewer in GitLab", "Take it", "Hand off to Ben" or "Hand back" | `PUT /projects/:id/merge_requests/:iid` with the reviewer IDs, from the GitLab page |
| Commit the member's own file to the team space | After the member saves hours, time off, a commitment, a plan | Repository files API, branch `members` |
| Commit `team.json` | After an admin publishes | Repository files API, default branch |
| Create the team space | After an admin clicks "Create the team space" | `POST /projects`, then the branch and the topic |

**Never:** approve, merge, close, comment, label, edit a description, or touch a file outside the team space (rule 1, in its new form).

Take-over and hand-off change GitLab's reviewer field. Today they are recorded in Balto while GitLab still shows the earlier reviewer; that second record disappears, and with it the cases where the two disagree (UC-05 E2, UC-06 A5).

## 6. Every use case, and where it goes

**Kept** means the behaviour and its rules stay. **Changed** names what differs. Phase 2 and 3 use cases are not built today either; they are listed so nothing is forgotten.

| Use case | In extension-next | How |
|---|---|---|
| UC-01 Base addresses, history import | Changed | The GitLab address is the one the member allows in Chrome. Jira's address is in `team.json`. The 90-day history is read by each browser when Insights is first opened. |
| UC-02 Join a team through its link | **Gone** | Being a member of the team space in GitLab is being in the team. The extension finds it. |
| UC-03 Working agreement | Kept | An admin edits it in the full view; publishing is a commit to `team.json`. The history is the commit history. The preview against the last 30 days is computed in the admin's browser. |
| UC-04 Track an MR and its holder | Changed | No observations are stored. The holder is derived from GitLab at each read, with GitLab's own times. |
| UC-05 Name the reviewer | Changed | The pick is the same rule. It becomes a suggestion to the author, who sets it with one click. Nothing is assigned without a click. |
| UC-06 Work the review queue | Kept | Side panel and popup. "Take it" sets the member as reviewer in GitLab. |
| UC-07 Acknowledge or hand off | Kept | A commitment is written to the reviewer's member file. A hand-off replaces the reviewer in GitLab. "Wrong person" is written to the member file. |
| UC-08 See what blocks me | Changed | "My MRs" is kept. A nudge to another person is not possible without a server: the reviewer's own browser reminds them. The author gets the reassign offer instead. |
| UC-09 Escalate overdue reviews | Changed | Each step is noticed by its recipient's browser (section 4). |
| UC-10 Hand an MR back | Changed | The author clicks "Hand back": the extension re-requests the review in GitLab. |
| UC-11 Land an approved MR | Kept, Phase 2 | "Ready to merge" is shown to the author. Balto never merges. |
| UC-12 Working days, time off, availability | Kept | In the member file. Reasons for time off are not stored at all. |
| UC-13 Team health | Changed | Computed in each browser from GitLab. The screens show team numbers and the member's own, never another person's (rule 3). |
| UC-14 Jira context | Kept, Phase 2 | As today: keys from the MR, the Jira page read in the browser. |
| UC-15, UC-16, UC-17 Lanes, automated checks, verification | Kept, Phases 2 and 3 | Same rules in the core; lane settings in `team.json`. |
| UC-18 Create a team | Changed | "Create the team space": one GitLab project. |
| UC-19 Share and rotate the join link | **Gone** | An admin adds or removes people in GitLab. |
| UC-20 Members | Changed | Read from GitLab. Removing someone is done in GitLab. |
| UC-21 Projects | Kept | The list in `team.json`. "Track this project" from the popup, by an admin. |
| UC-22 Review plans | Kept | A plan is in its lead's member file; a partner's answer is in the partner's file. |
| UC-23 API tokens | **Gone** | There is no Balto API. |
| UC-24 Keep MRs up to date from the browser | Changed | The reading stays; the sending to Balto goes. |
| UC-25 Choose the reviewer from the GitLab page | Kept | The panel on the MR page, unchanged in purpose. |
| UC-26 Add an MR by hand | **Gone** | It existed for members without the extension. |
| UC-27 Return to my teams on this device | Changed | A team switcher lists the team spaces the member belongs to. |
| Notification ladder | Changed | Chrome notifications and the inbox. No chat message, no phone push. |

**New use cases, proposed** (the text is in [ux.md](ux.md), section 3, for a person to accept):

- **UC-28 Set up Balto in this browser:** allow the GitLab address, be recognised as the signed-in GitLab user, choose a team space or "only my MRs".
- **UC-29 Create or find the team space.**
- **UC-30 Use Balto alone:** no team space, the member's own MRs, default agreement and hours kept in the browser.

## 7. Rules that change

The constitution and AGENTS.md are **not edited by this proposal**. If a person accepts extension-next, these amendments come with the first phase.

| Rule today | In extension-next |
|---|---|
| 1. The extension may change GitLab in one way only: the reviewer field | Two ways: the reviewer field of an MR, and Balto's own files in the team space. Both only after a click. Never approve or merge: unchanged. |
| 5. No business rules in the web app or in the extension | No business rules in a view. The rules live in the extension's pure core. |
| 6. Never edit or delete stored observations | Nothing is stored to edit. State is derived from GitLab at each read. |
| 7. The backend never calls GitLab | There is no backend. The extension reads GitLab with the member's session. Still no webhook, no service account and no credentials on a server. |
| 14. One team's data never reaches another team | GitLab's permissions decide who can read a team space and its projects. |
| 15, 20. Secrets only as hashes; API tokens | There are no Balto secrets. If a GitLab access token is used (decision N2), it stays in that browser's extension storage, never reaches a page and is never logged. |
| 22. One binary and one SQLite file | One extension, no server, no outside service, no code loaded from the network, no connection except to the team's GitLab and Jira. |
| Constitution article 13, the same behaviour on a computer and a phone | A computer with Chrome only. |
| Unchanged | 2, 3, 4, 8, 9, 10, 11, 12, 13, 16, 17, 18, 19, 21 |

## 8. Permissions and privacy

- **Chrome permissions:** `storage`, `alarms`, `notifications`, `sidePanel`, `scripting`, `activeTab`. Host access is optional and asked at run time for exactly the team's GitLab address, and Jira's if set, as today.
- **Nothing leaves the company.** The extension connects to the team's GitLab and Jira only. No analytics, no error reporting, no fonts or scripts from the network.
- **What a browser holds:** a cache of MR metadata the member can already see in GitLab. "Forget everything in this browser" in Settings deletes it.
- **What a teammate can see that they could not before:** working hours and time-off dates in the member files, as in today's team calendar. Never a reason.

## 9. Decisions for a person

| # | Decision | Recommendation |
|---|---|---|
| N1 | Is extension-next the product, or an option beside the server? | Build it beside the server through phase E3 (the member's own MRs, alone). Decide after two weeks of real use. |
| N2 | How does the extension authenticate to GitLab? With the browser's session only, or with a GitLab access token the member pastes? | Session first: nothing to set up. Offer the token as a fallback in Settings if spike S1 shows that writes with the session are refused. |
| N3 | Where do the team's files live: a project of their own, a branch of an existing project, or a wiki page? | A project of their own. It keeps Balto's commits out of code repositories and starts no pipeline. |
| N4 | One branch, or a protected one for `team.json` and an open one for member files? | Two branches, so GitLab itself stops a non-admin from changing the agreement. |
| N5 | Does the author confirm every pick, or may the extension set the reviewer by itself? | The author confirms. A background write to GitLab would break "a person clicks first". |
| N6 | How is the extension installed and updated without a server to download it from? | The Chrome Web Store as an unlisted item: it holds no company data and updates by itself. A company that forbids the store can force-install it by policy. |
| N7 | May "Urgent" and the lane be GitLab labels the extension reads? | Yes, read only. The team names the label in the agreement and sets it in GitLab. |
| N8 | Marks on GitLab's MR list (a holder and a clock on each row)? | Later, off by default. It needs knowledge of GitLab's list markup, which changes between versions. |
| N9 | What happens to the server and the web app? | Keep both until N1 is decided. Nothing in this plan removes them. |

## 10. Risks, and how each is settled before building

Each is a spike in [phase E0 of the plan](plan.md#e0-spikes-on-the-teams-gitlab), run on the team's real GitLab before any feature is written.

| # | Risk | If it fails |
|---|---|---|
| S1 | GitLab may refuse a write made with the session and the page's CSRF token: the reviewer field, a commit to the team space | Use a GitLab access token for writes (N2) |
| S2 | The service worker's `GET` requests may not carry the session cookie on this GitLab | Read through the content script of an open GitLab tab, or use a token |
| S3 | A Developer may not be allowed to create the project, or to push to the branch `members` | An admin creates the team space and its branch once; the extension says exactly what is missing |
| S4 | Opening the side panel from a click on a notification may be refused by Chrome | The click opens the MR in GitLab, where the panel is; the side panel is ready when the member opens it |
| S5 | Ten browsers reading the same projects may reach GitLab's rate limits | Longer intervals, `updated_after`, and no detail read for an MR that did not change |
| S6 | Re-requesting a review may have no REST request in the team's GitLab version | "Hand back" opens the MR and points at GitLab's own button; the extension notices the result |
| S7 | The reader breaks when GitLab is upgraded | As today: "reader out of date" is shown, nothing is guessed, admins are told |

## 11. In VS Code

**Asked for and built on 1 December 2026.** The same extension-next also runs in VS Code, from the same source, beside the Chrome extension. This section says what differs from sections 1 to 10; what is not named here is the same. How it is built is in [Extension-next in VS Code](vscode.md), what the member sees is in [UX, section 14](ux.md#14-balto-in-vs-code), and how to install it is in [Install Balto in VS Code](vscode-install.md).

### 11.1 What it is, and what it assumes

Balto for VS Code is one VS Code extension and nothing else: no server, no account, no token. It is for a developer whose workspace, typically a dev container, **reaches the team's GitLab without a sign-in.** The extension runs in that workspace and calls GitLab's REST interface from there.

That assumption is the whole of its authentication. Balto does not sign in, holds no credential, and has no setting for one. If GitLab does not name a user for a request from the workspace, Balto shows no merge request and says why ([UX, section 14.3](ux.md#143-setup)).

The five principles of section 2 hold unchanged. Principle 3 reads: each **VS Code** speaks only to its own user. Principle 4 is unchanged: a person clicks before anything changes in GitLab.

| | Chrome | VS Code |
|---|---|---|
| To start using Balto | Install, open GitLab, allow the address, choose a team | Install, choose a team |
| Who you are | The GitLab user signed in in the browser | The GitLab user GitLab names for the workspace's requests |
| The GitLab address | The one the member allows in Chrome | The setting `balto.gitlabUrl`, else the environment, else the git remote of the workspace |
| How a write reaches GitLab | Through a GitLab page with its CSRF token, or with an access token | Straight from the extension, with no token of any kind |
| Notifications | The operating system's, through Chrome | VS Code's own, in the VS Code window |
| While it is closed | Nothing happens until Chrome runs again | Nothing happens until VS Code runs again |

### 11.2 Where data lives

The table of section 3 holds, with one change: what Chrome keeps in `chrome.storage.local`, VS Code keeps as files in the extension's own folder (`globalStorageUri`), or in the folder the setting `balto.dataFolder` names.

| File | Holds |
|---|---|
| `settings.json` | The GitLab address, who the member is (id, username, name, the address of their avatar), alone or which team space, the notification choices, the member's own Jira address, "My way of working" |
| `cache.json` | The cache of open MRs and the team space. Disposable; rebuilt from GitLab |
| `log.json` | The notification log, the daily cap counter, the inbox, snoozes, dismissed MRs, the review session |
| `local.json` | The member's hours, time off and availability while they work alone |
| `focus.json` | The MR a notification asked the view to show |
| `alarms.json` | When each timer last ran, in any window |
| `lock/` | A folder that exists while one window writes |

- **The same data as in Chrome, and no more:** titles, people and states. Never code, diffs, comments or descriptions (rule 2). No token is in any file, because there is none.
- **Each file is written whole and swapped in,** so another window never reads half of one.
- **In a dev container the folder is inside the container.** Rebuilding the container forgets these files: the team is asked again, and what was dismissed or snoozed returns. What is saved for the team is in GitLab and is not affected. `balto.dataFolder` can name a folder that outlives the container.

### 11.3 What it reads, from GitLab and from the workspace

**From GitLab:** the same requests as section 3.2, through the same reader and the same guard. They are sent by the extension host with the header `Accept: application/json`, no cookie and no token. A request that gets no answer in 20 seconds is given up.

**From the workspace,** to find the address and the branch, and nothing else:

| What | Why |
|---|---|
| The setting `balto.gitlabUrl` | The member's own word for the address |
| The environment variables `BALTO_GITLAB_URL`, `GITLAB_URL`, `GITLAB_HOST`, `CI_SERVER_URL` | The address, when the setting is empty. No other variable is read |
| `.git/config` of each folder of the workspace (for a worktree, the file its `.git` names) | The remotes: where the GitLab may be, and which project the folder is |
| `.git/HEAD` of each folder | The branch that is checked out, to name its MR in the status bar |

No other file of the workspace is opened. Balto runs no `git` program.

**Using a found address.** The member's setting is used as it is. An address from the environment or a git remote is only a candidate: Balto asks `GET /api/v4/user` there and uses the address only if GitLab names a user. A host that is not the team's GitLab receives that one request and no other.

**How often.** The timers of section 4 are the same (the member's MRs every 2 minutes, the team every 5, reminders every minute). They are times kept in `alarms.json`: every VS Code window looks every 30 seconds and runs only what is due and has not run in another window.

### 11.4 What it changes in GitLab

The same four changes as section 5, after the same clicks, through the same guard: the reviewer field, the member's own file, `team.json`, and creating the team space. **Never** approve, merge, close, comment, label or edit a description.

What differs is the way: the write goes from the extension host as `POST` or `PUT` with `Accept` and `Content-Type` and nothing else. There is no GitLab page in between and no "Open GitLab in a tab" state. If GitLab refuses the write, the row says so in GitLab's own words.

### 11.5 Use cases

Every row of section 6 holds in VS Code as it does in Chrome, with these differences.

| Use case | In VS Code | How |
|---|---|---|
| UC-28 Set up Balto | Changed | Steps 1 and 2 (allow the address, be recognised) need no action. Step 3, the team, is the same. Replaced by UC-36 |
| UC-28 A1 What the icon opens | Not applicable | There is no popup. The icon in the activity bar opens the view |
| UC-25 Choose the reviewer from the GitLab page | Changed | There is no GitLab page in VS Code. The status bar names the MR of the branch that is checked out; a click opens its row, which has the same actions |
| UC-06 A6 Shortcuts to GitLab | Kept | A link opens in the member's browser |
| UC-31, UC-32, UC-33, UC-34, UC-35 | Kept | The same screens |
| Notification ladder | Changed | VS Code's notifications. Not in the operating system; no sound; no "keep on screen" |

**New use case, proposed** (the text is in [UX, section 14.7](ux.md#147-proposed-use-case), for a person to accept):

- **UC-36 Use Balto in VS Code:** the address is found, GitLab names the member without a sign-in, the member chooses a team once, and the view, the status bar and VS Code's notifications do what the side panel, the icon and the notifications do in Chrome.

### 11.6 The rules, in VS Code

No rule of AGENTS.md is changed or set aside for VS Code. This is how each rule that touches it is held, and what checks it.

| Rule | In VS Code | Checked by |
|---|---|---|
| 1. Never approve or merge; the reviewer field only after a click | The same guard and the same handlers as Chrome. No timer reaches a writer | `src/gitlab/guard.test.ts`, `src/vscode/host.test.ts` ("rule 1") |
| 2. Never store or send diffs, file contents, comment or description text | The same reader. From the workspace only `.git/HEAD` and `.git/config` are read | `src/vscode/detect.test.ts` |
| 4. Only the dispatcher notifies | A VS Code notification is shown in one line of `extension.ts`, reached only through the engine's port, which only the dispatcher calls | `src/architecture.test.ts` ("rule 4 in VS Code") |
| 5. No business rules in a view | The view is the Chrome screens. `Snapshot.host` decides words and which panels exist, never a rule | `src/vscode/view.test.ts` |
| 19. "Reader out of date", never a guess | The same reader. When GitLab names no user, no user is guessed | `src/vscode/host.test.ts` ("UC-36 A2") |
| 20. Never store a token in clear, log one, or let one reach a web page | There is no token. A message from the view that carries one is refused before anything is kept; no code of the extension can put a token on a request | `src/vscode/host.test.ts` ("rule 20"), the build check in `build.mjs`, `e2e/vscode.spec.ts` ("rule 20") |
| 21. Never hard-code a GitLab or Jira address | The address comes from the setting, the environment or the git remote | `src/architecture.test.ts` ("rule 21") |
| 17, 18 | Unchanged: the same core | The core's tests |

### 11.7 Permissions and privacy

VS Code has no permission question for an extension. What the extension can do is stated here instead.

- **The manifest:** it runs in the workspace (`extensionKind: workspace`), starts when VS Code has started, and contributes one view, seven commands and two settings. It does not run in an untrusted workspace or in a virtual one.
- **Connections:** to the team's GitLab, from the extension host. A link to GitLab or Jira is handed to the member's browser; only `http` and `https` addresses are. No analytics, no error reporting, nothing loaded from the network.
- **The view is a page without a network.** Its content security policy allows its own script and stylesheets and no connection at all. Everything it shows comes from the extension host as messages, and what it may ask is a closed list: an engine message, opening a web address, the full view, copying, a yes-or-no question, and the MR of the branch.
- **What VS Code holds:** the files of section 11.2. "Forget everything in this VS Code" in Settings deletes them.
- **Who Balto says you are** is whoever GitLab names for the workspace's requests. In a container shared by several people, all of them are that one GitLab user to Balto, as they are to GitLab.

### 11.8 Decisions for a person

| # | Decision | Recommendation |
|---|---|---|
| N10 | Is UC-36 accepted as written? | Yes, after reading it. It was written with the build, not before it |
| N11 | May Balto use an address it found, without asking? | Yes, when GitLab named a user there, as built. A team that wants the address fixed sets `balto.gitlabUrl` in `devcontainer.json` |
| N12 | Is "the workspace reaches GitLab without a sign-in" the only way in, or is a token wanted as a fallback, as in Chrome (N2)? | The only way, as asked for. A token would bring rule 20 back as something to guard; decide again only if a team cannot give its containers that access |
| N13 | Where is Balto's data kept in a dev container? | In VS Code's folder for the extension by default; a team that rebuilds containers often mounts a volume and names it in `balto.dataFolder` |
| N14 | How is the extension given to the team? | As the `.vsix` built from this repository, until N1 and N6 are decided. A marketplace listing or a private registry is a later decision |
| N15 | Are reminders inside the VS Code window enough, with none in the operating system? | Accept it: VS Code offers an extension nothing else. A member who wants the operating system's notifications uses the Chrome extension beside it |

### 11.9 Risks

None of these was tried on a real GitLab or in a real dev container. Each belongs with the spikes of phase E0.

| # | Risk | If it fails |
|---|---|---|
| S8 | The workspace does not in fact reach GitLab without a sign-in, or reaches it as nobody | The view says "GitLab did not say who you are." Balto cannot be used there until the workspace has that access, or N12 is decided otherwise |
| S9 | GitLab accepts reads from the workspace but refuses writes (the reviewer field, the team space's files) | Reading and reminding work; a click that writes shows GitLab's refusal. The member sets the reviewer in GitLab |
| S10 | The folder of Balto's files is on a file system where a folder lock or change notices do not work (some container mounts) | Two windows may read GitLab twice. The view still reads again every 30 seconds |
| S11 | A found address is a GitLab, but not the team's (a mirror, a second installation) | Balto would show that GitLab's MRs. The member sets `balto.gitlabUrl` |
| S12 | Many VS Code windows and browsers of one member each remind them | Each host reminds once. Chrome and VS Code do not know of each other: a member who runs both gets each reminder twice, and turns reminders off in one |
