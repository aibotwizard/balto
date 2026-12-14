# UX, as built

The screens of the side panel, and their words. The end-to-end test takes a screenshot of each into `e2e/screenshots/`. The design was proposed in [ux-next.md](ux-next.md), which keeps the reasons and the mock; this document says what is there.

[Documentation index](README.md)

## 1. Principles

1. **The conversation is the home.** One line of header, no tabs. Access, Activity and Settings are places you step into and back from.
2. **What Claude may do is said in words, always in sight,** on the line above the prompt.
3. **Every call shows how it ended, and a stopped one shows where:** at which of the gate's six steps, and whether the gate, you or Jira said no.
4. **A button says what will happen in Jira,** not "Approve".
5. **Colour says who** (section 9).
6. **Shape before colour.** Every state has a shape of its own and words beside it.
7. **Calm until it matters.** Amber appears when Claude asks; the composer is coloured only when a change can happen without asking.
8. **It suggests, you decide.** What the open tab shows and Claude may not use is offered once; a click adds it.
9. **A change is shown before it is made,** in Jira's words, and the conversation is the record.

### Three voices

| Voice | Face | Used for |
|---|---|---|
| **You** | Sans, 13.5 px, weight 620, a bar at the left | Your prompt. No bubble |
| **Claude** | Serif, 14.5 px | Claude's words, and where Jura speaks in a whole sentence: the empty conversation, the policy in sum, Setup's headline |
| **The machine** | Mono, 11 to 11.5 px | What is exact: issue keys, counts, times, the card's labels, the receipt, the gate's steps |

The faces are the system's (`ui-sans-serif`, `ui-serif`, `ui-monospace`); no font file.

### Five marks that are Jura's own

| Mark | Where | What it tells you |
|---|---|---|
| **The chain** | The header, Settings | Jira, the gate in this browser, Claude Code in the container: three marks, two lines. A link that does not answer is a red ring with a dotted line to it |
| **The boundary line** | Above the prompt | What Claude may do now: "ATK · board 3 · reads · comments ask you". Cold, asks, or hot |
| **The node and the gate trace** | Each call row, each line of Activity | A dot: a read. A diamond: a change. An amber ring: waits for you. A red ring with a bar: stopped. A stopped call adds six ticks: catalogue, policy, scope, approval, guard, Jira; the one that stopped it is red and taller |
| **The card that says what happens** | The conversation | "Post comment", "Save changes", "Delete comment"; a line across its top is the time left |
| **The fingerprint** | Access, Setup | 24 cells, one for each operation, in the catalogue's three groups. Petrol: a read allowed. Amber: asks. Red: a change without asking. Empty: off |

## 2. The frame (JA-02.7, JA-04.5)

One line of header, 44 px:

| Element | What it does |
|---|---|
| The mark | Jura's peaks |
| **The conversation's name** and a caret | Opens the switcher: each conversation with its node and "working" or "waits for you"; **New conversation**; **Close this conversation**. An amber count says how many approvals wait in other conversations |
| **The chain** | Opens a sheet with one line for each link and what to do about a broken one: "Sign in to Jira in a tab, then send again", "Start the bridge and paste its code under Settings" |
| Activity, Access | Two icon buttons. Each opens its place |
| **…** | Keep this prompt · Every action… · Settings · Disconnect |

A place has its own line: a back arrow, its name, a hint. On a page 760 px or wider, the place opens beside the conversation; narrower, in its stead. Before setup is done, only Setup is shown. The toolbar icon counts the approvals that wait.

## 3. Setup (JA-01, JA-02)

"Claude works in your Jira. You hold the gate." Then three stations on one line that fills as you go; the station you are at is a diamond.

