# UX foundations

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [navigation](navigation.md), [constitution](../constitution.md)

This document holds what every screen shares: the principles, the platform baseline, layout, colour, type, motion, the components, the wording and the accessibility rules. A screen specification names components from here and does not redefine them.

The tokens are CSS custom properties. The Balto app and the browser extension's popup and panel use the same file of tokens, so the panel on a GitLab page looks like the app.

## 1. Principles

Each principle names the rule it comes from. When a design idea conflicts with one, the principle wins.

| # | Principle | What it means on screen | Source |
|---|---|---|---|
| P1 | **Whose move is it?** | Every MR, wherever it appears, shows its holder first. A screen never shows an MR without one, and "nobody" is shown as a problem with an action. | Constitution article 1 |
| P2 | **One next action** | Every MR row carries exactly one primary action, chosen by the API. Other actions sit behind "More". | UC-08 |
| P3 | **Calm** | No counters that grow for the sake of it, no red dashboards, no sound, no animation that asks for attention. The only badge is the number of things waiting on me. | Constitution articles 2 and 3 |
| P4 | **Honest about freshness** | Every MR shows when it was last seen once that is more than 30 minutes ago. A held reminder is shown as held. Old data is never styled as current. | Constitution article 10 |
| P5 | **Working hours everywhere** | Every duration is in working hours and says so the first time it appears on a screen. | Constitution article 7 |
| P6 | **Private stays private** | The personal view is marked "Only you see this". No screen places two people's speed side by side. Time off shows dates, never a reason. | Constitution article 5 |
| P7 | **Speed is never alone** | A speed number is drawn in the same frame as its health check. The chart component cannot render one without the other. | Constitution article 6 |
| P8 | **The app decides nothing** | The app shows the actions the API allows and the reason when one is not allowed. It does not compute a holder, a clock or an eligible person. | Constitution article 13 |
| P9 | **Seconds on a phone, keys on a desktop** | Every notification leads to its action in one tap. Every row action on desktop has a key. | Plan section 4 |
| P10 | **GitLab does the reviewing** | Balto links to GitLab for diffs, approvals and merges. No screen offers "Approve" or "Merge" as a Balto action. | Constitution article 4 |
| P11 | **Findings stay with the author** | A reviewer sees AI findings as counts. No reviewer screen expands them. | Constitution article 20 |
| P12 | **Accessible by default** | WCAG 2.2 level AA is the floor, not a later pass. | Section 11 |

## 2. Platform baseline

Balto is one single-page application written in TypeScript with React. It is installable (a progressive web app) and runs in the browser on phones, tablets and computers. There is no native app.

| Topic | Decision |
|---|---|
| Browsers | The current and previous major version of Chrome, Edge, Safari and Firefox on desktop; Chrome on Android; Safari on iOS and iPadOS 18.4 or later. |
| Installed | Optional on desktop and Android. Needed on iPhone and iPad for push ([notifications](notifications.md), section 3). |
| Framework | React. The build tool and the libraries around it are open. This specification is written against the web platform: HTML, CSS and TypeScript. |
| Rendering | Client-rendered. The app shell and the last-known data are cached by a service worker, so the app opens without a network. |
| Data | The generated API client, polling "changes since" every 20 seconds while a screen is visible. |

Web platform features the design relies on, and what happens without them:

| Feature | Used for | Without it |
|---|---|---|
| Container queries | Layout by the width of the pane, not of the device | Media queries on the window |
| View transitions | A row growing into its MR card, pane changes | The change is instant |
| `<dialog>` and the Popover API | Sheets, menus, the command palette | Required. All supported browsers have them. |
| `dvh` units and safe-area insets | Bottom bar and sheets on phones with a home indicator | Required |
| Web Push and a service worker | Notifications | In-app inbox only |
| Badging API | The number waiting on me, on the app icon | No badge. The tab title carries the count. |
| Web Share API | Sharing the team link from a phone | Copy to clipboard |
| `prefers-color-scheme`, `prefers-reduced-motion`, `prefers-contrast` | Dark theme, reduced motion, stronger borders | The light theme with standard motion |

## 3. Layout

### 3.1 Width classes

