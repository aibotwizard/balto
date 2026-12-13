# Jira agent

A proposal of 13 December 2026. **It was built the same day as [extension-jura](../../extension-jura/README.md), "Jura",** whose own documentation describes the code and is the one to keep current: [extension-jura/docs](../../extension-jura/docs/README.md). This folder is the proposal as it was.

You prompt Claude Code from Chrome's side panel. Claude Code runs headless in your dev container and can touch Jira only through tools that the extension serves, one forwarded port away. The extension is the only thing that reaches Jira, with your own session, and only for what you turned on: which projects, which boards, which operations, and which of them need your click each time.

![System overview](system-overview.svg)

| Document | What is in it |
|---|---|
| [specification.md](specification.md) | The parts, one turn step by step, the access model (policy, catalogue of operations, scope), the gate, the bridge's protocol, how Claude Code is started, the rules, what is left |
| [ux.md](ux.md) | The screens: Setup, Agent (conversation, approvals, composer), Access, Activity, Settings |
| [plan.md](plan.md) | The decisions taken by recommendation, the spikes, the phases J0 to J5, the tests, what is needed from you |
| [system-overview.svg](system-overview.svg) | The picture above |

## In five sentences

1. **Containment:** the model's harness is in the container with no built-in tools; its whole world is the Jira tools the extension offers.
2. **One door:** the bridge listens on the loopback address; Chrome dials it with a connection code (`http://127.0.0.1:47816#secret`), as in extension-next-2. Nothing in the container can dial the browser or Jira.
3. **One gate:** every tool call passes policy, scope, approval and guard in the extension's service worker before a request leaves for Jira.
4. **Your access model:** projects by key (`ATK` only, or all), boards by choice (none at first), and each operation Off, Ask or Allow. Deleting can only ever ask.
5. **Start safe:** Read only, one project, no board, a new conversation in Plan mode.
