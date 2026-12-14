# Roadmap

What is built, what was tried, what is open, and what is for a person to decide.

[Documentation index](README.md)

## 1. Built

Specified and built on 13 December 2026, from the proposal in [docs/jira-agent](../../docs/jira-agent/README.md): phases J1 to J4 and the `request` tool of J5. Every acceptance criterion in [use-cases.md](use-cases.md) is named by a test (`node extension-jura/scripts/spec-coverage.mjs`). 170 unit and integration tests, one of them skipped unless asked (the real Claude Code), and 5 end-to-end tests in Chromium.

## 2. Spikes on the real Jira

| | Question | State |
|---|---|---|
| S1 | Does a request from the service worker carry your Jira session? | **Open.** Needs your Jira. JA-01.3 and JA-05.8 are marked Needs J0 |
| S2 | Does Jira accept a change from the service worker with `X-Atlassian-Token: no-check`? | **Open.** If not, turn on "Send requests through an open Jira tab" (JA-13), built and unit-tested, not tried in a real Chrome against a real Jira. If that fails too, a personal access token is the last resort (not built) |
| S3 | Does `claude -p` with `--tools "" --strict-mcp-config --mcp-config --allowedTools mcp__jira` use the bridge's tools, and wait for a held call? | **Tried, 13 December 2026, Claude Code 2.1.330, on a Mac, not in a container.** Yes. **Claude Code aborts an MCP call after 300 seconds**, whatever the stream sends. So the bridge holds a call 4 minutes, then answers "still_waiting"; Claude calls again with the same arguments and joins the same call. Tried with a 20-second hold: Claude called again on its own and finished. `test/real_claude.test.ts` runs the whole chain with the real Claude Code when `JURA_REAL_CLAUDE=1` |
| S4 | Does the bridge's port, started in the container's terminal, reach your computer on the same number? | **Open.** VS Code forwards ports that a terminal prints; not tried. If it gives another number, paste the address VS Code shows, with the same `#secret`. The VS Code extension (JA-15) asks VS Code for the forwarded address itself; also not tried in a real dev container |
| S5 | Which Jira version: `createmeta/{project}/issuetypes`, `/rest/agile/1.0`? | **Open.** Built for Jira 9 Data Center. On Jira 8.4 and older, "Issue types and fields of a project" fails with Jira's own message |
| S6 | What does a turn cost, with which model provider? | **Open** (decision D2) |
| S7 | Does Chrome give the tab's address (`activeTab`) when the click on Jura's icon opens the side panel, and do your Jira's addresses look as `engine/context.ts` expects? | **Open.** JA-01.6 is proven on a fake Chrome only: the end-to-end tests cannot click the toolbar. If Chrome gives no address, Setup shows the address field as before |

## 3. Not built

- From the UI proposal ([ux-next.md](ux-next.md)), three things: an entry fade for rows and cards (the view is drawn anew on every change, so it would run each second); the Popover API with anchor positioning (the menus work without it, so Chrome 123 stays enough); a card for an issue when you point at its key (the page would have to be given issue text).

- A personal access token for Jira (S2's last resort).
- "Workspace tools" (D5): Claude Code has no built-in tool.
- A rehearsal mode in which changes are shown and none is sent.
- More of the catalogue: worklogs read, attachments, watchers, the change history. `request` reaches them, one approval at a time.
- Remembering which conversation was shown when the panel closes; conversations after the bridge restarts (Claude Code keeps each session: `claude --resume` finds it).
- A shared policy for a team; several Jira addresses; Jira Cloud.

## 4. Decisions for a person

Taken by recommendation so the work could go on; each is yours to overrule.

| | Decision | Taken |
|---|---|---|
| D1 | Where Jura lives, and its name | `extension-jura/` in this repository, importing nothing from outside itself. **Jura breaks Balto's rule 2 on purpose** (it reads and writes comment and description text): whether it belongs in Balto's repository is yours |
| D2 | May issue text go to the model provider the container uses? | Assumed yes. Yours, or the company's |
| D3 | The bridge: a terminal command first, a VS Code shell later | Both: the terminal command, and since 13 December 2026 a VS Code extension (JA-15) that starts the same bridge from a command, asked for by you |
| D4 | The MCP server inside the bridge, over HTTP on loopback | Inside the bridge (S3 confirmed it works) |
| D5 | Claude Code with no built-in tool | No built-in tool |
| D6 | Your browser session first, a Jira tab second, a token last | As stated; the token is not built |
| D7 | Read only, one project, no board; a new conversation in Plan | As stated |
| D8 | Deleting and "any other request" can only ask | As stated |
| D9 | Jira is touched only while a page of the extension is open | As stated |
| D10 | Jira Data Center and Server only | As stated |
| D11 | The log keeps no text | As stated |
| D12 | A held call is released after 4 minutes and Claude calls again (from S3) | As stated. The alternative, approvals of at most 4 minutes, was not taken |
| D13 | The colours | The palette you gave on 13 December 2026, used by its pairs. **Its base values did not come with it: `src/ui/jura.css` starts with stand-ins for you to replace.** The palette has no pair for a white surface or for danger as text; those two are made from base colours |
| D14 | Suggestions from the open tab (JA-10.3 to JA-10.6) | The board, and the project of an open issue. Read from the tab's address only; a board is suggested only when Jira lists it. Not suggested: custom fields, operations |
| D15 | Chrome | 123 or later, for `light-dark()` |
| D16 | The screens | Rebuilt on 13 December 2026 from [ux-next.md](ux-next.md), all five phases, at your word. Its decisions U1 to U9 stand: no tabs, three voices from the system's faces, petrol for what you do, keys on a card only with the focus in it, `code` and `at` added to events as optional fields with the protocol still version 1 |
| D17 | The amber and the red of the stand-in palette | Darker than first guessed (`pending2` #CC7A00, `danger3` #C4262F), and control borders on `petrol6-petrol6`, so that marks and borders reach 3 to 1. With your real values the contrast test says what does not |
| D18 | Reading the Jira and the project from the tab (JA-01.6 to JA-01.8), asked for by you on 14 December 2026 | The manifest gained `activeTab`, the narrowest permission that gives the address of the tab Jura is opened on, and no host. Not taken: `tabs`, which would give every tab's address at any time. Read from the address only, never from the page. One click stays, because Chrome allows an address only during a click (JA-01.2); that click takes the project but not the board |
