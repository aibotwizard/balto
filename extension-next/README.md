# extension-next

Balto as one Chrome extension, with the team's self-hosted GitLab as its only backend. No server. The proposal, the UX and the plan are in [docs/extension-next](../docs/extension-next/README.md); what is built and what is not is in [the plan, section 4](../docs/extension-next/plan.md#4-status-of-the-build).

## Try it

```bash
node extension-next/build.mjs          # writes extension-next/dist
```

In Chrome, open `chrome://extensions`, turn on Developer mode, click **Load unpacked** and choose `extension-next/dist`. Then open any page of your GitLab, click the Balto icon and follow Setup.

The current extension (`extension/`) and the Go server are not changed. Both can be installed side by side.

## Commands

| To | Command |
|---|---|
| Unit tests | `npx vitest run --root extension-next` |
| Typecheck | `npx tsc -p extension-next` |
| End-to-end tests (Chromium, stub GitLab) | `bash scripts/test-e2e-next.sh` |
| Everything | `npm run verify` (includes the three above) |

## Where things are

```text
src/core/        PURE: working clock, timeline, ladder, reviewer pick, agreement rules.
                 From the TypeScript backend before the Go port (commit 4978191), tests unchanged.
src/gitlab/      the only code that knows GitLab's REST interface: the port, the reader, the request guard
src/teamspace/   the team space: team.json and members/<username>.json, closed schemas, reader and writer
src/engine/      the service worker: sync, evaluator, dispatcher (the only notifier), badge, local API
src/content/     the content script on the allowed GitLab address: the pill and the write bridge
src/ui/          the popup, and the side panel and full view (one bundle, two widths)
test/            the GitLab model (a small GitLab in memory), a fake Chrome, the scenario of the prototype
e2e/             Playwright against the stub GitLab, which serves the GitLab model over HTTP
```

## Rules the tests hold

- `core/` is pure: no chrome, no DOM, no network, no current time (`src/core/purity.test.ts`, and lint).
- Only `src/gitlab/` holds a GitLab path (lint). Reads are GET under `/api/v4`; writes are the reviewer field, the team space's two kinds of file, its project and its branch, and nothing else (`src/gitlab/guard.test.ts`, the e2e test "rule 1").
- Only the dispatcher shows a notification, and no alarm reaches a writer (`src/architecture.test.ts`).
- The team space's files are closed: no field that could carry free text (`src/teamspace/schemas.test.ts`).
- The token never reaches the content script (build check and `src/architecture.test.ts`).
