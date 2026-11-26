# C1: System context

**Question:** who uses Balto, and which other systems does it talk to?

[Architecture overview](README.md) · next: [C2 containers](c2-containers.md)

Balto's servers do not connect to GitLab or Jira. Balto's browser extension runs in each member's Chrome, reads MR metadata from the GitLab pages that member opens, and sends it to Balto's API. The diagram shows that as the only path by which GitLab and Jira data enters Balto.

```mermaid
flowchart TB
    author["Author<br/>[Person]<br/>Wants an MR merged<br/>without chasing people"]
    reviewer["Reviewer<br/>[Person]<br/>Wants to know what to review next<br/>without constant interruption"]
    admin["Team admin<br/>[Person]<br/>Creates the team, invites developers,<br/>manages projects and the agreement"]
    otherapp["External application<br/>[Software]<br/>A script or agent that calls<br/>Balto's API with a member's token"]

    balto["Balto<br/>[Software system]<br/>Web app for computer and phone,<br/>browser extension and service.<br/>Tracks whose move it is on every MR,<br/>names the reviewer by the ticket's review plan,<br/>reminds the holder, shows the team its slow tail"]

    gitlab["GitLab<br/>[External system, self-hosted]<br/>MRs, reviewers, approvals,<br/>pipelines, discussions"]
    jira["Jira<br/>[External system, self-hosted]<br/>Tickets, priorities, epics"]
    chat["Chat tool<br/>[External system]<br/>Direct messages and<br/>one announcement per MR"]
    push["Browser push services<br/>[External system]<br/>Apple, Google and Mozilla deliver<br/>Web Push to members' browsers"]
    aireview["AI reviewer<br/>[External system]<br/>Posts findings on MRs"]
    mail["Email service<br/>[External system]<br/>Company mail relay"]
    idp["Firebase Authentication<br/>[External system]<br/>Identity provider: checks who a person is,<br/>with Google or an emailed sign-in link"]

    author -- "Chooses who reviews a ticket,<br/>sees who holds each MR, nudges, reassigns" --> balto
    reviewer -- "Works the queue,<br/>commits or hands off" --> balto
    admin -- "Creates the team, shares the invite link,<br/>sets the GitLab address and the agreement" --> balto
    otherapp -- "Sends observations, creates review plans<br/>[HTTPS, API token]" --> balto

    balto -. "The extension reads MR pages<br/>in the member's browser.<br/>No server connection." .-> gitlab
    balto -. "The extension reads ticket pages<br/>in the member's browser.<br/>No server connection." .-> jira
    balto -- "Sends and edits messages" --> chat
    balto -- "Sends notifications" --> push
    push -- "Delivers to browsers<br/>and installed web apps" --> reviewer
    push -- "Delivers to browsers<br/>and installed web apps" --> author
    balto -- "Sends invitations<br/>and join results" --> mail
    mail -- "Delivers to corporate inboxes" --> author
    mail -- "Delivers to corporate inboxes" --> reviewer
    balto -- "Opens sign-in in the web app,<br/>checks the proof in the backend" --> idp
    idp -- "Google's window, or a<br/>sign-in link by email" --> author
    idp -- "Google's window, or a<br/>sign-in link by email" --> reviewer

    aireview -. "Comments on MRs" .-> gitlab
    author -. "Opens, updates and merges MRs" .-> gitlab
    reviewer -. "Reads diffs, approves" .-> gitlab
```

## People and callers

| Who | What they do in Balto | Where |
|---|---|---|
| **Author** | Sees who holds each of their MRs, nudges, reassigns, hands back after changes. For an agent-written MR this is the person directing the agent. As the lead of a ticket, chooses who reviews it: sparring partners, a pool, or anyone. | The web app on a computer or a phone, and Balto's panel on the GitLab page |
| **Reviewer** | Works a queue sorted by time left, commits to a time, hands off, keeps their working days and time off in the calendar. Reviews as a sparring partner, as a pool member or as the next developer. | The web app on a computer or a phone, and Balto's panel on the GitLab page |
| **Team admin** | Creates the team with a verified corporate email, optionally restricts joining to the company's email domain, shares the invite link, approves requests, sets the team's GitLab and Jira addresses, manages projects and the working agreement. The creator is the first admin. | The web app on a computer, some actions on a phone |
| **External application** | Calls Balto's API with a member's token: sends MR observations, creates review plans, reads MR state. The browser extension is the first such caller and is part of Balto. Others can be scripts or agents. | API |

Every team member is both author and reviewer. All of them sign in with their corporate email address, through Firebase Authentication (Google, or a sign-in link sent to that address), and each connects their own browser extension with a personal API token.

## External systems

### GitLab

The company runs its own GitLab at its own address. It is the source of truth for MRs. People keep reading diffs, approving and merging there.

