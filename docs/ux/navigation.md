# Navigation and app shell

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [foundations](foundations.md)

This document describes how the app is organised: the destinations, the routes, the shell at each width, how panes and sheets behave, the project filter, the keyboard, deep links, and what the app does when it is offline or its data is old.

## 1. Destinations

```mermaid
flowchart TB
    entry["Sign in, create a team, join<br/>(A1 to A7)"]
    home["Home<br/>Waiting on me · My MRs<br/>(R1, R2)"]
    card["MR card<br/>(R3)"]
    session["Review session<br/>(R5)"]
    plans["Review plans<br/>(R6 to R8)"]
    cal["Calendar<br/>Mine · Team<br/>(T1, T2)"]
    members["Members<br/>(T3, T4)"]
    projects["Projects<br/>(T5, T6)"]
    insights["Insights<br/>Team · Mine<br/>(T7 to T9)"]
    inbox["Inbox<br/>(N2)"]
    act["Action screen<br/>(N1)"]
    settings["Settings<br/>(S1 to S4)"]
    team["Team<br/>Setup · Agreement · Lanes · Attention<br/>(S5 to S8)"]
    push(["Push notification"])
    gitlab(["GitLab"])

    entry --> home
    home --> card
    home --> session
    session --> card
    plans --> card
    inbox --> act
    push --> act
    act --> card
    card --> gitlab
    insights --> card
    members --> cal
    home --- plans
    home --- cal
    home --- members
    home --- projects
    home --- insights
    home --- inbox
    home --- settings
    home --- team
```

The app has one home and seven other destinations. "Team" is visible to every member and editable by admins.

## 2. Routes

Every screen has an address, so that a link in chat, a notification or the extension can open it, and so that Back and Reload work.

| Route | Screen | ID | Notes |
|---|---|---|---|
| `/signin` | Sign in | A1 | Also the landing page for signed-out visitors |
| `/signin/sent` | Check your inbox | A2 | Shown after "Email me a sign-in link". The emailed link opens `/signin/link?p=…&i=…` and continues without typing. With "Continue with Google" or "Continue with Microsoft" this screen is skipped. |
| `/signin/code` | Enter your code | A2b | Shown after "Email me a code" (UC-02 A8). Six digits sign the person in on this device. |
| `/create-team` | Create a team | A3 | |
| `/join/{invite}` | Join a team | A4 | The invite link |
| `/join/waiting` | Waiting for approval | A5 | |
| `/welcome` | First-run setup | A6 | Working hours, notifications, extension |
| `/connect` | Connect the extension | A7 | Opened by the extension (UC-23 A1) |
| `/queue` | Home, "Waiting on me" | R1 | `/` redirects here |
| `/mine` | Home, "My MRs" | R2 | Same screen as `/queue` in Expanded and Wide |
| `/all` | Home, "All merge requests" | R2 as in Phase 0 | Every open MR of the team, with "Add a merge request" and what is missing before MRs can appear |
| `/mr/{id}` | MR card | R3 | A pane beside the list in Expanded and Wide |
| `/session` | Review session | R5 | |
| `/plans`, `/plans/sparring` | Review plans: "I lead" and "I spar on" | R6 | |
| `/plans/new`, `/plans/{id}/edit` | Review plan editor | R7 | |
| `/plans/{id}` | Review plan | R8 | |
| `/act/{notification}` | Action screen | N1 | Opened by a push notification |
| `/inbox` | Inbox | N2 | |
| `/settings/notifications` | Notifications and devices | N3, S2 | Holds the install and enable-push guide |
| `/calendar` | My calendar | T1 | |
| `/calendar/team` | Team calendar | T2 | |
| `/members` | Members | T3 | |
| `/members/{id}` | Member | T4 | |
| `/projects` | Projects | T5 | |
| `/projects/{id}` | Project | T6 | |
| `/insights` | Insights, team | T7 | |
| `/insights/slowest` | Slowest MRs | T8 | |
| `/insights/me` | Insights, mine | T9 | Private |
| `/settings` | Settings: profile | S1 | |
| `/settings/tokens` | API tokens | S3 | |
| `/settings/partner` | General sparring partner | S4 | |
| `/team/setup` | Team setup | S5 | |
| `/team/agreement` | Working agreement | S6 | |
| `/team/lanes` | Lanes and work types | S7 | Phase 3 |
| `/team/attention` | Attention | S8 | |