The app content area decides the layout. A narrow browser window on a large monitor gets the phone layout, and that is correct.

| Class | Content width | Navigation | Panes |
|---|---|---|---|
| **Compact** | under 600 px | Bottom bar, five destinations | One. Detail replaces the list. Actions open as bottom sheets. |
| **Medium** | 600 to 1023 px | Rail on the left, icons with labels | One, or list and detail side by side from 840 px |
| **Expanded** | 1024 to 1439 px | Sidebar, 240 px | Two: lists, and the MR card as a pane on the right |
| **Wide** | 1440 px and above | Sidebar, 240 px | Three: "Waiting on me", "My MRs", and the MR card |

The wireframes in the screen documents show Compact and Expanded. Medium and Wide follow from the rules above.

### 3.2 Spacing and size

| Token | Value | Use |
|---|---|---|
| `--space-1` | 4 px | Between an icon and its label |
| `--space-2` | 8 px | Inside chips, between related items |
| `--space-3` | 12 px | Row padding, compact |
| `--space-4` | 16 px | Page gutter on a phone, card padding |
| `--space-6` | 24 px | Between groups, page gutter on desktop |
| `--space-8` | 32 px | Between sections |
| `--space-12` | 48 px | Above a page title on desktop |
| `--radius-control` | 10 px | Buttons, inputs, navigation items |
| `--radius-card` | 16 px | Cards, grouped lists, panes, menus |
| `--radius-sheet` | 24 px | Top corners of bottom sheets, dialogs |
| `--radius-full` | 999 px | Avatars, status dots, pills |

- **Touch targets** are at least 44 by 44 px in Compact and Medium. In Expanded and Wide a pointer target is at least 32 px high, and never under 24 by 24 px.
- **Reading width.** Text blocks stop at 68 characters. Forms stop at 480 px.
- **Row height.** An MR row is three lines in Compact and two in Expanded.
- **Safe areas.** The bottom bar, bottom sheets and the action screen add `env(safe-area-inset-bottom)`.
- **Zoom.** Every screen works at 200% zoom and at 320 px width without sideways scrolling, except wide tables, which scroll inside their own frame.

### 3.3 Elevation

| Level | Use | Light | Dark |
|---|---|---|---|
| 0 | Page, sidebar | `--color-bg` | `--color-bg` |
| 1 | Cards, grouped lists, tiles | `--color-surface`, a 1 px border and `--shadow-1` | `--color-surface`, a 1 px border and a faint highlight on the top edge |
| 2 | Menus, popovers, the MR card pane | `--shadow-2` | `--color-surface-raised` and a deeper shadow |
| 3 | Sheets, dialogs, the command palette | `--shadow-3` over a 40% scrim | `--color-surface-raised` over a 60% scrim |

- **Surfaces are told apart by tone first.** A card is lighter than the page in both themes. Borders are hairlines, and shadows stay soft.
- **Two bars are translucent:** the bottom bar, and the action bar of the MR card on a phone. They use `--bar-bg` with a background blur, so content scrolls under them. They are solid when the browser has no background blur, and with `prefers-reduced-transparency: reduce` or `prefers-contrast: more`.

## 4. Colour

The palette comes from the logo and the existing graphics: indigo `#4F46E5`, amber `#F2A53A`, warm ink `#1A1A17`, cream `#FFF3D6` and the coral `#FF9E8F`.

### 4.1 Tokens

