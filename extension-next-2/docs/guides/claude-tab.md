# Use Claude Code from Chrome

How to send prompts from Balto's **Claude** tab in Chrome to Claude Code in your workspace, and read its answers. The behaviour is [UC-37](../use-cases.md#uc-37-ask-claude-code-from-chrome); how it is built is in [C3, the bridge to Claude Code](../architecture/c3-components.md#the-bridge-to-claude-code); the rules it touches are in [rules, section 4](../rules.md#4-rules-the-claude-tab-touches).

[Documentation index](../README.md)

## 1. What you need

- **Balto for VS Code installed where the workspace runs** ([Install Balto in VS Code](install-vscode.md)). In a dev container that is inside the container.
- **A Claude Code that works in that workspace.** Balto uses the first that exists: `claude` on the path, `~/.local/bin/claude`, `~/.claude/local/claude`, then the one inside the Claude Code extension.
- **Balto for Chrome** on the same computer as the VS Code window.

Nothing is added to `devcontainer.json`. VS Code forwards the bridge's port to your computer when you ask for the connection.

## 2. Connect

1. In the VS Code window of the workspace, open the command palette and run **Balto: Connect Chrome to Claude Code**. The status bar shows **Claude for Chrome** and says that the code is copied.
2. In Chrome, turn the tab on once: Balto's **Settings**, **Claude Code**, **Show the Claude tab**. It is off until you do. Then open the **Claude** tab in Balto's side panel, paste the code and click **Connect**. Chrome asks to allow `127.0.0.1`: that is your own computer.
3. Type a prompt and press Enter. Claude's words appear as it writes them, and each tool it uses is named.

The next prompt continues the same conversation. You can close the side panel while Claude works: opened again, it shows the conversation and what was written meanwhile.

### Several conversations

**New conversation**, in the menu **…** at the end of the bar under the prompt, adds one and shows it; the ones before it are kept, and Claude can work in several at the same time. **The switcher**, the pill at the start of the bar, lists them, each by the first line of its first prompt; **where Claude is working now, it says "working"**, also for a conversation you are not looking at; those come first, then the most recently active. Choose one to show it. **Close conversation** in the menu closes the one that is shown; if Claude is working in it, Balto asks first and stops the turn. Beside the switcher, the bar names the project: the git repository and its branch.

