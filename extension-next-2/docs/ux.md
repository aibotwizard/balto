# Balto extension-next: UX specification

**Status:** as built on 1 December 2026 · [section 12](#12-designed-and-not-built) lists what was designed and is not there
**Read with:** [use cases](use-cases.md), [glossary](glossary.md). Colour, type and wording follow the server product's [UX foundations](../../docs/ux/foundations.md).

Extension-next has no web address. Everything a member sees is a surface of the Chrome extension or of the VS Code extension. This document says which surface does which job, how each is laid out, and what each says in every state. It describes the screens as they are; the earlier design, with the reasons for each change, is kept in [docs/extension-next/ux.md](../../docs/extension-next/ux.md).

## 1. Surfaces, one job each

| | In Chrome | In VS Code | Its one job |
|---|---|---|---|
| X0 | **Toolbar icon** with a number | **Status bar item** "Balto 3" (V0), and the number on Balto's icon in the activity bar | "Is something waiting on me?" |
| X1 | **Popup**, 380 px wide | **Quick pick** "Go to a merge request…" (V1) | A glance, then on to GitLab. In Chrome also where Setup happens |
| X2 | **Side panel**, from 320 px | **The Balto view** in the side bar (V2) | Work the queue beside GitLab or the code |
| X3 | **Pill on the MR page** in GitLab | **Status bar item for my branch** (V3) | "Whose move is it on this MR?" and the one next action |
| X4 | **Notification** of the operating system | **VS Code notification** (V4) | One person, one MR, at most two actions |
| X5 | **Full view**, a browser tab | **Full view**, an editor tab "Balto" (V5) | What needs room: the team, the agreement, Settings |

Rules for all of them:

- **GitLab is one click from every MR.** The title of an MR is a link to GitLab, on every surface. Balto never stands between the member and the MR.
- **A decision is a row; everything else is a number** (UC-33, UC-34).
- **One screen set, two widths.** The side panel and the full view are the same screens. Nothing exists in one and not in the other.
- **An action that changes GitLab says so on its button** and carries the GitLab mark: "Set Ben as reviewer in GitLab". An action that writes to the team space says "Saved for your team" afterwards. An action that stays here says "Kept in this browser" or nothing.
- **Every list says where its data is from:** "Read from gitlab.company.com 2 min ago · Refresh".
- **The view holds still.** A read in the background never moves a list, closes a menu or takes the focus: a redraw keeps the scroll position, the focused control, the caret, the open details and an open menu, and a read that changed nothing redraws nothing.
- **Colour is never the only signal.** Every state has an icon and words; every icon button has a name and a tooltip.
- **The views decide nothing.** Holder, clock, level, order, counts and allowed actions come from the engine ([rules](rules.md), R5).

## 2. The toolbar icon (X0)

| State | The icon shows |
|---|---|
| Not set up, or not signed in to GitLab | "!" on the neutral colour |
| Outside my working hours, on time off, or Away | The mark, no number |
| Nothing waits on me | The mark |
| Reviews wait on me | Their number, on the primary colour |
| One of them is due soon | The mark turns red and pulses; the number on the warning colour |
| One of them is past its target | The red mark pulses; the number on the late colour |
| One of my own MRs in review is due soon or past its target | The red mark pulses, with no number of its own |

- The number counts the reviews that wait on the member and are not snoozed or dismissed. MRs the member holds as author are not in the number: the number means "someone waits for me".
- The tooltip says the same in words.
- The icon pulses only within the member's working hours.
- **A click** opens the side panel once Setup is done. It opens the popup until then, when the member is not signed in, and when the member chose "The popup" in Settings (UC-28 A1). Which side Chrome shows its side panel on is Chrome's setting, not Balto's, and Settings says so.

## 3. Setup

**Chrome: in the popup** (UC-28). Three steps with one button each, nothing to type and nothing to paste.

| Step | The popup shows | Action |
|---|---|---|
| 1 Allow | On a GitLab page: "Use Balto on gitlab.company.com?" and "Balto reads your merge requests here: titles, people and states. Never code, diffs or comments." Elsewhere: "Open your GitLab, then click the icon again." | "Use this GitLab"; Chrome asks to confirm |
| 2 You | "Hello, Teo", "@teo on gitlab.company.com", "Balto uses your GitLab sign-in. There is no account and no password." | "Continue" |
| 3 Your team | Each team space the member belongs to; "Only my merge requests"; "Set up a team space…" | The choice |
| Ready | "Balto is ready. From now on the icon opens the side panel." | "Open the side panel" |

| State | What the popup says |
|---|---|
| Not signed in to GitLab | "You are not signed in to GitLab. Balto cannot read your MRs." with "Open GitLab" |
| The member refused Chrome's question | "Balto is off for this address. Click Use this GitLab to be asked again." |
| Chrome no longer allows the address | "Chrome no longer allows Balto on gitlab.company.com" with "Use this GitLab" |

Until Setup is done, the side panel says "Finish setting up Balto … Click the Balto icon in Chrome's toolbar to continue."

**VS Code: in the view** (UC-36), [section 9](#9-balto-in-vs-code).

## 4. The popup (X1)

Shown during Setup, and afterwards only when the member chose it in Settings. A glance: it holds no sheet and no field to type in.

- **Header.** The team's name or "Balto", "My merge requests in GitLab", a button that opens the side panel, a button that opens the full view.
- **The line of stages** for the member's decisions.
- **Waiting on me.** Reviews that wait on the member, least time left first, five rows at most.
- **My MRs.** The member's own MRs that need them or lack a reviewer, three rows at most. With none of those, the member's other MRs.
- **The line below:** "1 more · 1 snoozed · 3 dismissed · Open in the side panel".
- **Footer.** The member's availability as a menu, when GitLab was last read, and "Refresh".

A row is the row of [section 5.2](#52-the-mr-row) without details: the title opens GitLab; "More" and "Dismiss" appear with the pointer or the focus. An action that needs a sheet opens the side panel on that MR. Dismissing in the popup has no "Undo": it says "Restore it in the side panel." The popup reads GitLab each time it opens.

| State | What the popup shows |
|---|---|
| Nothing waits | "Nothing is waiting on you." and, in a team, "2 MRs need a reviewer · Open" |
| GitLab cannot be reached | The last rows, dimmed, under the moment of the last read |
| Reader out of date | "Balto cannot read GitLab 18.6 yet. Nothing is guessed." |

## 5. Home, and the MR row (X2, X5)

### 5.1 Home

The same in the side panel and in the full view, in one column.

```text
 (◌3)──────(◌12)──────(◌9)──────(◌4)──────(◌2)            the MRs of the scope, by stage: a click lists a stage
 Draft    Pipeline    Review    Author    Ready
[ Needs me 5 ]  [ Mine 8 ]  [ Team 30 ]                   the scope
[ Filter: !131, title, project, author, ticket ]          above more than seven rows; always in the full view

Your next decision                               1 of 5
┌────────────────────────────────────────────────┐
│(S) !131 Retry failed webhooks                  │
│    Sam · payments/api · PAY-123                │
│    ● 1 h 15 min past target · agent            │
│    [ Review ]                       ⌄   ⋯   ⦸  │
│    Later · PAY-123                             │
└────────────────────────────────────────────────┘
Then                                                  4
 ▸ ATK-102   2 MRs  (◔ 2 h left)            ↗  ◷  ⦸      a ticket: opens to its MRs
   !88 Upgrade the linter …                               an MR that names no ticket is a row
 Show 12 more

Not your move
 (Pipeline holds 12) (9 in review) (4 with authors)       numbers, not rows: a click lists the stage

▸ Snoozed  1
▸ Dismissed  3
Start a review session
Read from gitlab.company.com 2 min ago · Refresh · Keys
```

In order:

1. **Banners,** only when they apply: reader out of date ("Balto cannot read GitLab 18.6 fully: … Nothing is guessed."), "GitLab cannot be reached. Showing what was read 25 min ago.", "Payments cannot be read. Showing only your MRs.", "You are off until Mon 08:00. Clocks are paused.", the prompt "Review before requesting more" (UC-03 A1), and in the side panel "You are on !131 · Show it" when the tab beside it shows an MR Balto knows.
2. **The line of stages** for the chosen scope. A click on a stage lists that stage; "All stages" returns.
3. **The scope:** "Needs me", "Mine" and, in a team, "Team", each with its count.
4. **The filter,** by reference, title, project, author, ticket and source branch, in this browser, with no request.
5. **The content of the scope:**
   - *Needs me:* "Your next decision" with "1 of N" and "Later" (when there is another), then "Then" by ticket, then "Not your move" as numbers. With nothing: "Nothing is your move."
   - *Mine:* "My MRs", each with its holder. With nothing: "You have no open MRs."
   - *Team:* "Needs reviewer" ("Every MR has a reviewer." when empty), then "Everything else" ("Nothing else is open."), which also holds an MR the member reviewed and no longer holds.
   - *Alone,* there is no "Team" scope. A number under "Not your move" lists its stage under the heading "Open MRs".
6. **"Snoozed"** (only when it holds something) and **"Dismissed"**, each closed until opened, with its count.
7. **A review session:** "Start a review session", or "Review session until 15:30. Reminders are held. · End session".
8. **The line of where the data is from,** with "Refresh" and "Keys".

A list shows seven items at first, then "Show 12 more"; while the member filters it shows all. **An item is an MR, or a ticket with several:** a closed ticket names its MRs in one line with the most pressing clock, a link to Jira, and "Snooze" and "Dismiss" for the whole ticket (UC-31 A4). It opens by itself when one of its MRs is shown from a notification or the Inbox.

### 5.2 The MR row

| Part | A click | Notes |
|---|---|---|
| **Title** | Opens the MR's overview in GitLab | A real link: Ctrl or Cmd with a click, the middle button and "Copy link address" work |
| **Second line** | — | Author, project and ticket; or, for the member's own MR, who holds it and the project |
| **Third line** | — | A review that waits on the member keeps its clock chip ("1 h 15 min past target", "You: by 15:00"). A list that mixes states shows pills: the state, whose move it is ("Your move", a first name, "Nobody"), the clock. Then the tag "agent", the pipeline (a failed one is itself the link to it), and the flags "urgent", "Back: asked again", "open in this tab" |
| **Next action** | The one action the engine names: "Review" (opens the changes), "Answer", "Take it", "Set Ben as reviewer", "Reassign to Ben…" | A row whose next action would only open the overview has no button: the title does that |
| **Details** | Opens the details under the row; a second click closes them | One row is open at a time |
| **More** | A menu | Always shown |
| **Dismiss** | Hides the MR under "Dismissed" | "Dismiss: hide from my lists" |

**The details** hold: who holds it and the state in words; why ("Ben is next: 0 reviews today, 3 this week.", "When you are done, re-request the review in GitLab's Reviewers list.", "Ana has not answered. You can reassign the review."); the action in its full words ("Set Ben as reviewer in GitLab"); "Commit to a time", "Can't review", "Choose who reviews", "Someone else"; the shortcuts to GitLab; "Snooze until Mon 08:40" and "Dismiss"; and the facts: "Held for 1 h 30 min of working time · Round 1 · changed in GitLab 1 h ago."

**The "More" menu,** by the rules for a menu (arrow keys, Home and End, Esc closes and returns the focus, a click outside closes):

| Group | Items | Shown |
|---|---|---|
| In GitLab | Overview · Changes · Pipeline · "PAY-123 in Jira" · "payments/api: all MRs" | Pipeline when the MR has one; the ticket when a Jira address is set |
| Copy | "Copy link" · "Copy reference" (`payments/api!131`) | Always. The toast says "Copied the link" or "Copied the reference" |
| Balto | "Commit to a time…" · "Can't review…" · "Reassign…" · "Choose the reviewer…" · "Snooze until Mon 08:40" or "Wake now" · "Dismiss" · "Restore" | Only the actions the engine allows; a missing one is left out, not greyed |

**The sheets**

| Sheet | Holds | Changes |
|---|---|---|
| Commit to a time | "When will you answer !131?", then "Within 1 hour", "By end of day", "Tomorrow morning", each with its moment | The member file, or this browser |
| Can't review | "Hand off !131", why (optional; only "Wrong person" is kept), the people who can take it, "Remove me as reviewer in GitLab" | GitLab's reviewer field |
| Reassign | "Ana has not answered. Choose who reviews it; Ana's Balto will show that they took over.", the people | GitLab's reviewer field |
| Someone else | "Who reviews !140?", the people | GitLab's reviewer field |

A person's line says their name, how many reviews they hold open, and their availability: "Ben Weber · 1 open · Available · next: 0 today, 3 this week". Someone who is off cannot be chosen: the line says "Off today", "Away" or "Away until 2 Dec", never why. A sheet that changes GitLab says so and has no "OK"; the row changes when GitLab has answered.

**After Dismiss or Snooze** a line offers "Undo" for 8 seconds or until the next action. Dismissing a review the member holds adds "You are still its reviewer in GitLab" and "Hand off instead".

**A dismissed or snoozed row** is dimmed: the title, who holds it and the state in words, "Dismissed 3 days ago" or "until Mon 08:40", and "Restore" or "Wake now".

### 5.3 Keys

| Key | Does |
|---|---|
| ↓ ↑, or J K | Next and previous row |
| Enter, or O | Open the MR in GitLab |
| C | Open its changes in GitLab |
| → and ←, or Esc | Open and close the details |
| M | The "More" menu |
| S | Snooze |
| X | Dismiss |
| N | Later: the next decision |
| Z | Undo the last Snooze or Dismiss |
| / | The filter |
| ? | This list |

They never fire while the member types. `/`, `?`, Z and N work without a row in focus.

## 6. The other screens

**Navigation.** The side panel draws no bar at its top: Chrome's own bar above the panel already shows Balto's logo and name, and VS Code's title bar does in the view. The actions such a bar would hold are at the top of Settings, under "Actions". In the side panel a bar at the bottom: Home, Overview, Inbox (with a dot when something is unread), Days, Claude (when it is turned on in Settings), More. The full view has no bar of the host above it, so its sidebar starts with Balto's logo and name, then: Home, Overview, Inbox, Days, Claude, Team and Projects (in a team), Agreement (alone: "Way of working"), Settings, "My MRs in GitLab", and the member with their availability. A screen reached from More starts with "‹ More". "Claude" is in Chrome only, and only once the member turned on "Show the Claude tab" in Settings (UC-37 A10).

| Screen | What it holds |
|---|---|
| **Overview** (UC-32) | A filter. The member's own open MRs as trees under their Jira ticket, each ticket with its line of stages. A card is three short lines: the title with "Actions" (shows the MR on Home with its details open), the branches, the pills (state, whose move, "for 2 h", the clock). The state pill opens that MR's own line of stages |
| **Inbox** (UC-09) | Two filters at the top: "Only what needs me", and **"Comments"** (UC-09 A6) with the chat icon, the number of open comments on the member's MRs now, and a dot while an entry of them is unread. One entry per MR, newest first: the icon of the moment, what happened and when, a dot while unread; the MR as a link; pills for how it stands now; the row's next action and "More"; "2 earlier". An entry with nothing left to do is dimmed. Empty: "Nothing was shown in the last 14 days." **The comments are not shown by default:** only with "Comments" pressed, and then nothing else. Each is one entry per MR with the chat icon, "2 new unresolved comments" and a tag "3 unresolved", or "All resolved" and dimmed when none is open. Empty: "Nobody started a comment on your MRs in the last 14 days." Looking at the Inbox marks read what it shows: the default view its entries, "Comments" the comments. The dot on Inbox in the bar, and its number in the full view, never count comments |
| **Days** (UC-12) | The member's hours per weekday in Bern time; time off, with add and remove; availability as Available, At capacity, Away. "Saved for your team" or "Kept in this browser" |
| **Team** (UC-20) | The Developers of the team space: name, open reviews, availability, or "Not yet: gets no reminders". "Manage people in GitLab" |
| **Projects** (UC-21) | The tracked projects; for an admin, the group's projects to tick. "Archived in GitLab · not read" with "Stop tracking" |
| **Agreement** (UC-03) | The values, read by everyone. For an admin: a draft, "Changes in this draft", "Publish version 4…" with a confirming sheet, and the history. Alone it is **My way of working** |
| **Settings** | [Below](#settings) |
| **Set up a team space** (UC-29) | The group, the team's name, the projects to track, "Create the team space in GitLab" |
| **Claude** (UC-37) | Not connected: how to get a code, a field for it, "Connect". Connected, drawn as Claude Code's own panel, with no title above it: the conversation that is shown (a prompt in a filled block; a tool as a dot, its name and, in monospace, what it was used on; "✻ Claude is working…" in Claude's coral while it works), then **one box at the foot of the view**: the field for the prompt ("Ask Claude Code…"; Enter sends, Shift with Enter is a new line) and **a bar under it**: at the start the switcher, a pill with the name of what is shown (a turning wheel when Claude works there) that opens the list "Conversation" (under "In Balto" the tab's conversations; then the sessions open elsewhere under "*repository* ⎇ *branch*", each with "VS Code" or "Terminal"; "· working" where Claude works), and the project of what is shown, the repository with its branch; at the end "Conversation actions" (…: New conversation, Open in VS Code, Close conversation, Disconnect) and a square coral Send, or Stop while Claude works. A session open elsewhere is shown read only, with a line in the box "Open in *Terminal* · what you send continues it here as a copy; the session there is left as it is." and the field "Continue this session here…" (UC-37 A11). With no conversation: "Nothing yet. Ask Claude Code about the workspace, or ask it to do something there.", and Send starts one. Closing a conversation where Claude is working asks first. Lost: what failed, "Try again", "Connect with a new code" |
| **More** | Team and Projects (in a team), Agreement or "My way of working", Settings, "Add a team space" (alone), "Open the full view" |

### Settings

| Panel | Holds | In VS Code |
|---|---|---|
| Actions | First, a row of icon buttons, each with its name as a tooltip: "My merge requests in GitLab", "Open the full view" (opens Home there). Side panel only: the full view has "My MRs in GitLab" in its sidebar | The same; VS Code's title bar has them too |
| GitLab | The address, who the member is, the tag "Allowed" | "No sign-in needed", or "Access token" with where VS Code keeps it; "Use an access token…" (or "Use another token…" and "Remove the token"), which opens VS Code's own box; how to set `balto.gitlabUrl` |
| Team space | The space, "Switch team", "Set up a team space" | The same |
| The Balto icon opens | The side panel, or the popup; where Chrome's own setting for the side is | Not shown |
| Jira | The address tickets open at | The same |
| Notifications | On or off; about reviews waiting on me, my own MRs, the daily digest, the list before the weekend; the system's sound; keep on screen until I act; "Right now" (whether reminders reach the member now, and if not why and until when); the last notification the host refused; "Show a test notification" | "Notifications in VS Code"; no sound and no "keep on screen" |
| Way of working | Links to Days and to the agreement | The same |
| Claude Code | "Show the Claude tab", off until turned on. "The Claude tab sends prompts to Claude Code in your workspace in VS Code and shows its answers. While it is off, Balto asks nothing of this computer, and the connection to VS Code is forgotten." | Not shown: there is no Claude tab |
| Appearance | System, light, dark | Not shown: the view follows VS Code |
| GitLab access token | A field, for when GitLab refuses the session | Not shown: there is none |
| Data | "Forget everything in this browser", after a yes | "Forget everything in this VS Code" |

## 7. The pill on the MR page (X3)

On an MR's page in GitLab, at the bottom right, in its own shadow root, never over GitLab's controls.

| The MR | The pill says |
|---|---|
| Draft | "Draft · no clock" |
| Checks running | "Pipeline holds it" |
| Needs reviewer | "Nobody holds it · Set one" for the author; "Nobody holds it · Take it" for a Developer who can; otherwise "Nobody holds it · needs a reviewer" |
| Waiting for review | "Ana holds it · 4 h left", "You hold it · 1 h past target" (in the late colours), "Ana holds it · committed" |
| With the author | "You hold it · answer the review"; for others "Sam holds it · answering the review" |
| Ready to merge | "You hold it · ready to merge"; for others "Sam holds it · ready to merge" |
| Dismissed | "Dismissed · Ana holds it" |
| Not shown by Balto | No pill |

A click opens a card: "Restore" for a dismissed MR; otherwise the one action that changes GitLab ("Set Ben as reviewer in GitLab", "Reassign to Ben in GitLab", "Take it in GitLab"), a line of explanation, "Open in the side panel" and "Dismiss". After a change: "Done in GitLab. Reload the page…".

## 8. Notifications and the Inbox (X4)

The moments, their titles and their buttons are the table of [UC-09](use-cases.md#uc-09-remind-and-escalate). In Chrome:

- **They are the desktop's notifications.** Chrome hands each one to macOS, Windows or Linux, so it appears in the system's notification centre, also with no Chrome window open, as long as Chrome runs.
- **With the system's sound,** unless the member turns it off. "Keep on screen until I act" is off unless turned on. An urgent one has the higher priority.
- **Two buttons at most,** because Chrome shows no more.
- **A click on the body** opens the MR in GitLab and its row in the side panel. If Chrome refuses to open the side panel from a notification, the MR opens in GitLab and its row waits in the side panel.
- **Replaced, not stacked,** and withdrawn when the MR no longer waits.
- **If the system or Chrome blocks notifications,** Settings says so and how to allow them.
- **A comment on the member's MR is never a notification** (UC-09 A6): it is an entry under the Inbox's filter "Comments" only.

## 9. Balto in VS Code

The same Balto: Home, the Overview, the Inbox, Days and More, with the same rows, pills, sheets, keys and Undo. VS Code's own controls where VS Code has them, and VS Code's theme.

**V0, the status bar item.** At the left: the pull-request icon, "Balto", and the number of reviews waiting on the member. A warning sign instead of the number while Setup is not finished. Its background is VS Code's warning colour when a watched MR is due soon and its error colour when one is late; it does not pulse. A click opens the view.

**V1, the quick pick.** One line for each MR: "!131 Retry failed webhooks", whose move it is, the project and the ticket. The member's decisions come first, in the order of Home, then their own MRs. Typing filters. Enter shows the MR's row in the view. It has no menus and no actions.

**V2, the view.** VS Code's title bar shows "Balto" and three actions: Go to a merge request, Read GitLab now, Open the full view. Under `…`: My merge requests in GitLab, Show the merge request of my branch, Settings, Connect Chrome to Claude Code, Stop sharing Claude Code with Chrome. The view draws no bar of its own; its Settings starts with the same "Actions" as Chrome's side panel. Home, Overview, Inbox, Days and More are tabs at the top of the view. There is no Claude tab: Claude Code is beside Balto there.

**V3, my branch.** Beside V0: the merge icon and the words of the pill, "!131 Ana holds it · 4 h left". It is there only while a folder of the workspace has a branch checked out whose MR Balto shows. A click opens that MR's row. On Home the same MR is offered as "Your branch is !131 · Show it", and its row carries the flag "your branch".

**V4, notifications.** The words of UC-09 in one line, title then context, with the reminder's buttons and "Open". "Open" is what a click on the body is in Chrome. A button that needs a choice opens its sheet in the view and does not open the browser. An urgent reminder is a warning notification. They appear at the bottom right of the VS Code window and in the bell's list; they are not notifications of the operating system, they make no sound, and VS Code's Do Not Disturb hides them. A notification that was replaced or withdrawn cannot be taken off the screen in VS Code: a button on it then only opens the MR.

**V5, the full view.** An editor tab named "Balto", with the list of screens at its left. Opening it again brings the same tab forward.

**Setup, in the view.** Most members see one screen.

| State | What the view shows | Actions |
|---|---|---|
| The address is found and GitLab named the member | "Hello, Teo", "@teo on gitlab.company.com", then "Your team" | The choice, asked once |
| No address is found | "Where is your GitLab?" and where Balto looked; a field; "Balto reads your merge requests there: titles, people and states. Never code, diffs or comments." | "Use this GitLab" |
| The address does not answer as GitLab | "This address did not answer as GitLab." | Type another |
| The address cannot be reached | "GitLab cannot be reached at this address." | Type another |
| GitLab names no user (GitLab.com, or a GitLab that asks for a sign-in) | "GitLab did not say who you are."; that GitLab.com, and a GitLab that asks for a sign-in, need a personal access token with the scope api, typed in VS Code's own box, kept in its secret storage and sent only to this address | "Use an access token…", "Try again", "Use this address" |

**Words.** Where Chrome's screens name the browser, VS Code's name VS Code: "Kept in this VS Code", "you are @teo", "Your branch is !131", "Forget everything in this VS Code". No screen in VS Code says "Chrome", "browser", "popup" or "toolbar"; a test holds this for every screen.

**The look.** Colour comes from the theme, light, dark and high contrast: the side bar's background in the view and the editor's in the full view; the theme's button, field, list, badge and menu colours; the theme's red, amber and green for late, due soon and on time. Type is VS Code's font at 13 px. Corners of 4 and 6 px, hairlines, no shadow under cards. The wheel of a stage that holds an MR turns as in Chrome and stops with "reduce motion".

## 10. Words

| Word | Meaning | Never |
|---|---|---|
| **Team space** | The GitLab project that holds the team's Balto files | "repository", "config", "database" |
| **Saved for your team** | Written to the team space | "committed", "pushed", "synced" |
| **Kept in this browser**, **Kept in this VS Code** | Stays on this host | "local", "offline" |
| **Read from GitLab** | When this host last read the data | "synced", "last seen" |
| **Set … as reviewer in GitLab** | Changes GitLab's reviewer field | "assign" alone |
| **Only my merge requests** | Balto without a team | "solo mode" |
| **Your move**, **Your next decision** | The member holds the MR | "assigned to you" |
| **Dismiss**, **Dismissed**, **Restore** | Hidden from this member's lists here until restored or asked again | "archive", "delete", "ignore", "mute" |
| **Snoozed**, **Wake now** | Hidden until a moment; ends it now | "paused" |
| **Later** | To the end of the queue until the view is closed | "skip" |
| **Archived in GitLab** | The project is archived in GitLab; Balto does not read its MRs | "archived" alone |
| **Overview**, **Changes**, **Pipeline** | The parts of an MR in GitLab, in GitLab's own words | "diff" |
| **agent** | GitLab marks the account that opened the MR as a bot | "AI", "bot MR" |
| **Reader out of date** | GitLab's answer lacked what Balto needs; nothing is guessed | "error", "sync failed" |
| **Comments**, **unresolved**, **All resolved** | The Inbox's filter for open comments on the member's MRs; how many are not resolved now | "notes", "discussions", "threads", "mentions" |

The states are "Draft", "Checks running", "Needs reviewer", "Waiting for review", "With the author", "Ready to merge", "Merged", "Closed". The stages are "Draft", "Pipeline", "Review", "Author", "Ready". The levels are "On time under the working agreement", "Due soon: the response target is near", "Past the response target".

## 11. Accessibility

- Every surface is fully usable by keyboard. The popup's first focus is the first row.
- Every icon button has a name for screen readers and a tooltip, and is at least 28 px square. A drawn icon beside a label is hidden from screen readers.
- A level is said in words in the tooltip of every clock. A line of stages is said in words: "ATK-102: 1 in Pipeline, 2 in Review".
- The undo line and the prompts are announced (`role="status"`).
- A notification's title is a full sentence.
- The wheel and the icon's pulse stop for a member who asked their system for less motion.
- Chrome's shortcut page lists one command, "Open Balto".

## 12. Designed, and not built

Each line is in the earlier design and is not in the product. [Traceability, section 4](traceability.md#4-where-code-and-specification-disagree) says which of them a person has to decide.

| Designed | As built |
|---|---|
| A team switcher in the header of the popup and the side panel | The popup's header names the team as text; the side panel has no header; switching is "Switch team" in Settings |
| "Track this project in Balto" in the popup | In Projects only |
| "Away until…" a date | The availability control sets Away with no end |
| The MR card with a timeline bar | Details under the row; no timeline bar |
| "Hand back" | The details say to re-request the review in GitLab |
| Review plans, Insights, the team calendar grid | No screens |
| The whole row opens the details | Only the chevron does, and the arrow keys |
| Space opens the details | It presses the control in focus |
| Two fast actions on an Inbox entry and on the next decision | One next action; the rest is in the details and "More" |
| "Can't review" on the next decision's card | In its details and in "More" |
| The count on the "Team" scope is what the tab lists | The count adds the member's own lists, which the tab shows only when a stage is picked |
| "Dismissed" always ends Home | Shown when it holds something, or once opened |
| The icon is dimmed outside working hours | The mark without a number |
| The Inbox by ticket; one reminder for several MRs of a ticket; the line of stages in the pill | Not built |
| The pill stays closed while the side panel shows the same MR; "Someone else" and the plan on the pill's card | Not built |
| One name per sheet | "More" says "Choose the reviewer…" and "Reassign…"; the details say "Someone else" and "Choose who reviews" |
| Navigation in a narrow full view | At 720 px and below the sidebar is hidden and nothing replaces it |
| A review session with "2 of 5" and "Next" | A banner, 90 minutes, "End session" |
| Snooze and Dismiss for a ticket from the keyboard | Buttons on the ticket's line |