| Token | Light | Dark | Use |
|---|---|---|---|
| `--color-bg` | `#F6F4EF` | `#11110F` | Page background, sidebar |
| `--color-surface` | `#FFFFFF` | `#1B1B18` | Cards, grouped lists, panes |
| `--color-surface-sunken` | `#EFECE5` | `#141412` | Wells inside a surface, code |
| `--color-surface-raised` | `#FFFFFF` | `#252521` | Menus, sheets |
| `--color-fill` | `#ECE9E1` | `#2A2A26` | Tonal buttons, the segmented control's track, the timeline track, labels |
| `--color-fill-hover` | `#E3DFD5` | `#34342F` | A tonal control under the pointer |
| `--color-thumb` | `#FFFFFF` | `#45453F` | The selected segment of a segmented control. Lighter than its track in both themes. |
| `--color-border` | `#E6E2D9` | `#302F2B` | Dividers, card borders |
| `--color-border-strong` | `#8C877C` | `#7D796F` | Input borders, focus-adjacent outlines |
| `--color-text` | `#1A1A17` | `#F2F0EA` | Body text |
| `--color-text-muted` | `#5C584F` | `#B5B1A6` | Secondary text, meta lines |
| `--color-primary` | `#4F46E5` | `#A9A4FF` | Filled buttons, links, selection |
| `--color-primary-hover` | `#4338CA` | `#BDB9FF` | A filled button under the pointer |
| `--color-on-primary` | `#FFFFFF` | `#15142B` | Text on primary |
| `--color-primary-soft` | `#ECEBFF` | `#28264D` | Selected row, commitment chip, the active navigation pill |
| `--color-primary-soft-text` | `#4338CA` | `#C7C4FF` | Text on primary-soft |
| `--color-warn-bg` | `#FFF1CF` | `#3A2E12` | Half of the target used, warnings |
| `--color-warn-text` | `#7A4E00` | `#F2C46B` | Text and icon on warn |
| `--color-warn-fill` | `#D4941A` | `#E0AE3C` | The "half used" part of a summary bar, the "At capacity" dot. Never behind text. |
| `--color-late-bg` | `#FDE9E6` | `#3D1C18` | Past target, errors |
| `--color-late-text` | `#A8221B` | `#FF9E8F` | Text and icon on late. Also the Urgent fill. |
| `--color-ok-bg` | `#E3F4E8` | `#17301F` | Done, connected, pipeline passed |
| `--color-ok-text` | `#1B6436` | `#8FD3A5` | Text and icon on ok |
| `--color-brand` | `#F2A53A` | `#F2A53A` | The logo and illustrations only. Never text on a light surface. |
| `--color-focus` | `#4F46E5` | `#A9A4FF` | Focus ring, 2 px, with a 2 px offset |

Avatar tints, as background and text. A member keeps one tint. None is red, and a tint never carries a meaning (section 10).

| Token | Light | Dark |
|---|---|---|
| `--av1` | `#E4E2FF` and `#3730A3` | `#2D2A5C` and `#C7C4FF` |
| `--av2` | `#D5F0EE` and `#0F5E59` | `#123B38` and `#8ADAD3` |
| `--av3` | `#F6E7C3` and `#6B4A00` | `#3D3010` and `#EBC873` |
| `--av4` | `#F3DDF0` and `#7A2E72` | `#40213C` and `#EBB5E4` |
| `--av5` | `#DDE6F0` and `#2F4A66` | `#23323F` and `#B5CCE2` |

Measured contrast of the text pairs, by the WCAG 2 formula:

| Pair | Light | Dark |
|---|---|---|
| Text on surface | 17.4 : 1 | 15.1 : 1 |
| Text on the page background | 15.9 : 1 | 16.6 : 1 |
| Muted text on surface | 7.1 : 1 | 8.1 : 1 |
| Muted text on the page background | 6.4 : 1 | 8.8 : 1 |
| Muted text on fill, sunken or raised surface, lowest | 5.8 : 1 | 6.7 : 1 |
| Muted text on primary-soft | 6.0 : 1 | 6.6 : 1 |
| Primary on surface, and on the page background | 6.3 : 1 and 5.7 : 1 | 7.8 : 1 and 8.5 : 1 |
| Text on primary | 6.3 : 1 | 8.1 : 1 |
| Primary-soft text on primary-soft | 6.7 : 1 | 8.7 : 1 |
| Warn text on warn background | 6.4 : 1 | 8.2 : 1 |
| Late text on late background | 6.2 : 1 | 7.6 : 1 |
| Ok text on ok background | 6.3 : 1 | 8.1 : 1 |
| Avatar text on its tint, lowest | 6.3 : 1 | 7.6 : 1 |
| Strong border on surface, and on the page background | 3.6 : 1 and 3.3 : 1 | 4.0 : 1 and 4.4 : 1 |

Every text pair is above 4.5 : 1 and every control border above 3 : 1. A build check recomputes the table from the token file, so a changed token cannot drop below the limits unnoticed.

