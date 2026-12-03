# Balto extension-next: traceability

**Status:** audit of 1 December 2026. Every source file under `extension-next/src/` was read against the earlier specification in [docs/extension-next/](../../docs/extension-next/README.md); the findings marked as likely defects were then checked again in the code.

This document answers one question in both directions: **does the specification cover the code, and does the code do what the specification says?** It is the map from a use case to its code and its tests, and the list of where they disagree.

[Documentation index](README.md)

## 1. How to check it again

```bash
node extension-next/scripts/spec-coverage.mjs             # the report
node extension-next/scripts/spec-coverage.mjs --strict    # exits 1 when a criterion marked "Proven" is named by no test
node extension-next/scripts/spec-coverage.mjs --tests "UC-31 A2"   # the tests that name an ID
```

The script reads the acceptance criteria of [use-cases.md](use-cases.md) and the titles of every test, and reports:

1. the criteria by state;
2. criteria marked "Proven" that no test names;
3. criteria marked "Untested" or "Not built" that a test does name, so either the state or the test's ID is wrong;
4. flows that tests name and the specification of that use case does not have;
5. use cases that tests name and extension-next does not specify.

On 2 December 2026 every criterion marked "Proven" is named by a test. The script is not part of `npm run verify`; adding it there with `--strict` is a person's decision ([roadmap](roadmap.md#5-next)).

## 2. From use case to code to tests

