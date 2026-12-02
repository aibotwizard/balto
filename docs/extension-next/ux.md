# Extension-next: UX specification

**Status:** proposal for a person to accept · 27 November 2026 · phases E1 to E4 built in [`extension-next/`](../../extension-next/README.md), not yet tried on a real GitLab ([plan, section 4](plan.md#4-status-of-the-build))
**Read with:** [specification](specification.md), [prototype](prototype/index.html), [UX foundations](../ux/foundations.md), [today's extension](../ux/extension.md)

Extension-next has no web address. Everything a member sees is a surface of the Chrome extension. This document says which surface does which job, how each is laid out, and what each says in every state. Colour, type, components and wording are the [foundations](../ux/foundations.md), unchanged: the extension loads the same tokens as today's app.

Since 1 December 2026 Balto also runs in VS Code, with the same screens: [section 14](#14-balto-in-vs-code) says where each surface is there.

The [prototype](prototype/index.html) shows every surface of this document in one page, with the main actions working. Open the file in a browser.

## 1. Five surfaces, one job each

| | Surface | Clicks to reach | Its one job | Size |
|---|---|---|---|---|
| X0 | **Toolbar icon** with a number | 0 | "Is something waiting on me?" | 16 px mark, a number |
| X1 | **Popup** | 1, during Setup and when chosen in Settings ([section 12.12](#1212-the-icon-opens-the-side-panel)) | "What is waiting, and how long?" A glance, then on to GitLab | 380 px wide, up to 560 px high |
| X2 | **Side panel** | 1: a click on the icon | Work the queue beside GitLab: the card, the actions, the inbox | Chrome's side panel, from 320 px |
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

1. ~~Should a click on the toolbar icon open the popup, or the side panel directly?~~ **Decided on 30 November 2026 by the person directing the work: the side panel, with the popup as a choice in Settings.** See [section 12.12](#1212-the-icon-opens-the-side-panel).
2. Is the pill enough on the MR page, or should the card start open for the holder?
3. Marks on GitLab's own MR list (decision N8): wanted at all?

## 12. Proposed: the queue, faster (phase E4b)

**Status:** asked for and built on 30 November 2026 ("implement the plan"). Tasks, acceptance criteria and what differs are in [plan, phase E4b](plan.md#e4b-the-queue-faster-shortcuts-to-gitlab-dismissed-archived-projects). **Where this section and sections 4 to 8 disagree, this section is what the extension does:** the side panel has no card screen, a row's title opens GitLab, and the icon opens the side panel. Folding this section into sections 4 to 8 is still to do.

### 12.1 What is wrong today

| # | Finding | Where | What the member meets |
|---|---|---|---|
| 1 | In the side panel and the full view a row opens Balto's card. GitLab is a second click away, and the card's title is not a link. In the popup the same row opens GitLab. | `ui/dom.ts` `mrRow`, `ui/app/screens.ts` `card` | The same row means two things. To reach GitLab the member must pass through Balto's card. |
| 2 | A row has no action of its own, except "Set as reviewer" in the popup. Commit to a time, Can't review and Snooze exist only on the card. | `screens.ts` `primaryButtons` | Every action costs a change of screen and a "Back". |
| 3 | A snoozed MR leaves "Waiting on me" and is listed nowhere. | `engine/evaluate.ts`, the `waiting` filter | A snooze cannot be undone unless a notification or the inbox still leads to the card. |
| 4 | Nothing can be removed from a list. MRs of projects archived in GitLab stay for ever: GitLab still calls them open, and nobody can merge or close them. | `gitlab/api.ts` `myMergeRequests` | Lists fill with MRs nobody can act on; their clocks run and they are counted. |
| 5 | Every read in the background redraws the whole view. | `ui/dom.ts` `mount`, `ui/app/app.ts` `load` | The list jumps to the top and the keyboard focus is lost, about every two minutes. |
| 6 | "Back" always leads to Home, also from a card opened from the Inbox. | `app.ts` `back` | The member loses their place. |
| 7 | Icons are text characters (⌂ ✉ ▦ ⋯ ⤢ ▣). | `screens.ts` `NAV` | Each system draws them differently; some are hard to tell apart at 16 px. |
| 8 | No row action has a key. | — | Principle P9 of the foundations is not met. |

### 12.2 Principles for this rework

1. **GitLab is one click from every MR, on every surface.** The title of an MR is a link to GitLab. Balto never stands between the member and the MR.
2. **Balto's own actions stay, and come to the row.** A row opens where it is; there is no separate card screen and no "Back".
3. **One next action on the row** (P2). Everything else is behind "More", in the same order everywhere.
4. **Hide at once, and offer Undo.** Dismiss and Snooze ask nothing. A line at the bottom offers "Undo".
5. **The view holds still.** A read in the background never moves the list, closes a menu or takes the focus.
6. **The same row behaves the same** in the popup, the side panel and the full view.

### 12.3 The MR row

```text
Compact: the side panel
┌──────────────────────────────────────────┐
│(S) !131 Retry failed webhooks            │  the title is a link: opens the MR in GitLab
│    Sam · payments/api · PAY-123          │
│    ● 1 h 15 min past target · ✕ pipeline │
│    [ Review ↗ ]             ⌄   ⋯   ⦸   │  next action · details · more · dismiss
└──────────────────────────────────────────┘

Details open, in place
┌──────────────────────────────────────────┐
│(S) !131 Retry failed webhooks            │
│    Sam · payments/api · PAY-123          │
│    ● 1 h 15 min past target · ✕ pipeline │
│    [ Review ↗ ]             ⌃   ⋯   ⦸   │
│  ──────────────────────────────────────  │
│  You hold it · Waiting for review        │
│  [ Commit to a time ]  [ Can't review ]  │
│  Snooze until Mon 08:40                  │
│  In GitLab ↗  Overview · Changes ·       │
│               Pipeline · PAY-123         │
│  Held for 1 h 30 min of working time ·   │
│  Round 1 · changed in GitLab 1 h ago     │
└──────────────────────────────────────────┘

Expanded: the full view
┌──────────────────────────────────────────────────────────────────────────┐
│(S) !131 Retry failed webhooks       ● 1 h 15 min past   [Review ↗] ⌄ ⋯ ⦸ │
│    Sam · payments/api · PAY-123 · ✕ pipeline                             │
└──────────────────────────────────────────────────────────────────────────┘
```

| Part | A click | Notes |
|---|---|---|
| **Title** | Opens the MR's overview in GitLab | A real link: Ctrl or Cmd with a click, the middle button and "Copy link address" work as in any page. |
| **Next action** | The one action the engine names for this member: "Review ↗" (opens the changes in GitLab), "Answer ↗", "Take it", "Set Ben as reviewer", "Reassign to Ben" | A row whose next action would only open the overview has no button: the title does that. A button that changes GitLab keeps the GitLab mark and its full words in the details ("Set Ben as reviewer in GitLab"). |
| **⌄ Details** | Opens the details under the row; a second click closes them | What the card showed: the holder and the state in words, why the member was picked, the further actions, the shortcuts, the facts. One row is open at a time. The rest of the row, outside its controls, does the same. |
| **⋯ More** | A menu | Section 12.4. Always shown. |
| **⦸ Dismiss** | Hides the MR in "Dismissed" | Section 12.5. Shown on the row with the pointer or the focus, and always in the details and in "More". Its tooltip and name: "Dismiss: hide from my lists". |

The marks ↗ ⌄ ⋯ ⦸ stand for drawn icons (an arrow out of a box, a chevron, three dots, an eye with a stroke). Every icon button has a name for screen readers and a tooltip, and is at least 28 px square.

The sheets stay as they are: "Commit to a time", "Can't review", "Reassign", "Someone else".

**A notification, the Inbox, the pill and "You are on !131"** no longer open a card. They show Home on the tab that holds the MR, open its details and scroll it into view. If the MR is dismissed, "Dismissed" opens instead.

### 12.4 Shortcuts to GitLab, and the "More" menu

```text
┌──────────────────────────────┐
│ In GitLab                    │
│   Overview                 ↗ │
│   Changes                  ↗ │
│   Pipeline                 ↗ │
│   PAY-123 in Jira          ↗ │
│   payments/api: all MRs    ↗ │
│ ──────────────────────────── │
│   Copy link                  │
│   Copy reference             │   payments/api!131
│ ──────────────────────────── │
│   Commit to a time…          │
│   Can't review…              │
│   Snooze until Mon 08:40     │
│   Dismiss                    │
└──────────────────────────────┘
```

| Shortcut | Opens | Shown |
|---|---|---|
| Overview | The MR | Always |
| Changes | The MR's changes, where a review is written | Always |
| Pipeline | The MR's pipelines | When the MR has a pipeline. A failed pipeline on the row is itself this link. |
| The ticket | The Jira issue | When the MR names one and the team set the Jira address |
| The project's MRs | The project's list of merge requests in GitLab | Always |
| My merge requests in GitLab | GitLab's own list for the signed-in member | Once, in the header of the popup, the side panel and the full view |

- **Balto only opens these pages.** It reads nothing from them: "never code, diffs or comments" is unchanged.
- **Every address is built from the MR's own link as GitLab gave it** and the address the member allowed, in `src/gitlab/`. No view holds a GitLab address (rule 21).
- **One tab per MR.** If a tab already shows the MR, that tab comes forward and moves to the part asked for. Otherwise a new tab opens beside the current one.
- **Copy** puts the link or the reference on the clipboard and says "Copied". Nothing else is copied, ever.
- The actions under the second line are the ones the engine allows for this member and this MR; a missing one is left out, not greyed.

### 12.5 Dismiss, and the sections "Snoozed" and "Dismissed"

```text
Home, at the end of the lists
│ ▸ Snoozed  1                             │   only when something is snoozed
│ ▾ Dismissed  3                           │   closed until the member opens it
│ ┌──────────────────────────────────────┐ │
│ │ !88 Upgrade the linter               │ │   dimmed, no colour of a level
│ │ You hold it · Waiting for review     │ │   the holder is still shown (P1)
│ │ Dismissed 3 days ago       [Restore] │ │
│ └──────────────────────────────────────┘ │

After "Dismiss"
│ ┌──────────────────────────────────────┐ │
│ │ !88 is dismissed            [ Undo ] │ │   stays until the next action or 8 seconds
│ └──────────────────────────────────────┘ │
```

- **Dismiss means: "do not show me this, and do not remind me about it".** The MR leaves "Waiting on me", "My MRs" and the team's lists, is not counted on the icon, is in no digest, and its notification on screen is withdrawn.
- **It is private and changes nothing else.** It is kept in this browser. GitLab is not changed, the team space is not changed, and the response clock keeps running, exactly as for Snooze (UC-07 A2). Teammates still see the member as the holder, and the author is still offered "Reassign" after the target plus the buffer.
- **Dismissing a review that waits on me says so:** "!88 is dismissed. You are still its reviewer in GitLab. · Hand off instead · Undo". "Hand off instead" opens "Can't review".
- **It comes back by itself when it becomes the member's move anew:** they are asked to review it after the dismissal, or a new round starts with them as the holder. The row then carries "Back: asked again". An MR on which nothing happens stays dismissed.
- **Restore** puts it back at once. A merged or closed MR leaves "Dismissed" by itself.
- **Snoozed** lists what is hidden until a time, each with "until Mon 08:40" and "Wake now". Today a snoozed MR cannot be found again.
- Both sections are closed when Balto opens, and say how many they hold. The counts on the tabs and in the headings leave both out.

### 12.6 Projects archived in GitLab

An archived project is read-only: its open MRs can be neither merged nor closed. Nobody has a move, so Balto does not show them.

| Where | What changes |
|---|---|
| "Waiting on me", "My MRs", the team's lists, the icon's number, reminders, the digest | An MR of an archived project is in none of them. It is not in "Dismissed" either: there is nothing to restore. |
| The pill on such an MR's page | Not shown |
| Projects, for a tracked project that is archived | "Archived in GitLab · not read", and for an admin "Stop tracking" |
| A project that is unarchived | Its MRs are back at the next read, with the clocks GitLab's times give |

### 12.7 Keys

Active only while a row has the focus, so they never fire while the member types.

| Key | Does |
|---|---|
| ↓ ↑, or J K | Next and previous row |
| Enter, or O | Open the MR in GitLab |
| C | Open its changes in GitLab |
| → or Space, ← or Esc | Open and close the details |
| M | The "More" menu |
| S | Snooze |
| X | Dismiss |
| Z | Undo the last Snooze or Dismiss |
| / | The filter |
| ? | This list |

### 12.8 What changes on each surface

| Surface | Changes |
|---|---|
| **X0 Toolbar icon** | A click opens the side panel, not the popup, once Setup is done (section 12.12). |
| **X1 Popup** | Shown for Setup, and afterwards only when the member chose it in Settings. The title is a link (a row already opens GitLab). "More" and "Dismiss" appear on the row with the pointer or the focus. The footer line becomes "1 more · 3 dismissed · Open in the side panel". Still no sheet and no field. |
| **X2 Side panel** | The row of 12.3. The card screen and "Back" are gone. "Snoozed" and "Dismissed" end Home. A screen reached from More starts with "‹ More". A filter field appears above a list of more than seven rows: it filters by reference, title, project, author and ticket, in this browser. The header gains "My merge requests in GitLab ↗". |
| **Inbox** | Rebuilt with small pills, icons and fast actions: section 12.13. |
| **X3 Panel on the MR page** | For a dismissed MR the pill reads `◖ Dismissed · Ana holds it`; opened, it offers "Restore". The opened card gains "Dismiss". No pill in an archived project. |
| **X4 Notifications** | Unchanged: two buttons at most. A click opens the MR in GitLab and its details in the side panel. None is shown for a dismissed MR. |
| **X5 Full view** | The row of 12.3 in Expanded. Details open under the row. "Snoozed" and "Dismissed" end Home. The filter is always shown. |
| **All views** | Drawn icons replace the text characters. A redraw keeps the scroll position, the focus, the open details and an open menu; a snapshot that changed nothing redraws nothing. |

### 12.9 Proposed use cases

New text, for a person to accept.

> **UC-31 Dismiss an MR from my lists.** *Actor:* any member. *Trigger:* "Dismiss" on an MR's row, in its details, in "More" or on the panel of its page.
> 1. The MR leaves the member's lists and is listed under "Dismissed". Balto offers "Undo".
> 2. Balto does not count it on the icon and sends the member no reminder about it.
> 3. Nothing else changes: not GitLab, not the team space, not the response clock, and not what anyone else sees.
>
> *A1 Restore:* the member chooses "Restore" under "Dismissed"; the MR is back in its list. *A2 It becomes the member's move anew:* they are asked to review it after the dismissal, or a new round starts with them as the holder; the MR returns by itself, marked "Back: asked again". *A3 The MR is merged or closed:* it leaves "Dismissed". *E1 The MR waits on the member as reviewer:* Balto says "You are still its reviewer in GitLab" and offers "Hand off instead" (UC-07).

> **UC-06 A6 Open a part of the MR directly.** From a row, its details or "More", the member opens the MR's overview, its changes, its pipeline, its ticket or the project's list of MRs in GitLab, or copies the MR's link or reference. Balto opens the page and reads nothing from it.

> **UC-30 E1, and UC-21 A2 in extension-next: the project is archived in GitLab.** Balto does not show, count or remind about its MRs. A tracked project that is archived is shown as "Archived in GitLab · not read". If GitLab's answer does not say whether a project is archived, Balto reports "reader out of date" and guesses nothing.

> **UC-07 A2, added:** a snoozed MR is listed under "Snoozed" with the moment it returns and "Wake now".

### 12.10 Words

| Word | Meaning | Never |
|---|---|---|
| **Dismiss**, **Dismissed** | Hidden from this member's lists in this browser until restored or asked again | "archive", "delete", "ignore", "mute", "close" |
| **Restore** | Puts a dismissed MR back | "undismiss" |
| **Snoozed**, **Wake now** | Hidden until a moment; ends it now | "paused" |
| **Archived in GitLab** | The project is archived in GitLab; Balto does not read its MRs | "archived" alone, which would read as something Balto did |
| **Overview**, **Changes**, **Pipeline** | The parts of an MR in GitLab, in GitLab's own words | "diff" |

"Dismiss" is already used in [use-cases.md](../use-cases.md) for an AI finding the author dismisses in GitLab. The two never meet on one screen; if a person prefers another word here, "Hide" and "Hidden" are the alternative.

### 12.11 Decisions taken by recommendation

Each can be overruled before the phase starts.

| # | Decision | Taken | The alternative |
|---|---|---|---|
| Q1 | An MR of an archived project | Not shown at all | Shown in "Dismissed" by itself. Rejected: nothing can be restored or done. |
| Q2 | What the title of a row does | Opens GitLab, on every surface. The details open from the chevron and the rest of the row | Keep "the whole row opens the card" of [foundations 7.2](../ux/foundations.md#72-mr-row). Rejected for the extension: it is the cause of finding 1. The web app's row is unchanged. |
| Q3 | Card screen or details in place | Details in place, one row open at a time | A list beside a card in the full view. More code for the same content; reconsider when the timeline bar is built. |
| Q4 | "Review ↗" opens | The changes | The overview. The title already opens the overview. |
| Q5 | Does a dismissed MR come back by itself | Yes, when it becomes the member's move anew | Never. Rejected: a member who dismissed a teammate's MR and is later asked to review it would not be told, against "every MR has one named person whose move it is". |
| Q6 | Does Dismiss stop reminders about a review I still hold | Yes, with the line "You are still its reviewer in GitLab" and "Hand off instead" | Hide only and keep reminding. Rejected: a reminder about a row the member cannot see is noise. |
| Q7 | Where "Dismissed" is kept | This browser, like snoozes | The member file. Rejected: the team would see what a member hides, and it is no use to anyone else. |
| Q8 | One "Dismissed" section, or one in each tab | One, at the end of Home | One per tab. More places to look. |
| Q9 | The views stay plain TypeScript | Yes, with a redraw that keeps scroll, focus and menus | Port to React now. That stays with decision N1. |
| Q10 | What a click on the icon opens | The side panel, for everyone, also for members already set up. Settings offers the popup. Decided by the person directing the work | The popup, as built. |
| Q11 | Where Setup happens | In the popup, as today, whatever the setting | In the side panel. Rejected for now: Setup reads the address of the page under the icon and asks Chrome for access to it, which is tried and works from the popup. |
| Q12 | What an inbox entry offers | The actions the MR allows **now**, from the engine, not the buttons of the old notification | The notification's own buttons. Rejected: "Review" on an MR that was merged since would lead nowhere. |
| Q13 | Several entries about one MR | One entry per MR, the newest, with "2 earlier" to open the others | One row per reminder, as built. Rejected: three rows that say the same MR waits. |
| Q14 | Can an entry be removed | No. It dims when nothing is left to do and leaves after 14 days | "Remove" on each entry. Not needed once settled entries dim and group. |
| Q15 | Where the state pill appears | Wherever a list mixes states: the Inbox, "My MRs", the team's lists, "Dismissed", and the details of a row. Not in "Waiting on me", where every row has the same state | Only in the Inbox. Rejected: the same MR would look different in two lists. |

### 12.12 The icon opens the side panel

**Decided on 30 November 2026.** The side panel is the place to work, so the icon leads there. The popup stays as a choice.

| The member | A click on the icon |
|---|---|
| Has not finished Setup, or is not signed in to GitLab | The popup, with Setup (section 3) |
| Is set up, and chose nothing | **The side panel**, on Home. A second click closes it. |
| Chose "The popup" in Settings | The popup, as today, with ▣ to open the side panel |

```text
Settings, "This browser"
┌──────────────────────────────────────────────┐
│ The Balto icon opens                         │
│ (•) The side panel      ( ) The popup        │
│ Chrome shows its side panel on the right.    │
│ To move it: Chrome's settings, Appearance,   │
│ Side panel position.                         │
└──────────────────────────────────────────────┘
```

- **The default is the side panel,** for new members and for members already set up.
- **Which side is Chrome's choice, not Balto's.** Chrome shows every extension's side panel on the same side: the right, unless the member moved it in Chrome's own settings. An extension cannot set it, so Balto has no switch for it and says where Chrome's is.
- **The last step of Setup says it:** "Balto is ready. From now on the icon opens the side panel." with the button "Open the side panel".
- **The keyboard command "Open Balto" does what the icon does.**
- **The number on the icon and its tooltip are unchanged.**
- The rule "each surface leads to the next larger one" becomes: icon, side panel, full view. With the popup chosen: icon, popup, side panel, full view.

> **UC-28 step 5, changed:** Balto says it is ready and that the icon now opens the side panel. The side panel shows "Waiting on me". **A1 The member prefers the popup:** they choose "The popup" under "The Balto icon opens" in Settings; the choice is kept in this browser.

### 12.13 The Inbox: pills, icons and fast actions

**Asked for on 30 November 2026.** Today an entry is one long bold sentence and one grey line that runs everything together: "Sam · payments/api · PAY-123 · 2 h ago · now: Waiting for review". It is hard to read, says nothing at a glance, and offers no action: a click only opens the card.

```text
Inbox                         [ Only what needs me ]
┌──────────────────────────────────────────────┐
│ ⟲  Sam asks for your review        2 h ago • │  icon of the moment · what happened · unread
│    !131 Retry failed webhooks                │  the title is a link to GitLab
│    (◉ Waiting for review) (Your move)        │  state now · whose move
│    (● 1 h late) (✕ Pipeline)                 │  clock · pipeline, only when failed
│    [ Review ↗ ]  [ Commit to a time ]   ⋯    │  fast actions
│    2 earlier ⌄                               │
├──────────────────────────────────────────────┤
│ ✓  Approved                       yesterday  │
│    !128 Add rate limit headers               │
│    (⑂ Ready to merge) (Your move)            │
│    [ Open in GitLab ↗ ]                 ⋯    │
├──────────────────────────────────────────────┤
│ ✎  Ana asked for changes             Mon     │  dimmed: nothing is left to do
│    !120 Refund webhook                       │
│    (⑂ Merged)                                │
└──────────────────────────────────────────────┘
```

**An entry has four small parts, each on its own line.**

1. **What happened**, with the icon of the moment, when, and a dot while unread. The MR's title is no longer part of this sentence.
2. **The MR:** its reference and title, a link to GitLab as on every row.
3. **Pills for how it stands now**, read from GitLab at the last read, not from the day of the reminder.
4. **Fast actions**, and "More".

**The pills.** Small: 20 px high, 11 px text, an icon of 12 px. An entry shows four at most, in this order. Every pill has an icon and words; colour is never the only signal.

| Pill | Words | Icon | Colour |
|---|---|---|---|
| **State now** | "Waiting for review" | An eye | The primary colour, soft |
| | "Ready to merge" | A merge mark | Green, the "on time" pair |
| | "Needs reviewer" | A person with a question mark | Amber, the warning pair |
| | "With the author" | A pencil | Neutral |
| | "Checks running" | A circle in two halves | Neutral |
| | "Draft" | A dashed outline | Neutral |
| | "Merged", "Closed" | The merge mark, a stroke | Neutral, and the entry is dimmed |
| **Whose move** | "Your move" when the member holds it; otherwise the holder's first name with their small avatar, or "Nobody" | — | "Your move" filled in the primary colour; the others neutral |
| **Clock** | The clock chip of every row, in its short form: "2 h left", "1 h late", "by 15:00" | The clock mark it has today | On time, due soon, late |
| **Pipeline** | "Pipeline", only when it failed | A cross | The late pair; it is the link to the pipeline |

The words of the states are the fixed ones (`STATE_WORDS`); none is new. Ticket, project and author move into the details and "More": the entry stays small.

**The icon of the moment** says what kind of entry it is without reading the sentence.

| Moment | Icon | Sentence |
|---|---|---|
| Review requested, urgent | An arrow into a tray; with a flag when urgent | "Sam asks for your review" |
| Due soon | A clock | "Review due in 1 h" |
| Target missed | A clock with a mark | "Review waiting 4 h" |
| My commitment missed | A flag | "You said by 15:00" |
| No reviewer yet | A person with a question mark | "No reviewer yet. Ben is next." |
| No answer, offered to reassign | Two arrows | "Ana has not answered in 6 h" |
| Changes requested | A pencil | "Ana asked for changes" |
| Approved | A check | "Approved" |
| Daily digest, before the weekend | A list, a calendar | "3 reviews wait on you", with "Open the queue" |

**Fast actions.** An entry offers what the MR allows the member **now**: the same next action, the same second action and the same "More" menu as its row on Home (sections 12.3 and 12.4), so nothing is learnt twice.

| The MR now | Fast actions |
|---|---|
| Waits on me as reviewer | Review ↗ · Commit to a time · More (Can't review, Snooze, Dismiss, the shortcuts) |
| Ready to merge, mine | Open in GitLab ↗ · More. Balto never offers "Merge" (rule 1). |
| With the author, mine | Answer ↗ · More |
| Needs reviewer, mine | Set Ben as reviewer · Someone else · More |
| Offered to reassign | Reassign to Ben · More |
| Needs reviewer, in my team | Take it · More |
| Waits on someone else | Open in GitLab ↗ · More |
| Merged, closed, in an archived project, or no longer shown to me | None. The title stays a link. |

- **One entry per MR.** The newest moment is shown; "2 earlier" opens the others, each with its sentence and time only.
- **An entry with nothing left to do is dimmed** and has no actions: the MR is merged or closed, or it is no longer the member's move. It leaves after 14 days, as today.
- **"Only what needs me"** above the list keeps the entries with "Your move". It is off when the Inbox opens.
- **Unread:** an entry is unread until the Inbox has shown it. The dot replaces the word "new".
- **A dismissed MR** keeps its entries, dimmed, with "Restore" as their one action.
- The sheets ("Commit to a time", "Can't review", "Reassign", "Someone else") open over the Inbox, and the member stays in the Inbox afterwards.
- The keys of section 12.7 work on an entry as on a row.

> **UX section 7, "The Inbox", changed:** The Inbox lists what was shown in the last 14 days, one entry for each MR, newest first. Each entry shows what happened, the MR, how it stands now as small pills with icons (its state, whose move it is, its clock), and the actions the MR allows the member now. An entry with nothing left to do is dimmed.

### 12.14 When the time has passed: the people to reassign to

**Asked for on 30 November 2026.** When a review is past its target plus the buffer, or a commitment was missed, the author is not only offered the next developer. They are shown the people who can take it.

```text
Notification                               The sheet, from "Reassign…" or "Choose someone"
┌──────────────────────────────────────┐   ┌────────────────────────────────────────┐
│ ◖ Balto                         now  │   │ Reassign !140                          │
│ Sam has not answered in 6 h:         │   │ Sam has not answered. Choose who       │
│ Idempotency keys                     │   │ reviews it; Sam's Balto will show that │
│ [ Reassign to Ben ] [Choose someone] │   │ they took over.                        │
└──────────────────────────────────────┘   │ ┌────────────────────────────────────┐ │
                                           │ │ Ben Weber                          │ │
                                           │ │ 1 open · Available · next: 0 today │ │
                                           │ ├────────────────────────────────────┤ │
                                           │ │ Lea Meier      2 open · Available  │ │
                                           │ ├────────────────────────────────────┤ │
                                           │ │ Ana Rossi      0 open · Off today  │ │  cannot be chosen
                                           │ └────────────────────────────────────┘ │
                                           │ A choice sets the reviewer in GitLab ↗ │
                                           └────────────────────────────────────────┘
```

- **Who is listed:** the developers of the team, never the author, never whoever holds the review now. The next developer comes first, with the reason for the pick; then the others, those with fewer open reviews first.
- **What each line says:** the name, how many reviews they hold open, and their availability. A count, never a speed (rule 3).
- **Someone who is off cannot be chosen** and the line says "Off today", "Away" or "Away until 2 Dec", never why (rule 17). The engine refuses it too: "Ana Rossi is off. Balto does not assign a review to someone who is off."
- **The notification's second button is "Choose someone"** instead of "Wait": it opens the side panel on that MR with the list. To wait, the member closes the notification.
- **The reviewer gets the same list in "Can't review"**: hand off to anyone who can take it, or "Remove me as reviewer in GitLab".
- **The views follow the time.** The side panel and the full view read the board again every half minute, so a clock that turns amber or red, and an action that becomes allowed, appear without a click.

> **UC-09 step 3, added:** the author may reassign to the next developer or choose another developer of the team from a list. **UC-07 step 3, added:** the reviewer may hand off to any developer who can take it. *E: the person chosen is off:* Balto refuses and says so; nothing changes in GitLab.

### 12.15 The Overview: MRs as a tree under their Jira ticket

**Asked for on 30 November 2026.** A new screen, "Overview", in the bottom bar of the side panel and in the sidebar of the full view.

```text
Overview
[ Filter: ticket, !131, title, branch, project, author ]

ATK-102 ↗                                             3 MRs      the ticket opens in Jira
┌──────────────────────────────────────────────────────┐
│ !1 Retry                                              │
│ ⑂ feat/ATK-102-retry → main · payments/api            │
│ (◉ Waiting for review) (Ana) (◷ for 2 h) (◔ 2 h left) │
└──────────────────────────────────────────────────────┘
   │ ┌──────────────────────────────────────────────────┐
   └─│ !2 Retry, the tests                               │  its branch follows !1's branch
     │ ⑂ feat/ATK-102-tests → feat/ATK-102-retry         │
     │ (Draft)                                           │
     └──────────────────────────────────────────────────┘
┌──────────────────────────────────────────────────────┐
│ !3 Typo                                               │  another branch of the same ticket
│ ⑂ fix/ATK-102-typo → main · payments/api              │
│ (▲ Needs reviewer) (Nobody) (◷ for 40 min)            │
└──────────────────────────────────────────────────────┘

No ticket                                              1 MR
```

- **A branch that follows another branch hangs under it.** An MR whose target branch is the source branch of another open MR of the same project is drawn under that MR, at any depth.
- **Each MR says what state it is in and for how long:** the state pill, whose move it is, "for 2 h" (working time in this state with this holder), and the clock against the target when one runs. The title opens GitLab; "Actions" shows the MR on Home with its details open.
- **Branches of one ticket are bound together.** The ticket is the Jira key the branch is named after, as in `feat/ATK-102-retry` and `fix/ATK-102-typo`; without one in the branch name, the first key the MR's title or description names. A key is upper case, as GitLab's own Jira integration reads it. Tickets are listed in the order of their keys; MRs that name none are under "No ticket", last.
- **A click on the ticket opens it in Jira,** at the address set in Settings, "Jira": `{address}/browse/ATK-102`. The member sets the address in this browser; without it, a team's own address from `team.json` is used. With no address, a ticket is plain text and the screen says where to set one (rule 21: never a guessed address). Balto opens the page and reads nothing from Jira.
- **What is listed: the member's own open MRs, and no others** (changed on 30 November 2026). An MR someone else wrote is on Home, as a decision or as a number. An MR of the member's whose branch follows a colleague's branch is drawn as a root. Not the dismissed ones and not those of archived projects.
- **A card is three short lines:** the title on one line with "Actions" beside it, the branches on one line, the pills. A long title or branch is cut with an ellipsis and is whole in the tooltip.
- The filter narrows by ticket, reference, title, branch, project and author, in this browser.
- **The lifecycle, as a line of stages (asked for on 30 November 2026).** Under each ticket: `Draft — Pipeline — Review — Author — Ready`. A stage that holds an MR of the ticket shows a turning wheel with how many are there; the stages behind every MR of the ticket show a tick; the stages ahead an empty ring. The wheel takes the colour of the most pressing clock in its stage. The state pill of an MR is a button: it opens the same line for that one MR, under its card, with the wheel in the stage it is in. One MR is open at a time. "Review" holds an MR that needs a reviewer and one that waits for its review; "Author" one that went back to its author. The line says where an MR stands now, not what it went through. The wheel does not turn for a member who asked their system for less motion; a screen reader hears "ATK-102: 1 in Pipeline, 2 in Review" and "!1: stage 2 of 5, Pipeline".

```text
ATK-102 ↗                                   3 MRs
 (✓)──────(◌1)──────(◌2)──────( )──────( )
 Draft   Pipeline   Review   Author   Ready
```

> **UC-32 See my merge requests as a tree (proposed).** *Actor:* any member. *Trigger:* "Overview". 1. Balto lists the member's own open MRs under their Jira ticket. 2. An MR whose branch follows another of their MRs' branches is drawn under it. 3. Each MR shows its state, whose move it is, and how long it has been so, in working time. 4. A click on a ticket opens it in Jira at the address the member or the team set. *E1 No Jira address is set:* tickets are not links, and the screen says where to set one. *A1 The lifecycle:* each ticket shows the five stages with how many of its MRs are in each; the state of an MR opens the same line for that MR.

## 13. The human in the loop (phase E4c)

**Asked for and accepted on 30 November 2026. Built, except what section 13.7 lists.** Where this section and sections 4 to 8 or 12 disagree about Home, this section wins.

> "This tool is to make agentic code review in an agentic SDLC lifecycle easier for developers, human in the loop. Restructure everything around it to make it easier to deal with cognitive load and a mass amount of MRs."

### 13.1 What changes when agents write the MRs

- **There are many more MRs than people.** A list of rows, one per MR, does not scale: thirty rows are not read, they are scrolled.
- **Most of them do not need a person now.** They are in the pipeline, with an agent that answers a review, or with someone else. Showing them costs attention and gives nothing to do.
- **One piece of work is several MRs.** An agent splits a ticket into a stack of branches. The person thinks in tickets.
- **The person is the gate.** What Balto must make cheap is the moment a person has to decide: review this, answer that, set a reviewer, merge in GitLab.

### 13.2 Principles

- **L1 A decision is a row; everything else is a number.** Only what is the member's move is listed. The rest is counted by stage, and opens on a click.
- **L2 The lifecycle is the map.** The five stages of section 12.15 are on every surface, in the same order, with the same words.
- **L3 The ticket is the unit.** MRs of one ticket are one group with one line of stages; a ticket with nothing for the member is one collapsed line.
- **L4 One at a time.** The member can work the queue without choosing: Balto offers the next decision, in the engine's order.
- **L5 Few at once.** A list shows seven decisions; more are behind "Show 12 more". The count is always said, never hidden.
- **L6 Nothing new is decided by Balto.** The order is the engine's, as today: past the target, due soon, urgent, then the longest held. No model ranks, no recommender (rules 10, 12, 18). Balto still cannot approve or merge (rule 1).

### 13.3 Home, restructured

```text
Payments                                         ↻  ⤢
 (◌3)──────(◌12)──────(◌9)──────(◌4)──────(◌2)       all 30 open MRs, by stage: a click lists a stage
 Draft    Pipeline    Review    Author    Ready
[ Needs me 5 ]  [ Mine 8 ]  [ Team 30 ]              whose MRs the line counts and the list shows

Your next decision                                   L4
┌────────────────────────────────────────────────┐
│ !131 Retry failed webhooks        ATK-102 · agent│
│ (◉ Waiting for review) (◔ 30 min left)          │
│ [ Review ↗ ]  [ Later ]  [ Can't review ]        │
└────────────────────────────────────────────────┘
Then                                          4 more
 ATK-102  Retry          2 MRs  (◔ 2 h left)      ⌄   a ticket: opens to its MRs
 ATK-88   Rate limits    1 MR   (⚑ by 15:00)      ⌄
 No ticket               1 MR                     ⌄

Not your move                                        L1: numbers, not rows
 Pipeline holds 12 · With others 9 · With authors 4
```

- **The line of stages replaces the three tabs' counts.** "Needs me", "Mine" and "Team" stay as the scope; a click on a stage lists the MRs of that stage in that scope, grouped by ticket.
- **"Your next decision"** is the first MR of "Needs me", drawn large, with its one main action. After the member acts on it, or presses "Later" (it goes to the end for this sitting, nothing is stored), the next one takes its place. Key: `N`.
- **"Then"** lists the other decisions by ticket, most pressing ticket first. A ticket opens to its MRs as rows of section 12.3, with every action they have today.
- **"Not your move"** is one line of counts. A click opens the Overview filtered to that stage.
- **A whole ticket can be snoozed or dismissed** from its line ("Snooze ATK-102", "Dismiss ATK-102"): the same as doing it for each of its MRs, with one Undo.
- **An MR made by an agent says so:** a small "agent" tag beside the author, when GitLab marks the author as a bot or a service account. It is a label, never a rule: an agent's MR gets the same review as any other (rule 12).

### 13.4 The other surfaces

- **Popup:** the line of stages, "Your next decision", and the count of the rest.
- **Inbox:** grouped by ticket, then by MR.
- **Notifications:** unchanged in number and in rule (the dispatcher's cap). Several reminders of one ticket due at the same moment become one: "ATK-102: 3 reviews wait for you".
- **Overview:** unchanged; it is the map that "Not your move" opens.
- **The pill on the MR page:** gains the line of stages for the MR's ticket when the pill is opened.

### 13.5 Proposed use cases

> **UC-33 Work my decisions one at a time.** *Actor:* any member. *Trigger:* Home. 1. Balto shows the most pressing MR that is the member's move, with its main action. 2. The member acts on it, or says "Later". 3. Balto shows the next. *A1 Nothing is the member's move:* Balto says so, and shows the counts by stage. *A2 Later:* the MR goes to the end of the queue until the view is closed; nothing is stored and no clock changes.

> **UC-34 See every open MR by stage.** *Actor:* any member. 1. Home shows the five stages with how many MRs of the chosen scope are in each. 2. A click on a stage lists its MRs by ticket. 3. MRs that are not the member's move are shown as counts until asked for.

> **UC-31 A3 Dismiss or snooze a ticket.** The member dismisses or snoozes every MR of one ticket that Balto shows them, in one step, with one Undo. An MR of the ticket that appears later is not covered.

> **UC-35 Tell an agent's MR from a person's.** An MR whose author GitLab marks as a bot or a service account carries the tag "agent". The tag changes no rule, no clock and no order.

### 13.6 Open decisions, with a recommendation

1. **Do the three tabs go?** Recommended: they stay as the scope ("Needs me", "Mine", "Team"), and the line of stages filters within it.
2. **How is an agent recognised?** Recommended: GitLab's own mark on the author (`bot`, or a service account), read with the MR. A label chosen in the working agreement is the fallback if the team's agents use people's accounts. To check on the team's GitLab with E0.
3. **How many decisions at once?** Recommended: seven, not a setting.
4. **Reminders by ticket?** Recommended: yes, only when several are due at the same moment; the cap counts the one notification.
5. **Counts of AI findings beside an MR** (rule 11: counts for reviewers, findings for the author only) need a source that extension-next does not have. Not in this phase.

### 13.7 As built, and what is not

- **What a decision is.** A review that waits on the member; their own MR that came back, is ready to merge, or has no reviewer. Not a draft (its author is still writing it), not a snoozed or dismissed MR. The order is: past the target, due soon, urgent, the least time left, the longest held, then the reference.
- **"Later" and tickets.** "Later" moves the MR to the end of the order, so the next decision is another one. In "Then" it is still drawn with the other MRs of its ticket.
- **An item is an MR, or a ticket with several.** A ticket with one MR in a list is drawn as that MR's row. A closed ticket names its MRs in one line; it opens by itself when an MR in it is shown from a notification or the Inbox. A list shows seven items; while the member filters, it shows all.
- **"Not your move"** lists a stage on Home itself (scope "Team", or "Mine" when the member works alone), not in the Overview: the same rows and actions as everywhere.
- **A review that waits on the member keeps its clock chip** ("You: by 15:00"). Rows of lists that mix states show the state and whose move it is as pills.
- **The full view** shows the same Home as the side panel, in one column; the two columns of section 8 are gone.
- **The agent tag** reads GitLab's own `bot` mark of the account that opened the MR, which the reader already asks for. The accountable person stays the first assignee who is a person, as before. No label is read as a fallback: none was needed.
- **The popup** shows the line of stages above its two lists. It keeps "Waiting on me" and "My MRs" as they were: it is where Setup happens and holds no sheets.

Not built:

1. **The Inbox by ticket** (13.4). It stays one group for each MR.
2. **One reminder for several of a ticket** (13.4, decision 4). It changes the dispatcher's cap and freshness rules and needs its own tests against the ladder.
3. **The line of stages in the pill on the MR page** (13.4).
4. **Snooze and Dismiss for a ticket from the keyboard.** They are buttons on the ticket's line.


## 14. Balto in VS Code

**Asked for and built on 1 December 2026.** Balto also runs in VS Code. It has the same screens, the same words and the same actions as sections 5, 8, 12 and 13; this section says where each surface is in VS Code and what differs. Why and how is in [specification, section 11](specification.md#11-in-vs-code) and in [Extension-next in VS Code](vscode.md).

### 14.1 Principles

1. **The same Balto.** A member who knows the side panel in Chrome knows the view in VS Code: Home, the Overview, the Inbox, Days and More, with the same rows, pills, sheets, keys and Undo.
2. **VS Code's own controls where VS Code has them.** The title bar of the view, the status bar, the notifications, the command palette and the quick pick are VS Code's. Balto does not draw its own copy of any of them.
3. **VS Code's theme.** Balto's colours come from the theme in use: light, dark and high contrast. There is no theme setting.
4. **Nothing to set up but the team.** The address is found and GitLab names the member. Setup shows a step only when it needs the member.

### 14.2 The surfaces

| | Surface in VS Code | Clicks to reach | Its one job | What it is in Chrome |
|---|---|---|---|---|
| V0 | **Status bar item** "Balto 3" | 0 | "Is something waiting on me?" | X0, the toolbar icon |
| V1 | **Quick pick** "Go to a merge request…" | 1, the search icon of the view, or the palette | A glance, by keyboard: what waits on me first | X1, the popup |
| V2 | **The Balto view** in the side bar | 1: Balto's icon in the activity bar, or the status bar item | Work the queue beside the code | X2, the side panel |
| V3 | **Status bar item for my branch** "!131 You hold it · 2 h left" | 0, while the branch that is checked out has an MR Balto shows | "Whose move is it on the MR I am working on?" | X3, the pill on the MR page |
| V4 | **Notification** | 0 | One person, one MR, at most two actions and "Open" | X4 |
| V5 | **Full view**, an editor tab named "Balto" | 1 from the view's title bar | What needs room: the team, the agreement, Settings | X5 |

**V0, the status bar item.** At the left: the pull-request icon, "Balto", and the number of reviews waiting on the member. No number when nothing waits or the member is off. A warning sign instead of the number while Setup is not finished. Its background is VS Code's warning colour when a watched MR is due soon and its error colour when one is late; it does not pulse. The tooltip has the words of section 2 ("Balto: 3 waiting, 1 past its target"). The same number is on Balto's icon in the activity bar. A click opens the view.

**V1, the quick pick.** One line for each MR: "!131 Retry failed webhooks", whose move it is ("You hold it · 2 h left"), and the project and ticket. The member's decisions come first, in the order of Home, then their own MRs. Typing filters by any of these. Enter shows the MR's row in the view. It has no menus and no actions: the row has them.

**V2, the view.** VS Code's title bar shows "Balto" and three actions: Go to a merge request, Read GitLab now, Open the full view. Under `…`: My merge requests in GitLab, Show the merge request of my branch, Settings. The view's own header of section 5 is not drawn. Home, Overview, Inbox, Days and More are tabs at the top of the view, where VS Code's panels have theirs, not a bar at the bottom; words alone when the side bar is narrow, with icons from 440 px. The Inbox tab carries the unread dot. The view can be dragged to the secondary side bar, which is where Chrome has its side panel.

**V3, my branch.** Beside V0, the merge icon and the words of the pill of section 6: "!131 Ana holds it · 4 h left", "!140 Nobody holds it · Set one". Amber when due soon, red when late. It is there only while a folder of the workspace has a branch checked out whose MR Balto shows; a branch name that several MRs share counts only for the MR of the folder's own project. A click opens that MR's row. On Home the same MR is offered in one line, "Your branch is !131 · Show it", and its row carries the flag "your branch"; in Chrome these say "You are on !131" and "open in this tab".

**V4, notifications.** The words of section 7 in one line, title then context, with the reminder's buttons and "Open". "Open" is what a click on the body is in Chrome: the MR in the browser and its row in the view. A button that needs a choice ("Commit to a time", "Can't review", "Choose someone") opens its sheet in the view and does not open the browser. An urgent reminder is a warning notification. They appear at the bottom right of the VS Code window and stay in the bell's list; they are not notifications of the operating system, they make no sound, and VS Code's Do Not Disturb hides them. A notification that was replaced or withdrawn cannot be taken off the screen in VS Code: a button on it then only opens the MR.

**V5, the full view.** The same Expanded layout as section 8, in an editor tab, with the list of screens at its left. Opening it again brings the same tab forward.

### 14.3 Setup

Setup is in the view. There is no "Step 1 of 3": most members see one screen.

| State | What the view shows | Actions |
|---|---|---|
| The address is found and GitLab named the member | The member's avatar, "Hello, Teo", "@teo on gitlab.company.com", then "Your team": each team space, "Only my merge requests", "Set up a team space…" | The choice. Asked once |
| No address is found | "Where is your GitLab?" "Balto did not find the address in this workspace: not in the setting balto.gitlabUrl, not in the environment, and not in a git remote." A field for the address. Under it: "Balto reads your merge requests there: titles, people and states. Never code, diffs or comments." | "Use this GitLab" |
| The address does not answer as GitLab | Under the field: "This address did not answer as GitLab." The address is not kept | Type another |
| The address cannot be reached | "GitLab cannot be reached at this address." | Type another |
| GitLab names no user | "GitLab did not say who you are." "gitlab.company.com named no user, so Balto cannot read your merge requests. Balto expects this workspace to reach GitLab without a sign-in; it keeps no token." Then "Is this the wrong address?" and the field | "Try again", "Use this address" |

After the choice, Home. No screen says "Balto is ready": the view is where the member already is.

### 14.4 Settings

The same screen as in Chrome, headed "This VS Code", with these differences.

| Panel | In VS Code |
|---|---|
| GitLab | "gitlab.company.com · you are @teo", the tag "No sign-in needed", and "Balto calls GitLab from this workspace and keeps no token and no password. To use another address, set balto.gitlabUrl in VS Code's settings." |
| The Balto icon opens | Not shown. There is no popup |
| Notifications | Headed "Notifications in VS Code". "Show reminders as notifications". The part "How" (sound, keep on screen) is not shown. The line "Right now" says "Reminders reach you now: 2 of 3 today." |
| Appearance | Not shown. The view follows VS Code |
| GitLab access token | Not shown. There is none |
| Data | "Data in this VS Code", with the sentence about dev containers and `balto.dataFolder`. "Forget everything in this VS Code" asks in a VS Code dialog, with "Yes" |

After "Forget everything", Setup starts again and finds the address as it did the first time.

### 14.5 Words

Where Chrome's screens name the browser, VS Code's name VS Code. Nothing else changes.

| In Chrome | In VS Code |
|---|---|
| "Kept in this browser", "Saved in this browser" | "Kept in this VS Code", "Saved in this VS Code" |
| "signed in as @teo" | "you are @teo" |
| "You are on !131", "open in this tab" | "Your branch is !131", "your branch" |
| "Click the Balto icon to choose your team" | "Choose your team" |
| "Chrome did not allow copying." | "VS Code did not allow copying." |
| "Open GitLab in a tab to save this for your team" | Never shown: a write needs no tab |

No screen in VS Code says "Chrome", "browser", "popup" or "toolbar". A test holds this for every screen at both widths.

### 14.6 The look, and accessibility

- **Colour** comes from the theme: the side bar's background in the view and the editor's in the full view; the theme's button, field, list, badge, menu and notification colours for those parts; the theme's red, amber and green for late, due soon and on time, mixed lightly for backgrounds. As everywhere in Balto, colour is never the only signal: every state has its icon and its words.
- **Type** is VS Code's font at 13 px; headings of lists are small and in upper case, as in VS Code's views.
- **Shape:** corners of 4 and 6 px, hairlines, no shadow under cards. A row's hover is a VS Code list's hover.
- **Focus** is VS Code's focus colour, one pixel. Every control is reached with Tab, and the keys of section 12.7 work in the view as in the side panel.
- **Motion:** the wheel of a stage that holds an MR turns as in Chrome and stops with "reduce motion". The late chip does not glow in VS Code.
- **High contrast themes** are served by the theme's own colours; they were not looked at one by one.

### 14.7 Proposed use case

> **UC-36 Use Balto in VS Code.** *Actor:* any member, in a workspace or dev container that reaches the team's GitLab without a sign-in. *Trigger:* VS Code opens the workspace. 1. Balto finds the GitLab address: the setting `balto.gitlabUrl`, else the environment, else the git remote of the workspace. 2. Balto asks GitLab who the member is, and GitLab answers. 3. The member chooses their team or "Only my merge requests", once. 4. From then on the Balto view, the status bar and VS Code's notifications show and do what the side panel, the toolbar icon and the notifications do in Chrome. *A1 No address is found:* the view asks for it. *A2 GitLab names no user:* the view says so and offers "Try again"; nothing is guessed. *A3 The branch that is checked out has an open MR that Balto shows:* the status bar says whose move it is, and a click opens its row. *A4 Several VS Code windows:* GitLab is read once and each reminder is shown once, not once per window. *E1 The address does not answer as GitLab:* it is refused in those words.

### 14.8 Open points

1. **The team's name** is in the view's header in Chrome. VS Code's title bar says "Balto"; the name is in the full view and in Settings only.
2. **A keyboard shortcut** to open the view or the quick pick is not set: VS Code and its extensions use most combinations. A member binds "Balto: Go to a Merge Request…" in Keyboard Shortcuts.
3. **The quick pick has no actions.** A button on each line ("Review", "Open in GitLab") would save a step.
4. **The secondary side bar** would be the natural home, beside the code as in Chrome. The view starts in the primary side bar and is dragged there.