Balto cannot know that address in advance. A team admin sets the **base address** once: by typing it, or by opening a GitLab page and clicking "Take from current page" in the extension, which checks that the page is GitLab and works out the address, including a sub-path. Each member's extension then asks once for Chrome's permission on that address (use case UC-01).

| Direction | What | Used for |
|---|---|---|
| Extension reads GitLab, in the member's browser | The open MRs of a tracked project, and each MR's state, people, approvals, pipeline, AI finding count and activity times | Everything Balto knows about MRs |
| Extension → Balto API | Observations of what it read | Timelines, holders, clocks |
| Extension writes to GitLab, in the member's browser | Sets the reviewer field, only after the member clicks "Set as reviewer" | Keeping GitLab's reviewer field in step with Balto |
| Balto's servers ↔ GitLab | Nothing | — |

- Balto's servers hold no GitLab credentials, receive no webhooks and call no GitLab API.
- The extension reads only what its user can already see in GitLab, using that user's own signed-in session, and only on the base address the team set and in projects a member chose to track.
- A GitLab reachable only inside the company network or VPN needs nothing extra, because the browser that reads it is inside.
- Balto never approves and never merges (constitution article 4). The extension has no such action either.
- Balto is as current as the last time any member's browser saw an MR. Every MR shows that time, and reminders need an observation younger than 30 minutes.
- A team tracks several GitLab projects, each with its own allocated members.

### Jira

| Direction | What | Used for |
|---|---|---|
| Extension reads GitLab | The Jira key and link on each MR | Tying MRs to a ticket and its review plan |
| Extension reads Jira, in the member's browser | A ticket's summary, type, priority, status and epic, when a member opens the ticket | Context on MR cards, priority in queue order, grouping by epic |
| Balto's servers ↔ Jira | Nothing | — |

Jira is self-hosted too, and its base address is set the same way as GitLab's. Balto writes nothing to Jira: no flag, no comment, no status change.

### Chat tool

Carries the same direct messages as push for people who prefer chat, plus one announcement per MR in the team channel, edited in place and struck through on merge. Which chat tool is an open decision; the design isolates it behind one adapter.

### Browser push services

Deliver push notifications to a member's browser or installed web app, by the Web Push standard. Each browser registers with the push service its maker runs (Apple, Google, Mozilla), and Balto sends to the address that registration gives it, signed with Balto's own key pair. No Firebase project and no app-store account is needed. The message is encrypted between Balto and the browser, but its text appears on lock screens, so a team setting replaces MR titles with a generic text. On an iPhone or iPad, push works only when Balto is on the Home Screen, and Safari shows no buttons on a notification ([notifications](../ux/notifications.md)).

### Firebase Authentication

The identity provider, in Balto's own Firebase project. It checks who a person is in one of three ways: "Continue with Google", in a window of Google's, "Continue with Microsoft", in a window of Microsoft's and only for the company's own directory (UC-02 A7), or a sign-in link that Firebase itself emails to the address, from its own sender (`noreply@<project>.firebaseapp.com`). It then gives the web app a proof, an ID token. Balto's backend checks that proof, requires that the provider has verified the address, and starts Balto's own session. Balto stores no password, no sign-in code and no proof, and Firebase keeps no session in the browser. The owner decided this on 25 November 2026, in place of a six-digit code that Balto emailed itself. Both ways are free of charge on the project's plan; sign-in by phone or SMS costs money and stays off. If Firebase Authentication is unreachable, nobody new can sign in, and existing sessions keep working.

### Email service

The company's mail relay. Balto sends two kinds of email through it: an invitation to join a team, and the result of a request to join. Sign-in does not use it: the sign-in link comes from Firebase Authentication. It sends no review notifications by email. If the relay is down, only those two mails fail, and everything else keeps working, sign-in included. Balto runs in Google Cloud, outside the company network and without a fixed address (see [C2 deployment](c2-containers.md#deployment)), so the relay must accept authenticated submission on port 587 or 465 from any address. Which relay and sender address to use is an open decision.

### AI reviewer

An AI code-review tool that comments on MRs in GitLab. Balto has no connection to it. The extension counts its comment threads on the MR page, recognising them by the account that posted them, and sends only how many findings are open, answered or marked critical. Which tool the team uses is an open decision; any tool that posts resolvable threads from its own account works.

## Boundaries

| Inside Balto | Outside Balto |
|---|---|
| Who holds each MR and for how long | The MR itself, its diff and its approvals |
| Who should review, and reassignment | Approval rules and their enforcement |
| When and how to notify | Reading and reviewing code, by people or by AI |
| The team's working agreement and analytics | Ticket workflow and status in Jira |
| Who is on the team, their projects, working days and time off | The company's HR system, directory and shared calendars |
| Who reviews which ticket: sparring partners, pool or anyone | How lead and partner work together |
| Reading MR metadata from pages a member has open | Any server-to-server access to GitLab or Jira |
