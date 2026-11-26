# Balto: UI and UX specification

**Status:** draft for team review · 22 November 2026 · access screens revised on 26 November 2026 for the self-hosted version (team links in place of sign-in)
**Read first:** [use cases](../use-cases.md) and [constitution](../constitution.md). The technical design is in [architecture](../architecture/README.md).

This specification describes every screen of the Balto application: what it shows, what a member can do on it, and how it behaves on a phone and on a computer. Each screen names the use cases it serves. Nothing here adds behaviour: where the design needs something the use cases do not have, it is listed in [section 5](#5-amendments-to-other-documents) as a proposed change to them.

## 1. What this specification assumes

These decisions were taken for this specification on 22 November 2026. They change the other documents and need the team's confirmation.

| Decision | Before | Now |
|---|---|---|
| **One web application** | A Flutter app for web, iOS and Android (D1) | One single-page application that runs in the browser on phones and computers, installable as a progressive web app. No native app. |
| **Browser push** | Native push through Firebase, with action buttons (D8) | Web Push in Chrome, Edge, Firefox and Safari. On an iPhone it needs Balto on the Home Screen. Safari shows no buttons on a notification. |
| **TypeScript** | Dart for the client | TypeScript, like the backend and the extension. The framework is React. |
| **The same on a phone and on a computer** | The use-case catalogue marked several screens view only on a phone | Every screen and every action works on both. Only the layout differs. The extension stays in Chrome on a computer. |

What the decision costs, and how the design answers it, is in [notifications](notifications.md).

## 2. Documents

| Document | What it holds |
|---|---|
| [Foundations](foundations.md) | Principles, platform baseline, layout, colour, type, motion, components, wording, accessibility, performance |
| [Navigation](navigation.md) | Destinations, routes, the shell at each width, panes and sheets, project filter, keys, links, offline and old data |
| [Notifications](notifications.md) | Installing and turning on push, every notification, the action screen, the inbox, badges |
| [Screens: access](screens-access.md) | The device's teams, create a team, join through the link, open on another device, first-run setup, connect the extension |
| [Screens: review](screens-review.md) | Home, MR card, action sheets, review session, review plans, verification |
| [Screens: team](screens-team.md) | Calendar, members, projects, Insights, settings, API tokens, team setup, working agreement, lanes, attention |
| [Extension](extension.md) | The popup, address setup and the Balto panel on GitLab's MR page |
| [Prototype](prototype/index.html) | A clickable HTML prototype of every screen, with made-up data |

### How a screen is specified

Every screen has the same parts:

| Part | Content |
|---|---|
| Header | ID, route, use cases, phase |
| Purpose | One or two sentences |
| Wireframes | Compact (phone) and Expanded (desktop), as text drawings |
| Content | What is shown and where it comes from |
| Actions | What the member can do, with the use-case flow |
| States | Only what differs from the [default states](foundations.md#9-states-every-screen-has) |
| Never | What the screen must not show, where a constitution rule applies |

The wireframes show structure and wording, not final pixels. Names in the wireframes are examples: Teo is the viewer, and Ana, Ben, Sam and Mia are teammates.

### The prototype

Open [prototype/index.html](prototype/index.html) in a browser. It is plain HTML, CSS and JavaScript in one folder, with no build step and no server. The folder also holds the Inter font file with its licence (SIL Open Font License), so the type shows without a network.

The dark bar at the top belongs to the prototype, not to the product. On a narrow window it folds behind "Controls".

| Control | What it does |
|---|---|
| Screen | Jumps to any screen by its ID from section 3 |
| Layout | "Phone" and "Tablet" show those layouts inside a desktop window. "Window" follows the window, so resizing it also works. |
| Theme | System, light or dark |
| Role | Member or admin |
| Data | Normal, empty, old (no browser has reported) or offline |
| Push in | Chrome shows buttons on a notification; Safari shows none |
| Notify | Sends a mock notification. Tapping it opens the action screen. |
| Reset | Puts the made-up data back |

- Actions work on the made-up data: commit, hand off, nudge, reassign, hand back, take, snooze, a review session, a review plan, away, tokens.
- Keys work as in [navigation](navigation.md#62-keys): `j`, `k`, `Enter`, `Esc`, `?`, and `Ctrl K` or `⌘ K`.
- To try it on a phone, serve the folder (for example `python3 -m http.server` inside it) and open the computer's address from the phone.
- Its rules are faked in `data.js` and `ui.js`. It is a design aid, to be thrown away when the app is built. It is not the start of `app/`.
- Home starts with the [Home overview](screens-review.md#home-overview): the day timeline and the two summary tiles. Its events are made up in `data.js`.
- Not built in the prototype: the top bar hiding on scroll, menus as popovers on desktop, and a row growing into its MR card.
- Where the prototype and a screen document differ, the document is right.

## 3. Screens

35 screens and one set of action sheets. The phase is the delivery phase from the [plan](../plan.md) in which the screen first ships.

### Access

| ID | Screen | Route | Use cases | Phase |
|---|---|---|---|---|
| A1 | Your teams on this device | `/start` | UC-27, UC-18 step 1, UC-23 A6 | 0 |
| A2 | Create a team | `/create-team` | UC-18, UC-19 step 1 | 0 |
| A3 | Join a team | `/join/{team}#{secret}` | UC-02 | 0 |
| A4 | Open on this device | `/device/{team}#{secret}` | UC-27 A1 | 0 |
| A5 | No longer used. It was "Waiting for approval"; there is no approval since 26 November 2026 | — | — | — |
| A6 | First-run setup | `/welcome` | UC-02 steps 5 to 7, UC-12, UC-23 | 0 for the extension step, 1 for the rest |
| A7 | Connect the extension | `/connect` | UC-23 A1 | 0 |

### Review

| ID | Screen | Route | Use cases | Phase |
|---|---|---|---|---|
| R1 | Home: Waiting on me | `/queue` | UC-06, UC-07, UC-17 | 1 |
| R2 | Home: My MRs | `/mine` | UC-08, UC-10, UC-11, UC-16, UC-26 | 0 read only and add by link, 1 with actions |
| R3 | MR card | `/mr/{id}` | UC-04, UC-06, UC-08, UC-14, UC-15, UC-16, UC-26 | 0 read only and steps by hand, 1 with actions |
| R4 | Action sheets | — | UC-06, UC-07, UC-08, UC-10, UC-16 A3 | 1 |
| R5 | Review session | `/session` | UC-06 A1 | 2 |
| R6 | Review plans | `/plans` | UC-22 | 1 |
| R7 | Review plan editor | `/plans/new`, `/plans/{id}/edit` | UC-22, UC-05 A9 | 1 |
| R8 | Review plan | `/plans/{id}` | UC-22 | 1 |
| R9 | Verification | part of R1 and R3 | UC-17 | 3 |

### Notifications

| ID | Screen | Route | Use cases | Phase |
|---|---|---|---|---|
| N1 | Action screen | `/act/{notification}` | The ladder, UC-07, UC-08, UC-22 | 1 |
| N2 | Inbox | `/inbox` | UC-02 A1, the ladder | 1 |
| N3 | Install and turn on push | `/settings/notifications` | UC-02 step 6, E4, E5 | 1 |

### Team

| ID | Screen | Route | Use cases | Phase |
|---|---|---|---|---|
| T1 | My calendar and availability | `/calendar` | UC-12 | 1 |
| T2 | Team calendar | `/calendar/team` | UC-12 step 6, A5 | 1 |
| T3 | Members | `/members` | UC-20 | 0 list, 1 full |
| T4 | Member | `/members/{id}` | UC-20, UC-20 A5 | 0 list, 1 full |
| T5 | Projects | `/projects` | UC-21 | 0 |
| T6 | Project | `/projects/{id}` | UC-21, UC-03 A2 | 0 |
| T7 | Insights: team | `/insights` | UC-13 | 0 baseline, 1 full |
| T8 | Slowest MRs | `/insights/slowest` | UC-13 step 2 | 0 |
| T9 | Insights: mine | `/insights/me` | UC-13 A1 | 1 |

### Settings and team administration

| ID | Screen | Route | Use cases | Phase |
|---|---|---|---|---|
| S1 | Profile | `/settings` | UC-02 A4, A7, UC-19, UC-20 A1, A6, UC-27 A1 | 0 |
| S2 | Notifications and devices | `/settings/notifications` | UC-02, UC-12 A4 | 1 |
| S3 | API tokens | `/settings/tokens` | UC-23 | 0 |
| S4 | General sparring partner | `/settings/partner` | UC-22 A11 | 1 |
| S5 | Team setup | `/team/setup` | UC-01, UC-18 step 5, UC-23 A4 | 0 |
| S6 | Working agreement | `/team/agreement` | UC-03 | 1 |
| S7 | Lanes and work types | `/team/lanes` | UC-15 | 3 |
| S8 | Attention | `/team/attention` | UC-04, UC-07 E2, UC-02 E5, UC-24 E2 | 0 |

### Browser extension

| ID | Surface | Where | Use cases | Phase |
|---|---|---|---|---|
| X1 | Popup | The extension's icon | UC-23, UC-24, UC-21 | 0 |
| X2 | Address setup | Popup and options page | UC-01 | 0 |
| X3 | Balto panel | GitLab's MR page | UC-25, UC-07 | 1 |

## 4. From use case to screen

Every use case with something to show maps to at least one screen. UC-04, UC-05, UC-09 and UC-24 are run by the scheduler or the extension; their effects are what the listed screens show.

| Use case | Screens |
|---|---|
| UC-01 Set the base addresses, import history | S5, X2, X1 (import), T7 (baseline) |
| UC-02 Join a team through its link | A3, A6, N3, S1, S2 |
| UC-03 Define the working agreement | S6 |
| UC-04 Track an MR and its holder | R1, R2, R3 (timeline, last seen), S8 |
| UC-05 Name the reviewer | R3 (reason line), N1, R2 ("Needs reviewer") |
| UC-06 Work the review queue | R1, R3, R5, R4 ("I reviewed it", "Take it", "Remind me at my desk") |
| UC-07 Acknowledge or hand off | R4 (Commit, Can't review, Snooze), N1, X3 |
| UC-08 See what blocks me and unblock it | R2, R3, R4 (Nudge, Reassign, Mark urgent) |
| UC-09 Escalate overdue reviews | N1, N2, R1 (highlight at 50%), the digest in N2 |
| UC-10 Hand an MR back | R2, R3, R4 (Hand back) |
| UC-11 Land an approved MR | R2, R3 |
| UC-12 Working days, time off, availability | T1, T2, the availability sheet in the shell |
| UC-13 Review team health | T7, T8, T9 |
| UC-14 Use Jira context | R1 (row), R3 (ticket block) |
| UC-15 Route by risk lane | S7, R3 (lane block) |
| UC-16 Answer the automated checks first | R2, R3 (checks block), R4 (Mark urgent) |
| UC-17 Verify a change after merge | R9, N1 |
| UC-18 Create a team | A1, A2 |
| UC-19 Share and rotate the join link | A2 (step 2), S1 (Team link) |
| UC-20 See and manage members | T3, T4, S1 (name and picture, leave) |
| UC-21 Manage projects | T5, T6, the project filter |
| UC-22 Choose who reviews a ticket | R6, R7, R8, S4, N1, X3 |
| UC-23 API tokens | S3, A7, S5 (team tokens), X1 |
| UC-24 Keep MRs up to date from the browser | X1, the last-seen stamp, the banners |
| UC-25 Start the review from the GitLab page | X3 |
| UC-26 Add an MR and record its steps by hand | R2 (Add a merge request), R3 (Recorded by hand) |

## 5. Amendments to other documents

The decisions in section 1 contradict parts of the other documents. The changes below were made in the same pass and are marked **Proposed** where they stand. The constitution is not changed here: it has its own amendment process.

| Document | Change |
|---|---|
| [Architecture decisions](../architecture/README.md) | D1: one web application in TypeScript, installable. D8: Web Push in place of Firebase. D10: both clients generated in TypeScript. The options table is reordered. |
| [C1](../architecture/c1-system-context.md), [C2](../architecture/c2-containers.md), [C3](../architecture/c3-components.md), [C4](../architecture/c4-code.md) | One web app container in place of web and mobile. A Web Push adapter. A service worker in the client's platform layer. The `app/` folder in TypeScript. A device is a browser registration. |
| [Use cases](../use-cases.md) | UC-06 step 2 no longer says the MR card shows the description, which contradicted constitution article 12. The push services actor. UC-02: push in the browser, installing on a phone, the sign-in link on a phone, a test notification (A5 and A6). UC-19 A5. Section 5: actions one tap away, and what "cleared on all devices" means on the web. Section 6 and the catalogue: one application at two sizes, with no screen that is view only on a phone. |
| [Plan](../plan.md) | Phase 1 and packages P0.7 and P1.8. Section 4. The distribution risk becomes an installation risk. Assumptions 2 and 7. Open decisions 4 and 5. |
| [Mission](../mission.md), [docs README](../README.md), [AGENTS.md](../../AGENTS.md) | Where they name Flutter, iOS and Android. |
| [Use cases](../use-cases.md) and the app API | **Not changed. Proposed** for the [Home overview](screens-review.md#home-overview). UC-06 and UC-08 say which MRs the two lists hold, not that the day's events are shown on a timeline. Proposed text for UC-06, step 1: "Balto also shows today's events of these MRs on the member's working hours: when a response target falls due, when a snooze ends, when a commitment is due." The app API would return today's working hours, the current moment, and each event with its MR and its moment. The client cannot work these out, because only the server knows working hours, time off and holidays. |
| [Constitution](../constitution.md) | **Not changed.** Article 13 names "Web, iOS and Android". Proposed text: "Balto is one web application for phones and computers, built from one client codebase that calls one API." Adopting it needs an MR approved by two team members. |
| [how-balto-works.svg](../how-balto-works.svg), [balto-for-management.svg](../balto-for-management.svg) | **Not changed.** Both still say "web, iOS and Android". The management graphic also says Balto "connects to GitLab and Jira", which was already wrong. Both need redrawing. |

## 6. Questions for the team

| # | Question | What the specification assumes |
|---|---|---|
| 1 | Is the daily digest pushed? | No. It is an inbox item, and from Phase 2 a chat post, so it does not use the daily cap. |
| 2 | Which iOS version is the floor? Push on the Home Screen exists from iOS 16.4; notifications that need no running code exist from 18.4. | 18.4. |
| 3 | What does Home show in Phase 0, before reviewers are named? | The team's open MRs with holder, time held and last seen, without actions. |
| 4 | Is a test notification acceptable as a new, small behaviour? It is the only way a member can check that push works on a device. | Yes. Added as UC-02 A6. |
| 5 | Which framework? | React, chosen on 22 November 2026. The specification stays written against the web platform. The build tool and libraries are open, see open decision 5 in the plan. |
| 6 | May the app be installed from a public address on personal phones, or only on managed devices? | Any device that can reach Balto's address and has opened the team link, or a device link from another of the member's devices. Since 26 November 2026 Balto runs on the company's own server, so which devices can reach it is the operator's choice. |
| 7 | UC-01 A6 says what happens when a changed GitLab address is the same installation. What happens when the admin answers that it is a different one? | Not specified. The sheet in [extension](extension.md), X2, cannot be finished until the use case says. |
| 8 | The device table in [C4](../architecture/c4-code.md) was added with this change. Are its columns right? | Label, push endpoint, push keys, push state, last used. |
| 9 | Is the Home overview wanted, with the addition to the API it needs? | Yes. It is in the prototype and specified in [screens-review](screens-review.md#home-overview), marked proposed. |
| 10 | Avatars now have one of five tints per member instead of a neutral one. Is that acceptable? | Yes. No tint is red and none carries a meaning ([foundations](foundations.md#10-illustration-and-icons)). |
