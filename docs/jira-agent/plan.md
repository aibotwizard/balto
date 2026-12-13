# Jira agent: plan

A proposal of 13 December 2026. Nothing of it is built, and nothing is to be built before a person says so.

[Overview](README.md) · [Specification](specification.md) · [UX](ux.md)

## 1. Decisions taken by recommendation

Taken so the plan is whole. Each is yours to overrule; the last column says what changes if you do.

| | Decision | Why | If overruled |
|---|---|---|---|
| D1 | **A new package `jira-agent/` in this repository,** importing nothing from outside itself. Working name "Jira agent" | It breaks Balto's rule 2 on purpose, so it must not be a part of Balto. Being self-contained, it moves to its own repository in one step | Own repository from the start: same plan, plus its own tool setup (about half a day) |
| D2 | **Issue text goes to the model provider that Claude Code in the container is set up for** | The extension cannot know or change that. It is the company's call whether that is Anthropic or Bedrock in its own account | If neither is acceptable, the product does not start |
| D3 | **The bridge is a command in the container first** (`node jira-agent/dist-bridge/bridge.mjs`); a VS Code extension shell comes in J5 | No install in VS Code, easy to test, works in any container. VS Code only forwards the port | VS Code shell first, as extension-next-2: J1 grows by the vsix build; the local port is found for you |
| D4 | **The MCP server is inside the bridge, over HTTP on loopback** | One process, no dependency. Claude Code is started with `--strict-mcp-config`, so it is the only server | A small stdio program that Claude Code starts and that talks to the bridge: one more process, immune to an HTTP time limit. Spike S3 decides |
| D5 | **Claude Code gets no built-in tool** (`--tools ""`) | What it reads in Jira then has nowhere to go but the Jira tools you allowed. A setting "Workspace tools" could turn files and commands on later | With built-in tools, text from Jira can reach the container's files, shell and network. Not recommended before J5 |
| D6 | **Jira is asked with your browser session.** A change that the session cannot make from the service worker goes through a Jira tab; a personal access token is the last resort | Nothing to set up and nothing stored. Spike S2 says which of the three your Jira needs | Token first: one more secret in the browser, but no dependence on S2 |
| D7 | **The default is Read only, one project, no board; a new conversation starts in Plan** | The safe start for an agent that reads text anyone in Jira can write | — |
| D8 | **Deleting, and "any other request", can only ever ask** | A click each is cheap; an allowed delete driven by a planted sentence is not | — |
| D9 | **Jira is touched only while a page of the extension is open** | Easy to say and to trust: you can watch every change. It also keeps the service worker within Chrome's rules | Background work needs an offscreen page or alarms, and a decision that changes may happen unseen |
| D10 | **Jira Data Center and Server only** | "Self-hosted" is the request. Cloud has another API version, another sign-in and its own MCP server | — |
| D11 | **The log keeps no text** | Jira's own history has it, in the right place, with the right permissions | — |

## 2. Phases

Each phase ends green on its own tests and with its documents written. Use cases get their acceptance criteria at the start of their phase, before code.

### J0. Spikes: on your real Jira and a real dev container

Throwaway code. Each answers one question that the design depends on. **J0 decides D4 and D6 and can change J2 and J3.**

| | Question | If no |
|---|---|---|
| S1 | Does a request from the service worker, with the origin's permission, carry your Jira session and read `/rest/api/2/myself`? | Reads go through a Jira tab too, or the token |
| S2 | Does Jira accept a change (a comment on a test issue) from the service worker with `X-Atlassian-Token: no-check`? | Changes go through a Jira tab; if that fails, the token |
| S3 | Does `claude -p` with `--tools "" --strict-mcp-config --mcp-config` (HTTP, a header) list and call a tool, and wait ten minutes for one answer? | The stdio shim of D4; or a shorter approval time |
| S4 | Does the port of a program started in the container's terminal arrive on the same number on your computer, and survive a reloaded window? | `forwardPorts` in `devcontainer.json`, or the VS Code shell first (D3) |
| S5 | Which Jira version is it: do `createmeta/{project}/issuetypes` and `/rest/agile/1.0` exist? | The older `createmeta` shape; no board operations without Jira Software |
| S6 | Does Claude Code in the container reach its model provider with built-in tools off, and what does one turn with five tool calls cost? | — (a number for D2) |

### J1. The conversation, without Jira (JA-02, JA-03, JA-04)

Extension-next-2's Claude tab as a product of its own.

