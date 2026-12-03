# C1: System context

**Question:** who uses Balto extension-next, and which other systems does it talk to?

[Architecture overview](README.md) · next: [C2 containers](c2-containers.md)

Balto extension-next is two extensions built from one source: one for Chrome and one for VS Code. There is no Balto server. GitLab is the only backend, GitLab.com or the company's self-hosted GitLab: the extension reads merge requests (MRs) from it as the member, reminds that member, and keeps the team's few shared settings in one small GitLab project, the team space.

```mermaid
flowchart TB
    reviewer["Reviewer<br/>[Person]<br/>Wants to know what to review next,<br/>within their working hours"]
    author["Author<br/>[Person]<br/>Wants an MR merged<br/>without chasing people"]
    admin["Team admin<br/>[Person]<br/>Maintainer or Owner of the team space.<br/>Publishes the working agreement,<br/>chooses the tracked projects"]

    subgraph balto["Balto extension-next [Software system]"]
        direction LR
        chromeext["Balto for Chrome<br/>[Chrome extension]"]
        codeext["Balto for VS Code<br/>[VS Code extension]"]
    end

    gitlab["GitLab<br/>[External system, GitLab.com or self-hosted]<br/>MRs, reviewers, approvals, pipelines,<br/>project members, and the team space project"]
    jira["Jira<br/>[External system, self-hosted]<br/>Tickets"]
    desktop["Desktop notifications<br/>[External system]<br/>The operating system's notification centre,<br/>reached through Chrome"]
    claude["Claude Code<br/>[External software]<br/>The member's own agent,<br/>in their workspace"]

    reviewer -- "Works the queue, commits to a time,<br/>hands off, dismisses, snoozes" --> balto
    author -- "Sees whose move it is,<br/>sets or replaces the reviewer" --> balto
    admin -- "Creates the team space,<br/>publishes the agreement" --> balto

    balto -- "Reads MR metadata and the team space<br/>[HTTPS, GET /api/v4, as the member]" --> gitlab
    balto -- "After a click: the reviewer field of an MR,<br/>Balto's own files in the team space<br/>[HTTPS, POST and PUT /api/v4]" --> gitlab
    balto -. "Opens ticket pages in the member's browser.<br/>Reads nothing." .-> jira
    chromeext -- "Shows reminders<br/>[chrome.notifications]" --> desktop
    desktop -- "One person, one MR,<br/>at most two actions" --> reviewer
    chromeext -- "Prompts and answers<br/>[HTTP on the loopback address]" --> codeext
    codeext -- "Starts it for each prompt,<br/>only after the member's command" --> claude

    reviewer -. "Reads diffs, approves" .-> gitlab
    author -. "Opens, updates and merges MRs" .-> gitlab
    admin -. "Adds and removes people<br/>in the team space" .-> gitlab
```

## People

Every member is both an author and a reviewer; the roles say which side of an MR they are on. There is no Balto account: a member is whoever GitLab says they are.

| Who | What they do in Balto | Where |
|---|---|---|
| **Reviewer** | Works the decisions Balto lists, least time left first. Commits to a time, hands off, takes over an overdue review, snoozes and dismisses. Keeps their working hours, time off and availability. | The side panel and the popup in Chrome, the pill on GitLab's MR page, the Balto view in VS Code |
| **Author** | Sees who holds each of their MRs and for how long. Sets the next developer as reviewer with one click, and reassigns when the reviewer does not answer. For an MR opened by a bot account, the author is the person accountable for it. | The same surfaces |
| **Team admin** | A Maintainer or Owner of the team space project in GitLab. Creates the team space, chooses the tracked projects, publishes the working agreement. Adds and removes people in GitLab, not in Balto. | The full view |
| **Member working alone** | Uses Balto with no team space: their own MRs, their own way of working, kept in this browser or this VS Code. | The same surfaces, without the team's lists |

## External systems

### GitLab

