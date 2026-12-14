# UX next: the gate made visible

The proposal of 13 December 2026 for the side panel's look and behaviour. **It was built the same day, all five phases.** [ux.md](ux.md) now describes the screens as they are, and [use-cases.md](use-cases.md) holds the criteria, each named by a test. This document stays as the record of why: what was weak, the directions considered, the design language, the mock. Section 14 says what was built differently.

[Documentation index](README.md)

![The nine proposed screens and the kit](ux-next.png)

The picture is a screenshot of [ux-next.html](ux-next.html), the mock the screens were built from, with made-up data. The screens as built are in `e2e/screenshots/` after `bash extension-jura/scripts/e2e.sh`.

## 1. What was weak

From the screenshots of the screens as they were.

| What you saw | What it cost you |
|---|---|
| Grey cards, pill tabs, a chat bubble (the blue primary went when your palette came in) | The structure is any panel's. Nothing says that this one stands between an agent and your Jira |
| Four tabs of equal weight | The top line is spent on places you rarely go. The conversation's name is cut to "CALL s…" in a chip under the prompt |
| A call is a small grey line; a refusal is the same line with red words | You cannot see where a call was stopped, or by whom, without reading the note |
| The scope is "ATK · no board", in grey, 12 px | What Claude may do right now, the most important fact, is the quietest thing on the screen |
| The card's button says "Approve" | You approve a word, not an act. "Approve, don't ask again here" is a pale link beside it |
| The time an approval has left is shown in its last minute only | A card can expire while you read another |
| A changed description is the old text struck through, then the new text | You compare two paragraphs by eye |
| Access is 24 rows of "Off Ask Allow" | A wall of 72 words. Nothing says what the policy adds up to |
| An empty conversation is an icon and two grey lines | The three kept prompts that are there from the start are hidden behind `/` |
| The bridge, Jira's sign-in and the gate have no sign until one fails | A broken link shows as an error after you sent a prompt |

## 2. Directions considered

| | Direction | For | Against |
|---|---|---|---|
| A | **A new skin.** The same screens, new colours and type | Cheap, no behaviour changes | Stays generic: the structure is what makes it look like every panel |
| B | **The gate made visible.** The look is built from what only Jura has: the chain of three links, the gate's six steps, the policy, and who decided | Each new element answers a question you have. Looks like nothing else because nothing else has these facts | Touches the conversation, the card, Access and Activity; four small additions under the view (section 9) |
| C | **A workbench.** Two panes: the conversation, and an inspector with Access and Activity | Good in a tab | The side panel is 400 px. Most of the time there is room for one pane |

**Taken: B.** C's second pane is kept as the wide layout of section 6.9, last in the plan.

## 3. Principles

They are now [ux.md](ux.md), section 1.

1. **The conversation is the home.** One line of header, no tabs. Access and Activity are places you step into and back from.
2. **What Claude may do is said in words, always in sight,** on the line above the prompt.
3. **Every call shows how it ended, and a stopped one shows where:** at which of the gate's six steps, and whether the gate, you or Jira said no.
4. **A button says what will happen in Jira,** not "Approve".
5. **Colour says who.** Petrol is you. Amber, the palette's "pending", is what waits for you. Light blue is Jira's data. Green and red are the gate's two verdicts. Yellow is the brand, and appears on what you press. Nothing is coloured for decoration.
6. **Shape before colour.** Every state has its own shape, so it reads in grey, in forced colours and to someone who does not see red and green apart.
7. **Calm until it matters.** The panel is pale petrol and dark petrol. Amber appears when Claude asks; the composer is coloured only when a change can happen without asking.
8. **It suggests, you decide.** What the open tab shows and Claude may not use is offered once, above the prompt. Built.

## 4. The design language

### 4.1 Three voices

| Voice | Face | Used for |
|---|---|---|
| **You** | Sans, 13.5 px, weight 620, with a 2 px ink bar at the left | Your prompt. No bubble |
| **Claude** | Serif, 14.5 px, line height 1.56 | Claude's words, and the two places where Jura speaks in a whole sentence: the empty conversation and the policy in sum |
| **The machine** | Mono, 11 to 11.5 px | What is exact: issue keys, counts, times, labels of the card, the receipt, the gate's steps |

