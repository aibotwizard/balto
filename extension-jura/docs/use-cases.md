# Use cases

Every behaviour of Jura has an ID, `JA-nn`, and every acceptance criterion a number under it, `JA-05.3`. A test that proves a criterion names it: `it('JA-05.3: …')`. `node extension-jura/scripts/spec-coverage.mjs` lists the criteria no test names.

The state of a criterion:

| State | Meaning |
|---|---|
| **Proven** | A test names it and holds it |
| **Untested** | Built, but no test names it |
| **Not built** | Specified, and not there |
| **Needs J0** | Built against the Jira in memory; whether the real Jira behaves the same is a spike ([roadmap, section 2](roadmap.md#2-spikes-on-the-real-jira)) |

Words are those of the [glossary](glossary.md).

---

## JA-01 Set up Jira

**Who:** you, the first time. **Goal:** Jura knows your Jira and what the agent may see there.

1. You open Jura from its icon on a tab of your Jira. Setup names the Jira it sees there, and the project the page shows. You click **Allow and use …**. With no such tab, you type your Jira's address and click **Allow and check**.
2. Chrome asks to allow that address. You allow it.
3. Jura asks Jira who you are and shows "Signed in as …". The project the tab named is in scope: the first two stations are done by that one click.
4. When the tab named no project, you find one among all the projects Jira lists, by typing its key or name, and click it. More projects, and boards, are added under Access.

| | Criterion | State |
|---|---|---|
| JA-01.1 | Only an `https:` or `http:` address with no path beyond the context path, no user, no query and no fragment is taken. The origin and context path are kept, without a trailing slash | Proven |
| JA-01.2 | Chrome is asked for that origin only, during the click. The manifest names no host | Proven |
| JA-01.3 | Jira is asked `myself`; the answer's name and display name are shown. Not signed in (401, or a sign-in page instead of JSON): "Sign in to Jira in a tab, then check again" | Needs J0 |
| JA-01.4 | The projects offered are those Jira lists for you. The policy starts with no project: the composer is off until one is chosen | Proven |
| JA-01.5 | Changing the address forgets the policy's projects, boards and custom fields, and the log, after asking | Proven |
| JA-01.6 | While no Jira is set up, the address of the active tab is read when Chrome gives it (`activeTab`: the tab Jura was opened on from its icon or its shortcut). When it is a page of a Jira (an issue, a project, a board or another `.jspa` page, a search), Setup offers that Jira with its context path, and one click allows, checks and keeps it. It is a guess until Jira answers the check. An address can still be typed. Nothing of a tab is kept before the click | Proven |
| JA-01.7 | That click takes one project: the one the tab's address named (`/browse/KEY-1`, `/projects/KEY`, `projectKey=KEY`, `selectedIssue=KEY-1`, `project = KEY` in a search), else the project of the board it showed. The service worker takes it only when Jira lists it for you and the policy has no project yet; the board itself is not added | Proven |
| JA-01.8 | When no project was taken, Setup has a field that finds among every project Jira lists, by key or name, whatever the case, and the list under it: none is left out. The open tab's project comes first, marked. Enter takes the first one found; the arrow keys move through the list. At most 100 are drawn at once, and Setup says so | Proven |

## JA-02 Connect to the bridge

**Who:** you. **Goal:** the extension and the bridge in the container know each other.

1. In the container's terminal you run the bridge. It prints a connection code once. Or, in VS Code, you run **Jura: Start the Bridge and Copy the Connection Code** (JA-15).
2. You paste the code in Setup's step 3 (or in Settings) and click **Connect**.
3. Chrome asks to allow `127.0.0.1`. The extension says "Connected to …".

| | Criterion | State |
|---|---|---|
| JA-02.1 | A code is `http://127.0.0.1:<port>#<secret>` or the same with `localhost`; anything else is "not a connection code" | Proven |
| JA-02.2 | The bridge keeps only the secret's SHA-256 hash, in memory. A restarted bridge prints a new code; the old one gets `code_invalid` | Proven |
| JA-02.3 | Before any route, the bridge checks: the Host names this computer, the request has no Origin other than an extension's, and it carries the code's secret. A wrong, missing or old secret all get the same `code_invalid` | Proven |
| JA-02.4 | An answer that is not the bridge's (`bridge: 'jura'`), or of another protocol version, is refused: "Something else answers", "The bridge is older or newer than this extension" | Proven |
| JA-02.5 | Disconnect forgets the address and the code in Chrome | Proven |
| JA-02.6 | The bridge listens on `127.0.0.1` only, prints the code once, and ends on Ctrl+C, stopping every running turn | Proven |
| JA-02.7 | The header shows the chain: Jira, the gate in this browser, Claude Code. The state says how Jira last answered a call or a check. A link that does not answer is marked, and its sheet says what to do: sign in to Jira, or start the bridge and paste its code | Proven |

## JA-03 Ask Claude

**Who:** you. **Goal:** Claude works in Jira for you, and you read what it does as it does it.

1. You type a prompt and press Enter.
2. Claude's words appear as it writes them. Each call to Jira is a row.
3. Stop ends the turn.

| | Criterion | State |
|---|---|---|
| JA-03.1 | The prompt goes to Claude Code on its input, never in its arguments. Claude Code is started with `--tools ""`, `--strict-mcp-config`, an `--mcp-config` naming only the bridge's `/mcp`, `--allowedTools mcp__jira` and the system prompt of [architecture, section 6](architecture.md#6-how-claude-code-is-started); with no flag that widens what it may do | Proven |
| JA-03.2 | Claude Code runs in an empty working folder of the bridge's own, unless the bridge was started with `--cwd` | Proven |
| JA-03.3 | Claude's words stream as they are written; what Claude thought and what a tool returned are not shown as words | Proven |
| JA-03.4 | The next prompt continues the same Claude Code session | Proven |
| JA-03.5 | Stop ends the turn; calls of that turn that wait are answered `stopped`, and their approvals are withdrawn | Proven |
| JA-03.6 | Claude's text is shown as text. Markdown is drawn as headings, lists, tables, code and emphasis; a link is a link only when it points to your Jira; an issue key of a project in scope links to the issue | Proven |
| JA-03.7 | The side panel can be closed while Claude works; opened again, it shows the conversation from the start | Proven |
| JA-03.8 | A turn that has ended shows a receipt: how many reads, changes and stopped calls, when, and how long it took. It holds counts only. A prompt, a call and the end of a turn say when | Proven |
| JA-03.9 | While Claude works, the status line names the operation on its way; while a card waits, it says "Waiting for you" and how long Claude has held the call | Proven |

## JA-04 Several conversations

| | Criterion | State |
|---|---|---|
| JA-04.1 | "New conversation" adds one; the others are kept, and Claude can work in several at once | Proven |
| JA-04.2 | The switcher lists them, where Claude is working first, each by the first line of its first prompt | Proven |
| JA-04.3 | At most eight; a ninth is refused with `too_many` | Proven |
| JA-04.4 | Close forgets one; a turn running in it is stopped first | Proven |
| JA-04.5 | The header names the conversation shown. The switcher lists each with whether Claude works in it or it waits for you, in a shape and in words, and carries the count of approvals that wait elsewhere. There are no tabs: Access, Activity and Settings are places beside the conversation, one step in and one back | Proven |

## JA-05 Claude reads Jira inside the scope

**Who:** Claude, for you. **Goal:** Claude reads what it needs and nothing outside the scope you set.

| | Criterion | State |
|---|---|---|
| JA-05.1 | Claude is offered only the tools of the operations that are not off, and `scope`, which answers the projects, boards, custom fields, the mode and what each operation is set to | Proven |
| JA-05.2 | Every call passes catalogue, policy, scope, approval and guard, in that order, in one function of the service worker. The first that refuses answers Claude with a refusal it can read, and nothing is asked of Jira after it | Proven |
| JA-05.3 | A search is sent as `project in (…) AND (<your query>)` with the order kept at the end; a query with unbalanced brackets or quotes is refused. Every issue in the answer whose project is out of scope is dropped, and Jira's total is not passed on | Proven |
| JA-05.4 | Reading an issue, its comments or its transitions out of scope is refused, judged on the project Jira answers, also when the key names a project in scope (a moved issue) | Proven |
| JA-05.5 | A board operation needs the board in the policy's boards; issues a board shows from a project out of scope are dropped | Proven |
| JA-05.6 | An issue is answered with a fixed set of fields and the custom fields you named; nothing else of Jira's answer is passed on. An answer is cut at 50 issues and 60 000 characters, with a word that it was cut | Proven |
| JA-05.7 | Each call is a row in the conversation: the operation in words, the issue key or what it was about, and how it ended | Proven |
| JA-05.8 | Jira's own refusal reaches Claude as `jira_refused` with Jira's status and messages; a sign-in page or 401 as `not_signed_in` | Needs J0 |
| JA-05.9 | With every page of the extension closed for 60 seconds, the calls that wait are answered `browser_away` | Proven |
| JA-05.10 | A stopped call's row says at which of the gate's steps it stopped, in words and as a trace of six ticks. The `outcome` event carries the refusal's code, a closed word; a line of Activity opens to the same passage | Proven |
| JA-05.11 | Two or more reads that went through, in a row between Claude's words, fold into one row with their counts, which opens. A change, a stopped call and a call that waits are never folded | Proven |

## JA-06 Decide what is allowed

**Who:** you, on the Access screen. **Goal:** you set the agent's bounds, and nothing else can.

| | Criterion | State |
|---|---|---|
| JA-06.1 | The policy is projects (`all` or keys), boards (`all` or ids), custom fields (ids), and a mode for each operation of the catalogue: off, ask or allow | Proven |
| JA-06.2 | Presets: Read only (the default), Read and comment, Ask for every change. A preset sets every operation; you can change any line after | Proven |
| JA-06.3 | Deleting and "any other request" can be off or ask, never allow. A stored policy that says otherwise is read as ask | Proven |
| JA-06.4 | The policy changes only by a message from a page of the extension. A message from a content script, a web page or the bridge cannot change it | Proven |
| JA-06.5 | Setting a change to allow asks first, naming the operation and the projects | Proven |
| JA-06.6 | A change of the policy applies to the next call, also in a turn that runs. An operation set to off is not offered in the next turn | Proven |
| JA-06.7 | After `writesPerTurn` changes (20) in one turn, every further change asks, whatever its mode | Proven |
| JA-06.8 | Access says the policy in sentences and as a fingerprint of one cell for each operation. Both are made by the policy module | Proven |
| JA-06.9 | The line above the prompt says what Claude may do now: where, and what. It is hot exactly when a change can be made without asking in the shown conversation's mode, by the policy or because you stopped being asked there, and says which; in Plan it is never hot | Proven |
| JA-06.10 | Each operation's mode is a group of radio buttons named by the operation, in a matrix whose groups fold. Allow is not offered for an ask-only operation: a lock stands there | Proven |

## JA-07 See what was done

| | Criterion | State |
|---|---|---|
| JA-07.1 | Every call that reached the gate is a line of the log: the time, the operation, the issue keys, the names of the fields, who decided (the policy or you), and the outcome | Proven |
| JA-07.2 | No line holds a comment's, a description's or a summary's text, a query or an argument's value: the line has a closed shape | Proven |
| JA-07.3 | The last 1000 lines are kept, in the extension's storage | Proven |
| JA-07.4 | Activity is a ledger by day and conversation; it filters All, Changes, Stopped and by an issue key; Export writes the lines as CSV | Proven |

## JA-08 Approve or deny a change

**Who:** you. **Goal:** nothing changes in Jira that you did not allow or approve.

| | Criterion | State |
|---|---|---|
| JA-08.1 | A change set to ask waits, and a card appears in its conversation where the call happened. The bar says "Waiting for you"; the Agent tab carries the count | Proven |
| JA-08.2 | The card shows the operation, the issue, and exactly what will be sent: a comment's whole text; each field before and after; a transition as `from → to`; every field of an issue to create; the whole request of "any other request" | Proven |
| JA-08.3 | Approve sends the request stored with the call; the page never sends a request's arguments. Deny answers Claude `denied`, with your reason if you gave one | Needs J0 |
| JA-08.4 | "Approve all N" approves the waiting calls of the same operation in the same conversation. "Don't ask again in this conversation", under the card's caret, allows that operation in it until it is closed. Neither is offered for ask-only operations | Proven |
| JA-08.5 | An approval not answered in `approvalMinutes` (10) is answered `expired` | Proven |
| JA-08.6 | An approval is taken only from a page of the extension | Proven |
| JA-08.7 | Before a change, the issue is read: its project decides the scope, and its current values are the "before" of the card | Proven |
| JA-08.8 | A call that waits longer than Claude Code holds an MCP call (300 s) is answered `still_waiting` after 4 minutes; Claude's same call again, with the same arguments in the same turn, joins the one that waits: one call, one card | Proven |
| JA-08.9 | The card's first button names the act ("Post comment", "Delete comment") and its title the act and its object ("Add a comment to ATK-1"), in words kept beside the catalogue | Proven |
| JA-08.10 | The card shows the time left from the moment it appears, as a line across its top and in words; both turn red in the last minute. The time moves on without the view being drawn again, and what is typed in a card outlives any redraw | Proven |
| JA-08.11 | A changed text is shown whole with the words that went out and came in marked; what is not marked as out is exactly the new text. The new text can be read alone. Texts too long to compare are shown one under the other | Proven |
| JA-08.12 | A card takes the focus only when nothing is being typed, and never on a button. With the focus in a card, Ctrl or ⌘ with Enter does the act and Ctrl or ⌘ with Backspace opens Deny. Enter alone, and Enter in the prompt, never answer a card | Proven |

## JA-09 Plan first

| | Criterion | State |
|---|---|---|
| JA-09.1 | A conversation is in Plan or Act; a new one starts in Plan. The bar shows it and switches it | Proven |
| JA-09.2 | In Plan, every change is refused with `plan_mode` before scope or approval, and change tools are not offered | Proven |
| JA-09.3 | The mode is kept by the service worker for each conversation. What the bridge says about the mode is not believed | Proven |

## JA-10 Ask about the open issue, and be offered what it needs

| | Criterion | State |
|---|---|---|
| JA-10.1 | When the active tab shows an issue (`/browse/KEY`, `selectedIssue=KEY`) or a board (`rapidView=ID`, or `/boards/ID` in the path) of your Jira, the composer offers it as a chip | Proven |
| JA-10.2 | A chip adds only the key or the board's id to the prompt, as a line Claude can read; Claude reads the issue through the gate like any other | Proven |
| JA-10.3 | When the active tab shows a board that is not in the policy's boards, and Jira lists that board for you, the Agent tab suggests it by name above the prompt, with "Add board". The click adds the board's id to the policy; nothing is added without it. A board the lists do not know yet is asked of Jira once | Proven |
| JA-10.4 | When that board's project is out of scope, the suggestion says that Claude would see the board but none of its issues, and offers the board with its project, or the board only | Proven |
| JA-10.5 | When the active tab shows an issue whose key names a project that is out of scope and that Jira lists for you, the project is suggested in the same way. A board comes first when the tab shows both | Proven |
| JA-10.6 | "Not now" keeps a suggestion away for that board or project, in this browser, until Settings is told "Suggest again" or the Jira address changes. Access offers the open board, and the boards of the projects in scope, one click each, whatever was turned down | Proven |

## JA-11 Keep a prompt

| | Criterion | State |
|---|---|---|
| JA-11.1 | "Keep this prompt" stores the prompt being typed under a name, in this browser | Proven |
| JA-11.2 | `/` in an empty field lists the kept prompts; choosing one fills the field, with `{issue}` and `{board}` taken from the chips | Proven |
| JA-11.3 | Three prompts are there at first; any can be removed | Proven |
| JA-11.4 | An empty conversation says the bounds, lists the kept prompts, and offers the issue of the open tab when it is in scope | Proven |

## JA-12 Any other request

| | Criterion | State |
|---|---|---|
| JA-12.1 | The tool `request` takes a method, a path under `/rest/api/2/` or `/rest/agile/1.0/`, a query and a body. It is off at first and can only ask | Proven |
| JA-12.2 | Paths of administration are refused before approval: users, groups, permissions, roles, schemes, workflows, screens, settings, reindex and the like | Proven |
| JA-12.3 | A path that leaves the two roots after normalising (`..`, encoded slashes, a backslash) is refused | Proven |
| JA-12.4 | The answer is passed on as Jira gave it, cut at 60 000 characters: the gate cannot check its scope, which is why every such call asks | Proven |

## JA-13 Send through a Jira tab

**Goal:** a Jira that refuses requests from the extension's service worker can still be used.

| | Criterion | State |
|---|---|---|
| JA-13.1 | Settings offers "Send requests through an open Jira tab". With it, each request to Jira is made by a script in a tab of your Jira, with the same guard | Needs J0 |
| JA-13.2 | With no tab of your Jira open, a call is answered `no_jira_tab` | Proven |

## JA-14 Work from the keyboard, see it in any setting

**Who:** you, with the keyboard, in the dark, with more contrast, or without motion.

| | Criterion | State |
|---|---|---|
| JA-14.1 | Ctrl or ⌘ with K lists every action with a filter: the conversations, a new one, Plan or Act, the places, the kept prompts. Each can be done from the list; Escape steps back | Proven |
| JA-14.2 | Every text meets AA contrast (4.5 to 1) and every mark and control border 3 to 1, in both themes, computed from the stylesheet's tokens. No state is colour alone: each has a shape and words. With reduced motion nothing moves; forced colours and more contrast have their rules. It works at 320 px | Proven |

## JA-15 Start the bridge from VS Code

**Who:** you, in VS Code, with the workspace in a dev container. **Goal:** the bridge runs beside Claude Code and the code is on your clipboard, without a terminal.

1. You run **Jura: Start the Bridge and Copy the Connection Code** from the Command Palette.
2. The bridge, the same one as the terminal command, listens on `127.0.0.1` in the workspace. VS Code forwards the port to your computer, and the code with that address is copied.
3. You paste it in Jura in Chrome (JA-02). The status bar says **Jura** while the bridge runs; a click on it copies the code again or stops the bridge.

| | Criterion | State |
|---|---|---|
| JA-15.1 | Nothing listens until you run the command. Then the bridge listens, and a code at the address VS Code forwards its port to is copied; it opens the bridge | Proven |
| JA-15.2 | Starting again, or **Copy the Connection Code**, copies the same code. A port that is taken gives way to another free one. Copy before a start copies nothing and says so | Proven |
| JA-15.3 | **Stop the Bridge** asks first; then every turn stops, the port closes, the status bar item goes and the code is good no more. Closing the window stops the bridge without asking | Proven |
| JA-15.4 | A port that VS Code forwards off this computer (not `127.0.0.1` or `localhost`) is not copied, since Jura in Chrome would refuse it (JA-02.1), and the bridge does not stay up | Proven |
| JA-15.5 | Claude Code is looked for where the setting `jura.claudePath` says, on the path, where its installer puts it, then inside VS Code's Claude Code extension. It runs in `jura.workFolder`, by default `~/.jura/work` | Proven |
