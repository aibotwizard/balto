# Screens: review

**Status:** draft for team review · 22 November 2026
**Read with:** [UX overview](README.md), [foundations](foundations.md), [navigation](navigation.md), [notifications](notifications.md)

These are the screens a member uses every day: Home with its two lists, the MR card, the action sheets, the review session, review plans, and verification. Components named here (MR row, clock chip, holder chip, last-seen stamp, next action, timeline, sheet, reason line) are defined in [foundations](foundations.md#7-components).

Which actions a member sees on any of these screens, and the reason when one is unavailable, comes from the API. The tables below describe what the API can return, not rules the app applies.

## Home

Home is two lists: **Waiting on me** and **My MRs**. On a phone they are two tabs. On a computer they are two columns, with the MR card as a pane beside them. Above the lists sits the [Home overview](#home-overview): today's events on a timeline, and one summary tile per list. On a phone the two tiles are the tabs. The drawing below shows the lists without it.

```text
Expanded and Wide
┌──────────────┬───────────────────────────────────────┬───────────────────────────────────────┐
│ ◖ Balto      │ Waiting on me  3      [▶ Start session]│ My MRs  5                          /  │
│              │                                       │                                       │
│ ⌂ Home     3 │ !131 Retry failed webhooks            │ Your move  2                          │
│ ⚑ Plans      │ Sam · payments-api · PAY-123 · 96 ln  │ !128 Split the ledger writer          │
│ ▦ Calendar   │ ◕ 1 h 15 min past target    [Review ↗]│ You · 3 threads from Ana · held 50 min│
│ ☺ Members    │ ───────────────────────────────────── │                     [Hand back to Ana]│
│ ▤ Projects   │ !124 Fix rounding in refunds  Round 2 │ !119 Add idempotency keys             │
│ ◔ Insights   │ Ben · payments-api · PAY-98 · 40 ln   │ You · approved by Ben                 │
│ ──────────── │ ◔ 1 h 50 min left           [Review ↗]│                   [Merge in GitLab ↗] │
│ ⚙ Team       │ ───────────────────────────────────── │                                       │
│              │ !137 Bump the SDK         Standing in │ Waiting on others  3                  │
│              │ Mia · payments-web · 12 ln            │ !133 Ledger export, part 2            │
│              │ ○ 3 h 20 min left           [Review ↗]│ (A) Ana · held 4 h 20 min             │
│              │                                       │ ◕ 20 min past target          [Nudge] │
│              │ ▸ Snoozed until 13:30  1              │ !135 Ledger export, part 3    2 of 3  │
│              │ ▸ Needs reviewer in the team  1       │ (A) Ana · waits for !133              │
│              │ ▸ Past target in the team  2          │ !136 Retry policy config              │
│ [All proj. ▾]│                                       │ Pipeline · checks running             │
│ ✉ Inbox    2 │                                       │                                       │
│ (T) Teo      │                                       │ ▸ Drafts  2                           │
│  Available ▾ │                                       │                                       │
└──────────────┴───────────────────────────────────────┴───────────────────────────────────────┘
```

## R1 Home: Waiting on me

**Route:** `/queue` · **Use cases:** UC-06, UC-07, UC-09 step 1, UC-14, UC-17 · **Phase:** 1

**Purpose.** The reviewer's queue: what to review next, in the order that keeps the team's promise.

```text
Compact
┌──────────────────────────────────────┐
│ ◖ Home        ⌕ [All projects ▾] (T) │
├──────────────────────────────────────┤
│ Today  9:00 to 17:00 [Timeline|List] │
│ ↙ ─●──┃────◐──‖─○─○─────  +1 later   │
│   9:00 Now 10:45   13:00      17:00  │
│ ↗ ─☺☺●┃──────────○────────────────   │
│ Next: !124 reaches its response      │
│ target at 12:35                      │
│ ┏━━━━━━━━━━━━━━━━━┓┌────────────────┐│
│ ┃ 3 Waiting on me ┃│ 5 My MRs       ││
│ ┃ ●1  ◐1  ○1      ┃│ ☺2  ●1  ○2     ││
│ ┗━━━━━━━━━━━━━━━━━┛└────────────────┘│
│ ▶ Start session                      │
│ ──────────────────────────────────── │
│ !131 Retry failed webhooks        ›  │
│ Sam · payments-api · PAY-123 · 96 ln │
│ ◕ 1 h 15 min past target    ✓        │
│ ┌──────────────────────────┐ ┌─────┐ │
│ │    Review in GitLab ↗    │ │  ⋯  │ │
│ └──────────────────────────┘ └─────┘ │
│ ──────────────────────────────────── │
│ !124 Fix rounding in refunds      ›  │
│ Round 2                              │
│ Ben · payments-api · PAY-98 · 40 ln  │
│ ◔ 1 h 50 min left           ✓        │
│ ──────────────────────────────────── │
│ !137 Bump the SDK                 ›  │
│ Standing in for Ana                  │
│ Mia · payments-web · 12 ln           │
│ ○ 3 h 20 min left    ◌ running       │
│ ──────────────────────────────────── │
│ ▸ Snoozed until 13:30             1  │
│ ▸ Needs reviewer in the team      1  │
│ ▸ Past target in the team         2  │
├──────────────────────────────────────┤
│ Home   Plans  Calendar  Inbox  More  │
└──────────────────────────────────────┘
```

In Compact, only the first row shows its buttons. The others open their card on tap, where the same actions sit. The part above "Start session" is the [Home overview](#home-overview).

**Content**

| Section | What it lists | Order |
|---|---|---|
| **Waiting on me** | MRs where the member is a reviewer whose response is still needed | Time left on the response target, least first. Among similar times, higher Jira priority first (UC-14 step 4). The API sorts. |
| **To verify** (Phase 3) | Merged Low-lane MRs where the member is the named verifier (R9) | Time left on the verification target |
| **Snoozed** | Items the member hid until the next review window (UC-07 A2). Collapsed. | As above |
| **Needs reviewer in the team** | MRs with no named reviewer, in the member's projects (UC-06 A4) | Longest unowned first |
| **Past target in the team** | MRs whose reviewer missed the target, with their holders (UC-06 A5). The same list as the daily digest (UC-09 step 4). | Oldest first |

Each row is an MR row with: reference and title, flags, author, project, Jira key, size, clock chip, pipeline, stack position and the last-seen stamp. At 50% of the target the clock chip changes to "half used"; no notification is sent for it (UC-09 step 1).

The two team sections are collapsed while the member's own queue has items, and open when it is empty.

**Actions**

| Action | Where | What happens | Flow |
|---|---|---|---|
| Open the card | The row | R3 | UC-06 step 2 |
| Review in GitLab | Primary | Opens the MR in GitLab | UC-06 step 3 |
| Commit to a time | More | Sheet (R4) | UC-07 A1 |
| Can't review | More | Sheet (R4) | UC-07 |
| Snooze to my next review window | More, when the member has review windows | The row moves to "Snoozed". A toast says "Hidden until 13:30. The response clock keeps running." Nobody is told. | UC-07 A2 |
| I reviewed it | More | The last-seen stamp reads "Checking…" while Balto asks the extensions for a fresh look. The row stays until a browser confirms. | UC-06 E3 |
| Start session | Header | R5 | UC-06 A1, Phase 2 |
| Take it | Rows of the two team sections | Sheet (R4) | UC-06 A4, A5 |

**States**

| State | What the member sees |
|---|---|
| Empty | The sled dog, "Nothing is waiting on you", and the two team sections open below (UC-06 A4). |
| Review submitted | The row leaves the list when the extension reports the review. A line offers the next one: "Next: !124, about 40 changed lines" (UC-06 step 6). |
| Review started, not submitted | The row stays, with "review in progress" after the clock (UC-06 A3). |
| A new item arrives | The row is inserted at its place by the rule in foundations, section 6: never under the pointer. |
| The member is Away | A card on top: "You are away until Mon. Nothing new is assigned to you." with "I'm back". |
| The filter hides items | "2 more waiting in other projects", which clears the filter. |

**Never.** No row shows how long another reviewer usually takes. The team sections show an MR's state and holder, as the digest does, and no number about a person.

### Home overview

**Use cases:** UC-06, UC-07 A1 and A2, UC-08, UC-09 step 1 · **Phase:** 1 · **Status:** proposed. It needs one addition to the API ([README](README.md#5-amendments-to-other-documents)).

**Purpose.** Before the lists: what falls due today, and how the two lists stand. It shows only what the lists below already hold, and adds no action.

```text
Expanded and Wide
┌─────────────────────────────────────────────────────────────────────────────┐
│ Today  Your working hours, 9:00 to 17:00                  [Timeline | List] │
│ ↙ Waiting on me  ──●────┃───────────◐─────‖───○───○──────────────  +1 later │
│                    !131 ┃           !124  !139 !137 !139                    │
│                  9:00   Now 10:45   12:00   13:00   14:00   15:00     17:00 │
│ ↗ My MRs        ──☺──☺──●─┃──────────────────○───────────────────────────── │
│                   !119 !128 !133              !135                          │
│ Next: !124 reaches its response target at 12:35                             │
└─────────────────────────────────────────────────────────────────────────────┘
┌──────────────────────────────────────┐ ┌────────────────────────────────────┐
│ 3   ↙ Waiting on me                  │ │ 5   ↗ My MRs                       │
│     ▇▇▇▇▇▇▇ ▇▇▇▇▇▇▇ ▇▇▇▇▇▇▇          │ │     ▇▇▇▇▇▇▇▇ ▇▇▇▇ ▇▇▇▇▇▇▇▇         │
│ ● 1 past target  ◐ 1 half used       │ │ ☺ 2 your move  ● 1 past target     │
│ ○ 1 on track                         │ │ ○ 2 waiting on others              │
└──────────────────────────────────────┘ └────────────────────────────────────┘
```

**Today: the day timeline**

| Part | What it shows |
|---|---|
| Axis | The member's working hours today, as the API returns them, with a line at "Now". The part of the day that has passed is shaded. |
| Upper lane, "Waiting on me" | One marker per event of an MR in the member's queue: the moment its response target falls due, the end of a snooze (UC-07 A2), a commitment (UC-07 A1). |
| Lower lane, "My MRs" | The moment an MR became the member's move, and the moment the response target falls due for the reviewer who holds it. |
| "+1 later" | How many events fall after today's working hours, such as a target that falls due tomorrow. It opens the list. |
| Caption | The next event in words: "Next: !124 reaches its response target at 12:35". With an MR card open, that MR's events instead. |
| List | The same events as lines of text, in order of time. This is also what a screen reader is offered. |

- A marker uses the icon and the colour pair of the clock chip ([foundations](foundations.md#73-clock-chip)): past target, half used, on track, committed, paused, held. It adds no meaning of its own.
- A marker is a link to the MR card. Its label is a full sentence: "!131 Retry failed webhooks: went past its response target at 9:30".
- The MR reference stands under each marker in Expanded and Wide. In Compact and Medium the markers stand alone, and the caption and the list carry the words.
- Markers that would cover each other are set slightly apart, up and down.
- **The app computes none of these moments.** Only the server knows working hours, time off and holidays. The API returns today's working hours, the current moment and each event with its moment, and the app draws them. When a reminder is held because the data is old, the marker is drawn with the dashed outline.
- Nothing moves by itself. The "Now" line moves when the API answers again, as the clock chip does.

**The summary tiles**

| Tile | Number | Split |
|---|---|---|
| Waiting on me | The MRs in the member's queue, without the snoozed ones | Past target, half used, committed, held, on track |
| My MRs | The member's open MRs, without drafts | Your move, past target, waiting on others |

- The split is a bar and, under it, the same parts as an icon, a count and words. In Compact the words are kept for screen readers only.
- **Where only one list fits**, the tiles are the tabs: in Compact and Medium, and in Expanded beside an open MR card. The chosen one is outlined. They take the place of a segmented control. In Wide both lists show and the tiles are their headings.
- In Compact the tiles stay at the top while the list scrolls, and the timeline scrolls away.

**States**

| State | What the member sees |
|---|---|
| Empty | The axis with the "Now" line and "No events today." Each tile shows 0 with the sentence of its empty list. |
| Old data | Markers of held clocks have the dashed outline, and the tiles count them as "held". The banner says why. |
| Offline | The last-known events, under the Offline banner. |

**Never.** No number about a person: a tile counts MRs. The timeline shows moments of MRs, never how long a reviewer usually takes. No trend, no comparison with other days and no history: Insights has those, with their health checks.

## R2 Home: My MRs

**Route:** `/mine` · **Use cases:** UC-08, UC-10, UC-11, UC-16, UC-04 A1 · **Phase:** 0 read only, 1 with actions

**Purpose.** For each MR the member wrote, or is the accountable human of: who holds it, for how long, and the one thing that moves it.

```text
Compact
┌──────────────────────────────────────┐
│ ◖ Home        ⌕ [All projects ▾] (T) │
├──────────────────────────────────────┤
│ Today, as in R1                      │
│ ┌─────────────────┐┏━━━━━━━━━━━━━━━━┓│
│ │ 3 Waiting on me │┃ 5 My MRs       ┃│
│ │ ●1  ◐1  ○1      │┃ ☺2  ●1  ○2     ┃│
│ └─────────────────┘┗━━━━━━━━━━━━━━━━┛│
│ Your move  2                         │
│ ──────────────────────────────────── │
│ !128 Split the ledger writer      ›  │
│ You · 3 threads from Ana             │
│ held 50 min of working time          │
│ ┌──────────────────────────────────┐ │
│ │        Hand back to Ana          │ │
│ └──────────────────────────────────┘ │
│ ──────────────────────────────────── │
│ !119 Add idempotency keys         ›  │
│ You · approved by Ben                │
│ ┌──────────────────────────────────┐ │
│ │       Merge in GitLab ↗          │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Waiting on others  3                 │
│ ──────────────────────────────────── │
│ !133 Ledger export, part 2   1 of 3  │
│ (A) Ana · held 4 h 20 min            │
│ ◕ 20 min past target   seen 6 min    │
│ ┌──────────────────────────┐ ┌─────┐ │
│ │          Nudge           │ │  ⋯  │ │
│ └──────────────────────────┘ └─────┘ │
│ ──────────────────────────────────── │
│ !135 Ledger export, part 3   2 of 3  │
│ (A) Ana · waits for !133             │
│ ──────────────────────────────────── │
│ !136 Retry policy config          ›  │
│ Pipeline · checks running            │
│                                      │
│ ▸ Drafts                          2  │
├──────────────────────────────────────┤
│ Home   Plans  Calendar  Inbox  More  │
└──────────────────────────────────────┘
```

**Content**

| Group | Holds | Order |
|---|---|---|
| **Your move** | MRs the member holds: with author, ready to merge, fix or revert | Longest held first |
| **Waiting on others** | MRs held by a reviewer, the pipeline or nobody | Past target first, then least time left |
| **Drafts** | Draft MRs. No clock, no reminders (UC-04 A1). Collapsed. | Newest first |

Each row starts its meta line with the holder chip, then the time held in working hours, the clock chip and the last-seen stamp. A stack is shown as one group: the bottom MR first and marked as the one blocking the rest, the others indented with "waits for !133" (UC-08 A5, Phase 2).

**The next action, by situation.** The API chooses it. The table lists what it can be.

| The MR is | Holder | Next action or status | Flow |
|---|---|---|---|
| Waiting for review, target not missed | Reviewer | Status: "Ana has 2 h 10 min left". Nudge is shown disabled with that reason. | UC-08 A1 |
| Waiting for review, reviewer committed | Reviewer | Status: "Ana: by 15:00" | UC-07 A1 |
| Past target | Reviewer | **Nudge** | UC-08 step 2 |
| Nudged, or reminded automatically | Reviewer | Status: "Nudged at 10:02". After the buffer: **Reassign to Ben** | UC-08 step 3, A6 |
| Commitment missed | Reviewer | **Reassign to Ben**, without the buffer | UC-07 E3 |
| The holder cannot be reached | Reviewer | "Couldn't reach Ana" and **Reassign to Ben** | UC-08 E3, UC-09 E1 |
| Needs reviewer, nobody eligible | Nobody | "Ana is back first: Mon 9:00" and **Assign anyway** | UC-05 E1 |
| Automated checks running | Pipeline | Status: "Checks running" | UC-16 step 1 |
| AI findings open | You | **Answer 3 AI findings ↗** | UC-16 step 3 |
| Evidence block missing | You | **Add the evidence block ↗** | UC-16 step 3 |
| Pipeline failed | You | **Fix the pipeline ↗**, with the failed job named | UC-08 A3, UC-11 E1 |
| Changes requested or comments left | You | **Resolve 3 threads ↗**, then **Hand back to Ana** | UC-10 steps 1 to 3 |
| Pushed, all threads answered, not handed back for 15 minutes | You | **Hand back to Ana** with the prompt "Hand back to Ana?" | UC-10 A1 |
| Merge conflict | You | **Rebase ↗** | UC-08 A3, UC-11 E2 |
| Approvals reset by a push | Approvers | Status: "Approvals were reset by your push. Back with Ana." | UC-10 E1 |
| Ready to merge | You | **Merge in GitLab ↗**. More: "Set auto-merge ↗" | UC-08 A4, UC-11 |
| Ready, but another gate blocks | The gate's holder | Status: the gate and its holder, for example "Code owner approval: Mia" | UC-11 E3 |
| Auto-merge set | Pipeline | Status: "Merges when the pipeline passes" | UC-11 A1 |
| Merged, awaiting verification (Phase 3) | Verifier | Status: "Ben verifies" | UC-17 |
| Concern recorded (Phase 3) | You | **Fix or revert ↗** | UC-17 A1 |

Always under More, when the API allows them: Mark urgent (UC-08 A2), Reassign, Change who reviews this MR (UC-22 A3), Open in GitLab.

**Add a merge request (UC-26, Phase 0).** A primary button in the page header, shown once the team has a GitLab address and a tracked project, with or without the extension. It opens a sheet:

```text
┌────────────────────────────────────────────────┐
│ Add a merge request                            │
│ Merge request address in GitLab                │
│ [ https://gitlab.company.com/pay/api/-/merg… ] │
│ Title            [                          ]  │
│ Optional. Without it the merge request shows   │
│ as its project and number.                     │
│ Jira key         [ PAY-123                  ]  │
│ Author           [ Teo Admin (you)        ▾ ]  │
│ ☐ Still a draft                                │
│ You record its steps on its card as it moves   │
│ in GitLab. If a teammate runs the Balto        │
│ extension, it reads the merge request and      │
│ takes over.                                    │
│ [ Cancel ]                         [ Add ]     │
└────────────────────────────────────────────────┘
```

| Refusal | What the member sees | Flow |
|---|---|---|
| Not an MR on the team's GitLab | Field error with an example address | UC-26 E1 |
| Project not tracked | "Balto does not track pay/web yet." with **Add the project**, to T5 | UC-26 E2 |
| Balto already follows it | No error: its card opens | UC-26 E3 |
| Not a Jira key | Field error: "A Jira key looks like PAY-123." | UC-26 E6 |

On success the MR card opens.

**States**

| State | What the member sees |
|---|---|
| Empty | With a token: "Merge requests appear here as soon as a browser with the Balto extension sees them in GitLab, or when you add one by its link." Without: "Add a merge request by its link and record its steps by hand. With the Balto extension in Chrome, merge requests also appear by themselves." Both with **Add a merge request** (UC-26). |
| Phase 0 | The same list: holder, time held, last seen. No review actions; "Add a merge request" is there. |
| Over the author limit, when the team turned it on | A card on top: "Review before requesting more", linking to "Waiting on me". A prompt, not a block. (UC-03 A1) |
| The MR changed a moment ago | An action taken on the old state is refused, and the row shows the new state: "Approved a moment ago. Nothing was reassigned." (UC-08 E2) |
| Merged | The row shows "Merged" for the rest of the day, then leaves. |
| The member is the accountable human of an agent's MR | The flag "Agent" on the row. Everything else is the same (UC-04 A2). |

**Never.** A row shows how long **this MR** has waited, never how fast its reviewer usually is.

## R3 MR card

**Route:** `/mr/{id}` · **Use cases:** UC-04, UC-05, UC-06, UC-08, UC-10, UC-11, UC-14, UC-15, UC-16, UC-22 · **Phase:** 0 read only, 1 with actions

**Purpose.** One MR in full: whose move it is and why, what the viewer can do, and how it got here.

```text
Compact
┌──────────────────────────────────────┐
│ ‹  payments-api !131            ↗ ⋯  │
├──────────────────────────────────────┤
│ Retry failed webhooks                │
│ Urgent                               │
│                                      │
│ (T) Waiting on you                   │
│ ◕ 1 h 15 min past target             │
│ Held 5 h 15 min of working time      │
│ Seen 3 min ago by Sam's browser      │
│                                      │
│ ⓘ You are Sam's sparring partner     │
│   on PAY-123.                        │
│ ──────────────────────────────────── │
│ Sam · 96 lines · round 1             │
│ ✓ Pipeline passed                    │
│ AI findings: 4 answered, 0 open      │
│ ✓ Evidence block                     │
│ retry-webhooks → main                │
│ ──────────────────────────────────── │
│ PAY-123 ↗  Payment retries           │
│ Story · High · In progress           │
│ Epic: Reliable payouts               │
│ ──────────────────────────────────── │
│ Review plan: Sparring · Ana, Teo     │
│ 2 earlier MRs of this ticket      ›  │
│ ──────────────────────────────────── │
│ Timeline                             │
│ ● You · waiting for review  5 h 15   │
│ ● Nobody · needs reviewer   4 min    │
│ ● Sam · AI findings         1 h 05   │
│ ● Pipeline · checks         12 min   │
│   ⚑ Sam marked it urgent · 9:58      │
├──────────────────────────────────────┤
│ ┌──────────────────────────┐ ┌─────┐ │
│ │    Review in GitLab ↗    │ │  ⋯  │ │
│ └──────────────────────────┘ └─────┘ │
└──────────────────────────────────────┘

Expanded: the pane, 480 px
┌──────────────────────────────────────────────────────┐
│ payments-api !131                    Open in GitLab ↗│
│ Retry failed webhooks                         Urgent │
│                                                      │
│ (T) Waiting on you      ◕ 1 h 15 min past target     │
│ Held 5 h 15 min of working time · seen 3 min ago     │
│ ⓘ You are Sam's sparring partner on PAY-123.         │
│                                                      │
│ [ Review in GitLab ↗ ] [ Commit ▾ ] [ Can't review ] │
│ ──────────────────────────────────────────────────── │
│ Author   Sam            Size      96 lines           │
│ Round    1              Pipeline  ✓ passed           │
│ Branch   retry-webhooks → main                       │
│ Checks   AI findings: 4 answered, 0 open · ✓ evidence│
│ ──────────────────────────────────────────────────── │
│ Ticket   PAY-123 ↗ Payment retries                   │
│          Story · High · In progress · Reliable payouts│
│ Plan     Sparring · Ana, Teo        2 earlier MRs  › │
│ ──────────────────────────────────────────────────── │
│ Timeline                              [Bar] [Table]  │
│  Pipeline  Sam         Nobody  You                   │
│ ├────────┼───────────┼──────┼──────────────────────▶ │
│  12 min    1 h 05 min  4 min   5 h 15 min so far     │
│                              ⚑ urgent 9:58           │
└──────────────────────────────────────────────────────┘
```

**Content, block by block**

| Block | Shows | Source and notes |
|---|---|---|
| **Header** | Project, reference, title, flags, a link to GitLab | UC-04 |
| **Status** | Holder chip, the state in words, clock chip, time held, the last-seen line with whose browser reported it, and "Check now" once the data is older than 30 minutes | UC-04 E3, section 3 of the use cases |
| **Reason line** | Why this person holds it: "You are next", "You are in the pool for PAY-123", "Ben: 0 reviews today, 3 this week", "Standing in for Ana" | UC-05 step 5, notes |
| **Actions** | The primary action and the others the API allows. A bar at the bottom in Compact, a row under the status in Expanded. | Section R4 |
| **Facts** | Author, or "Agent, directed by Sam" for an agent's MR; size; round; pipeline; conflicts; branches; labels | UC-04 A2 |
| **Approvals** | Shown when more than one is needed: each pending approver with their own holder chip and clock chip, for example a code owner or the second reviewer of the Sensitive lane | UC-05 A3, A6, section 3 |
| **Automated checks** (Phase 2) | Pipeline; AI findings as counts, "4 answered, 0 open"; evidence block present or missing; the marks "AI review missing", "Automated checks skipped", "1 critical AI finding dismissed" | UC-16, A3, A4, E1 |
| **Ticket** (Phase 2) | The Jira key as a link, then summary, type, priority, status and epic once a member has opened the ticket. The age of the details when they are old. Further keys listed. "No Jira ticket" when there is none. | UC-14, A1 to A3, E3 |
| **Review plan** | The mode and people, the stand-in if any, and the ticket's earlier MRs. For the lead: "Change for this MR" and "Attach to a plan". | UC-22 step 5, A3, A5 |
| **Stack** (Phase 2) | The chain with this MR's position. The bottom MR is marked as blocking. | UC-08 A5, UC-11 A2 |
| **Lane** (Phase 3) | The lane, the gate that decided it, the approvals still needed, and "GitLab requires an approval" when GitLab's rules ask for more | UC-15 step 3, E5 |
| **Recorded by hand** (Phase 0) | For an MR entered by hand while no extension reads it: "Entered by hand by Teo. Nothing you record here is sent to GitLab." Then the steps the API allows, as buttons: Ready, Back to draft, Review requested, Changes requested, Approved, Changes pushed, review again, Merged, Closed, Reopened; and quieter: Change the title, Set the Jira key. Review requested opens a sheet to tick the reviewers; Approved and Changes requested a sheet to pick the reviewer, the viewer by default. Each step is recorded at once and counts as a fresh look. The block disappears once an extension reads the MR. | UC-26 steps 4, 5, A1 to A5 |
| **Timeline** | The timeline component, with the rounds and the markers for nudges, commitments, hand-offs, reassignments and urgent marks | UC-04 steps 4 and 5, A4, A5 |

**What the viewer can do**

| Viewer | Actions |
|---|---|
| A reviewer who holds it | Review in GitLab · Commit to a time · Can't review · Snooze · I reviewed it |
| The author or accountable human | The next action from R2 · Nudge · Reassign · Mark urgent · Hand back · Change who reviews this MR |
| The lead of its ticket | Change for this MR · Attach to a plan |
| The verifier (Phase 3) | Open in GitLab · Verified · Concern · Can't verify |
| Anyone else in the team | Open in GitLab. "Take it" when it needs a reviewer or its reviewer missed the target (UC-06 A4, A5). |

**States**

| State | What the member sees |
|---|---|
| Changed since it was opened | A bar on top: "Updated since you opened it", with "Show". The card does not change under the reader. (UC-06 E2) |
| Review in progress | For the author: "Ana started a review" under the status. It is not a response and the clock runs on. (UC-06 A3) |
| Draft | "Draft. No clock and no reminders." The reviewer keeps the assignment when an MR returns to draft. (UC-04 A1, use cases section 7) |
| Merged or closed | The status reads "Merged Tue 14:10" or "Closed". No actions. The timeline is complete. |
| Reopened | The timeline shows a new segment after a marked break. |
| Seen late | The affected intervals carry "seen late", and the card says "Corrected with GitLab's times" (UC-04 A4). |
| Old data | The last-seen stamp, the Held clock, and "Check now". For an MR entered by hand: "Nothing was recorded for this merge request for more than 30 minutes. If it moved in GitLab, record the step below." |
| A step does not fit, or an extension reads the MR | The API's refusal in a banner, for example "This MR is a draft. Mark it as ready first." (UC-26 E4, E5) |
| Very large | Size reads "1,000+ files". |
| Author outside the team | "Sam is not in this team. Balto cannot reach the author." (UC-04 A3) |
| No access or unknown | "You do not have access to this", as in navigation, section 2. |
| GitLab could not be opened | After a link to GitLab was used: "Could not open GitLab?" with "Remind me at my desk" (UC-06 E1). |

**Never**

- No description text, no comment text and no diff. Balto does not have them (constitution article 12). The card shows what the author asks for through its facts: size, ticket, review plan, urgency.
- No list of AI findings, for anyone. The author follows a link to GitLab; the reviewer sees counts (constitution article 20).
- No "Approve" and no "Merge" as Balto actions (constitution article 4). The hand-recorded steps "Approved" and "Merged" (UC-26) only record what already happened in GitLab; they change nothing there.
- No number about how fast a person reviews (constitution article 5).

UC-06 step 2 used to say the card shows the MR's description. That contradicted article 12. The use case was corrected with this specification: see the [overview](README.md#5-amendments-to-other-documents).

## R4 Action sheets

**Use cases:** UC-05 E1, UC-06, UC-07, UC-08, UC-10, UC-16 A3 · **Phase:** 1

**Purpose.** Each action that needs a choice, or that tells another person something, is confirmed in a sheet. The same sheets open from a row, the MR card, the action screen (N1) and, for the reviewer's actions, the panel in GitLab.

Every sheet has the same order: what will happen, the choice, who is told, the button.

```text
Can't review                              Reassign
┌──────────────────────────────────────┐  ┌──────────────────────────────────────┐
│ Can't review !131                    │  │ Reassign !133                        │
│                                      │  │                                      │
│ Why? (optional)                      │  │ Ana has not responded for 6 h 20 min │
│ ( ) No capacity                      │  │ of working time.                     │
│ ( ) Wrong person                     │  │                                      │
│ ( ) Away                             │  │ (●) Ben · available now              │
│                                      │  │     0 reviews today, 3 this week     │
│ Hand off to                          │  │ ( ) Mia · available now              │
│ (●) Ben · available now              │  │     1 review today, 4 this week      │
│     0 reviews today, 3 this week     │  │ ( ) Someone else                     │
│ ( ) Someone else                     │  │                                      │
│                                      │  │ Ana and Ben will be told.            │
│ Ben and Sam will be told. Ben gets   │  │                                      │
│ a fresh response clock.              │  │ ┌──────────────────────────────────┐ │
│                                      │  │ │        Reassign to Ben           │ │
│ ┌──────────────────────────────────┐ │  │ └──────────────────────────────────┘ │
│ │        Hand off to Ben           │ │  │               Cancel                 │
│ └──────────────────────────────────┘ │  └──────────────────────────────────────┘
│               Cancel                 │
└──────────────────────────────────────┘
```

| Sheet | Choices | Who is told | Refusals and special cases | Flow |
|---|---|---|---|---|
| **Commit to a time** | "Within 1 hour", "By end of day", "Tomorrow morning", each with the time it means, for example "By end of day: 17:30" | The author sees the commitment. The next reminder moves to that time. | Already committed in this round: the choices are replaced by "You committed to 15:00. One commitment per round." | UC-07 A1 |
| **Can't review** | An optional reason: No capacity, Wrong person, Away. Then the proposed next reviewer with a reason line, or "Someone else" from the eligible people. | The new reviewer and the author. The new reviewer gets a fresh response clock; the MR's time in review keeps running. | Nobody else is eligible: "Keep it with a commitment" or "Return to Needs reviewer", which tells the author and the admins (E1). Two hand-offs already: "This MR was handed off twice. A third sends it to the admins under Needs attention." (E2). "Wrong person" adds: "You will not be picked for this MR again." (A3). A sparring partner sees: "For this MR only. You stay sparring partner on PAY-123." with a link to step down in the plan (A4). | UC-07 |
| **Take it** | Confirm | The author, and the previous reviewer when there was one | — | UC-06 A4, A5 |
| **Nudge** | Confirm | The holder gets one reminder. The row then shows "Nudged at 10:02". | The holder reached the daily cap: "Ana has had 3 reminders today. Your nudge arrives tomorrow at 9:00.", with Reassign offered (E1). The holder cannot be reached: Reassign offered at once (E3). | UC-08 step 2 |
| **Reassign** | The proposed person with a reason line, other eligible people, or "Someone else" | Both reviewers | The MR changed meanwhile: "Approved a moment ago. Nothing was reassigned." (E2) | UC-08 steps 3 and 4 |
| **Assign anyway** | People marked At capacity, when nobody else is eligible | The chosen reviewer | The sheet says who is back first and when | UC-05 E1 |
| **Mark urgent** | A reason: Incident, or Blocks several people | The reviewer, immediately, even in a review session or outside a review window | The sheet says "The team sees urgent marks. This would be the 3rd this month." | UC-08 A2 |
| **Skip the automated checks** | The same reasons as Mark urgent | The reviewer is assigned at once. Their card shows "Automated checks skipped". | Counted like urgent marks | UC-16 A3 |
| **Hand back** | Confirm. "Round 2 starts with a new response clock for Ana." | The reviewer | The reviewer is now Away: Balto proposes another, and says "Ben will see this is round 2, with the earlier discussion linked." (A3) | UC-10 step 3 |
| **Change who reviews this MR** | The plan editor (R7) for this MR only | As in R7 | — | UC-22 A3 |
| **Verified**, **Concern** (Phase 3) | See R9 | See R9 | — | UC-17 |

Rules for all sheets:

- **The people offered come from the API,** with their availability and their load today and this week. Load is a count of reviews assigned, never a speed (UC-05 notes).
- **"Someone else"** lists the other eligible people, alphabetically. People who are not eligible are listed below, disabled, each with the reason: "off until Mon", "at the limit of open reviews", "not allocated to payments-api".
- **A sheet that would do nothing is not opened.** When an action is not allowed, the control shows the reason in place.
- **After confirming,** the sheet closes, a toast repeats the outcome ("Handed off to Ben. Ben and Sam were told."), and the row updates when the API answers.

Three actions need no sheet, because they tell nobody: Snooze, I reviewed it, and Remind me at my desk. Each confirms with a toast.

## R5 Review session

**Route:** `/session` · **Use cases:** UC-06 A1, UC-09 A3 · **Phase:** 2

**Purpose.** Review several MRs in a row at a natural break, without being interrupted and without choosing what is next.

```text
Compact: in the session                   After a review
┌──────────────────────────────────────┐  ┌──────────────────────────────────────┐
│ ✕ End session              1 of 3    │  │ ✕ End session              2 of 3    │
│ ▬▬▬▬▬▬▬▬▬▬▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭ │  │ ▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▬▭▭▭▭▭▭▭▭▭▭▭▭▭▭▭ │
│                                      │  │                                      │
│ !131 Retry failed webhooks           │  │ ✓ !131 approved                      │
│ Sam · payments-api · PAY-123         │  │   Sam was told: ready to merge.      │
│ 96 lines · ✓ pipeline                │  │                                      │
│ AI findings: 4 answered, 0 open      │  │ Next                                 │
│ ◕ 1 h 15 min past target             │  │ !124 Fix rounding in refunds         │
│                                      │  │ Ben · about 40 changed lines         │
│ ⓘ You are Sam's sparring partner     │  │ Round 2 · ◔ 1 h 50 min left          │
│   on PAY-123.                        │  │                                      │
│                                      │  │ ┌──────────────────────────────────┐ │
│ ┌──────────────────────────────────┐ │  │ │           Continue               │ │
│ │       Review in GitLab ↗         │ │  │ └──────────────────────────────────┘ │
│ └──────────────────────────────────┘ │  │            End session               │
│ [ Commit to a time ] [ Can't review ]│  └──────────────────────────────────────┘
│                                      │
│ Notifications are held while you     │
│ are in a session, for 2 hours at     │
│ most. Urgent MRs still reach you.    │
│                                      │
│ Open the MR card                     │
└──────────────────────────────────────┘
```

**Content.** One MR at a time, in queue order, with the same facts as the top of the MR card. A progress line shows how many of the queue are done.

**Actions**

| Action | What happens | Flow |
|---|---|---|
| Start session | From R1. New notifications are held. | UC-06 A1 |
| Review in GitLab | Opens GitLab. The session waits. | UC-06 step 3 |
| Continue | Serves the next MR once the extension reported the review | UC-06 step 6 |
| Commit to a time, Can't review | The sheets of R4. The session moves on. | UC-07 |
| End session | The summary, then Home. Held notifications arrive. | UC-06 A1 |

**States**

| State | What the member sees |
|---|---|
| Waiting for the review | After "Review in GitLab": "Waiting for your review in GitLab", and "I reviewed it" (UC-06 E3). |
| Queue empty | The summary: "Session done: 3 reviewed, 1 handed off. Nothing is waiting on you." with the sled dog. It lists the MRs, not a duration or a speed. |
| An urgent MR arrives | It is served next, marked Urgent (UC-08 A2). |
| Two hours passed | "Your session has run 2 hours. Held notifications will now arrive." The session can go on. (UC-09 A3) |
| GitLab cannot be opened on this device | "Remind me at my desk" in place of the review button (UC-06 E1). |
| The app is closed mid-session | The session ends. Nothing is lost: the queue is unchanged. |

In Expanded and Wide the session uses the centre of the screen at reading width, with the MR card pane available on the right.

## R6 Review plans

**Route:** `/plans` · **Use cases:** UC-22 · **Phase:** 1

**Purpose.** The tickets a member leads and the tickets they review as sparring partner, with the answer to "who reviews this?" for each.

```text
Compact
┌──────────────────────────────────────┐
│ ◖ Review plans                   +   │
├──────────────────────────────────────┤
│ [ I lead 3 ] [ I spar on 2 ]         │
│                                      │
│ Asked of you                         │
│ ┌──────────────────────────────────┐ │
│ │ Sam asks you to spar on PAY-150  │ │
│ │ Payout reconciliation            │ │
│ │ [ Accept ]        [ Decline ]    │ │
│ └──────────────────────────────────┘ │
│                                      │
│ PAY-123 Payment retries           ›  │
│ payments-api · Sparring · Ana        │
│ 2 open MRs · 3 merged                │
│ ──────────────────────────────────── │
│ PAY-131 Refund rounding           ›  │
│ payments-api · Pool · Ben, Mia, Sam  │
│ 1 open MR                            │
│ ──────────────────────────────────── │
│ Payment refactor                  ›  │
│ payments-web · Sparring · Ben        │
│ ⚠ Waiting for Ben to accept          │
│                                      │
│ ⓘ PAY-101 is done in Jira.           │
│   End its plan?   [End] [Keep]       │
│                                      │
│ ▸ Ended                           6  │
├──────────────────────────────────────┤
│ Home   Plans  Calendar  Inbox  More  │
└──────────────────────────────────────┘
```

In Expanded the list is on the left and the selected plan (R8) on the right.

**Content**

| Part | Shows |
|---|---|
| **Asked of you** | Requests to be a sparring partner, with Accept and Decline (UC-22 step 4). Requests to be someone's general sparring partner (A11). |
| **I lead** | The member's plans: Jira key and summary, or the title for work without a key (A5); project; mode and people; open and merged MRs; a warning when the plan needs repair. |
| **I spar on** | Plans where the member is a sparring partner or stands in. Pool membership is not listed: pool members hear from Balto only when picked (step 4). |
| **Suggestions** | "End the plan?" when the Jira issue is done or no MR was open for ten working days (A7). "Name a stand-in?" when the only partner is off for more than three working days (A4). |
| **Ended** | Past plans, collapsed, kept as history (step 6). |

Tickets without a plan are not listed. Their MRs go to the next developer, which is the normal path (A1).

**Actions:** New review plan (R7) · open a plan (R8) · Accept or Decline · End or Keep on a suggestion.

**States.** Empty, "I lead": "No review plans. Without one, each MR goes to the next developer. Make a plan for a bigger task." with "New review plan". Empty, "I spar on": "Nobody has asked you to be a sparring partner."

## R7 Review plan editor

**Route:** `/plans/new`, `/plans/{id}/edit`, and as a sheet from the MR card and the action screen · **Use cases:** UC-22, UC-05 A9 · **Phase:** 1

**Purpose.** The lead answers "Who reviews PAY-123?" in one screen.

```text
Compact
┌──────────────────────────────────────┐
│ ✕  Who reviews PAY-123?              │
├──────────────────────────────────────┤
│ Project   payments-api          ▾    │
│ Ticket    PAY-123                    │
│           Payment retries            │
│                                      │
│ ┌──────────────────────────────────┐ │
│ │ (●) Sparring                     │ │
│ │ One partner follows the ticket.  │ │
│ │ For bigger tasks.                │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ( ) Pool                         │ │
│ │ Balto picks one of the people    │ │
│ │ you name, for each MR.           │ │
│ └──────────────────────────────────┘ │
│ ┌──────────────────────────────────┐ │
│ │ ( ) Anyone                       │ │
│ │ The next developer. For bug      │ │
│ │ fixes and small changes.         │ │
│ └──────────────────────────────────┘ │
│                                      │
│ Sparring partners                    │
│ ☑ Ana · partner on 0 tickets         │
│ ☐ Ben · partner on 1 ticket          │
│ ☐ Mia · partner on 2 tickets (limit) │
│ ☐ Sam · off 25 to 29 Nov             │
│                                      │
│ ☐ Every partner reviews each MR      │
│                                      │
│ Ana gets one notification and        │
│ accepts or declines.                 │
│ ┌──────────────────────────────────┐ │
│ │            Ask Ana               │ │
│ └──────────────────────────────────┘ │
└──────────────────────────────────────┘
```

In Expanded the editor is a centred column of 480 px, or a dialog when opened from an MR.

**Content and actions**

| Part | Behaviour | Flow |
|---|---|---|
| Project and ticket | The project and the Jira key. Prefilled when opened from an MR. Without a key, a title for the plan. | Step 1, A5 |
| Scope | When opened from an MR: "The whole ticket" or "This MR only" | A3 |
| Mode | Sparring, Pool or Anyone, each with one line on what it suits. Anyone is preselected, or Sparring with the member's general sparring partner when they have one. | Step 2, A11 |
| Partners, for Sparring | The API's proposal first: people on the fewest tickets who are not off in the next five working days. Each person shows their ticket count and their time off as dates. One or several can be ticked. | Step 3 |
| Every partner reviews | A switch, for all MRs of the ticket | A9 |
| People, for Pool | Tick at least two | Step 3 |
| Who is told | Sparring: "Ana gets one notification and accepts or declines." Pool: "Nobody is asked. Each person hears from Balto when picked." Anyone: "Each MR goes to the next developer." | Step 4 |
| Save | "Ask Ana", "Save the pool" or "Use Anyone" | Step 5 |

**States and refusals**

| State | What the member sees | Flow |
|---|---|---|
| A person is at the limit of tickets | Not proposed, shown with "(limit)". The lead may still tick them: "Mia is already partner on 2 tickets. She decides." | E1 |
| The ticket already has a plan | The editor opens that plan. When another member leads it: read only, "Sam leads this plan. Only Sam or an admin can change it." | E2 |
| The lead ticks themselves, or the accountable human | Their row is disabled: "The lead cannot review their own ticket." | E4 |
| Nobody else is allocated to the project | "Nobody else is allocated to payments-api. No plan can be made." with a link to the project | E5 |
| Fewer than two people ticked for a pool | The button is disabled with "A pool needs at least two people." | Step 3 |
| A chosen person is not allocated to the project | Refused by the API, shown under the person | UC-25 E3 |
| Changing a plan | "The change applies to MRs not yet under review. New partners see the ticket's earlier MRs." | A6 |

## R8 Review plan

**Route:** `/plans/{id}` · **Use cases:** UC-22 · **Phase:** 1

**Purpose.** One ticket's plan: the people, their answers, and every MR of the ticket.

```text
Compact
┌──────────────────────────────────────┐
│ ‹  PAY-123                       ⋯   │
├──────────────────────────────────────┤
│ Payment retries                      │
│ payments-api · led by Sam            │
│ Story · High · In progress           │
│                                      │
│ Sparring                             │
│ (A) Ana · accepted                   │
│ (T) You · accepted                   │
│ One of you reviews each MR.          │
│                                      │
│ Open                                 │
│ !131 Retry failed webhooks        ›  │
│ (T) You · ◕ 1 h 15 min past target   │
│ !138 Retry backoff config         ›  │
│ Sam · draft                          │
│                                      │
│ Merged                               │
│ !118 Webhook retry table · Ana    ›  │
│ !121 Retry worker · Ana           ›  │
│ !126 Retry metrics · You          ›  │
├──────────────────────────────────────┤
│ [ Step down ]                        │
└──────────────────────────────────────┘
```

**Content.** The ticket (key, summary, and Jira details when known), the lead, the mode, the people with their answer (asked, accepted, declined, off until a date, standing in), and the ticket's MRs: open ones with holder chip and clock chip, then merged ones with who reviewed each.

**Actions**

| Who | Action | What happens | Flow |
|---|---|---|---|
| Lead | Change | R7 | A6 |
| Lead | End the plan | Confirm. The plan and its MRs stay as history. | Step 6 |
| Lead | Attach an MR | Pick one of the lead's open MRs in the project | Step 5 |
| Lead | Name a stand-in | Pick a person for the period a partner is off | A4 |
| Partner | Accept, Decline | The lead is told | Step 4 |
| Partner | Step down | Confirm: "Sam will be told. MRs you hold now stay with you." | A6 |
| Admin | Change, End | As the lead | E2 |

**States**

| State | What the member sees | Flow |
|---|---|---|
| A partner declined or did not answer | "Ana declined. Balto proposes Ben." with "Ask Ben" and "Pick someone else". Until someone accepts: "MRs are assigned as in Anyone." | A2 |
| The only partner is off | "Ana is off until 2 Dec. Single MRs go to a stand-in." After three working days: "Name a stand-in". | A4 |
| A person was removed from the team or the project | "Mia is no longer in payments-api and was taken out of this plan." With nobody left: "MRs are assigned as in Anyone until you repair the plan." | E3 |
| Nobody in the pool was free | On the MR: "Standing in: nobody in the pool was free." | E7 |
| The lead left the team | "This plan ended because its lead left. Its open MRs are under Needs owner." | E6 |
| An MR carries two tickets' keys | On the MR: "Plan of PAY-123 applies. Also mentions PAY-131." | Use cases section 7 |
| Ended | Read only, marked "Ended 14 Nov" | Step 6 |

**Never.** The plan shows who reviewed which MR. It does not show how long each person took.

## R9 Verification

**Where:** the "To verify" section of R1, and the MR card · **Use cases:** UC-17 · **Phase:** 3

**Purpose.** A named person looks at a change that merged without a reviewer, and records what they found.

```text
Compact: the MR card of a merged Low-lane MR
┌──────────────────────────────────────┐
│ ‹  infra-modules !412           ↗ ⋯  │
├──────────────────────────────────────┤
│ Update lodash to 4.17.22             │
│ Agent · Low lane                     │
│                                      │
│ (T) To verify: you                   │
│ ○ 6 h 40 min left                    │
│ Merged Tue 14:10 without a reviewer  │
│                                      │
│ ⓘ You are next. Work type:           │
│   dependency updates.                │
│ ──────────────────────────────────── │
│ Directed by Ben · 14 lines           │
│ ✓ Pipeline passed                    │
│ AI findings: 0 open                  │
│ Lane: Low · decided by gate 5,       │
│ track record                         │
├──────────────────────────────────────┤
│ ┌──────────────────────────────────┐ │
│ │        Open in GitLab ↗          │ │
│ └──────────────────────────────────┘ │
│ [ Verified ]  [ Concern ]  [  ⋯  ]   │
└──────────────────────────────────────┘
```

**Actions**

| Action | What happens | Flow |
|---|---|---|
| Open in GitLab | The merged MR | Step 2 |
| Verified | One tap, then a toast. Recorded with who and when, and added to the work type's track record. | Steps 3 and 4 |
| Concern | A sheet with a short note, and the consequence spelled out: "Ben's next action becomes Fix or revert. The Low lane for dependency updates is suspended until the team restores it." | A1 |
| Can't verify | The hand-off sheet of R4 | A4 |

The note on a concern is Balto's own short text. The field says "Describe the concern. Do not paste code."

**States**

| State | What the member sees | Flow |
|---|---|---|
| Past the verification target | The clock chip in "past target". A reminder was sent; then the verification is reassigned. | E1 |
| Reverted before it was verified | The item leaves the queue. The card reads "Reverted before verification". | E2 |
| Nobody is eligible to verify | The MR is listed under "Needs reviewer in the team", marked "To verify". | E3 |
| Not sampled, or waived | Not in anyone's queue. The card reads "Not sampled" or "Verification waived by the team". | A2, A3 |

**Never.** The accountable human is never offered as verifier, and never sees the verify actions on their own MR (UC-17 step 1).
