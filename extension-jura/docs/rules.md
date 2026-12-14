# Rules

They override a task that conflicts with them. If a task seems to need breaking one, stop and ask the person directing you. Each rule names what holds it.

[Documentation index](README.md)

| | Rule | Held by |
|---|---|---|
| JR-1 | **Jira is reached from `src/jira/port.ts` only.** The bridge and Claude Code have no Jira address, no cookie and no token, and no message to the bridge carries one | `architecture.test.ts`: who fetches; `bridge/` imports nothing of `jira/`, `engine/` or `policy/`; no Jira path outside `jira/` (lint) |
| JR-2 | **Every request to Jira is one of the catalogue's shapes,** to the Jira you set, under `/rest/api/2/` or `/rest/agile/1.0/`. A new shape needs a person's approval | `jira/guard.test.ts` |
| JR-3 | **Nothing changes in Jira unless its operation is allowed or you approved that call by a click.** Ask-only operations are never allowed | `engine/gate.test.ts`, `policy/policy.test.ts` |
| JR-4 | **The policy and approvals change only by a message from a page of the extension.** A content script, a web page and the bridge cannot | `engine/index.test.ts`, `architecture.test.ts` |
| JR-5 | **Scope is judged on what Jira answers,** not only on what was asked | `engine/gate.test.ts` against the Jira in memory |
| JR-6 | **Never administer Jira,** also not through `request` | `jira/guard.test.ts` |
| JR-7 | **Never hard-code a Jira address,** and never add a host to the manifest. `activeTab` names no host: Chrome gives the address of the one tab Jura is opened on | `architecture.test.ts` |
| JR-8 | **Claude Code is started with no built-in tool and no MCP server but the bridge's.** No flag widens what it may do beyond Jura's tools | `bridge/run.test.ts` |
| JR-9 | **The bridge listens on the loopback address only, after you start it, and never dials out** but to start Claude Code. A code is a code only for `127.0.0.1` or `localhost` | `bridge/routes.test.ts`, `architecture.test.ts` |
| JR-10 | **Text from Jira and from Claude is shown as text,** never as markup the page would run; a link is a link only to your Jira | `ui/markdown.test.ts` |
| JR-11 | **The log keeps what was done, never the text** | `engine/log.test.ts` |
| JR-12 | **No rule in a view.** The gate decides; a screen shows what the service worker answers | Review; `architecture.test.ts` (ui imports) |
| JR-13 | **The service worker keeps nothing in memory** between messages but the serial line | Review |
| JR-14 | **No dependency, no listener, no process, no place a request leaves from** without a person's approval | `architecture.test.ts` lists each |
| JR-15 | **Never weaken a check to get green.** If a test is wrong, say so and let a person decide | Review |

## What is left, said plainly

- **Text in Jira can try to steer Claude.** The rules bound the harm to the operations you allowed, in the projects you allowed, and to what you approve. They cannot stop a harmful change inside those bounds. That is why Read only is the default and a conversation starts in Plan.
- **What Claude reads goes to the model provider** set up in the container, and stays in Claude Code's session records there.
- **Chrome keeps the connection code in clear** in the extension's storage. A program on your computer that reads it can send prompts; it still gets only what the policy allows, and changes that ask still need your click.
- **Allow means no question.** An allowed change is made the moment Claude asks; the cap on changes per turn is the only brake.
- **Jira sees you.** Every change is made in your name.
- **`request` answers are not filtered.** Every such call asks, and the card shows the whole request.
