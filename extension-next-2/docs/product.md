# Balto extension-next: what it is

**Status:** built beside the server product, which is unchanged · 1 December 2026 · not yet tried on a real GitLab ([roadmap](roadmap.md))

Balto makes sure every GitLab merge request (MR) always has one named person whose move it is. **Extension-next is Balto as an extension and nothing else:** one for Chrome and one for VS Code, built from one source. There is no Balto server, no web address, no database and no join link. GitLab is the only system it talks to: GitLab.com, or the company's self-hosted GitLab.

Why Balto exists and who it is for is in the repository's [mission](../../docs/mission.md). This document says what is different here.

## 1. In one minute

- **Install and go.** No server to run, no team to create, no link. Balto recognises the member by their GitLab sign-in; in VS Code on GitLab.com, by their personal access token.
- **It works alone.** Without a team it shows and reminds about the member's own MRs.
- **A team is a GitLab project.** `balto-team` holds the working agreement and each member's hours and time off. Its members are the team; its Maintainers and Owners are the admins.
- **GitLab's reviewer field is the only record of who reviews.** Balto suggests the next developer; a person sets them with one click.
- **A decision is a row; everything else is a number.** Home shows the member's next decision, the others by ticket, and what is not their move as counts by stage.
- **Also in VS Code,** for a workspace or dev container that reaches GitLab without a sign-in, with nothing to set up but the team; or, on GitLab.com and a GitLab that asks for a sign-in, with a personal access token that VS Code keeps in its secret storage (UC-36 A5).
- **GitLab.com or the company's own GitLab.** Balto recognises GitLab by what its pages and API say, never by its address, so GitLab.com is a GitLab like any other. Every list Balto asks for is the member's own, so it reads no more on GitLab.com than on a small installation.
- **A Claude tab** in Chrome, off until the member turns it on in Settings, sends prompts to the member's own Claude Code in their workspace, through Balto for VS Code.
- **What is given up:** the phone, reminders while the host is closed, chat messages, and browsers other than Chrome and its relatives.

## 2. Why, and what it costs

| | The server product | Extension-next |
|---|---|---|
| To start using Balto | Run a server, create a team, share a link, join, create a token, connect the extension | Install the extension and open GitLab |
| Who you are | A name you type; a member token per device | Your GitLab user |
| Who is in the team | Whoever opened the join link | The members of one GitLab project, the team space |
| Where MR data lives | Copied into Balto's SQLite file as observations | In GitLab only. The host keeps a disposable cache |
| How fresh it is | As fresh as the last browser that reported | Read from GitLab by the host that shows it |
| Who names the reviewer | Balto's server, 5 minutes after "ready" | The author, with one click on Balto's suggestion |
| Notifications | Server-side: in-app inbox; push and chat planned | The host's own notifications, from each person's host |
| Phone | Every screen works on a phone | **None** |
| The host is closed | Reminders are still decided on the server | Nothing happens until it runs again |
| To operate | A VM or container, backups, upgrades | Nothing |

## 3. Principles

1. **GitLab is the only backend.** Every fact about an MR is read from GitLab when it is needed. Nothing about an MR is stored anywhere else as a record.
2. **Derive, do not store.** Holder, clocks, queue order and the next developer are computed on the host from GitLab's data and the team's files, by a pure core. The same inputs give the same answer on every member's host.
3. **Each host speaks only to its own user.** A reminder for Ana is produced by Ana's Balto. No host sends anything to another person, so nothing needs a coordinator.
4. **A person clicks before anything changes in GitLab.** Balto never changes GitLab by itself, on a timer or in the background.
5. **It works alone.** A team is an addition, not a condition.
6. **The human is the gate.** When agents write the MRs, there are many more MRs than people, and most do not need a person now. What Balto makes cheap is the moment a person has to decide. Nothing new is decided by Balto: the order is a fixed rule, no model ranks, and Balto cannot approve or merge.

## 4. Where every kind of data lives

| Data | Lives in | Written by | Read by |
|---|---|---|---|
| MRs: state, draft, author, reviewers and each one's review state, approvals, pipeline, labels, branches, and the times of each step | GitLab | People, in GitLab | Every member's Balto, through `/api/v4` |
| Who reviews an MR | GitLab's reviewer field | Balto, after a click | Everyone |
| Who is in the team, and who is an admin | The members of the team space project in GitLab | People, in GitLab | Everyone |
| Working agreement, tracked projects, public holidays, the team's Jira address | `team.json` in the team space, on the default branch | An admin's Balto, as a commit | Everyone |
| A member's working hours, time off, availability, commitments and "wrong person" entries | `members/<username>.json` in the team space, on the branch `members` | That member's Balto only, as a commit | Everyone |
| The agreement's history, and who changed what | The team space's commit history | GitLab | Everyone |
| The cache of open MRs and of the team space; the notification log, the inbox, snoozes, dismissed MRs, the review session; the settings of this host | This browser (`chrome.storage.local`) or this VS Code (files) | Balto | That host only |

Three rules follow.