- At most eight conversations. Close one to start a ninth.
- Each conversation is its own Claude Code session and, while Claude works in it, its own Claude Code process, on your account.
- **Sessions you started elsewhere are listed too**, under their repository and branch: every Claude Code session open in a terminal or in the Claude Code extension on the machine where the workspace runs. Choose one to read what was said in it. What you send continues it **here, as a copy**: Claude Code copies the session into a new conversation of this tab, in that session's folder, and the session in the terminal or in VS Code is left as it is. Balto only reads Claude Code's files to list and show them.
- Both sides must be up to date: an older Balto in VS Code is refused with "Balto in VS Code is older than this Balto and has to be updated." Build and install it again ([Install Balto in VS Code](install-vscode.md#6-update)), and reload Balto in Chrome.

## 3. Stop

| To | Do |
|---|---|
| End the turn that is running | **Stop** in the tab, for the conversation that is shown. The conversation can go on. |
| Forget one conversation | **Close conversation** in the menu **…**. Claude Code keeps its own record. |
| See the conversation in VS Code | **Open in VS Code**: the one that is shown is opened in the Claude Code extension of that window. |
| Forget the address and the code in the browser | **Disconnect** in the tab. Turning **Show the Claude tab** off in Settings does the same, and removes the tab. |
| Close the port and forget the code in VS Code | Click **Claude for Chrome** in VS Code's status bar, or run **Balto: Stop Sharing Claude Code with Chrome**. Claude stops working in every conversation. "Forget everything in this VS Code" does the same. |

## 4. Things to know

- **What Claude Code may do.** Balto starts Claude Code headless and passes no flag that widens what it may do. Nobody is there to answer a permission question, so a tool that Claude Code's settings do not allow is refused, and the tab says "Not allowed: …". To let it edit files or run commands, allow that in Claude Code's own settings in the workspace (`permissions` in `.claude/settings.json` or `~/.claude/settings.json`).
- **Bedrock.** Claude Code is started with the environment of VS Code's extension host. Put `CLAUDE_CODE_USE_BEDROCK`, the region and the profile in the `env` block of Claude Code's `settings.json`, or in `containerEnv` of the dev container. Variables that exist only in a shell profile may not reach it. When temporary AWS credentials expire, the turn fails and the tab shows Claude Code's own message; sign in again in the container and send the prompt again.
- **One side at a time.** "Open in VS Code" shows the same session in the Claude Code extension. Do not write to it there while a turn from Chrome runs.
- **A new code replaces the old one.** After a rebuilt container, or when VS Code gives the port another number on your computer, run the command again and paste the new code.
- **Cost.** Every prompt is a Claude Code run on your account, as in the terminal.
- **What is passed on** is Claude's words, the tools' names with a file or the first line of a command, and how the turn ended. What Claude thought and what a tool returned are not passed on. No merge request data is attached to a prompt.

## 5. What keeps it safe

The bridge takes prompts for an agent that can read your workspace and, when its settings allow, change it.

- **Off until you turn it on.** While "Show the Claude tab" is off, Balto in Chrome asks nothing of your computer.
- **Nothing listens until you ask.** No port is open after installing Balto. While one is, the status bar says so.
- **This computer only.** The socket is bound to `127.0.0.1` in the workspace, and VS Code's own port forwarding carries it to your computer. In Chrome a code is a code only when its address is `http://127.0.0.1` or `http://localhost`.
- **Three checks before anything is done:** the request names this computer, it does not come from a web page, and it carries the connection code.
- **The code** is 256 random bits behind the address. VS Code keeps only its SHA-256 hash; Chrome keeps the address and the code in its extension storage, readable by Balto's own pages and service worker only.
- **A page of GitLab cannot use the tab.** The service worker takes the Claude tab's messages from Balto's own pages only.
- **Claude's text is shown as text,** never as markup.
- **What is left:** a program on your computer that reads Chrome's storage, or the clipboard at the moment of copying, has the code. Text that Claude reads in the workspace can try to steer it; that is as in the terminal, and Claude Code's own permission settings are the limit.

## 6. What was tried, and what was not

Tried on 1 December 2026, on a Mac, with VS Code 1.148 and Claude Code 2.1.330: the command copies a code, the bridge answers with it and refuses a wrong one, a click on the status bar item stops the sharing, and one prompt to the real Claude Code came back as events.

| Not tried | What to expect |
|---|---|
| A real dev container | VS Code's forwarding of the port was only exercised on a local window. If the forwarded port does not survive a reloaded window, run the command again. |
| Bedrock | Claude Code is started with the same environment either way. |
| The real Chrome extension and a real VS Code together | Each half was tried against the other half's real code, not both programs at once. |
| "Open in VS Code" against the real Claude Code extension | It calls that extension's command `claude-vscode.primaryEditor.open`, which its own links call in version 2.1.330. |
| VS Code in a browser tab (Codespaces) | The forwarded address is not a loopback address there, and Chrome refuses it as a code. |

Several conversations at once were tried with a stand-in for Claude Code, in the tests. **Two real Claude Code processes working in one folder at the same time were not tried:** they can edit the same files.

Not built: answering Claude's permission questions from Chrome; sending merge request data with a prompt; rendering Markdown (fenced code is shown as code, the rest is text); sending a prompt into a session open elsewhere itself (it goes to a copy); remembering which conversation was shown when the panel closes; more than one VS Code window sharing at a time; the conversations after VS Code's window is loaded again (Claude Code still has each session: `claude --resume` in the terminal finds it).
