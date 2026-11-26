# Screens: team, settings and administration

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [foundations](foundations.md), [navigation](navigation.md), [notifications](notifications.md), [use cases](../use-cases.md)

This document specifies the calendar, members, projects, Insights, the member's settings, and the team's administration screens. Components named here (person chip, reason line, sheet, banner, calendar grid, paired chart, secret reveal) are defined in [foundations](foundations.md#7-components). States are listed only where they differ from the [defaults](foundations.md#9-states-every-screen-has).

Example data: Teo is the viewer and an admin of the team "Payments". Ana, Ben, Sam and Mia are teammates. The projects are payments-api, payments-web and infra-modules.

**Phones.** Every screen here works in full on a phone and on a computer: the same content and the same actions. Only the layout differs: a table becomes cards, side-by-side blocks stack, and a form fills the width. Two things are tied to Chrome on a computer for a technical reason: "Take from current page" and the history import, which the browser extension does ([extension](extension.md)).

## Availability sheet

**Opened from:** the avatar in the shell, on any screen · **Use cases:** UC-12 A2, A3, E3, step 4, UC-09 A4 · **Phase:** 1

**Purpose.** One tap to say "I am away" or "I take no new reviews". It is a [sheet](foundations.md#78-sheet), not a screen.

```text
Compact, step 1                          Compact, step 2: "Away until"
┌──────────────────────────────────────┐ ┌──────────────────────────────────────┐
│ Your availability                    │ │ ‹ Away until                         │
│                                      │ │                                      │
│ ◉ Available                          │ │ From now until   [ Wed 26 Nov   ▾ ]  │
│ ○ At capacity                        │ │ Back Thu 27 Nov, 9:00                │
│   Working, no new reviews as next    │ │                                      │
│   developer. Sparring MRs still      │ │ This affects                         │
│   arrive.                            │ │ 3 reviews you hold                   │
│ ○ Away until…                        │ │  !131 Retry failed webhooks          │
│   Starts time off now.               │ │  !128 Split the ledger writer        │
│                                      │ │  !125 Fix rounding in refunds        │
│ Today: working 9:00 to 17:00         │ │ They are reassigned now. The         │
│ Next time off: 22 to 24 Dec          │ │ authors are told.                    │
│                                      │ │ 1 ticket as sparring partner         │
│ Open my calendar                     │ │  PAY-123 · Sam is told when an MR    │
│                                      │ │  goes to a stand-in                  │
│ ┌──────────────────────────────────┐ │ │                                      │
│ │              Done                │ │ │ Reason (optional)  [            ]    │
│ └──────────────────────────────────┘ │ │ 🔒 Only you see this                 │
└──────────────────────────────────────┘ │ ┌──────────────────────────────────┐ │
                                         │ │ Set away and hand off 3 reviews  │ │
                                         │ └──────────────────────────────────┘ │
                                         └──────────────────────────────────────┘
```

In Medium and above the same content is a dialog of at most 480 px.

**Content**

| Item | Source |
|---|---|
| The three states | The member's availability from the API. "Away" is derived from the calendar and cannot be chosen without a date. |
| Today and next time off | The calendar |
| "This affects" | The API's preview for the chosen dates: reviews held, tickets as sparring partner (UC-12 step 4) |

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Choose **Available** | UC-12 A3, A8 | Ends At capacity. To end time off early, the sheet offers "I am back", which cancels the rest of the entry. |
| Choose **At capacity** | UC-12 A3 | Takes effect at once. No date. |
| Choose **Away until** a date | UC-12 A2 | Creates time off starting now. The second step shows the effect before anything is saved. |
| **Set away and hand off** | UC-12 A2, UC-09 A4 | Time off starts now, so every review held is reassigned and each author is told. The button names the count. |
| Open my calendar | UC-12 main | Goes to T1 for anything planned ahead. |

**States**

| State | What shows |
|---|---|
| At capacity for more than 5 working days | On opening the app: "You have been at capacity since Mon 17 Nov. Still right?" with "Yes, keep it" and "I am available" (UC-12 E3). |
| The entry leaves nobody eligible in a project | The effect list adds "Nobody else can review in infra-modules on these days. New MRs will wait in Needs reviewer." It is allowed (UC-12 E1). |
| Nobody is eligible to take a held review | The review is listed as "goes to Needs reviewer" instead of "reassigned". |
| Offline | The sheet is read only: "You are offline". |

**Never.** The reason is stored for the member alone and appears on no other screen (constitution article 5).

## T1 My calendar and availability

**Route:** `/calendar` · **Use cases:** UC-12 · **Phase:** 1

**Purpose.** A member keeps their working days, hours, time off and review windows current, because these decide who can be assigned and when clocks run.

```text
Compact
┌──────────────────────────────────────┐
│ Calendar            [ Mine | Team ]  │
├──────────────────────────────────────┤
│ Working days for Payments   [Change] │
│ Mon to Thu · 9:00 to 17:00           │
│ Bern time                            │
│ Review windows  9:30 · 13:30 · 16:30 │
├──────────────────────────────────────┤
│ ⚠ Your time off starts tomorrow.     │
│   You hold 2 reviews. [Hand off all] │
├──────────────────────────────────────┤
│ Time off                 [+ Add]     │
│ Tue 25 to Wed 26 Nov              ›  │
│  2 working days · 🔒 Dentist         │
│ Mon 22 to Wed 24 Dec              ›  │
│  3 working days                      │
├──────────────────────────────────────┤
│ November                             │
│ Mon 24  Working 9:00 to 17:00        │
│ Tue 25  Time off                     │
│ Wed 26  Time off                     │
│ Thu 27  Working 9:00 to 17:00        │
│ Fri 28  Not a working day            │
│ Mon 1   Team holiday: Company day    │
│ …                                    │
└──────────────────────────────────────┘

Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Calendar                                                         [ Mine | Team ]              │
├──────────────────────────────────────────────────────────────┬────────────────────────────────┤
│ ‹ November 2026 ›                              [+ Add time off]│ Working days for Payments     │
│  Mon     Tue     Wed     Thu     Fri     Sat     Sun          │ ☑ Mon ☑ Tue ☑ Wed ☑ Thu ☐ Fri │
│ ┌──────┬──────┬──────┬──────┬──────┬──────┬──────┐            │ Hours   [ 9:00 ] to [ 17:00 ] │
│ │ 16   │ 17   │ 18   │ 19   │ 20   │ 21   │ 22   │            │ All times Bern time           │
│ │ 9–17 │ 9–17 │ 9–17 │ 9–17 │  ·   │  ·   │  ·   │            │                     [ Save ]  │
│ ├──────┼──────┼──────┼──────┼──────┼──────┼──────┤            │                               │
│ │ 23   │ 24   │ 25   │ 26   │ 27   │ 28   │ 29   │            │ Review windows                │
│ │  ·   │ 9–17 │ ▓ off│ ▓ off│ 9–17 │  ·   │  ·   │            │ 9:30 ✕   13:30 ✕   16:30 ✕    │
│ ├──────┼──────┼──────┼──────┼──────┼──────┼──────┤            │ [+ Add a time]                │
│ │ 30   │ 1    │ 2    │ 3    │ 4    │ 5    │ 6    │            │ Non-urgent notifications      │
│ │  ·   │ ◇ hol│ 9–17 │ 9–17 │  ·   │  ·   │  ·   │            │ arrive at the next window.    │
│ └──────┴──────┴──────┴──────┴──────┴──────┴──────┘            │                               │
│  9–17 working   ▓ time off   ◇ team holiday   · not working   │ Time off                      │
│                                                              │ 25 to 26 Nov · 2 working days  │
│ ⚠ Your time off starts tomorrow. You hold 2 reviews.         │   🔒 Dentist          [Change] │
│   [Hand off all]  [Choose which to keep]                     │ 22 to 24 Dec · 3 working days  │
│                                                              │                       [Change] │
└──────────────────────────────────────────────────────────────┴────────────────────────────────┘
```

The time-off sheet, opened by "Add" or by a day:

```text
┌──────────────────────────────────────┐
│ Time off                             │
│ ◉ Whole days   ○ Part of a day       │
│ From  [ Tue 25 Nov ▾ ]               │
│ To    [ Wed 26 Nov ▾ ]               │
│ Reason (optional) [ Dentist       ]  │
│ 🔒 Only you see this                 │
│                                      │
│ This affects                         │
│ 2 reviews you would hold             │
│ 1 ticket as sparring partner: PAY-123│
│ infra-modules has 1 reviewer on Wed  │
│                                      │
│ [ Cancel ]            [ Save ]       │
│ Delete this time off                 │
└──────────────────────────────────────┘
```

**Content**

| Item | Source and rule |
|---|---|
| Working days, hours | The member's schedule for this team, in Bern time. Prefilled with Monday to Friday, 09:00 to 17:00 at first run (UC-02 step 5). |
| Calendar | The [calendar grid](foundations.md#71-catalogue): a grid in Medium and above, a list of days in Compact. Each day says working with hours, time off, team holiday, or not a working day. |
| Time off entries | Dates, the count of working days, and the member's own reason behind a lock |
| "This affects" | The API's preview for the dates: reviews held on those days, tickets as sparring partner, and projects left with fewer than two reviewers (UC-12 step 4) |
| Review windows | Fixed times at which non-urgent notifications arrive (UC-12 A4) |
| Team holidays | Shown here, edited in T2 |

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Set working days and hours | UC-12 step 2 | Running clocks are recomputed by the server. The screen says "Applies from now". |
| Add time off: a day, a range or part of a day | UC-12 step 3 | A range is two taps on the grid, or the two date fields. No dragging is needed. Part of a day asks for a start and an end time. |
| See the effect before saving | UC-12 step 4 | The "This affects" block updates as dates change. |
| Add time off for a past day | UC-12 A6 | The date fields allow the last two working days. The sheet says "Clocks for these days are recomputed. Reminders already sent stay sent." |
| Change or delete time off | UC-12 A8 | "You can be assigned again from now." |
| Hand off all, or choose which to keep | UC-12 A1 | Shown on the last working day before time off. "Hand off all" is the default. Kept reviews are reassigned when the time off starts unless they are done. |
| Set review windows | UC-12 A4 | Up to the number the API allows. Removing all means notifications arrive as they are sent. |
| Set At capacity or Away now | UC-12 A2, A3 | Opens the availability sheet. |

**States**

| State | What shows |
|---|---|
| Overlapping entries | Saved as one. A toast says "Merged with your time off on 25 Nov" (UC-12 E2). |
| End before start | The field error "The end is before the start" and Save is disabled (UC-12 E4). |
| A date further back than two working days | The date is not selectable: "Time off can be added for the last two working days" (UC-12 A6). |
| The entry leaves nobody eligible in a project | A warning in "This affects". Saving is allowed. The admin is told and T2 marks the days (UC-12 E1). |
| Back from time off | A banner on the first working hour: "Welcome back. 4 updates are in your inbox as one summary." (UC-12 E5) |
| A ticket's only sparring partner off for more than three working days | "This affects" adds "Sam will be asked to name a stand-in for PAY-123" (UC-12 A7). |

**Never.** No other member's reason. No clock in wall-clock hours: every hour on this screen is a working hour by definition (constitution article 7).

## T2 Team calendar

**Route:** `/calendar/team` · **Use cases:** UC-12 step 6, A5, E1 · **Phase:** 1

**Purpose.** Shows who is off on which day, per project, so a lead can plan a review plan and an admin can see thin cover in advance.

```text
Compact
┌──────────────────────────────────────┐
│ Calendar            [ Mine | Team ]  │
│ [All projects ▾]        ‹ This week ›│
├──────────────────────────────────────┤
│ Mon 24 Nov                           │
│  Everyone is working                 │
│ Tue 25 Nov                           │
│  Off: Teo                            │
│ Wed 26 Nov   ⚠ infra-modules         │
│  Off: Teo, Ben                       │
│  infra-modules has 1 reviewer        │
│ Thu 27 Nov                           │
│  Off: Ben                            │
│ Fri 28 Nov                           │
│  Not working for Payments: Teo, Mia  │
│ Mon 1 Dec    ◇ Team holiday          │
│  Company day. Clocks pause.          │
└──────────────────────────────────────┘

Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Calendar                              [ Mine | Team ]     [All projects ▾]   ‹ 24 Nov – 5 Dec ›│
├───────────────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬─────┬───────────────────┤
│               │Mo 24│Tu 25│We 26│Th 27│Fr 28│Mo 1 │Tu 2 │We 3 │Th 4 │Fr 5 │                   │
├───────────────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┤                   │
│ Ana           │     │     │     │     │     │  ◇  │     │     │     │     │ ▓ time off        │
│ Ben           │     │     │ ▓▓▓ │ ▓▓▓ │     │  ◇  │     │     │     │     │ ·  not a working  │
│ Mia           │     │     │     │     │  ·  │  ◇  │     │     │     │  ·  │    day            │
│ Sam           │     │     │     │     │     │  ◇  │     │     │     │     │ ◇ team holiday    │
│ Teo (you)     │     │ ▓▓▓ │ ▓▓▓ │     │  ·  │  ◇  │     │     │     │  ·  │ ⚠ fewer than two  │
├───────────────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┼─────┤    reviewers      │
│ payments-api  │  5  │  4  │  3  │  4  │  3  │  ◇  │  5  │  5  │  5  │  3  │                   │
│ payments-web  │  4  │  3  │  2  │  3  │  2  │  ◇  │  4  │  4  │  4  │  2  │ Team holidays     │
│ infra-modules │  2  │  2  │ ⚠ 1 │  2  │  2  │  ◇  │  2  │  2  │  2  │  2  │ 1 Dec Company day │
│  people who can review                                                    │ 25 Dec Christmas   │
│                                                                           │ [+ Add a holiday]  │
└───────────────────────────────────────────────────────────────────────────┴───────────────────┘
```

**Content**

| Item | Rule |
|---|---|
| People | The members of the filtered projects, in alphabetical order |
| A day cell | Working (empty), time off, not a working day for this team, or team holiday. A part-day entry shows a half cell with its hours. |
| Project rows | For each day, how many allocated members can review. A day with fewer than two is marked with an icon and the words "1 reviewer" or "nobody" (UC-12 step 6, E1). |
| Team holidays | Date and name. Clocks pause for everyone and nobody is assigned (UC-12 A5). |

**Actions**

| Action | Flow | Who |
|---|---|---|
| Move between weeks, filter by project | UC-12 step 6, UC-21 step 3 | Everyone |
| Open a person | UC-20 step 2 | Everyone. Goes to T4. |
| Add, change or remove a team holiday | UC-12 A5 | Admins, on a computer and on a phone |
| Open my own entry | UC-12 A8 | Opens the time-off sheet of T1 |

**States**

| State | What shows |
|---|---|
| A day with nobody eligible in a project | "⚠ nobody" on the project row, and the day's summary: "New MRs in infra-modules will wait in Needs reviewer" (UC-12 E1). |
| No time off in the period | "Everyone is working these two weeks." |

**Never.** A reason for anyone's time off. The cell says "time off" for holiday, sick leave and everything else alike (constitution article 5). The grid has a table alternative and each cell a spoken label: "Ben, Wednesday 26 November, time off".

## T3 Members

**Route:** `/members` · **Use cases:** UC-20, UC-19 step 1, UC-21 step 3 · **Phase:** 0 list, 1 full

**Purpose.** Who is on the team, who is around, who has room, and whose browser feeds Balto.

```text
Compact
┌──────────────────────────────────────┐
│ Members 5           [All projects ▾] │
├──────────────────────────────────────┤
│ (A) Ana Kovač                     ›  │
│ payments-api, payments-web           │
│ Working · next off 22 Dec            │
│ 2 open · 1 today · sparring on 1     │
│ ● Extension reported 3 min ago       │
│ ──────────────────────────────────── │
│ (B) Ben Horvat                    ›  │
│ payments-api, infra-modules          │
│ Off · back Fri 28 Nov                │
│ 0 open · 0 today · sparring on 0     │
│ ○ Extension reported 2 days ago      │
│ ──────────────────────────────────── │
│ (S) Sam Babić · Admin             ›  │
│ payments-api                         │
│ Working · At capacity                │
│ 5 open · 2 today · sparring on 2     │
│ ⚠ No extension connected             │
└──────────────────────────────────────┘

Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Members  5                         [All projects ▾]   [/ Filter by name]       [Team link ›]  │
├────────────────┬──────────────────────┬──────────────┬───────────┬──────┬───────┬─────────────┤
│ Name           │ Projects             │ Today        │ Next off  │ Open │ Today │ Sparring on │
├────────────────┼──────────────────────┼──────────────┼───────────┼──────┼───────┼─────────────┤
│ Ana Kovač      │ payments-api, -web   │ Working      │ 22 Dec    │  2   │  1    │ 1 ticket    │
│                │ ● Extension reported 3 min ago                                               │
│ Ben Horvat     │ payments-api, infra… │ Off, back Fri│ —         │  0   │  0    │ 0           │
│                │ ○ Extension reported 2 days ago                                              │
│ Sam Babić Admin│ payments-api         │ At capacity  │ —         │  5   │  2    │ 2 tickets   │
│                │ ⚠ No extension connected                                                     │
│ Teo Eter (you) │ all three            │ Working      │ 25 Nov    │  1   │  0    │ 1 ticket    │
│ Admin          │ ● Extension reported just now                                                │
└────────────────┴──────────────────────┴──────────────┴───────────┴──────┴───────┴─────────────┘
```

**Content.** Exactly the fields of UC-20 step 1:

| Field | Shown as |
|---|---|
| Picture, first and last name, admin | The member's picture, or their initials in a circle. The name as text, with the label "Admin" |
| Projects | Names. More than two are shortened with a count. |
| Today | "Working", "Off, back {date}", "Not a working day", plus "At capacity" when set |
| Next planned time off | A start date, or a dash |
| Open reviews, reviews assigned today, tickets as sparring partner | Three numbers with labels |
| Extension | Connected or not, and when it last reported |

The order is alphabetical. The list has no sort by any load number.

**Actions**

| Action | Flow | Who |
|---|---|---|
| Filter by project | UC-20 step 2, UC-21 step 3 | Everyone |
| Open a person | UC-20 step 2 | Everyone. Goes to T4. |
| Go to the team link | UC-19 step 1 | Everyone. Goes to "Team link" in S1, where the link is copied, or shared on a phone. |

**States**

| State | What shows |
|---|---|
| Problem markers, for admins | A warn label on the row: "GitLab user unknown", "No extension connected", "Unreachable", "Allocated to no project" (UC-20 step 3). Each links to the fix in T4. |
| Fewer than two connected extensions | A line above the list: "Only 1 browser is connected. Balto sees what that browser sees." (use cases, section 7) |
| Phase 0 | The load columns are absent until reviewers are named in Phase 1. |
| Only the viewer is a member | "You are the only member. Share the team link." with a link to "Team link" in S1. |
| A new member joined | They appear in the list at once, allocated to all projects. No notification is sent (use cases, section 5). |

**Never.** Anyone's response times or any other speed number, and the reason for anyone's time off (UC-20, "What the list never shows"; constitution article 5). The table has no column that could hold a duration.

## T4 Member

**Route:** `/members/{id}` · **Use cases:** UC-20, UC-19 E4, UC-21 A3 · **Phase:** 0 list, 1 full

**Purpose.** One person: where they work, when they are around, how much review work they carry right now.

```text
Compact
┌──────────────────────────────────────┐
│ ‹ Members                            │
│ (A) Ana Kovač                        │
│ GitLab @ana.kovac                    │
│ Working · Available                  │
├──────────────────────────────────────┤
│ Projects                             │
│ payments-api · payments-web          │
├──────────────────────────────────────┤
│ Working days                         │
│ Mon to Fri · 8:00 to 16:00           │
│ Time off                             │
│ 22 to 24 Dec                         │
├──────────────────────────────────────┤
│ Review load now                      │
│ 2 open reviews (limit 5, across all  │
│ projects)                            │
│ 1 assigned today · 4 this week       │
│ Sparring partner on PAY-123          │
├──────────────────────────────────────┤
│ Browser extension                    │
│ ● Connected · reported 3 min ago     │
├──────────────────────────────────────┤
│ [ Change projects ]      [ Admin ⋯ ] │
└──────────────────────────────────────┘

Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ ‹ Members    Ana Kovač                                                    [ Admin actions ▾ ] │
│ GitLab @ana.kovac · Member since 3 Nov                                                        │
├──────────────────────────────────────────────┬────────────────────────────────────────────────┤
│ Today        Working · Available             │ Review load now                                │
│ Working days Mon to Fri · 8:00 to 16:00      │ Open reviews        2   (limit 5, across all   │
│ Time         Bern time                       │                          projects)             │
│ Time off     22 to 24 Dec                    │ Assigned today      1                          │
│                                              │ Assigned this week  4                          │
│ Projects                          [Change]   │ Sparring partner on PAY-123                    │
│ ☑ payments-api  ☑ payments-web               │                                                │
│ ☐ infra-modules                              │ Browser extension                              │
│                                              │ ● Connected · reported 3 min ago               │
│ Role                                         │                                                │
│ Member                    [Make admin]       │ Reach                                          │
│                                              │ Push on 2 devices                              │
└──────────────────────────────────────────────┴────────────────────────────────────────────────┘
 Admin actions ▾ :  Enter GitLab username · Remove from team
```

**Content**

| Item | Rule |
|---|---|
| Identity | Picture or initials, first and last name, GitLab username or "GitLab user unknown" |
| Today, working days, time off | Dates and hours only |
| Projects | Allocation. Only allocated members review there (UC-21 step 2). |
| Review load | Open reviews against the team's limit, counted across all the member's projects (UC-21 A3). Assigned today and this week. Tickets as sparring partner. |
| Extension | Connected or not, last report |
| Reach | Which channels work, or "Unreachable" (UC-02 E5). No device details of another person beyond a count. |

**Actions.** Admins have the actions below on a computer and on a phone. In Compact they sit at the foot of the page, the less common ones behind "Admin".

| Action | Flow | Notes |
|---|---|---|
| Change projects | UC-20 A2, UC-21 step 2 | Removing the last member who can review in a project warns and names the project (UC-21 E3). |
| Make admin, remove admin | UC-20 A3 | |
| Enter the GitLab username | UC-20 A4, UC-19 E4 | For a member without a connected extension. Until it is known they get no reviews. |
| Remove from the team | UC-20 A5 | A sheet lists the consequences before confirming, as below. Also the answer to a lost or stolen device: every token of the member stops working, and they join again through the team link (use cases, section 7). |

The removal sheet:

```text
┌────────────────────────────────────────────────┐
│ Remove Ana Kovač from Payments?                │
│                                                │
│ • Balto stops working on her devices, and her  │
│   2 API tokens stop working                    │
│ • The 2 reviews she holds are reassigned       │
│ • Her 3 open MRs go to Needs owner             │
│ • She leaves 1 review plan. Sam is told.       │
│ • Her history stays in the timelines           │
│                                                │
│ ⚠ payments-web will have nobody who can        │
│   review.                                      │
│                                                │
│ [ Cancel ]                 [ Remove Ana ]      │
└────────────────────────────────────────────────┘
```

**States**

| State | What shows |
|---|---|
| The last admin | "Remove admin" and "Remove from team" are disabled: "Ana is the only admin. Name another admin first." (UC-20 E1) |
| The viewer is the member | "Remove from team" is not offered. The viewer leaves from Settings instead (UC-20 E3, A6). |
| Removed | The member is no longer listed. A removed member who joins again through the team link is a new member, with a new history (UC-02 E6). |
| Removal leaves a project with nobody who can review | The warning in the sheet. Removal is allowed (UC-20 E2). |
| Flagged in a project | "Ana said she cannot approve in infra-modules" with Confirm allocation and Remove allocation (UC-21 E2). |
| The viewer's own page | Links to S1 and T1 instead of admin actions on oneself. |
| On a phone | The same content and actions, stacked. |

**Never.** Response times, time in review or any speed number of this person. The reason for their time off. Their tokens' values (constitution articles 5 and 15).

## T5 Projects

**Route:** `/projects` · **Use cases:** UC-21 · **Phase:** 0

**Purpose.** The GitLab projects the team tracks, and whether Balto's picture of each is current.

```text
Compact
┌──────────────────────────────────────┐
│ Projects 3                           │
├──────────────────────────────────────┤
│ payments-api                      ›  │
│ 14 open MRs · 5 members              │
│ Seen 3 min ago                       │
│ ──────────────────────────────────── │
│ infra-modules                     ›  │
│ 2 open MRs · 2 members               │
│ Seen 2 h ago · ⚠ fewer than two can  │
│ review when one is the author        │
│ ──────────────────────────────────── │
│ archive-exports · Archived        ›  │
│ History only                         │
├──────────────────────────────────────┤
│ [ Add a project ]                    │
│ Or open its MR overview in GitLab.   │
└──────────────────────────────────────┘

Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Projects  3                                                               [ Add a project ]   │
├──────────────────┬──────────┬─────────┬───────────────┬──────────────────┬────────────────────┤
│ Project          │ Open MRs │ Members │ Last seen     │ Response target  │ State              │
├──────────────────┼──────────┼─────────┼───────────────┼──────────────────┼────────────────────┤
│ payments-api     │ 14       │ 5       │ 3 min ago     │ 4 h (team)       │ Tracked            │
│ payments-web     │ 6        │ 4       │ 12 min ago    │ 4 h (team)       │ Tracked            │
│ infra-modules    │ 2        │ 2  ⚠    │ 2 h ago       │ 8 h (own)        │ Tracked            │
│ archive-exports  │ —        │ 1       │ 3 Nov         │ —                │ Archived           │
│ legacy-billing   │ —        │ 2       │ 14 Nov        │ —                │ ⚠ Not found        │
└──────────────────┴──────────┴─────────┴───────────────┴──────────────────┴────────────────────┘
```

The "Add a project" sheet:

```text
┌────────────────────────────────────────────────┐
│ Add a project                                  │
│ GitLab address of the project                  │
│ [ https://gitlab.company.com/pay/ledger      ] │
│ It fills with MRs when a member next opens it  │
│ in GitLab.                                     │
│ [ Cancel ]                         [ Add ]     │
└────────────────────────────────────────────────┘
```

**Content.** Per project: name, open MRs, allocated members, when any MR of it was last seen, the response target (the team's or its own), and the state: Tracked, Archived, Not found.

**Actions**

| Action | Flow | Who |
|---|---|---|
| Open a project | UC-21 | Everyone |
| Add a project by its GitLab address | UC-21 A5, A6 | Any member, or admins only when the team decided so in S5. |
| Use the project filter | UC-21 step 3 | Everyone, in the shell |

Projects also appear by themselves when a member answers "Track this project in Balto?" in the extension (UC-21 step 1, [extension](extension.md)). The admin is told.

**States**

| State | What shows |
|---|---|
| The address is not under the team's GitLab address | Field error: "This is not a project on https://gitlab.company.com." |
| Already tracked by another team | "This project is tracked by another team. Contact {admin name}." Nothing else about that team (UC-21 E1). |
| Added, no MR seen yet | "Waiting for a browser. Open the project's merge requests in GitLab." |
| Not found | "GitLab no longer has this project. Reminders for its MRs are stopped." (UC-21 E4) |
| Fewer than two allocated members | The warn mark with its sentence (UC-21 E3). |
| No GitLab address set | "Set the team's GitLab address first", linking to S5. |

## T6 Project

**Route:** `/projects/{id}` · **Use cases:** UC-21, UC-03 A2 · **Phase:** 0

**Purpose.** Who reviews in this project, and its own settings.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ ‹ Projects    infra-modules                                              [ Archive project ]  │
│ gitlab.company.com/platform/infra-modules ↗ · 2 open MRs · seen 2 h ago                       │
├──────────────────────────────────────────────┬────────────────────────────────────────────────┤
│ Members who review here            [Change]  │ Response target                                │
│ ⚠ Fewer than two. An MR by one of them may   │ ○ The team's: 4 working hours                  │
│   have nobody to review it.                  │ ◉ Its own:  [ 8 ] working hours                │
│                                              │                                  [ Save ]      │
│ (B) Ben Horvat    Off, back Fri              │                                                │
│ (T) Teo (you)     Working                    │ Open MRs                                       │
│                                              │ 2 open · 1 needs reviewer                      │
│ Not allocated                                │ [ Show on Home ]                               │
│ (A) Ana   (M) Mia   (S) Sam                  │                                                │
│                                              │ ⚠ Ana said she cannot approve here.            │
│                                              │   [Confirm allocation] [Remove allocation]     │
└──────────────────────────────────────────────┴────────────────────────────────────────────────┘
```

In Compact the same blocks stack: members with their allocation, the response target, open MRs, and the admin actions at the foot.

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Allocate and remove members | UC-21 step 2 | Only allocated members can be sparring partner, pool member or next developer here. |
| Set the project's own response target | UC-21 A1, UC-03 A2 | Becomes part of the working agreement's next version and is published with it (S6). |
| Archive | UC-21 A2 | "Balto stops accepting observations for it. Its history stays in Insights." |
| Confirm or remove a flagged allocation | UC-21 E2 | The member is not picked here until one is chosen. |
| Show on Home | UC-21 step 3 | Sets the project filter to this project. |

**States:** archived projects are read only and marked "History only". A project that is "Not found" shows the sentence from T5 and offers Archive.

## T7 Insights: team

**Route:** `/insights` · **Use cases:** UC-13, UC-01 step 9, UC-03 step 4 · **Phase:** 0 baseline, 1 full, 2 for A4 to A6 in full

**Purpose.** The team sees whether its working agreement holds: how long reviews wait, where the time goes, and whether speed is being bought with rushed approvals. It is a retro screen, not a monitor.

### The paired charts

Every speed number sits in one frame with a health check for the same weeks and the same filter. The [paired chart](foundations.md#71-catalogue) cannot be built with one half.

| Frame | Speed half | Health half |
|---|---|---|
| **First response** | First-response time at the 75th and 90th percentile, per week. Headline: share of reviews that met the response target. | Approvals within a minute of opening |
| **Time in review** | Time in review at the 75th and 90th percentile, per week. Headline: share of MRs that waited more than 24 working hours. | Approvals with no comments on larger MRs |
| **Where the time went** | Share of working time per holder kind, per week: reviewer, author, pipeline, nobody | Reverts after merge |

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Insights                    [ Team | Mine 🔒 ]                                                 │
│ Period [Last 8 weeks ▾]  Projects [All ▾]  Split [None ▾]  Compare [Agreement v3 · 3 Nov ▾]   │
│ All durations are working hours. 212 MRs · 9 left out: incomplete timeline [Show]             │
├──────────────────────────────────────────────┬────────────────────────────────────────────────┤
│ First response                    [Table]    │ Time in review                     [Table]     │
│ Met the response target      86%  ▲ from 71% │ Waited more than 24 working hours   6% ▼ from 14│
│                                              │                                                │
│ 8h│                 ┊ v3                     │ 3d│                 ┊ v3                       │
│   │ ╲               ┊                        │   │ ╲__             ┊                          │
│ 4h│┄┄╲┄┄┄┄┄┄┄┄┄┄┄┄┄┄┊┄┄┄┄┄┄┄┄┄┄ target       │ 2d│    ╲___         ┊                          │
│   │   ╲____  p90    ┊╲___                    │   │        ╲__ p90  ┊╲____                     │
│ 2h│ ───────╲────────┊────╲──────             │ 1d│ ──────────╲─────┊─────╲─────               │
│   │   p75   ────────┊───────────             │   │   p75      ─────┊───────────               │
│   └──┬──┬──┬──┬──┬──┬──┬──┬──                │   └──┬──┬──┬──┬──┬──┬──┬──┬──                  │
│     W40 41 42 43 44 45 46 47                 │     W40 41 42 43 44 45 46 47                   │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│ Health: approvals within a minute            │ Health: approvals with no comments, larger MRs │
│  2   1   3   2   1   2   2   1    [Show MRs] │  4   3   5   4   3   4   3   4     [Show MRs]  │
├──────────────────────────────────────────────┼────────────────────────────────────────────────┤
│ Where the time went               [Table]    │ Review load, now                               │
│ W44 ███████▒▒▒▒▒▒▒░░··   ■ Reviewer  41%     │ Not a ranking. Alphabetical.                   │
│ W45 ██████▒▒▒▒▒▒▒▒░░··   ▒ Author    38%     │            Open  Today  Week  Sparring on      │
│ W46 █████▒▒▒▒▒▒▒▒▒░░░·   ░ Pipeline  14%     │ Ana         2     1      4     1               │
│ W47 █████▒▒▒▒▒▒▒▒▒▒░░·   · Nobody     7%     │ Ben         0     0      2     0   Off         │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │ Mia         1     1      3     0               │
│ Health: reverts after merge                  │ Sam         5 ⚠   2      7     2   At capacity │
│  0   1   0   0                    [Show MRs] │ Teo         1     0      3     1               │
├──────────────────────────────────────────────┴────────────────────────────────────────────────┤
│ Health checks                                                                                 │
│ Approvals with no comments on larger MRs 30 · Approvals within a minute 14 · Reverts 1 ·      │
│ Merged despite an open or dismissed critical AI finding 0                       [Show MRs]    │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ Agent-written MRs                                                                             │
│ Median size per week  210 → 260 lines ▲ · Closed without merging after waiting for review  3  │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ [ Slowest MRs of this period › ]                                                              │
└───────────────────────────────────────────────────────────────────────────────────────────────┘

Compact: this week's summary comes first, then every chart, stacked
┌──────────────────────────────────────┐
│ Insights       [ Team | Mine 🔒 ]    │
│ This week · [All projects ▾]         │
│ Working hours · 27 MRs               │
├──────────────────────────────────────┤
│ First response                       │
│ p75 1 h 40 min · p90 3 h 50 min      │
│ Met the response target 86%          │
│ Health: 1 approval within a minute   │
├──────────────────────────────────────┤
│ Time in review                       │
│ p75 5 h · p90 1 working day 2 h      │
│ Waited more than 24 working hours 6% │
│ Health: 4 approvals with no comments │
│ on larger MRs                        │
├──────────────────────────────────────┤
│ Where the time went                  │
│ Reviewer 41% · Author 38% ·          │
│ Pipeline 14% · Nobody 7%             │
│ Health: 0 reverts after merge        │
├──────────────────────────────────────┤
│ Slowest MRs this week             ›  │
│ All charts                        ›  │
└──────────────────────────────────────┘
```

**Content**

| Block | Shows | Flow |
|---|---|---|
| Header line | The unit (working hours), the number of MRs behind the numbers, and how many were left out | UC-13 main, E2; constitution article 7 |
| First response, time in review | Percentile lines per week, the target as a line, the headline share, the health half | UC-13 step 1 |
| Where the time went | Stacked bars per week by holder kind | UC-13 step 1 |
| Review load | Per person right now: open reviews, assigned today, assigned this week, tickets as sparring partner, availability. Alphabetical, no sort control. | UC-13 A3 |
| Health checks | The four checks with counts, each opening the MRs behind it | UC-13 A4 |
| Agent-written MRs | Size over time, and agent-written MRs closed without merging after waiting for review | UC-13 A6 |
| Agreement marker | A vertical line in every chart where an agreement version took effect | UC-13 A5, UC-03 step 4 |

**Controls**

| Control | Values | Flow |
|---|---|---|
| Period | Last 4, 8 or 12 weeks, or the baseline (the 90 days before Balto) | UC-13 main, UC-01 step 9 |
| Projects | The shell's project filter | UC-13 A8 |
| Split | None · Agent-written and human-written · By review mode: sparring partner, pool, anyone, stand-in | UC-13 A2, A7 |
| Compare | An agreement version: the same numbers for the weeks before and after it took effect, side by side | UC-13 A5 |

- With a split, each frame draws one line per group at the 75th percentile and moves the 90th to the table. The split by review mode adds "rounds per MR" to the time-in-review frame (UC-13 A7). The health half is split the same way.
- Every control is in the address, so a retro link shows the same view.
- "Show MRs" opens a list of the MRs behind a number, each opening its MR card (R3).

**Actions**

| Action | Flow |
|---|---|
| Read the weekly numbers | UC-13 step 1 |
| Open the slowest MRs | UC-13 step 2. Goes to T8. |
| Go to the working agreement | UC-13 step 3. A link in the Compare menu, to S6. |
| Switch to "Mine" | UC-13 A1. Goes to T9. |

**States**

| State | What shows |
|---|---|
| Fewer than 20 MRs in the period | No percentiles. Each frame shows counts and the list of the MRs, with the sentence "Too few MRs for percentiles: 12 in this period." The health half still shows (UC-13 E1). |
| Incomplete timelines | The header counts them ("9 left out: incomplete timeline") and "Show" lists them (UC-13 E2). |
| History still loading | The affected weeks are hatched and labelled "partial". The baseline is headed "Baseline, partial: history import at 60%" (UC-13 E3, UC-01 E7). |
| Phase 0 | The baseline report: this screen with the baseline period, the three frames, and no load, split or compare controls (UC-01 step 9). |
| Before Phase 2 | "Merged despite a critical AI finding" and the agent volume block are absent. |
| A split group with fewer than 20 MRs | That group shows counts, not percentiles, by the same rule as E1. |

### Chart palette

Series are told apart by colour, by pattern and by a direct label at the end of the line or in the legend. No chart has more than four series.

| Token | Light | Dark | Pattern | Used for |
|---|---|---|---|---|
| `--chart-1` | `#4F46E5` | `#A9A4FF` | Solid line, solid fill | 75th percentile · Reviewer · Human-written · Sparring partner |
| `--chart-2` | `#B26A00` | `#F2A53A` | Dashed line, diagonal hatch | 90th percentile · Author · Agent-written · Pool |
| `--chart-3` | `#0F766E` | `#5EC4B6` | Dotted line, dots | Pipeline · Anyone |
| `--chart-4` | `#6F6B62` | `#B5B1A6` | Dash-dot line, cross hatch | Nobody · Stand-in |
| `--chart-health` | `#1A1A17` | `#F2F0EA` | Bars with a square marker, in the lower half of the frame | Every health check |
| `--chart-target` | `--color-border-strong` | `--color-border-strong` | Thin dashed rule with the label "target" | The response target, an agreement version |

- Every series colour has at least 3 : 1 contrast against `--color-surface` in its theme (measured: 4.2 to 17.4 in light, 7.5 to 14.7 in dark).
- Red and green are not series colours. "Better" and "worse" are said with an arrow and the words "from 71%".
- A person is never a series. The only per-person block is review load, which is a table of counts.
- Every chart has a "Table" control that swaps it for a table of the same numbers. The table is also what a screen reader gets.
- Hover or focus on a week shows that week's numbers for both halves in one tooltip.

**Never.** A speed number without its health half (constitution article 6). Any number per person other than the load counts (article 5). A duration in wall-clock hours (article 7). Every number can be split by agent-written and by agreement version (article 23).

## T8 Slowest MRs

**Route:** `/insights/slowest` · **Use cases:** UC-13 step 2 · **Phase:** 0

**Purpose.** The slow tail as individual MRs, so the team reads timelines instead of arguing about averages.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ ‹ Insights    Slowest MRs · last 8 weeks · all projects                                       │
├───────────────────────────┬───────────────┬─────────┬──────────┬──────────────────────────────┤
│ MR                        │ Project       │ Mode    │ Waited   │ Where the time went          │
├───────────────────────────┼───────────────┼─────────┼──────────┼──────────────────────────────┤
│ !98 Move refunds to queue │ payments-api  │ Anyone  │ 6 wd 2 h │ █████████▒▒▒░··   Reviewer   │
│  PAY-88 · Agent · 3 rounds│               │         │          │                              │
│ !104 Ledger schema v2     │ payments-api  │ Sparring│ 4 wd 5 h │ ███▒▒▒▒▒▒▒▒▒░░·   Author     │
│  PAY-91 · 2 rounds        │               │         │          │                              │
│ !77 Terraform state split │ infra-modules │ Anyone  │ 4 wd 1 h │ ██▒▒░░·········   Nobody     │
│  No Jira ticket · 1 round │               │         │          │                              │
└───────────────────────────┴───────────────┴─────────┴──────────┴──────────────────────────────┘
```

In Compact each MR is a card with the same five facts, and it is reachable from the summary of T7.

**Content.** The MRs of the period with the longest total wait in working hours, longest first: reference and title, ticket, flags (Agent, rounds), project, review mode, total wait, and a small bar of where the time went by holder kind, with the largest kind named.

**Actions:** open an MR to read its card and timeline (R3) (UC-13 step 2). The period and filters carry over from T7.

**States:** MRs with an incomplete timeline are listed apart at the end, marked "incomplete" (UC-13 E2).

**Never.** A column that names or ranks a person. The bar shows kinds of holder, not people. Who held the MR when is on its timeline, one MR at a time (constitution article 5).

## T9 Insights: mine

**Route:** `/insights/me` · **Use cases:** UC-13 A1 · **Phase:** 1

**Purpose.** A member's own numbers, for their own use.

```text
Compact and Expanded (one column, at most 720 px)
┌──────────────────────────────────────────────────────────────┐
│ Insights            [ Team | Mine 🔒 ]                       │
│ 🔒 Only you see this. Not your admin, not your team.         │
│ Last 8 weeks · working hours                                 │
├──────────────────────────────────────────────────────────────┤
│ My first response                                [Table]     │
│ Within the response target  91%                              │
│ p75 1 h 10 min ───────╲_____________                         │
│ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─   │
│ Health: my approvals within a minute  0 · with no comments   │
│ on larger MRs  2                                             │
├──────────────────────────────────────────────────────────────┤
│ My review load                                               │
│ Assigned per week   3  4  2  5  4  3  4  3                   │
│ Open now 1 · sparring partner on 1 ticket                    │
├──────────────────────────────────────────────────────────────┤
│ How long my MRs waited                           [Table]     │
│ p75 3 h 20 min for a first response · 5% over 24 working h   │
└──────────────────────────────────────────────────────────────┘
```

**Content.** My response times, my review load, how long my MRs waited (UC-13 A1). On a phone the same three blocks stack.

**Actions:** change the period; open the table view. Nothing can be shared or exported from this screen.

**States:** with fewer than 20 reviews in the period, counts and the MRs replace percentiles (UC-13 E1).

**Never.** Another person's numbers, a comparison with the team's percentile of named people, or a link that opens this view for someone else. The API returns these numbers only to their owner; another member's address for this route shows "You do not have access to this" (constitution article 5). The speed half keeps its health half here too (article 6).

## S1 Profile

**Route:** `/settings` · **Use cases:** UC-02 A4, A7, UC-19, UC-19 E4, UC-20 A1, A6, E1, UC-27 A1 · **Phase:** 0

**Purpose.** The member's name and picture in this team, the team link, this device's place in the team, and the way into their other settings.

```text
Compact
┌──────────────────────────────────────┐
│ Settings                             │
├──────────────────────────────────────┤
│ (TE) Teo Eterović · Admin of Payments│
│ Change name and picture           ›  │
│ GitLab user  @teo                    │
│ From your extension                  │
├──────────────────────────────────────┤
│ Team link                            │
│ ┌──────────────────────────────────┐ │
│ │ https://balto.company.com/join/… │ │
│ └──────────────────────────────────┘ │
│ Whoever opens it joins Payments.     │
│ [ Copy link ]   [ Share ]            │
│ Make a new link                      │
├──────────────────────────────────────┤
│ Use on another device             ›  │
├──────────────────────────────────────┤
│ Notifications and devices         ›  │
│ Calendar and review windows       ›  │
│ General sparring partner          ›  │
│ API tokens                        ›  │
├──────────────────────────────────────┤
│ On this device                       │
│ Theme       [ System | Light | Dark ]│
│ Keyboard shortcuts            [ on ] │
├──────────────────────────────────────┤
│ Forget this device                   │
│ Leave this team                      │
└──────────────────────────────────────┘

Use on another device, a sheet
┌────────────────────────────────────────────────┐
│ Use Balto on another device                    │
│                                                │
│ Open this link on your other device. It opens  │
│ Payments there as you, Teo Eterović.           │
│                                                │
│            ┌──────────────┐                    │
│            │  QR code     │                    │
│            └──────────────┘                    │
│ https://balto.company.com/device/…   [ Copy ]  │
│                                                │
│ Works once, until 10:57 (15 minutes).          │
│ Do not share it: it is you, not the team.      │
│                                                │
│                                  [ Done ]      │
└────────────────────────────────────────────────┘
```

In Expanded the same blocks form one column of at most 480 px, with the settings links as a list on the left.

**Content and actions**

| Item | Rule | Flow |
|---|---|---|
| Name and picture | The picture or initials, first and last name. "Change name and picture" opens a sheet with the two name fields and the picture field of [A2](screens-access.md#a2-create-a-team). The name must stay unique in the team. | UC-20 A1, UC-02 A7 |
| GitLab username | Filled by the extension. Editable by hand while no extension is connected. Without it: "GitLab user unknown. You get no reviews until Balto knows it." | UC-19 E4, UC-20 A4, UC-02 step 7 |
| Team link | The join link this device keeps, read only, with "Copy link", and "Share" where the browser has a share sheet. Every member sees it. | UC-19 steps 1 and 2 |
| Make a new link | Admins only. A sheet: "The current link stops working at once. Everyone already in Payments stays in. Share the new link with anyone who has not joined yet." with "Make a new link". The new link then shows here, ready to copy. | UC-19 A2 |
| Use on another device | Makes a device link and shows it in a sheet, as text with "Copy" and as a QR code, with the time it stops working. Closing the sheet does not end the link; it works once, for 15 minutes. | UC-27 A1 |
| Notifications and devices | Goes to S2, specified in [notifications](notifications.md#10-settings-for-notifications-s2) | UC-02 step 6, A2 |
| Calendar and review windows | Goes to T1 | UC-12 |
| General sparring partner | Goes to S4 | UC-22 A11 |
| API tokens | Goes to S3 | UC-23 |
| Theme, keyboard shortcuts | Stored on this device only | [Foundations](foundations.md#42-rules-for-colour), [navigation](navigation.md#62-keys) |
| Forget this device | A sheet: "Balto forgets Payments on this device. You stay in the team, on your other devices. To come back here, use a device link from another device, or ask a teammate for the team link, which makes you a new member." Then this device's member token stops working, the team leaves the device list, and the start page opens. | UC-02 A4 |
| Leave this team | A sheet with the same consequences as removal in T4, then confirmation. Every token of the member stops working, on every device. The team leaves this device's list, and the start page opens. | UC-20 A6 |

**States**

| State | What shows |
|---|---|
| This device has no team link | In place of the link: "This device has no team link. Copy it on another device, or ask a teammate." Admins also see "Make a new link" (UC-19 A1). |
| The saved link is old | The team's link was made after this device saved its link (`joinLinkChangedAt`). In place of the link: "The team link was changed. Ask a teammate for the new one." No copy of the old link is offered. Admins see "Make a new link" (UC-19 A3). |
| A member who is not an admin | "Make a new link" is not shown (UC-19 E1). |
| The name is taken | In the sheet, under the last name: "Payments already has a Teo Eterović." (UC-02 E2) |
| The picture is refused | In the sheet, under the picture: "This picture cannot be used. Choose a PNG, JPEG or WebP image." (UC-02 E3) |
| The only admin tries to leave while others are in the team | "You are the only admin. Name another admin first.", linking to T3 (UC-20 E1). |
| Leaving leaves a project with nobody who can review | The warning names the project. Leaving is allowed (UC-20 E2). |
| No working channel | A warning card: "Balto cannot reach you", linking to S2 (UC-02 E5). |

**Never**

- The member token, or the secret of a device link anywhere but in its own sheet. The device link is shown only to the member who made it.
- A team link that this device knows to be old (UC-19 A3).

## S3 API tokens

**Route:** `/settings/tokens` · **Use cases:** UC-23 · **Phase:** 0

**Purpose.** A member creates and revokes the secrets that let the extension and other applications act as them.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ API tokens                                                            [ Create token ]        │
│ A token lets an application call Balto as you. It can never do more than you can.             │
│ API description (OpenAPI) ↗                                                                   │
├────────────────────────┬────────────┬──────────┬───────────────────┬────────────┬─────────────┤
│ Name                   │ Rights     │ Created  │ Expires           │ Last used  │             │
├────────────────────────┼────────────┼──────────┼───────────────────┼────────────┼─────────────┤
│ Chrome on my laptop    │ Sync, Read │ 3 Nov    │ 1 Feb 2027        │ 3 min ago  │ [Revoke]    │
│ Agent plan script      │ Sync       │ 10 Nov   │ ⚠ 27 Nov, 5 days  │ yesterday  │ [Revoke]    │
│ Old desktop            │ Sync, Read │ 1 Aug    │ Expired 30 Oct    │ 29 Oct     │ [Remove]    │
└────────────────────────┴────────────┴──────────┴───────────────────┴────────────┴─────────────┘
 2 of 10 active tokens

Create token, step 1                              Create token, step 2: shown once
┌────────────────────────────────────────────────┐ ┌────────────────────────────────────────────┐
│ Create token                                   │ │ Copy your token now                        │
│ Name    [ Chrome on my laptop               ]  │ │ You will not see this again.               │
│ May do                                         │ │ ┌────────────────────────────────────────┐ │
│ ☑ Sync  Send MR observations, add projects,    │ │ │ balto_8f3k…………………………………………q2   [Copy] │ │
│         create and change review plans         │ │ └────────────────────────────────────────┘ │
│ ☑ Read  Read my queue, my MRs and the state    │ │ Paste it into the extension's settings,    │
│         of the team's MRs                      │ │ or use "Connect to Balto" in the extension │
│ Expires [ In 90 days ▾ ]  1 Feb 2027           │ │ and skip the copying.                      │
│ [ Cancel ]                       [ Create ]    │ │                              [ Done ]      │
└────────────────────────────────────────────────┘ └────────────────────────────────────────────┘
```

In Compact the list is cards with the same five facts and "Revoke". "Create token" sits above the list, and the Secret reveal fills the screen.

**Content.** The member's tokens: name, rights, created, expires, last used (UC-23 step 5). The count against the limit of ten.

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Create a token | UC-23 steps 1 to 3 | Name, rights, expiry: 30, 90 (default), 180 days or one year, the maximum. At least one right. |
| Copy the token | UC-23 step 3 | The [secret reveal](foundations.md#71-catalogue). Leaving before copying asks for confirmation. |
| Revoke | UC-23 step 5, E5 | A sheet: "The application using it stops working and shows Reconnect." |
| Connect the extension without copying | UC-23 A1 | A link to the extension's "Connect to Balto". The confirmation screen is A7 in [screens-access](screens-access.md). |
| Read the API description | UC-23 A2 | Opens the OpenAPI document. |

**States**

| State | What shows |
|---|---|
| Expires within seven days | The warn mark on the row and a line above the list: "Agent plan script expires in 5 days. Create a replacement." Also an inbox item (UC-23 A3). |
| Expired or revoked | The row stays for 30 days, marked, with "Remove". The extension shows "Reconnect" (UC-23 E1). |
| Ten active tokens | "Create token" is disabled: "You have 10 active tokens. Revoke one first." (UC-23 E6) |
| A token may have leaked | Under Revoke, a help line: "If it may have leaked, revoke it and ask an admin to set aside what it sent." The admin's part is in S5 (UC-23 E5). |
| No tokens | "No tokens yet. The extension needs one to report MRs." with "Create token". |

**Never.** A token's value after the reveal. Not in the list, not in a tooltip, not in an error message, not in the address (constitution article 15). The list shows no prefix beyond `balto_`.

## S4 General sparring partner

**Route:** `/settings/partner` · **Use cases:** UC-22 A11 · **Phase:** 1

**Purpose.** A member names one standing partner for the tickets they lead that have no review plan.

```text
Compact
┌──────────────────────────────────────┐
│ ‹ General sparring partner           │
│                                      │
│ Your tickets without a review plan   │
│ are reviewed by this person.         │
│ A review plan for a ticket always    │
│ wins.                                │
│                                      │
│ (A) Ana Kovač                        │
│ ✓ Accepted on 5 Nov                  │
│ Sparring partner on 1 ticket         │
│ [ Change ]          [ Remove ]       │
│                                      │
│ Use for                              │
│ ◉ All my tickets without a plan      │
│ ○ Only tickets where I choose        │
│   Sparring. Bug fixes go to the      │
│   next developer.                    │
└──────────────────────────────────────┘
```

**Content.** The partner as a [person chip](foundations.md#71-catalogue) with the state of the request, and the scope. The list to choose from is the members the API offers; it never includes the viewer.

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Name a partner | UC-22 A11 | A sheet says "Ana gets one request. She accepts once." |
| Narrow to tickets where I choose Sparring | UC-22 A11 | The radio group. |
| Change or remove | UC-22 A11 | Applies to MRs not yet under review. |

**States**

| State | What shows |
|---|---|
| Pending | "Asked on 21 Nov. Until Ana accepts, your MRs go to the next developer." |
| Declined | "Ana declined." and "Name someone else". |
| The partner is off | "Ana is off until Mon. The next developer stands in." |
| The partner left the team or shares no project with me | "Ana can no longer be your partner." and "Name someone else" (UC-22 E3). |
| Nobody else in my projects | "Nobody else is allocated to your projects." (UC-22 E5) |
| None set | "No general sparring partner. Your tickets without a plan go to the next developer." |

## S5 Team setup

**Route:** `/team/setup` · **Use cases:** UC-01, UC-18 step 5, UC-23 A4, E5, UC-21 A6, UC-14 A2, E1, UC-16 E2 · **Phase:** 0

**Purpose.** Where an admin names the team and connects it to its tools. Members see everything read only. It works the same on a phone. The team link is not here: every member copies it from Settings (S1), and an admin makes a new one there (UC-19).

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Team setup · Payments                                                                         │
├──────────────────┬────────────────────────────────────────────────────────────────────────────┤
│ Team name        │ Team name  [ Payments                           ]             [ Save ]     │
│ Addresses        ├────────────────────────────────────────────────────────────────────────────┤
│ AI reviewer      │ GitLab and Jira addresses                                                  │
│ Team tokens      │ GitLab  [ https://gitlab.company.com            ]  ✓ GitLab 18.5, seen by  │
│ Projects         │         Set by Teo on 3 Nov                           4 browsers           │
│ Privacy          │ Jira    [ https://dev.company.com/jira          ]  Not checked yet         │
│                  │         Optional. Ticket key prefixes [ PAY, INF ]                         │
│                  │         ☐ Prompt authors to add a Jira key                                 │
│                  │ ⓘ In the extension you can use "Take from current page" instead of typing. │
│                  │                                                               [ Save ]     │
│                  │ ┌────────────────────────────────────────────────────────────────────────┐ │
│                  │ │ Sam proposes https://gitlab.company.com as the GitLab address          │ │
│                  │ │ Until confirmed, extensions send nothing.     [ Confirm ]  [ Reject ]  │ │
│                  │ └────────────────────────────────────────────────────────────────────────┘ │
│                  ├────────────────────────────────────────────────────────────────────────────┤
│                  │ AI reviewer                                                                │
│                  │ GitLab account it posts from  [ @review-bot       ]           [ Save ]     │
│                  ├────────────────────────────────────────────────────────────────────────────┤
│                  │ Team tokens                                                                │
│                  │ Ana · Chrome on my laptop · Sync, Read · expires 1 Feb · used 3 min ago    │
│                  │                                  [ Revoke ]  [ Set aside what it sent… ]   │
│                  ├────────────────────────────────────────────────────────────────────────────┤
│                  │ Projects        Who may add a project   ◉ Any member  ○ Admins only        │
│                  │ Privacy         ☑ Hide MR titles in push notifications                     │
└──────────────────┴────────────────────────────────────────────────────────────────────────────┘

Compact
┌──────────────────────────────────────┐
│ ‹ Team setup · Payments              │
├──────────────────────────────────────┤
│ GitLab  https://gitlab.company.com   │
│ ✓ GitLab 18.5, seen by 4 browsers    │
│ Jira    https://dev.company.com/jira │
│ AI reviewer  @review-bot             │
├──────────────────────────────────────┤
│ Team link: in Settings            ›  │
├──────────────────────────────────────┤
│ 7 team tokens · any member may add a │
│ project · MR titles hidden in push   │
└──────────────────────────────────────┘
```

### Sections

| Section | Content | Actions and flows |
|---|---|---|
| **Team name** | The name members see on the start page, in the team switcher and on the join link's page | Change it (UC-18 step 2). Admins only. |
| **Addresses** | The GitLab and Jira base addresses, who set each and when, and what the extensions report about it: checked with the GitLab version, or not checked yet. Jira is optional. | Type an address and save (UC-01 A1). Confirm or reject a member's proposal (UC-01 A3). The ticket key prefixes the team uses (UC-14 E1) and the prompt for a missing key (UC-14 A2). "Take from current page" is in the extension ([extension](extension.md), X2). |
| **AI reviewer** | The GitLab account the AI reviewer posts from | Set or change it (UC-01 A4). Empty means the checks are the pipeline and the evidence block only (UC-16 A2). |
| **Team tokens** | Every member's tokens: member, name, rights, created, expires, last used. Never a value. | Revoke any token (UC-23 A4). Set aside everything a token sent after a moment (UC-23 E5). |
| **Projects** | Who may add a project | Any member, or admins only (UC-21 A6). |
| **Privacy** | Whether push notifications carry MR titles | Hide or show them (constitution article 12). |

**States**

| State | What shows |
|---|---|
| A malformed address, or one without `https://` | Field error: "Enter an address that starts with https://, without a page path." (UC-01 E4) |
| An `http://` address | A confirmation: "Tokens and MR titles would travel unprotected on this address." with "Use it anyway" (UC-01 E4) |
| The address turned out not to be GitLab | "Teo's extension reports that this address is not GitLab. Nothing is sent until you correct it." (UC-01 E5) |
| Changing a set address | A sheet: "Is this the same GitLab at a new address?" with "Yes, keep projects and history" and "No, it is another installation". Then: "Every member's extension will ask to allow the new address." (UC-01 A6) |
| No GitLab address yet | The section is first and open, with the note about "Take from current page". The other sections work. |
| Balto cannot tell the AI reviewer's comments apart | A warning in the section: "Balto cannot recognise the AI reviewer's comments. Check the account." (UC-16 E2) |
| A team name that is empty or longer than 100 characters | Field error: "Enter a team name of at most 100 characters." (UC-18 E1) |
| Setting aside a token's observations | A sheet asks for the moment and says: "Observations from this token after 20 Nov 14:00 are set aside. The affected timelines are rebuilt. This is recorded with your name." (UC-23 E5) |
| Member, not admin | Every section read only, without the team tokens of other members' devices beyond name and rights. |

**Note on the team link.** Balto keeps only a hash of the link's secret (constitution article 15), so the server cannot show the link again. Every device keeps the full link it received when it created or joined the team, and Settings (S1) shows that copy. A device that has none, or whose copy is old, says so (UC-19 A1, A3).

**Never.** A token value. Another team's name or data, even when it uses the same GitLab address (UC-01 E6; constitution article 15).

## S6 Working agreement

**Route:** `/team/agreement` · **Use cases:** UC-03 · **Phase:** 1

**Purpose.** The team's own promise, edited by an admin after the team agreed, previewed against real history before it is published.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Working agreement · version 3, published 3 Nov by Teo                  [ History ]            │
├──────────────────────────────────────────────────────────────┬────────────────────────────────┤
│ Response                                                     │ Preview against the last 30    │
│ Response target            [ 4 ] working hours               │ days                           │
│   More than 0.                                               │                                │
│ Escalation buffer          [ 2 ] working hours               │ 71% of reviews would have met  │
│   At most one week.                                          │ this target.                   │
│ Reminder cap per person    [ 3 ] a day                       │ Now: 86% with 4 h.             │
│                                                              │                                │
│ Review plans                                                 │ About 4 reminders a day would  │
│ Sparring partner on at most [ 2 ] tickets at once            │ have been sent.                │
│ Suggest a sparring partner above [ 400 ] changed lines       │ Now: about 3.                  │
│                                                              │                                │
│ Load                                                         │ Nobody would have been without │
│ Open reviews per person, at most [ 5 ]                       │ an eligible reviewer.          │
│ ☐ Open MRs awaiting review per author, at most [   ]         │                                │
│   A prompt, not a block. Untested on agentic teams.          │ Changes in this draft          │
│                                                              │ • Response target 4 h → 3 h    │
│ Times                                                        │ • Reminder cap 3 → 4           │
│ Daily digest at            [ 9:00 ]                          │                                │
│ Pre-weekend check at       [ 14:00 ] on the last working day │ [ Discard ]  [ Publish… ]      │
│                                                              │                                │
│ Per project                                                  │                                │
│ infra-modules: response target 8 h              [ Change ]   │                                │
│                                                              │                                │
│ Lanes and work types (Phase 3)                    [ Open › ] │                                │
└──────────────────────────────────────────────────────────────┴────────────────────────────────┘

Compact, as a member who is not an admin sees it. An admin sees the same rows as fields.
┌──────────────────────────────────────┐
│ ‹ Working agreement                  │
│ Version 3 · published 3 Nov by Teo   │
├──────────────────────────────────────┤
│ Response target      4 working hours │
│ Escalation buffer    2 working hours │
│ Reminder cap         3 a day         │
│ Sparring on at most  2 tickets       │
│ Suggest sparring above 400 lines     │
│ Open reviews, at most 5              │
│ Daily digest         9:00            │
│ Pre-weekend check    14:00           │
│ infra-modules target 8 working hours │
├──────────────────────────────────────┤
│ History                           ›  │
└──────────────────────────────────────┘
```

**Content**

| Value | Default | Flow |
|---|---|---|
| Response target | 4 working hours | UC-03 step 1 |
| Sparring partner on at most N tickets at once | 2, proposed | UC-03 step 1 |
| MR size above which Balto suggests a sparring partner | 400 changed lines, proposed | UC-03 step 1 |
| Escalation buffer after a missed target | 2 working hours | UC-03 step 1 |
| Reminder cap per person per day | 3 | UC-03 step 1 |
| Digest time, pre-weekend check time | Set by the team | UC-03 step 1 |
| Limit on open reviews per person | 5, proposed | UC-03 step 1 |
| Limit on open MRs awaiting review per author | Off | UC-03 A1 |
| Per-project response target | None | UC-03 A2. Edited here or in T6. |

- The allowed range of each value comes from the API and is shown under its field. The use cases fix two: a target above zero and a buffer of at most a week.
- The preview is computed by the server for the draft values and refreshes when a value changes (UC-03 step 2).
- "Who reviews" is not here. A line says: "Who reviews a ticket is the lead's choice, per ticket. Anyone is the default." with a link to review plans (UC-03, note after the main flow).

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Edit values as a draft | UC-03 step 1 | The draft is kept on the server for this admin until published or discarded. |
| Read the preview | UC-03 step 2 | |
| Publish | UC-03 step 3 | A sheet lists the changes and says: "All 5 members are told what changed. The new agreement applies to reviews requested from now." |
| Open the history | UC-03 step 4 | Versions with date, admin and changes. Each has "Before and after in Insights", which opens T7 with that version in Compare (UC-13 A5). |

**States**

| State | What shows |
|---|---|
| An invalid value | Field error with the allowed range: "The response target must be more than 0." (UC-03 E1) |
| The rules leave nobody eligible | Publish is disabled. The preview says which rule causes it: "With at most 0 open reviews per person, nobody can be assigned." (UC-03 E2) |
| No agreement published yet | "No working agreement yet. Reviewers are not named until one is published." (UC-05 precondition) with the defaults filled in as a first draft. |
| Too little history for a preview | "Not enough history for a preview yet: 12 reviews in the last 30 days." |
| Another admin has a draft | "Sam is editing a draft since 10:40." The screen is read only until it is published or discarded. |

**Never.** A setting that names a person, and any duration that is not in working hours (constitution article 7).

## S7 Lanes and work types

**Route:** `/team/lanes` · **Use cases:** UC-15, UC-17 A2, A3, E1, E3 · **Phase:** 3

**Purpose.** The part of the working agreement that decides how much human review an MR needs. An admin defines paths and work types. The team promotes a work type by publishing the agreement. Nothing on this screen acts alone.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Lanes and work types · part of the working agreement, version 5        [ Back to agreement ]  │
│ ⓘ Ask your auditor before using the Low lane. GitLab's approval rules must mirror the lanes:  │
│   GitLab is what enforces approvals.                                                          │
├──────────────────────────────────────────────┬────────────────────────────────────────────────┤
│ The gates, in order                          │ Sensitive paths                     [ Edit ]   │
│ 1 Sensitive   fails → Sensitive lane         │ auth/**  db/migrations/**  .gitlab-ci.yml      │
│ 2 Eligible    fails → Standard lane          │ infra/**                                       │
│ 3 Size        fails → Standard lane          │ Low-risk paths                      [ Edit ]   │
│ 4 Checks      fails → Standard lane          │ docs/**  **/*.md  locales/**                   │
│ 5 Track record fails → Standard lane         │ Size limit for the Low lane  [ 200 ] lines     │
│ A model can raise a lane, never lower one.   │                                                │
│ AI classifier: not connected                 │ Verification                                   │
│                                              │ Target [ 8 ] working hours                     │
├──────────────────────────────────────────────┴────────────────────────────────────────────────┤
│ Work types                                                              [ Add a work type ]   │
├───────────────────┬──────────────┬────────────┬───────────────────────────┬──────┬────────────┤
│ Work type         │ MR label     │ Agent      │ Track record              │ Cap  │ State      │
├───────────────────┼──────────────┼────────────┼───────────────────────────┼──────┼────────────┤
│ Dependency updates│ deps-update  │ @deps-bot  │ 74 days · 48 MRs · 0      │ 10   │ Promoted   │
│                   │              │            │ reverts · 4% changes req. │ a day│ Verify:    │
│                   │              │            │ Today 10 of 10 ⚠          │      │ every MR   │
│ Lint fixes        │ lint-fix     │ @lint-bot  │ 61 days · 33 MRs · 0      │ 10   │ Proposed   │
│                   │              │            │ reverts · 0% changes req. │ a day│ by Balto   │
│ Formatting        │ format       │ @fmt-bot   │ 120 days · 210 MRs · 0    │ 10   │ Promoted   │
│                   │              │            │ reverts                   │ a day│ Verify:    │
│                   │              │            │                           │      │ waived     │
│ Copy changes      │ copy         │ @copy-bot  │ 90 days · 40 MRs ·        │ 10   │ ⚠ Suspended│
│                   │              │            │ 1 revert on 12 Nov (!140) │ a day│ 12 Nov     │
│ Test scaffolds    │ test-scaffold│ @test-bot  │ 22 days · 9 MRs           │ —    │ Not        │
│                   │              │            │ Needs 60 days and 30 MRs  │      │ promoted   │
└───────────────────┴──────────────┴────────────┴───────────────────────────┴──────┴────────────┘
```

For members who are not admins the same content is read only. In Compact it stacks: the note, the gates, the paths, and work types as cards, with the same actions for admins.

**Content**

| Block | Shows | Flow |
|---|---|---|
| The gates | The five gates in order with what a failure means. Read only: the gates are rules, not settings. | UC-15 step 2 |
| Paths | Sensitive paths, the narrow set of low-risk paths, the size limit for the Low lane | UC-15 step 1 |
| Work types | Name, MR label, the agent account that may open its MRs, the track record computed by Balto, the daily cap with today's use, the state, and how its MRs are verified | UC-15 step 1, A3 to A5, E4; UC-17 A2, A3 |
| Verification | The verification target, proposed 8 working hours | UC-17 E1 |
| AI classifier | Whether one is connected, and the sentence that it can only raise a lane | UC-15 A6 |

The states of a work type:

| State | Meaning | What an admin can do |
|---|---|---|
| Not promoted | In the Standard lane, building a record. Shows what is still missing against the rule in the [workflow](../workflow.md#how-a-kind-of-agent-work-earns-the-low-lane-r5). | Edit label, account, cap |
| Proposed | The record meets the rule. Balto proposes it to the team (UC-15 A3). | "Include in the next agreement version" |
| Promoted | The team promoted it by publishing an agreement version. The row names the version. | "Withdraw in the next agreement version" |
| Suspended | A revert, a hotfix or a failed verification suspended the Low lane at once. Its open MRs are back in the Standard lane (UC-15 A4). | "Restore in the next agreement version", once the team decides |
| Paused | Three or more verifications are overdue, or nobody is eligible to verify (UC-17 E1, E3). Ends by itself when they are done. | Open the overdue verifications |

**Actions**

| Action | Flow | Notes |
|---|---|---|
| Edit paths and the size limit | UC-15 step 1 | Saved into the agreement's draft. |
| Add or edit a work type: label, agent account, daily cap | UC-15 step 1, A5, E4 | |
| Include a proposed work type in the next version | UC-15 A3 | Adds it to the draft. It takes effect only when the agreement is published in S6, with the sheet that tells all members. The promotion is recorded with the version, the admin and the track record at that moment. |
| Withdraw or restore a work type | UC-15 A4 | Also through the draft and a published version. |
| Set how a work type is verified: every MR, a share, or waived | UC-17 A2, A3 | "Waived" says: "These MRs are listed in Insights as merged without human review." Through the draft. |

**States**

| State | What shows |
|---|---|
| The daily cap is reached | "Today 10 of 10. Further MRs today go to the Standard lane." (UC-15 A5) |
| A label on an MR its agent account did not open | A line under the work type: "!152 carries the label but was opened by @teo. Ignored; the MR is Standard." (UC-15 E4) |
| The record no longer meets the rule | The work type cannot be included or restored: "Needs 60 days and 30 merged MRs with no revert. Has 22 days." The control is disabled with this reason. |
| Unpublished changes | A bar: "3 changes in the draft. They take effect when the agreement is published." with a link to S6. |
| The AI review is missing for an MR | Not shown here. The MR card says it cannot use the Low lane (UC-15 E3). |

**Never.** A switch that puts a work type in the Low lane by itself. Promotion happens only by publishing an agreement version, and only while the track record meets the rule (constitution article 22). No control here lets a model's verdict lower a lane (article 21). The track record is computed, never typed.

## S8 Attention

**Route:** `/team/attention` · **Use cases:** UC-04 A3, E5, UC-07 E2, UC-02 E5, UC-24 E2, and the flows in the table · **Phase:** 0, growing with each phase

**Purpose.** The things only an admin can fix, in one list, each with one action. The number in the sidebar next to "Team" is the number of open items. Members who are not admins see the list read only: none of it is private.

```text
Expanded
┌───────────────────────────────────────────────────────────────────────────────────────────────┐
│ Attention  6                                                                                  │
├───────────────────────────────────────────────────────────────────────────────────────────────┤
│ Merge requests                                                                                │
│ ⚠ Needs owner · !141 Bump protobuf · opened by @deps-bot, no assignee    [ Open in GitLab ↗ ] │
│ ⚠ Needs attention · !131 Retry failed webhooks · handed off twice        [ Open the MR card ] │
│ ⚠ Needs reviewer · !77 Terraform state split · nobody eligible, Ben is                        │
│   back Fri                                                               [ Open the MR card ] │
│ People                                                                                        │
│ ⚠ Mia Novak · GitLab user unknown · gets no reviews                      [ Enter username ]   │
│ ⚠ Ben Horvat · Unreachable · no working channel                          [ Open member ]      │
│ Data                                                                                          │
│ ⚠ The extension cannot read GitLab 18.6 · MR page reader · since 10:12   [ Details ]          │
│                                                                                               │
│ Nothing else needs you.                                                                       │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

In Compact the items are cards in the same groups, with the same actions.

**Content.** Each item has a kind, the thing it concerns, one sentence of why, since when, and one action. An item leaves the list when its cause is gone, not when someone looked at it.

| Group | Item | Flow | Action |
|---|---|---|---|
| Merge requests | **Needs owner**: an agent-authored MR with no assignee, or an MR whose author or lead was removed | UC-04 E5, UC-20 A5, UC-22 E6 | Open in GitLab, to set the assignee |
| | **Needs attention**: handed off twice, Balto stopped reassigning | UC-07 E2 | Open the MR card |
| | **Needs reviewer**, nobody eligible: with who is back first and when | UC-05 E1 | Open the MR card |
| | **Authors outside the team**: Balto cannot reach the author | UC-04 A3 | Go to the team link (S1) |
| | A work-type label that was ignored (Phase 3) | UC-15 E4 | Open the MR card |
| People | **Unreachable**: no working channel | UC-02 E5 | Open member (T4) |
| | **GitLab user unknown** | UC-19 E4, UC-05 E4 | Enter username (T4) |
| | Allocated to no project | UC-20 step 3 | Change projects (T4) |
| | An allocation to check: the member said they cannot approve there | UC-05 E3, UC-21 E2 | Confirm allocation, Remove allocation |
| Projects | Project not found in GitLab | UC-21 E4 | Open project (T6) |
| | Days on which a project has nobody eligible | UC-12 E1 | Open the team calendar (T2) |
| Data | Fewer than two connected extensions | Use cases, section 7 | See who is connected (T3) |
| | **Reader out of date**: the GitLab version, which reader, since when | UC-24 E2 | Details: what is affected, and "Update the extension" |
| | Balto cannot recognise the AI reviewer's comments | UC-16 E2 | Open team setup (S5) |
| Access | A GitLab or Jira address proposed by a member | UC-01 A3 | Confirm, Reject |

**Actions.** Only the ones in the table. Confirm, Reject and the allocation choice work in place. The others go to the screen that owns the fix.

**States**

| State | What shows |
|---|---|
| Nothing open | "Nothing needs an admin." |
| Member, not admin | The list without action buttons, and "Your admins: Sam, Teo". |
| Phase 0 | Only the kinds that exist in Phase 0: Needs owner, authors outside the team, GitLab user unknown, connected extensions, reader out of date, address proposals. |

**Never.** Why someone is unreachable beyond "no working channel", a member's time-off reason, or any speed number (constitution article 5). A token value in the details of any item (article 15).