GitLab.com, or the company's own GitLab at an address Balto cannot know in advance. Balto treats both the same: it never decides by the address, and every list it asks for is the member's own. It is the source of truth for MRs, and it is also where the team's shared Balto data lives.

| Direction | What | When |
|---|---|---|
| Balto reads GitLab | Who the member is; the open MRs where they review or are the author; the open MRs of the team's tracked projects; each MR's state, people, approvals, pipeline and the times of its steps; whether a project is archived; the team space's files and members | On timers while the host runs, and at once when the member acts |
| Balto writes to GitLab | The reviewer field of an MR | Only after the member clicks |
| Balto writes to GitLab | Its own files in the team space: `team.json` and the member's own `members/<username>.json`; the team space project and its branch when an admin creates it | Only after the member clicks |
| GitLab calls Balto | Nothing. There is no webhook and nothing to call. | — |

- **As the member.** Chrome reads with the member's signed-in session, or with an access token the member pasted when the session is refused. VS Code calls from the workspace with no credential at all and is whoever GitLab names for such a request.
- **Never:** approve, merge, close, comment, label, edit a description, or touch a file outside the team space ([rules](../rules.md), R1).
- **Metadata only.** Balto reads no diff, no file content, no comment text and no description text ([rules](../rules.md), R2).
- **The address is the member's.** Chrome asks for access to exactly the address the member allows; VS Code takes it from a setting, the environment or the workspace's git remote ([rules](../rules.md), R21).
- GitLab's own permissions decide what a member can read: Balto shows nothing the member could not open in GitLab.

### Jira

The company's own Jira. Balto reads the ticket key from an MR's branch name, title or description, and builds a link to the ticket from the address the member or the team set. **Balto sends no request to Jira:** it opens the ticket page in the member's browser and reads nothing from it. Without an address, a ticket is plain text.

### Desktop notifications

In Chrome, a reminder is a `chrome.notifications` notification, which Chrome hands to macOS, Windows or Linux. It appears while Chrome runs, also with no window open. In VS Code a reminder is VS Code's own notification, inside the VS Code window, and never reaches the operating system.

### Claude Code

The member's own Claude Code, in the workspace where Balto for VS Code runs. It is not part of Balto. After the member runs "Balto: Connect Chrome to Claude Code", Balto for VS Code starts Claude Code headless for each prompt sent from the Claude tab in Chrome and passes its answer back ([UC-37](../use-cases.md#uc-37-ask-claude-code-from-chrome)). Claude Code talks to its model provider itself; Balto does not. No MR data is attached to a prompt.

## What is not there

These are absent on purpose. Each would be a change to this diagram and needs a person's decision ([roadmap](../roadmap.md)).

| Absent | Why |
|---|---|
| A Balto server, a database, an account, a join link, an API token | The reason extension-next exists: install and go |
| A webhook or a service account in GitLab | Each browser or workspace reads as its own member |
| A phone | A Chrome extension does not run on one |
| A chat tool, mail, phone push | Each host speaks only to its own user, through that host's notifications |
| Analytics, error reporting, fonts or scripts from the network | Nothing leaves the company: the only connections are to the team's GitLab and, for the Claude tab, to this computer |
| Any connection between two members' browsers | Every member's Balto derives the same answer from the same GitLab data |

## Boundaries

| Inside Balto | Outside Balto |
|---|---|
| Who holds each MR and for how long, derived at each read | The MR itself, its diff, its approvals and its merge |
| Who should review next, as a suggestion the author sets with one click | GitLab's reviewer field, the only record of who reviews |
| When and how to remind one person | Whether the operating system or Chrome shows notifications at all |
| The working agreement, tracked projects, hours and time off, as files in the team space | Who is in the team and who is an admin: the members and roles of the team space project in GitLab |
| A disposable cache, the notification log, snoozes and dismissals, in this browser or this VS Code | Anything shared between two members other than through GitLab |
| Opening GitLab and Jira pages | Reading or reviewing code |
| Passing a prompt to the member's Claude Code and its words back | What Claude Code may do: its own permission settings decide |
