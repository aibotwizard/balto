# Jura

Ask Claude Code to work in your self-hosted Jira from Chrome's side panel, while the model's harness stays contained in your dev container and you decide exactly what it may do.

![System overview](docs/system-overview.svg)

- **Contained.** Claude Code runs headless in the dev container with no built-in tool: no files, no commands, no web. Its only tools are Jira's, served by the bridge beside it.
- **One door.** The bridge listens on `127.0.0.1` in the container. Chrome dials it with a connection code through the forwarded port. The container has no Jira address, cookie or token.
- **One gate.** Every call passes the extension's service worker: catalogue, policy, scope, your approval, guard. Jira is asked with your own session.
- **Your access.** Projects by key (`ATK` only, or all), boards by choice, custom fields by name, and for each of 24 operations Off, Ask or Allow. Deleting can only ask. A conversation starts in Plan.

Documentation: [docs/](docs/README.md). Agents start at [AGENTS.md](AGENTS.md). **Not yet tried on a real Jira:** [docs/roadmap.md](docs/roadmap.md).

## Try it

```bash
node extension-jura/build.mjs                    # dist/, dist-bridge/bridge.mjs, jura-vscode.vsix
code --install-extension extension-jura/jura-vscode.vsix
```

1. Chrome: `chrome://extensions`, Developer mode, **Load unpacked**, choose `extension-jura/dist`. Click Jura's icon.
2. In VS Code: **Jura: Start the Bridge and Copy the Connection Code**; in a dev container window, install the extension in the container first ("Install in Dev Container"). Or, in the dev container's terminal: `node extension-jura/dist-bridge/bridge.mjs`, which prints the code.
3. Open the side panel on a tab of your Jira: one click takes its address and the project it shows. Elsewhere, type the address and find the project. Then paste the code.

## Commands

| To | Command |
|---|---|
| Tests | `npx vitest run --root extension-jura` |
| End-to-end | `bash extension-jura/scripts/e2e.sh` |
| Typecheck, lint | `npx tsc -p extension-jura`, `npx eslint extension-jura` |