| Use case | Code that implements it | Tests |
|---|---|---|
| UC-28 Set up in this browser | `ui/popup/`, `content/detect.ts`, `engine/service.ts` (`setup:*`, `applyIconClick`, `registerContentScript`, `forget`), `gitlab/api.ts` (`me`, `spaces`) | `engine/service.test.ts`, `engine/queue.test.ts` ("What the toolbar icon opens"), `ui/popup/view.test.ts`, `content/detect.test.ts`, `gitlab/api.test.ts`, e2e `extension.spec.ts` |
| UC-36 In VS Code | `vscode/` except `claude/`, `ui/app/setup.ts` | `vscode/host.test.ts`, `view.test.ts`, `platform.test.ts`, `store.test.ts`, `detect.test.ts`, e2e `vscode.spec.ts`, `vscode-real.spec.ts` |
| UC-29 The team space | `teamspace/space.ts` (`createSpace`, `readSpace`), `engine/service.ts` (`space:*`), `ui/app/screens.ts` | `teamspace/space.test.ts`, e2e `extension.spec.ts`, `vscode.spec.ts` |
| UC-30 Alone | `engine/board.ts` (`myFileOf`, `valuesOf`), `engine/agreement.ts` (`checkOwn`), `engine/sync.ts` (the archived flags) | `engine/evaluate.test.ts`, `engine/agreement.test.ts`, `engine/queue.test.ts` ("Projects archived in GitLab") |
| UC-24 Read GitLab | `engine/sync.ts` (A9: `readThreads`), `gitlab/api.ts` (A9: `discussions`), `rest_reader.ts`, `guard.ts`, `engine/http.ts`, `vscode/http.ts`, `content/content.ts` | `gitlab/*.test.ts`, `engine/http.test.ts`, `engine/service.test.ts` |
| UC-04 State and holder | `core/timeline/`, `core/clock/`, `engine/evaluate.ts` | `core/timeline/*.test.ts`, `core/clock/clock.test.ts`, `engine/evaluate.test.ts`, `engine/reminders.test.ts` |
| UC-35 The agent tag | `gitlab/rest_reader.ts` (the bot flag), `engine/evaluate.ts` (`byAgent`), `ui/dom.ts` (`agentTag`) | `engine/queue.test.ts`, `ui/app/views.test.ts` |
| UC-12 Hours, time off, availability | `core/clock/`, `core/calendar/`, `engine/service.ts` (`hours`, `timeoff:*`, `availability`), `teamspace/space.ts` (`updateMyFile`), `ui/app/screens.ts` (Days) | `core/clock/clock.test.ts`, `core/calendar/days.test.ts`, `teamspace/space.test.ts` |
| UC-03 Working agreement | `engine/agreement.ts`, `core/roster/agreement_rules.ts`, `teamspace/schemas.ts`, `engine/service.ts` (`team:agreement`, `agreement:*`), `ui/app/agreement.ts` | `engine/agreement.test.ts`, e2e `extension.spec.ts` |
| UC-20 The team | `engine/service.ts` (`people`), `ui/app/screens.ts` (Team) | `engine/queue.test.ts` ("rule 17") |
| UC-21 Projects | `engine/service.ts` (`team:projects`), `engine/sync.ts` (`syncTeam`), `ui/app/screens.ts` (Projects) | `engine/queue.test.ts`, `ui/app/views.test.ts` |
| UC-33, UC-34 Decisions and stages | `engine/queue.ts`, `engine/tree.ts` (`stageOf`, `stepsOf`), `ui/app/home.ts`, `ui/life.ts` | `engine/queue.test.ts`, `ui/app/views.test.ts`, e2e `extension.spec.ts` |
| UC-06 Review, take, open | `engine/evaluate.ts` (the actions), `engine/service.ts` (`act: take`), `gitlab/links.ts`, `ui/row.ts`, `ui/menu.ts`, `ui/transport.ts` (one tab per MR) | `engine/evaluate.test.ts`, `engine/service.test.ts`, `gitlab/links.test.ts`, `ui/app/views.test.ts`, e2e `extension.spec.ts` |
| UC-07 Commit, hand off, snooze | `engine/choices.ts`, `engine/service.ts` (`act: commit`, `hand_off`, `snooze`), `ui/app/sheets.ts` | `engine/choices.test.ts`, `engine/service.test.ts`, `engine/queue.test.ts`, `engine/reminders.test.ts`, e2e |
| UC-31 Dismiss | `engine/evaluate.ts`, `engine/service.ts` (`act: dismiss`, `restore`, `ticket`, `settleHidden`), `ui/row.ts` (`hiddenRow`), `ui/app/home.ts` | `engine/queue.test.ts` ("Dismiss"), `ui/app/views.test.ts`, `ui/popup/view.test.ts`, `content/pill.test.ts`, e2e |
| UC-05 The next developer | `core/assignment/choose_reviewers.ts`, `engine/evaluate.ts` (`candidatesOf`, `suggestionFor`), `engine/service.ts` (`act: set_reviewer`, `isOffToday`) | `core/assignment/choose_reviewers.test.ts`, `engine/evaluate.test.ts`, `engine/queue.test.ts`, e2e |
| UC-25 From the MR page | `content/`, `engine/index.ts` (`fromPage`), `engine/http.ts` | `content/*.test.ts`, `gitlab/guard.test.ts`, e2e |
| UC-08 What blocks my MRs | `engine/evaluate.ts`, `ui/app/home.ts` | `ui/app/views.test.ts` |
| UC-09 Remind and escalate | `core/escalation/`, `engine/evaluate.ts` (the planned moments), `engine/dispatcher.ts` (A6: `commentsInboxed`), `engine/comments.ts` (A6), `engine/note_click.ts`, `engine/badge.ts`, `ui/app/inbox.ts`, `vscode/platform.ts` | `core/escalation/ladder.test.ts`, `engine/service.test.ts` ("The dispatcher", "Comments on my MRs"), `engine/comments.test.ts`, `engine/reminders.test.ts`, `engine/note_click.test.ts`, `engine/queue.test.ts` ("The Inbox"), `architecture.test.ts` |
| UC-10, UC-11 Hand back, land | `core/timeline/` | `core/timeline/build_timeline.test.ts` |
| UC-32 The Overview | `engine/tree.ts`, `gitlab/jira_keys.ts`, `gitlab/links.ts` (`ticketLink`), `ui/app/tree.ts` | `engine/queue.test.ts` ("The Overview"), `ui/app/views.test.ts`, e2e |
| UC-37 Claude Code from Chrome | `claude/`, `engine/claude.ts`, `vscode/claude/`, `ui/app/claude.ts` | `claude/*.test.ts`, `engine/claude.test.ts`, `vscode/claude/*.test.ts`, `ui/app/claude.test.ts`, e2e `claude.spec.ts` |
| The structure | — | `architecture.test.ts`, `core/purity.test.ts`, ESLint, the build check |

