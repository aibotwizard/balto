# Jura for VS Code

Starts Jura's bridge in the workspace, so Claude Code in your dev container can work in your self-hosted Jira through Jura in Chrome. It is the same bridge as `node bridge.mjs` in the container's terminal, with VS Code finding the forwarded address for you.

1. **Jura: Start the Bridge and Copy the Connection Code** (Command Palette). The bridge listens on `127.0.0.1` in the workspace; VS Code forwards the port to your computer; the code is copied.
2. In Chrome, open Jura's side panel and paste the code at Connect.
3. The status bar says **Jura** while the bridge runs. Click it to copy the code again or to stop the bridge.

Nothing listens until you run the first command. Stopping the bridge, or closing the window, stops every turn, and the code is good no more.

Claude Code runs headless with no built-in tool: its only tools are Jira's, through Jura's gate in Chrome. Settings: `jura.workFolder` (where it runs, default `~/.jura/work`) and `jura.claudePath`.

In a dev container window, install this extension in the container (Extensions view, "Install in Dev Container"): it runs where Claude Code is.