### 4.2 Rules for colour

- **Colour never carries a meaning alone.** Each clock state has its own icon and its own words (section 7.3).
- **Red is for "past target" and for errors.** It is never used for a person. A member list has no red.
- **Amber as a fill is the brand.** As a state it appears as the warn pair. Where a mark is too small for text (a part of a summary bar, a status dot) it uses `--color-warn-fill`, and its words stand next to it.
- **Charts** use one hue per series from a separate chart palette, defined with Insights in [screens-team](screens-team.md). People are never a chart series for speed.
- **Dark theme** follows the system setting. A member can fix light or dark in Settings. This is stored on the device, not on the server.
- **`prefers-contrast: more`** swaps `--color-border` for `--color-border-strong`, gives tonal buttons a border, makes the translucent bars solid, and removes soft backgrounds behind text.

## 5. Type

One family: Inter, as a variable font, with the system UI fonts as fallback. Numbers in clocks, tables and charts use tabular figures (`font-variant-numeric: tabular-nums`) so a changing clock does not shift the row. Tokens, MR references and addresses use the system monospace stack.

| Token | Size / line height | Weight | Use |
|---|---|---|---|
| `--type-display` | 28 / 34 | 650 | One per screen at most: the page title on desktop |
| `--type-title` | 22 / 28 | 650 | Page title on a phone, MR card title |
| `--type-heading` | 18 / 26 | 650 | Section headings |
| `--type-body` | 16 / 24 | 400 | Body text, inputs, phone rows |
| `--type-body-dense` | 14 / 20 | 400 | Desktop rows, tables, meta lines |
| `--type-label` | 14 / 20 | 600 | Buttons, tabs, field labels |
| `--type-caption` | 12 / 16 | 450 | Stamps, chart axes. Never smaller. |

- Display, title and heading text is set slightly tight: a letter spacing of -0.025 em, -0.02 em and -0.012 em.
- Inputs are 16 px on phones, so iOS does not zoom the page on focus.
- Text sizes are in `rem`. The layout holds when a member raises the browser's font size.
- Titles of MRs wrap to two lines, then end with an ellipsis. The full title is on the MR card.

## 6. Motion

| Token | Duration | Use |
|---|---|---|
| `--motion-quick` | 120 ms | Hover, press, a chip changing state |
| `--motion-standard` | 200 ms | Menus, panes, a row entering or leaving a list |
| `--motion-large` | 320 ms | Bottom sheets, a row growing into the MR card |

- Things that enter decelerate (`--ease-out`), things that leave accelerate (`--ease-in`). Nothing bounces.
- A button under a finger or the pointer shrinks to 98% for as long as it is pressed.
- A change of screen cross-fades in 160 ms where the browser has view transitions.
- A live update that changes a row fades the changed chip once. A row that leaves a list (handed off, merged) collapses in place, so the list does not jump under a finger.
- **A list never reorders under the pointer.** While a member hovers, focuses or touches a list, new order is held and a quiet "Updated: show new order" bar appears above it.
- With `prefers-reduced-motion: reduce`, movement is replaced by a 120 ms cross-fade, and sheets appear without sliding.
- Nothing animates in a loop, except the progress indicator while a request is running.

## 7. Components

### 7.1 Catalogue

