# extension-next

Balto as one Chrome extension, with GitLab as its only backend: GitLab.com or the team's self-hosted GitLab. No server.

**Documentation: [docs/](docs/README.md).** Use cases with acceptance criteria, the C4 architecture, the rules, the UX as built, and where code and specification disagree. AI coding agents start at [AGENTS.md](AGENTS.md). What is built and what is not: [docs/roadmap.md](docs/roadmap.md). The original proposal and the record of each phase are in [docs/extension-next](../docs/extension-next/README.md).

The same source also builds **Balto for VS Code**: the same screens and rules, in VS Code's look, for a workspace or dev container that reaches GitLab without a sign-in, or with a personal access token (GitLab.com). It is described in [docs/extension-next/vscode.md](../docs/extension-next/vscode.md).

The Chrome extension has a **Claude** tab: prompts for Claude Code in the workspace, and its answers. Balto for VS Code is its other end, after the command "Balto: Connect Chrome to Claude Code". It is described in [docs/extension-next/claude-tab.md](../docs/extension-next/claude-tab.md).

## Try it

```bash
node extension-next/build.mjs          # writes extension-next/dist
```

In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `extension-next/dist`. Then open any page of your GitLab, click the Balto icon and follow Setup.

The current extension (`extension/`) and the Go server are not changed. Both can be installed side by side.

## Try it in VS Code

```bash
node extension-next/build.mjs                                # also writes extension-next/dist-vscode and balto-vscode.vsix
code --install-extension extension-next/balto-vscode.vsix    # in the terminal of the dev container
```

Or run it without installing: `code --extensionDevelopmentPath="$PWD/extension-next/dist-vscode" .`

Every step, also for a dev container, updating and removing: [Install Balto in VS Code](../docs/extension-next/vscode-install.md).

Click Balto's icon in the activity bar. Balto finds the GitLab address in the setting `balto.gitlabUrl`, the environment or the workspace's git remote, and asks GitLab who you are. A workspace that reaches GitLab without a sign-in needs no token. On GitLab.com, or a GitLab that asks for a sign-in, Balto asks for a personal access token in VS Code's own box and VS Code keeps it in its secret storage. Then only the team is asked, once.

## Commands

| To | Command |
|---|---|
| Unit tests | `npx vitest run --root extension-next` |
| Typecheck | `npx tsc -p extension-next` |
| End-to-end tests (Chromium, stub GitLab; the Chrome extension, and the VS Code view against the real host) | `bash scripts/test-e2e-next.sh` |
| Everything | `npm run verify` (includes the three above) |

## Where things are

```text
src/core/        PURE: working clock, timeline, ladder, reviewer pick, agreement rules.
                 From the TypeScript backend before the Go port (commit 4978191), tests unchanged.
src/gitlab/      the only code that knows GitLab's REST interface: the port, the reader, the request guard
src/teamspace/   the team space: team.json and members/<username>.json, closed schemas, reader and writer
src/engine/      the service worker: sync, evaluator, dispatcher (the only notifier), badge, local API
src/content/     the content script on the allowed GitLab address: the pill and the write bridge
src/ui/          the popup, and the side panel and full view (one bundle, two widths); transport.ts is the
                 seam to the host: Chrome by default, VS Code when the view runs there
src/vscode/      Balto for VS Code: extension.ts (the only file that imports `vscode`), the host, the
                 engine's port over VS Code, files instead of chrome.storage, requests without a sign-in or with a token
vscode/          the VS Code manifest, its icon and its README
test/            the GitLab model (a small GitLab in memory), a fake Chrome, a recorder of what VS Code
                 would show, the scenario of the prototype
e2e/             Playwright against the stub GitLab, which serves the GitLab model over HTTP
```

## Rules the tests hold

- `core/` is pure: no chrome, no DOM, no network, no current time (`src/core/purity.test.ts`, and lint).
- Only `src/gitlab/` holds a GitLab path (lint). Reads are GET under `/api/v4`; writes are the reviewer field, the team space's two kinds of file, its project and its branch, and nothing else (`src/gitlab/guard.test.ts`, the e2e test "rule 1").
- Only the dispatcher shows a notification, and no alarm reaches a writer (`src/architecture.test.ts`).
- The team space's files are closed: no field that could carry free text (`src/teamspace/schemas.test.ts`).
- The token never reaches the content script (build check and `src/architecture.test.ts`).
- In VS Code: only `src/vscode/extension.ts` imports `vscode`; a notification is shown in one line of it, reached only from the dispatcher; no request carries a token, a cookie or a CSRF token, and no code could add one (`src/architecture.test.ts`, `src/vscode/host.test.ts`, the build check).
- The bridge to Claude Code (UC-37): one file listens, on the loopback address only, and one starts a process, both only after the member's command; nothing of it imports the GitLab port; a web page and a GitLab page cannot use it (`src/architecture.test.ts`, `src/vscode/claude/bridge.test.ts`, `e2e/claude.spec.ts`).
