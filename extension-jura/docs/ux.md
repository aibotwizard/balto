# UX, as built

The screens of the side panel, and their words. The end-to-end test takes a screenshot of each into `e2e/screenshots/`.

[Documentation index](README.md)

## 1. Principles

- **It suggests, you decide.** What the open tab shows and the agent may not use is offered, once; a click adds it.
- **One line of chrome.** One row of tabs, no logo bar, no title above the conversation. The composer is one box with one bar under it, as in extension-next-2's Claude tab.
- **You always see what the agent may do.** The bar under the prompt names the scope and the mode, one click from changing either.
- **A change is shown before it is made,** in Jira's words: the field, what it is now, what it will be.
- **The conversation is the record.** Every call to Jira is a row in it, with how it ended. An approval appears where its call is, not in a dialog.
- **Side panel first,** about 400 px wide. The same page opens in a tab.

## 2. Tabs

`Agent` · `Activity` · `Access` · `Settings`. Before setup is done, only Setup is shown. An amber badge on `Agent`, and on the toolbar icon, counts the approvals that wait.

## 3. Setup (JA-01, JA-02)

Three steps on one screen. A step opens when the one before is done; a done step shows a check and one line.

1. **Your Jira.** An address field and **Allow and check**. Chrome asks for that one address during the click. Then: "Signed in as Teo Eter at https://…". Not signed in: "Sign in to Jira in a tab, then check again."
2. **What the agent may see.** The projects Jira lists, as chips; one click chooses one. "The agent starts Read only."
3. **Claude Code in your dev container.** The command `node dist-bridge/bridge.mjs`, a field for the code, **Connect**. "Chrome asks once to allow 127.0.0.1: that is this computer."

## 4. Agent (JA-03 to JA-05, JA-08 to JA-11)

### 4.1 The conversation

| Element | What it is |
|---|---|
| **Your prompt** | A soft petrol bubble on the right |
| **Claude's words** | Markdown drawn safely: headings, lists, tables, code, emphasis. A link only to your Jira; an issue key in scope links to the issue |
| **A call row** | A dot, the operation in words, what it is about (`ATK-1`, the query), and how it ended at the right: nothing, "approved", "2 issues", "not allowed: outside the scope", "Jira said: …", "denied: <your reason>". Green dot: done. Amber, pulsing: waiting. Red: refused |
| **Folded rows** | Three or more calls in a row of one operation that went through fold into one row, "Read an issue · 14 calls", which opens |
| **An approval card** | Below its call row. Amber border (red for an ask-only operation). "NEEDS YOUR APPROVAL", "1 of 3" when several alike wait; the operation; the issue's key and summary; then what will be sent: each field as `before → after`, a comment whole, a transition as `To Do → In Progress`, every field of an issue to create, or the whole request |
| **Card buttons** | **Approve** · **Deny** (opens a reason field: "Why not? Claude reads this (optional)") · **Approve all N** when several alike wait · **Approve, don't ask again here**. Neither of the last two for an ask-only operation. In its last minute: "Expires in 0:45" |
| **Working** | "✻ Claude is working…", or "✻ Waiting for you…" while a card waits |
| **Elsewhere** | A line above the conversation: "1 approval waits in another conversation. Show it" |
| **A suggestion** | A blue note above the prompt when the open tab shows a board, or an issue of a project, that the agent may not use: "The board **ATK board** is open in your tab. Claude cannot use it yet." **Add board** · **Not now**. When the board's project is out of scope too: **Add board and OPS** · **Board only** · **Not now** (JA-10.3 to JA-10.6) |

### 4.2 The composer

| Element | What it does |
|---|---|
| **The field** | Enter sends, Shift+Enter a new line. A draft is kept for each conversation while the panel is open. Off, with "Choose a project under Access first.", when nothing is in scope |
| **`/`** | In an empty field, lists the kept prompts; choosing one fills the field, `{issue}` and `{board}` from the chips or the open tab |
| **Chips** | "+ This issue ATK-7", "+ This board 3" when the active tab shows them; a click attaches it. Only the key or id goes with the prompt |
| **The switcher pill** | The conversations; "· working" and "· waiting for you" said in words |
| **The scope** | "ATK · no board"; amber "ATK · changes allowed" when a change is allowed without asking. A click opens Access |
| **Plan \| Act** | A conversation starts in Plan |
| **…** | New conversation · Keep this prompt · Close conversation · Disconnect |
| **Send / Stop** | The petrol square |

## 5. Access (JA-06)

- **Where:** Projects, Boards, Custom fields as chips, each with "+ Add" (from what Jira lists) and, for projects and boards, "All", which asks first. The Boards row offers, one click each, the board of the open tab ("+ ATK board · open in your tab") and up to four boards of the projects in scope.
- **What:** the presets **Read only**, **Read and comment**, **Ask for every change**, and **Custom**, lit when the modes are your own. Then three panels, Read, Change, Always asks, with **Off · Ask · Allow** for each operation. Allow is not offered for an ask-only operation; "What am I allowed" is always on.
- Setting a change to Allow asks: "Claude will "add a comment" in ATK without asking you. Each one is made in your name."
- **Limits:** changes in one turn before every further one asks (20); minutes an approval waits (10).

## 6. Activity (JA-07)

Filters **All · Changes · Not done**, and an export icon (CSV). Lines by day, newest first: the time, the operation, the issue keys, the field names, and "done", "approved by you", "refused: out of scope", "denied", "expired", "withdrawn". A green or red edge. "Clear the log" asks first.

## 7. Settings

| Section | What is in it |
|---|---|
| **Jira** | The address and who you are; "Send requests through an open Jira tab"; how many suggestions you turned down, with "Suggest again"; "Change address", which asks first and forgets the scope and the log |
| **Claude Code** | The connection, Disconnect, or the code field; how to start the bridge |
| **Kept prompts** | Each with Remove |
| **Appearance** | As Chrome · Light · Dark |
| **Actions** | "Forget everything in this browser", which asks first |

## 8. Colours

The colours are the palette given on 13 December 2026, used by its pairs: a pair such as `--petrol8-postfinancegelb` is its first colour in the light theme and its second in the dark. `src/ui/jura.css` has three blocks: the base colours, the 53 pairs, and what each pair is used for here.

| For | Pair |
|---|---|
| The panel, a card, text | `petrol1-petrol10`, white on `petrol9`, `petrol11-weiss`, `petrol7-petrol5` for second-level text |
| What you do: the primary button, Send, a link | `petrol8-postfinancegelb`, with `postfinancegelb-petrol8` on it |
| What waits for you | `pending2-pending2`, `pending3-pending1` as text |
| Jira's data: keys, chips | `hellblau8-hellblau2` on `hellblau1-hellblau9` |
| A suggestion | `info2-grau1` on `info1-info2` |
| Done, refused | `success3-success2`; danger, from the base colours |

**The base colours are stand-ins.** The pairs came without their values. Replace the first block of `jura.css` with the real ones; nothing else names a colour (roadmap, decision D13).

## 9. Words

The [glossary](glossary.md) is the vocabulary. Errors in words are in `src/ui/words.ts`; the gate's notes for a call row in `src/engine/gate.ts`.
