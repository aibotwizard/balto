# Extension-next: UX specification

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in [`extension-next/`](../../extension-next/README.md), not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))
**Read with:** [specification](specification.md), [prototype](prototype/index.html), [UX foundations](../ux/foundations.md), [today's extension](../ux/extension.md)

Extension-next has no web address. Everything a member sees is a surface of the Chrome extension. This document says which surface does which job, how each is laid out, and what each says in every state. Colour, type, components and wording are the [foundations](../ux/foundations.md), unchanged: the extension loads the same tokens as today's app.

The [prototype](prototype/index.html) shows every surface of this document in one page, with the main actions working. Open the file in a browser.

## 1. Five surfaces, one job each

| | Surface | Clicks to reach | Its one job | Size |
|---|---|---|---|---|
| X0 | **Toolbar icon** with a number | 0 | "Is something waiting on me?" | 16 px mark, a number |
| X1 | **Popup** | 1 | "What is waiting, and how long?" A glance, then on to GitLab | 380 px wide, up to 560 px high |
| X2 | **Side panel** | 1 from the popup, or a keyboard shortcut | Work the queue beside GitLab: the card, the actions, the inbox | Chrome's side panel, from 320 px |
| X3 | **Panel on the MR page** | 0 on an MR page | "Whose move is it on this MR?" and the one next action | A pill; a 320 px card when opened |
| X4 | **Notification** | 0 | One person, one MR, at most two actions | Chrome's own |
| X5 | **Full view** | 1 from the popup or the side panel | What needs room and is done rarely: calendar, team, agreement, plans, insights, settings | A browser tab |

Rules for all of them:

- **Each surface leads to the next larger one, never sideways.** Icon, popup, side panel, full view. A member never has to guess where something is: if it does not fit, the surface says "Open in the side panel" or "Open the full view".
- **One screen set, two widths.** The side panel and the full view are the same screens: the side panel shows them in the app's Compact layout with a bottom bar, the full view in the Expanded layout with a sidebar. Nothing exists in one and not in the other, except the calendar grid and the charts, which the side panel shows as lists.
- **An action that changes GitLab says so on its button** and carries the GitLab mark: "Set Ben as reviewer in GitLab". An action that writes to the team space says "Saved for your team" afterwards. An action that stays in this browser says nothing.
- **Every list says where its data is from:** "Read from gitlab.company.com 2 min ago", with "Refresh". There is no "last seen by Sam's browser" any more: the member's own browser read it.
- **Quiet,** as today: no sound, no animation in a loop, nothing that covers GitLab's controls.
- **The system theme,** light and dark.

### Where today's screens go

| Today | In extension-next |
|---|---|
| A1 to A7: start, create a team, join, device link, connect the extension | **Gone.** Replaced by Setup (section 3) |
| R1 Waiting on me, R2 My MRs | Popup (the top rows), side panel and full view (all of it) |
| R3 MR card, R4 action sheets | Side panel and full view |
| R5 Review session | Side panel |
| R6 to R8 Review plans | Full view; side panel as a list. Choosing a plan for a ticket also stays in the panel on the MR page |
| N1 Action screen, N2 Inbox | Side panel: a notification opens the MR card with its actions; the inbox is a tab of the bottom bar |
| N3 Install and turn on push | **Gone.** Chrome's notifications need no installing; Settings has one switch |
| T1, T2 Calendar | Full view; side panel as a list of my days |
| T3, T4 Members | Full view, "Team", read from GitLab |
| T5, T6 Projects | Full view |
| T7 to T9 Insights | Full view |
| S1 Profile | Settings: only what GitLab does not hold (hours, partner, notifications). Name and picture come from GitLab |
| S3 API tokens | **Gone** |
| S5 Team setup, S6 Working agreement, S8 Attention | Full view, for admins |
| X1 Popup, X2 Address setup, X3 Panel | X1, Setup, X3 below |

## 2. X0 Toolbar icon

| State | The icon shows | Tooltip |
|---|---|---|
| Nothing waits on me | The Balto mark | "Balto: nothing is waiting on you" |
| MRs wait on me | A number on the primary colour | "Balto: 2 reviews are waiting on you" |
| One of them is due soon | The mark turns **red, glows and pulses**; the number on the warning colour | "Balto: 2 waiting, 1 due soon" |
| One of them is past its target | The red mark glows and pulses; the number on the late colour | "Balto: 2 waiting, 1 past its target" |
| One of my own MRs in review is due soon or past its target | The red mark glows and pulses, no number | "Balto: 1 of your MRs is past the target" |
| Not set up, or not signed in to GitLab | A small "!" on the neutral colour | "Balto: open to finish setting up" |
| Outside my working hours, or Away | The mark, dimmed, no number | "Balto: you are off until Mon 08:00" |

The number counts MRs where the member is the holder as reviewer. MRs the member holds as author are in the popup, not in the number: the number means "someone waits for me".

**Due soon** is the last quarter of the response target the working agreement sets for the MR's project, at most one hour and at least five minutes: a 4-hour target is due soon in its last hour. A reviewer's own commitment replaces the target for them. The same three levels colour every clock: green on time, amber due soon, red late, on the chip and on the left edge of the row, on the card and in the pill on the MR page; the words say it too, so colour is never the only signal. The icon pulses only within working hours; outside them it is calm. In the views the late chip glows too, except when the system asks for reduced motion.

## 3. Setup, the first run

**Where:** the popup, on the first click after installing · **Use cases:** UC-28, UC-29, UC-30 (proposed below) · **Phase:** E1, the team steps E4

Setup has no form to fill and nothing to paste. It is three questions with one button each.

```text
1 Allow                               2 You
┌────────────────────────────────────┐ ┌────────────────────────────────────┐
│ ◖ Balto                            │ │ ◖ Balto                 Step 2 of 3 │
├────────────────────────────────────┤ ├────────────────────────────────────┤
│ Use Balto on                       │ │ (T) Hello, Teo                     │
│ gitlab.company.com?                │ │     @teo on gitlab.company.com     │
│                                    │ │                                    │
│ Balto reads your merge requests    │ │ Balto uses your GitLab sign-in.    │
│ here: titles, people and states.   │ │ There is no account and no         │
│ Never code, diffs or comments.     │ │ password.                          │
│ ┌────────────────────────────────┐ │ │ ┌────────────────────────────────┐ │
│ │ Use this GitLab                │ │ │ │ Continue                       │ │
│ └────────────────────────────────┘ │ │ └────────────────────────────────┘ │
│ Chrome will ask you to confirm.    │ │ Not you? Sign in to GitLab as      │
│                                    │ │ someone else and reopen this.      │
└────────────────────────────────────┘ └────────────────────────────────────┘

3 Your team
┌────────────────────────────────────┐
│ ◖ Balto                 Step 3 of 3 │
├────────────────────────────────────┤
│ Your team                          │
│ ┌────────────────────────────────┐ │
│ │ Payments                     › │ │   a team space this member belongs to
│ │ 5 people · 2 projects          │ │
│ └────────────────────────────────┘ │
│ ┌────────────────────────────────┐ │
│ │ Only my merge requests       › │ │   UC-30: works at once, alone
│ │ No team. You can add one later.│ │
│ └────────────────────────────────┘ │
│ Set up a team space…               │   UC-29, opens the full view
└────────────────────────────────────┘
```

**Proposed use cases** (new text, for a person to accept):

> **UC-28 Set up Balto in this browser.** *Actor:* any developer. *Trigger:* the first click on the icon after installing.
> 1. On a GitLab page, the popup names the page's address and offers "Use this GitLab". On another page it says "Open your GitLab, then click the icon again."
> 2. Chrome asks to allow the extension on exactly that address. The member allows it.
> 3. The extension reads who is signed in and greets them by name.
> 4. The extension lists the team spaces the member belongs to. The member picks one, or "Only my merge requests".
> 5. The popup shows "Waiting on me". The member's working hours start as Monday to Friday, 08:00 to 17:00, and can be changed in Settings.
>
> *E1 Not signed in to GitLab:* "Sign in to GitLab, then reopen this." *E2 The member refuses Chrome's question:* nothing is read; "Balto is off for this address. Click Use this GitLab to be asked again." *E3 The page is not GitLab:* as step 1. *E4 The GitLab version is not supported:* "Balto cannot read GitLab 16.2 yet." Nothing is guessed.

> **UC-29 Create or find the team space.** *Actor:* a team admin. *Trigger:* "Set up a team space" in Setup or Settings.
> 1. The admin picks the GitLab group and types the team's name.
> 2. The extension creates the project `balto-team` there, with `team.json`, the branch `members` and the topic `balto-team`, and says what it created.
> 3. The admin ticks the group's projects the team tracks.
> 4. The extension shows what to tell the team: "Add your teammates to balto-team in GitLab. Their Balto finds it by itself."
>
> *A1 The space exists already:* the extension finds it by its topic and offers to open it. *E1 The admin may not create a project in that group:* the extension says which permission is missing and offers "Use an existing project". *E2 A member cannot push to the branch `members`:* their popup says "You can see Payments but cannot save your hours. Ask an admin for the Developer role in balto-team."

> **UC-30 Use Balto alone.** *Actor:* any developer. *Trigger:* "Only my merge requests" in Setup.
> 1. The extension shows the open MRs where the member is a reviewer or the author, in every project they can see.
> 2. It reminds the member by the default agreement: a response target of 4 working hours, at most 3 reminders a day, within their working hours.
> 3. Hours, time off and the reminder settings are kept in this browser.
>
> *A1 The member joins a team later:* their hours are offered for the member file; nothing is lost.

## 4. X1 Popup

**Where:** the toolbar icon, 380 px wide · **Use cases:** UC-06 steps 1 and 3, UC-08, UC-12 step 4, UC-21, UC-24 E1 and E2 · **Phase:** E1

**Purpose.** A glance. It answers "what is waiting on me, and how long?", and sends the member to GitLab or to the side panel. It holds no card and no sheet.

```text
┌──────────────────────────────────────┐
│ ◖ Balto · Payments ▾     ▣    ⤢      │  team switcher · side panel · full view
├──────────────────────────────────────┤
│ Waiting on me                     2  │
│ ┌──────────────────────────────────┐ │
│ │(S) !131 Retry failed webhooks    │ │
│ │    Sam · payments/api · 96 lines │ │
│ │    ● 1 h 15 min past target   ✓  │ │
│ ├──────────────────────────────────┤ │
│ │(B) !128 Add rate limit headers   │ │
│ │    Ben · payments/web · 40 lines │ │
│ │    ◔ 2 h 40 min left          ✓  │ │
│ └──────────────────────────────────┘ │
│ My MRs                            3  │
│ ┌──────────────────────────────────┐ │
│ │ !140 Idempotency keys            │ │
│ │ ▲ Nobody · needs a reviewer      │ │
│ │ [ Set Ben as reviewer ↗ ]        │ │
│ ├──────────────────────────────────┤ │
│ │ !137 Refund webhook · (A) Ana    │ │
│ │ ◔ 3 h 10 min left                │ │
│ └──────────────────────────────────┘ │
│ 1 more · Open in the side panel      │
├──────────────────────────────────────┤
│ (T) Available ▾        Read 2 min ago│
│                              Refresh │
└──────────────────────────────────────┘
```

**Content**

- **Header.** The Balto mark, the team's name as a switcher (shown only with more than one team space), a button that opens the side panel, a button that opens the full view.
- **Waiting on me.** MRs the member holds as a reviewer, least time left first, five rows at most. A row is the [MR row](../ux/foundations.md#72-mr-row) in its Compact form.
- **My MRs.** MRs the member wrote that need them or lack a reviewer, three rows at most. A row with "Nobody" always carries its action.
- **Footer.** The member's availability as a menu (Available, At capacity, Away until…), when GitLab was last read, and "Refresh".

**Actions**

| Action | Result | Flow |
|---|---|---|
| A row | Opens the MR in GitLab, in the current tab if it is that MR, else in a new one. The panel there shows the actions. | UC-06 step 3 |
| ▣ | Opens the side panel on Home and closes the popup | — |
| ⤢ | Opens the full view in a tab | — |
| Set Ben as reviewer ↗ | Sets the next developer as reviewer in GitLab. The row then shows "Ben · 4 h left". | UC-05, UC-25 |
| Availability | Writes it to the member file, or to this browser when alone | UC-12 step 4 |
| Refresh | Reads GitLab now | UC-24 A4 |
| Track this project in Balto | Shown to an admin on a project the team does not track | UC-21 step 1 |

**States**

| State | What the popup shows |
|---|---|
| First run | Setup, section 3 |
| Loading | Three skeleton rows; the footer says "Reading GitLab…" |
| Nothing waits | "Nothing is waiting on you." and, in a team, "2 MRs need a reviewer · Open" |
| Not signed in to GitLab | "You are not signed in to GitLab. Balto cannot read your MRs." with "Open GitLab" |
| GitLab cannot be reached | The last rows, dimmed, under "GitLab cannot be reached. Showing what was read 25 min ago." No reminder is sent meanwhile. |
| Reader out of date | "Balto cannot read GitLab 18.6 yet. Nothing is guessed." |
| Chrome no longer allows the address | "Allow Balto on gitlab.company.com?" with "Allow" |
| Outside working hours | The rows as usual, under a quiet line: "You are off until Mon 08:00. Clocks are paused." |
| The team space cannot be read | The member's own MRs, under "Payments cannot be read. Showing only your MRs." |

**Never:** a field to type in, a sheet, a chart, another person's numbers.

## 5. X2 Side panel

**Where:** Chrome's side panel, beside the page, kept open across tabs · **Use cases:** UC-06, UC-07, UC-08, UC-10, UC-22, the ladder · **Phase:** E3

**Purpose.** The place to work the queue. It stays open beside GitLab while the member reviews, and shows the card and the actions of the MR they are on.

```text
Home                                   MR card
┌────────────────────────────────────┐ ┌────────────────────────────────────┐
│ ◖ Payments ▾                    ⤢  │ │ ‹ Waiting on me                 ⤢  │
│ ┌──────────┬────────┬────────────┐ │ │ !131 Retry failed webhooks         │
│ │Waiting 2 │ Mine 3 │ Team 2     │ │ │ Sam · payments/api · PAY-123       │
│ └──────────┴────────┴────────────┘ │ │ 96 lines · ✓ pipeline · Round 1    │
│ ┌────────────────────────────────┐ │ │                                    │
│ │(S) !131 Retry failed webhooks  │ │ │ You hold it                        │
│ │    Sam · payments/api · 96 ln  │ │ │ ● 1 h 15 min past target           │
│ │    ● 1 h 15 min past target  ✓ │ │ │ You are Sam's sparring partner on  │
│ ├────────────────────────────────┤ │ │ PAY-123.                           │
│ │(B) !128 Add rate limit headers │ │ │ ┌────────────────────────────────┐ │
│ │    Ben · payments/web · 40 ln  │ │ │ │ Review in GitLab ↗             │ │
│ │    ◔ 2 h 40 min left         ✓ │ │ │ └────────────────────────────────┘ │
│ └────────────────────────────────┘ │ │ [ Commit to a time ] [Can't review]│
│                                    │ │                                    │
│ Start a review session             │ │ Timeline                           │
│                                    │ │ ▓▓▓▓░░░░░░▓▓▓▓▓▓▓▓▓               │
│                                    │ │ Sam 2 h · checks 20 min · you 5 h  │
│ Read from GitLab 2 min ago ·Refresh│ │ Read from GitLab just now          │
├────────┬─────────┬────────┬────────┤ ├────────┬─────────┬────────┬────────┤
│ ⌂ Home │ ✉ Inbox │ ▦ Days │ ⋯ More │ │ ⌂ Home │ ✉ Inbox │ ▦ Days │ ⋯ More │
└────────┴─────────┴────────┴────────┘ └────────┴─────────┴────────┴────────┘
```

**Content**

- **Header.** The team switcher and the button to the full view. On the card, a back button named after the list it came from.
- **Home** has three tabs. *Waiting on me:* MRs the member holds as reviewer. *Mine:* MRs the member wrote, each with its holder. *Team:* "Needs reviewer" with "Take it", then every open MR of the team's projects, grouped by holder.
- **MR card.** The [R3 card](../ux/screens-review.md) unchanged: reference, title, author, project, ticket, size, pipeline, flags; the holder and the clock; why the member was picked; the next action and the further ones; the timeline; when GitLab was read.
- **Bottom bar.** Home, Inbox (with a dot when something is unread), Days (my hours, time off and availability), More (Plans, Team, Projects, Insights, Agreement, Settings: each opens in the panel in Compact layout, and offers "Open the full view" where a grid or a chart is better).

**The panel follows the tab.** When the member opens an MR page in GitLab that Balto knows, the side panel offers one line at the top of Home: "You are on !131 · Open its card". It does not switch by itself, so a queue the member is reading does not jump.

**Actions on the card**

| Action | Result | Changes | Flow |
|---|---|---|---|
| Review in GitLab ↗ | Opens the MR in the tab beside the panel | Nothing | UC-06 step 3 |
| Commit to a time | A sheet: "Within 1 hour", "By end of day", "Tomorrow morning", each with its moment in Bern time. The clock chip becomes "You: by 15:00". | The member file | UC-07 A1 |
| Can't review | A sheet: an optional reason, the next developer with the reason for the pick ("Ben: 0 reviews today, 3 this week"), "Hand off to Ben". | GitLab's reviewer field; "wrong person" also the member file | UC-07 |
| Snooze to my next review window | The row is hidden until then | This browser | UC-07 A2 |
| Take it | The member becomes the reviewer | GitLab's reviewer field | UC-06 A4, A5 |
| Set Ben as reviewer ↗ (author) | The next developer becomes the reviewer | GitLab's reviewer field | UC-05, UC-25 |
| Reassign to Ben (author, after target plus buffer) | A sheet that says who is told: "Ana's Balto will show that Ben took over." | GitLab's reviewer field | UC-09 |
| Hand back (author) | Re-requests the review | GitLab | UC-10 |
| Choose who reviews PAY-123 (lead) | The plan sheet: Sparring, Pool, Anyone | The member file | UC-22 |

A sheet that changes GitLab names the change on its confirming button and never has "OK". While GitLab answers, the button shows progress; the card changes when GitLab has answered, not before.

**States**

| State | What the panel shows |
|---|---|
| A write is refused by GitLab | In the sheet: "GitLab did not accept this: you cannot change reviewers in payments/api." Nothing changed. |
| No GitLab tab is open for a write that needs one | "Open GitLab to do this" with the button; the action continues there (decision N2) |
| The MR changed while the card was open | A line on the card: "Updated in GitLab just now." The card shows the new state. |
| Empty "Waiting on me" | "Nothing is waiting on you." and the "Needs reviewer" list with "Take it" |
| Alone, no team | Home has two tabs; "Team" is replaced by a line in More: "Add a team space" |
| Review session | The card of the first item, "2 of 5", "Next" and "End session". Notifications are held. |

## 6. X3 Panel on the MR page

**Where:** GitLab's MR page, on the allowed address · **Use cases:** UC-25, UC-07, UC-10, UC-22 A3 · **Phase:** E3

The panel of [today's extension](../ux/extension.md#x3-balto-panel) is kept: a guest in a shadow root, docked at the bottom right, never over GitLab's controls. Three things change.

- **It starts as a pill.** With the side panel available, the page keeps its room. The pill says the one thing: `◖ Ana holds it · ◔ 4 h left`. A click opens the card.
- **The card has the same content as the side panel's card**, without the timeline, and ends with "Open in the side panel".
- **When the side panel is open on the same MR, the pill stays a pill**, so the actions are not shown twice.

```text
Pill                                Opened: the author, no reviewer yet
┌──────────────────────────────┐    ┌────────────────────────────────┐
│ ◖ Nobody holds it · Set one  │    │ ◖ Balto                 –   ▣  │
└──────────────────────────────┘    ├────────────────────────────────┤
                                    │ ▲ Nobody holds it              │
                                    │ Ready for 12 min, no reviewer. │
                                    │                                │
                                    │ (B) Ben is next                │
                                    │ 0 reviews today, 3 this week   │
                                    │ ┌────────────────────────────┐ │
                                    │ │ Set Ben as reviewer in     │ │
                                    │ │ GitLab ↗                   │ │
                                    │ └────────────────────────────┘ │
                                    │ Someone else ▾                 │
                                    │ Plan for PAY-123: Anyone Change│
                                    └────────────────────────────────┘
```

| State | The pill says |
|---|---|
| Draft | `◖ Draft · no clock` |
| Checks running | `◖ Pipeline holds it` |
| Waiting for review | `◖ Ana holds it · ◔ 4 h left` |
| Past target | `◖ Ana holds it · ● 1 h past target` in the late colour pair |
| With the author | `◖ You hold it · answer the review` |
| Ready to merge | `◖ You hold it · ready to merge` |
| Needs reviewer | `◖ Nobody holds it · Set one` |
| The project is not tracked, in a team | Nothing. The popup offers "Track this project" to an admin. |

## 7. X4 Notifications

**Where:** Chrome's notifications, shown by the operating system · **Use cases:** the ladder, UC-07, UC-09 · **Phase:** E2

```text
┌────────────────────────────────────────────┐
│ ◖ Balto                               now  │
│ Review waiting 4 h: Retry failed webhooks  │
│ !131 · Sam · payments/api · 96 lines       │
│ [ Review in GitLab ]  [ Commit to a time ] │
└────────────────────────────────────────────┘
```

- **One person, one MR.** The title says what happened and to which MR; the second line is the MR's meta line. No description, no comment text.
- **Two buttons at most,** because Chrome shows no more. The third answer, "Can't review", is on the card the notification opens.
- **A click on the body** opens the MR in GitLab and puts its card in the side panel. "Commit to a time" opens the card with that sheet open.
- **Replaced, not stacked.** A newer notification about the same MR replaces the older one. When the MR no longer waits on the member, its notification is withdrawn.
- **Held:** outside the member's working hours, on time off, during a review session, over the daily cap, and whenever the fresh read shows that the holder changed. Urgent MRs pass the cap and the session, never the working hours.

| Moment | Title | Buttons |
|---|---|---|
| Review requested | "Sam asks for your review: {title}" | Review in GitLab · Commit to a time |
| Due soon (proposed, asked for on 28 November 2026) | "Review due in 1 h: {title}" | Review in GitLab · Commit to a time |
| Target missed | "Review waiting 4 h: {title}" | Review in GitLab · Commit to a time |
| My commitment missed | "You said by 15:00: {title}" | Review in GitLab · Can't review |
| My MR needs a reviewer | "No reviewer yet: {title}. Ben is next." | Set Ben as reviewer · Choose |
| Target plus buffer, to the author | "Ana has not answered in 6 h: {title}" | Reassign to Ben · Wait |
| Changes requested, to the author | "Ana asked for changes: {title}" | Open in GitLab |
| Ready to merge, to the author | "Approved: {title}" | Open in GitLab |
| Daily digest | "3 reviews wait on you, the oldest for 5 h" | Open the queue |
| Before the weekend | "2 MRs would wait over the weekend" | Open the queue |

The **Inbox** in the side panel lists what was shown in the last 14 days, newest first, each with the MR's current state and its current actions. It is kept in this browser.

**Chrome's own switch decides.** If the operating system or Chrome blocks notifications, Settings says so and how to turn them on; the icon's number and the inbox keep working.

**They are the desktop's notifications, with the system's sound** unless the member turns the sound off. Settings says in one line whether reminders reach the desktop right now, and if not, why and until when ("Held until Mon 08:00: outside your working hours"), and shows the last notification Chrome refused, if any. A review asked for while Chrome was closed is told when Balto next reads GitLab; only what already waited when Balto began to watch is not told afterwards (UC-04 A4).

**Where they appear.** They are the desktop's notifications.** Chrome hands each one to macOS, Windows or Linux, so it appears in the system's notification centre, also with no Chrome window open, as long as Chrome runs. A kind the member turns off in Settings is not shown but still goes to the inbox and the icon's number.

## 8. X5 Full view

**Where:** a browser tab of the extension · **Use cases:** UC-03, UC-12, UC-13, UC-20, UC-21, UC-22, UC-29 · **Phase:** E4 and E5

The Expanded layout of today's app: a sidebar and one content column.

```text
┌──────────────┬──────────────────────────────────────────────────────────────┐
│ ◖ Balto      │ Calendar                                  [ Add time off ]   │
│ Payments ▾   │ ┌──────────────────────────────────────────────────────────┐ │
│              │ │ My working hours, Bern time                              │ │
│ ⌂ Home       │ │ Mon 08–17  Tue 08–17  Wed 08–17  Thu 08–17  Fri 08–16    │ │
│ ⚑ Plans      │ └──────────────────────────────────────────────────────────┘ │
│ ▦ Calendar   │ ┌──────────────────────────────────────────────────────────┐ │
│ ☺ Team       │ │ December        Mo Tu We Th Fr                           │ │
│ ▤ Projects   │ │ Teo             ·  ·  ·  ·  ·   22 Dec – 2 Jan off       │ │
│ ▥ Insights   │ │ Ana             ·  ·  ▒  ▒  ·                            │ │
│ ⚙ Agreement  │ │ Ben             ·  ·  ·  ·  ·                            │ │
│ ⚙ Settings   │ └──────────────────────────────────────────────────────────┘ │
│              │ Saved for your team in balto-team · 2 min ago                │
│ (T) Teo      │                                                              │
│ Available    │                                                              │
└──────────────┴──────────────────────────────────────────────────────────────┘
```

| Screen | What changes against today |
|---|---|
| **Home** | Two columns, "Waiting on me" and "My MRs", and the team's list below. Unchanged otherwise. |
| **Plans** | Unchanged. A plan is saved to the lead's member file. |
| **Calendar** | No reason field for time off. A line under the page says when it was saved for the team. |
| **Team** | The members come from GitLab, with their GitLab picture and role. Each shows availability, open reviews, and whether they use Balto: "Uses Balto" or "Not yet: gets no reminders". No "remove" button: "Manage people in GitLab ↗". |
| **Projects** | The team's tracked projects, with "Track a project" for admins: a list of the group's projects to tick. |
| **Insights** | Team numbers and "Mine". The first visit reads 90 days of history and shows its progress. |
| **Agreement** | As the app's S6: sections Response, Review plans, Load (with the optional limit per author, UC-03 A1), Times in Bern time, Per project (UC-03 A2), and the GitLab label for urgent MRs. Members read the values; admins edit a draft and see "Changes in this draft" beside it. "Publish version 4…" lists the changes and says what happens: "Saves team.json in balto-team. Everyone's Balto uses it within 5 minutes." Below it, the history, read from the commits: who published which version, when, and what it changed. No preview against the last 30 days until the history of finished reviews is read (E5). Without a team the same screen is **My way of working**, kept in this browser. |
| **Settings** | This browser: the GitLab address and "Allow", the team space, **Notifications on the desktop** (on or off; about reviews waiting on me, my own MRs, the daily digest, the list before the weekend; the system's sound; keep on screen until I act; a test button; how to allow Chrome in macOS and Windows), **Way of working** (links to Days and to the agreement), the theme, "Forget everything in this browser". With decision N2: "Use a GitLab access token". My general sparring partner comes with review plans (E5). |

## 9. Words

New fixed words, beside [foundations, section 8](../ux/foundations.md#8-wording):

| Word | Meaning | Never |
|---|---|---|
| **Team space** | The GitLab project that holds the team's Balto files | "repository", "config", "database" |
| **Saved for your team** | Written to the team space | "committed", "pushed", "synced" |
| **Read from GitLab** | When this browser last read the data | "synced", "last seen" |
| **Set … as reviewer in GitLab** | Changes GitLab's reviewer field | "assign" alone |
| **Only my merge requests** | Balto without a team | "solo mode", "offline" |

## 10. Accessibility

As [foundations, section 11](../ux/foundations.md#11-accessibility). In addition:

- The popup and the side panel are fully usable by keyboard; the popup's first focus is the first row, not the header.
- The icon's number is never the only signal: the tooltip says it in words, and the popup's heading repeats the count.
- A notification's title is a full sentence, so a screen reader that announces only the title says enough.
- Chrome's shortcut page lists two commands: "Open Balto" and "Open the side panel". Neither has a default key that GitLab uses.

## 11. Open points for the team

1. Should a click on the toolbar icon open the popup, or the side panel directly? This document says the popup, because it also works when the side panel is closed and costs nothing to dismiss.
2. Is the pill enough on the MR page, or should the card start open for the holder?
3. Marks on GitLab's own MR list (decision N8): wanted at all?