## 3. Code that no use case reaches

Code that is in the package, mostly with tests, and that no flow of extension-next runs. It came with the core from before the Go port ([decision XD17](architecture/README.md#architecture-decisions)).

| Code | What it is for | Why it is not reached | Tests that name it |
|---|---|---|---|
| `core/assignment/`: the rows for sparring partners and pools | Review plans (UC-22) | The engine always passes no plan and no reviewers | "UC-05 A7", "A8", "A11", "row 1" to "row 5" |
| `core/assignment/`: `username_unknown`, `cannot_approve` | UC-05 E3, E4 | The engine fixes both to "known" and "can approve" | "UC-05 E3", "UC-05 E4" |
| `core/timeline/`: the actions `assign_reviewer`, `hand_off`, `hand_back`, `mark_urgent`, `nudge`, `snooze`; "Balto named last"; excluded events; the trigger `by_hand` | The server's own record of who reviews | The engine emits only `commit`. Who reviews is GitLab's reviewer field | "UC-05 E2", "UC-06 A5", "UC-07 E1", "UC-23 E5", and others in `build_timeline.test.ts` |
| `core/timeline/`: rows 1 and 7 of the holder rule; the AI halves of rows 5 and 6 | Lanes, verification, AI findings | No lane, no finding and no evidence flag is passed in | "UC-04 row 1", "row 7", "UC-16", "UC-16 A3" |
| `core/timeline/`: an older observation, two that disagree | UC-04 E2, E4 | There is one observation per MR | "UC-04 E2", "UC-04 E4" |
| `core/escalation/`: `holder_away`, `away_reassigned`, `nudged` | UC-09 A4, UC-08 | The engine discards the first two and passes no nudges | "UC-09 A4" (two), "UC-08 step 2" |
| `core/clock/`: review windows | UC-12 A4 | The engine passes no windows | Six tests titled "UC-09: … review window …" |
| `core/calendar/days.ts`: all but `localDateOfInstant` and `nextDay` | The calendar's cells, back-dated time off, merging entries | No calendar grid; entries are not merged on save | "UC-12 A5", "A6", "E2", "E3", "T1" |
| `core/roster/agreement_rules.ts`: `previewAgreement`, `invalidValue`, `AGREEMENT_RANGES`, `normalised`, `agreementAt` with more than one version | The preview against 30 days; versions that govern by date | Not called. The engine checks against the schema's limits and passes one version | None |
| `core/insights/percentiles.ts` | Insights (UC-13) | Not called | None |
| `core/plans/` | Review plans | An empty folder | — |
| `gitlab/rest_reader.ts`: `readOverview`, `listMerged`, `currentUser` | The server product's overview sync and history import (UC-01, UC-24) | `gitlab/api.ts` uses only `readMergeRequest` and the version | "UC-24 main flow", "UC-24 E6", "UC-24 A8", "UC-01 step 8", "UC-01 E6", "E7, E8" |
| `content/detect.ts`: Jira | UC-01 step 6 | The popup uses only "is this GitLab" | "UC-01 step 6", "UC-01 rules" |
| `gitlab/jira_keys.ts`: `hasEvidenceBlock`, `jiraUrlOf` | UC-16, UC-14 | The evidence flag reaches no state; both hosts pass no Jira address to the reader, so its `jiraUrl` is always null | "UC-14", "UC-16" |
| `engine/service.ts`: the message `mr` | — | It does nothing | None |

**To decide:** keep this code for the phases that will use it (review plans, Insights), or remove it with its tests so that every test proves something a member can meet. Until then a green core test for one of these IDs says nothing about the product.

## 4. Where code and specification disagree

Each row is something the earlier specification said and the code does not do, or does differently. The [use cases](use-cases.md) describe the code and mark these "Differs", "Partly" or "Not built". For the rows of section 4.2, **a person decides** whether the code or the text is right; the recommendation is the author's of this audit.

### 4.1 Defects found, and what became of them

Found by the audit of 1 December 2026. Those with a clear fix were fixed on 2 December 2026, each with a test written first and named after its use case.

| # | What was wrong | State | Test |
|---|---|---|---|
| D1 | "Changes requested" named the MR's holder, who is then the author: the member read that they themselves asked for changes | **Fixed.** It names the reviewer who answered, or says "A reviewer asked for changes" | `engine/service.test.ts` "UC-09: "changes requested" names the reviewer who asked, not the author" |
| D2 | A fresh read that failed did not hold the reminder; it was shown from the cache | **Fixed.** The reminder is held, not settled, and shown once a read works | `engine/service.test.ts` "UC-09: a reminder is held while the fresh read of its MR fails, and shown once it works" |
| D3 | With notifications off, or blocked by the host, nothing reached the Inbox | **Fixed.** The moment is settled and goes to the Inbox; nothing is shown, and nothing is replayed later | `engine/service.test.ts` "UC-09: with notifications off or blocked, nothing is shown and the Inbox still says it" |
| D4 | The daily cap counted reminder keys and urgent ones, and dropped what was over it | **Fixed, by recommendation.** A notification counts once; an urgent one not at all; a reminder over the cap is in the Inbox, not on the desktop, and is not shown the next day. The cap is now decided after the fresh read | `engine/service.test.ts` "UC-09: one notification counts once against the daily cap, and an urgent one not at all", "UC-09: a reminder over the daily cap is in the Inbox, not on the desktop" |
| D5 | The next developer could be someone on a team holiday or a day they do not work | **Fixed.** The suggestion and the write use one test, `isOffToday` | `engine/evaluate.test.ts` "UC-05 E6: someone on a team holiday or a day they do not work is not suggested" |
| D6 | A reviewer who had answered was in no list when the MR was not theirs | **Fixed.** It is in the team's list, counted under "Not your move" and can be listed, also alone. A take-over is no longer offered to someone who already reviews the MR. *The count on the "Team" scope still adds the member's own lists* | `ui/app/views.test.ts` "UC-34: an MR I reviewed and no longer hold is counted under "Not your move" and can be listed" |
| D7 | The holder's time off silently drops reminders: their later reminders and the author's offer to reassign are dropped, and nobody is told | **Open.** Telling the author "Ana is away" is a new notification and needs a person's word | — |
| D8 | When another GitLab user signed in, the first user's inbox, snoozes, dismissals and local hours stayed | **Fixed.** The log and the local file are forgotten and notifications on screen withdrawn | `engine/service.test.ts` "UC-28 E6: another GitLab user in this browser starts clean: …" |
| D9 | VS Code can say "Chrome" in the words about why reminders do not reach the member | **Open.** Uncertain whether VS Code can reach that state | — |

Noticed while fixing, and left for a person:

| # | What | Where |
|---|---|---|
| D10 | **A second GitLab user inherits "when Balto began to watch".** The cache's `firstSeen`, `watchingSince` and `readAt` stay, so the second user can be told about reviews that already waited (UC-04 A4 does not hold for them). The stored `focus` stays too | `engine/service.ts`, `setup:signin` |
| D11 | **The list before the weekend comes an hour late.** "Is this the last working day" looks at the next working moment from one hour later; with the list set to 15:00 and hours until 17:00 it comes at 16:00 | `engine/dispatcher.ts`, `lastWorkingDay` |
| D12 | **An MR the member wrote and also reviews** has the role "reviewer", so it is not in "Mine", and when they do not hold it as reviewer it is in no list | `engine/evaluate.ts`, the lists |
| D13 | **A member with no member file is never "off":** on a team holiday they are still suggested and can be assigned | `engine/evaluate.ts`, `isOffToday`. By design today: Balto does not know their days |
| D14 | **A row's avatar for a review is the author's,** also when someone else holds the MR | `ui/row.ts` |

### 4.2 Built differently from the text a person saw

| # | The earlier text | The code | Recommendation |
|---|---|---|---|
| S1 | The team's MRs are read every 10 minutes, the members every hour, `/user` at start (specification 3.2) | The team every 5 minutes, with the members each time; `/user` every 2 minutes | Accept the code; the reading budget is still to be measured on a real GitLab (E0.5) |
| S2 | The author is told "no reviewer" after 5 working minutes | At once | Accept: the author confirms the pick anyway |
| S3 | A reminder is never based on something older than a few seconds | 60 seconds | Accept |
| S4 | Hours kept in the browser are **offered** for the member file on joining a team, after the member confirms | Moved without asking, when the member has no file yet | Decide. The data becomes visible to the team |
| S5 | A new agreement applies to reviews requested after publishing | To every open review at once | Accept, or pass the real publishing time to the core, which already supports it |
| S6 | "Open GitLab to do this", and the action continues there | Balto opens a GitLab tab in the background itself | Accept the code |
| S7 | UC-29 A1: Balto offers to open an existing space; E1: "Use an existing project" | A line of text; not built | Accept, or build |
| S8 | "Quiet: no sound, no animation in a loop" (UX 1) | Sound on by default, and a pulsing icon, both asked for on 28 November 2026 | The principle was overtaken; it is removed here |
| S9 | A returned MR "says so once" | "Back: asked again" stays while the member holds it | Accept |
| S10 | The reassign list orders the others by fewer open reviews | People who are off come after everyone available, then by open reviews | Accept |
| S11 | The keys are active only while a row has the focus | `/`, `?`, Z and N work without one | Accept |
| S12 | The project's name is `balto-team` | Its path is; its name is the team's name | Accept |
| S13 | A commitment of a merged MR is removed from the member file | Entries are dropped by age: commitments after 7 days, "wrong person" after 30 | Accept |
| S14 | A commitment names a project ID | A project path | Accept |
| S15 | "No free text" in the team space | Two free strings: the team's name and the urgent label | Accept, and say so |
| S16 | Host access is asked for Jira too, and Balto connects to Jira | No request to Jira and no permission for it | Accept: fewer permissions |
| S17 | Reads from GitLab are as listed in specification 3.2 | Six more: the version, a user's bot flag, a user's id, the groups, a group's projects, the commits of `team.json` | Documented in [C4, section 8](architecture/c4-code.md#8-what-is-asked-of-gitlab) |
| S18 | Per-project allocations (`allocations`), and the Developer role in the MR's own project | No such field; the role is taken from the team space only | Accept until a team asks |
| S19 | VS Code: an address is used only after GitLab named a user there | The member's own setting is used unverified, and a typed address is kept when GitLab names no user | Accept: [UC-36](use-cases.md#uc-36-use-balto-in-vs-code) says so |
| S20 | VS Code: seven commands; six kinds of request from the view; files as listed | Nine commands; seven kinds; `bridge.json` too | Documented in [C2](architecture/c2-containers.md) |
| S21 | The Claude tab: "Nothing listens until the member asks" | True until the first command. After it, the listener starts again whenever a window opens, until the member stops sharing | Decide (N13). [UC-37 A7](use-cases.md#uc-37-ask-claude-code-from-chrome) says so |
| S22 | From the workspace Balto reads only `.git/HEAD` and `.git/config` | Also the `.git` pointer file of a worktree and `commondir` | Documented |

### 4.3 Specified and not built

Review plans (UC-22); Insights (UC-13); the calendar grid; review windows; "Away until" a date; the agreement's preview against 30 days and telling members what changed; "Hand back"; "Track this project" in the popup; a team switcher; the timeline bar; the Inbox by ticket; one reminder for several MRs of a ticket; the line of stages in the pill; the pill staying closed while the side panel shows the same MR; telling admins about "Needs owner" and "reader out of date"; the highlight at half of the target; skipping a reminder after recent activity; the limit of two hand-offs; an unsupported GitLab version (UC-28 E4); a 90-day history; a parity fixture against the Go core.

Each is marked in [use-cases.md](use-cases.md) where it belongs, and listed for the screens in [UX, section 12](ux.md#12-designed-and-not-built).

## 5. IDs to repair

Repaired on 2 December 2026, by renaming the title and nothing else:

| Test | Was titled | Now |
|---|---|---|
| `engine/queue.test.ts`, three tests about a whole ticket; `ui/app/views.test.ts`, one | UC-31 A3, which is "merged or closed, it leaves Dismissed" | **UC-31 A4** |
| `engine/evaluate.test.ts` "… someone on time off or away is not suggested" | UC-05 A1, which is "the author already chose a reviewer in GitLab" | **UC-05 step 3** |
| `teamspace/space.test.ts` "… a Developer cannot change team.json; an admin can" | UC-29 E2 / UC-03 | **UC-03 E4** |
| `vscode/claude/bridge.test.ts`, `engine/claude.test.ts`, "a conversation that is not there …" | UC-37 A8 | **UC-37 E8** |

Still to repair:

| Test | Its title says | It proves | Rename to |
|---|---|---|---|
| `core/calendar/days.test.ts` "UC-12 T1: …" | A flow "T1" that no use case has | The days an entry covers | The flow it serves, or no ID |
| `core/timeline/build_timeline.test.ts` "UC-07 E1: a reviewer who returns the MR leaves it in "Needs reviewer", …" | UC-07 E1, which here is "nobody else can take it" | The core's own hand-off action, which no flow reaches ([section 3](#3-code-that-no-use-case-reaches)) | Remove with that code, or leave |
| Tests titled after the plan (`E1.4 AC3`, `E2.2 AC1`, `E4.1`, `E4.5 AC2`, …) and after sections of the earlier UX document (`UX section 2`, `UX section 4`, `X4`) | A task or a section that this document set no longer has | Behaviour of UC-24, UC-09, UC-04, UC-28 | The use case, as [use-cases.md](use-cases.md) lists them under "Untested" |

Also in the source: `gitlab/gitlab_reader.ts` names a file `set_reviewer.ts` that does not exist; `engine/sync.ts` has a comment "5 and 10" for the intervals; several comments point to sections of `docs/extension-next/ux.md` by number.

## 6. Built, and named by no test

The script lists them: every criterion marked "Untested". The ones that matter most, because a rule depends on them:

| Behaviour | Why it matters |
|---|---|
| The service worker's message gate: what a GitLab page may ask ([EN-9](rules.md#2-rules-of-this-package)) | A content script runs inside another site's page |
| The digest and the list before the weekend | Two notifications with no test at all |
| `hand_off` with "wrong person", and "Remove me as reviewer" (UC-07 A3, A4) | They write to GitLab and to the member file |
| A review session holding reminders (UC-06 A1) | Rule 2 of the dispatcher |
| Tracking projects (UC-21) | A write to `team.json` |
| The alarms' periods in Chrome | The reading budget |
| `words.ts`, `core/roster/agreement_rules.ts`, `core/escalation/mr.ts` | No test file of their own |
| The pill's card (`renderPill`) | The only UI inside GitLab's page |

## 7. What the earlier documents get wrong

[docs/extension-next/](../../docs/extension-next/README.md) is kept as the record of how extension-next was proposed and built. Read it for the reasons. For what the product does, this document set is the one to trust. Where they differ:

- Its **UX sections 4 to 8** describe a card screen, a four-item bottom bar and a popup-first icon that section 12 replaced; section 13 then replaced Home again. Its section 13.3 says "Not your move" opens the Overview; 13.7 and the code list the stage on Home.
- It has **two use cases numbered UC-31 A3** and two decisions numbered N13.
- Its **plan, sections 1 and 2**, name React, `local_api.ts`, `cache.ts`, `evaluator.ts`, `reader.ts`, `writer.ts`, `fake.ts`, `core/ladder/`, `core/choose_reviewers/` and `spikes/`. None exists; the layout is [C4, section 10](architecture/c4-code.md#10-folder-layout).
- Its **specification, section 3.2**, has the intervals and the list of requests of point S1 and S17.
- Its **UX never mentions the Claude tab**, the fifth item of Chrome's navigation.
- Its **claude-tab.md describes one conversation.** Since 1 December 2026 the bridge keeps several: "New conversation" adds one instead of forgetting the old one (its A4), the routes take a conversation's id and there are two more (its section 4), and "more than one conversation" is no longer "not built" (its section 8).