The faces are the system's: `ui-sans-serif`, `ui-serif` (New York on a Mac, Cambria or Georgia on Windows), `ui-monospace`. No font file is added (decision U2).

Sizes: 24 serif for a screen's one headline, 17 serif for the policy in sum, 15 sans for a card's title, 13 for controls, 12.5 for call rows, 11 mono for labels. Numbers are tabular. Paragraphs use `text-wrap: pretty`, headlines `balance`.

### 4.2 Colour by who

The colours are the palette you gave on 13 December 2026, used by its pairs. A pair such as `petrol8-postfinancegelb` is its first colour in the light theme and its second in the dark, so each theme is designed and neither is the other inverted.

| Means | Pair |
|---|---|
| The panel | `petrol1-petrol10` |
| A card, the header, the composer | none: white, and `petrol9` |
| Text that goes to Jira, group heads | `petrol2-petrol10` |
| Hairlines; control borders | `petrol3-petrol8`; `petrol5-petrol7` |
| Text; second and third level | `petrol11-weiss`; `petrol8-petrol3`; `petrol7-petrol5` |
| **You:** the button that acts, Send, the chosen mode, a chosen radio | `petrol8-postfinancegelb`, with `postfinancegelb-petrol8` on it: petrol with yellow words in light, yellow with petrol words in dark |
| **What waits for you:** the card's hairline and kicker, the waiting node, a hot boundary line | `pending2-pending2`; `pending3-pending1` as text; `pending1-pending3` as wash |
| **Jira's data:** keys, projects, boards, the edge of text that goes to Jira | `hellblau8-hellblau2` on `hellblau1-hellblau9` |
| **What Jura tells you:** a suggestion | `info2-grau1` on `info1-info2` |
| The gate let it through; added text | `success3-success2`; `success4-success1` as text on `success1-success4` |
| Stopped; removed text; a delete; a change made without asking | none: `danger3`, `danger2`; `weiss-danger4` on a red button |