- The package: `jira-agent/` with build, tests, lint, its own `AGENTS.md` and `docs/`.
- The bridge core, ported: protocol (`jira-agent`, version 1), the three checks, pairing, conversations, the run with the flags of [specification, section 7](specification.md#7-how-claude-code-is-started) and an empty offer.
- The bridge's command: listens, prints the connection code once, stops on Ctrl+C.
- The extension: manifest with no host, service worker, the Agent tab with the composer of [UX 4.2](ux.md#42-the-composer) without chips, Plan and kept prompts; Setup step 3.
- Structure test: who listens (one file), who starts a process (one file), who fetches (one file, to loopback).

Done when: a prompt typed in Chrome is answered by the real Claude Code in a container, and Claude says it has no tools.

### J2. Reading Jira (JA-01, JA-05, JA-06, JA-07)

- The catalogue (pure): the read operations, their schemas, their request shapes.
- The policy and its presets; the Access screen; Setup steps 1 and 2.
- The gate: catalogue, policy, scope, guard. The Jira port and the one file of paths.
- The bridge: the MCP endpoint, the call queue, `calls` and `result`, the events `call` and `outcome`, the run token.
- The pump: a page of the extension keeps the service worker polling; `browser_away`.
- Call rows in the conversation; the Activity screen and the log.
- Tests: a Jira in memory (`test/jira_model.ts`), a stand-in Claude Code that speaks MCP, the scope tests of section 4.

Done when: "summarise the open bugs of ATK" works on your Jira, and asking for an issue of another project is refused and logged.

### J3. Changing Jira (JA-08, JA-09)

- The change operations and the ask-only ones (without `jira_request`).
- Approvals: kept in session storage, bound to the call's id and arguments; the card, "Approve all", "Don't ask again in this conversation", expiry, a reason on Deny.
- The read before a change (scope), before-and-after for an edit, the cap on changes per turn.
- Plan and Act.
- Whatever S2 asked for: the Jira tab's script, or the token.

Done when: "give every ATK bug without a component one" produces fourteen cards, "Approve all" changes fourteen issues, and Jira's history shows them as yours.

### J4. A better editor (JA-10, JA-11)

- Chips: the issue or board of the active tab, `@` for issues seen.
- Kept prompts with `{issue}`, `{board}`, `{sprint}`.
- Markdown in Claude's answers, with links only to your Jira.
- Drafts and the last prompts; the full view with Activity beside the conversation.

### J5. Wider (JA-12)

- `jira_request`: ask only, the whole request shown, administration paths refused.
- More of the catalogue, by demand: worklogs read, attachments listed, watchers, the change history.
- The VS Code shell of the bridge: a command, the status bar, the forwarded address found for you.
- "Workspace tools" (D5), if wanted: a setting, a warning, and its own rule.
- A rehearsal mode: every change is shown and none is sent.

## 3. Not planned

Said so nobody assumes it: Jira Cloud. Administration of any kind. Attachments' contents. Work while no page of the extension is open, and schedules. Several Jira addresses at once. A shared policy for a team. Undo (Jira's history is the record). Sending Balto's merge request data to the agent. Firefox.

## 4. Tests that hold the design

| What | Test |
|---|---|
| JR-1 | Structure: no file of the bridge imports the Jira port or names an API root; no message type to the bridge has a field for an address or a credential |
| JR-2 | The guard, table-driven: every catalogue shape passes; every other method and path is refused, with the paths that look alike (`/rest/api/2/../`, encoded slashes, another origin, a query that carries a path) |
| JR-3, JR-4 | An approval sent by a content script, by the bridge, or for other arguments than the call's, is not taken. No operation marked ask-only can be stored as allow |
| JR-5 | Against the Jira in memory: a moved issue's old key; a search written to escape (`) OR (project = SECRET`, a trailing `ORDER BY`, a comment); a board that shows another project; a link with one end outside. Each returns nothing from outside and says nothing of its number |
| JR-8 | The arguments of every started run contain `--tools ""` and `--strict-mcp-config`, and no flag from a list of widening ones |
| JR-9 | The three checks before every route, as in extension-next-2's `bridge.test.ts`; `/mcp` refuses the connection code and takes only its run's token |
| JR-11 | No line of the log has a property that can hold a comment's or a description's text: a closed schema |
| End to end | Playwright: the built extension, a stub Jira that serves the Jira in memory, the real bridge, the stand-in Claude Code. A turn that reads, a change approved, a change denied, a call out of scope |

The package gets its own `verify` command. Adding it to the root's `npm run verify` is a one-line change to the root, proposed with J1.

## 5. What I need from you

1. **"Go" for J0,** and a Jira test issue the spikes may comment on.
2. **D1:** this repository, or one of its own; and a name.
3. **D2:** whether issue text may go to the model provider your container uses.
4. Anything in section 1 you see differently.
