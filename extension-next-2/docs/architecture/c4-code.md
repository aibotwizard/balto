# C4: Code

**Question:** what do the core types, the rules, the stored data, the requests and the folders look like?

[Architecture overview](README.md) · previous: [C3 components](c3-components.md)

This level names real types, functions, constants and files. When one of them changes, this document changes in the same merge request.

## 1. The types everything passes through

```mermaid
flowchart LR
    gl["GitLab's JSON"] -- "gitlab/rest_reader.ts" --> obs["MrObservation<br/>one MR as GitLab described it"]
    files["team.json,<br/>members/*.json"] -- "teamspace/schemas.ts" --> space["SpaceState<br/>TeamFile, MemberFile"]
    obs --> cache["Cache<br/>kept on the host"]
    space --> cache
    cache -- "engine/board.ts" --> input["EvalInput<br/>+ now"]
    input -- "engine/evaluate.ts [pure]" --> board["Board<br/>MrView[], Planned[]"]
    board -- "engine/queue.ts, tree.ts [pure]" --> snap["Snapshot<br/>what a view draws"]
    board -- "engine/dispatcher.ts" --> note["Note<br/>a notification"]
```

| Type | File | What it is |
|---|---|---|
| `Instant` | `core/clock/types.ts` | A moment as an ISO string in UTC, always as `toISOString()` writes it. Instants are compared as strings, so one format is required |
| `WorkingHours` | `core/clock/types.ts` | `pattern` (weekday → from, to), `timeOff[]`, `teamHolidays[]`, `reviewWindows[]` (always empty here) |
| `MrObservation` | `core/timeline/types.ts` | The MR's address, project path, number, title, state, draft flag, author, assignees, reviewers with each one's review state, approvals, pipeline, conflicts, labels, branches, Jira keys, `activity[]` (kind, actor, time) and GitLab's update time. `changedLines`, `changedPaths` and `aiFindings` are always null here |
| `Person`, `Holder` | `core/timeline/types.ts` | `Holder` is one of: `author` (the accountable human), `reviewers` (each pending approver), `automation`, `nobody`, `none` |
| `MrState` | `core/timeline/types.ts` | `draft`, `automated_checks`, `needs_reviewer`, `waiting_for_review`, `with_author`, `ready_to_merge`, `merged`, `closed`. (`awaiting_verification` exists in the core and is never reached here) |
| `MrView` | `engine/model.ts` | One MR as a view draws it: key, title, branches, author, `byAgent`, ticket, pipeline, state, holders, `role` (`reviewer`, `author`, `other`), `onMe`, `clock`, `heldMinutes`, `level`, `commitment`, `round`, `suggestion`, `answeredBy` (the reviewers who answered in this round), `snoozedUntil`, `dismissedAt`, `returned`, `links`, `actions[]` |
| `Clock` | `engine/model.ts` | `left` or `late` against the response target, `since` for time held without a target, or `none`; in working minutes |
| `Level` | `engine/model.ts` | `none`, `ok`, `soon`, `late` |
| `MrAction` | `engine/model.ts` | `review`, `commit`, `cant_review`, `snooze`, `take`, `set_reviewer`, `reassign`, `answer`, `open`, `dismiss`, `restore`. The engine's answer to "what may this member do with this MR now" |
| `Board` | `engine/model.ts` | The lists `waiting`, `mine`, `needsReviewer`, `team`, `dismissed`, `snoozed`; `planned[]`; `alert`; `offUntil` |
| `Planned` | `engine/model.ts` | One reminder for this member: a stable key, the MR, the step, when it is due, whether it is urgent |
| `Queue` | `engine/queue.ts` | `decisions[]` in order; the stages of each scope; what is not the member's move, by stage |
| `Snapshot` | `engine/service.ts` | Everything a view draws: the host, the Setup state, the member, the lists, the queue, the tree, the inbox, the people, the team file, the member's file, failures, links. `unread` counts the Inbox's unread entries without comments; `comments` is `{open, unread}` for the filter "Comments" (UC-09 A6) |
| `InboxGroup` | `engine/model.ts` | The entries about one MR with the MR now: `id` (the key, or `comments|<key>` for its comments), `comments` (the open comments now, or null for any other group), `settled`, `needsMe`, `unread` |
| `CommentThread`, `KnownThread` | `gitlab/port.ts`, `engine/model.ts` | UC-24 A9: a thread that can be resolved, as the port returns it (`id`, `startedBy`, `resolved`) and as the cache keeps it (`id`, `resolved`, only threads others started). No text |
| `TeamFile`, `MemberFile` | `teamspace/schemas.ts` | The two closed files of the team space ([section 7](#7-the-team-spaces-files)) |

The key of an MR is `projectPath!iid`, for example `payments/api!131` (`mrKey` in `engine/evaluate.ts`).

## 2. The rule that decides the holder

`deriveState(mr)` in `core/timeline/derive_state.ts` checks eleven conditions in order. The first that matches decides. It reads nothing but its argument.

| # | Condition | State | Holder | Reached in extension-next |
|---|---|---|---|---|
| 1 | Merged in the Low lane, verification open | Awaiting verification | The verifier | Never: no lanes |
| 2 | Merged | Merged | None | Yes; the MR then leaves the cache |
| 3 | Closed | Closed | None | Yes |
| 4 | Draft | Draft | The author | Yes |
| 5 | The pipeline is running | Checks running | Automation | Yes. The AI-review half of this row is never on |
| 6 | The pipeline failed, or the MR has conflicts | With the author | The author | Yes. The AI-findings and evidence halves are never on |
| 7 | Low lane | Ready to merge | The author | Never |
| 8 | No named reviewer | Needs reviewer | Nobody | Yes |
| 9 | A named reviewer answered, and the review was not re-requested since | With the author | The author | Yes |
| 10 | Every required approval is given | Ready to merge | The author | Yes |
| 11 | Otherwise | Waiting for review | Each named reviewer who has not approved | Yes |

- "The author" is the accountable human: the MR's author, or for a bot's MR its first assignee who is a person. With neither, the holder is `nobody`.
- Row 10: when GitLab does not say how many approvals are left, every named reviewer must approve.
- Row 11 with nobody pending gives `nobody`: GitLab still asks for an approval that no named reviewer can give.

**The timeline.** `buildTimeline(input)` in `core/timeline/build_timeline.ts` replays events into intervals, each with a state, a holder and its working minutes. In extension-next the events are one observation per MR, placed at GitLab's update time, and one `commit` action for each commitment found in the member files (`engine/evaluate.ts`, `replay`). Each step of the observation's `activity` is placed at the time GitLab recorded for it. The result also gives the round, the named reviewers and who answered.

## 3. Clocks and levels

`createWorkingClock(lookup)` in `core/clock/clock.ts` counts in Bern time (`BALTO_ZONE = 'Europe/Zurich'`).

| Rule | Where |
|---|---|
| Working minutes are the overlap with the day's pattern, less merged time off; a team holiday gives none | `clock.ts` |
| Away is time off without an end, for the clock | `hoursOfFile` in `engine/evaluate.ts` |
| A member without a member file works Monday to Friday, 08:00 to 17:00 | `DEFAULT_HOURS` in `teamspace/schemas.ts` |
| Someone who is not a member works Monday to Friday, 09:00 to 17:00, with no holidays | `build_timeline.ts` |
| On a change of daylight saving the hours that really pass are counted | `core/clock/zone.ts` |
| A member who never works again gets the sentinel `FAR_FUTURE` instead of a loop | `instantAfter` |

The clock of an MR (`clockOf` in `engine/evaluate.ts`):

| State | Clock |
|---|---|
| Waiting for review | The response target, less the working minutes the reviewer has held it. For the member's own review, their minutes; otherwise the reviewer with the most left. Negative is `late` |
| Needs reviewer, with the author, ready to merge | `since`: the accountable human's working minutes in this state |
| Anything else | `none` |

The response target is the project's own (`projectTargets` in the agreement) or the team's. The level (`levelOf`): `late` when past the target; `soon` inside the window `soonWindow(target) = min(60, max(5, round(target / 4)))` minutes; else `ok`. A member's own commitment replaces the target for their level: `late` once the promise has passed, `soon` inside the same window before it.

## 4. The rule that suggests the next developer

`chooseReviewers(mr, plan, candidates, agreement, now)` in `core/assignment/choose_reviewers.ts` is deterministic: no randomness, and no recommender. The engine always calls it with no review plan, so only its "anyone" row runs.

**Candidates** (`candidatesOf` in `engine/evaluate.ts`) are the members of the team space who are at least Developer. For each, from the team's open MRs as this host read them:

| Field | How it is counted |
|---|---|
| `openReviews` | MRs waiting for review that this member holds |
| `assignedToday` | MRs whose first interval with this member as reviewer started today, in Bern time |
| `assignedLastFiveWorkingDays` | The same, started in the last seven days. The views say "this week" |
| `lastAssignedAt` | The latest of those starts |
| `offUntil` | Set whenever the member is off today by `isOffToday`, the test the write uses: the end of the time off or Away that covers now, else their next working moment |
| `workingMinutesBeforeNextTimeOff` | Working minutes until the next time off starts |
| `workingNow` | Whether the clock says they work now |
| `atCapacity` | Their availability |

**Not eligible,** in this order: the author or accountable human; someone who said "wrong person" for this MR, or already reviews it; off now; time off starting before the response target of working time; at capacity; at or above the limit of open reviews.

**Order among the eligible:** fewest assigned today; fewest in the last seven days; working now before not; assigned longest ago, never-assigned first; the user name.

**The write is checked again, by the same test.** `isOffToday` in `engine/evaluate.ts` is true for a member who is away, on time off, on a team holiday, or on a weekday they do not work; it is false for a member with no member file. `act` in `engine/service.ts` refuses to set, take over to, hand off to or reassign to such a member, and `candidatesOf` never offers one.

## 5. Reminders

**Planning** is pure. For each MR that involves the member, `evaluate` collects:

| Source | Steps |
|---|---|
| `planReminders` in `core/escalation/ladder.ts`, kept only where the recipient is this member | `assigned`, `urgent`, `target_missed`, `commitment_missed`, `reassign_offer`, `author_idle`, `unmerged`. The steps `holder_away` and `away_reassigned` are discarded |
| `authorMoments` in `engine/evaluate.ts` | `needs_reviewer`, `changes_requested`, `approved`, each due when the state began |
| "Due soon", in `evaluate` | `due_soon`, at the target less the due-soon window, for a reviewer who holds the MR and has not committed |

Constants of the ladder: `AUTHOR_REMINDER_MINUTES = 1440` working minutes for `author_idle` and `unmerged`. A moment more than 24 hours before Balto first saw the MR is not planned.

**Dispatching** is `dispatch(deps)` in `engine/dispatcher.ts`, once a minute, in this order:

1. Withdraw each notification on screen that is no longer true of its MR. A digest or weekend list is withdrawn after 12 hours.
2. Work out whether anything may appear on the desktop: notifications are on in Settings and the host allows them. If not, the pass goes on and shows nothing.
3. Take the planned moments that are due and not settled. Settle as `stale` those more than 2 days late (`STALE_MS`), and those due before Balto first read an MR that was already waiting when Balto began to watch.
4. Per MR keep only the latest moment.
5. Hold, without settling: not working now; GitLab unreachable; in a session and not urgent; the MR is snoozed.
6. If the MR was read more than 60 seconds ago (`FRESH_MS`), read it again. If the moment is no longer planned, settle as `stale`. If the read failed, hold.
7. Settle every due moment of that MR: the latest one carries what became of the notification, the others are `earlier`.
8. Not on the desktop, with an inbox entry: `off` when notifications or that kind are off; `held_cap` when the reminder is not urgent and today's count of `shown` has reached the cap.
9. Otherwise show it and add the inbox entry: `shown`, `urgent` for an urgent one (which does not count against the cap), or `failed` when the host refused.
10. UC-09 A6, the comments: `openComments` (`engine/comments.ts`, pure) takes the open comments of each MR in the member's list "mine" whose threads were read; for each MR with ids not in `log.comments`, one inbox entry of kind `comments`. Never shown, so no cap, no working hours, no freshness read: the entry says what GitLab said at the last read. Then `log.comments` takes the open ids now; an MR with none open has its comment entries marked read; an MR no longer open is forgotten and its entries marked read.
11. The digest and the list before the weekend, each once per Bern day, by the same rule for the desktop.
12. Forget settled moments older than 14 days.

The inbox keeps 14 days and at most 200 entries. A notification's id is `balto|<mr key>`, so a newer one replaces the older.

## 6. What is kept on the host

In Chrome, `chrome.storage.local`. In VS Code, one JSON file per key. Types are in `engine/model.ts`; `load`, `save` and `forget` are in `engine/store.ts`.

| Key | Holds | Can be deleted? |
|---|---|---|
| `settings` | `base` (the GitLab address), `token` (Chrome only, null unless pasted), `me`, `mode` (`alone`, `team`), `space`, `notifications`, `prefs` (reviews, myMrs, digest, weekend, sound, keep), `theme`, `own` ("My way of working"), `iconOpens`, `jiraUrl`, `claudeTab` (false until turned on) | Setup starts again |
| `cache` | `mrs` (key → observation and when it was read), `mine`, `team`, `firstSeen`, `readAt`, `teamReadAt`, `failure`, `unreachableSince`, `gitlabVersion`, `space` (the team space as read), `spaceFailure`, `watchingSince`, `teamWatchingSince`, `archived` (project → flag and when it was read), `threads` (UC-24 A9: key of the member's own open MR → the `updated_at` the threads were read at, and the threads others started that can be resolved, each only `{id, resolved}`) | Yes, at any time: rebuilt from GitLab |
| `log` | `done` (reminder key → when and `shown`, `urgent`, `earlier`, `held_cap`, `stale`, `off`, `failed`), `onScreen`, `inbox` (an entry about comments has the kind `comments`), `digestDay`, `weekendDay`, `snoozes`, `dismissed` (key → time, round, a flag), `returned`, `session`, `lastFailure`, `comments` (UC-09 A6: MR key → the ids of the open comments the Inbox told) | Reminders already told may be told again; snoozes and dismissals are lost |
| `local` | A `MemberFile`: the member's hours, time off, availability and commitments while they work alone | The defaults return |
| `focus` | The MR, and the sheet, a notification or the page asked the view to show | Yes |
| `claude` (Chrome) | The bridge's address, the connection code, the workspace's name. Removed when the member disconnects or turns the Claude tab off | The Claude tab is disconnected |
| `alarms` (VS Code) | When each timer last ran, in any window | Yes |
| `bridge` (VS Code) | The SHA-256 hash of the connection code, and the port | Sharing stops |

What is never in any of them: a diff, file content, the text of a comment or a description, another person's speed numbers, or a reason for time off. The only secrets are the GitLab access token, when a member gave one, and the connection code of the Claude tab. In Chrome both are in the extension storage, which only Balto's own pages and service worker can read (`setAccessLevel('TRUSTED_CONTEXTS')`). In VS Code the token is in none of these files: VS Code's secret storage keeps it under `balto.gitlabToken` as `{origin, token}`, and the host sends it only to that origin (UC-36 A5).

## 7. The team space's files

Both are closed: an unknown field is refused, and a file that fails is ignored and named. Schemas and limits are in `teamspace/schemas.ts`.

`team.json`, on the default branch, written by admins:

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

| Field | Limits |
|---|---|
| `name` | 1 to 80 characters, one line |
| `projects` | At most 200; a path of letters, digits, `_ . - /`, up to 255 |
| `agreement.version` | 1 to 100 000 |
| `responseTargetHours` | 0.5 to 40 |
| `escalationBufferHours` | 0 to 40 |
| `reminderCapPerDay` | 1 to 20 |
| `openReviewLimit` | 1 to 50 |
| `sparringLimit`, `hintSizeLines` | 1 to 10; 50 to 5000. Kept for review plans, which are not built |
| `digestTime`, `preWeekendTime` | `HH:MM`, Bern time |
| `urgentLabel` | 1 to 60 characters: the name of a GitLab label |
| `authorOpenMrLimit` | null, or 1 to 50. May be missing |
| `projectTargets` | At most 200. May be missing |
| `holidays` | At most 100 dates, `YYYY-MM-DD`, with no name |
| `jiraUrl` | null, or an `http` or `https` address up to 255 characters |

`members/<username>.json`, on the branch `members`, written only by that member's own Balto:

```json
{
  "schema": 1,
  "workingHours": { "mon": { "from": "08:00", "to": "17:00" }, "fri": { "from": "08:00", "to": "16:00" } },
  "timeOff": [{ "from": "2026-12-21T23:00:00.000Z", "to": "2027-01-02T23:00:00.000Z" }],
  "availability": { "state": "available", "until": null },
  "generalPartner": null,
  "commitments": [{ "project": "payments/api", "iid": 131, "round": 1, "by": "2026-11-27T14:00:00.000Z", "made": "2026-11-27T09:10:00.000Z" }],
  "declined": [{ "project": "payments/api", "iid": 118, "reason": "wrong_person", "at": "2026-11-25T10:00:00.000Z" }]
}
```

- The user name is the file's name, not a field.
- `timeOff` has no reason. `reason` under `declined` is the fixed word `wrong_person`, never text.
- At each write (`prune` in `teamspace/space.ts`): time off that has ended, commitments whose moment is more than 7 days past, "wrong person" entries older than 30 days, and an Away that has ended, are dropped.
- A write names the commit it was based on (`last_commit_id`); on a conflict Balto reads again and tries once more.
- The two free strings in these files are the team's name and the urgent label. Everything else is an ID, a number, a date, a time or a fixed word.

## 8. What is asked of GitLab

All under `/api/v4` on the member's GitLab address, through `gitlab/api.ts`. Lists are read in pages of 100.

**Reads**

| Purpose | Request | Kept from the answer |
|---|---|---|
| Who am I | `GET /user` | id, user name, name, avatar address |
| The GitLab version | `GET /version` | The version, shown when a read fails |
| My MRs | `GET /merge_requests?scope=all&state=opened&non_archived=true&reviewer_username=…`, and the same with `author_username` | Project path, number, update time |
| A project's open MRs | `GET /projects/:p/merge_requests?state=opened&order_by=updated_at` | The same |
| One MR | `GET /projects/:p/merge_requests/:iid`, `…/reviewers`, `…/approvals`, `…/notes?sort=asc&order_by=created_at` | The fields of `MrObservation`. From a note: its kind, author and time. From the description: the Jira keys. Neither text is kept |
| The threads of my own MR (UC-24 A9) | `GET /projects/:p/merge_requests/:iid/discussions`, only for an open MR the member wrote, and only when its `updated_at` moved since the last read of its threads | From each discussion whose first note is not a system note and that has a note that can be resolved: its id, the first note's author's user name, and whether every note that can be resolved is resolved. Then only threads someone else started, as id and resolved. No note's text, no line or path. A note without `system`, `resolvable` or, when it can be resolved, `resolved` is `reader_out_of_date` |
| Is the account a bot | `GET /users/:id` | `bot`, once per user |
| Is a project archived | `GET /projects/:p` | `archived`, which must be a boolean |
| A user's id | `GET /users?username=…` | The id, to set a reviewer |
| Team spaces | `GET /projects?topic=balto-team&membership=true&simple=true&archived=false` | id, path, name, default branch |
| The team's members | `GET /projects/:p/members/all` | id, user name, name, access level; bots and inactive members are dropped |
| A file of the team space | `GET /projects/:p/repository/files/:path?ref=…` | Content, blob id, last commit id |
| The team space's files | `GET /projects/:p/repository/tree?path=…&ref=…` | Paths and blob ids, to read only what changed |
| The agreement's history | `GET /projects/:p/repository/commits?ref_name=…&path=team.json&per_page=20` | Commit ids and times, then the file at each |
| Groups an admin can create in | `GET /groups?min_access_level=40&all_available=false` | id, path, name |
| A group's projects | `GET /groups/:id/projects?include_subgroups=true&archived=false&simple=true` | id, path, name |

Answers become failures the same way everywhere: 401 is `not_signed_in`; 403 and 404 are `not_visible`; 429 and 5xx are `gitlab_unavailable`; anything else that is not 200, text that is not JSON, or a missing field, is `reader_out_of_date`.

**Writes,** each only after a click, each through the guard:

| Change | Request | Body |
|---|---|---|
| The reviewers of an MR | `PUT /projects/:p/merge_requests/:iid` | `reviewer_ids` and nothing else |
| Create a file of the team space | `POST /projects/:p/repository/files/:path` | `branch`, `content`, `commit_message` |
| Change a file of the team space | `PUT /projects/:p/repository/files/:path` | The same and `last_commit_id` |
| Create the team space | `POST /projects` | `name`, `path`, `namespace_id`, `topics`, `visibility: private`, `initialize_with_readme` |
| Create its branch | `POST /projects/:p/repository/branches` | `branch`, `ref` |

**The guard** (`gitlab/guard.ts`):

- `allowedRead(path)`: the path starts with `/api/v4/` and no segment is `diff`, `diffs`, `changes`, `raw`, `archive`, or a blob's raw content. It is a list of what is refused, not of what is allowed. The read of an MR's discussions (UC-24 A9) passes it unchanged; no write to a discussion is allowed (`guard.test.ts` "UC-24 A9: …").
- `allowedWrite(method, path, body)`: one of the five rules above, each with its exact set of body keys. A file's name must be `team.json` or `members/<name>.json`.
- The guard checks the shape of a request. It does not check which project, which branch or whose member file: `teamspace/space.ts` builds the member file's path from the signed-in member, and GitLab's own permissions decide the rest.

## 9. The local API

`handle(deps, message)` in `engine/service.ts` is the only way a view changes anything. Every answer is `{ ok: true, snapshot, data? }` or `{ ok: false, error, snapshot }`, so a view never holds stale state.

| Group | Messages |
|---|---|
| Read | `snapshot`, `refresh`, `agreement:check`, `agreement:history`, `space:groups`, `space:projects` |
| Setup | `setup:use {base}`, `setup:signin`, `setup:alone`, `setup:space {path}`, `setup:switch`, `forget` |
| An MR | `act` with `set_reviewer`, `take`, `reassign` `{key, username}`; `hand_off {key, username or null, wrongPerson}`; `commit {key, by}`; `snooze {key, until or null}`; `dismiss`, `restore` `{key}` |
| A ticket | `ticket {act: dismiss, restore or snooze, keys, until?}` |
| The member | `availability`, `hours`, `timeoff:add {from, to}`, `timeoff:remove {index}`, `session {minutes or null}` |
| The team | `space:create {groupId, name, projects}`, `team:projects {paths}`, `team:agreement {agreement}` |
| This host | `settings {notifications?, token?, prefs?, theme?, own?, iconOpens?, jiraUrl?}`, `notify:test`, `inbox:read {comments?}` (with `comments`, only the entries about comments are marked read; without, every other one), `focus {key, sheet?}` |
| From a GitLab page | `page:mr {projectPath, iid}`, and in `engine/index.ts`: `page:view`, `page:sidepanel` |

Every `act` is checked against `MrView.actions` of a board evaluated at that moment: a view cannot ask for what the engine did not offer.

The Claude tab has its own messages, handled by `handleClaude` in `engine/claude.ts` and not put in line with the others, because a reader of a conversation may be held for seconds. **Unless `settings.claudeTab` is true, every one of them is answered `off`** before anything else is read or asked (UC-37 A10).

| Message | Answer |
|---|---|
| `claude:state`, `claude:connect {code}`, `claude:disconnect` | `Link`: `none`, `connected` with the address, the workspace, its project, the conversations and the sessions open elsewhere, or `lost` with a reason |
| `claude:sessions` | The conversations, and the sessions open elsewhere (UC-37 A11) |
| `claude:events {session, from, wait}` | `Events`: the events of that conversation from `from`, whether Claude is working in it, and the conversations |
| `claude:prompt {session or null, text}` | The conversation, the next number, the conversations. With `null` the service worker starts a conversation first |
| `claude:new` | The new conversation's id, the conversations |
| `claude:transcript {session}` | UC-37 A11: what a session open elsewhere said lately, read whole, with both lists |
| `claude:copy {from, text}` | UC-37 A11: a conversation that continues that session as a copy takes the prompt; answered as `claude:prompt` |
| `claude:stop {session}`, `claude:open {session}`, `claude:close {session}` | Nothing, or the conversations |

The contract with the bridge is `claude/protocol.ts`, `BRIDGE_VERSION = 3` (Chrome connects to `BRIDGE_MIN = 2` and up; a bridge of version 2 lists no session open elsewhere):

```ts
type SessionInfo = { id: string; title: string; running: boolean; next: number; startedAt: string; lastAt: string };
type Hello  = { bridge: 'balto-claude'; version: number; workspace: string; sessions: SessionInfo[] };
type Events = { events: BridgeEvent[]; first: number; next: number; running: boolean; sessions: SessionInfo[] };
```

| Route | Takes | Answers | Refuses |
|---|---|---|---|
| `GET /v1/hello` | — | `Hello` | — |
| `GET /v1/sessions` | — | `{ sessions }` | — |
| `GET /v1/events` | `session`, `from`, `wait=1` | `Events` | 404 `no_conversation` |
| `POST /v1/prompt` | `{ session, text }` | 202 with the next number and the conversations | 404 `no_conversation`, 409 `busy`, 400 `empty`, 413 `too_long` |
| `POST /v1/stop` | `{ session }` | `{ ok }` | 404 `no_conversation` |
| `POST /v1/new` | — | `{ session, sessions }` | 409 `too_many` |
| `POST /v1/open` | `{ session }` | `{ ok }` | 404 or 409 `no_conversation`, 409 `no_claude_panel` |
| `POST /v1/close` | `{ session }` | `{ sessions }` | 404 `no_conversation` |

Before any route: 403 `not_from_balto`, then 401 `code_invalid`. An unknown route is 404 `not_found`.

- A conversation's `id` is the Claude Code session id it was first given. `title` is the first line of its first prompt, cut to 60 characters, and empty before one.
- The list is ordered: where Claude is working first, then the most recently active.
- `SESSIONS_MAX = 8`. A prompt is at most 100 000 characters. Each conversation keeps its last 5000 events.
- A client that meets a bridge with `version < 2` answers `bridge_old` and does not connect.
- In Chrome the key `claude` still holds only the address, the code and the workspace's name.

## 10. Folder layout

```text
extension-next/
  manifest.json            the Chrome manifest
  build.mjs                builds dist/, dist-vscode/ and balto-vscode.vsix; checks the bundles for the token
  icons.mjs, vsix.mjs      the icons as generated PNGs; the .vsix archive
  src/
    core/                  PURE
      clock/               the working clock, Bern time
      calendar/            days and time-off entries
      timeline/            the observation type, the holder rule, the replay
      assignment/          the reviewer pick
      escalation/          the reminder ladder
      roster/              the agreement's values and diff
    gitlab/                port.ts, api.ts, rest_reader.ts, guard.ts, links.ts, gitlab_url.ts, jira_keys.ts
    teamspace/             schemas.ts, space.ts
    engine/                index.ts (service worker), service.ts, sync.ts, store.ts, model.ts, board.ts,
                           evaluate.ts, queue.ts, tree.ts, dispatcher.ts, badge.ts, agreement.ts,
                           comments.ts, choices.ts, note_click.ts, http.ts, chrome.ts, claude.ts
    claude/                protocol.ts, client.ts
    content/               content.ts, pill.ts, bridge.ts, detect.ts
    ui/                    transport.ts, host.ts, dom.ts, row.ts, menu.ts, life.ts, icons.ts, balto.css,
                           app.html, app/ (the screens), popup/
    vscode/                extension.ts, shell.ts, host.ts, platform.ts, file_store.ts, lock.ts, http.ts,
                           detect.ts, branch.ts, page.ts, protocol.ts, vscode.css, webview/, claude/
    words.ts               durations and Bern-time text, shared
    architecture.test.ts   the structure, as tests
  vscode/                  the VS Code manifest, its icon and its README
  test/                    gitlab_model.ts (a small GitLab in memory), fake_chrome.ts, harness.ts,
                           vscode_harness.ts, scenario.ts, fixtures/
  e2e/                     Playwright: extension.spec.ts, vscode.spec.ts, claude.spec.ts,
                           vscode-real.spec.ts, gitlab-stub/
  scripts/                 spec-coverage.mjs
  docs/                    this documentation
  dist/, dist-vscode/      built; dist-e2e/ and balto-vscode.vsix are not kept in git
```

Where new code goes:

| It is | It goes in |
|---|---|
| A rule about time, a holder, a pick or a reminder moment, with no outside input | `core/`, with its test |
| Anything that names a GitLab path, reads a GitLab answer, or builds a GitLab or Jira address | `gitlab/` |
| A field of a shared file | `teamspace/schemas.ts`, as a schema change a person approved |
| What a member may do, what a list holds, when a reminder is shown | `engine/` |
| What a member sees | `ui/`, as a function of the `Snapshot` |
| Something only Chrome has | `engine/index.ts`, `engine/http.ts`, `ui/transport.ts`, `content/` |
| Something only VS Code has | `vscode/`; if it needs VS Code's API, `vscode/extension.ts` behind `Shell` |

## 11. Tests at this level

| Layer | Where | Against | What it proves |
|---|---|---|---|
| The core | `src/core/**/*.test.ts` | Nothing: pure | The clock, the holder rule row by row, the replay, the pick, the ladder |
| The GitLab port | `src/gitlab/*.test.ts` | Recorded answers in `test/fixtures/gitlab-latest/`; the GitLab model | The reader, the guard, the links |
| The team space | `src/teamspace/*.test.ts` | The GitLab model | Closed schemas, one writer per file, creating the space |
| The engine | `src/engine/*.test.ts` | `test/harness.ts`: the GitLab model, a fake Chrome, a settable time | Setup, sync, the evaluator, the dispatcher, every action |
| The screens | `src/ui/**/*.test.ts`, `src/vscode/view.test.ts` | jsdom, a `Snapshot` | What a screen shows and sends |
| The VS Code host | `src/vscode/*.test.ts` | `test/vscode_harness.ts`: a recorder for the shell, temporary folders | The address, the timers across windows, the notifications |
| The bridge | `src/vscode/claude/*.test.ts`, `src/claude/*.test.ts` | Real sockets, a real child process playing Claude Code (`fake-claude.mjs`) | The checks, the routes, the process |
| The structure | `src/architecture.test.ts`, `src/core/purity.test.ts`, ESLint | The source text | The dependency rules of [C3, section 6](c3-components.md#6-dependency-rules-and-what-holds-them) |
| End to end | `e2e/*.spec.ts` | The built extension in Chromium against `e2e/gitlab-stub/`, which serves the GitLab model over HTTP; the built VS Code view against the real host | The flows a member walks |

No test talks to a real GitLab. `e2e/vscode-real.spec.ts` starts a real VS Code and runs only when `BALTO_VSCODE` names the program.
