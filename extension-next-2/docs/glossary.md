# Balto extension-next: glossary

The vocabulary of extension-next. **Use these words in code, tests, documents and on screen; do not invent synonyms.** The words a screen shows, with what never to say instead, are in [UX, section 10](ux.md#10-words).

Where a word is also in the server product's [core concepts](../../docs/use-cases.md#2-core-concepts), it means the same unless this table says otherwise.

## People and places

| Term | Meaning |
|---|---|
| **Member** | A person who uses Balto. Whoever GitLab names for the host's requests. There is no Balto account |
| **Team** | The members of one team space who are at least Developer there |
| **Team admin** | A Maintainer or Owner of the team space |
| **Team space** | The GitLab project that holds the team's Balto files: `team.json` and `members/<username>.json`. Found by its topic, `balto-team` |
| **Member file** | `members/<username>.json`: one member's hours, time off, availability, commitments and "wrong person" entries. Written only by that member's own Balto |
| **Alone** | Using Balto with no team space: "Only my merge requests" |
| **Project** | A GitLab project. A **tracked project** is one the team listed in `team.json` |
| **GitLab address** | Where the team's GitLab is: GitLab.com or the company's own installation: scheme, host, optional port and sub-path, no trailing slash. In code: `base` |
| **Host** | Where Balto runs: the Chrome extension or the VS Code extension. In code: `Snapshot.host` |
| **Surface** | One place a member sees Balto: the toolbar icon, the popup, the side panel, the pill, a notification, the full view; in VS Code the status bar items, the quick pick, the view |

## An MR and whose move it is

| Term | Meaning |
|---|---|
| **MR** | A GitLab merge request. Its key is `projectPath!iid` |
| **Observation** | One MR as GitLab described it at one read (`MrObservation`). Kept only in the cache, never as a record |
| **State** | Where an MR stands: Draft, Checks running, Needs reviewer, Waiting for review, With the author, Ready to merge, Merged, Closed |
| **Holder** | The one person, or the pipeline, whose move it is on an MR right now. "Nobody" is a state to remove |
| **Accountable human** | The person who answers for an MR: its author, or for an MR opened by a bot account its first assignee who is a person |
| **Named reviewer** | A reviewer GitLab shows on the MR who is not a bot account |
| **Round** | One pass of review. A new round starts when the review is re-requested after an answer |
| **Stage** | One of five steps Home counts MRs by: Draft, Pipeline, Review, Author, Ready. "Review" holds an MR that needs a reviewer and one that waits for its review |
| **Decision** | An MR the member has to move: a review that waits on them; their own MR that came back, is ready to merge, or has no reviewer. Not a draft, and not a snoozed or dismissed MR |
| **Scope** | Whose MRs a list and the line of stages are about: "Needs me", "Mine", "Team" |
| **Ticket** | A Jira issue, known by its key, and the MRs whose branch is named after it |
| **Agent** | An MR's author when GitLab marks the account as a bot. A label only |
| **Urgent** | An MR that carries the GitLab label the agreement names |

## Time

| Term | Meaning |
|---|---|
| **Working hours** | Each member's own schedule in Bern time: the weekdays they work and the hours on those days |
| **Time off** | A span in which a member does not work. It has no reason |
| **Availability** | Available, At capacity, or Away |
| **Team holiday** | A date in `team.json` on which nobody's clock runs |
| **Working time** | Time inside the holder's working hours, less time off, team holidays and Away. Every clock counts it |
| **Response target** | The team's promise for a reviewer's first response. 4 working hours unless the agreement says otherwise, per project if it says so |
| **Escalation buffer** | The working time after a missed target before the author is offered to reassign. 2 hours unless the agreement says otherwise |
| **Level** | How pressing a clock is: on time, due soon, late |
| **Due soon** | The last quarter of the response target, at most 60 minutes and at least 5 |
| **Commitment** | A reviewer's own promise to answer by a moment. It replaces the target for them, once per round |
| **Working agreement** | The team's own settings, in `team.json`, published as numbered versions |
| **My way of working** | The same settings for a member who works alone, kept on their host |

## What a member does

| Term | Meaning |
|---|---|
| **Next developer** | The free Developer with the fewest reviews assigned today, then lately. A suggestion, never an assignment |
| **Set as reviewer** | Writes GitLab's reviewer field, after a click |
| **Take it** | The member makes themselves the reviewer, in GitLab |
| **Hand off** | A reviewer passes the review to another Developer, in GitLab |
| **Reassign** | The author moves a late review to another Developer, in GitLab |
| **Wrong person** | A reviewer's word that an MR is not for them. Kept in their member file; they are not suggested for it again |
| **Snooze** | Hide a review until a moment. Private to the host; the clock runs on |
| **Dismiss**, **Restore** | Hide an MR from the member's lists on this host until restored or until it becomes their move anew; put it back |
| **Later** | Move a decision to the end of the queue until the view is closed. Nothing is stored |
| **Review session** | A span in which reminders that are not urgent are held |

## Reading and reminding

| Term | Meaning |
|---|---|
| **Read from GitLab** | When this host last read the data |
| **Reader out of date** | GitLab's answer lacked what Balto needs. Nothing is guessed |
| **Cache** | What a host read of GitLab and of the team space. Disposable |
| **Board** | Every MR's view and the planned reminders, as the evaluator made them from the cache and the time |
| **Snapshot** | Everything a view draws, as the engine hands it over |
| **Moment** | A point at which a member is to be told something: a review requested, the target missed, and so on. In code: a reminder `step` |
| **Reminder** | A moment shown to the member as a notification |
| **Inbox** | What was shown in the last 14 days, one entry per MR, with how each stands now |
| **Open comment** | A thread on an open MR the member wrote, that GitLab lets be resolved, that someone else started, and that is not resolved. Balto counts them and keeps their ids, never their text (UC-09 A6). In code: a `KnownThread` that is not resolved |
| **Comments** | The Inbox's filter that shows the entries about open comments, and nothing else. They are not in the Inbox by default |
| **Digest** | One notification a day that counts the reviews waiting on the member |
| **Daily cap** | The most reminders that are not urgent a member is shown in a day |
| **Saved for your team** | Written to the team space |

## The Claude tab

| Term | Meaning |
|---|---|
| **Bridge** | The listener Balto for VS Code opens on the loopback address, after the member's command, for the Claude tab in Chrome |
| **Connection code** | The bridge's address on the member's computer and a secret, copied in VS Code and pasted in Chrome |
| **Turn** | One prompt and Claude Code's answer to it: one process |
| **Conversation** | The turns that share one Claude Code session, started from Balto's Claude tab. The bridge keeps up to eight. In code: a session, `SessionInfo` |
| **Working** | Claude Code is running a turn in a conversation now. In code: `running` |
| **Shown** | The one conversation the tab displays. A choice of the view, kept nowhere |