| Component | Purpose | Rules |
|---|---|---|
| **App shell** | Navigation, project filter, availability, inbox | [navigation](navigation.md) |
| **MR row** | One MR in a list | Section 7.2 |
| **Clock chip** | Time left on a target, or its state | Section 7.3 |
| **Holder chip** | Whose move it is | Section 7.4 |
| **Last-seen stamp** | How old Balto's picture of the MR is | Section 7.5 |
| **Next action** | The one primary action of an MR | Section 7.6 |
| **Button** | Something the member can do | Three kinds: filled (primary), tonal (the default, on `--color-fill`) and plain (text only). A list shows one filled button: on its first row, or on the row in hand. |
| **Day timeline** | Today's events on the member's working hours | [screens-review](screens-review.md#home-overview). Proposed. |
| **Card heading** | The title of a card or a grouped list | May carry a quiet count of its rows after the title. The count is part of the heading, so it is read with it. |
| **Summary tile** | A list's count and its split by state | [screens-review](screens-review.md#home-overview). Proposed. Doubles as a tab where only one list fits. |
| **MR card** | One MR in detail | [screens-review](screens-review.md), R3 |
| **Timeline** | Who held the MR when | Section 7.7 |
| **Person chip** | Avatar, first name, availability | Shows Available, At capacity or Away with a return date. Never a speed number. Never a time-off reason. |
| **Reason line** | Why Balto did something | One sentence from the API, for example "Ben: 0 reviews today, 3 this week". Shown wherever Balto picked a person or refused an action. |
| **Sheet** | A short task over the current screen | Section 7.8 |
| **Banner** | A condition that affects the whole screen | Section 7.9 |
| **Toast** | Confirmation of something the member just did | Bottom of the screen, 5 seconds, one line, no action that cannot be reached elsewhere. Announced to screen readers politely. |
| **Segmented control** | Two to four views of one screen | Labels with counts. Arrow keys move, like tabs. |
| **Project filter** | Limits every list to chosen projects | [navigation](navigation.md), section 5 |
| **Field** | One input with label, help and error | The label is always visible. The error sits under the field and says how to fix it. A value with a unit shows the unit inside the field, after the value ("working hours", "a day"); it is read out with the field. |
| **Picture field** | A member's picture, when creating or joining a team and in Settings (A2, A3, S1) | The initials in a circle and "Add a picture". The browser crops the chosen PNG, JPEG or WebP to a centred square and resizes it to 128 by 128 before sending. "Change" and "Remove" once there is one. A refused picture is a field error; the form still works without it. |
| **Link box** | A team link or a device link to hand on (A2, S1) | A read-only field with the link, "Copy", and "Share" where the browser has a share sheet. A device link also shows as a QR code, with the time it stops working. The secret after `#` is never shortened away when copied. |
| **Secret reveal** | An API token, shown once | Monospace, a Copy button, and "You will not see this again". Leaving the screen asks for confirmation until the token was copied. |
| **Calendar grid** | Days with working time, time off and holidays | A grid in Medium and above, a list of days in Compact. Each day is a button with a full spoken label. |
| **Paired chart** | A speed number with its health check | Cannot be built with only one of the two. Has a table view of the same numbers. |
| **Facts** | What Balto knows about one thing, for example an MR | A small label over each value, as many beside each other as fit. A definition list, so label and value are read as a pair. |
| **Share bar** | How a whole splits between the holders | One bar with the timeline's fills, and under it every part with its name, its percentage and the working time behind it. The bar is hidden from screen readers; the list carries the meaning. "Nobody" is hatched. |
| **Data table** | Numbers in rows and columns | Dense rows, tabular figures, numbers right-aligned. It scrolls sideways inside its own frame, which the keyboard can reach (section 3.2). |
| **Empty state** | A list with nothing in it | One sentence saying what it means, and one action when there is one. |
| **Skeleton** | Loading | The shape of the content, no shimmer with reduced motion. Shown only after 300 ms. |

### 7.2 MR row

```text
Compact (three lines)
┌──────────────────────────────────────┐
│ !131 Retry failed webhooks        ›  │  reference and title, two lines at most
│ Sam · payments-api · PAY-123 · 96 ln │  author, project, ticket, size
│ ◔ 35 min left   ✓   2/3   seen 40 min│  clock, pipeline, stack, last seen
└──────────────────────────────────────┘

Expanded (two lines)
┌────────────────────────────────────────────────────────────────────────┐
│ !131 Retry failed webhooks                    ◔ 35 min left   [Review] │
│ Sam · payments-api · PAY-123 · 96 lines · ✓ pipeline · 2 of 3 in stack │
└────────────────────────────────────────────────────────────────────────┘
```

- The whole row opens the MR card. The next action is a separate button inside it.
- The row starts with an avatar: the author in "Waiting on me", the holder in "My MRs" and in the team sections. The pipeline and "Nobody" have their own marks. The name stays in the meta line, so the avatar never stands alone.
- Rows of one section sit in one card, divided by hairlines.
- In Expanded, the next action is filled on the first row and on the selected row. On the other rows it is tonal until the row has the pointer or the focus.
- In "Waiting on me" the meta line starts with the author. In "My MRs" it starts with the holder chip.
- Flags sit after the title as small labels with text: **Urgent**, **Round 2**, **Standing in for Ana**, **Agent**, **Checks skipped**, **AI review missing**, and from Phase 3 the lane.
- Pipeline is an icon with a text alternative: passed, running, failed, none.
- In Compact, a swipe is not required for anything. Every action is reachable by tapping.

### 7.3 Clock chip

The API returns the state, the working-hours value and the moment the value stops being valid. The app shows that value and asks again when it expires. It does not count down by itself, because only the server knows working hours, time off and holidays.

| State | Icon | Text | Colour pair |
|---|---|---|---|
| On track | Empty ring | "3 h 20 min left" | Neutral: muted text |
| Half used | Half ring | "1 h 50 min left" | Warn |
| Past target | Full ring with a mark | "1 h 15 min past target" | Late |
| Committed | Flag | "Ana: by 15:00" | Primary-soft |
| Paused | Pause | "Paused: Ana is back Mon" | Neutral, dashed outline |
| Held | Clock with a slash | "Reminder held: last seen 2 h ago" | Neutral, dashed outline |
| No clock | None | "Draft" or "Checks running" as plain text | None |

The spoken label is the full sentence, for example "35 minutes of working time left on the response target".

### 7.4 Holder chip

An avatar and a first name, or one of three fixed holders: **Pipeline**, **Nobody**, **You**. "Nobody" uses the warn pair and always stands next to an action ("Take it", "Assign anyway"). With several pending approvers, the chip shows the first and "+1", and the MR card lists each with their own clock.

### 7.5 Last-seen stamp

| Age of the newest observation | Shown as |
|---|---|
| Under 30 minutes | Nothing in rows. On the MR card: "Seen 4 min ago by Sam's browser". |
| 30 minutes to 24 hours | "seen 40 min ago" in muted text on the row |
| Over 24 hours | "seen 2 days ago" with the dashed outline, and the clock chip in the Held state |

"I reviewed it" and "Check now" ask the extensions for a fresh look (UC-06 E3). The stamp then reads "Checking…" until an observation arrives or two minutes pass.

### 7.6 Next action

The API returns, per MR and per member, one primary action, the further allowed actions, and for each action that is not allowed the reason. The app renders them.

- The primary action is a button with a verb: "Review in GitLab", "Nudge", "Hand back", "Reassign to Ben", "Take it", "Merge in GitLab", "Answer 3 AI findings".
- An action that leaves Balto ends with the GitLab mark and opens in a new tab on desktop.
- An action that is not allowed is shown disabled only when the member would expect it. It keeps focus and explains itself: "Nudge: Ana has 2 h 10 min left" (UC-08 A1).
- An action that notifies someone else, or changes who reviews, opens a sheet that says who will be told before it is confirmed.
- While a request runs, the button shows progress and the row is marked busy. The row changes when the API answers. The app does not guess the result.

### 7.7 Timeline

The MR's history as a horizontal bar of intervals in Expanded, and as a vertical list in Compact. Each interval has the holder, the state, the working-hours duration and the wall-clock span.

```text
Expanded
 Pipeline   Sam          Nobody  Ana (round 1)            Sam      Ana (round 2)
├─────────┼────────────┼──────┼────────────────────────┼────────┼──────────────▶
 12 min     1 h 05 min   4 min   3 h 40 min               50 min   35 min so far

Compact
 ● Ana · round 2 · waiting for review            35 min so far
 ● Sam · with author · 3 threads                 50 min
 ● Ana · round 1 · changes requested             3 h 40 min
 ● Nobody · needs reviewer                       4 min
 ● Sam · AI findings answered                    1 h 05 min
 ● Pipeline · automated checks                   12 min
```

- Durations are working hours. A pause (night, weekend, time off) is drawn as a gap with its reason: "Night", "Weekend", "Time off". The reason for time off is never shown.
- Events that are not intervals sit as markers: nudged, committed, handed off, reassigned, marked urgent. Each names who did it.
- The bar has a table alternative with the same rows, which is also what a screen reader gets.
- An interval rebuilt from a late observation is marked "seen late" (UC-04 A4).

### 7.8 Sheet

A sheet is a `<dialog>`: a bottom sheet in Compact, a centred dialog of at most 480 px in Medium and above. It holds one decision.

- Title, one sentence of consequence ("Ben and Sam will be told"), the choices, a primary button, Cancel.
- Focus moves to the first choice, is trapped inside, and returns to the control that opened it. Escape and the scrim close it.
- A sheet never opens another sheet. A second step replaces the content of the first.
- In Compact the primary button sits at the bottom, above the safe area. The sheet shows a short handle on top as a cue. It is not a control: nothing needs a drag.
- A menu of actions is a list of rows in one tonal block, one action per row.

### 7.9 Banner

One banner at a time, under the top bar, in this order of priority:

| Banner | When | Text | Action |
|---|---|---|---|
| Offline | The app cannot reach Balto | "Offline. Showing what Balto knew at 10:42." | Retry |
| Stale data | No observation from any browser for 30 minutes during working hours | "No browser has reported for 45 min. Reminders are on hold." | How to fix |
| Reader out of date | The extension reported it (UC-24 E2) | "The extension cannot read GitLab 18.6. Some data is old." | Admins: Details |
| Extension not connected | This member has no connected extension | "Your browser is not connected. Balto relies on your teammates' browsers." | Connect |
| Update available | A new version of the app is cached | "A new version is ready." | Reload |

## 8. Wording

- **Use the vocabulary** of [use-cases](../use-cases.md), section 2. "Holder", "review plan", "sparring partner", "pool", "next developer", "response target", "round", "lane", "time off". No synonyms in labels.
- **Sentence case** for every label and title. No full stop on buttons and headings.
- **Buttons are verbs** and say what happens: "Hand off to Ben", not "OK".
- **Say who is told.** Any action that sends a notification names the people before it is confirmed.
- **A person is never "late" or "slow".** An MR is "past target". A reminder is "held", not "failed".
- **Errors say what happened and what to do next.** "This link does not work any more. Ask a teammate for the current one."
- **The same answer for every link that does not work**: a wrong team, a wrong secret, a rotated join link, a used or expired device link. Nobody can learn from a link whether a team exists (UC-02 E1, UC-27 E1).

### 8.1 Time and numbers

| What | Format | Example |
|---|---|---|
| Duration under 1 hour | minutes | "35 min" |
| Duration under 1 working day | hours and minutes, minutes rounded to 5 above 2 hours | "2 h 10 min" |
| Duration of 1 working day or more | working days and hours | "2 working days 3 h" |
| First duration on a screen | adds the unit of the clock | "2 h 10 min of working time" |
| A moment today | time | "at 10:02" |
| A moment this week | weekday and time | "Tue 10:02" |
| A moment further away | date | "14 Nov" |
| Age | relative, then a date after 7 days | "seen 12 min ago" |
| A return from time off | weekday, or date beyond a week | "back Mon", "back 2 Dec" |
| Size of an MR | changed lines; "1,000+ files" above the limit | "96 lines" |
| An MR | the GitLab reference | "!131" |

Times follow the viewer's locale, and are always shown in Bern time (Europe/Zurich), whatever the device's zone. A tooltip or long-press on any duration shows the wall-clock span behind it.

## 9. States every screen has

A screen specification lists what is special. These are the defaults.

| State | Behaviour |
|---|---|
| **Loading** | Cached data at once, with the banner or stamp that tells its age. A skeleton only when nothing is cached. |
| **Empty** | An empty-state component. Never a blank pane. |
| **Error** | The data that was there stays. A line says what failed and offers Retry. |
| **Offline** | Reading works from the cache. Actions are disabled with "You are offline", except those the specification marks as queued. |
| **Stale** | Stamps and held clocks, as in sections 7.3 and 7.5. |
| **Not allowed** | The control is absent when the member's role never has it, and disabled with a reason when it is a matter of the moment. |
| **Changed meanwhile** | When the MR changed between opening a sheet and confirming it, the API refuses, and the sheet shows the new state: "Approved a moment ago. Nothing was reassigned." (UC-08 E2) |

## 10. Illustration and icons

- **Icons** are one outline set, 20 px in rows and 24 px in navigation, drawn on a 1.5 px stroke. Every icon that stands alone has a text alternative. Icons that repeat a visible label are hidden from screen readers.
- **The logo** is the sled dog from [balto-logo.svg](../balto-logo.svg). It appears in the sidebar, on the access screens and as the app icon.
- **Illustration** is used on four screens only: the start page, the empty queue, the review-session summary and the install guide. Everywhere else, words do the work.
- **Avatars** are the member's own picture where they added one (UC-02 step 3), and otherwise initials on one of five tints (section 4.1). A member keeps the same tint everywhere, so a holder is recognised at a glance. No tint is red, and a tint never means a state. The pipeline has an icon and "Nobody" a question mark on the warn pair. Balto does not fetch pictures from GitLab.

## 11. Accessibility

The target is WCAG 2.2 level AA. The points below are the ones this product makes hard.

| Topic | Rule |
|---|---|
| Keyboard | Every action is reachable by keyboard, in reading order. Lists are one tab stop with arrow keys inside. Shortcuts are single keys only while a list has focus, can be turned off, and are listed under `?`. |
| Focus | Always visible: a 2 px ring with a 2 px offset. Never hidden behind the sticky bar or a sheet. Focus returns to the row after a sheet closes. |
| Live changes | A change the member caused is announced: "Handed off to Ben". Changes that arrive by themselves are announced only for the focused MR. Lists do not announce every update. |
| Clocks | A clock is text, not only a ring. It has a full spoken label and is not announced on every refresh. |
| Colour | No information by colour alone. Contrast as in section 4.1. |
| Targets | Sizes as in section 3.2. Two destructive controls are never neighbours. |
| Drag and swipe | Nothing needs a drag or a swipe. The calendar's range selection also works with two taps or with two date fields. |
| Motion | Honours reduced motion. Nothing flashes. |
| Timeouts | A device link works once, for 15 minutes; the sheet that shows it names the time it stops, and a new one is one tap away (UC-27 A1). No screen times out. |
| Getting in | No puzzle and nothing to remember: no password, no code. A person opens a link, or pastes it, and types their name. |
| Charts | Every chart has a table view. Series are told apart by pattern and label as well as colour. |
| Language | The page language is set. Abbreviations such as "MR" are expanded once per screen for screen readers. |
| Zoom and reflow | 200% zoom and 320 px width, as in section 3.2. |

Checked by: automated tests in CI for every screen, a keyboard-only pass and a screen-reader pass (VoiceOver and NVDA) per use case before a phase ends.

## 12. Performance

These are budgets for a mid-range phone on a 4G connection. They are proposals until the first build is measured.

| Measure | Budget |
|---|---|
| Opening the installed app with a cache | Content within 1 second |
| First visit, largest contentful paint | Under 2.5 seconds |
| Response to a tap or key (interaction to next paint) | Under 200 ms |
| Layout shift | Under 0.1. Live updates never move the row under the pointer. |
| JavaScript for the first screen, compressed | Under 170 KB |
| An action's round trip | The button shows progress within 100 ms and the result when the API answers |

## 13. Checks that guard the constitution

The design system is where several constitution rules become mechanical.

| Rule | How the design system enforces it |
|---|---|
| No approve or merge in Balto (article 4) | The next-action component has a closed list of action kinds. "Approve" and "Merge" exist only as links to GitLab. |
| No other person's speed (article 5) | The person chip has no slot for a duration. The paired chart refuses a series keyed by person, except in the personal view with the viewer's own data. |
| Speed with a health check (article 6) | The paired chart needs both. |
| Working hours (article 7) | The duration formatter takes a working-hours value from the API and has no input for two timestamps. |
| Silent is better than wrong (article 10) | The MR row needs a last-seen value to render. |
| AI findings as counts (article 20) | The MR card has a count field and no list for findings. |
| No rules in the client (article 13) | Components take allowed actions and reasons as data. None of them reads a role, a clock or a calendar to decide. |