- **The base values are stand-ins.** The pairs came without them. The picture and the extension use close guesses, in one block each (`src/ui/jura.css`, the mock's first rule), for you to replace (decision U9).
- The palette has no pair for a white surface, and none for danger but `weiss-danger4`. Those are made from base colours. If the palette has pairs for them, they take their place.
- Every text pair is to meet WCAG AA (4.5 to 1; 3 to 1 for large text and for the shapes) with the real values. The build checks the pairs (section 8).

### 4.3 Shape, space, depth

- **Shapes.** A read is a small dot. A change is a dark diamond. A call that waits is an amber ring. A stopped call is a red ring with a bar through it. The gate itself is a diamond wherever it is drawn: in the chain, in Setup.
- **Space.** A 4 px grid. 16 px at the panel's edges. A click target is at least 28 px high, 24 px for a chip's cross.
- **Radius.** 6 for chips, 8 for controls, 12 for cards, 14 for the composer.
- **Depth.** Layers differ by tone, like strata, not by shadow. One shadow exists: the amber glow under a card that waits.

### 4.4 Motion

| Where | What moves | How long |
|---|---|---|
| A call row, a card | Fades and rises 4 px in (`@starting-style`) | 140 ms |
| A card answered | Folds into its call row (a view transition) | 180 ms |
| Stepping into Access or Activity, and back | The screen slides 12 px and fades (a view transition) | 160 ms |
| Reads folding and opening | Height (`interpolate-size`, `::details-content`) | 160 ms |
| The card's time left | The hairline at its top shortens, once a second | |
| Claude works | The words of the status line shimmer | |

Nothing loops but the last two, and both stop with `prefers-reduced-motion: reduce`, where every transition is also off. A card never pulses.

### 4.5 What the platform gives

The side panel runs in Chrome only, so the stylesheet uses what Chrome has and adds no library: `light-dark()`, OKLCH and `color-mix`, the Popover API with anchor positioning for menus and the switcher, `@starting-style`, same-document view transitions, container queries for the wide layout, `field-sizing`, `interpolate-size`, `text-wrap`. `minimum_chrome_version` rises from 123, where the palette's `light-dark()` put it, to 131 (decision U5).

## 5. Five elements that are Jura's own

| Element | Where | What it tells you |
|---|---|---|
| **The chain** | The header, Setup, Settings | Three marks joined by two lines: Jira, the gate in this browser, Claude Code in the container. All answer, or one is a red ring with a dotted line to it. A click says what to do |
| **The boundary line** | Above the prompt | What Claude may do now, in words: "ATK · board 3 · reads · comments ask you". Three temperatures: cold (no change can happen), asks (a change needs your click), hot (a change can happen without asking; the only time the composer is coloured) |
| **The node and the gate trace** | Each call row, each line of Activity | The node's shape is how the call ended. A stopped call adds six ticks: catalogue, policy, scope, approval, guard, Jira. The ticks it passed are petrol, the one that stopped it is red and taller, the ones it never reached are empty |
| **The card that says what happens** | The conversation | "Post comment", "Save 3 fields", "Delete comment". A hairline across its top is the time left. The text that goes to Jira sits on a light blue edge; what is removed is red, what is added is green |
| **The fingerprint** | Access, Setup | 24 cells, one for each operation, in the catalogue's three groups. Petrol: a read allowed. Amber: asks. Red: a change without asking. Empty: off. You see a policy, and compare two presets, at a glance |

## 6. The screens

### 6.1 The header and the places

One line, 44 px:

| Element | What it does |
|---|---|
| The mark | Jura's peaks. No name beside it |
| **The conversation's name** and a caret | As much of the first prompt's first line as fits. Opens the switcher: the conversations with their node (works, waits for you, idle), **New conversation**, and for each, Close. It carries the count of approvals that wait in other conversations |
| **The chain** | Section 5. Opens a small sheet: one line for each link, with the address and who you are, the container's name, and what to do when a link is broken ("Sign in to Jira in a tab", "Start the bridge and paste its code") |
| Activity, Access | Two icon buttons. Each opens its screen in place of the conversation, with a back arrow at the left of the header. Escape goes back |
| **…** | Keep this prompt · Settings · Disconnect |

The four tabs are gone (decision U3). The count that the Agent tab carried stays on the toolbar icon and moves to the switcher.

### 6.2 Setup (JA-01, JA-02)

A headline in Claude's voice: "Claude works in your Jira. You hold the gate." Then the chain, drawn downward as three stations on one line that fills with ink as you go:

1. **Your Jira.** The address field and **Allow and check**. Done: "example.com/jira · signed in as …".
2. **The gate, in this browser.** The projects Jira lists, as a list to choose from; under it "Claude starts Read only: ten reads, no change." with the fingerprint; **Use ATK**. The boards of that project are offered next, to add or to leave.
3. **Claude Code, in your dev container.** The command with a copy button, the code field, **Connect**. A code that is pasted connects without the button.

The steps, the checks and the words about Chrome's permission stay as they are.

### 6.3 Agent: the conversation (JA-03 to JA-05, JA-09 to JA-11)

**An empty conversation** says the bounds first, as a headline: "What should Claude look at in Atlas Kit?", then "This conversation is in Plan. Claude reads and proposes; nothing changes in Jira." Then the kept prompts as rows, each with its `/name`; a click fills the prompt. Above the prompt, when the open tab shows a board or a project Claude may not use, the suggestion (built, JA-10.3): "The board **ATK board** is open in your tab. Claude cannot use it yet. **Add board** · **Not now**". When it shows an issue or a board in scope: "ATK-7 is open in your tab · **Ask about it**".

**A turn** reads from top to bottom:

| Element | What it is |
|---|---|
| **Your prompt** | Your voice, with the ink bar |
| **Reads, folded** | Every run of reads that went through, between two pieces of Claude's text, is one row: "Read 13 things in ATK · 2 searches · 11 issues". It opens to the rows. One read alone stays a row |
| **Claude's words** | Claude's voice. An issue key in scope is a blue mono chip that links to the issue; markdown as today |
| **A change** | Always its own row, never folded: the diamond, the operation, the key, and "you approved" or "allowed" |
| **A stopped call** | Always its own row: the red node, the operation, what it was about, "stopped at Scope" and the trace. A denial says "you denied: " and your reason |
| **A call that waits** | The amber ring and "waits for you", with its card under it |
| **The receipt** | When the turn ends, one mono line under a dashed rule: "13 reads · 2 changes · 2 stopped", and at the right the time and how long it took. Counts only |
| **The status line** | While Claude works: the operation that is on its way, in words ("Searching issues…"), or "Claude is writing…". While a card waits: "Waiting for you", and at the right how long Claude has held the call |

### 6.4 Agent: the card (JA-08)

| Part | What it shows |
|---|---|
| **The hairline** | The time left of `approvalMinutes`, from the moment the card appeared. Amber; red in the last minute, when the words "0:45 left" turn red too |
| **The kicker** | "CLAUDE ASKS", or "CLAUDE ASKS TO DELETE" in red for an ask-only operation. At the right "1 of 3 · 8:12 left" |
| **The title** | The act and its object: "Add a comment to ATK-1". Under it the issue's summary |
| **A short field** | Before and after as two lozenges: `Medium → High`. A list as its values, an added one green with `+`, a removed one struck |
| **A long text** | On a blue edge, labelled "Goes to Jira as written, in your name". A changed text is shown whole, word by word: removed words red and struck, added words green. The label counts them: "2 words out, 9 in". A switch shows the new text alone |
| **A delete** | What will be deleted, struck, on a red edge, with who wrote it and when if Jira said so. "Jira cannot bring it back. Deleting always asks." |
| **The buttons** | The act, in petrol with the yellow words: **Post comment** · **Deny…** · **Post all 3** when several alike wait · a caret with "Post, and don't ask again in this conversation". A delete: **Delete comment** in red, **Deny…**, and nothing else |
| **Deny…** | Opens the reason field, with three reasons to click that you can edit: "Not now", "Wrong issue", "Say it differently". Claude reads the reason |

Keyboard: a card that appears takes focus as a region, never on a button, and only when you are not typing. With focus in a card, Ctrl or ⌘ with Enter does the act and Ctrl or ⌘ with Backspace opens Deny. The keys are shown on the buttons. Enter in the prompt never answers a card.

An answered card folds into its call row.

### 6.5 Agent: the composer

| Element | What it does |
|---|---|
| **The boundary line** | Section 5. A click opens Access. Its words come from the policy module, not from the view |
| **The field** | As today. While a turn runs it is one line: "Answer the card, or stop" or "Claude is working" |
| **+** | This issue, this board (when the active tab shows them), a kept prompt. An attached issue or board is a blue chip in the bar |
| **Plan · Act** | The two words, the chosen one in petrol. Shift with Tab switches it |
| **Send / Stop** | Petrol, as every act of yours |

The switcher, the scope chip and the `…` menu leave the bar.

### 6.6 Access (JA-06)

1. **In sum.** The policy as a sentence in Claude's voice: "Claude reads **Atlas Kit** and **board 3**. It may **add a comment** when you approve it. Everything else is off." Then the fingerprint, large, and its count: "10 read · 1 asks · 0 without asking · 13 off".
2. **Where.** Projects, boards, custom fields as blue tokens. **+ Add** opens a list with a filter field, from what Jira lists. "All projects" and "All boards" are at the end of that list and ask first, as today.
3. **What, to start from.** The three presets as a list to choose from, each with its fingerprint and one line: "Claude looks and proposes. Nothing changes." When the lines below are your own, none is chosen and the header says "Custom".
4. **What, line by line.** A matrix: one row for each operation, three columns **Off · Ask · Allow**, one filled dot in each row. You read a column down. The dot is grey for off, amber for ask, red for a change that is allowed, petrol for a read that is allowed. Ask-only rows have a lock in the Allow column. The three groups fold; a folded group says its count: "Change · 10 · 3 ask · 1 without asking". The column heads stay in sight while you scroll.
5. **Limits,** as two sentences with a number in each: "After **20** changes in one turn, every further one asks." "An approval waits **10** minutes for you."

Setting a change to Allow asks first, as today.

### 6.7 Activity (JA-07)

A ledger, not cards. Filters **All · Changes · Stopped** and a field that finds an issue key. A day is a ruled line with its counts: "Today · Sunday 13 December · 17 calls · 2 changes". Under it the lines by conversation, newest first; a conversation that is still open is named, one that is closed is "A conversation since closed" (the log keeps no text).

A line: the time, the node, the operation, the keys in blue, the field names, and at the right "allowed", "**you approved**", "you denied", "stopped at Scope", "nobody answered". Reads of one operation in a row are one line: "Read an issue × 11". A line opens to its passage: the six steps as a labelled bar, where it stopped and who decided, in words made from the line's code.

Export and "Clear the log" are in the header's `…`.

### 6.8 Settings

Its sections stay. It takes the new type, tokens and controls, and the chain at its top with the two addresses.

### 6.9 Wide

When the page is 760 px or wider (opened in a tab), the conversation keeps 520 px at the left and Access or Activity opens beside it at the right instead of in its place. A container query; no second page.

### 6.10 The keyboard

| Keys | Does |
|---|---|
| Ctrl or ⌘ with K | A list of every action with a filter field: the conversations, New conversation, Plan or Act, Access, Activity, Settings, the kept prompts |
| Shift with Tab, in the prompt | Plan or Act |
| Ctrl or ⌘ with Enter, in a card | The act |
| Ctrl or ⌘ with Backspace, in a card | Deny |
| Escape | Back from a screen, a list or a sheet |

## 7. Words

New or changed words, for [glossary.md](glossary.md) when built.

| Word | Meaning |
|---|---|
| **The chain** | Jira, the gate, Claude Code: the three links, and the mark that shows them |
| **The boundary line** | The line above the prompt that says what Claude may do now |
| **Cold, asks, hot** | The boundary's three temperatures |
| **Stopped** | A call that did not go through, whoever said no. Replaces "refused" and "not allowed" on the screens; the codes Claude gets do not change |
| **The trace, the passage** | The six ticks; the same, opened, with the steps' names |
| **The receipt** | The line of counts that ends a turn |
| **The fingerprint** | The policy as 24 cells |
| **In sum** | The policy as a sentence |

## 8. Accessibility

- A state is never colour alone: four node shapes, a lock, a struck word, words beside every trace.
- The trace has a text for screen readers: "stopped at step 3 of 6, Scope".
- A card is a region with a name; its arrival is announced once, politely. It never takes focus from a field you type in.
- The matrix is a group of radio buttons for each operation, with the operation as its name. Arrow keys move in a row.
- AA contrast in both themes. A test computes each text and shape pair of section 4.2 from the stylesheet's tokens.
- `prefers-reduced-motion`, `prefers-contrast: more` (hairlines become `--line-2`, washes go) and `forced-colors` (nodes and dots drawn with borders in system colours) each have a rule and a look in the end-to-end test.
- Everything works at 320 px wide and at 200 percent zoom.

## 9. What changes under the view

The look needs four facts the view does not have today. None is a rule moved into a view (JR-12): each is computed where its rule lives.

| For | What is added | Where | Rules touched |
|---|---|---|---|
| The trace, "stopped at Scope" | The refusal's code on the `outcome` event: `code: string \| null`, one of the codes the gate already answers. The view maps a code to a step | `shared/protocol.ts`, `bridge/conversation.ts`; the map in `shared/` | None. A code is not text. The protocol stays version 1: the field is optional |
| The receipt's time; the status line's "held" | A time on the `prompt`, `call` and `done` events: `at` | The same two files | None |
| The boundary line, the policy in sum, the fingerprint | `boundary(policy, mode)` → where, what, temperature; `sum(policy, names)` → the sentence's parts; `cells(policy)` → 24 modes | `policy/` (pure). `changesAllowed` and `scopeWords` are replaced by `boundary` | JR-12 kept: the words are made beside the policy |
| The button's words | `act` for each change in the catalogue: "Post comment", "Save {n} fields", "Delete comment" | `shared/catalogue.ts` | None |
| The card's hairline | `at`, already kept with a waiting approval, passed on in what the page gets | `engine/jura.ts` | None |
| The chain's Jira link | What Jira last answered to a call or a check: `ok`, `not_signed_in`, `unreachable`, kept in session storage | `engine/store.ts`, set where `jira/port.ts`'s answer comes back | JR-13 kept: in storage, not in memory |
| The word diff | A pure function over two texts, by words, with a size limit above which the two texts are shown one under the other | `ui/diff.ts` | JR-10 kept: text stays text |

Nothing new reaches Jira, nothing new leaves the browser, no permission is added, no dependency is added.

## 10. Proposed acceptance criteria

As proposed. All are in [use-cases.md](use-cases.md) now, **Proven**, some reworded there to what was built; that document is the one to trust.

| | Criterion |
|---|---|
| JA-02.7 | The header shows the chain. A link that does not answer is marked, and its sheet says what to do: sign in to Jira, or start the bridge and paste its code |
| JA-03.8 | A turn that has ended shows a receipt: how many reads, changes and stopped calls, and when. It holds counts only |
| JA-03.9 | While Claude works, the status line names the operation on its way; while a card waits, it says "Waiting for you" |
| JA-04.5 | The header names the conversation shown. The switcher lists each with whether Claude works in it or it waits for you, in a shape and in words, and carries the count of approvals that wait elsewhere |
| JA-05.10 | A stopped call's row says at which of the gate's steps it stopped. The `outcome` event carries the refusal's code and no text of Jira's |
| JA-05.11 | Reads that went through, in a row between Claude's words, fold into one row with their counts. A change, a stopped call and a call that waits are never folded |
| JA-06.8 | Access says the policy in a sentence and as a fingerprint. Both, and the boundary line above the prompt, are made by the policy module |
| JA-06.9 | The boundary line is hot exactly when a change can be made without asking in the shown conversation's mode, and says which |
| JA-06.10 | Each operation's mode is a group of radio buttons named by the operation. Allow is not offered for an ask-only operation |
| JA-08.9 | The card's first button names the act ("Post comment", "Delete comment"), in words from the catalogue |
| JA-08.10 | The card shows the time left from the moment it appears, as a line and in words |
| JA-08.11 | A changed text is shown whole with its removed and added words marked. The new text can be read alone. Above a size limit the two texts are shown one under the other |
| JA-08.12 | A card takes focus only when no field is being typed in, and never on a button. With focus in a card, Ctrl or ⌘ with Enter does the act. Enter in the prompt never answers a card. A delete has no "all" and no "don't ask again", as today |
| JA-11.4 | An empty conversation lists the kept prompts and, when the active tab shows one, the open issue or board |
| JA-14.1 | Ctrl or ⌘ with K lists every action with a filter; each can be done from the keyboard |
| JA-14.2 | Every text and shape meets AA contrast in both themes; no state is colour alone; with reduced motion nothing moves |

JA-14, "Work from the keyboard, see it in any setting", was a new use case.

## 11. Plan

All five were built in one go on 13 December 2026: tests first, the screens, the documents, `npm run verify` green.

| Phase | What | Criteria | Under the view |
|---|---|---|---|
| **U1 Language and frame** | The three voices, the shapes (the palette is in already); the header with the switcher; Access, Activity and Settings as places; the boundary line; `minimum_chrome_version` 131; the contrast test | JA-04.5, JA-06.9, JA-14.2 | `boundary` in `policy/` |
| **U2 The conversation** | The turn, the nodes, the trace, folded reads, the receipt, the status line, the empty conversation | JA-03.8, JA-03.9, JA-05.10, JA-05.11, JA-11.4 | `code` and `at` on events |
| **U3 The card** | The act on the button, the hairline, lozenges, the word diff, the delete card, Deny's reasons, the keys | JA-08.9 to JA-08.12 | `act` in the catalogue; `at` passed on; `ui/diff.ts` |
| **U4 Access and Activity** | In sum, the fingerprint, the tokens and their lists, the presets, the matrix, the limits; the ledger, its filter and the passage | JA-06.8, JA-06.10 | `sum` and `cells` in `policy/` |
| **U5 Chain, Setup, keys, wide** | The chain and its sheet; Setup as stations; Ctrl or ⌘ with K; the wide layout; motion; forced colours and high contrast | JA-02.7, JA-14.1 | Jira's last answer in session storage |

U1 alone already changes how every screen looks. U2 and U3 carry most of the use. Each phase leaves the extension whole.

**Tests.** The view tests (`src/ui/ui.test.ts`, jsdom) follow the new structure; jsdom has no Popover API and no view transitions, so both are used behind a check and the tests run the plain path. The end-to-end test takes the screenshots again, adds the dark theme, reduced motion and forced colours, and gets the selectors that change with the tabs.

## 12. Decisions

Taken by recommendation. Say so and any is changed before it is built.

| | Decision | Taken | The other way |
|---|---|---|---|
| U1 | The direction | B, the gate made visible | A new skin only |
| U2 | Type | Three voices from the system's faces; no font file | One bundled mono or serif for the same look on every computer: a file and a licence, which JR-14 puts to you |
| U3 | Tabs | Gone: a header, and places you step into | Keep four tabs, restyled |
| U4 | The primary colour | Petrol 8, yellow in the dark, from your palette. Light blue is Jira's data only | |
| U5 | Chrome | 131 or later | Stay at 123 and do without anchor positioning and `interpolate-size` |
| U6 | The protocol | `code` and `at` added to events as optional fields, version 1 kept | Version 2 |
| U7 | Keys on a card | Only with focus in the card; never Enter alone | A single key, or no keys |
| U8 | Claude's words in serif | Yes | Sans for Claude too: one token, and the voices are two |
| U9 | The palette | Yours, by its pairs. Built already in the extension as it is | **Its base values are stand-ins until you give the real ones** |

**For you:** the palette's base values (U9); U2's font question; and whether U3 and U8, the two that change the feel most, are what you want. The mock shows both.

## 13. Not in this plan

- **A card for an issue when you point at its key** (summary, status, assignee). The page would have to be given issue text that today only passes through the gate to Claude. It needs a use case of its own.
- **A notification from Chrome when a card waits and the panel is hidden.** It needs the `notifications` permission.
- **Undo.** Jira has none for most changes; the receipt and Activity say what was done.
- **Sounds.**

## 14. What was built differently

| Proposed | Built | Why |
|---|---|---|
| A row and a card fade in; an answered card folds into its row | Neither. A place slides in; the status line and the card's time move on; nothing else | The view is drawn anew on every change: an entry fade would run every time |
| The Popover API with anchor positioning, `interpolate-size`; Chrome 131 | The menus and lists as before; a fold opens at once; Chrome 123 | They work without, and jsdom has neither. U5 is not needed |
| A `+` in the composer for this issue, this board, a kept prompt | The chips stay in the bar; kept prompts by `/` and on the empty conversation | One click less, and always in sight |
| The status line in the progressive: "Searching issues…" | The operation's own words: "Search issues…" | One set of words for an operation |
| Every run of reads folds | Two or more fold; one read stays a row | A fold of one hides nothing |
| JA-05.10: the event carries "no text of Jira's" | It carries the code beside the note it always had | The note for a refusal by Jira is Jira's own words, shortened, as before |
| The card's time left ticking once a second | The time is moved on where it stands, without drawing the view again; and what you type in a card is kept across any redraw | Found by the end-to-end test: a reason being typed was lost. And a redraw each second would undo a selection |
| Stand-in amber `#F5A623`, red `#D2323C`, borders on `petrol5-petrol7` | `#CC7A00`, `#C4262F`, `petrol6-petrol6` | The contrast test: marks and control borders at 3 to 1 |

Not built, as section 13 said: an issue's card when you point at its key, a notification from Chrome, undo, sounds.
