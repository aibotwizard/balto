# C1: System context

**Question:** who uses Balto, and which other systems does it talk to?

[Architecture overview](README.md) · next: [C2 containers](c2-containers.md)

Balto is one program on the company's own server, behind the company's reverse proxy. It does not connect to GitLab or Jira, and it calls no identity provider and no mail service. Balto's browser extension runs in each member's Chrome, reads MR metadata from the GitLab pages that member opens, and sends it to Balto's API. The diagram shows that as the only path by which GitLab and Jira data enters Balto.

```mermaid
flowchart TB
    author["Author<br/>[Person]<br/>Wants an MR merged<br/>without chasing people"]
    reviewer["Reviewer<br/>[Person]<br/>Wants to know what to review next<br/>without constant interruption"]
    admin["Team admin<br/>[Person]<br/>Creates the team, shares and rotates its link,<br/>manages members, projects and the agreement"]
    otherapp["External application<br/>[Software]<br/>A script or agent that calls<br/>Balto's API with a member's token"]

    balto["Balto<br/>[Software system]<br/>Web app for computer and phone,<br/>browser extension and service.<br/>Tracks whose move it is on every MR,<br/>names the reviewer by the ticket's review plan,<br/>reminds the holder, shows the team its slow tail"]

    gitlab["GitLab<br/>[External system, self-hosted]<br/>MRs, reviewers, approvals,<br/>pipelines, discussions"]
    jira["Jira<br/>[External system, self-hosted]<br/>Tickets, priorities, epics"]
    chat["Chat tool<br/>[External system]<br/>Direct messages and<br/>one announcement per MR"]
    push["Browser push services<br/>[External system]<br/>Apple, Google and Mozilla deliver<br/>Web Push to members' browsers"]
    aireview["AI reviewer<br/>[External system]<br/>Posts findings on MRs"]
    proxy["Reverse proxy<br/>[External system, the company's]<br/>Caddy or Nginx: HTTPS for<br/>Balto's address"]
    teamchat["Team chat<br/>[Used by people, not by Balto]<br/>Where the join link is shared"]

    author -- "Chooses who reviews a ticket,<br/>sees who holds each MR, nudges, reassigns<br/>[HTTPS, member token]" --> proxy
    reviewer -- "Works the queue,<br/>commits or hands off<br/>[HTTPS, member token]" --> proxy
    admin -- "Creates the team, rotates its link,<br/>sets the GitLab address and the agreement" --> proxy
    otherapp -- "Sends observations, creates review plans<br/>[HTTPS, API token]" --> proxy
    proxy -- "HTTP on the same machine,<br/>X-Forwarded-For" --> balto
    admin -. "Pastes the join link" .-> teamchat
    teamchat -. "Developers open the link" .-> author

    balto -. "The extension reads MR pages<br/>in the member's browser.<br/>No server connection." .-> gitlab
    balto -. "The extension reads ticket pages<br/>in the member's browser.<br/>No server connection." .-> jira
    balto -- "Sends and edits messages" --> chat
    balto -- "Sends notifications" --> push
    push -- "Delivers to browsers<br/>and installed web apps" --> reviewer
    push -- "Delivers to browsers<br/>and installed web apps" --> author

    aireview -. "Comments on MRs" .-> gitlab
    author -. "Opens, updates and merges MRs" .-> gitlab
    reviewer -. "Reads diffs, approves" .-> gitlab
```

## People and callers

| Who | What they do in Balto | Where |
|---|---|---|
| **Author** | Sees who holds each of their MRs, nudges, reassigns, hands back after changes. For an agent-written MR this is the person directing the agent. As the lead of a ticket, chooses who reviews it: sparring partners, a pool, or anyone. | The web app on a computer or a phone, and Balto's panel on the GitLab page |
| **Reviewer** | Works a queue sorted by time left, commits to a time, hands off, keeps their working days and time off in the calendar. Reviews as a sparring partner, as a pool member or as the next developer. | The web app on a computer or a phone, and Balto's panel on the GitLab page |
| **Team admin** | Creates the team, shares its join link and rotates it when it leaks, removes members who should not be there, sets the team's GitLab and Jira addresses, manages projects and the working agreement. The creator is the first admin. | The web app on a computer, some actions on a phone |
| **External application** | Calls Balto's API with a member's token: sends MR observations, creates review plans, reads MR state. The browser extension is the first such caller and is part of Balto. Others can be scripts or agents. | API |

Every team member is both author and reviewer. Each joined the team by opening its link and giving a name; the browser keeps that member's token (UC-02, UC-27). There is no account and no password. Each member connects their own browser extension with a personal API token and Balto's address.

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

Deliver push notifications to a member's browser or installed web app, by the Web Push standard. Each browser registers with the push service its maker runs (Apple, Google, Mozilla), and Balto sends to the address that registration gives it, signed with Balto's own key pair. No account with a push provider and no app-store account is needed. Push and chat (T1.11, not yet built) will be Balto's only outgoing connections. The message is encrypted between Balto and the browser, but its text appears on lock screens, so a team setting replaces MR titles with a generic text. On an iPhone or iPad, push works only when Balto is on the Home Screen, and Safari shows no buttons on a notification ([notifications](../ux/notifications.md)).

### Reverse proxy

The company's own Caddy or Nginx in front of Balto. It holds the certificate for Balto's address, ends HTTPS, and passes each request to Balto on the same machine with the caller's network address in `X-Forwarded-For`. Balto is started with `--trust-proxy` so that its limits per network address count the caller, not the proxy. The [self-hosting guide](../deployment/deployment.md) has both configurations.

### Team chat

Not connected to Balto. People paste the team's join link there, and developers open it from there (UC-19). Whoever can read the link can join, so it belongs in the team's own channel only. The chat tool above, which carries notifications, is a different, optional connection.

### AI reviewer

An AI code-review tool that comments on MRs in GitLab. Balto has no connection to it. The extension counts its comment threads on the MR page, recognising them by the account that posted them, and sends only how many findings are open, answered or marked critical. Which tool the team uses is an open decision; any tool that posts resolvable threads from its own account works.

## Boundaries

| Inside Balto | Outside Balto |
|---|---|
| Who holds each MR and for how long | The MR itself, its diff and its approvals |
| Who should review, and reassignment | Approval rules and their enforcement |
| When and how to notify | Reading and reviewing code, by people or by AI |
| The team's working agreement and analytics | Ticket workflow and status in Jira |
| Who is on the team, their projects, working days and time off | The company's HR system, directory, accounts and shared calendars |
| The team's join link and each device's member token | Who may see the team's chat, where the link is shared |
| One program and one data file | The server it runs on, its HTTPS certificate and its backups' storage |
| Who reviews which ticket: sparring partners, pool or anyone | How lead and partner work together |
| Reading MR metadata from pages a member has open | Any server-to-server access to GitLab or Jira |
