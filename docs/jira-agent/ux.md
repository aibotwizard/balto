# Jira agent: UX

A proposal of 13 December 2026. Nothing of it is built.

[Overview](README.md) · [Specification](specification.md) · [Plan](plan.md)

## 1. Principles

- **One line of chrome.** One row of tabs, no logo bar, no title above the conversation. The composer is one box with one bar under it, as in extension-next-2's Claude tab.
- **You always see what the agent may do.** The bar under the prompt names the scope and the mode. It is never more than one click to change it.
- **A change is shown before it is made,** in Jira's own words: the field, what it is now, what it will be.
- **The conversation is the record.** Every call to Jira is a row in it, with how it ended. Approvals appear where the call happened, not in a dialog.
- **Side panel first** (about 400 px). The full view is the same bundle, wider: the conversation beside Activity.

## 2. The tabs

`Agent` · `Activity` · `Access` · `Settings`

Before setup, only Setup is shown. A badge on `Agent` counts approvals that wait.

## 3. Setup (JA-01, JA-02)

Three steps on one screen, each done before the next opens.

```text
┌──────────────────────────────────────────────┐
│ 1  Your Jira                                 │
│    [ https://jira.example.internal     ]     │
│    [ Allow and check ]                       │
│    ✓ Signed in as Teo · Jira 9.12            │
│                                              │
│ 2  What the agent may see                    │
│    Projects  [ATK ×] [+ Add]   ○ All projects│
│    Boards    None  [+ Add a board]           │
│    The agent starts Read only. You can       │
│    change that under Access.                 │
│                                              │
│ 3  Claude Code in your dev container         │
│    In the container's terminal, run          │
│      node jira-agent/dist-bridge/bridge.mjs  │
│    and paste the code it prints:             │
│    [ http://127.0.0.1:47816#…          ]     │
│    [ Connect ]                               │
└──────────────────────────────────────────────┘
```

- Step 1 asks Chrome for that one address, then asks Jira who you are. Not signed in: "Sign in to Jira in a tab, then check again", with a link.
- Step 2 offers the projects and boards Jira lists for you. "All projects" asks once: "The agent will be able to read every project you can read."
- Step 3 is extension-next-2's Connect, with the same messages for a wrong code, an unreachable bridge and an older bridge.

## 4. Agent (JA-03 to JA-05, JA-08 to JA-11)

```text
┌──────────────────────────────────────────────┐
│ Agent ①   Activity   Access   Settings       │
├──────────────────────────────────────────────┤
│ You                                          │
│ Find the ATK bugs without a component and    │
│ give each one.                               │
│                                              │
│ ▸ Search issues   type = Bug AND component…  │
│                   14 issues                  │
│ ▸ Read ATK-212 … ATK-240            14 reads │
│                                              │
│ Claude                                       │
│ 14 bugs have no component. Most are sign-in  │
│ problems. I propose:                         │
│  • ATK-212, ATK-219 → Authentication         │
│  • …                                         │
│                                              │
│ ┌ Needs your approval ───────────── 1 of 14 ┐│
│ │ Edit an issue                             ││
│ │ ATK-212  Login fails on SSO redirect   ↗  ││
│ │                                           ││
│ │ Component   none  →  Authentication       ││
│ │                                           ││
│ │ [Approve]  [Deny]      Approve all 14 ▾   ││
│ └───────────────────────────────────────────┘│
├──────────────────────────────────────────────┤
│ ┌───────────────────────────────────────────┐│
│ │ Ask about Jira…                           ││
│ │ [ATK-212 ×]  + This issue                 ││
│ └───────────────────────────────────────────┘│
│ ● Components ▾  ATK · no board  Plan|Act  … ■│
└──────────────────────────────────────────────┘
```

### 4.1 The conversation

- **Your prompts and Claude's words,** as text. Markdown is rendered from phase J4: headings, lists, tables, code, and links only to your Jira's address.
- **A call row** for every call to Jira: the operation in words, what it was about, how it ended. Rows of the same operation in a run fold into one ("14 reads"). A key is a link to the issue in Jira.

  | How it ended | The row says |
  |---|---|
  | Allowed by the policy | nothing more |
  | Approved by you | "approved" |
  | Denied by you | "denied", and your reason |
  | Refused | "not allowed: outside ATK", "not allowed: turned off", "Plan mode", "Jira said: …" |

- **An approval card** where the call happened (JA-08).
  - A comment: its whole text. An edit: each field, now and after. A transition: `In Progress → Done`. Creating: every field that will be sent. Moving to a sprint: the issues and the sprint's name.
  - **Approve** · **Deny** (a small field for a reason that Claude gets) · **Approve all N ▾** when several of the same operation wait, with "Review one by one" beside it · in the same menu, **Don't ask again in this conversation** for this operation.
  - Ask-only operations (deleting, any other request) have no "all" and no "don't ask again".
  - It counts down from ten minutes only in its last minute: "Expires in 0:45".
  - While cards wait, the bar says "Waiting for you" where it otherwise says "working".
- **After a turn that changed something,** one line: "Changed 14 issues · See in Activity".

### 4.2 The composer

