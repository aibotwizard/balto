# Development

Commands, tests, and how a change is made. Run commands from the repository's root; the root's tools (TypeScript, esbuild, Vitest, Playwright, ESLint) are used, and Jura adds no dependency.

[Documentation index](README.md)

## 1. Commands

| To | Command |
|---|---|
| Build the extension and the bridge | `node extension-jura/build.mjs` → `extension-jura/dist/`, `extension-jura/dist-bridge/bridge.mjs` |
| Unit and integration tests | `npx vitest run --root extension-jura` |
| Tests of one use case | `npx vitest run --root extension-jura -t "JA-08"` |
| Typecheck, lint | `npx tsc -p extension-jura`, `npx eslint extension-jura` |
| End-to-end tests (Chromium, stub Jira, real bridge) | `bash extension-jura/scripts/e2e.sh` |
| Which criteria a test names | `node extension-jura/scripts/spec-coverage.mjs` (`--check` fails on a criterion marked Proven that no test names) |
| The whole chain with the real Claude Code (costs a model turn) | `JURA_REAL_CLAUDE=1 npx vitest run --root extension-jura test/real_claude.test.ts` |
| Everything | `npm run verify` |

## 2. Try it

1. `node extension-jura/build.mjs`.
2. In Chrome, `chrome://extensions`, Developer mode, **Load unpacked**, choose `extension-jura/dist`. Click Jura's icon: the side panel opens.
3. In the dev container's terminal: `node extension-jura/dist-bridge/bridge.mjs` (or copy that one file anywhere in the container; it needs Node 18 or later and Claude Code). It prints a connection code. Options: `--port`, `--cwd`, `--claude`.
4. Follow Setup in the side panel.

## 3. Tests

| Where | What |
|---|---|
| `test/jira_model.ts`, `test/jql.ts` | A Jira Data Center in memory: REST API 2 and agile 1.0 shapes, a JQL subset that evaluates faithfully enough that an escaping query really escapes, moved issues, a board that shows two projects. `test/jira_model.test.ts` holds it |
| `test/harness.ts` | The world the tests share (ATK in scope, SEC never), a fetch that reaches the model, a fake Chrome |
| `test/fixtures/fake-claude.mjs` | A stand-in for Claude Code, started as a process by the real `run.ts`. It reads the MCP config and speaks MCP to the bridge as the real one does. The prompt drives it: `CALL <tool> <json>`, `TOOLS`, `PARALLEL`, `SLOW`, `CRASH` |
| `src/engine/jura.test.ts` | The service worker's handlers end to end: fake Chrome, the real bridge on a socket, the stand-in as a process, the Jira in memory |
| `src/architecture.test.ts` | Who fetches, who listens, who starts a process, who imports what |
| `e2e/jura.spec.ts` | The built extension in Chromium, the stub Jira over HTTP, the real bridge |

## 4. How a change is made

- Start from a use case and name its criterion; write the test first, named after it: `it('JA-08.4: …')`.
- Change the documents with the behaviour: the criterion and its state in [use-cases.md](use-cases.md), the screen in [ux.md](ux.md), the structure in [architecture.md](architecture.md).
- A new operation is a line in `src/shared/catalogue.ts`, its `prepare` and `execute` in `src/jira/ops.ts`, its shape in `src/jira/guard.ts`, and a test of its scope in `src/engine/gate.test.ts`. A new shape needs a person's approval (JR-2).
- Never weaken a check to get green (JR-15).