1. **Your Jira.** Opened on a tab of your Jira: "The open tab looks like a Jira: …" and one button that says what it takes, **Allow and use ATK** (or **… the open board's project**, or **… this Jira** when the page names no project); under it, "Or another address:" with the field. Opened elsewhere: "Open Jura on a tab of your Jira, or type its address.", the address field and **Allow and check**. Chrome asks for that one address during the click. Then: "Signed in as … at https://…".
2. **The gate, in this browser.** Done already when the click took the tab's project (JA-01.7). Else a field, "Find a project by key or name", and under it the list of every project Jira lists, which narrows as you type; the open tab's project is first, marked "open in your tab". A click, or Enter for the first one found, chooses. A line says how many there are, and when only the first 100 are drawn. "Claude starts Read only: ten reads, no change.", with the fingerprint. Done, it offers that project's boards, one click each.
3. **Claude Code, in your dev container.** The command with a copy button, the code field, **Connect**. A pasted code connects by itself.

## 4. Agent (JA-03 to JA-05, JA-08 to JA-11)

### 4.1 The conversation

| Element | What it is |
|---|---|
| **An empty conversation** | "What should Claude look at in Atlas Kit?", the mode in a sentence, the open issue when it is in scope ("ATK-7 is open in your tab · **Ask about it**"), and the kept prompts as rows (JA-11.4) |
| **Your prompt** | Your voice, with the bar |
| **Claude's words** | Claude's voice. Markdown drawn safely: headings, lists, tables, code, emphasis. A link only to your Jira; an issue key in scope is a light blue chip that links to the issue |
| **A call row** | The node, the operation in words, what it is about, and how it ended: "2 issues", "you approved", "allowed", "stopped at Scope" with the trace, "you denied: <your reason>", "nobody answered", "Jira said: …" |
| **Reads, folded** | Two or more reads that went through, in a row, are one row: "Read 13 things in ATK · 2 searches · 11 issues". It opens. A change, a stopped call and a call that waits are never folded (JA-05.11) |
| **The receipt** | When a turn ends: "13 reads · 2 changes · 2 stopped", and the time and how long it took. Counts only (JA-03.8) |
| **The status line** | While Claude works: the operation on its way ("Search issues…"), "Claude is writing…", or "Waiting for you · Claude holds · 1:48" (JA-03.9) |
| **Elsewhere** | "1 approval waits in another conversation. Show it" |
| **A suggestion** | A blue note above the prompt when the open tab shows a board, or an issue of a project, that the agent may not use: "The board **ATK board** is open in your tab. Claude cannot use it yet." **Add board** · **Not now**; with its project out of scope too: **Add board and OPS** · **Board only** · **Not now** (JA-10.3 to JA-10.6) |

### 4.2 The card (JA-08)

| Part | What it shows |
|---|---|
| **The line at its top** | The time left, from the moment the card appeared. Amber; red in the last minute |
| **The kicker** | "CLAUDE ASKS", or "CLAUDE ASKS TO DELETE" in red. At the right "1 of 3 · 8:12 left" |
| **The title** | The act and its object: "Add a comment to ATK-1". Under it the key and the summary |
| **A short field** | Before and after: `Medium → High` |
| **A long text** | On Jira's edge. A changed text whole, word by word: what went out red and struck, what came in green; the label counts them. "Show the new text alone" shows it without marks. Too long to compare: the two texts, one under the other |
| **A comment** | Whole, labelled "goes to Jira as written, in your name" |
| **A delete** | What will be deleted, struck, on a red edge. "Jira cannot bring it back. Deleting always asks." |
| **The buttons** | The act: **Post comment** · **Deny…** · **Post all 3** when several alike wait · a caret with "Post comment, and don't ask again in this conversation". A delete: **Delete comment** in red and **Deny…**, nothing else |
| **Deny…** | A reason field, with three reasons to start from: "Not now", "Wrong issue", "Say it differently". Claude reads the reason |

A card that arrives takes the focus as a region, never on a button, and only when nothing is being typed. With the focus in it, Ctrl or ⌘ with Enter does the act and Ctrl or ⌘ with Backspace opens Deny. Enter in the prompt never answers a card (JA-08.12).

### 4.3 The composer

| Element | What it does |
|---|---|
| **The boundary line** | Where and what, made by the policy module. Cold: no change can happen (Read only, or Plan). Asks: a change needs your click. Hot: a change can happen without asking, by Access or because you stopped being asked in this conversation; then the line is amber and says which. A click opens Access (JA-06.9) |
| **The field** | Enter sends, Shift with Enter is a new line. A draft is kept for each conversation while the panel is open. Off, with "Choose a project under Access first.", when nothing is in scope |
| **`/`** | In an empty field, lists the kept prompts; choosing one fills the field, `{issue}` and `{board}` from the chips or the open tab |
| **Chips** | "+ This issue ATK-7", "+ This board 3" when the active tab shows them; a click attaches it. Only the key or id goes with the prompt |
| **Plan · Act** | A conversation starts in Plan. Shift with Tab switches |
| **Send / Stop** | Petrol, as every act of yours |

## 5. Access (JA-06)

1. **In sum:** the policy as sentences: "Claude reads **Atlas Kit** and **ATK board**. It may **add a comment** when you approve it. Everything else is off." Then the fingerprint and its count: "10 read · 1 asks · 0 without asking · 13 off" (JA-06.8).
2. **Where:** projects, boards and custom fields as tokens. **+ Add** opens a list from what Jira lists, with a filter when it is long; "All projects…" and "All boards…" end it and ask first. The Boards row also offers, one click each, the board of the open tab and up to four boards of the projects in scope.
3. **What, to start from:** the presets **Read only**, **Read and comment**, **Ask for every change**, each with its fingerprint and a line. When the lines below are your own, none is chosen and the next heading says "Custom".
4. **What, line by line:** a matrix. One row for each operation, three columns **Off · Ask · Allow**, one filled dot in a row: grey off, amber ask, petrol a read allowed, red a change allowed. A lock stands where Allow would be for an ask-only operation. The three groups fold and say what is in them: "Change · 10 · 3 ask · 1 without asking"; Read is folded at first (JA-06.10).
5. **Limits,** as two sentences with a number in each.

Setting a change to Allow asks first: "Claude will "add a comment" in ATK without asking you. Each one is made in your name."

## 6. Activity (JA-07)

A ledger. Filters **All · Changes · Stopped** and a field that finds an issue key. A day is a ruled line with its counts. Under it the lines by conversation, newest first; a conversation still open is named, another is "A conversation since closed".

A line: the time, the node, the operation, the keys, the field names, and "allowed", "**you approved**", "you denied", "stopped at Scope", "nobody answered", "withdrawn". Reads of one operation in a row are one line: "Read an issue × 11". A line opens to its passage: the six steps by name, where it stopped, why in words made from its code, and who decided. Export and "Clear the log…" are in the place's `…`.

## 7. Settings

| Section | What is in it |
|---|---|
| The chain | In words |
| **Jira** | The address and who you are; what Jira last said when it did not answer; "Send requests through an open Jira tab"; how many suggestions you turned down, with "Suggest again"; "Change address", which asks first and forgets the scope and the log |
| **Claude Code** | The connection, Disconnect, or the code field; how to start the bridge |
| **Kept prompts** | Each with Remove |
| **Appearance** | As Chrome · Light · Dark |
| **Actions** | "Forget everything in this browser", which asks first |

## 8. The keyboard, and any setting (JA-14)

| Keys | Does |
|---|---|
| Ctrl or ⌘ with K | A list of every action with a filter: the conversations, New conversation, Plan or Act, the places, the kept prompts, Stop, Disconnect. Enter does the first; arrows move |
| Shift with Tab, in the prompt | Plan or Act |
| Ctrl or ⌘ with Enter, in a card | The act |
| Ctrl or ⌘ with Backspace, in a card | Deny |
| Escape | Closes the list, a sheet, a menu; steps back from a place |

- No state is colour alone: four node shapes, a lock, a struck word, words beside every trace, and a text for screen readers on the trace, the fingerprint and the chain.
- Every text meets AA contrast and every mark 3 to 1, in both themes, computed from the stylesheet (section 9).
- With `prefers-reduced-motion` nothing moves. `prefers-contrast: more` and `forced-colors` have their rules.
- Motion is short and happens once: a row and a card fade in, a place slides in. Only the status line and the card's time move on.
- It works at 320 px.

## 9. Colours

The colours are the palette given on 13 December 2026, used by its pairs: a pair such as `--petrol8-postfinancegelb` is its first colour in the light theme and its second in the dark. `src/ui/jura.css` has three blocks: the base colours, the 53 pairs, and what each pair is used for here.

| For | Pair |
|---|---|
| The panel, a card, text | `petrol1-petrol10`; white, and `petrol9`; `petrol11-weiss`, `petrol8-petrol3` and `petrol7-petrol5` for the second and third level |
| Hairlines; the borders of controls | `petrol3-petrol8`; `petrol6-petrol6` |
| **You:** the button that acts, Send, the chosen mode | `petrol8-postfinancegelb`, with `postfinancegelb-petrol8` on it: petrol with yellow words in light, yellow with petrol words in dark |
| **What waits for you:** the card's line and kicker, the waiting node, a hot boundary line | `pending2-pending2`; `pending3-pending1` as text; `pending3-grau1` on `pending1-pending3` |
| **Jira's data:** keys, projects, boards, the edge of text that goes to Jira | `hellblau8-hellblau2` on `hellblau1-hellblau9` |
| **What Jura tells you:** a suggestion | `info2-grau1` on `info1-info2` |
| The gate let it through; added text | `success3-success2`; `success4-success1` on `success1-success4` |
| Stopped; removed text; a delete; a change made without asking | danger, from the base colours; `weiss-danger4` on a red button |

**Colour says who.** Petrol is you. Amber is what waits for you. Light blue is Jira's data. Green and red are the gate's two verdicts. Nothing is coloured for decoration.

**The base colours are stand-ins.** The pairs came without their values. Replace the first block of `jura.css` with the real ones; nothing else names a colour (roadmap, decision D13). `src/ui/contrast.test.ts` then says which pair, if any, no longer reads: every text 4.5 to 1, every mark and control border 3 to 1, in both themes (JA-14.2).

## 10. Words

The [glossary](glossary.md) is the vocabulary. Errors in words are in `src/ui/words.ts`; the words of each operation's act and count in `src/shared/op_words.ts`; the gate's notes for a call row in `src/engine/gate.ts`.