- **One writer per file.** Only a member's own Balto writes their member file. `team.json` is written by admins only; a second admin who saves at the same time is refused by GitLab and sees the newer version first.
- **No reasons, and no free text but two names.** The files hold IDs, dates, times and settings. Time off has no reason field. The only free strings are the team's name and the name of the GitLab label for urgent MRs.
- **Nothing in the team space is secret.** There are no tokens and no hashes in it.

Field by field: [C4, sections 6 and 7](architecture/c4-code.md#6-what-is-kept-on-the-host).

## 5. What happened to each use case of the server product

**Kept** means the behaviour and its rules stay. **Changed** names what differs. Where a use case is specified here, the link leads to it.

| Use case | In extension-next | How |
|---|---|---|
| UC-01 Base addresses, history import | Changed | The GitLab address is the one the member allows in Chrome, or the one VS Code finds. Jira's address is in Settings or `team.json`. No history is imported |
| UC-02 Join a team through its link | **Gone** | Being a member of the team space in GitLab is being in the team |
| [UC-03](use-cases.md#uc-03-define-the-working-agreement) Working agreement | Kept, partly | Publishing is a commit to `team.json`; the history is the commit history. No preview |
| [UC-04](use-cases.md#uc-04-derive-the-state-and-the-holder-of-an-mr) Track an MR and its holder | Changed | No observations are stored. The holder is derived at each read |
| [UC-05](use-cases.md#uc-05-suggest-the-next-developer) Name the reviewer | Changed | The same pick, as a suggestion the author sets with one click. No review plans |
| [UC-06](use-cases.md#uc-06-review-take-and-open-in-gitlab) Work the review queue | Kept | "Take it" sets the member as reviewer in GitLab |
| [UC-07](use-cases.md#uc-07-commit-to-a-time-hand-off-or-snooze) Acknowledge or hand off | Kept | A commitment is in the member file. A hand-off replaces the reviewer in GitLab |
| [UC-08](use-cases.md#uc-08-see-what-blocks-my-mrs) See what blocks me | Changed | No nudge to another person: their own Balto reminds them |
| [UC-09](use-cases.md#uc-09-remind-and-escalate) Escalate overdue reviews | Changed | Each step is noticed by its recipient's own host |
| [UC-10](use-cases.md#uc-10-hand-an-mr-back-after-changes) Hand an MR back | Changed | The author re-requests the review in GitLab; Balto notices it |
| [UC-11](use-cases.md#uc-11-land-an-approved-mr) Land an approved MR | Partly | "Approved" is told to the author. Balto never merges |
| [UC-12](use-cases.md#uc-12-set-working-hours-time-off-and-availability) Working days, time off, availability | Kept, partly | In the member file. Reasons for time off are not stored at all |
| UC-13 Team health | Not built | — |
| UC-14 Jira context | A link only | Keys are read from the branch, the title and the description; the ticket opens in Jira. Nothing is read from Jira |
| UC-15, UC-16, UC-17 Lanes, automated checks, verification | Not built | The automated checks are the pipeline only |
| UC-18 Create a team | Changed | [UC-29](use-cases.md#uc-29-create-or-find-the-team-space): one GitLab project |
| UC-19 Share and rotate the join link | **Gone** | An admin adds or removes people in GitLab |
| [UC-20](use-cases.md#uc-20-see-the-team) Members | Changed | Read from GitLab. Removing someone is done in GitLab |
| [UC-21](use-cases.md#uc-21-track-projects) Projects | Kept, partly | The list in `team.json` |
| UC-22 Review plans | Not built | — |
| UC-23 API tokens | **Gone** | There is no Balto API |
| [UC-24](use-cases.md#uc-24-read-merge-requests-from-gitlab) Keep MRs up to date from the browser | Changed | The reading stays; the sending to Balto goes |
| [UC-25](use-cases.md#uc-25-act-from-the-mr-page-in-gitlab) Choose the reviewer from the GitLab page | Kept, partly | The pill on the MR page |
| UC-26 Add an MR by hand | **Gone** | It existed for members without the extension |
| UC-27 Return to my teams on this device | Changed | "Switch team" in Settings |

New in extension-next: UC-28 to UC-37, listed in the [catalogue](use-cases.md#3-catalogue).

## 6. Privacy

- **Nothing leaves the company.** Balto connects to the team's GitLab and, for the Claude tab, to the member's own computer. No analytics, no error reporting, no fonts or scripts from the network.
- **What a host holds:** a cache of MR metadata the member can already see in GitLab. "Forget everything" in Settings deletes it.
- **What a teammate can see that they could not before:** working hours and time-off dates in the member files. Never a reason.
- **Who Balto says you are** is whoever GitLab names. In a dev container shared by several people, all of them are that one GitLab user to Balto, as they are to GitLab.

## 7. Not in extension-next

- A phone, in any form.
- Chat messages and any channel other than the host's own notifications.
- Firefox and Safari.
- Marks on GitLab's own MR list.
- Removing or changing the Go server, the web app or the current extension. Which one stays is a person's decision ([roadmap](roadmap.md#3-decisions-for-a-person), N1).
