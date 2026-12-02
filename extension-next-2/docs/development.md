# Balto extension-next: development guide

How to build, run and test extension-next on your own machine, and how a change is made. It applies to people and to AI coding agents alike.

[Documentation index](README.md)

Run every command from the repository root. You need Node.js 22 or later. The package has no dependencies of its own: it uses the repository's TypeScript, esbuild, Vitest, ESLint and Playwright, installed by `npm install` at the root.

## 1. Commands

| To | Command |
|---|---|
| **Run the whole verification loop (no task is done until it is green)** | `npm run verify` |
| Unit tests | `npx vitest run --root extension-next` |
| One test file, or tests by name | `npx vitest run --root extension-next src/engine/queue.test.ts`, `npx vitest run --root extension-next -t "UC-31"` |
| Typecheck | `npx tsc -p extension-next` |
| Lint | `npx eslint extension-next` |
| Build both extensions | `node extension-next/build.mjs` writes `extension-next/dist/`, `dist-vscode/` and `balto-vscode.vsix` |
| End-to-end tests | `bash scripts/test-e2e-next.sh` builds `dist-e2e/` and runs Playwright in Chromium against the stub GitLab |
| One end-to-end test | `bash scripts/test-e2e-next.sh -g "UC-31"`; add `--headed` to watch |
| A real VS Code, on request | `BALTO_VSCODE="/Applications/Visual Studio Code.app/Contents/MacOS/Code" bash scripts/test-e2e-next.sh vscode-real` |
| Which criteria a test names | `node extension-next/scripts/spec-coverage.mjs` |

`npm run verify` is the repository's loop: it also runs the server product's checks. For extension-next it runs the typecheck, the lint, the unit tests, the build with its bundle checks, and the end-to-end tests.

## 2. Try it

**In Chrome.** Build, open `chrome://extensions`, turn on Developer mode, click "Load unpacked" and choose `extension-next/dist`. Open any page of your GitLab, click Balto's icon and follow Setup. The current extension (`extension/`) and the server can stay installed beside it.

**In VS Code.** `code --extensionDevelopmentPath="$PWD/extension-next/dist-vscode" .` runs it without installing. Every step, also for a dev container: [Install Balto in VS Code](guides/install-vscode.md).

**The Claude tab.** [Use Claude Code from Chrome](guides/claude-tab.md).

## 3. Tests

| Layer | Where | What stands in for the outside |
|---|---|---|
| The core | `src/core/**/*.test.ts` | Nothing: it is pure |
| GitLab port, team space | `src/gitlab/`, `src/teamspace/` | `test/gitlab_model.ts`, a small GitLab in memory; recorded answers in `test/fixtures/gitlab-latest/` |
| The engine | `src/engine/*.test.ts` | `test/harness.ts`: the GitLab model, `test/fake_chrome.ts`, a time you set. `test/scenario.ts` is a team with MRs in every state |
| The screens | `src/ui/**/*.test.ts`, `src/vscode/view.test.ts` | jsdom and a `Snapshot` |
| The VS Code host | `src/vscode/*.test.ts` | `test/vscode_harness.ts`: `fakeShell` records what VS Code would show; temporary folders |
| The bridge to Claude Code | `src/vscode/claude/`, `src/claude/` | Real sockets on the loopback address; `test/fixtures/claude/fake-claude.mjs` plays Claude Code |
| The structure | `src/architecture.test.ts`, `src/core/purity.test.ts` | The source text itself |
| End to end | `extension-next/e2e/*.spec.ts` | `e2e/gitlab-stub/server.ts` serves the GitLab model over HTTP: on port 5200 with a session and a CSRF token for Chrome, on 5201 with no sign-in for VS Code |

- **No test talks to a real GitLab,** and none starts the real Claude Code, except `e2e/vscode-real.spec.ts` with `BALTO_REAL_CLAUDE=1`, which costs one short answer.
- **Name each test after its ID:** `it('UC-31 A2: asked to review after dismissing, it returns', …)`. A test under `describe('UC-03 …')` may start with the flow alone: `it('A2: …')`. A rule's test starts with `rule 17: …`.
- **Time is an argument.** The harness sets `now`; nothing in the engine reads the clock except through `Deps.now`.
- The end-to-end tests write screenshots to `extension-next/e2e/screenshots/`. Look at them after a change to a screen.

## 4. How a change is made

1. **Find the use case.** Every change names the IDs it implements, from [use-cases.md](use-cases.md). If the behaviour has no use case, write the text first: actor, trigger, main flow, alternative flows, errors, and an acceptance criterion for each. A person accepts it, or it is marked "proposed" when the person directing the work asked for the build.
2. **Check the rules.** Read [rules.md](rules.md). If the change needs a new write to GitLab, a permission, a field in a team space file, a dependency, a listener, a process or a new place a request leaves from: stop and ask.
3. **Find where it goes.** [C4, section 10](architecture/c4-code.md#10-folder-layout) has the table. A rule goes in `core/` or `engine/`, never in a view.
4. **Write the test first,** named after the ID, at the lowest layer that can prove it. Add an end-to-end test when a member's flow across containers changes.
5. **Make it pass.** Never weaken a check to get green: do not delete a test, loosen an assertion, or widen a list in `architecture.test.ts` to step past a failure. If a test is wrong, say so and let a person decide.
6. **Change the documents in the same merge request.** The criterion's state in [use-cases.md](use-cases.md); [ux.md](ux.md) when a screen or a word changes; the C4 documents when a container, a component, a seam, a stored key, a request or a file changes; the decisions table when a decision changes; [roadmap.md](roadmap.md) when something moves between "built" and "not built".
7. **Run `npm run verify`** and `node extension-next/scripts/spec-coverage.mjs`. Build again, so that `extension-next/dist` matches the source.

## 5. Definition of done

- The change names its use-case IDs, and each new or changed flow has a test that names it.
- `npm run verify` is green, and its output is in the merge request.
- No criterion is marked "Proven" without a test (`spec-coverage.mjs --strict` exits 0).
- The documents say what the code now does. Nothing is described as built that is not.
- Every decision the task did not specify is listed under "Decisions made".
- A person is named as accountable.

## 6. Merge requests

Every MR description contains this block:

```text
Purpose:            one or two sentences
Use cases:          UC-31, UC-31 A2
Accountable human:  the person who directed this work
Tests run:          the commands and their result
Proof it works:     output, screenshot or recording
Decisions made:     anything you chose that the task did not specify
Docs updated:       yes, or why not needed
```

The title starts with the main use-case ID. An agent's approval never counts as a person's approval. Keep MRs small: one flow or one component at a time.

## 7. Not there yet

- Nothing has been run against a signed-in, real GitLab, or in a real dev container ([roadmap, section 4](roadmap.md#4-risks-and-what-has-not-been-tried)).
- `spec-coverage.mjs` is not part of `npm run verify`.
- There is no parity fixture between this core and the Go core of the server product.