Rules for routes:

- **State that a link should carry is in the address:** the open MR, the selected tab, the project filter (`?projects=`), a chart's period. State that should not travel, such as scroll position, is restored from history.
- **A sheet has no route of its own**, except through `/act/…`, which opens the same content as a full screen.
- **An address the member may not open** (another team's MR, an admin page for a non-admin) shows "You do not have access to this" with a link home. It does not say whether the thing exists.
- **A signed-out visitor** to any route is taken to `/signin` and returned to the route after signing in.

## 3. The shell

### 3.1 Compact: phone

```text
┌──────────────────────────────────────┐
│ ◖ Home        ⌕ [All projects ▾] (T) │  top bar: title, search, project filter, me
├──────────────────────────────────────┤
│ ⓘ Offline. Showing 10:42.     Retry  │  banner, only when needed
├──────────────────────────────────────┤
│                                      │
│              content                 │
│                                      │
├──────────────────────────────────────┤
│  ⌂       ⚑        ▦       ✉      ⋯  │
│ Home   Plans  Calendar  Inbox  More  │  bottom bar, above the safe area
└──────────────────────────────────────┘
```

- **Bottom bar:** Home, Plans, Calendar, Inbox, More. The Inbox carries the only badge: the number of unread notifications. The active destination has a pill behind its icon and a stronger label. The bar is translucent and content scrolls under it ([foundations](foundations.md#33-elevation)).
- **Search** in the top bar opens the command palette (section 6.1) from every screen.
- **More** lists Members, Projects, Insights, Team and Settings as a plain page.
- **The avatar** in the top bar opens the availability sheet ([screens-team](screens-team.md), T1): Available, At capacity, "Away until". One tap from any screen (UC-12 A2).
- **A detail screen** (MR card, a member, a plan) replaces the list. The top bar shows a Back arrow and the bottom bar stays. On the MR card the top bar names the MR ("payments-api · !131") in place of the title, and search and the filter give way.
- **On the MR card** the action bar is pinned above the bottom bar with the next action and More. The other actions are in the More sheet.
- **Flows** (sign-in, first-run setup, the action screen, the review session) hide the bottom bar and show a Close or Back control only.
- The top bar hides on scroll down and returns on scroll up. The bottom bar stays.

### 3.2 Medium: tablet and narrow windows

The bottom bar becomes a rail on the left, 84 px wide, with the same five destinations plus Members and Insights, since there is room. Each has its icon over a short label, and the active one has a pill behind the icon. From 840 px a list and its detail sit side by side.

### 3.3 Expanded and Wide: desktop

```text
┌──────────────┬─────────────────────────────────────────────────┬──────────────────────────────┐
│ ◖ Balto    ◧ │ ⓘ banner, only when needed                      │                              │
│ [⌕ Search ⌘K]├─────────────────────────────────────────────────┤  MR card pane                │
│              │ Today: the day timeline                         │  (R3)                        │
│ ⌂ Home     3 ├────────────────────────┬────────────────────────┤                              │
│ ⚑ Plans      │ 3  Waiting on me       │ 5  My MRs              │  opens when a row is         │
│ ▦ Calendar   │                        │                        │  selected, closes with Esc   │
│ ☺ Members    │  rows                  │  rows                  │                              │
│ ▤ Projects   │                        │                        │                              │
│ ◔ Insights   │                        │                        │                              │
│ ──────────── │                        │                        │                              │
│ ⚙ Team     2 │                        │                        │                              │
│              │                        │                        │                              │
│ [All proj. ▾]│                        │                        │                              │
│ ✉ Inbox    2 │                        │                        │                              │
│ (T) Teo      │                        │                        │                              │
│  Available ▾ │                        │                        │                              │
└──────────────┴────────────────────────┴────────────────────────┴──────────────────────────────┘
```

- **Sidebar, 240 px.** It sits on the page background, with no border. On top, the logo and a field "Search or jump to…" that opens the command palette. Then the destinations. The active one is a raised surface. At the bottom: the project filter, the Inbox, and the member with their availability. Settings opens from the member's menu.
- **Counts in the sidebar:** Home shows how many MRs wait on me. Team shows how many items need an admin, for admins only. Nothing else is counted.
- **Expanded (1024 to 1439 px):** the two Home columns share the content area, and the MR card opens as a 480 px pane that overlays the right column.
- **Wide (1440 px and above):** three panes side by side, as drawn.
- The sidebar can be collapsed to the rail of section 3.2 with the control beside the logo. The choice is remembered on the device.
- **Home** starts with its overview: the day timeline across both columns, then one summary tile above each list ([screens-review](screens-review.md#home-overview)).
- **Surfaces.** Lists are cards on the page background. The MR card pane is a raised, rounded surface.
- Other destinations use the content area as one page (Insights, Calendar) or as list and detail (Members, Projects, Plans).

## 4. Panes, sheets and focus

| Situation | Compact | Expanded and Wide |
|---|---|---|
| Open an MR from a list | The card replaces the list. Back returns to the same scroll position. | The card opens in the right pane. The row stays selected. |
| Move to the next MR | Back, then tap. Or "Next" at the foot of the card. | `j` and `k` move the selection and the card follows. |
| An action that needs a choice | A bottom sheet | A dialog, at most 480 px wide |
| A flow of several steps | Full screen, with a step indicator | A centred column, 480 px wide, with the same steps |
| A menu | A bottom sheet with the items as a list | A popover at the control |

- Selecting a row changes the address to `/mr/{id}`. Back closes the card.
- The MR card pane has its own scroll. The lists keep theirs.
- After an action removes a row from a list (handed off, reviewed), focus moves to the next row, and the card pane shows that MR. With no next row, the pane shows the empty state of the list.

## 5. The project filter

One filter for the whole app (UC-21, step 3). It applies to Home, the review session, Members, Calendar and Insights.

```text
┌───────────────────────────┐
│ Projects                  │
│ ☑ All my projects         │
│ ───────────────────────── │
│ ☑ payments-api            │
│ ☑ payments-web            │
│ ☐ infra-modules           │
│ ───────────────────────── │
│ Other team projects       │
│ ☐ archive-exports         │
└───────────────────────────┘
```

- The default is all the projects the member is allocated to.
- The choice is kept on the device and written into the address, so a shared link shows the same projects.
- When the filter hides something that waits on the member, the control says so: "payments-api · 2 more waiting elsewhere".
- Notifications ignore the filter. It changes what is shown, not what the member is responsible for.

## 6. Search, command palette and keys

### 6.1 Command palette

`Ctrl K` or `⌘ K` opens it on desktop, and so does the search field in the sidebar. On a phone it opens from the search icon in the top bar.

```text
┌──────────────────────────────────────────────────────┐
│ ⌕ !131, PAY-123, a title, or a command               │
├──────────────────────────────────────────────────────┤
│ Merge requests                                       │
│   !131 Retry failed webhooks · Ana holds · 35 min    │
│   !128 Split the ledger writer · You hold            │
│ Go to                                                │
│   Calendar · Members · Insights · API tokens         │
│ Do                                                   │
│   Set me away until…                                 │
│   New review plan                                    │
└──────────────────────────────────────────────────────┘
```

- It finds the team's MRs by reference, Jira key or title, and jumps to a screen.
- The commands under "Do" are the ones the API allows for this member right now.
- It is a view of data the app already shows. It adds no behaviour of its own.

### 6.2 Keys

Single-key shortcuts work only while a list or the MR card has focus, never in a field. A member can turn them off in Settings. `?` shows this table.

| Key | Action |
|---|---|
| `j` / `k`, or arrow keys | Next and previous row |
| `Enter` | Open the MR card |
| `o` | Open the MR in GitLab |
| `c` | Commit to a time |
| `x` | Can't review |
| `n` | Nudge |
| `r` | Reassign |
| `b` | Hand back |
| `u` | Mark urgent |
| `s` | Start or end a review session |
| `g` then `h`, `p`, `c`, `m`, `i` | Go to Home, Plans, Calendar, Members, Insights |
| `/` | Focus the filter of the current list |
| `Esc` | Close the sheet, then the card pane |
| `?` | Show the keys |

A key for an action that is not allowed does nothing except announce the API's reason.

## 7. Links in and out

| Link | Opens | Notes |
|---|---|---|
| Invite link | `/join/{invite}` | Shows the team's name before anything is typed (UC-19) |
| Sign-in link from the email | `/signin/link?p=…&i=…` | Signs in the browser that opens it. The link is sent by Firebase Authentication and carries what the person was doing (`p`: sign in, create a team or join) and the invite (`i`). In another browser than the one that asked, it first asks for the address. On an iPhone this is Safari, not the installed app: see [notifications](notifications.md), section 3.4. |
| A push notification | `/act/{notification}` | The action screen |
| "Connect to Balto" in the extension | `/connect` | Confirms and hands a token to the extension (UC-23 A1) |
| The panel on a GitLab page | `/mr/{id}` | "Open in Balto" |
| The chat announcement (Phase 2) | `/mr/{id}` | |
| "Review in GitLab", "Merge in GitLab" | The MR in GitLab | A new tab on desktop. On a phone, the browser. |
| A Jira key | The ticket in Jira | A new tab |

**When GitLab cannot be reached from the device** (UC-06 E1): the app cannot test this before the member taps. So after a link to GitLab was opened, the MR card shows "Could not open GitLab?" with "Remind me at my desk". The link itself is never blocked.

**An installed app keeps its own links.** With the app installed on Android and desktop, links to Balto's address open in the app window.

## 8. Live updates, offline and old data

| Condition | What the member sees | What works |
|---|---|---|
| Connected | Rows change in place as updates arrive (foundations, section 6) | Everything |
| The live stream dropped | Nothing at first. The app reconnects by itself, with growing pauses. | Everything. Lists refresh on reconnect. |
| Offline for more than 10 seconds | The Offline banner, with the time of the data | Reading. Actions are disabled with "You are offline". |
| Back online | The banner goes. Lists refresh. A toast only when something that waits on the member changed. | Everything |
| No browser has reported for 30 minutes in working hours | The Stale data banner. Rows show their last-seen stamps. | Everything. Reminders are held by the server. |
| The session expired | The sign-in screen, then back to the same route | — |
| A new version of the app is cached | The Update banner. The app never reloads by itself. | Everything |

- The app keeps the last-known lists and the MR cards the member opened, for reading offline.
- **No action is queued offline.** An action taken on old data could reassign an MR that was already approved, so the app asks the member to retry when it is connected. This follows constitution article 10.
- A failed poll, for example during a cold start ([C2](../architecture/c2-containers.md#rules-that-follow-from-the-host)), is retried without showing a banner. The offline banner appears only when polls keep failing.

## 9. Roles and screen size

| Who | Sees | Can change |
|---|---|---|
| Member | Every destination. Team pages read-only. | Own profile, calendar, tokens, review plans they lead |
| Admin | The same, plus "Attention" counts and admin actions in Members, Projects and Team | Team setup, agreement, lanes, members, projects, holidays |
| Not yet approved (UC-19 A1) | Only "Waiting for approval" | Nothing |

**Every screen and every action works at every width.** A phone gets the same content and the same actions as a computer, laid out for its width: tables become cards, side-by-side panes stack, and charts sit under each other. Nothing is view only because of the screen size. What a member may change depends on their role alone.

Two things are tied to a computer for a technical reason, not by choice:

| What | Why |
|---|---|
| "Take from current page", the history import, and the Balto panel on GitLab's pages | The browser extension runs in Chrome on a computer ([extension](extension.md)). The base addresses can still be typed in team setup on any device. |
| Opening an MR in GitLab | The company's GitLab may not be reachable from a phone without VPN (section 7). |

## 10. Back, reload and history

- Back always goes to the previous screen the member saw, never out of the app while there is history.
- Reload shows the same screen, pane and filter.
- A flow that created something (a team, a token, a review plan) replaces its history entry on completion, so Back does not return to a filled form.
- Closing the installed app and opening it again returns to Home, not to the last screen. A notification opens its action screen.
