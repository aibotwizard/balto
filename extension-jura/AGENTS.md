# AGENTS.md for extension-jura

Instructions for AI coding agents working in `extension-jura/`. People are welcome to read it too. Keep it short.

## What this package is

**Jura: a Chrome extension with which Claude Code, running headless in a dev container, works in a self-hosted Jira (Data Center or Server), and a small bridge that runs beside Claude Code in the container.**

- The model does not run in the browser. The container reaches the browser only through the bridge's loopback port, and never reaches Jira.
- Every call of Claude's passes the gate in the service worker: catalogue, policy, scope, approval, guard. Jira is asked with the user's own browser session.
- **Jura is not Balto.** It reads and writes comment and description text, which Balto's rule 2 forbids, so the repository's AGENTS.md rules about Balto do not bind it; its own rules below do. It imports nothing from outside this folder and nothing outside it imports it.
- It has not been tried on a real Jira. See [docs/roadmap.md](docs/roadmap.md), section 2.

## Read what your task needs

| When you are | Read |
|---|---|
| Starting any change | [docs/rules.md](docs/rules.md), [docs/development.md](docs/development.md) section 4 |
| Implementing or changing a behaviour | [docs/use-cases.md](docs/use-cases.md), [docs/glossary.md](docs/glossary.md) |
| Adding an operation, or touching the gate or what reaches Jira | [docs/product.md](docs/product.md) sections 3 and 4, [docs/architecture.md](docs/architecture.md) section 5 |
| Touching the bridge or how Claude Code is started | [docs/architecture.md](docs/architecture.md) sections 4 and 6 |
| Working on a screen or a word | [docs/ux.md](docs/ux.md) |
| Meeting an open decision | [docs/roadmap.md](docs/roadmap.md) section 4 |

## Rules you must not break

The full list, with what holds each, is [docs/rules.md](docs/rules.md). If a task seems to need breaking one, stop and ask.

1. **Jira is reached from `src/jira/port.ts` only.** The bridge and Claude Code never get a Jira address, cookie or token.
2. **Every request to Jira is one of the catalogue's shapes** (`src/jira/guard.ts`). A new shape needs a person's approval.
3. **Nothing changes in Jira unless allowed or approved by a click.** Ask-only operations are never allowed.
4. **The policy and approvals change only from the extension's own pages.**
5. **Judge scope on what Jira answers,** not only on what was asked.
6. **Never administer Jira,** also not through `request`.
7. **Never hard-code a Jira address,** never add a host to the manifest.
8. **Claude Code gets no built-in tool and no MCP server but the bridge's.**
9. **The bridge listens on the loopback address only** and never dials out but to start Claude Code.
10. **Text from Jira and Claude is shown as text;** a link only to the user's Jira.
11. **The log keeps no text.**
12. **No rule in a view.**
13. **No dependency, listener, process or place a request leaves from** without a person's approval. `src/architecture.test.ts` lists each.
14. **Never weaken a check to get green.**

## How to work, in short

- Start from a use case; write the test first, named after the criterion: `it('JA-08.4: …')`.
- Change the documents with the behaviour, in the same change, and keep each criterion's state true.
- Open decisions belong to people.
- Do not name a document `claude.md`.

## Commands

| To | Command (from the repository's root) |
|---|---|
| Tests | `npx vitest run --root extension-jura` |
| Typecheck, lint | `npx tsc -p extension-jura`, `npx eslint extension-jura` |
| Build | `node extension-jura/build.mjs` |
| End-to-end | `bash extension-jura/scripts/e2e.sh` |
| Criteria named by tests | `node extension-jura/scripts/spec-coverage.mjs --check` |

## Where things are

```text
src/shared/   PURE: the bridge's protocol, the catalogue, the schema validator
src/policy/   PURE: the policy, presets, the offer
src/jira/     the only code that knows Jira: ops, guard, shape, jql, port, setup
src/engine/   the service worker: gate, handlers, store, log, bridge client
src/bridge/   the bridge, for Node in the container: routes, MCP, calls, conversations, run
src/vscode/   the bridge from a VS Code command (JA-15)
src/ui/       the side panel
test/, e2e/   a Jira in memory, a stand-in Claude Code, Playwright
docs/         this package's documentation
```