One box. The field on top, the chips under it, the bar below.

| Element | What it does |
|---|---|
| **The field** | Several lines. Enter sends, Shift+Enter a new line. Arrow up in an empty field brings the last prompt back. A draft is kept for each conversation |
| **Chips** (JA-10) | Issues and boards you attach as context: only their key or id goes with the prompt; Claude reads them through the gate like anything else. **+ This issue** appears when the active tab is an issue or a board of your Jira. Typing `@ATK-` offers issues seen in this conversation |
| **The switcher pill** | The conversations, where Claude is working first, as in extension-next-2 |
| **The scope** | `ATK · no board`. A click opens Access. When the policy allows changes without asking, it says so in colour: `ATK · changes allowed` |
| **Plan \| Act** (JA-09) | Plan: Claude can read and propose, every change is refused with "Plan mode". Act: your policy applies. A new conversation starts in Plan |
| **…** | New conversation · Keep this prompt (JA-11) · Close conversation · Disconnect |
| **■ / Send** | The coral square: Send, or Stop while Claude works |

### 4.3 Kept prompts (JA-11)

`/` in an empty field lists the prompts you kept: a name and the text, with `{issue}`, `{board}` and `{sprint}` filled from the chips. Kept in this browser. Phase J4. Examples to ship with: "Triage: bugs without a component", "Sprint summary of {board}", "Find duplicates of {issue}".

## 5. Access (JA-06)

The one place where the agent's bounds are set.

```text
┌──────────────────────────────────────────────┐
│ Where                                        │
│ Projects   [ATK ×] [+ Add]    ○ All projects │
│ Boards     [ATK board ×] [+ Add]             │
│ Custom fields  None  [+ Add]                 │
│                                              │
│ What                                         │
│ (Read only) (Read and comment)               │
│ (Ask for every change) (Custom)              │
│                                              │
│ Read                              Off Ask Allow│
│  Search issues                     ○   ○   ●  │
│  Read an issue                     ○   ○   ●  │
│  Read comments                     ○   ○   ●  │
│  …                                            │
│ Change                                        │
│  Add a comment                     ○   ●   ○  │
│  Edit an issue's fields            ○   ●   ○  │
│  Move through the workflow         ●   ○   ○  │
│  …                                            │
│ Always asks                                   │
│  Delete a comment                  ●   ○   –  │
│  Delete an issue                   ●   ○   –  │
│  Any other request                 ●   ○   –  │
│                                               │
│ After 20 changes in one turn, ask for the rest│
│ An approval waits 10 minutes                  │
└──────────────────────────────────────────────┘
```

- A change here applies to the next call, also in a turn that is running.
- Setting a change to Allow asks once: "Claude will add comments in ATK without asking you. Each one is made in your name."
- A line set to Off is not offered to Claude at all in the next turn.
- "Custom fields" lists the fields of the chosen projects by their name in Jira.

## 6. Activity (JA-07)

```text
┌──────────────────────────────────────────────┐
│ (All) (Changes) (Refused)        [Export]    │
│ Today                                        │
│ 14:02  Edit an issue   ATK-212  Component    │
│        approved by you                       │
│ 14:02  Edit an issue   ATK-219  Component    │
│        approved by you                       │
│ 14:01  Read an issue   ATK-999               │
│        refused: outside ATK                  │
│ 14:01  Search issues            14 issues    │
└──────────────────────────────────────────────┘
```

- What was done, never the text (JR-11): the operation, the key, the names of the fields, who decided (the policy or you), the outcome, the time in your computer's time. The last 1000 lines are kept.
- A line opens its conversation at that call. A key opens Jira, where the history holds the text.
- Export writes the lines as CSV.

## 7. Settings

| Section | What is in it |
|---|---|
| **Jira** | The address, who you are there, "Check again", "Change address" (forgets scope and log after asking) |
| **Claude Code** | The connection: address, "Disconnect", how to start the bridge. The model for new conversations, when Claude Code offers a choice |
| **Kept prompts** | Rename, edit, remove, export, import |
| **Appearance** | Light, dark, as Chrome |
| **Actions** | "Forget everything in this browser" |

## 8. States worth a sentence

| When | The Agent tab shows |
|---|---|
| The bridge does not answer | "Claude Code in the container does not answer. Start the bridge and connect again." with the command |
| You are signed out of Jira mid-turn | The call row says "Jira asks you to sign in"; a banner links to Jira; Claude is told `not_signed_in` |
| Every page of the extension was closed | On return: "3 calls ended while this was closed", in the conversation where they happened |
| Jira refuses a change you approved | The row says Jira's own message; nothing is retried |
| The policy is narrower than the prompt needs | Claude says so in its answer: it knows the bounds from `jira_scope` |
| Nothing is in scope | The composer is off: "Choose a project under Access first." |

## 9. Words

- **The agent** in the interface for what acts; **Claude** for who writes in the conversation.
- **Read**, **Change**: never "write". **Off**, **Ask**, **Allow**. **Approve**, **Deny**.
- **Project** is a Jira project; **board** a Jira board; **issue**, never "ticket".
- **Connection code**, **bridge**, as in extension-next-2.
