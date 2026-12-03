# AGENTS.md for extension-next

Instructions for AI coding agents working in `extension-next/`. People are welcome to read it too. The repository's [AGENTS.md](../AGENTS.md) still applies; this file says what is different in this package and points to the documents that hold the rest. Keep it short.

## What this package is

Balto as an extension and nothing else: **one Chrome extension and one VS Code extension, built from one source, with GitLab as the only backend: GitLab.com or the company's self-hosted GitLab.** There is no Balto server here, no database and no account. Each host reads GitLab as its own member, derives whose move it is on every merge request (MR), and reminds that member.

- **It changes GitLab in two ways only, each after a click:** the reviewer field of an MR, and Balto's own files in the team space.
- **The team's shared data is two kinds of file in one GitLab project,** the team space: `team.json` and `members/<username>.json`.
- **It is built beside the server product,** which it must not change. Nothing under `internal/`, `cmd/`, `app/`, `extension/` or `e2e/` is touched by a task in this package.
- **It has not been tried on a real GitLab.**

Read [docs/product.md](docs/product.md) before assuming anything from the server product: most of its integrations do not exist here.

## Read what your task needs

Read the rules before your first change. Then load only the documents that match the task.

| When you are | Read |
|---|---|
| Starting any change | [docs/rules.md](docs/rules.md) (they override a task that conflicts with them), [docs/development.md](docs/development.md) section 4 (how a change is made) |
| Looking for a command, or writing tests | [docs/development.md](docs/development.md) |
| Implementing or changing a behaviour | [docs/use-cases.md](docs/use-cases.md): every behaviour has an ID such as `UC-31 A2`, with acceptance criteria and their state. [docs/glossary.md](docs/glossary.md) is the vocabulary |
| Deciding where code goes, or crossing a boundary | [docs/architecture/c3-components.md](docs/architecture/c3-components.md) (seams, dependency rules), [docs/architecture/c4-code.md](docs/architecture/c4-code.md) section 10 (folder layout) |
| Touching what is read from or written to GitLab, or what is stored | [docs/architecture/c4-code.md](docs/architecture/c4-code.md) sections 6 to 8 |
| Working on a screen or a word | [docs/ux.md](docs/ux.md) |
| Working on the VS Code extension or the Claude tab | [docs/architecture/c2-containers.md](docs/architecture/c2-containers.md), [docs/architecture/c3-components.md](docs/architecture/c3-components.md) section 4 |
| Meeting an open decision, or something not built | [docs/roadmap.md](docs/roadmap.md) |
| Unsure whether the code or the text is right | [docs/traceability.md](docs/traceability.md) section 4 |

## Rules you must not break

The full list, with the test that holds each, is [docs/rules.md](docs/rules.md). If a task seems to require breaking one, stop and ask the person directing you.

1. **Never add a way to approve, merge, close, comment on or label an MR, or to edit its description.** Every request passes the guard in `src/gitlab/guard.ts`; do not add a write shape without a person's approval.
2. **Never store or send diffs, file contents, comment text or description text.** The team space's files are closed: do not add a field, and never a free-text one.
3. **Never show one person's speed numbers to another,** and never the reason for anyone's time off.
4. **Never show a notification from outside `src/engine/dispatcher.ts`.**
5. **Never put a business rule in a view.** A screen is a function of the `Snapshot`; the rule goes in `src/core/` or `src/engine/`.
6. **Keep `src/core/` pure:** no import from outside it, no current time, no network, no storage, no `chrome`.
7. **Nothing changes in GitLab without a click.** No alarm, timer or background read may reach a writer.
8. **Keep GitLab knowledge in `src/gitlab/`,** and never guess: a missing field is "reader out of date".
9. **Never hard-code a GitLab or Jira address,** and never add a host to either manifest.
10. **Never let a token reach a page or a log.** In VS Code a token is typed only into VS Code's own box, kept only in VS Code's secret storage, put on a request only by `src/vscode/http.ts`, and sent only to the origin it was given for (UC-36 A5).
11. **Never add a place a request can leave from, a listener, a process or a dependency** without a person's approval. `src/architecture.test.ts` lists every one on purpose.
12. **Never assign a review to someone who is off,** and keep the reviewer pick deterministic.
13. **Keep the service worker without memory:** every handler starts from storage.
14. **Only `src/vscode/extension.ts` imports `vscode`.**
15. **Never weaken a check to get green.** If a test is wrong, say so and let a person decide.

## How to work, in short

- **Start from a use case** and name its IDs. If the behaviour has no use case, propose the text first.
- **Write the test first,** named after the ID: `it('UC-06 A5: …', …)`.
- **Use the vocabulary** of [docs/glossary.md](docs/glossary.md); no synonyms.
- **Change the documents with the behaviour,** in the same change: the criterion's state in `docs/use-cases.md`, the screen in `docs/ux.md`, the structure in the C4 documents.
- **Say plainly what is not done.** A criterion is Proven, Untested, Partly, Differs or Not built; never describe as built what is not.
- **Open decisions belong to people.** Ask; do not settle one by implementing an assumption.
- **Do not name a document `claude.md`:** on a file system that ignores case it is read as agent instructions. Use `claude-tab.md`.

## Commands you need most

Run from the repository root.

| To | Command |
|---|---|
| **Run the whole verification loop (no task is done until it is green)** | `npm run verify` |
| Unit tests | `npx vitest run --root extension-next` |
| Tests of one use case | `npx vitest run --root extension-next -t "UC-31"` |
| Typecheck, lint | `npx tsc -p extension-next`, `npx eslint extension-next` |
| Build both extensions | `node extension-next/build.mjs` |
| End-to-end tests | `bash scripts/test-e2e-next.sh` |
| Which criteria a test names | `node extension-next/scripts/spec-coverage.mjs` |

## Where things are

```text
src/core/        PURE: working clock, holder rule, reviewer pick, reminder ladder
src/gitlab/      the only code that knows GitLab: reader, writer, guard, links
src/teamspace/   the team's two closed files
src/engine/      sync, evaluator, dispatcher, the local API; index.ts is the Chrome service worker
src/claude/      the Claude tab's contract and Chrome's client
src/content/     the content script on GitLab's pages: the pill, the write bridge
src/ui/          the screens: popup, side panel and full view; transport.ts is the seam to the host
src/vscode/      the VS Code shell over the same engine and screens; claude/ is the bridge
test/, e2e/      a GitLab in memory, a fake Chrome, harnesses; Playwright against a stub GitLab
docs/            this package's documentation
```
